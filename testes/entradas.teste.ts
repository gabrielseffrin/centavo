import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aceitar, previstasParaConfirmar, quantasDoBanco, type Candidato } from '@/dados/entradas';
import { migrar } from '@/dados/esquema';
import { partes, resumo } from '@/dados/panorama';
import { Repositorio } from '@/dados/repositorio';
import { agrupar, type Transacao } from '@/dominio/comprasDoBanco';
import { dividirParte } from '@/dominio/entradas';
import { Pluggy } from '@/pluggy/api';
import { buscarCompras } from '@/pluggy/busca';
import { comoParteDe, comprasParaLancar, separarTransferencias, type CompraParaLancar } from '@/pluggy/compras';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';
import { internet } from './falsos/expo-fetch';

// Tudo inventado: nenhum nome, valor, documento ou código aqui veio de uma conta real.
const HOJE = '2026-12-23';
const CPF_DA_ANA = '982247';
let repo: Repositorio;
let cartao: number;
let conta: number;
let outra: number;
let ana: number;

beforeEach(async () => {
  // O cartão e a pessoa existem há mais de uma fatura.
  vi.useFakeTimers({ now: new Date('2026-11-01T12:00:00'), toFake: ['Date'] });
  const banco = bancoEmMemoria();
  await migrar(banco);
  repo = new Repositorio(banco);
  // A fatura aberta em 23/12 é a de janeiro. A de dezembro fechou em 28/11.
  cartao = await repo.criarMeio('Cartão', 'credito', { diaFechamento: 28, diaVencimento: 5 });
  conta = await repo.criarMeio('Conta', 'conta', null);
  outra = await repo.criarMeio('Outra conta', 'conta', null);
  await repo.criarConexao('item-1', 'Banco');
  await repo.ligarConta({ contaId: 'c1', conexaoId: 1, meioId: conta, desde: '2026-12-01' });
  await repo.ligarConta({ contaId: 'c2', conexaoId: 1, meioId: outra, desde: '2026-12-01' });
  ana = await repo.criarPessoa('Ana');
  vi.setSystemTime(new Date(`${HOJE}T12:00:00`));
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

let codigo = 0;
const entrou = (t: Partial<Transacao> = {}): Transacao => {
  const data = t.data ?? '2026-12-20';
  return {
    id: `e${++codigo}`, tipo: 'receita', descricao: 'PIX RECEBIDO JOAO LIMA', valor: 20000, data, compradaEm: data, parcela: 1, parcelas: 1,
    pendente: false, ramo: null, final: null, operacao: 'PIX', documento: null, motivo: null, ...t,
  };
};
const saiu = (t: Partial<Transacao> = {}) => entrou({ tipo: 'gasto', descricao: 'PIX ENVIADO', ...t });
/** O banco manda sempre a lista inteira: o que não vem de novo, ele tirou. */
const receber = (transacoes: Transacao[], contaId = 'c1') => repo.receberDoBanco(contaId, '2026-11-29', agrupar(transacoes), 'agora');
const doBanco = () => comprasParaLancar(repo);
const novas = async () => (await doBanco()).filter((c) => c.situacao === 'nova');
const lancarSemDuvida = async () => repo.lancarNovas((await novas()).filter((c) => !c.duvida).map(({ id, dados }) => ({ id, dados })));
const contas = async () => { const { entra, sai, sobra } = await resumo(repo, null, HOJE); return { entra, sai, sobra }; };
const salario = (valor = 500000, dia = 15, meioId = conta) => repo.criarEntradaFixa({ descricao: 'Salário', valor, dia, fimDeSemana: 'mantem', meioId });
const opcoes = (c: CompraParaLancar | undefined) => c?.candidatos.map((o) => (o.tipo === 'salario' ? `${o.entrada.descricao} ${o.mes}` : `${o.nome}: ${o.detalhe.replace(/\s/g, ' ')}`));
async function dizerQueE(compra: CompraParaLancar, qual = 0) { await aceitar(repo, compra, compra.candidatos[qual] as Candidato); }

describe('o que entrou na conta', () => {
  it('vem com nome e categoria, soma na sobra e não vira estorno de ninguém', async () => {
    await receber([entrou(), entrou({ descricao: 'SISPAG SALARIO', valor: 300000 }), entrou({ descricao: 'PIX DEVOLUCAO LOJA SOL', valor: 5000 }), saiu({ descricao: 'PADARIA', valor: 1000 })]);
    const categorias = new Map((await repo.categorias()).map((c) => [c.id, c.nome]));
    expect((await novas()).map((c) => [c.dados.descricao, categorias.get(c.dados.categoriaId ?? 0) ?? null, c.duvida]))
      .toEqual([['Joao Lima', 'Outras receitas', null], ['Sispag Salario', 'Salário', null], ['Loja Sol', 'Estorno', null], ['Padaria', null, null]]);
    await lancarSemDuvida();
    expect(await contas()).toEqual({ entra: 325000, sai: 1000, sobra: 324000 });
  });

  it('lembra do nome de quem já mandou, mas não o põe em um Pix que não diz de quem é', async () => {
    await receber([entrou({ descricao: 'PIX TRANSF JOAO LI18/12', data: '2026-12-18' }), entrou({ descricao: 'CRED PIX CHAVE', data: '2026-12-18', valor: 900 })]);
    for (const c of await novas()) await repo.lancarCompra(c, { ...c.dados, descricao: c.valor === 900 ? 'Aluguel da garagem' : 'Primo João', categoriaId: null });
    await receber([entrou({ descricao: 'PIX TRANSF JOAO LI21/12', data: '2026-12-21', valor: 100 }), entrou({ descricao: 'CRED PIX CHAVE', data: '2026-12-21', valor: 200 })]);
    expect((await novas()).map((c) => c.dados.descricao)).toEqual(['Primo João', 'Pix recebido']);
  });

  it('um estorno na conta não leva a compra do cartão, e o pagamento da fatura não prende uma entrada do mesmo valor', async () => {
    await repo.ligarConta({ contaId: 'k1', conexaoId: 1, meioId: cartao, desde: '2026-12-01' });
    await repo.receberDoBanco('k1', '2026-11-29', agrupar([entrou({ descricao: 'PAGAMENTO', motivo: 'fatura', valor: 90000 })]), 'agora');
    await receber([entrou({ valor: 90000 }), saiu({ valor: 90000 })]);
    expect((await novas()).map((c) => [c.tipo, c.motivo])).toEqual([['receita', null], ['gasto', 'pagamento']]);
  });
});

describe('o salário', () => {
  it('o que o banco já mostra tem a própria pergunta, e não conta de novo entre as para conferir', async () => {
    await salario();
    await receber([entrou({ descricao: 'SALARIO', valor: 512345, data: '2026-12-15' }), saiu({ descricao: 'PADARIA', valor: 1000 })]);
    expect((await previstasParaConfirmar(repo, HOJE)).map((p) => p.noBanco?.valor)).toEqual([512345]);
    expect([await repo.quantasParaConferir(), await quantasDoBanco(repo, await previstasParaConfirmar(repo, HOJE))]).toEqual([2, 1]);
    await dizerQueE((await novas()).find((c) => c.valor === 512345)!);
    expect([await repo.quantasParaConferir(), await quantasDoBanco(repo, await previstasParaConfirmar(repo, HOJE))]).toEqual([1, 1]);
  });

  it('o banco mostra outro valor, adiantado e em outra conta: confirma o mês, e não soma ao lado do previsto', async () => {
    await salario();
    await receber([entrou({ descricao: 'TED EMPRESA XYZ', valor: 512345, data: '2026-12-13' })], 'c2');
    const [vindo] = await novas();
    expect([opcoes(vindo), vindo!.duvida]).toEqual([['Salário 2026-12'], 'É Salário? R$\u00a05.000,00 previstos para 15/12.']);
    expect((await previstasParaConfirmar(repo, HOJE)).map((p) => [p.mes, p.noBanco?.valor])).toEqual([['2026-12', 512345]]);
    await dizerQueE(vindo!);
    expect(await contas()).toMatchObject({ entra: 512345 });
    expect(await repo.lancamento(1)).toMatchObject({ descricao: 'Salário', data: '2026-12-13', meioId: outra });
    expect([await novas(), await previstasParaConfirmar(repo, HOJE)]).toEqual([[], []]);
  });

  it.each([
    ['férias, um terço a mais', 'TED EMPRESA XYZ', 666667, true], ['metade em cada depósito', 'TED EMPRESA XYZ', 250000, true], ['um Pix qualquer', 'PIX RECEBIDO JOAO', 20000, false],
    ['a primeira parte do 13º', 'CRED 13 SALARIO', 250000, false], ['o salário com desconto grande', 'SISPAG SALARIO', 100000, true],
  ])('pergunta ou não: %s', async (_, descricao, valor, pergunta) => {
    await salario();
    await receber([entrou({ descricao, valor, data: '2026-12-15' })]);
    expect((await novas())[0]!.candidatos.length > 0).toBe(pergunta);
  });

  it('já confirmado à mão com o mesmo valor, liga sozinho; com outro, pergunta e fica o do banco', async () => {
    await salario();
    const [prevista] = await previstasParaConfirmar(repo, '2026-12-18');
    await repo.confirmarEntrada(prevista!.entrada, prevista!.mes, '2026-12-18');
    await receber([entrou({ descricao: 'SISPAG SALARIO', valor: 500000, data: '2026-12-15' })]);
    expect((await doBanco()).map((c) => c.situacao)).toEqual(['lancada']);
    await receber([entrou({ descricao: 'SISPAG SALARIO', valor: 498732, data: '2026-12-15' })]);
    const [vindo] = await novas();
    expect([vindo!.duvida, vindo!.parecidos.map((l) => l.descricao)]).toEqual(['É Salário, que você já confirmou? R$\u00a05.000,00 em 18/12. Se for, fica o valor do banco.', ['Salário']]);
    await repo.ligarCompra(vindo!.id, vindo!.parecidos[0]!.id);
    expect(await contas()).toMatchObject({ entra: 498732 });
  });

  it('já lançado como receita comum, dá para dizer que era o salário', async () => {
    await receber([entrou({ descricao: 'TED EMPRESA XYZ', valor: 498732, data: '2026-12-15' })]);
    await lancarSemDuvida();
    await salario();
    expect(await contas()).toMatchObject({ entra: 998732 });
    const [prevista] = await previstasParaConfirmar(repo, HOJE);
    expect(prevista!.jaLancada).toMatchObject({ descricao: 'Empresa Xyz', valor: 498732 });
    await repo.dizerQueEraEntrada(prevista!.jaLancada!.id, prevista!.entrada.id, prevista!.mes);
    expect(await contas()).toMatchObject({ entra: 498732 });
    expect(await previstasParaConfirmar(repo, HOJE)).toEqual([]);
  });

  it('o Resumo não oferece como salário o Pix que a lista já sabe ser a parte de alguém', async () => {
    const primeiro = entrou({ descricao: 'CRED PIX CHAVE', valor: 120000, data: '2026-12-03', documento: CPF_DA_ANA });
    await receber([primeiro]);
    await aceitar(repo, (await novas())[0]!, (await comoParteDe(repo, (await novas())[0]!, ana))[0]!);
    await salario(300000, 20);
    await receber([primeiro, entrou({ descricao: 'CRED PIX CHAVE', valor: 110000, data: '2026-12-21', documento: CPF_DA_ANA })]);
    expect((await previstasParaConfirmar(repo, HOJE)).map((p) => p.noBanco)).toEqual([null]);
  });

  it('o que veio de outra conta e se parece com um já lançado: a pergunta é sobre ele', async () => {
    await repo.criarLancamento({ tipo: 'receita', descricao: 'Salário', valor: 490000, data: '2026-12-15', meioId: conta, categoriaId: null, parcelas: 1, ajusteFatura: 0 });
    await receber([entrou({ descricao: 'TED', valor: 490000, data: '2026-12-17', motivo: 'propria' })]);
    expect((await novas()).map((c) => [c.duvida, c.parecidos.length])).toEqual([['Você já lançou este valor? Salário, R$\u00a04.900,00 em 15/12, Conta.', 1]]);
  });

  it('na conta que o banco mostra, o Resumo espera o dinheiro aparecer, mas não para sempre', async () => {
    await salario(500000, 23);
    await receber([]);
    expect(await previstasParaConfirmar(repo, HOJE)).toEqual([]);
    expect(await previstasParaConfirmar(repo, '2026-12-26')).toHaveLength(1);
    await repo.soltarConta('c1');
    expect(await previstasParaConfirmar(repo, HOJE)).toHaveLength(1);
  });

  it('o que foi comprado no convênio depois de o salário cair é do próximo', async () => {
    const id = await salario(500000, 22);
    const convenio = await repo.salvarConvenio('Convênio', { doMeuSalario: true, entradaId: id, diaFechamento: null });
    await repo.criarLancamento({ tipo: 'gasto', descricao: 'Mercado', valor: 30000, data: '2026-12-21', meioId: convenio, categoriaId: null, parcelas: 1, ajusteFatura: 0 });
    await receber([entrou({ descricao: 'SISPAG SALARIO', valor: 500000, data: '2026-12-20' })]);
    await dizerQueE((await novas())[0]!);
    expect((await repo.descontosEmFolha()).map((d) => [d.mes, d.total])).toEqual([['2027-01', 30000]]);
    // Não era o salário: sem ele, a compra volta a ser descontada em dezembro.
    await repo.removerLancamento((await doBanco())[0]!.lancamentoId!);
    expect((await repo.descontosEmFolha()).map((d) => [d.mes, d.total])).toEqual([['2026-12', 30000]]);
  });

  it('a tela antiga não confirma um valor que o banco já mudou, nem duas vezes', async () => {
    await salario();
    await receber([entrou({ descricao: 'SISPAG SALARIO', valor: 500000, data: '2026-12-15' })]);
    const [vindo] = await novas();
    await expect(aceitar(repo, { ...vindo!, valor: 1 }, vindo!.candidatos[0]!)).rejects.toThrow('O banco mudou este movimento');
    await dizerQueE(vindo!);
    await expect(dizerQueE(vindo!)).rejects.toThrow();
    expect(await contas()).toMatchObject({ entra: 500000 });
  });
});

describe('a parte de alguém no cartão', () => {
  const gastou = (valor: number, data = '2026-12-10') =>
    repo.criarLancamento({ tipo: 'gasto', descricao: 'Loja', valor, data, meioId: cartao, categoriaId: null, parcelas: 1, ajusteFatura: 0, pessoaId: ana });
  const faltas = async () => (await partes(repo, HOJE)).map((p) => [p.competencia, p.recebido, p.falta]);

  it('pelo nome: abate o que falta, não vira receita, e dá para desfazer', async () => {
    await gastou(32000, '2026-11-20');
    await receber([entrou({ descricao: 'PIX TRANSF ANA PAU20/12', valor: 32000 })]);
    const [pix] = await novas();
    expect([opcoes(pix), pix!.duvida]).toEqual([['Ana: Faltam R$ 320,00 em dezembro'], 'É a parte de Ana no cartão? Faltam R$\u00a0320,00 em dezembro.']);
    await dizerQueE(pix!);
    expect([await faltas(), await contas()]).toEqual([[['2026-12', 32000, 0]], { entra: 0, sai: 0, sobra: 0 }]);
    expect((await doBanco())[0]).toMatchObject({ situacao: 'fora', parteDe: ana, parteDeNome: 'Ana' });
    await repo.desfazerParte(pix!.id);
    expect([await faltas(), (await novas()).length]).toEqual([[['2026-12', 0, 32000]], 1]);
  });

  it('reconhece pelo CPF de quem já mandou, e deixa de desconfiar de outro CPF com o mesmo valor', async () => {
    await gastou(32000, '2026-11-20');
    const primeiro = entrou({ descricao: 'CRED PIX CHAVE', valor: 32000, documento: CPF_DA_ANA });
    await receber([primeiro]);
    await dizerQueE((await novas())[0]!);
    await gastou(10000);
    await receber([primeiro, entrou({ descricao: 'CRED PIX CHAVE', valor: 3000, documento: CPF_DA_ANA }), entrou({ descricao: 'CRED PIX CHAVE', valor: 10000, documento: '111222' })]);
    expect((await novas()).map(opcoes)).toEqual([['Ana: Faltam R$ 100,00 em janeiro'], []]);
  });

  it('pelo valor, com folga para quem arredonda; empresa não divide fatura', async () => {
    await gastou(31840, '2026-11-20');
    await receber([entrou({ descricao: 'CRED PIX CHAVE', valor: 30000 }), entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 31900 }), entrou({ descricao: 'CRED PIX CHAVE', valor: 31840, documento: '11222333000181' }),
      entrou({ descricao: 'CRED PIX CHAVE', valor: 20000 })]);
    expect((await novas()).map((c) => c.candidatos.length)).toEqual([1, 1, 0, 0]);
  });

  it('o que a pessoa já tinha marcado não soma de novo, em um Pix ou em dois, nem com centavos de diferença', async () => {
    await gastou(41237, '2026-11-20');
    await repo.registrarAcerto(ana, cartao, '2026-12', 41237);
    const dois = [entrou({ descricao: 'PIX RECEBIDO ANA', valor: 20000 }), entrou({ descricao: 'PIX RECEBIDO ANA', valor: 21200, data: '2026-12-21' })];
    await receber(dois);
    const [segundo, primeiro] = await novas();
    expect([opcoes(primeiro), opcoes(segundo)]).toEqual([['Ana: Você já marcou R$ 412,37 em dezembro'], ['Ana: Você já marcou R$ 412,37 em dezembro']]);
    await dizerQueE(primeiro!);
    await dizerQueE((await novas())[0]!);
    expect(await faltas()).toEqual([['2026-12', 41237, 0]]);
    // Tudo explicado: o próximo já é da fatura aberta.
    await receber([...dois, entrou({ descricao: 'PIX RECEBIDO ANA', valor: 5000, data: '2026-12-22' })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Fica adiantado na fatura de janeiro']);
  });

  it('com uma marcada e outra faltando, mostra as duas e quem escolhe é a pessoa', async () => {
    await gastou(30000, '2026-11-20');
    await gastou(30000);
    await repo.registrarAcerto(ana, cartao, '2026-12', 30000);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 30000 })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Você já marcou R$ 300,00 em dezembro', 'Ana: Faltam R$ 300,00 em janeiro']);
    await dizerQueE((await novas())[0]!, 1);
    expect(await faltas()).toEqual([['2026-12', 30000, 0], ['2027-01', 30000, 0]]);
  });

  it('um Pix para duas faturas divide, e apagar o recebido em uma o tira das duas', async () => {
    await gastou(20000, '2026-11-20');
    await gastou(30000);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 60000 })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Faltam R$ 500,00. O resto fica adiantado na fatura de janeiro']);
    await dizerQueE((await novas())[0]!);
    expect(await faltas()).toEqual([['2026-12', 20000, 0], ['2027-01', 40000, -10000]]);
    await repo.desfazerAcerto(ana, cartao, '2027-01');
    expect([await faltas(), (await novas()).length]).toEqual([[['2026-12', 0, 20000], ['2027-01', 0, 30000]], 1]);
  });

  it('o Pix de antes do que o app acerta só fica de fora, e não paga a fatura de agora', async () => {
    await gastou(9000);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 40000, data: '2026-12-02' }), entrou({ descricao: 'PIX RECEBIDO ANA', valor: 40000, data: '2026-11-15' })]);
    const antigo = (await novas()).find((c) => c.dia === '2026-11-15');
    // A conta só é lida desde 01/12.
    expect(antigo).toBeUndefined();
    await repo.ligarConta({ contaId: 'c1', conexaoId: 1, meioId: conta, desde: '2026-10-01' });
    await repo.receberDoBanco('c1', '2026-09-29', agrupar([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 40000, data: '2026-11-15' })]), 'agora');
    expect(opcoes((await novas())[0])).toEqual(['Ana: Já estava acertado. Só fica fora da sobra']);
    await dizerQueE((await novas())[0]!);
    expect([await faltas(), await contas()]).toEqual([[['2027-01', 0, 9000]], { entra: 0, sai: 0, sobra: 0 }]);
  });

  it('se o app não desconfia, a pessoa diz no lançamento de quem é', async () => {
    await gastou(31840, '2026-11-20');
    const maria = entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 15000, documento: '222333' });
    await receber([maria]);
    const [pix] = await novas();
    expect(pix!.duvida).toBeNull();
    await aceitar(repo, pix!, (await comoParteDe(repo, pix!, ana))[0]!);
    expect([await faltas(), (await contas()).entra]).toEqual([[['2026-12', 15000, 16840]], 0]);
    await receber([maria, entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 700, documento: '222333', data: '2026-12-21' })]);
    expect((await novas())[0]!.candidatos).toHaveLength(1);
  });

  it('dizer de quem é, em dois Pix, não soma de novo o que já estava marcado à mão', async () => {
    await gastou(41237, '2026-11-20');
    await repo.registrarAcerto(ana, cartao, '2026-12', 41237);
    await receber([entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 20000 }), entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 21237, data: '2026-12-21' })]);
    for (const { id } of await novas()) {
      const pix = (await novas()).find((c) => c.id === id)!;
      await aceitar(repo, pix, (await comoParteDe(repo, pix, ana))[0]!);
    }
    expect(await faltas()).toEqual([['2026-12', 41237, 0]]);
  });

  it('a resposta de uma tela antiga não vale: o que ela pagaria já foi pago pelo outro Pix', async () => {
    await gastou(32000, '2026-11-20');
    await repo.registrarAcerto(ana, cartao, '2026-12', 32000);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 32000 }), entrou({ descricao: 'PIX RECEBIDO ANA', valor: 32000, data: '2026-12-21' })]);
    const [segundo, primeiro] = await novas();
    await dizerQueE(primeiro!);
    await expect(dizerQueE(segundo!)).rejects.toThrow('A lista mudou');
    expect(opcoes((await novas())[0])).toEqual(['Ana: Fica adiantado na fatura de janeiro']);
    // Quem já disse que é a parte de alguém não a lança também como receita.
    await expect(repo.lancarCompra(primeiro!, primeiro!.dados)).rejects.toThrow('O banco mudou este movimento');
  });

  it('desfazer devolve a entrada para onde ela estava, e nada fica preso na lista', async () => {
    const resgate = entrou({ descricao: 'RESGATE CDB', valor: 7000, motivo: 'guardado' });
    await receber([resgate, entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 500 })]);
    for (const c of await doBanco()) await aceitar(repo, c, (await comoParteDe(repo, c, ana))[0]!);
    for (const c of await doBanco()) await repo.desfazerParte(c.id);
    expect((await doBanco()).map((c) => [c.valor, c.situacao, c.parteDe])).toEqual([[7000, 'fora', null], [500, 'nova', null]]);
  });

  it('se ela já mandou uma parte e já comprou de novo, quem diz de qual fatura é o Pix é a pessoa', async () => {
    await gastou(41237, '2026-11-20');
    await repo.registrarAcerto(ana, cartao, '2026-12', 41237);
    await gastou(50000, '2026-12-18');
    await receber([entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 20000 })]);
    const [pix] = await novas();
    const opcoesDoPix = await comoParteDe(repo, pix!, ana);
    expect(opcoesDoPix.map((c) => c.tipo === 'parte' && c.detalhe)).toEqual(['Você já marcou R$ 412,37 em dezembro', 'Faltam R$ 500,00 em janeiro'].map((d) => expect.stringMatching(d.replace('$ ', '\\$\\s'))));
    await aceitar(repo, pix!, opcoesDoPix[0]!);
    expect(await faltas()).toEqual([['2026-12', 41237, 0], ['2027-01', 0, 50000]]);
  });

  it('marcou 318,40 e o Pix veio redondo: ainda é o mesmo dinheiro', async () => {
    await gastou(31840, '2026-11-20');
    await gastou(50000, '2026-12-18');
    await repo.registrarAcerto(ana, cartao, '2026-12', 31840);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 32000 })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Você já marcou R$ 318,40 em dezembro', 'Ana: Faltam R$ 500,00 em janeiro']);
  });

  it('no lançamento, sempre dá para dizer que é dinheiro novo', async () => {
    await gastou(30000, '2026-11-20');
    await repo.registrarAcerto(ana, cartao, '2026-12', 30000);
    await receber([entrou({ descricao: 'PIX RECEBIDO MARIA', valor: 30000 })]);
    expect((await comoParteDe(repo, (await novas())[0]!, ana)).map((c) => c.tipo === 'parte' && [c.jaMarcado, c.destinos.map((d) => d.competencia)])).toEqual([[true, ['2026-12']], [false, ['2027-01']]]);
  });

  it('o que vale é o dia em que a pessoa marcou, mesmo em uma fatura vencida há muito', async () => {
    await gastou(95000, '2026-11-20');
    vi.setSystemTime(new Date('2027-01-24T12:00:00'));
    await repo.registrarAcerto(ana, cartao, '2026-12', 95000);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 95000, data: '2027-01-24' })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Você já marcou R$ 950,00 em dezembro']);
    // Meses depois, um Pix igual já é outro dinheiro.
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 95000, data: '2027-04-20' })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Fica adiantado na fatura de fevereiro']);
  });

  it('o Pix que pagou a fatura de antes do cadastro não abate a primeira do app', async () => {
    await gastou(30000, '2026-11-02');
    await repo.ligarConta({ contaId: 'c3', conexaoId: 1, meioId: conta, desde: '2026-11-01' });
    await repo.receberDoBanco('c3', '2026-10-30', agrupar([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 40000, data: '2026-11-05' }), entrou({ descricao: 'PIX RECEBIDO ANA', valor: 30000, data: '2026-12-05' })]), 'agora');
    expect((await novas()).map((c) => [c.dia, opcoes(c)])).toEqual([
      ['2026-12-05', ['Ana: Faltam R$ 300,00 em dezembro']], ['2026-11-05', ['Ana: Já estava acertado. Só fica fora da sobra']]]);
    // Se o valor é o que falta, ela devolveu logo depois da compra.
    await repo.receberDoBanco('c3', '2026-10-30', agrupar([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 30000, data: '2026-11-03' })]), 'agora');
    expect((await novas()).map(opcoes)).toEqual([['Ana: Faltam R$ 300,00 em dezembro']]);
  });

  it('as parcelas das próximas faturas ainda não faltam', async () => {
    await gastou(25000, '2026-11-20');
    await repo.criarLancamento({ tipo: 'gasto', descricao: 'Sofá', valor: 120000, data: '2026-12-18', meioId: cartao, categoriaId: null, parcelas: 12, ajusteFatura: 0, pessoaId: ana });
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 50000 })]);
    const [pix] = await novas();
    expect(opcoes(pix)).toEqual(['Ana: Faltam R$ 350,00. O resto fica adiantado na fatura de janeiro']);
    await dizerQueE(pix!);
    expect((await faltas()).slice(0, 3)).toEqual([['2026-12', 25000, 0], ['2027-01', 25000, -15000], ['2027-02', 0, 10000]]);
  });

  it('com duas pessoas possíveis, a pergunta não aponta uma', async () => {
    const beto = await repo.criarPessoa('Beto');
    await gastou(32000, '2026-11-25');
    await repo.criarLancamento({ tipo: 'gasto', descricao: 'Loja', valor: 32000, data: '2026-11-25', meioId: cartao, categoriaId: null, parcelas: 1, ajusteFatura: 0, pessoaId: beto });
    await receber([entrou({ descricao: 'CRED PIX CHAVE', valor: 32000 })]);
    expect((await novas()).map((c) => [c.candidatos.length, c.duvida, c.resposta])).toEqual([[2, 'É um destes?', 'qual']]);
  });

  it('de quem ainda não tem compra nenhuma no app, diz por que não abate nada', async () => {
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 32000 })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: O app ainda não tem compras de Ana. Só fica fora da sobra']);
  });

  it('quem saiu da lista devendo continua sendo reconhecido', async () => {
    await gastou(41200, '2026-11-20');
    await repo.removerPessoa(ana);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 41200 })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Faltam R$ 412,00 em dezembro']);
  });

  it('o Pix que o banco tirou e mandou de novo com outro dia não soma duas vezes', async () => {
    await gastou(41200, '2026-11-20');
    const pixAntigo = entrou({ descricao: 'PIX RECEBIDO ANA', valor: 41200 });
    await receber([pixAntigo]);
    await dizerQueE((await novas())[0]!);
    await receber([entrou({ descricao: 'PIX RECEBIDO ANA', valor: 41200, data: '2026-12-21' })]);
    expect(opcoes((await novas())[0])).toEqual(['Ana: Você já marcou R$ 412,00 em dezembro']);
    await dizerQueE((await novas())[0]!);
    expect(await faltas()).toEqual([['2026-12', 41200, 0]]);
    // O novo fica no lugar do antigo, mesmo que o banco volte ao código dele, e desfazer devolve o que ele pagou.
    await receber([{ ...pixAntigo, data: '2026-12-21', compradaEm: '2026-12-21' }]);
    const [unico, ...outros] = await doBanco();
    expect(outros).toEqual([]);
    await repo.desfazerParte(unico!.id);
    expect([await faltas(), (await novas()).length]).toEqual([[['2026-12', 0, 41200]], 1]);
  });
});

it('dividir: o de valor igual, depois do mais antigo ao mais novo, e a diferença de centavos fecha a fatura', () => {
  const f = (competencia: string, valor: number) => ({ meioId: 1, competencia, valor });
  const aberta = { meioId: 1, competencia: '2027-01' };
  const [nov, dez] = [f('2026-11', 20000), f('2026-12', 30037)];
  expect(dividirParte(30000, [nov, dez], aberta)).toEqual([dez]);
  expect(dividirParte(50000, [nov, dez], aberta)).toEqual([nov, dez]);
  expect(dividirParte(5000, [nov, dez], aberta)).toEqual([f('2026-11', 5000)]);
  expect(dividirParte(60000, [nov, dez], aberta)).toEqual([nov, dez, f('2027-01', 9963)]);
  expect(dividirParte(60000, [nov, f('2027-01', 30000)], aberta)).toEqual([nov, f('2027-01', 40000)]);
  expect(dividirParte(80, [], aberta)).toEqual([f('2027-01', 80)]);
  expect(dividirParte(80, [], null)).toEqual([]);
});

describe('dinheiro que só passou de uma conta para outra', () => {
  const situacoes = async () => (await doBanco()).map((c) => [c.tipo, c.situacao, c.motivo]).sort();
  it.each([
    ['só a saída prova', { motivo: 'transferencia' }, {}], ['só a entrada prova', {}, { motivo: 'propria' }], ['as duas provam', { motivo: 'transferencia' }, { motivo: 'propria' }],
  ] as const)('%s: as duas ficam de fora', async (_, daSaida, daEntrada) => {
    await receber([saiu({ valor: 200000, data: '2026-12-18', ...daSaida })]);
    await receber([entrou({ descricao: 'TED', valor: 200000, data: '2026-12-21', ...daEntrada })], 'c2');
    await separarTransferencias(repo);
    expect(await situacoes()).toEqual([['gasto', 'fora', 'transferencia'], ['receita', 'fora', 'transferencia']]);
  });

  it('cada saída explica uma entrada só, e a de um cliente com o mesmo valor continua à vista', async () => {
    await receber([saiu({ valor: 200000, motivo: 'transferencia' })]);
    await receber([entrou({ descricao: 'TED', valor: 200000 }), entrou({ descricao: 'TED', valor: 200000, data: '2026-12-21' }), entrou({ valor: 200000, documento: '999888' })], 'c2');
    await separarTransferencias(repo);
    expect((await novas()).map((c) => [c.dia, c.documento])).toEqual([['2026-12-21', null], ['2026-12-20', '999888']]);
  });

  it.each([['da saída', 0], ['da entrada', 1]])('um banco troca o dia %s, e ela continua de fora', async (_, qual) => {
    const lados = [(data: string) => receber([saiu({ valor: 200000, data, motivo: qual ? 'transferencia' : null })]),
      (data: string) => receber([entrou({ descricao: 'TED', valor: 200000, data, motivo: qual ? null : 'propria' })], 'c2')];
    for (const lado of lados) await lado('2026-12-20');
    await separarTransferencias(repo);
    if (qual) await lados[1]!('2026-12-21');
    else { await lados[1]!('2026-12-20'); await lados[0]!('2026-12-19'); }
    await separarTransferencias(repo);
    expect(await novas()).toEqual([]);
  });

  it('um banco manda o CPF dos dois lados e o outro, de um só: é a mesma pessoa', async () => {
    await receber([saiu({ valor: 200000, motivo: 'transferencia', documento: CPF_DA_ANA })]);
    await receber([entrou({ descricao: 'PIX RECEBIDO', valor: 200000, documento: CPF_DA_ANA }), entrou({ descricao: 'PIX RECEBIDO', valor: 200000, documento: '111222' })], 'c2');
    await separarTransferencias(repo);
    expect((await novas()).map((c) => c.documento)).toEqual(['111222']);
  });

  it('o salário levado para a outra conta conta uma vez, mesmo com o CNPJ da empresa nas duas', async () => {
    await salario();
    await receber([entrou({ descricao: 'SISPAG SALARIO', valor: 500000, data: '2026-12-15', documento: '11222333000181' }),
      saiu({ descricao: 'TED PORTABILIDADE SALARIO', valor: 500000, data: '2026-12-15', motivo: 'transferencia' })]);
    await receber([entrou({ descricao: 'TED PORTABILIDADE SALARIO', valor: 500000, data: '2026-12-16', documento: '11222333000181' })], 'c2');
    await separarTransferencias(repo);
    expect((await novas()).map((c) => c.descricao)).toEqual(['SISPAG SALARIO']);
    await dizerQueE((await novas())[0]!);
    expect(await contas()).toEqual({ entra: 500000, sai: 0, sobra: 500000 });
  });

  it('sem prova de nenhum lado, as duas entram e se anulam', async () => {
    await receber([saiu({ valor: 200000 })]);
    await receber([entrou({ descricao: 'TED', valor: 200000 })], 'c2');
    await separarTransferencias(repo);
    await lancarSemDuvida();
    expect(await contas()).toEqual({ entra: 200000, sai: 200000, sobra: 0 });
  });

  it('de uma conta que o app não vê: fica de fora, a não ser que possa ser o salário', async () => {
    const vindas = [entrou({ descricao: 'TED', valor: 490000, data: '2026-12-16', motivo: 'propria' }), entrou({ descricao: 'TED', valor: 50000, motivo: 'propria' })];
    await receber(vindas);
    await separarTransferencias(repo);
    // Sem salário cadastrado, só a pessoa sabe.
    expect((await novas()).map((c) => c.duvida)).toEqual(Array(2).fill(expect.stringContaining('Veio de outra conta sua')));
    await salario();
    await separarTransferencias(repo);
    expect((await novas()).map((c) => [c.valor, opcoes(c)])).toEqual([[490000, ['Salário 2026-12']]]);
  });
});

describe('o que a Pluggy manda', () => {
  const quem = (value: string, name: string | null = null) => ({ documentNumber: { type: 'CPF', value }, name });
  const lerNaConta = async (t: Record<string, unknown>) => {
    vi.spyOn(internet, 'responder').mockImplementation(async (endereco) => (endereco.endsWith('/auth') ? { status: 200, dados: { apiKey: 'sessao' } }
      : { status: 200, dados: { results: [{ id: 'p1', date: '2026-12-20T03:00:00.000Z', amount: 100, type: 'CREDIT', status: 'POSTED', ...t }], next: null } }));
    return (await new Pluggy(async () => ({ clientId: 'a', clientSecret: 'b' })).transacoes('c1', '2026-12-01', false))[0];
  };

  it('só o que já caiu, com quem pagou', async () => {
    expect(await lerNaConta({ description: 'CRED PIX CHAVE', operationType: 'PIX', paymentData: { payer: quem('529.982.247-25', 'BIA LIMA'), receiver: quem('012.345.678-90') } }))
      .toMatchObject({ tipo: 'receita', descricao: 'CRED PIX CHAVE BIA LIMA', valor: 10000, documento: '982247', operacao: 'PIX', motivo: null });
    expect(await lerNaConta({ description: 'PIX RECEBIDO BIA L', paymentData: { payer: quem('', 'BIA LIMA') } })).toMatchObject({ descricao: 'PIX RECEBIDO BIA L', documento: null });
    expect(await lerNaConta({ description: 'SISPAG SALARIO', status: 'PENDING' })).toBeUndefined();
    expect(await lerNaConta({ description: null })).toMatchObject({ descricao: 'Entrada' });
    // O CPF inteiro não fica nem no texto.
    expect(await lerNaConta({ description: 'Pix - Recebido 26/10 12:34 52998224725 BIA LIMA' })).toMatchObject({ descricao: 'Pix - Recebido 26/10 12:34 ***.982.247-** BIA LIMA' });
  });

  it('o centavo que a conta rende todo dia não aparece; um rendimento maior fica de fora, à vista', async () => {
    expect(await lerNaConta({ description: 'REND PAGO APLIC AUT MAIS', amount: 0.43 })).toBeUndefined();
    expect(await lerNaConta({ description: 'RENDIMENTO CDB', amount: 120 })).toMatchObject({ motivo: 'guardado' });
    expect(await lerNaConta({ description: 'RESGATE CDB', amount: 1000 })).toMatchObject({ motivo: 'guardado' });
  });

  it('entre contas da mesma pessoa, com o CPF inteiro de um lado e mascarado do outro', async () => {
    const paymentData = { payer: quem('***.982.247-**'), receiver: quem('52998224725') };
    expect(await lerNaConta({ description: 'TED', paymentData })).toMatchObject({ motivo: 'propria' });
    expect(await lerNaConta({ description: 'TED', paymentData, amount: -100, type: 'DEBIT' })).toMatchObject({ tipo: 'gasto', motivo: 'transferencia' });
    expect(await lerNaConta({ description: 'SALARIO', paymentData })).toMatchObject({ motivo: null });
    expect(await lerNaConta({ description: 'TED PORTABILIDADE SALARIO', amount: -100, type: 'DEBIT' })).toMatchObject({ motivo: 'transferencia' });
    expect(await lerNaConta({ description: 'Liberação de dinheiro', amount: -100, type: 'DEBIT' })).toMatchObject({ motivo: 'talvez-guardado' });
  });
});

it('quem já usava o app recebe as entradas do salário em uso, e não as de meses atrás', async () => {
  const antigo = bancoEmMemoria();
  await migrar(antigo, 10);
  await antigo.execAsync(`
    INSERT INTO meios (id, nome, tipo, criado_em) VALUES (1, 'Conta', 'conta', '2026-09-01');
    INSERT INTO entradas_fixas (id, descricao, valor_centavos, dia, fim_de_semana, meio_id, criado_em) VALUES (1, 'Salário', 500000, 15, 'mantem', 1, '2026-09-01');
    INSERT INTO pluggy_chaves (id, client_id, client_secret, guardadas_em) VALUES (1, 'a', 'b', '2026-09-01');
    INSERT INTO pluggy_conexoes (id, item_id, instituicao, investimentos_lidos_em) VALUES (1, 'item-1', 'Banco', '2026-12-23T08:00:00.000Z');
    INSERT INTO pluggy_contas (conta_id, conexao_id, meio_id, desde, lida_em) VALUES ('c1', 1, 1, '2026-10-01', '2026-12-23T08:00:00.000Z');
    INSERT INTO compras_do_banco (id, conta_id, meio_id, tipo, descricao, valor_centavos, parcelas, dia, pendente, situacao) VALUES (1, 'c1', 1, 'gasto', 'PIX ENVIADO', 100, 1, '2026-12-20', 0, 'fora');
    INSERT INTO transacoes_do_banco (id, compra_id) VALUES ('s1', 1);
    INSERT INTO preferencias (chave, valor) VALUES ('busca-do-banco', '{"em":${Date.now()},"problemas":[]}');`);
  await migrar(antigo);
  repo = new Repositorio(antigo);
  const t = (id: string, date: string, amount: number, description: string) =>
    ({ id, date: `${date}T03:00:00.000Z`, amount, description, type: amount > 0 ? 'CREDIT' : 'DEBIT', status: 'POSTED', paymentData: { receiver: { documentNumber: { value: '52998224725' } } } });
  const espiao = vi.spyOn(internet, 'responder').mockImplementation(async (endereco) => {
    if (endereco.endsWith('/auth')) return { status: 200, dados: { apiKey: 'sessao' } };
    if (endereco.includes('/items/')) return { status: 200, dados: { id: 'item-1', status: 'UPDATED', executionStatus: 'SUCCESS', lastUpdatedAt: '2026-12-23T08:00:00.000Z' } };
    if (endereco.includes('/accounts')) return { status: 200, dados: { results: [{ id: 'c1', type: 'BANK', subtype: 'CHECKING_ACCOUNT' }] } };
    return { status: 200, dados: { results: [t('s1', '2026-12-20', -1, 'PIX ENVIADO'), t('a', '2026-12-04', 10, 'PIX RECEBIDO CEDO'), t('b', '2026-12-05', 20, 'PIX RECEBIDO JOAO'), t('c', '2026-12-22', 30, 'PIX RECEBIDO BIA')], next: null } };
  });
  await buscarCompras(repo);
  const lidas = await repo.comprasDoBanco();
  expect(lidas.map((c) => [c.descricao, c.situacao, c.documento])).toEqual([['PIX RECEBIDO BIA', 'nova', null], ['PIX ENVIADO', 'fora', '982247'], ['PIX RECEBIDO JOAO', 'nova', null]]);
  expect((await repo.contasLigadas())[0]!.entradasDesde).toBe('2026-12-05');
  expect(await antigo.getAllAsync('PRAGMA foreign_key_check', [])).toEqual([]);

  // Trocar o código da conta não desenterra as antigas; pedir um dia anterior, sim.
  await repo.ligarConta({ contaId: 'c9', conexaoId: 1, meioId: 1, desde: '2026-10-01' }, 'c1');
  expect((await repo.contasLigadas()).map((c) => c.entradasDesde)).toEqual(['2026-12-05']);
  await repo.ligarConta({ contaId: 'c9', conexaoId: 1, meioId: 1, desde: '2026-09-01' });
  expect((await repo.contasLigadas()).map((c) => c.entradasDesde)).toEqual([null]);
  expect(espiao).toHaveBeenCalled();
});
