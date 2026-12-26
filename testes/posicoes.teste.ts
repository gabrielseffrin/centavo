import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar } from '@/dados/esquema';
import { carteira, resumo, type DoBanco } from '@/dados/panorama';
import { Repositorio } from '@/dados/repositorio';
import { juntarIguais } from '@/dominio/posicoes';
import { avisosDosInvestimentos, buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { detalheDaPosicao, fraseDaCarteira, porQueEstaFora } from '@/ui/investimentos';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';
import { internet } from './falsos/expo-fetch';

type Campos = Record<string, unknown>;
type Resposta = { status: number; dados?: unknown };

const HOJE = '2026-12-24';
const emUTC = (dia: string) => `${dia}T00:00:00.000Z`;
const cdb = (id: string, balance: number, amountOriginal: number | null, resto: Campos = {}): Campos => ({
  id, type: 'FIXED_INCOME', subtype: 'CDB', name: 'CDB - BANCO INVENTADO S.A.', currencyCode: 'BRL', balance, amount: balance, amountOriginal,
  quantity: 1, status: 'ACTIVE', date: emUTC('2026-12-23'), dueDate: emUTC('2028-02-10'), issueDate: emUTC('2026-08-10'), ...resto,
});
/** Somam 18.042,50, dos quais 1.042,50 são rendimento. */
const tres = () => [cdb('a', 10812.4, 10000), cdb('b', 5230.1, 5000), cdb('c', 2000, 2000)];
const fundo = (resto: Campos) => cdb('f', 0, null, { type: 'MUTUAL_FUND', subtype: 'MULTIMARKET_FUND', name: 'RENDA MAIS FIC', dueDate: null, ...resto });
const reserva = (identification: string, name: string | undefined, ...valores: number[]) =>
  ({ identification, name, availableAmounts: valores.map((amount) => ({ amount, currencyCode: 'BRL' })) });

let banco: Banco;
let repo: Repositorio;
let item: Campos;
let contas: Campos[];
let investimentos: Campos[] | (() => Resposta);
let pedidos: string[];
/** O que a pessoa faz enquanto a lista de investimentos ainda está vindo. */
let enquantoVem: (() => Promise<void>) | null;

/** Outro dia, com os dados da Pluggy em dia. */
const passarPara = (dia: string) => {
  vi.setSystemTime(new Date(`${dia}T12:00:00`));
  item.lastUpdatedAt = `${dia}T08:00:00.000Z`;
};
const buscar = () => buscarCompras(repo, true);
const total = async () => (await carteira(repo)).total;
const sobra = async () => (await resumo(repo, null, HOJE)).sobra;
const aba = async () => {
  const { total: soma, rendeu, semRendimento, perguntas, fora } = await carteira(repo);
  return { total: soma, rendeu, semRendimento, perguntas: perguntas.length, fora: fora.map((p) => [p.valor, p.fora]) };
};
const cadastrar = (nome: string, valor: number | null) =>
  repo.criarInvestimento({ nome, instituicao: '', tipo: 'cofrinho', vencimento: null }, valor === null ? null : { valor, aplicado: null });

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(`${HOJE}T12:00:00`), toFake: ['Date'] });
  banco = bancoEmMemoria();
  await migrar(banco);
  repo = new Repositorio(banco);
  const conta = await repo.criarMeio('Conta', 'conta', null);
  await repo.criarEntradaFixa({ descricao: 'Salário', valor: 500000, dia: 5, fimDeSemana: 'mantem', meioId: conta });
  await repo.criarLancamento({
    tipo: 'gasto', descricao: 'Aluguel', valor: 180000, data: '2026-12-08', meioId: conta, categoriaId: null, parcelas: 1, ajusteFatura: 0,
  });
  await repo.guardarChavesDaPluggy({ clientId: 'x', clientSecret: 'y' });
  await repo.criarConexao('item-1', 'Banco Azul');
  item = { status: 'UPDATED', executionStatus: 'SUCCESS', lastUpdatedAt: `${HOJE}T08:00:00.000Z` };
  [contas, investimentos, pedidos, enquantoVem] = [[], tres(), [], null];
  vi.spyOn(internet, 'responder').mockImplementation(async (endereco) => {
    const caminho = endereco.replace('https://api.pluggy.ai', '');
    pedidos.push(caminho);
    if (caminho === '/auth') return { status: 200, dados: { apiKey: 'sessao' } };
    if (caminho.startsWith('/items/')) return { status: 200, dados: item };
    if (caminho.startsWith('/accounts')) return { status: 200, dados: { results: contas } };
    if (!caminho.startsWith('/v2/investments')) return { status: 404 };
    const [fazer] = [enquantoVem, enquantoVem = null];
    await fazer?.();
    return typeof investimentos === 'function' ? investimentos() : { status: 200, dados: { results: investimentos, next: null } };
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('a leitura', () => {
  it('traz tudo na primeira vez, mesmo sem conta ligada a cartão, e não mexe na sobra', async () => {
    expect(await sobra()).toBe(320000);
    await buscar();
    expect(await aba()).toEqual({ total: 1804250, rendeu: 104250, semRendimento: 0, perguntas: 0, fora: [] });
    expect(await sobra()).toBe(320000);
    expect(pedidos).toEqual(['/auth', '/items/item-1', '/accounts?itemId=item-1', '/v2/investments?itemId=item-1']);
  });

  it('espera uma hora, e só relê se a Pluggy tiver dados novos', async () => {
    await buscar();
    pedidos = [];
    await buscarCompras(repo);
    expect(pedidos).toEqual([]);
    vi.setSystemTime(new Date(`${HOJE}T14:00:00`));
    await buscarCompras(repo);
    expect(pedidos).toEqual(['/auth', '/items/item-1']);
  });

  it('uma página que falha não grava nada, e as compras não ganham aviso', async () => {
    await buscar();
    let pagina = 0;
    investimentos = () => (pagina++ === 0 ? { status: 200, dados: { results: [cdb('a', 1, 1)], next: '?itemId=item-1&after=abc==' } } : { status: 500 });
    passarPara('2026-12-25');
    await buscar();
    expect(pedidos.at(-1)).toBe('/v2/investments?itemId=item-1&after=abc==');
    expect(await total()).toBe(1804250);
    expect((await ultimaBusca(repo)).problemas).toEqual([]);
    expect(await avisosDosInvestimentos(repo)).toEqual([expect.stringMatching(/não deu para ler os investimentos/)]);
  });

  it('a lista vazia não apaga nem envelhece o que já havia', async () => {
    await buscar();
    const cheia = tres().map((p) => ({ ...p, date: emUTC('2027-03-20') }));
    investimentos = [];
    for (const dia of ['2026-12-26', '2027-01-20', '2027-03-20']) {
      passarPara(dia);
      await buscar();
      expect(await total()).toBe(1804250);
    }
    expect(await avisosDosInvestimentos(repo)).toEqual([expect.stringMatching(/não mandou/)]);
    expect((await ultimaBusca(repo)).problemas).toEqual([]);
    investimentos = cheia;
    await buscar();
    expect([await total(), await avisosDosInvestimentos(repo)]).toEqual([1804250, []]);
  });

  it('sem valor desta vez, fica o último, com o dia dele', async () => {
    investimentos = [fundo({ balance: 1950, amount: 2000 })];
    await buscar();
    passarPara('2026-12-30');
    investimentos = [fundo({ balance: 0, amount: 0, date: emUTC('2026-12-29') })];
    await buscar();
    expect(await repo.posicoes()).toMatchObject([{ liquido: 195000, bruto: 200000, dia: '2026-12-23' }]);
  });
});

describe('a busca que ainda está no ar', () => {
  const comOutroCodigo = () => tres().map((p) => ({ ...p, id: `novo-${p.id}` }));

  it('não grava no banco que acabou de trocar de código', async () => {
    enquantoVem = () => repo.trocarConexao(1, 'item-9');
    await buscar();
    expect(await repo.posicoes()).toEqual([]);
    investimentos = comOutroCodigo();
    await buscar();
    expect(await total()).toBe(1804250);
  });

  it('não grava no banco que herdou o número do que saiu', async () => {
    enquantoVem = async () => {
      await repo.removerConexao(1);
      await repo.criarConexao('item-2', 'Banco Verde');
    };
    await buscar();
    expect([(await repo.conexoes())[0], await repo.posicoes()]).toMatchObject([{ id: 1, itemId: 'item-2' }, []]);
  });
});

describe('quando uma aplicação sempre falha', () => {
  /** A Pluggy só anda a data depois de ler tudo sem erro, mas o resto chega em dia. */
  const parcialDesde = (desde: string | null) => {
    item.statusDetail = { investments: { isUpdated: false, lastUpdatedAt: desde && `${desde}T08:00:00.000Z`, warnings: [] } };
  };

  it.each([[HOJE], [null]])('a vencida e a resgatada saem do total mesmo assim (última leitura inteira: %s)', async (desde) => {
    investimentos = [...tres(), cdb('z', 7400, 7000)];
    await buscar();
    passarPara('2027-01-15');
    parcialDesde(desde);
    const emDia = { date: emUTC('2027-01-14') };
    investimentos = [cdb('a', 10812.4, 10000, { ...emDia, dueDate: emUTC('2026-12-28') }), cdb('n', 10812.4, 10812.4, emDia), cdb('b', 5230.1, 5000, emDia),
      cdb('c', 2000, 2000, emDia), cdb('z', 7400, 7000)];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1804250, fora: [[1081240, 'venceu'], [740000, 'parada']] });
    expect((await carteira(repo)).bancos[0]!.de).toBe('2027-01-14');
  });

  it('só os CDBs falham, e o fundo e o Tesouro seguem: os CDBs continuam no total', async () => {
    const outros = (dia: string) => [fundo({ balance: 3000, date: emUTC(dia) }), cdb('t', 1000, 900, { subtype: 'TREASURY', name: 'TESOURO SELIC', date: emUTC(dia) })];
    investimentos = [...tres(), ...outros('2026-12-23')];
    await buscar();
    passarPara('2027-01-15');
    parcialDesde(HOJE);
    investimentos = [...tres(), ...outros('2027-01-14')];
    await buscar();
    expect(await aba()).toMatchObject({ total: 2204250, fora: [] });
  });

  it('o único fundo, resgatado, é a que falha: sai em 45 dias, e não fica para sempre', async () => {
    investimentos = [...tres(), fundo({ balance: 3000 })];
    await buscar();
    parcialDesde(HOJE);
    const em = async (dia: string) => {
      passarPara(dia);
      investimentos = [...tres().map((p) => ({ ...p, date: emUTC(dia) })), fundo({ balance: 3000 })];
      await buscar();
      return total();
    };
    expect([await em('2027-02-06'), await em('2027-02-07')]).toEqual([2104250, 1804250]);
  });

  it('o COE, que nunca vem com data, acompanha as outras', async () => {
    const coe = cdb('o', 500, 500, { type: 'COE', subtype: 'STRUCTURED_NOTE', date: null });
    investimentos = [...tres(), coe];
    await buscar();
    passarPara('2027-03-20');
    parcialDesde(HOJE);
    investimentos = [...tres().map((p) => ({ ...p, date: emUTC('2027-03-19') })), coe];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1854250, fora: [] });
  });

  it.each([null, emUTC('2030-01-01')])('tudo parou, e uma tem a data %s: ninguém sai do total', async (date) => {
    investimentos = [...tres(), cdb('d', 100, 100, { date })];
    await buscar();
    passarPara('2027-03-20');
    parcialDesde(HOJE);
    await buscar();
    expect(await aba()).toMatchObject({ total: 1814250, fora: [] });
  });
});

describe('o que entra no total', () => {
  it('um CDB que parou de se atualizar fica fora, até a pessoa dizer que não', async () => {
    investimentos = [...tres(), cdb('z', 7400, 7000, { date: emUTC('2026-01-12') })];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1804250, fora: [[740000, 'parada']] });
    await repo.contarPosicao('z', true);
    await buscar();
    expect(await total()).toBe(2544250);
    await repo.contarPosicao('z', null);
    expect(await total()).toBe(1804250);
  });

  it('um fundo pode ter cota mensal, e uma data errada no futuro não derruba as outras', async () => {
    investimentos = [...tres(), fundo({ balance: 3000, date: emUTC('2026-11-30') }), cdb('d', 100, 100, { date: emUTC('2030-01-01') })];
    await buscar();
    expect(await aba()).toMatchObject({ total: 2114250, fora: [] });
  });

  it.each([[null], [emUTC('2030-01-01')], [emUTC('2026-12-23')]])('com a renda fixa 20 dias atrás, a de data %s não derruba os outros', async (date) => {
    const doTipo = date === emUTC('2026-12-23') ? { type: 'MUTUAL_FUND', dueDate: null } : {};
    investimentos = [...tres().map((p) => ({ ...p, date: emUTC('2026-12-04') })), cdb('d', 100, 100, { date, ...doTipo })];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1814250, fora: [] });
  });

  it.each([null, emUTC('2030-01-01')])('a de data %s não envelhece com uma que já foi resgatada', async (date) => {
    const viva = cdb('v', 10000, 9000, { date });
    investimentos = [viva, cdb('r', 5000, 5000)];
    await buscar();
    for (const dia of ['2026-12-26', '2027-02-20']) {
      passarPara(dia);
      investimentos = [viva, cdb('r', 0, 0, { status: 'TOTAL_WITHDRAWAL', quantity: 0, date: emUTC('2026-12-26') })];
      await buscar();
      expect(await aba()).toMatchObject({ total: 1000000, fora: [] });
    }
  });

  it('a que nunca teve valor em reais, mas chega em dia, não parece parada', async () => {
    const emDolar = (dia: string) => cdb('u', 100, 90, { currencyCode: 'USD', date: emUTC(dia) });
    investimentos = [emDolar('2026-12-23')];
    await buscar();
    passarPara('2027-03-01');
    investimentos = [emDolar('2027-02-28')];
    await buscar();
    expect(await aba()).toMatchObject({ total: 0, fora: [] });
    expect(await repo.posicoes()).toMatchObject([{ dia: '2027-02-28' }]);
  });

  it('sem cotas nem valor, acabou, mesmo que venha como ativa', async () => {
    investimentos = [...tres(), fundo({ balance: 20000 })];
    await buscar();
    investimentos = [...tres(), fundo({ balance: 0, amount: 0, quantity: 0 })];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1804250, fora: [] });
  });

  it('quem mandou somar uma parada não a soma para sempre: em dia de novo, o app volta a decidir', async () => {
    investimentos = [cdb('a', 10812.4, 10000, { date: emUTC('2026-12-01') }), ...tres().slice(1)];
    await buscar();
    await repo.contarPosicao('a', true);
    await buscar();
    expect((await repo.posicoes()).find((p) => p.id === 'a')?.contar).toBe(true);
    investimentos = tres();
    await buscar();
    expect((await repo.posicoes()).find((p) => p.id === 'a')?.contar).toBeNull();
    investimentos = [cdb('a', 10812.4, 10000, { dueDate: emUTC('2026-12-20') }), ...tres().slice(1)];
    await buscar();
    expect(await aba()).toMatchObject({ total: 723010, fora: [[1081240, 'venceu']] });
  });

  it('a parada que a pessoa mandou somar continua somando quando as outras acabam', async () => {
    const parada = cdb('a', 7000, 7000, { date: emUTC('2026-12-01') });
    investimentos = [parada, cdb('b', 5000, 5000)];
    await buscar();
    await repo.contarPosicao('a', true);
    investimentos = [parada, cdb('b', 0, 0, { status: 'TOTAL_WITHDRAWAL', quantity: 0 })];
    await buscar();
    investimentos = [parada, cdb('n', 5000, 5000)];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1200000, fora: [] });
  });

  it('quem tirou do total não a vê voltar depois de um dia em que o banco a deu como resgatada', async () => {
    await buscar();
    await repo.contarPosicao('a', false);
    investimentos = [cdb('a', 0, 0, { status: 'TOTAL_WITHDRAWAL', quantity: 0 }), ...tres().slice(1)];
    await buscar();
    expect(await aba()).toMatchObject({ total: 723010, fora: [] });
    investimentos = tres();
    await buscar();
    expect(await total()).toBe(723010);
  });

  it.each([['2026-12-04', 1804250], ['2026-11-09', 1804250], ['2026-11-08', 0]])('com o banco inteiro parado em %s', async (dia, esperado) => {
    investimentos = tres().map((p) => ({ ...p, date: emUTC(dia) }));
    await buscar();
    expect(await total()).toBe(esperado);
  });

  it('vencido e reaplicado não soma duas vezes', async () => {
    await buscar();
    passarPara('2026-12-28');
    const outras = ['b', 'c'].map((id, i) => cdb(id, [5230.1, 2000][i]!, [5000, 2000][i]!, { date: emUTC('2026-12-28') }));
    const nova = cdb('n', 10812.4, 10812.4, { date: emUTC('2026-12-28') });
    investimentos = [cdb('a', 0, 0, { status: 'TOTAL_WITHDRAWAL', quantity: 0 }), ...outras, nova];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1804250, rendeu: 23010, fora: [] });
    investimentos = [cdb('a', 10812.4, 10000, { date: emUTC('2026-12-27'), dueDate: emUTC('2026-12-27') }), ...outras, nova];
    await buscar();
    expect(await aba()).toMatchObject({ total: 1804250, fora: [[1081240, 'venceu']] });
  });

  it('dada como resgatada, mas com valor, fica à vista fora do total e volta se o banco corrigir', async () => {
    investimentos = [cdb('t', 8000, 7000, { status: 'TOTAL_WITHDRAWAL' })];
    await buscar();
    expect(await aba()).toMatchObject({ total: 0, fora: [[800000, 'resgatada']] });
    investimentos = [cdb('t', 8010, 7000)];
    await buscar();
    expect(await total()).toBe(801000);
  });

  it('o que some da lista envelhece, sai do total e depois é esquecido', async () => {
    await buscar();
    const semA = async (dia: string) => {
      passarPara(dia);
      investimentos = tres().slice(1).map((p) => ({ ...p, date: emUTC(dia) }));
      await buscar();
      return [await total(), (await repo.posicoes()).length];
    };
    expect(await semA('2027-01-02')).toEqual([1804250, 3]);
    expect(await semA('2027-01-03')).toEqual([723010, 3]);
    expect(await semA('2027-04-01')).toEqual([723010, 2]);
  });

  it('em liquidação ou sem situação conta; em outra moeda, aparece sem valor', async () => {
    investimentos = [cdb('q', 500, 500, { status: 'PENDING' }), cdb('w', 300, 300, { status: null }), cdb('u', 100, 90, { currencyCode: 'USD' })];
    await buscar();
    expect(await total()).toBe(80000);
    expect((await repo.posicoes()).find((p) => p.id === 'u')).toMatchObject({ liquido: null, bruto: null, aplicado: null });
  });

  it('sem o líquido, vale o bruto; com os dois, a diferença é o imposto', async () => {
    investimentos = [fundo({ balance: 0, amount: null })];
    await buscar();
    expect(await aba()).toMatchObject({ total: 0, semRendimento: 1, fora: [] });
    investimentos = [fundo({ balance: 0, amount: 2000 })];
    await buscar();
    expect(await carteira(repo)).toMatchObject({ total: 200000, imposto: 0 });
    // O imposto só aparece ao lado do rendimento dele.
    investimentos = [fundo({ balance: 1950, amount: 2000 })];
    await buscar();
    expect(await carteira(repo)).toMatchObject({ total: 195000, imposto: 0 });
    investimentos = [fundo({ balance: 1950, amount: 2000, amountOriginal: 1900 })];
    await buscar();
    expect(await carteira(repo)).toMatchObject({ total: 195000, rendeu: 5000, imposto: 5000 });
  });

  it('depois de um resgate parcial, não dá para saber quanto rendeu', async () => {
    investimentos = [cdb('b', 3230.1, 5000)];
    await buscar();
    expect(await aba()).toMatchObject({ total: 323010, rendeu: 0, semRendimento: 1 });
  });
});

describe('o saldo reservado na conta', () => {
  const comConta = async (bankData: unknown) => {
    contas = [{ id: 'conta-1', type: 'BANK', bankData }];
    await buscar();
    return total();
  };

  it('soma as partes de cada cofrinho, e só o banco dizendo que acabou o apaga', async () => {
    investimentos = [];
    const cheia = { hasReservedBalance: true, reservedBalances: [reserva('1', 'Reserva', 500, 300), reserva('2', 'Viagem', 300), reserva('3', undefined, 0)] };
    expect(await comConta(cheia)).toBe(110000);
    expect((await repo.posicoes()).map((p) => p.nome)).toEqual(['Reserva', 'Viagem']);
    expect(await comConta({ hasReservedBalance: true, reservedBalances: [reserva('1', 'Reserva', 1000)] })).toBe(100000);
    for (const nada of [{ hasReservedBalance: true, reservedBalances: [] }, { hasReservedBalance: null }, null]) expect(await comConta(nada)).toBe(100000);
    expect(await comConta({ hasReservedBalance: false })).toBe(0);
    expect(await sobra()).toBe(320000);
  });
});

describe('o cofrinho que muda', () => {
  const comCofrinho = (conta: string, valor: number | null, codigo: string | undefined = '1') => {
    contas = [{ id: conta, type: 'BANK', bankData: { hasReservedBalance: true, reservedBalances: [{ ...reserva('', 'Viagem', ...(valor === null ? [] : [valor])), identification: codigo }] } }];
  };

  it('esvaziado e usado de novo, continua com a escolha da pessoa e sem perguntar outra vez', async () => {
    const id = await cadastrar('Dólar em casa', 1000000);
    investimentos = [];
    comCofrinho('conta-1', 500);
    await buscar();
    await repo.dizerSeEstaNoBanco(id, false);
    await repo.contarPosicao('conta-1/1', false);
    // Vazio por mais de 90 dias, e com uma leitura em que a conta não diz nada.
    comCofrinho('conta-1', 0);
    for (const dia of ['2026-12-26', '2027-02-10', '2027-04-20']) {
      passarPara(dia);
      await buscar();
      expect(await aba()).toMatchObject({ total: 1000000, perguntas: 0, fora: [] });
    }
    contas = [{ id: 'conta-1', type: 'BANK' }];
    await buscar();
    comCofrinho('conta-1', 700);
    await buscar();
    expect(await aba()).toMatchObject({ total: 1000000, perguntas: 0, fora: [[70000, null]] });
  });

  it('com o banco autorizado de novo, o antigo só sai quando chega o novo, e os investimentos não somem', async () => {
    comCofrinho('conta-1', 800);
    await buscar();
    await repo.trocarConexao(1, 'item-9');
    investimentos = [];
    [contas, item.lastUpdatedAt, item.status] = [[{ id: 'conta-9', type: 'BANK' }], null, 'UPDATING'];
    await buscar();
    expect([await total(), await avisosDosInvestimentos(repo)]).toEqual([1884250, [expect.stringMatching(/ainda está lendo/)]]);
    item.status = 'UPDATED';
    passarPara('2026-12-25');
    comCofrinho('conta-9', 800);
    await buscar();
    expect(await total()).toBe(1884250);
    investimentos = tres().map((p) => ({ ...p, id: `novo-${p.id}` }));
    await buscar();
    expect((await repo.posicoes()).map((p) => p.id)).toEqual(['novo-a', 'novo-b', 'novo-c', 'conta-9/1']);
  });

  it('sem o código, dois com o mesmo nome continuam dois; sem valor, fica o último', async () => {
    investimentos = [];
    const sem = (amount: number) => ({ name: 'Viagem', availableAmounts: [{ amount }] });
    contas = [{ id: 'conta-1', type: 'BANK', bankData: { hasReservedBalance: true, reservedBalances: [sem(100), sem(50)] } }];
    await buscar();
    expect(await total()).toBe(15000);
    comCofrinho('conta-2', 800);
    await buscar();
    comCofrinho('conta-2', null);
    await buscar();
    expect(await total()).toBe(80000);
  });
});

describe('o que a pessoa já tinha cadastrado à mão', () => {
  it('fica fora do total até ela dizer se é o mesmo, e as aplicações continuam na sobra', async () => {
    const id = await cadastrar('Reserva', 1000000);
    await repo.registrar(id, { tipo: 'aplicacao', data: HOJE, valor: 70000, total: false });
    expect([await total(), await sobra()]).toEqual([1070000, 250000]);
    await buscar();
    expect(await aba()).toMatchObject({ total: 1804250, perguntas: 1 });
    await repo.dizerSeEstaNoBanco(id, true);
    expect(await aba()).toMatchObject({ total: 1804250, perguntas: 0 });
    await repo.dizerSeEstaNoBanco(id, false);
    expect(await aba()).toMatchObject({ total: 2874250, perguntas: 0 });
    expect(await sobra()).toBe(250000);
  });

  it('sem o banco, volta a valer o que ela informou', async () => {
    const id = await cadastrar('Reserva', 1000000);
    await buscar();
    await repo.dizerSeEstaNoBanco(id, true);
    await repo.removerConexao(1);
    expect([await total(), await repo.posicoes()]).toEqual([1000000, []]);
  });

  it('vale para o que ela aplicou hoje, antes de o banco mostrar', async () => {
    await buscar();
    const id = await cadastrar('CDB novo', null);
    await repo.registrar(id, { tipo: 'aplicacao', data: HOJE, valor: 100000, total: false });
    expect(await aba()).toMatchObject({ total: 1804250, perguntas: 1 });
    await repo.dizerSeEstaNoBanco(id, true);
    investimentos = [...tres(), cdb('n', 1000.45, 1000)];
    await buscar();
    expect([await total(), await sobra()]).toEqual([1904295, 220000]);
    await repo.registrar(id, { tipo: 'resgate', data: HOJE, valor: 100040, total: true });
    expect([await total(), await sobra()]).toEqual([1904295, 320040]);
  });

  it('um banco novo refaz a pergunta de quem disse que era outro', async () => {
    const id = await cadastrar('Reserva', 80000);
    await buscar();
    await repo.dizerSeEstaNoBanco(id, false);
    await repo.criarConexao('item-2', 'Banco Verde');
    expect(await total()).toBe(1884250);
    const doAzul = tres();
    investimentos = () => ({ status: 200, dados: { results: pedidos.at(-1)!.includes('item-2') ? [cdb('v', 800, 800)] : doAzul, next: null } });
    await buscar();
    expect(await aba()).toMatchObject({ total: 1884250, perguntas: 1 });
  });

  it('quem só mostrava o cofrinho e passou a mostrar os investimentos também refaz a pergunta', async () => {
    const id = await cadastrar('CDB', 1000000);
    investimentos = [];
    contas = [{ id: 'conta-1', type: 'BANK', bankData: { hasReservedBalance: true, reservedBalances: [reserva('1', 'Viagem', 500)] } }];
    await buscar();
    await repo.dizerSeEstaNoBanco(id, false);
    investimentos = tres();
    await buscar();
    expect(await aba()).toMatchObject({ total: 1854250, perguntas: 1 });
  });

  it('tirar um banco que nunca mostrou nada não mexe no que é de outro', async () => {
    const id = await cadastrar('Reserva', 1000000);
    await buscar();
    await repo.dizerSeEstaNoBanco(id, true);
    await repo.criarConexao('item-2', 'Banco Verde');
    investimentos = tres().map((p) => ({ ...p, balance: 0, amount: 0, quantity: 0, status: 'TOTAL_WITHDRAWAL' }));
    await buscar();
    await repo.removerConexao(2);
    expect(await total()).toBe(0);
    await repo.removerConexao(1);
    expect(await total()).toBe(1000000);
  });

  it('a conta à mão zerou, e o banco ainda tem dinheiro: só "Resgatei tudo" o dá como resgatado', async () => {
    const id = await cadastrar('Reserva', 200000);
    await buscar();
    await repo.dizerSeEstaNoBanco(id, true);
    await repo.registrar(id, { tipo: 'resgate', data: HOJE, valor: 203000, total: false });
    expect(await carteira(repo)).toMatchObject({ cadastrados: [{ investimento: { id } }], resgatados: [] });
    await repo.registrar(id, { tipo: 'resgate', data: HOJE, valor: 797000, total: true });
    expect(await carteira(repo)).toMatchObject({ cadastrados: [], resgatados: [{ investimento: { id } }] });
  });

  it('reconectar o banco não muda o total nem pergunta de novo', async () => {
    const id = await cadastrar('Viagem', 60000);
    await buscar();
    await repo.dizerSeEstaNoBanco(id, false);
    await repo.trocarConexao(1, 'item-9');
    expect(await total()).toBe(1864250);
    investimentos = tres().map((p) => ({ ...p, id: `novo-${p.id}` }));
    await buscar();
    expect(await aba()).toMatchObject({ total: 1864250, perguntas: 0 });
    expect((await repo.posicoes()).map((p) => p.id)).toEqual(['novo-a', 'novo-b', 'novo-c']);
  });
});

describe('os avisos', () => {
  const comDetalhe = async (detalhe: Campos) => {
    item.statusDetail = { investments: detalhe };
    await buscar();
    return avisosDosInvestimentos(repo);
  };

  it.each([
    [{ warnings: [{ code: 'INV_001' }] }, [/^Banco Azul: falta autorizar/]], [{ warnings: [{ code: 'INV_002' }] }, [/falta aprovar/]],
    [{ warnings: [{ code: 'INV_004', message: 'Monthly limit reached' }] }, [/consultas deste mês/]], [{ warnings: [{ code: 'INV_004', message: 'x' }] }, []],
    [{ warnings: [{ code: '004', message: 'Open Finance monthly rate limit reached (HTTP 423)' }] }, [/consultas deste mês/]], [{ warnings: [{ code: '423' }] }, [/consultas deste mês/]],
    [{ warnings: [{ code: '004', message: 'HTTP 429 on investment 2f7c1a94-5b60-4423-9f3a' }] }, []],
    [{ warnings: [{ code: 'INV_003' }] }, []], [{ warnings: 'estranho' }, []],
  ])('%j', async (detalhe, esperados) => {
    investimentos = [];
    expect(await comDetalhe({ isUpdated: false, lastUpdatedAt: null, ...detalhe })).toEqual(esperados.map((e) => expect.stringMatching(e)));
  });

  it('os três chegaram: a falta de aprovação é de contratos antigos', async () => {
    expect(await comDetalhe({ isUpdated: true, warnings: [{ code: 'INV_002' }] })).toEqual([]);
  });

  it.each(['INV_002', 'INV_003', 'INV_005'])('%s sozinho não quer dizer que parou, e junto de uma falha não a esconde', async (code) => {
    await buscar();
    passarPara('2027-03-20');
    const parado = { isUpdated: false, lastUpdatedAt: `${HOJE}T08:00:00.000Z` };
    expect(await comDetalhe({ ...parado, warnings: [{ code }] })).toEqual([]);
    expect(await comDetalhe({ ...parado, warnings: [{ code }, { code: '004', message: 'x' }] })).toEqual([expect.stringMatching(/não consegue atualizar.*últimos que ela tem/)]);
  });

  it('uma conexão presa em "atualizando" não diz que ainda está lendo o que já chegou', async () => {
    [item.status, item.lastUpdatedAt] = ['UPDATING', null];
    await buscar();
    expect([await total(), await avisosDosInvestimentos(repo)]).toEqual([1804250, []]);
  });

  it('só as compras pararam: o aviso é delas, e não dos investimentos', async () => {
    const cartao = await repo.criarMeio('Cartão', 'credito', { diaFechamento: 28, diaVencimento: 5 });
    await repo.ligarConta({ contaId: 'c1', conexaoId: 1, meioId: cartao, desde: '2026-12-01' });
    contas = [{ id: 'c1', type: 'CREDIT' }];
    const parou = { isUpdated: false, lastUpdatedAt: '2026-12-10T08:00:00.000Z' };
    const avisos = async (statusDetail: Campos) => {
      item.statusDetail = statusDetail;
      await buscar();
      return [await ultimaBusca(repo).then((b) => b.problemas), await avisosDosInvestimentos(repo)].map((l) => l.filter((a) => /mais de 3 dias/.test(a)).length);
    };
    expect(await avisos({ transactions: parou })).toEqual([1, 0]);
    // O cofrinho vem com as contas.
    expect(await avisos({ accounts: parou })).toEqual([1, 1]);
  });

  it('a primeira leitura que falha não fala em valores que não existem', async () => {
    investimentos = () => ({ status: 500 });
    await buscar();
    expect(await avisosDosInvestimentos(repo)).toEqual(['Banco Azul: não deu para ler os investimentos agora. O app tenta de novo sozinho.']);
  });

  it.each([[{ status: 'UPDATING', lastUpdatedAt: null }, /ainda está lendo/], [{ statusDetail: { investments: { isUpdated: false, warnings: [{ code: 'INV_001' }] } } }, /falta autorizar/]])(
    'o que se resolve em minutos não espera uma hora: %j', async (assim, esperado) => {
      const emDia = { ...item };
      [investimentos, item] = [[], { ...item, ...assim }];
      await buscarCompras(repo);
      expect(await avisosDosInvestimentos(repo)).toEqual([expect.stringMatching(esperado)]);
      [investimentos, item, pedidos] = [tres(), { ...emDia, lastUpdatedAt: `${HOJE}T12:01:00.000Z` }, []];
      await buscarCompras(repo);
      expect(pedidos).toEqual([]);
      vi.setSystemTime(new Date(`${HOJE}T12:02:00`));
      await buscarCompras(repo);
      expect([await total(), await avisosDosInvestimentos(repo)]).toEqual([1804250, []]);
    });

  it('a chave vencida aparece no Resumo, mesmo com um banco só de investimentos na frente', async () => {
    const cartao = await repo.criarMeio('Cartão', 'credito', { diaFechamento: 28, diaVencimento: 5 });
    await repo.criarConexao('item-2', 'Banco Verde');
    await repo.ligarConta({ contaId: 'c2', conexaoId: 2, meioId: cartao, desde: '2026-12-01' });
    vi.spyOn(internet, 'responder').mockResolvedValue({ status: 401, dados: { codeDescription: 'CLIENT_SECRET_EXPIRED' } });
    await buscar();
    expect((await ultimaBusca(repo)).problemas).toEqual([expect.stringMatching(/Client Secret venceu/)]);
  });

  it('só os investimentos pararam: avisa, sem tirar do total', async () => {
    await buscar();
    passarPara('2027-03-20');
    expect(await comDetalhe({ isUpdated: false, lastUpdatedAt: `${HOJE}T08:00:00.000Z` })).toEqual([expect.stringMatching(/não consegue atualizar os investimentos/)]);
    expect(await total()).toBe(1804250);
  });

  it('banco sem conta ligada: a autorização vencida aparece na aba, e não no Resumo', async () => {
    await buscar();
    item.status = 'LOGIN_ERROR';
    await buscar();
    expect((await ultimaBusca(repo)).problemas).toEqual([]);
    expect(await avisosDosInvestimentos(repo)).toEqual([expect.stringMatching(/nova autorização/)]);
    item.status = 'UPDATED';
    vi.setSystemTime(new Date(`${HOJE}T12:05:00`));
    await buscarCompras(repo);
    expect(await avisosDosInvestimentos(repo)).toEqual([]);
  });

  it('sem as chaves, os valores ficam; ao desligar a Pluggy, saem', async () => {
    await buscar();
    await banco.runAsync('DELETE FROM pluggy_chaves', []);
    expect(await total()).toBe(1804250);
    expect(await avisosDosInvestimentos(repo)).toEqual([expect.stringMatching(/^Faltam as chaves/)]);
    await repo.desligarPluggy();
    expect([await repo.posicoes(), await avisosDosInvestimentos(repo)]).toEqual([[], []]);
  });
});

describe('como aparece', () => {
  const posicao = (resto: Partial<DoBanco> = {}): DoBanco => ({
    id: 'a', conexaoId: 1, contaId: null, classe: 'FIXED_INCOME', subtipo: 'CDB', situacao: 'ACTIVE', nome: 'CDB - BANCO INVENTADO S.A.',
    liquido: 1081240, bruto: 1100000, aplicado: 1000000, aplicadoEm: '2026-08-10', vencimento: '2028-02-10', dia: '2026-12-23', contar: null,
    banco: 'Banco Azul', valor: 1081240, rendeu: 81240, fora: null, conta: true, ...resto,
  });
  const detalhe = (resto: Partial<DoBanco>, noGrupo = false) =>
    detalheDaPosicao(posicao(resto), { diaDoBanco: '2026-12-23', hoje: HOJE, noGrupo }).replace(/\u00a0/g, ' ');

  it('muitas com o mesmo nome viram uma linha, e a de maior valor vem primeiro', async () => {
    investimentos = [...Array.from({ length: 37 }, (_, i) => cdb(`k${i}`, 1300, 1200, { dueDate: emUTC(i === 9 ? '2027-01-12' : '2028-02-10') })), cdb('l', 5000, 5000, { name: 'LCI' }), fundo({ balance: 60000 })];
    await buscar();
    const linhas = juntarIguais((await carteira(repo)).bancos[0]!.posicoes);
    expect(linhas.map((l) => l.length)).toEqual([1, 37, 1]);
    expect(linhas[1]![0]!.id).toBe('k9');
  });

  it.each<[Partial<DoBanco>, string]>([
    [{}, 'Vence em 10/02/2028, rendeu R$ 812,40'],
    [{ nome: 'RENDA MAIS FIC', classe: 'MUTUAL_FUND', subtipo: 'MULTIMARKET_FUND', vencimento: null }, 'Fundo multimercado, rendeu R$ 812,40'],
    [{ subtipo: 'NOVIDADE', nome: 'X', vencimento: null, rendeu: null, aplicado: null }, 'Renda fixa'],
    [{ situacao: 'PENDING', rendeu: 0 }, 'Em liquidação, vence em 10/02/2028, sem rendimento ainda'],
    [{ vencimento: null, rendeu: null, liquido: 900000 }, 'De R$ 10.000,00 aplicados'],
    [{ vencimento: null, rendeu: null, liquido: null, dia: '2026-12-16' }, 'Valor bruto, valor de 16/12'],
    [{ contaId: 'c', nome: 'Viagem', classe: null, subtipo: null, vencimento: null, rendeu: null, aplicado: null }, 'Reservado na conta'],
    [{ valor: 0, liquido: null, bruto: null }, 'O banco não informou o valor em reais'],
  ])('%j', (resto, esperado) => expect(detalhe(resto)).toBe(esperado));

  it('dentro do grupo, não repete o nome nem o vencimento', () => {
    expect(detalhe({}, true)).toBe('Aplicado em 10/08/2026, rendeu R$ 812,40');
  });

  it('o topo diz o imposto e o que não dá para saber', () => {
    const frase = (rendeu: number, semRendimento: number, imposto: number) => fraseDaCarteira({ rendeu, semRendimento, imposto }).replace(/\u00a0/g, ' ');
    expect(frase(104250, 0, 0)).toBe('Rendeu R$ 1.042,50 até agora.');
    expect(frase(104250, 2, 23000)).toBe('Rendeu R$ 1.042,50 até agora, já sem R$ 230,00 de imposto. Sem contar 2 em que o banco não deixa saber.');
    expect(frase(0, 3, 0)).toBe('O banco não diz quanto rendeu.');
    expect(frase(0, 0, 0)).toBe('Sem rendimento registrado ainda.');
  });

  it('a escolha da pessoa vem antes do motivo do app', () => {
    expect(porQueEstaFora(posicao())).toBeNull();
    expect(porQueEstaFora(posicao({ fora: 'parada', dia: '2026-01-12' }))?.curto).toBe('O banco parou de atualizar em 12/01/2026');
    expect(porQueEstaFora(posicao({ fora: 'venceu', contar: false }))?.curto).toBe('Você tirou do total');
  });
});

describe('o histórico', () => {
  const guardado = async () => (await banco.getAllAsync<{ id: string; dia: string; valor: number }>(
    `SELECT posicao_id AS id, dia, COALESCE(liquido_centavos, bruto_centavos) AS valor FROM historico_das_posicoes ORDER BY dia, posicao_id`, []))
    .map((h) => [h.dia, h.id, h.valor]);

  it('guarda o valor de cada dia, e fica com o último quando o dia se repete', async () => {
    investimentos = [cdb('a', 100, 90), fundo({ balance: 0, amount: 50 })];
    await buscar();
    investimentos = [cdb('a', 101, 90), fundo({ balance: 0, amount: 50 })];
    item.lastUpdatedAt = `${HOJE}T09:00:00.000Z`;
    await buscar();
    passarPara('2026-12-26');
    investimentos = [cdb('a', 102, 90, { date: emUTC('2026-12-26') }), cdb('u', 9, 9, { currencyCode: 'USD' })];
    await buscar();
    expect(await guardado()).toEqual([['2026-12-23', 'a', 10100], ['2026-12-23', 'f', 5000], ['2026-12-26', 'a', 10200]]);
  });

  it('o que acabou ganha um zero só, e volta a contar se voltar', async () => {
    investimentos = [cdb('a', 100, 90), cdb('b', 200, 200)];
    await buscar();
    for (const dia of ['2026-12-26', '2026-12-27']) {
      passarPara(dia);
      investimentos = [cdb('a', 0, 0, { status: 'TOTAL_WITHDRAWAL', quantity: 0 }), cdb('n', 0, 0, { status: 'TOTAL_WITHDRAWAL', quantity: 0 }), cdb('b', 200, 200)];
      await buscar();
    }
    expect((await guardado()).filter(([, id]) => id !== 'b')).toEqual([['2026-12-23', 'a', 10000], ['2026-12-26', 'a', 0]]);
    passarPara('2026-12-28');
    investimentos = [cdb('a', 100, 90, { date: emUTC('2026-12-28') }), cdb('b', 200, 200)];
    await buscar();
    expect((await guardado()).at(-1)).toEqual(['2026-12-28', 'a', 10000]);
  });

  it('autorizar o banco de novo mantém o que já foi guardado, e tirar o banco apaga', async () => {
    await buscar();
    await repo.trocarConexao(1, 'item-novo');
    passarPara('2026-12-26');
    investimentos = [cdb('novo', 300, 300, { date: emUTC('2026-12-26') })];
    await buscar();
    expect((await guardado()).map(([dia, id, valor]) => (valor ? id : `${dia} ${id}`)))
      .toEqual(['a', 'b', 'c', '2026-12-26 a', '2026-12-26 b', '2026-12-26 c', 'novo']);
    expect(await repo.posicoes()).toMatchObject([{ id: 'novo' }]);
    await repo.removerConexao(1);
    expect(await guardado()).toEqual([]);
  });

  it('autorizar de novo não dobra o valor: cada antiga acaba quando a nova já traz o dinheiro', async () => {
    const cota = { date: emUTC('2026-11-30') };
    investimentos = [cdb('a', 100, 100), fundo({ balance: 50, ...cota })];
    await buscar();
    await repo.trocarConexao(1, 'item-novo');
    investimentos = [cdb('a2', 100, 100), fundo({ id: 'f2', balance: 50, ...cota })];
    await buscar();
    expect(await guardado()).toEqual([
      ['2026-11-30', 'f', 0], ['2026-11-30', 'f2', 5000], ['2026-12-23', 'a', 0], ['2026-12-23', 'a2', 10000]]);
  });

  it('o cofrinho que o banco deixa de mostrar também acaba, mas o que só parou de vir, não', async () => {
    investimentos = [cdb('a', 100, 100), cdb('b', 100, 100)];
    contas = [{ id: 'c1', type: 'BANK', bankData: { hasReservedBalance: true, reservedBalances: [reserva('r', 'Viagem', 80)] } }];
    await buscar();
    passarPara('2026-12-26');
    investimentos = [cdb('a', 100, 100, { date: emUTC('2026-12-26') })];
    contas = [{ id: 'c1', type: 'BANK', bankData: { hasReservedBalance: false } }];
    await buscar();
    expect((await guardado()).filter(([dia]) => dia === '2026-12-26')).toEqual([['2026-12-26', 'a', 10000], ['2026-12-26', 'c1/r', 0]]);
    expect((await repo.posicoes()).map((p) => p.id).sort()).toEqual(['a', 'b']);
  });

  it('o zero de um engano do banco sai quando a aplicação volta igual', async () => {
    const mensal = fundo({ balance: 50, date: emUTC('2026-11-30') });
    investimentos = [mensal, cdb('a', 100, 100)];
    await buscar();
    passarPara('2026-12-26');
    investimentos = [{ ...mensal, balance: 0, amount: 0, quantity: 0, status: 'TOTAL_WITHDRAWAL' }, cdb('a', 100, 100)];
    await buscar();
    expect((await guardado()).filter(([, id]) => id === 'f')).toEqual([['2026-11-30', 'f', 5000], ['2026-12-26', 'f', 0]]);
    passarPara('2026-12-27');
    investimentos = [mensal, cdb('a', 100, 100)];
    await buscar();
    expect((await guardado()).filter(([, id]) => id === 'f')).toEqual([['2026-11-30', 'f', 5000]]);
  });

  it('a vencida que o banco ainda mostra fica guardada com o que explica por que não conta', async () => {
    investimentos = [cdb('v', 100, 90, { dueDate: emUTC('2026-12-20') }), cdb('r', 70, 70, { status: 'TOTAL_WITHDRAWAL' }), cdb('a', 100, 100)];
    await buscar();
    expect((await aba()).total).toBe(10000);
    expect(await banco.getAllAsync("SELECT posicao_id AS id, situacao, vencimento FROM historico_das_posicoes WHERE posicao_id <> 'a'", [])).toEqual([
      { id: 'r', situacao: 'TOTAL_WITHDRAWAL', vencimento: '2028-02-10' }, { id: 'v', situacao: 'ACTIVE', vencimento: '2026-12-20' }]);
  });

  it('a migração 10 já guarda o que estava à vista', async () => {
    const antigo = bancoEmMemoria();
    await migrar(antigo, 9);
    await antigo.execAsync(`
      INSERT INTO pluggy_conexoes (id, item_id, instituicao) VALUES (4, 'item-1', 'Banco Azul');
      INSERT INTO posicoes_do_banco (id, conexao_id, nome, liquido_centavos, bruto_centavos, dia, contar) VALUES
        ('a', 4, 'CDB', 10000, 10100, '2026-12-23', NULL), ('b', 4, 'Fundo', NULL, 5000, '2026-11-30', 0),
        ('fim', 4, 'CDB', 0, NULL, '2026-12-23', NULL), ('usd', 4, 'Dólar', NULL, NULL, '2026-12-23', NULL);`);
    await migrar(antigo);
    expect(await antigo.getAllAsync('SELECT posicao_id AS id, dia, liquido_centavos AS liquido, contar FROM historico_das_posicoes', [])).toEqual([
      { id: 'a', dia: '2026-12-23', liquido: 10000, contar: null }, { id: 'b', dia: '2026-11-30', liquido: null, contar: 0 }]);
  });
});

it('migração 9: o que já havia continua igual', async () => {
  const antigo = bancoEmMemoria();
  await migrar(antigo, 8);
  await antigo.execAsync(`
    INSERT INTO meios (id, nome, tipo, dia_fechamento, dia_vencimento, criado_em) VALUES (1, 'Cartão', 'credito', 28, 5, '2026-10-01'), (2, 'Conta', 'conta', NULL, NULL, '2026-10-01');
    INSERT INTO entradas_fixas (id, descricao, valor_centavos, dia, fim_de_semana, meio_id, criado_em) VALUES (1, 'Salário', 500000, 5, 'mantem', 2, '2026-10-01');
    INSERT INTO investimentos (id, nome, instituicao, tipo, vencimento, criado_em) VALUES (1, 'Reserva', '', 'cdb', '2028-02-10', '2026-10-01'), (2, 'Viagem', '', 'cofrinho', NULL, '2026-11-01');
    INSERT INTO registros_de_investimento (investimento_id, tipo, data, valor_centavos, total) VALUES
      (1, 'inicial', '2026-10-01', 100000, 0), (1, 'atualizacao', '2026-11-10', 103000, 0), (1, 'aplicacao', '2026-12-10', 50000, 0),
      (2, 'inicial', '2026-11-01', 60000, 0), (2, 'resgate', '2026-12-11', 60500, 1);
    INSERT INTO pluggy_conexoes (id, item_id, instituicao) VALUES (4, 'item-1', 'Banco Azul');
    INSERT INTO pluggy_contas (conta_id, conexao_id, meio_id, desde, lida_em) VALUES ('c1', 4, 1, '2026-12-01', '2026-12-23T08:00:00.000Z');
    INSERT INTO preferencias (chave, valor) VALUES ('busca-do-banco', '{"em":1,"problemas":[]}'), ('ultimo-backup', '2026-12-01');`);
  const tabelas = ['meios', 'entradas_fixas', 'investimentos', 'registros_de_investimento', 'pluggy_conexoes', 'pluggy_contas'];
  const foto = () => Promise.all(tabelas.map((t) => antigo.getAllAsync<Campos>(`SELECT * FROM ${t} ORDER BY rowid`, [])));
  const doAntigo = new Repositorio(antigo);
  const antes = await foto();
  await migrar(antigo);
  expect(await foto()).toMatchObject(antes);
  expect(await resumo(doAntigo, null, HOJE)).toMatchObject({ entra: 500000, sai: 0, guardado: -10500, sobra: 510500, aPagar: { itens: [], total: 0 } });
  expect((await carteira(doAntigo)).total).toBe(153000);
  // A primeira abertura busca na hora, sem esperar o intervalo.
  expect([await doAntigo.preferencia('busca-do-banco'), await doAntigo.preferencia('ultimo-backup')]).toEqual([null, '2026-12-01']);
  expect(await antigo.getAllAsync('PRAGMA foreign_key_check', [])).toEqual([]);
});
