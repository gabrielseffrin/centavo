import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar } from '@/dados/esquema';
import { esquecerPessoa, rascunho } from '@/dados/rascunho';
import { fatura, finaisSemDono, partes, resumo } from '@/dados/panorama';
import { ehCartao, Repositorio, type DadosDoLancamento } from '@/dados/repositorio';
import { agrupar, type Transacao } from '@/dominio/comprasDoBanco';
import { hoje } from '@/dominio/datas';
import { comprasParaLancar } from '@/pluggy/compras';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

// Tudo inventado: pessoas, lojas, valores e finais de cartão.
const [MEU, DA_ANA, NOVO] = ['1234', '5678', '9012'];
const CICLO = { diaFechamento: 28, diaVencimento: 5 };
const JANEIRO = '2027-01';

let banco: Banco;
let repo: Repositorio;
let cartao: number;
let conta: number;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00'), toFake: ['Date'] });
  banco = bancoEmMemoria();
  await migrar(banco);
  repo = new Repositorio(banco);
  cartao = await repo.criarMeio('Cartão', 'credito', CICLO);
  conta = await repo.criarMeio('Conta', 'conta', null);
});
afterEach(() => { vi.useRealTimers(); });

let codigo = 0;
const compra = (t: Partial<Transacao> = {}): Transacao => {
  const data = t.data ?? '2026-12-20';
  return {
    id: `t${++codigo}`, tipo: 'gasto', descricao: 'PADARIA DO LARGO', valor: 1250, data, compradaEm: data, parcela: 1, parcelas: 1,
    pendente: false, ramo: null, final: MEU!, operacao: null, documento: null, motivo: null, ...t,
  };
};
const manual = (d: Partial<DadosDoLancamento> = {}): DadosDoLancamento => ({
  tipo: 'gasto', descricao: 'Padaria', valor: 1250, data: '2026-12-20', meioId: cartao, categoriaId: 2, parcelas: 1, ajusteFatura: 0, ...d,
});
async function ligar(desde = '2026-12-01') {
  await repo.criarConexao('item-1', 'Banco');
  await repo.ligarConta({ contaId: 'conta-1', conexaoId: (await repo.conexoes())[0]!.id, meioId: cartao, desde });
}
const receber = (transacoes: Transacao[], inicio = '2026-11-29') => repo.receberDoBanco('conta-1', inicio, agrupar(transacoes), 'agora');
const novas = async () => (await comprasParaLancar(repo)).filter((c) => c.situacao === 'nova');
async function lancarTodas() { await repo.lancarNovas((await novas()).filter((c) => !c.duvida).map(({ id, dados }) => ({ id, dados }))); }
/** Descrição, valor e dono do que está na fatura. */
const naFatura = async (mes = JANEIRO) => (await repo.itensDaFatura(cartao, mes)).map((i) => [i.descricao, i.valor, i.donoNome]).sort();
const donos = async () => Object.fromEntries((await repo.itensDaFatura(cartao, JANEIRO)).map((i) => [i.descricao, i.donoNome]));
const contas = async (mes = JANEIRO) => {
  const { entra, sai, sobra, porCategoria, dosOutros } = await resumo(repo, mes, hoje());
  return { entra, sai, sobra, categorias: porCategoria.reduce((soma, c) => soma + c.total, 0), dosOutros };
};
const parteDe = async (nome: string, mes = JANEIRO) => {
  const parte = (await partes(repo, hoje())).find((p) => p.nome === nome && p.competencia === mes);
  return parte && [parte.valor, parte.recebido, parte.falta, parte.fechada];
};

describe('o que conta como gasto', () => {
  it('a fatura fica inteira, e o Resumo só com o que é de quem usa o app', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.criarLancamento(manual({ valor: 30000 }));
    await repo.criarLancamento(manual({ valor: 50000, pessoaId: ana }));
    expect(await repo.totalDaFatura(cartao, JANEIRO)).toBe(80000);
    const meio = (await repo.meio(cartao))!;
    expect(ehCartao(meio) && await fatura(repo, meio, JANEIRO, hoje(), null)).toMatchObject({ total: 80000, meu: 30000 });
    // O que não é gasto dele também não pode virar dinheiro que entrou.
    expect(await contas()).toEqual({ entra: 0, sai: 30000, sobra: -30000, categorias: 30000, dosOutros: [{ nome: 'Ana', total: 50000 }] });
  });

  it('a devolução de outra pessoa abate só a parte dela', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.criarLancamento(manual({ valor: 30000 }));
    await repo.criarLancamento(manual({ valor: 50000, pessoaId: ana }));
    await repo.criarLancamento(manual({ tipo: 'receita', valor: 20000, pessoaId: ana, categoriaId: null }));
    expect(await contas()).toMatchObject({ entra: 0, sai: 30000, dosOutros: [{ nome: 'Ana', total: 30000 }] });
    expect(await parteDe('Ana')).toEqual([30000, 0, 30000, false]);
  });

  it('as parcelas de outra pessoa não comprometem os próximos meses', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.criarLancamento(manual({ valor: 60000, parcelas: 3, pessoaId: ana }));
    await repo.criarLancamento(manual({ valor: 30000, parcelas: 3 }));
    expect((await resumo(repo, JANEIRO, hoje())).proximos).toEqual([{ mes: '2027-02', total: 10000 }, { mes: '2027-03', total: 10000 }]);
    expect(await parteDe('Ana', '2027-03')).toEqual([20000, 0, 20000, false]);
  });

  it('só existe no crédito: fora dele, o gasto volta a ser de quem usa o app', async () => {
    const ana = await repo.criarPessoa('Ana');
    const id = await repo.criarLancamento(manual({ pessoaId: ana }));
    await repo.editarLancamento(id, manual({ meioId: conta, pessoaId: ana }));
    expect(await repo.lancamento(id)).toMatchObject({ donoId: null, donoNome: null });
    expect(await contas('2026-12')).toMatchObject({ sai: 1250, dosOutros: [] });
  });
});

describe('de quem é cada final', () => {
  beforeEach(() => ligar());

  it('responder muda o que já foi lançado, e a próxima compra já entra certa', async () => {
    await receber([compra(), compra({ descricao: 'FARMACIA DA PONTE', valor: 8000, final: DA_ANA! })]);
    await lancarTodas();
    expect(await contas()).toMatchObject({ sai: 9250 });
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    expect(await naFatura()).toEqual([['Farmacia da Ponte', 8000, 'Ana'], ['Padaria do Largo', 1250, null]]);
    expect(await contas()).toMatchObject({ sai: 1250 });

    await receber([compra(), compra({ descricao: 'FARMACIA DA PONTE', valor: 8000, final: DA_ANA! }), compra({ descricao: 'LIVRARIA DO CAIS', valor: 4000, final: DA_ANA! })]);
    expect(await novas()).toMatchObject([{ donoId: ana }]);
    await lancarTodas();
    expect(await donos()).toMatchObject({ 'Livraria do Cais': 'Ana' });
  });

  it('mostra cada final com o que ajuda a reconhecer', async () => {
    await receber([compra(), compra({ data: '2026-12-22', descricao: 'POSTO DO VALE' }), compra({ final: DA_ANA! }), compra({ tipo: 'receita', descricao: 'PAGAMENTO', final: NOVO!, motivo: 'fatura' })]);
    expect(await repo.finaisDoCartao(cartao)).toEqual([
      { final: MEU, compras: 2, ultimoDia: '2026-12-22', exemplo: 'POSTO DO VALE' },
      { final: DA_ANA, compras: 1, ultimoDia: '2026-12-20', exemplo: 'PADARIA DO LARGO' },
    ]);
  });

  it('o que foi escolhido à mão não muda, nem indo e voltando na resposta', async () => {
    const ana = await repo.criarPessoa('Ana');
    await receber([
      compra({ descricao: 'FARMACIA DA PONTE' }), compra({ descricao: 'LOJA DE PRESENTES', final: DA_ANA! }), compra({ descricao: 'LIVRARIA DO CAIS', final: DA_ANA! }),
    ]);
    await lancarTodas();
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    const id = async (nome: string) => (await repo.itensDaFatura(cartao, JANEIRO)).find((i) => i.descricao === nome)!.lancamentoId;
    // Ela usou o cartão dele na farmácia, e ele usou o dela para um presente.
    await repo.definirDono(await id('Farmacia da Ponte'), ana);
    await repo.definirDono(await id('Loja de Presentes'), null);
    const certo = { 'Farmacia da Ponte': 'Ana', 'Loja de Presentes': null, 'Livraria do Cais': 'Ana' };
    expect(await donos()).toEqual(certo);
    await repo.responderFinais(cartao, [MEU!], ana);
    await repo.responderFinais(cartao, [MEU!, DA_ANA!], null);
    expect(await donos()).toEqual({ ...certo, 'Livraria do Cais': null });
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    expect(await donos()).toEqual(certo);
  });

  it('o final que chega depois acerta a compra, e o que some não a desfaz', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    const pendente = compra({ final: null, pendente: true });
    await receber([pendente]);
    await lancarTodas();
    expect(await donos()).toEqual({ 'Padaria do Largo': null });
    await receber([{ ...pendente, final: DA_ANA! }]);
    expect(await donos()).toEqual({ 'Padaria do Largo': 'Ana' });
    await receber([{ ...pendente, final: null, pendente: false }]);
    expect(await repo.finaisDoCartao(cartao)).toMatchObject([{ final: DA_ANA, donoId: ana }]);
  });

  it('vale para o que foi lançado à mão e para a foto do papel', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.criarLancamento(manual({ descricao: 'Padaria do Largo' }));
    await repo.criarLancamento(manual({ descricao: 'Mercado', valor: 7000 }), { cnpj: null, loja: null, finalDoCartao: DA_ANA! });
    expect(await donos()).toEqual({ 'Padaria do Largo': null, Mercado: 'Ana' });
    await receber([compra({ final: DA_ANA! })]);
    expect(await donos()).toEqual({ 'Padaria do Largo': 'Ana', Mercado: 'Ana' });
  });

  it('um final lido só no papel também pode receber dono', async () => {
    await repo.criarLancamento(manual(), { cnpj: null, loja: null, finalDoCartao: NOVO! });
    expect(await repo.finaisDoCartao(cartao)).toEqual([{ final: NOVO, compras: 1, ultimoDia: '2026-12-20', exemplo: 'Padaria' }]);
  });

  it('dois lançamentos iguais, um de cada um, ficam cada um com a sua compra', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.criarLancamento(manual({ descricao: 'Padaria do Largo', categoriaId: 1 }));
    await repo.criarLancamento(manual({ descricao: 'Padaria do Largo', categoriaId: 2, pessoaId: ana }));
    await receber([compra({ final: DA_ANA! }), compra()]);
    expect(await novas()).toEqual([]);
    expect(await naFatura()).toEqual([['Padaria do Largo', 1250, null], ['Padaria do Largo', 1250, 'Ana']]);
  });

  it('a devolução que o banco mostra no cartão do titular é de quem comprou', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.responderFinais(cartao, [MEU!], null);
    const roupa = compra({ descricao: 'LOJA DO PEDAL', valor: 30000, final: DA_ANA! });
    await receber([roupa]);
    await lancarTodas();
    const devolvida = compra({ tipo: 'receita', descricao: 'LOJA DO PEDAL', valor: 30000, data: '2026-12-22' });
    await receber([roupa, devolvida]);
    expect(await novas()).toMatchObject([{ donoId: ana }]);
    await lancarTodas();
    await receber([roupa, devolvida]);
    expect(await parteDe('Ana')).toEqual([0, 0, 0, false]);
    expect(await contas()).toMatchObject({ sai: 0 });
  });
});

describe('a devolução acompanha a compra', () => {
  const pedal = { descricao: 'LOJA DO PEDAL', valor: 30000 };
  const devolvida = (t: Partial<Transacao> = {}) => compra({ ...pedal, tipo: 'receita', data: '2026-12-22', ...t });
  let ana: number;
  beforeEach(async () => {
    await ligar();
    ana = await repo.criarPessoa('Ana');
  });
  const responder = async () => {
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.responderFinais(cartao, [MEU!], null);
  };

  it('quando as duas chegam na mesma busca', async () => {
    await responder();
    await receber([compra({ ...pedal, final: DA_ANA! }), devolvida()]);
    expect((await novas()).map((c) => [c.donoNome, c.sugerido, c.dados.pessoaId])).toEqual(Array(2).fill(['Ana', { id: ana, nome: 'Ana' }, undefined]));
    await lancarTodas();
    expect([await parteDe('Ana'), (await contas()).sai]).toEqual([[0, 0, 0, false], 0]);
  });

  it('quando a resposta sobre os finais só vem depois', async () => {
    await receber([compra({ ...pedal, final: DA_ANA! }), devolvida()]);
    await lancarTodas();
    await responder();
    expect([await parteDe('Ana'), (await contas()).sai]).toEqual([[0, 0, 0, false], 0]);
  });

  it('quando cada um comprou o mesmo, vai para quem usou aquele final, e uma compra só é devolvida uma vez', async () => {
    await responder();
    const lidas = [compra({ ...pedal, data: '2026-12-10' }), compra({ ...pedal, data: '2026-12-12', final: DA_ANA! }), devolvida()];
    await receber(lidas);
    await lancarTodas();
    expect([await parteDe('Ana'), (await contas()).sai]).toEqual([[30000, 0, 30000, false], 0]);
    await receber([...lidas, devolvida({ data: '2026-12-23' })]);
    await lancarTodas();
    expect([await parteDe('Ana'), (await contas()).sai]).toEqual([[0, 0, 0, false], 0]);
  });

  it('muda de dono junto com a compra, a não ser que tenha sido escolhida à mão', async () => {
    await responder();
    await receber([compra({ ...pedal, final: DA_ANA! }), devolvida()]);
    await lancarTodas();
    const bia = await repo.criarPessoa('Bia');
    await repo.responderFinais(cartao, [DA_ANA!], bia);
    expect((await naFatura()).map((i) => i[2])).toEqual(['Bia', 'Bia']);
    const [gasto, volta] = (await repo.comprasDoBanco()).sort((a, b) => a.dia.localeCompare(b.dia));
    await repo.definirDono(gasto!.lancamentoId!, null);
    expect((await naFatura()).map((i) => i[2])).toEqual([null, null]);
    await repo.definirDono(volta!.lancamentoId!, ana);
    await repo.definirDono(gasto!.lancamentoId!, bia);
    expect(await naFatura()).toEqual([['Loja do Pedal', -30000, 'Ana'], ['Loja do Pedal', 30000, 'Bia']]);
  });

  it('continua sendo de quem já saiu da lista', async () => {
    await responder();
    const roupa = compra({ ...pedal, final: DA_ANA! });
    await receber([roupa]);
    await lancarTodas();
    await repo.removerPessoa(ana);
    await receber([roupa, devolvida()]);
    expect(await novas()).toMatchObject([{ donoNome: 'Ana', sugerido: { nome: 'Ana' } }]);
    await lancarTodas();
    expect(await parteDe('Ana')).toEqual([0, 0, 0, false]);
  });

  it('não muda o que foi lançado em outro cartão', async () => {
    await responder();
    const outro = await repo.criarMeio('Outro', 'credito', CICLO);
    const lidas = [compra({ ...pedal, final: DA_ANA! }), devolvida()];
    await receber(lidas);
    const [volta] = (await novas()).filter((c) => c.tipo === 'receita');
    await repo.lancarCompra(volta!, { ...volta!.dados, meioId: outro });
    await lancarTodas();
    expect((await repo.itensDaFatura(outro, JANEIRO)).map((i) => i.donoNome)).toEqual([null]);
  });
});

describe('devoluções iguais, ou de várias pessoas', () => {
  let ana: number;
  const cinema = (dia: number, final: string | null, t: Partial<Transacao> = {}) =>
    compra({ descricao: 'CINEMA DA PRACA', valor: 30000, data: `2026-12-${dia}`, final, ...t });
  const volta = (dia: number, final: string | null, t: Partial<Transacao> = {}) => cinema(dia, final, { tipo: 'receita', ...t });
  const doBanco = async () => (await comprasParaLancar(repo)).sort((a, b) => a.dia.localeCompare(b.dia) || a.id - b.id);
  /** Dia e dono do que foi lançado. */
  const quem = async () => (await doBanco()).filter((c) => c.lancamentoId).map((c) => `${c.dia.slice(8)} ${c.donoNome ?? 'eu'}`).join(', ');
  const devido = async (nome: string) => (await partes(repo, hoje())).find((p) => p.nome === nome)?.valor ?? 0;
  /** Uma gravação sem relação nenhuma não pode mudar o dono de nada. */
  const outraCoisa = () => repo.criarLancamento(manual({ meioId: conta, descricao: 'Feira', valor: 77 }));

  beforeEach(async () => {
    await ligar();
    ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.responderFinais(cartao, [MEU!, NOVO!], null);
  });

  it('cada uma fica primeiro com a compra da própria pessoa', async () => {
    await receber([cinema(10, NOVO!), cinema(12, DA_ANA!), volta(20, MEU!), volta(21, DA_ANA!)]);
    await lancarTodas();
    expect(await quem()).toBe('10 eu, 12 Ana, 20 eu, 21 Ana');
    expect(await devido('Ana')).toBe(0);
  });

  it('a de quem tem dois finais não é tomada pela do titular', async () => {
    await repo.responderFinais(cartao, [NOVO!], ana);
    await receber([cinema(12, NOVO!), volta(20, DA_ANA!), volta(21, MEU!)]);
    await lancarTodas();
    expect(await quem()).toBe('12 Ana, 20 Ana, 21 eu');
  });

  it('duas do titular não tomam a do adicional, que chega por último', async () => {
    await receber([cinema(10, MEU!), cinema(12, DA_ANA!), volta(19, MEU!), volta(20, MEU!), volta(21, DA_ANA!)]);
    await lancarTodas();
    expect(await quem()).toBe('10 eu, 12 Ana, 19 eu, 20 eu, 21 Ana');
  });

  it('deixar de fora a compra ou a repetida acerta a devolução na hora', async () => {
    const dela = cinema(20, DA_ANA!);
    await receber([dela, volta(21, MEU!, { pendente: true }), volta(22, MEU!)]);
    await lancarTodas();
    await repo.deixarDeFora((await doBanco()).find((c) => c.pendente)!.id);
    expect(await quem()).toBe('20 Ana, 22 Ana');
    await outraCoisa();
    expect(await quem()).toBe('20 Ana, 22 Ana');
  });

  it('soltar a conta com a compra ainda nova acerta a devolução na hora', async () => {
    await receber([cinema(20, DA_ANA!), volta(22, MEU!)]);
    const devolvida = (await doBanco())[1]!;
    await repo.lancarCompra(devolvida, devolvida.dados);
    expect(await quem()).toBe('22 Ana');
    await repo.soltarConta('conta-1');
    expect(await quem()).toBe('22 eu');
  });

  it('a corrigida à mão solta a compra para a outra', async () => {
    await receber([cinema(20, DA_ANA!), volta(21, MEU!), volta(22, MEU!)]);
    await lancarTodas();
    expect(await quem()).toBe('20 Ana, 21 Ana, 22 eu');
    // Tocar na que já era dele também a deixa escolhida à mão, e não pode tirar a compra da primeira.
    await repo.definirDono((await doBanco())[2]!.lancamentoId!, null);
    expect(await quem()).toBe('20 Ana, 21 Ana, 22 eu');
    await repo.definirDono((await doBanco())[1]!.lancamentoId!, null);
    expect(await quem()).toBe('20 Ana, 21 eu, 22 eu');
  });

  it('tirar uma pessoa da lista não muda as contas de outra', async () => {
    await repo.responderFinais(cartao, [NOVO!], await repo.criarPessoa('Bia'));
    await receber([cinema(20, NOVO!), volta(21, DA_ANA!), volta(22, MEU!)]);
    await lancarTodas();
    await repo.removerPessoa(ana);
    await outraCoisa();
    expect(await quem()).toBe('20 Bia, 21 Ana, 22 Bia');
    expect(await devido('Bia')).toBe(0);
  });

  it('a que era de alguém por causa de uma compra volta quando a compra sai, ou vai para a outra', async () => {
    const [dela, semFinal] = [cinema(12, DA_ANA!), volta(20, null)];
    await receber([dela, semFinal]);
    await lancarTodas();
    expect(await quem()).toBe('12 Ana, 20 Ana');
    await receber([dela, semFinal, volta(21, DA_ANA!)]);
    await lancarTodas();
    expect(await quem()).toBe('12 Ana, 20 eu, 21 Ana');
    await repo.removerLancamento((await doBanco())[0]!.lancamentoId!);
    expect(await quem()).toBe('20 eu, 21 Ana');
  });

  it('a de uma parcelada com sobra de centavos continua sendo de quem comprou', async () => {
    const parcela = (numero: number, valor: number) => cinema(10, DA_ANA!, { data: `${['2026-12', '2027-01', '2027-02'][numero - 1]}-10`, compradaEm: '2026-12-10', valor, parcela: numero, parcelas: 3 });
    const devolvida = volta(20, MEU!, { valor: 10000 });
    await receber([parcela(1, 3334), devolvida]);
    await lancarTodas();
    expect((await doBanco()).map((c) => [c.valor, c.donoNome])).toEqual([[10002, 'Ana'], [10000, 'Ana']]);
    // Sem a primeira, que já saiu da leitura, o total passa a ser outro.
    await receber([parcela(2, 3333), parcela(3, 3333), devolvida], '2026-12-15');
    await outraCoisa();
    expect((await doBanco()).map((c) => [c.valor, c.donoNome])).toEqual([[9999, 'Ana'], [10000, 'Ana']]);
  });

  it('com o mesmo valor exato em outra compra, a folga dos centavos não conta', async () => {
    await receber([
      cinema(5, MEU!, { data: '2026-12-05', compradaEm: '2026-12-05', valor: 10000 }), cinema(10, DA_ANA!, { valor: 3334, parcelas: 3 }),
      volta(20, null, { valor: 10000 })]);
    await lancarTodas();
    expect(await quem()).toBe('05 eu, 10 Ana, 20 eu');
  });
});

describe('o final ao reconhecer compras', () => {
  beforeEach(() => ligar());
  const onibus = { descricao: 'BILHETE DO ONIBUS', valor: 440 };

  it('a mesma passagem, uma em cada cartão, são duas, mesmo com uma ainda pendente', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.responderFinais(cartao, [MEU!], null);
    await receber([compra(onibus), compra({ ...onibus, final: DA_ANA!, pendente: true })]);
    expect((await novas()).map((c) => c.duvida)).toEqual([null, null]);
    await lancarTodas();
    expect(await parteDe('Ana')).toEqual([440, 0, 440, false]);
    expect(await contas()).toMatchObject({ sai: 440 });
  });

  it('sem resposta sobre os finais, pergunta e diz quais são', async () => {
    await receber([compra(onibus), compra({ ...onibus, final: DA_ANA!, pendente: true })]);
    expect((await novas()).map((c) => c.duvida).filter(Boolean)).toEqual([
      'Parece a mesma que o banco também mostrou por R$\u00a04,40. Se for, deixe de fora. Uma é do cartão final 5678 e a outra, do 1234.',
    ]);
  });

  const parcelas = (finais: string[], t: Partial<Transacao> = {}) => finais.map((final, i) => compra({
    descricao: `LOJA DO PEDAL ${i + 1}/${finais.length}`, valor: 20000, compradaEm: '2026-12-10', parcela: i + 1, parcelas: finais.length,
    data: i === 0 ? '2026-12-10' : `2027-${String(i).padStart(2, '0')}-05`, final, ...t,
  }));

  it('trocar o cartão no meio das parcelas não faz a compra virar duas', async () => {
    const lidas = parcelas([MEU!, MEU!, NOVO!, NOVO!]);
    expect(agrupar(lidas)).toMatchObject([{ parcelas: 4, valor: 80000, final: MEU }]);
    await receber(lidas.map((t) => ({ ...t, final: null })));
    await lancarTodas();
    await receber(lidas);
    expect(await novas()).toEqual([]);
    expect(await repo.totalDaFatura(cartao, '2027-02')).toBe(20000);
  });

  it('a mesma parcelada, uma de cada pessoa, são duas inteiras', () => {
    const [minhas, dela] = [parcelas([MEU!, MEU!, MEU!]), parcelas([DA_ANA!, DA_ANA!, DA_ANA!])];
    const lidas = agrupar([minhas[0]!, dela[0]!, dela[1]!, minhas[1]!, dela[2]!, minhas[2]!]);
    expect(lidas.map((c) => [c.final, c.valor, c.ids.length])).toEqual([[MEU, 60000, 3], [DA_ANA, 60000, 3]]);
    expect(lidas[0]!.ids).toEqual(minhas.map((t) => t.id));
  });

  it('a parcelada de cada pessoa não se mistura quando só uma já foi cobrada', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    const [minhas, dela] = [parcelas([MEU!, MEU!, MEU!], { pendente: true }), parcelas([DA_ANA!, DA_ANA!, DA_ANA!], { pendente: true })];
    await receber([...minhas, ...dela]);
    await lancarTodas();
    await receber([{ ...minhas[0]!, pendente: false }, ...minhas.slice(1), ...dela]);
    expect((await repo.comprasDoBanco()).map((c) => [c.final, c.valor, c.ids.length, c.donoDoLancado])).toEqual([[MEU, 60000, 3, null], [DA_ANA, 60000, 3, ana]]);
    expect(await novas()).toEqual([]);
  });

  it('a mensalidade do mês seguinte não toma a parcela da anterior quando o cartão é trocado', async () => {
    const consulta = (compradaEm: string, segunda: string, finais: string[]) => finais.map((final, i) => compra({
      descricao: `CLINICA SOL 0${i + 1}/02`, valor: 15000, parcela: i + 1, parcelas: 2, compradaEm, data: i === 0 ? compradaEm : segunda, final, pendente: true,
    }));
    const [novembro, dezembro] = [consulta('2026-11-10', '2026-12-05', [MEU!, NOVO!]), consulta('2026-12-10', '2027-01-05', [NOVO!, NOVO!])];
    // Depois de cobrada, a parcela para de dizer o dia da compra.
    novembro[1] = { ...novembro[1]!, pendente: false, compradaEm: null };
    expect(agrupar([...novembro, dezembro[0]!]).map((c) => [c.dia, c.ids])).toEqual([
      ['2026-11-10', novembro.map((t) => t.id)], ['2026-12-10', [dezembro[0]!.id]],
    ]);
  });

  it('dois iguais lançados à mão, um de cada pessoa: sem resposta sobre os finais, pergunta em vez de trocar os dois', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.criarLancamento(manual({ descricao: 'Padaria do Largo' }));
    await repo.criarLancamento(manual({ descricao: 'Padaria do Largo', pessoaId: ana }));
    await receber([compra({ final: DA_ANA! }), compra()]);
    expect((await novas()).map((c) => c.parecidos.length)).toEqual([2, 2]);
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    expect(await novas()).toEqual([]);
    expect(await naFatura()).toEqual([['Padaria do Largo', 1250, null], ['Padaria do Largo', 1250, 'Ana']]);
  });

  it('três pessoas e dois iguais à mão: a ordem das respostas não troca de quem é cada um', async () => {
    const [ana, bia] = [await repo.criarPessoa('Ana'), await repo.criarPessoa('Bia')];
    await repo.criarLancamento(manual({ pessoaId: bia }));
    await repo.criarLancamento(manual());
    await receber([compra(), compra({ final: DA_ANA! })]);
    await repo.responderFinais(cartao, [MEU!], ana);
    await repo.responderFinais(cartao, [DA_ANA!], bia);
    expect(await naFatura()).toEqual([['Padaria', 1250, 'Ana'], ['Padaria', 1250, 'Bia']]);
  });

  it('a parcelada antiga não passa para a outra pessoa quando a primeira parcela sai da leitura', async () => {
    await repo.responderFinais(cartao, [DA_ANA!], await repo.criarPessoa('Ana'));
    await repo.responderFinais(cartao, [MEU!], null);
    const parcelada = (final: string, dia: string, meses: string[]) => meses.map((data, i) => compra({
      descricao: 'CLINICA SOL', valor: 20000, data, parcela: i + 1, parcelas: 3, final,
      // Depois de cobradas, as seguintes deixam de dizer o dia da compra.
      ...(i === 0 ? { compradaEm: dia } : { compradaEm: null, motivo: 'dia' as const }) }));
    const minha = parcelada(MEU!, '2026-12-01', ['2026-12-01', '2027-01-01', '2027-02-01']);
    const dela = parcelada(DA_ANA!, '2026-12-20', ['2026-12-20', '2027-01-20', '2027-02-20']);
    await receber([minha[0]!, dela[0]!]);
    await lancarTodas();
    const quem = async () => (await repo.comprasDoBanco()).map((c) => [c.dia, c.final]).sort();
    const certo = [['2026-12-01', MEU], ['2026-12-20', DA_ANA]];
    expect(await quem()).toEqual(certo);
    await receber([minha[1]!, minha[2]!, ...dela], '2026-12-05');
    expect(await quem()).toEqual(certo);
  });

  it('com outro cartão e outros códigos, o que já foi decidido não volta', async () => {
    await receber([compra(), compra({ descricao: 'MERCADO DA VILA', valor: 9000 })]);
    const [mercado] = (await novas()).filter((c) => c.valor === 9000);
    await repo.deixarDeFora(mercado!.id);
    await lancarTodas();
    await receber([compra({ final: NOVO! }), compra({ descricao: 'MERCADO DA VILA', valor: 9000, final: NOVO! })]);
    expect(await novas()).toEqual([]);
    expect((await repo.comprasDoBanco()).map((c) => [c.valor, c.situacao, c.final]).sort()).toEqual([[1250, 'lancada', NOVO], [9000, 'fora', NOVO]]);
  });

  it('com códigos novos, cada uma das iguais continua com o seu dono', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await receber([compra(onibus), compra({ ...onibus, final: DA_ANA! })]);
    await lancarTodas();
    const antes = (await repo.comprasDoBanco()).map((c) => [c.id, c.final, c.donoDoLancado]);
    await receber([compra({ ...onibus, final: DA_ANA! }), compra(onibus)]);
    expect((await repo.comprasDoBanco()).map((c) => [c.id, c.final, c.donoDoLancado])).toEqual(antes);
  });
});

describe('editar o que já foi lançado', () => {
  it('em outro cartão vale a resposta de lá, e o escolhido à mão não muda', async () => {
    const [ana, outro] = [await repo.criarPessoa('Ana'), await repo.criarMeio('Outro', 'credito', CICLO)];
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    const id = await repo.criarLancamento(manual(), { cnpj: null, loja: null, finalDoCartao: DA_ANA! });
    expect(await repo.lancamento(id)).toMatchObject({ donoNome: 'Ana' });
    expect(await repo.donoGravado(id)).toEqual({ final: DA_ANA, escolhido: 0 });
    // Lá ninguém respondeu: volta a ser de quem usa o app, como em um lançamento novo.
    await repo.editarLancamento(id, manual({ meioId: outro }));
    expect(await repo.lancamento(id)).toMatchObject({ donoNome: null });
    await repo.editarLancamento(id, manual());
    expect(await repo.lancamento(id)).toMatchObject({ donoNome: 'Ana' });
    await repo.definirDono(id, ana);
    await repo.editarLancamento(id, manual({ meioId: outro }));
    expect(await repo.lancamento(id)).toMatchObject({ donoNome: 'Ana' });
  });
});

describe('o que ficou de fora antes de dar para separar', () => {
  it('volta para conferir, menos o que é repetição ou pagamento', async () => {
    await ligar();
    const lidas = [
      compra({ descricao: 'LOJA A', valor: 30000, final: DA_ANA! }), compra({ descricao: 'LOJA B', valor: 5000, final: DA_ANA! }),
      compra({ descricao: 'LOJA C', valor: 100, final: MEU! }), compra({ descricao: 'PAGAMENTO', tipo: 'receita', valor: 700, final: DA_ANA!, motivo: 'fatura' }),
    ];
    await receber(lidas);
    const achar = async (valor: number) => (await repo.comprasDoBanco()).find((c) => c.valor === valor)!;
    await repo.deixarDeFora((await achar(30000)).id);
    await repo.deixarDeFora((await achar(100)).id);
    await lancarTodas();
    await repo.removerLancamento((await achar(5000)).lancamentoId!);
    const fora = await repo.foraDoFinal(cartao, DA_ANA!);
    expect(fora.map((c) => c.valor).sort()).toEqual([30000, 5000]);
    await repo.trazerDeVolta(fora.map((c) => c.id));
    expect((await novas()).map((c) => c.valor).sort()).toEqual([30000, 5000]);
    expect(await repo.foraDoFinal(cartao, DA_ANA!)).toEqual([]);
  });

  it('a que foi cobrada com outro valor volta uma vez só', async () => {
    await ligar();
    const bistro = { descricao: 'BISTRO', final: DA_ANA! };
    const [reserva, cobrada] = [compra({ ...bistro, valor: 10000, pendente: true }), compra({ ...bistro, valor: 11000 })];
    await receber([reserva]);
    await repo.deixarDeFora((await novas())[0]!.id);
    await receber([reserva, cobrada]);
    await repo.deixarDeFora((await novas())[0]!.id);
    const fora = async () => (await repo.foraDoFinal(cartao, DA_ANA!)).map((c) => c.valor);
    expect(await fora()).toEqual([10000]);
    await receber([cobrada]);
    expect(await fora()).toEqual([11000]);
  });

  it('a que tinha mudado de valor volta pronta para lançar', async () => {
    await ligar();
    const reserva = compra({ descricao: 'BISTRO', valor: 10000, final: DA_ANA! });
    await receber([reserva]);
    await lancarTodas();
    await receber([{ ...reserva, valor: 11000 }]);
    await repo.removerLancamento((await repo.comprasDoBanco())[0]!.lancamentoId!);
    await repo.trazerDeVolta((await repo.foraDoFinal(cartao, DA_ANA!)).map((c) => c.id));
    await lancarTodas();
    expect(await naFatura()).toEqual([['Bistro', 11000, null]]);
  });
});

describe('quanto falta receber', () => {
  let ana: number;
  beforeEach(async () => {
    ana = await repo.criarPessoa('Ana');
    await repo.criarLancamento(manual({ valor: 50000, pessoaId: ana }));
  });

  it('recebe em partes, mostra o que sobrou para devolver e desfaz', async () => {
    expect(await parteDe('Ana')).toEqual([50000, 0, 50000, false]);
    await repo.registrarAcerto(ana, cartao, JANEIRO, 30000);
    await repo.registrarAcerto(ana, cartao, JANEIRO, 25000);
    expect(await parteDe('Ana')).toEqual([50000, 55000, -5000, false]);
    await repo.registrarAcerto(ana, cartao, JANEIRO, -5000);
    expect(await parteDe('Ana')).toEqual([50000, 50000, 0, false]);
    // O que ela manda não é receita: a parte dela já não estava nos gastos.
    expect(await contas()).toMatchObject({ entra: 0, sai: 0 });
    await repo.desfazerAcerto(ana, cartao, JANEIRO);
    expect(await parteDe('Ana')).toEqual([50000, 0, 50000, false]);
  });

  it('a compra que muda de fatura deixa à vista o que já foi recebido', async () => {
    await repo.registrarAcerto(ana, cartao, JANEIRO, 50000);
    const [item] = await repo.itensDaFatura(cartao, JANEIRO);
    await repo.editarLancamento(item!.lancamentoId, manual({ valor: 50000, ajusteFatura: 1 }));
    expect([await parteDe('Ana'), await parteDe('Ana', '2027-02')]).toEqual([[0, 50000, -50000, false], [50000, 0, 50000, false]]);
  });

  it('não some com a fatura paga ao banco nem com o cartão removido', async () => {
    vi.setSystemTime(new Date('2026-12-29T12:00:00'));
    await repo.marcarFatura(cartao, JANEIRO, true);
    await repo.removerMeio(cartao);
    expect(await parteDe('Ana')).toEqual([50000, 0, 50000, true]);
  });

  it('o que venceu antes do cadastro do cartão, ou bem antes do da pessoa, já foi acertado', async () => {
    await repo.criarLancamento(manual({ valor: 100, data: '2026-10-20', pessoaId: ana }));
    expect(await parteDe('Ana', '2026-11')).toEqual([100, 0, null, true]);
    vi.setSystemTime(new Date('2027-02-10T12:00:00'));
    const bia = await repo.criarPessoa('Bia');
    await repo.criarLancamento(manual({ valor: 200, pessoaId: bia }));
    await repo.criarLancamento(manual({ valor: 300, data: '2027-01-10', pessoaId: bia }));
    expect([await parteDe('Bia'), await parteDe('Bia', '2027-02')]).toEqual([[200, 0, null, true], [300, 0, 300, true]]);
    expect(await parteDe('Ana')).toEqual([50000, 0, 50000, true]);
  });
});

describe('quem deixa de usar o cartão', () => {
  it('com compras, só sai das listas: os meses passados e o que falta receber continuam', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.criarLancamento(manual({ valor: 50000 }), { cnpj: null, loja: null, finalDoCartao: DA_ANA! });
    await repo.registrarAcerto(ana, cartao, JANEIRO, 20000);
    await repo.removerPessoa(ana);
    expect(await repo.pessoas()).toEqual([]);
    expect(await contas()).toMatchObject({ sai: 0, dosOutros: [{ nome: 'Ana', total: 50000 }] });
    expect(await parteDe('Ana')).toEqual([50000, 20000, 30000, false]);
    // O final volta a ficar sem resposta, em vez de virar do dono do app sem ninguém dizer.
    expect((await repo.finaisDoCartao(cartao))[0]).not.toHaveProperty('donoId');
    expect(await repo.criarPessoa('ana')).toBe(ana);
    expect(await repo.pessoas()).toEqual([{ id: ana, nome: 'ana' }]);
  });

  it('dizer depois que o final agora é seu não muda os meses que já eram dela', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    const comFinal = { cnpj: null, loja: null, finalDoCartao: DA_ANA! };
    await repo.criarLancamento(manual({ valor: 50000 }), comFinal);
    await repo.registrarAcerto(ana, cartao, JANEIRO, 50000);
    await repo.removerPessoa(ana);
    await repo.responderFinais(cartao, [DA_ANA!], null);
    expect([await parteDe('Ana'), (await contas()).sai]).toEqual([[50000, 50000, 0, false], 0]);
    await repo.criarLancamento(manual({ valor: 700 }), comFinal);
    expect(await contas()).toMatchObject({ sai: 700 });
  });

  it('o lançamento em andamento volta a ser de quem usa o app', async () => {
    const [ana, bia] = [await repo.criarPessoa('Ana'), await repo.criarPessoa('Bia')];
    rascunho.guardar({ dados: manual({ pessoaId: ana }), nota: null, conferir: {}, digitado: { valor: 1250, pessoaId: ana } });
    esquecerPessoa(bia);
    expect(rascunho.ler()?.dados.pessoaId).toBe(ana);
    await repo.removerPessoa(ana);
    esquecerPessoa(ana);
    await repo.criarLancamento(rascunho.ler()!.dados);
    expect(await naFatura()).toEqual([['Padaria', 1250, null]]);
    rascunho.descartar();
  });

  it('sem compra nenhuma, é apagado', async () => {
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, [DA_ANA!], ana);
    await repo.removerPessoa(ana);
    expect(await banco.getAllAsync('SELECT * FROM pessoas', [])).toEqual([]);
  });

  it('um cartão sem lançamentos sai mesmo com o final respondido', async () => {
    await repo.responderFinais(cartao, [DA_ANA!], await repo.criarPessoa('Ana'));
    await repo.removerMeio(cartao);
    expect(await repo.meio(cartao)).toBeNull();
  });
});

describe('quando perguntar de quem é o final', () => {
  const pergunta = async () => (await finaisSemDono(repo)).map((c) => [c.finais.map((f) => f.final), c.temOutraPessoa]);
  beforeEach(() => ligar());

  it('com um final só, não há o que perguntar', async () => {
    await receber([compra(), compra({ descricao: 'POSTO' })]);
    expect(await pergunta()).toEqual([]);
  });

  it('quem usa sozinho responde uma vez, e o próximo virtual não pergunta de novo', async () => {
    await receber([compra(), compra({ final: DA_ANA! })]);
    expect(await pergunta()).toEqual([[[MEU, DA_ANA], false]]);
    await repo.responderFinais(cartao, [MEU!, DA_ANA!], null);
    await receber([compra(), compra({ final: DA_ANA! }), compra({ final: NOVO! })]);
    expect(await pergunta()).toEqual([]);
  });

  it('com outra pessoa no cartão, um final novo pode ser de qualquer um', async () => {
    await receber([compra(), compra({ final: DA_ANA! })]);
    await repo.responderFinais(cartao, [DA_ANA!], await repo.criarPessoa('Ana'));
    await repo.responderFinais(cartao, [MEU!], null);
    expect(await pergunta()).toEqual([]);
    await receber([compra(), compra({ final: DA_ANA! }), compra({ final: NOVO! })]);
    expect(await pergunta()).toEqual([[[NOVO], true]]);
  });
});

it('quem já usava o app não perde nada, e o cartão é lido de novo para trazer os finais', async () => {
  const antigo = bancoEmMemoria();
  await migrar(antigo, 7);
  await antigo.execAsync(`
    INSERT INTO meios (id, nome, tipo, dia_fechamento, dia_vencimento, criado_em) VALUES (1, 'Cartão', 'credito', 28, 5, '2026-12-01');
    INSERT INTO meios (id, nome, tipo, criado_em) VALUES (2, 'Conta', 'conta', '2026-12-01');
    INSERT INTO lancamentos (id, tipo, descricao, valor_centavos, data, meio_id) VALUES (1, 'gasto', 'Padaria', 1250, '2026-12-20', 1);
    INSERT INTO parcelas (lancamento_id, numero, valor_centavos, competencia) VALUES (1, 1, 1250, '2027-01');
    INSERT INTO pluggy_conexoes (id, item_id, instituicao) VALUES (1, 'item-1', 'Banco');
    INSERT INTO pluggy_contas (conta_id, conexao_id, meio_id, desde, lida_em) VALUES ('c1', 1, 1, '2026-12-01', 'ontem'), ('c2', 1, 2, '2026-12-01', 'ontem');
    INSERT INTO compras_do_banco (id, conta_id, meio_id, tipo, descricao, valor_centavos, parcelas, dia, pendente, situacao, lancamento_id)
      VALUES (1, 'c1', 1, 'gasto', 'PADARIA', 1250, 1, '2026-12-20', 0, 'lancada', 1);`);
  await migrar(antigo);
  const depois = new Repositorio(antigo);
  expect((await depois.contasLigadas()).map((c) => [c.contaId, c.lidaEm])).toEqual([['c1', null], ['c2', 'ontem']]);
  expect(await depois.lancamento(1)).toMatchObject({ valor: 1250, donoId: null });
  expect(await depois.totalDaFatura(1, JANEIRO)).toBe(1250);
  expect(await antigo.getAllAsync('PRAGMA foreign_key_check', [])).toEqual([]);

  const ana = await depois.criarPessoa('Ana');
  await depois.responderFinais(1, [DA_ANA!], ana);
  await depois.receberDoBanco('c1', '2026-11-29', agrupar([compra({ descricao: 'PADARIA', final: DA_ANA! })]), 'hoje');
  expect(await depois.lancamento(1)).toMatchObject({ donoNome: 'Ana' });
  expect((await depois.comprasDoBanco()).length).toBe(1);
});
