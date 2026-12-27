import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { comoPagamentoDe, contaDoGasto, contasAPagar, proximoVencimento, jaLancadosQuePagam, lerContas, ocorrenciaDe } from '@/dados/contas';
import { migrar } from '@/dados/esquema';
import { faturasDeAgora, resumo } from '@/dados/panorama';
import { Repositorio, type DadosDaContaFixa, type DadosDoLancamento } from '@/dados/repositorio';
import { agrupar, type Transacao } from '@/dominio/comprasDoBanco';
import { compraParaLancar, comprasParaLancar, contaCerta } from '@/pluggy/compras';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

// Tudo inventado: nenhum nome, valor ou documento aqui veio de uma conta real.
let repo: Repositorio;
let cartao: number;
let conta: number;
let casa: number;
const irPara = (dia: string) => vi.setSystemTime(new Date(`${dia}T12:00:00`));
const HOJE = '2026-12-12';

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-11-01T12:00:00'), toFake: ['Date'] });
  const banco = bancoEmMemoria();
  await migrar(banco);
  repo = new Repositorio(banco);
  cartao = await repo.criarMeio('Cartão', 'credito', { diaFechamento: 28, diaVencimento: 5 });
  conta = await repo.criarMeio('Conta', 'conta', null);
  await repo.criarConexao('item-1', 'Banco');
  await repo.ligarConta({ contaId: 'c1', conexaoId: 1, meioId: conta, desde: '2026-12-01' });
  await repo.ligarConta({ contaId: 'c2', conexaoId: 1, meioId: cartao, desde: '2026-12-01' });
  casa = (await repo.categorias()).find((c) => c.nome === 'Casa')!.id;
  irPara('2026-12-01');
});
afterEach(() => { vi.useRealTimers(); });

const fixa = (d: Partial<DadosDaContaFixa> = {}) => repo.criarContaFixa({ descricao: 'Internet', valor: 10000, dia: 15, meioId: conta, categoriaId: casa, ...d });
const gasto = (d: Partial<DadosDoLancamento> = {}): DadosDoLancamento =>
  ({ tipo: 'gasto', descricao: 'Internet', valor: 10000, data: '2026-12-14', meioId: conta, categoriaId: null, parcelas: 1, ajusteFatura: 0, ...d });
let codigo = 0;
const saiu = (t: Partial<Transacao> = {}): Transacao => {
  const data = t.data ?? '2026-12-14';
  return { id: `e${++codigo}`, tipo: 'gasto', descricao: 'PAG BOLETO INTERNET', valor: 10000, data, compradaEm: data, parcela: 1, parcelas: 1, pendente: false, ramo: null, final: null,
    operacao: null, documento: null, motivo: null, ...t };
};
const receber = (transacoes: Transacao[], contaId = 'c1') => repo.receberDoBanco(contaId, '2026-11-29', agrupar(transacoes), 'agora');
const novas = async () => (await comprasParaLancar(repo)).filter((c) => c.situacao === 'nova');
const mes = (inicio: string, fim: string) => ({ inicio, fim });
const DEZEMBRO = mes('2026-12-01', '2027-01-01');
const aPagar = async (hoje = HOJE, periodo = DEZEMBRO) => (await contasAPagar(repo, periodo, hoje)).itens.map((i) => `${i.conta.descricao} ${i.mes} ${i.conta.valor} ${i.situacao}`);
const valorDa = async (id: number) => (await repo.contasFixas()).find((c) => c.id === id)?.valor;

describe('a sobra', () => {
  it('desconta o que ainda vai vencer, e troca a previsão pelo que foi pago', async () => {
    await repo.criarEntradaFixa({ descricao: 'Salário', valor: 500000, dia: 1, fimDeSemana: 'mantem', meioId: conta });
    const id = await fixa();
    const contasDe = async () => { const { sai, sobra, aPagar: { total }, fixasPorMes } = await resumo(repo, null, HOJE); return { sai, sobra, total, fixasPorMes }; };
    expect(await contasDe()).toEqual({ sai: 0, sobra: 490000, total: 10000, fixasPorMes: 10000 });
    const pago = await repo.criarLancamento(gasto({ valor: 12000, contaFixa: { contaId: id, mes: '2026-12' } }));
    // O último valor pago passa a ser o previsto.
    expect(await contasDe()).toEqual({ sai: 12000, sobra: 488000, total: 0, fixasPorMes: 12000 });
    expect((await resumo(repo, '2027-01', HOJE)).sobra).toBe(488000);
    await repo.removerLancamento(pago);
    expect(await contasDe()).toEqual({ sai: 0, sobra: 490000, total: 10000, fixasPorMes: 10000 });
  });

  it('um período que já passou não tem nada a pagar', async () => {
    await fixa();
    expect(await aPagar('2027-01-05')).toEqual([]);
    expect(await aPagar('2027-01-05', mes('2027-01-01', '2027-02-01'))).toEqual(['Internet 2026-12 10000 vencida', 'Internet 2027-01 10000 a-vencer']);
  });

  it('no cartão, sai com a fatura e não muda o total dela', async () => {
    irPara('2026-12-02');
    await fixa({ descricao: 'Filmes', valor: 4000, dia: 20, meioId: cartao });
    const abertas = async (hoje: string) => (await faturasDeAgora(repo, hoje, null)).filter((f) => f.situacao === 'aberta').map((f) => [f.competencia, f.total, f.previsto]);
    expect(await aPagar()).toEqual([]);
    expect(await aPagar(HOJE, mes('2027-01-01', '2027-02-01'))).toEqual(['Filmes 2026-12 4000 a-vencer']);
    expect(await abertas(HOJE)).toEqual([['2027-01', 0, 4000]]);
    // Não veio até fechar: a cobrança passa para a fatura seguinte, com a do próprio mês.
    expect(await abertas('2026-12-29')).toEqual([['2027-02', 0, 8000]]);
    await repo.criarLancamento(gasto({ descricao: 'Filmes', valor: 4000, data: '2026-12-20', meioId: cartao, contaFixa: { contaId: 1, mes: '2026-12' } }));
    expect(await abertas('2026-12-21')).toEqual([['2027-01', 4000, 0]]);
  });
});

describe('responder', () => {
  it('este mês não tem, e voltar a contar', async () => {
    const id = await fixa();
    await repo.dispensarConta(id, ['2026-12']);
    expect(await contasAPagar(repo, DEZEMBRO, HOJE)).toMatchObject({ itens: [{ situacao: 'dispensada' }], total: 0 });
    await repo.voltarAContar({ contaId: id, mes: '2026-12' });
    expect(await aPagar()).toEqual(['Internet 2026-12 10000 a-vencer']);
  });

  it('depois de dois meses sem aparecer, pergunta se ainda paga, e a resposta vale para os que passaram', async () => {
    const id = await fixa();
    expect(await aPagar('2027-01-20', mes('2027-01-01', '2027-02-01'))).toEqual(['Internet 2027-01 10000 esquecida']);
    const [item] = (await contasAPagar(repo, mes('2027-01-01', '2027-02-01'), '2027-01-20')).itens;
    expect(item!.semAparecer).toEqual(['2027-01', '2026-12']);
    // "Ainda pago" responde os mais antigos. O último continua por pagar.
    await repo.dispensarConta(id, item!.semAparecer.slice(1));
    expect(await aPagar('2027-01-20', mes('2027-01-01', '2027-02-01'))).toEqual(['Internet 2027-01 10000 vencida']);
  });

  it('encerrar tira a previsão, e o que foi pago continua dizendo de que conta era', async () => {
    const [semPagar, paga] = [await fixa({ descricao: 'Academia' }), await fixa()];
    const pago = await repo.criarLancamento(gasto({ contaFixa: { contaId: paga, mes: '2026-12' } }));
    for (const id of [semPagar, paga]) await repo.encerrarContaFixa(id);
    expect((await repo.contasFixas()).map((c) => [c.descricao, c.encerradaEm])).toEqual([['Internet', '2026-12-01']]);
    expect(await repo.lancamento(pago)).toMatchObject({ contaFixaId: paga, contaFixaMes: '2026-12' });
    expect(await aPagar(HOJE, mes('2027-01-01', '2027-02-01'))).toEqual([]);
  });

  it('o valor novo vale dali em diante, até o próximo pagamento', async () => {
    const id = await fixa();
    await repo.criarLancamento(gasto({ valor: 11000, contaFixa: { contaId: id, mes: '2026-12' } }));
    await repo.editarContaFixa(id, { descricao: 'Internet nova', valor: 15000, dia: 10, meioId: conta, categoriaId: null });
    expect([await valorDa(id), (await repo.contasFixas())[0]!.descricao]).toEqual([15000, 'Internet nova']);
    await repo.criarLancamento(gasto({ valor: 15500, data: '2027-01-10', contaFixa: { contaId: id, mes: '2027-01' } }));
    expect(await valorDa(id)).toBe(15500);
  });
});

describe('a do cartão que parou de vir', () => {
  it('pede resposta no período de hoje, e só pesa no da próxima fatura', async () => {
    await fixa({ descricao: 'Filmes', valor: 4000, dia: 10, meioId: cartao });
    const ver = async (periodo: { inicio: string; fim: string }) => { const { itens, total } = await contasAPagar(repo, periodo, '2026-12-20'); return [itens.map((i) => [i.mes, i.situacao, i.soma]), total]; };
    expect(await ver(DEZEMBRO)).toEqual([[['2026-12', 'vencida', false]], 0]);
    expect(await ver(mes('2027-01-01', '2027-02-01'))).toEqual([[['2026-12', 'vencida', true]], 4000]);
    // A resposta continua à vista, para dar para desfazer no mesmo lugar.
    await repo.dispensarConta(1, ['2026-12']);
    expect(await ver(DEZEMBRO)).toEqual([[['2026-12', 'dispensada', false]], 0]);
  });
});

describe('o próximo vencimento', () => {
  it('não é a cobrança do cartão que já passou, e ainda pode aparecer', async () => {
    await fixa({ descricao: 'Filmes', valor: 4000, dia: 3, meioId: cartao });
    await fixa({ descricao: 'Aluguel', valor: 145000, dia: 28 });
    const proximo = async (hoje: string) => {
      const { itens } = await contasAPagar(repo, mes('2027-02-01', '2027-03-01'), hoje);
      return [itens.filter((i) => i.situacao === 'a-vencer').length, proximoVencimento(itens, hoje)?.conta.descricao];
    };
    expect([await proximo('2027-01-03'), await proximo('2027-01-05')]).toEqual([[2, 'Filmes'], [2, 'Aluguel']]);
  });
});

describe('mudar o dia', () => {
  const editar = (id: number, dia: number) => repo.editarContaFixa(id, { descricao: 'Internet', valor: 10000, dia, meioId: conta, categoriaId: null });

  it('não traz de volta um mês que já não contava', async () => {
    irPara('2026-11-10');
    const id = await fixa({ dia: 5 });
    irPara('2026-12-10');
    await repo.criarLancamento(gasto({ data: '2026-12-05', contaFixa: { contaId: id, mes: '2026-12' } }));
    await editar(id, 28);
    expect([await aPagar('2026-12-10'), await repo.contasDispensadas()]).toEqual([[], []]);
    expect(await aPagar('2026-12-10', mes('2027-01-01', '2027-02-01'))).toEqual(['Internet 2027-01 10000 a-vencer']);
  });

  it('o atrasado que ainda contava continua contando, e corrigir o dia no cadastro não perde o mês', async () => {
    irPara('2026-11-10');
    const id = await fixa({ dia: 15 });
    irPara('2026-12-10');
    await editar(id, 20);
    expect(await aPagar('2026-12-10')).toEqual(['Internet 2026-11 10000 vencida', 'Internet 2026-12 10000 a-vencer']);
    const outra = await repo.criarContaFixa({ descricao: 'Luz', valor: 5000, dia: 5, meioId: conta, categoriaId: null });
    await repo.editarContaFixa(outra, { descricao: 'Luz', valor: 5000, dia: 25, meioId: conta, categoriaId: null });
    expect((await aPagar('2026-12-10')).filter((i) => i.startsWith('Luz'))).toEqual(['Luz 2026-12 5000 a-vencer']);
  });
});

it('dizer por engano que o final é de outra pessoa não desliga os pagamentos', async () => {
  const id = await fixa({ descricao: 'Filmes', valor: 4000, meioId: cartao });
  await receber([saiu({ descricao: 'NETFLIX.COM', valor: 4000, final: '1234' })], 'c2');
  const [compra] = await novas();
  await repo.lancarCompra(compra!, comoPagamentoDe(compra!.dados, compra!.contas[0]!));
  const ana = await repo.criarPessoa('Ana');
  const estado = async () => { const { todas, pagamento } = await lerContas(repo); return [[...todas[0]!.chaves], !!pagamento({ contaId: id, mes: '2026-12' })]; };
  const antes = await estado();
  expect(antes).toEqual([['FILMES', 'NETFLIX'], true]);
  await repo.responderFinais(cartao, ['1234'], ana);
  expect(await estado()).toEqual([['FILMES'], false]);
  await repo.responderFinais(cartao, ['1234'], null);
  expect(await estado()).toEqual(antes);
  // Se outro gasto pagou o mês nesse meio tempo, é ele que fica.
  await repo.responderFinais(cartao, ['1234'], ana);
  const outro = await repo.criarLancamento(gasto({ descricao: 'Filmes', valor: 4100, contaFixa: { contaId: id, mes: '2026-12' } }));
  await repo.responderFinais(cartao, ['1234'], null);
  expect((await repo.pagamentosDeContas()).map((p) => p.lancamentoId)).toEqual([outro]);
});

describe('no lançamento', () => {
  it('"Repete todo mês" cria a conta, e o gasto já é o pagamento deste mês', async () => {
    await repo.criarLancamento(gasto({ valor: 9900, contaFixa: 'nova' }));
    expect(await repo.contasFixas()).toMatchObject([{ descricao: 'Internet', valor: 9900, dia: 14, meioId: conta }]);
    expect([await aPagar(), await aPagar(HOJE, mes('2027-01-01', '2027-02-01'))]).toEqual([[], ['Internet 2027-01 9900 a-vencer']]);
  });

  it('"Repete todo mês" com a data mais para a frente só começa ali', async () => {
    await repo.criarLancamento(gasto({ data: '2027-01-20', contaFixa: 'nova' }));
    expect([await aPagar(), await aPagar(HOJE, mes('2027-01-01', '2027-03-01'))]).toEqual([[], ['Internet 2027-02 10000 a-vencer']]);
  });

  it('o mesmo vale para o gasto que já existia', async () => {
    const id = await repo.criarLancamento(gasto({ data: '2027-01-20' }));
    await repo.criarContaFixa({ descricao: 'Internet', valor: 10000, dia: 20, meioId: conta, categoriaId: null }, { lancamentoId: id, mes: '2027-01' });
    expect([await aPagar(), await aPagar(HOJE, mes('2027-01-01', '2027-03-01'))]).toEqual([[], ['Internet 2027-02 10000 a-vencer']]);
  });

  it('o que ainda vai acontecer é comparado com o mês dele', async () => {
    await fixa({ dia: 20 });
    const qual = async (dia: string) => (await contaDoGasto(repo, { descricao: 'Internet', documento: null, valor: 10000, dia, noCredito: false }, HOJE))?.mes;
    expect([await qual('2026-12-20'), await qual('2027-01-10'), await qual('2027-01-20')]).toEqual(['2026-12', '2027-01', '2027-01']);
  });

  it('o gasto de outra pessoa não paga a conta, e o app diz', async () => {
    const id = await fixa({ meioId: cartao });
    const daAna = await repo.criarLancamento(gasto({ meioId: cartao, pessoaId: await repo.criarPessoa('Ana') }));
    await expect(repo.pagarConta(daAna, { contaId: id, mes: '2026-12' })).rejects.toThrow('Este gasto não pode pagar a conta.');
  });

  it('nem vira uma conta fixa do dono', async () => {
    const daAna = await repo.criarLancamento(gasto({ meioId: cartao, pessoaId: await repo.criarPessoa('Ana') }));
    const dados = { descricao: 'Música', valor: 10000, dia: 14, meioId: cartao, categoriaId: null };
    await expect(repo.criarContaFixa(dados, { lancamentoId: daAna, mes: '2026-12' })).rejects.toThrow('Este gasto não pode pagar a conta.');
    expect(await repo.contasFixas()).toEqual([]);
  });

  it('"Repete todo mês" em um gasto de antes do cadastro acha a conta que já existe', async () => {
    irPara(HOJE);
    await fixa({ dia: 5 });
    const antigo = { descricao: 'Internet', documento: null, valor: 10000, dia: '2026-12-05', noCredito: false };
    expect(await contaDoGasto(repo, antigo, HOJE)).toBeNull();
    const achada = await contaDoGasto(repo, antigo, HOJE, true);
    expect(achada).toMatchObject({ mes: '2026-12', conta: { descricao: 'Internet' } });
    await repo.criarLancamento(gasto({ data: '2026-12-05', contaFixa: ocorrenciaDe(achada!) }));
    expect([await aPagar(), await aPagar(HOJE, mes('2027-01-01', '2027-02-01'))]).toEqual([[], ['Internet 2027-01 10000 a-vencer']]);
  });

  it('quem paga adiantado, com ou sem "Repete todo mês", paga o mês que está em aberto', async () => {
    await fixa({ dia: 21 });
    const pagar = async (dia: string, repete: boolean) => {
      const achada = await contaDoGasto(repo, { descricao: 'Internet', documento: null, valor: 10000, dia, noCredito: false }, dia, repete);
      return achada && { achada, mes: achada.mes };
    };
    // Novembro é de antes do cadastro, e está mais perto do dia 5 do que o vencimento de dezembro.
    expect([(await pagar('2026-12-05', false))?.mes, (await pagar('2026-12-05', true))?.mes]).toEqual(['2026-12', '2026-12']);
    await repo.criarLancamento(gasto({ data: '2026-12-05', contaFixa: ocorrenciaDe((await pagar('2026-12-05', true))!.achada) }));
    irPara('2027-01-05');
    // Dezembro já foi pago à mão, e também está mais perto.
    expect([(await pagar('2027-01-05', false))?.mes, (await pagar('2027-01-05', true))?.mes]).toEqual(['2027-01', '2027-01']);
  });

  it('"Não é" desliga, e o que deixa de ser um gasto à vista do dono também', async () => {
    const id = await fixa();
    const ligado = gasto({ contaFixa: { contaId: id, mes: '2026-12' } });
    const pago = await repo.criarLancamento(ligado);
    // Sem dizer nada sobre a conta, corrigir o nome não a desliga.
    await repo.editarLancamento(pago, gasto({ descricao: 'Internet da casa' }), false);
    expect(await aPagar()).toEqual([]);
    await repo.editarLancamento(pago, gasto({ contaFixa: null }), false);
    expect(await aPagar()).toEqual(['Internet 2026-12 10000 a-vencer']);
    await repo.editarLancamento(pago, ligado, false);
    await repo.editarLancamento(pago, gasto({ meioId: cartao, parcelas: 3 }), false);
    expect(await aPagar()).toEqual(['Internet 2026-12 10000 a-vencer']);
  });

  it('um mês tem um pagamento só: o segundo fica como um gasto qualquer', async () => {
    const id = await fixa();
    const dois = [await repo.criarLancamento(gasto({ contaFixa: { contaId: id, mes: '2026-12' } })), await repo.criarLancamento(gasto({ valor: 500, contaFixa: { contaId: id, mes: '2026-12' } }))];
    expect((await Promise.all(dois.map((l) => repo.lancamento(l)))).map((l) => l!.contaFixaId)).toEqual([id, null]);
  });

  it('pergunta quando o gasto digitado parece uma conta em aberto', async () => {
    await fixa();
    const digitado = { descricao: 'Net', documento: null, valor: 10200, dia: HOJE, noCredito: false };
    expect(await contaDoGasto(repo, digitado, HOJE)).toMatchObject({ mes: '2026-12', conta: { descricao: 'Internet' } });
    expect(await contaDoGasto(repo, { ...digitado, valor: 2000 }, HOJE)).toBeNull();
  });

  it('ao cadastrar ou responder, acha o que já foi lançado', async () => {
    const lancado = await repo.criarLancamento(gasto({ descricao: 'Boleto da net', data: '2026-12-10' }));
    const id = await fixa();
    const [conhecida] = (await lerContas(repo)).todas;
    expect(await jaLancadosQuePagam(repo, conhecida!, HOJE)).toMatchObject([{ mes: '2026-12', gasto: { id: lancado, nome: 'Boleto da net' } }]);
    expect(await jaLancadosQuePagam(repo, conhecida!, HOJE, '2027-01')).toEqual([]);
    await repo.pagarConta(lancado, { contaId: id, mes: '2026-12' });
    expect([await aPagar(), await jaLancadosQuePagam(repo, conhecida!, HOJE)]).toEqual([[], []]);
  });
});

describe('"Já paguei"', () => {
  const jaPaguei = async (qual = '2026-12', hoje = HOJE) => (await jaLancadosQuePagam(repo, (await lerContas(repo)).todas[0]!, hoje, qual)).map((a) => a.gasto.nome);

  it('mostra primeiro o gasto mais parecido, e não o mais recente', async () => {
    await repo.criarLancamento(gasto({ descricao: 'Boleto da net', data: '2026-12-11' }));
    await repo.criarLancamento(gasto({ descricao: 'Farmácia', valor: 9300, data: '2026-12-14' }));
    await fixa();
    expect(await jaPaguei()).toEqual(['Boleto da net', 'Farmácia']);
  });

  it('acha o que já foi lançado mesmo quando quem cobra mudou de nome no banco', async () => {
    const id = await fixa();
    await receber([saiu({ descricao: 'PAG BOLETO NETMAIS' })]);
    await repo.lancarCompra((await novas())[0]!, gasto({ contaFixa: { contaId: id, mes: '2026-12' } }));
    irPara('2027-01-16');
    await receber([saiu({ descricao: 'PAG BOLETO FIBRA NOVA', data: '2027-01-15' })]);
    const [compra] = await novas();
    expect([compra!.duvida, compra!.paga]).toEqual([null, null]);
    await repo.lancarNovas([{ id: compra!.id, dados: compra!.dados }]);
    expect(await jaPaguei('2027-01', '2027-01-16')).toEqual(['Pag Boleto Fibra Nova']);
  });
});

it('ligar um gasto já lançado leva a categoria dele para a conta', async () => {
  const lancado = await repo.criarLancamento(gasto({ categoriaId: casa }));
  await repo.criarContaFixa({ descricao: 'Internet', valor: 10000, dia: 15, meioId: conta, categoriaId: null }, { lancamentoId: lancado, mes: '2026-12' });
  expect((await repo.contasFixas())[0]!.categoriaId).toBe(casa);
});

describe('o que já foi digitado com outro nome', () => {
  const digitar = (data: string) => repo.criarLancamento(gasto({ descricao: 'Wifi de casa', data }));

  it('no mesmo dia, o banco liga os dois e a conta fica paga', async () => {
    await fixa();
    const id = await digitar('2026-12-14');
    await receber([saiu()]);
    expect([await novas(), await aPagar(), (await repo.lancamento(id))!.contaFixaMes]).toEqual([[], [], '2026-12']);
    // "Não é" vale: a busca seguinte não liga de novo.
    await repo.editarLancamento(id, gasto({ descricao: 'Wifi de casa', contaFixa: null }), false);
    await receber([saiu({ descricao: 'PADARIA', valor: 900 })]);
    expect(await aPagar()).toEqual(['Internet 2026-12 10000 a-vencer']);
  });

  it('em outro dia, ligar ao que existe também paga a conta', async () => {
    await fixa();
    const id = await digitar('2026-12-12');
    await receber([saiu()]);
    const [compra] = await novas();
    expect([compra!.parecidos.map((l) => l.id), ocorrenciaDe(contaCerta(compra!)!)]).toEqual([[id], { contaId: 1, mes: '2026-12' }]);
    // Em "É outra compra", a conta que a lista não ofereceu já vem escolhida.
    expect((await compraParaLancar(repo, compra!.id))!.dados).toMatchObject({ descricao: 'Internet', contaFixa: { contaId: 1, mes: '2026-12' } });
    await repo.ligarCompra(compra!.id, id, ocorrenciaDe(contaCerta(compra!)!));
    expect([await novas(), await aPagar()]).toEqual([[], []]);
  });

  it('com outro valor, não paga a conta calado: a compra fica na lista, e a pessoa diz', async () => {
    const id = await fixa({ descricao: 'Aluguel', valor: 150000 });
    await receber([saiu({ descricao: 'PIX ENVIADO JOSE LIMA', valor: 150000 })]);
    await repo.lancarCompra((await novas())[0]!, gasto({ descricao: 'Aluguel', valor: 150000, contaFixa: { contaId: id, mes: '2026-12' } }));
    irPara('2027-01-14');
    const conserto = await repo.criarLancamento(gasto({ descricao: 'Conserto', valor: 80000, data: '2027-01-14' }));
    await receber([saiu({ descricao: 'PIX ENVIADO JOSE LIMA', valor: 80000, data: '2027-01-14' })]);
    const [compra] = await novas();
    const janeiro = () => aPagar('2027-01-14', mes('2027-01-01', '2027-02-01'));
    expect([compra!.parecidos.map((l) => l.id), contaCerta(compra!)?.conta.descricao, await janeiro()]).toEqual([[conserto], 'Aluguel', ['Aluguel 2027-01 150000 chegou']]);
    await repo.ligarCompra(compra!.id, conserto);
    expect([await novas(), await janeiro()]).toEqual([[], ['Aluguel 2027-01 150000 a-vencer']]);
  });

  it('com multa ou reajuste pequeno, paga sozinho', async () => {
    await fixa();
    await repo.criarLancamento(gasto({ descricao: 'Wifi de casa', valor: 10500 }));
    await receber([saiu({ valor: 10500 })]);
    expect([await novas(), await aPagar()]).toEqual([[], []]);
  });

  it('o que já paga outra conta não muda de conta', async () => {
    const [internet, academia] = [await fixa(), await fixa({ descricao: 'Academia' })];
    const id = await repo.criarLancamento(gasto({ descricao: 'Academia', data: '2026-12-12', contaFixa: { contaId: academia, mes: '2026-12' } }));
    await receber([saiu()]);
    const [compra] = await novas();
    await repo.ligarCompra(compra!.id, id, { contaId: internet, mes: '2026-12' });
    expect((await repo.lancamento(id))!.contaFixaId).toBe(academia);
  });
});

describe('o que o banco mostra', () => {
  it('o valor e o dia iguais não ensinam um nome errado à conta: o app pergunta', async () => {
    const id = await fixa({ descricao: 'Academia' });
    await repo.criarLancamento(gasto({ descricao: 'Academia', contaFixa: { contaId: id, mes: '2026-12' } }));
    await receber([saiu({ descricao: 'PAG BOLETO FIBRA LUA' })]);
    expect((await novas()).map((c) => [c.duvida, c.parecidos.length])).toEqual([['Você já lançou esta? Academia, R$\u00a0100,00 em 14/12, Conta.', 1]]);
  });

  it('a pendente repetida não toma o mês da final', async () => {
    await fixa();
    await receber([saiu({ valor: 10100, data: '2026-12-15', pendente: true }), saiu({ valor: 10400, data: '2026-12-16' })]);
    expect((await novas()).map((c) => [c.valor, c.paga?.mes ?? null, c.contas.length])).toEqual([[10400, '2026-12', 0], [10100, null, 0]]);
  });

  it('a conta de luz que vem como fatura é oferecida, e nunca ligada sozinha', async () => {
    await fixa({ descricao: 'Claro' });
    await receber([saiu({ descricao: 'DEB AUTOM CLARO', motivo: 'talvez-fatura' })]);
    expect((await novas()).map((c) => [c.paga, c.contas.map((r) => r.conta.descricao)])).toEqual([[null, ['Claro']]]);
  });

  it('a outra compra no mesmo lugar não leva o nome da conta', async () => {
    const id = await fixa({ descricao: 'Amazon Prime', valor: 1990, meioId: cartao });
    await receber([saiu({ descricao: 'AMAZON BR', valor: 1990 })], 'c2');
    await repo.lancarCompra((await novas())[0]!, gasto({ descricao: 'Amazon Prime', valor: 1990, meioId: cartao, contaFixa: { contaId: id, mes: '2026-12' } }));
    await receber([saiu({ descricao: 'AMAZON BR', valor: 34990, data: '2026-12-15' })], 'c2');
    expect((await novas()).map((c) => c.dados.descricao)).toEqual(['Amazon']);
    // No mês seguinte ela paga a conta, e "Não é" devolve o nome da loja.
    irPara('2027-01-14');
    await receber([saiu({ descricao: 'AMAZON BR', valor: 1990, data: '2027-01-14' })], 'c2');
    expect((await novas()).filter((c) => c.paga).map((c) => [c.dados.descricao, c.semConta.descricao, c.dados.categoriaId, c.semConta.categoriaId])).toEqual([['Amazon Prime', 'Amazon', casa, null]]);
  });

  it('o que foi pago em dinheiro não aparece no banco, e nada pergunta por ele', async () => {
    const dinheiro = await repo.criarMeio('Dinheiro', 'dinheiro', null);
    const id = await fixa({ descricao: 'Diarista', valor: 20000, meioId: dinheiro });
    await repo.criarLancamento(gasto({ descricao: 'Diarista', valor: 20000, meioId: dinheiro, contaFixa: { contaId: id, mes: '2026-12' } }));
    await receber([saiu({ descricao: 'POSTO LUA', valor: 19000, data: '2026-12-15' })]);
    expect((await novas()).map((c) => c.duvida)).toEqual([null]);
  });

  it('entre contas de valor parecido, oferece a de valor exato e só avisa das que oferece', async () => {
    for (const [descricao, valor, dia] of [['Filmes', 4490, 10], ['Música', 4590, 11], ['Jogos', 4390, 12]] as const) await fixa({ descricao, valor, dia, meioId: cartao });
    await receber([saiu({ descricao: 'EMPRESA QUALQUER', valor: 4490, data: '2026-12-12' })], 'c2');
    expect((await novas())[0]!.contas.map((r) => r.conta.descricao)).toEqual(['Filmes', 'Jogos']);
    expect((await contasAPagar(repo, mes('2026-12-01', '2027-02-01'), HOJE)).itens.filter((i) => i.situacao === 'chegou').map((i) => i.conta.descricao)).toEqual(['Filmes', 'Jogos']);
  });

  it('a que foi apagada volta como o pagamento da conta', async () => {
    await fixa();
    await receber([saiu()]);
    await repo.lancarNovas((await novas()).map(({ id, dados }) => ({ id, dados })));
    await repo.removerLancamento((await repo.pagamentosDeContas())[0]!.lancamentoId);
    const [apagada] = await comprasParaLancar(repo);
    expect([apagada!.situacao, (await compraParaLancar(repo, apagada!.id))!.dados.contaFixa]).toEqual(['lancada', { contaId: 1, mes: '2026-12' }]);
  });

  it('paga sozinho quando o nome é o da conta, e a lista de uma vez já liga', async () => {
    await fixa();
    await receber([saiu({ valor: 11500 }), saiu({ descricao: 'PADARIA', valor: 900 })]);
    const [doBanco] = await novas();
    expect(doBanco).toMatchObject({ duvida: null, paga: { mes: '2026-12' }, dados: { descricao: 'Internet', categoriaId: casa } });
    expect(await aPagar()).toEqual(['Internet 2026-12 10000 chegou']);
    await repo.lancarNovas((await novas()).map(({ id, dados }) => ({ id, dados })));
    expect([await aPagar(), await valorDa(1)]).toEqual([[], 11500]);
  });

  it('aprende o nome depois da primeira resposta', async () => {
    await fixa({ descricao: 'Aluguel', valor: 150000 });
    await receber([saiu({ descricao: 'PIX ENVIADO JOSE LIMA', valor: 151000 })]);
    const [duvida] = await novas();
    expect([duvida!.duvida, duvida!.paga]).toEqual(['É Aluguel de dezembro? Prevista para 15/12, R$\u00a01.500,00.', null]);
    await repo.lancarCompra(duvida!, comoPagamentoDe(duvida!.dados, duvida!.contas[0]!));
    irPara('2027-01-16');
    await receber([saiu({ descricao: 'PIX ENVIADO JOSE LIMA', valor: 170000, data: '2027-01-15' })]);
    expect((await novas()).map((c) => [c.duvida, c.paga?.mes])).toEqual([[null, '2027-01']]);
  });

  it('paga à mão antes: o banco confirma, e fica o valor dele', async () => {
    const id = await fixa();
    await repo.criarLancamento(gasto({ valor: 10000, contaFixa: { contaId: id, mes: '2026-12' } }));
    await receber([saiu({ valor: 11800, data: '2026-12-15' })]);
    const [doBanco] = await novas();
    expect([doBanco!.duvida, doBanco!.paga, doBanco!.parecidos.length]).toEqual(['É Internet, que você já lançou? R$\u00a0100,00 em 14/12. Se for, fica o valor do banco.', null, 1]);
    await repo.ligarCompra(doBanco!.id, doBanco!.parecidos[0]!.id);
    expect([await novas(), await valorDa(id), await aPagar()]).toEqual([[], 11800, []]);
  });

  it('o de outra pessoa, o parcelado e o que está em dúvida não pagam conta', async () => {
    await fixa({ meioId: cartao });
    await receber([saiu({ descricao: 'INTERNET', parcelas: 2 }), saiu({ descricao: 'INTERNET', motivo: 'moeda' })], 'c2');
    expect((await novas()).map((c) => [c.paga, c.contas.length])).toEqual([[null, 0], [null, 0]]);
  });

  it('dois pagamentos parecidos: um só fica com o mês', async () => {
    await fixa();
    await receber([saiu(), saiu({ data: '2026-12-15' })]);
    expect((await novas()).map((c) => c.paga?.mes ?? null).sort()).toEqual(['2026-12', null]);
  });
});

it('o cartão de uma conta fixa sai da lista, mas não some', async () => {
  await fixa({ meioId: cartao });
  await repo.removerMeio(cartao);
  expect((await repo.contasFixas()).map((c) => c.meioNome)).toEqual(['Cartão']);
});

it('migração 12: o que já havia continua igual', async () => {
  const antigo = bancoEmMemoria();
  await migrar(antigo, 11);
  await antigo.execAsync(`
    INSERT INTO meios (id, nome, tipo, criado_em) VALUES (1, 'Conta', 'conta', '2026-10-01');
    INSERT INTO lancamentos (id, tipo, descricao, valor_centavos, data, meio_id, quantidade_parcelas) VALUES (1, 'gasto', 'Mercado', 5000, '2026-12-03', 1, 1), (2, 'receita', 'Pix', 7000, '2026-12-04', 1, 1);
    INSERT INTO parcelas (lancamento_id, numero, valor_centavos, competencia) VALUES (1, 1, 5000, '2026-12'), (2, 1, 7000, '2026-12');`);
  const foto = () => Promise.all(['meios', 'lancamentos', 'parcelas'].map((t) => antigo.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${t} ORDER BY rowid`, [])));
  const antes = await foto();
  await migrar(antigo);
  expect(await foto()).toMatchObject(antes);
  expect(await resumo(new Repositorio(antigo), null, HOJE)).toMatchObject({ sai: 5000, aPagar: { itens: [], total: 0 }, fixasPorMes: 0 });
  expect(await antigo.getAllAsync('PRAGMA foreign_key_check', [])).toEqual([]);
});
