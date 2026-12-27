import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrar } from '@/dados/esquema';
import { Repositorio, type DadosDoLancamento } from '@/dados/repositorio';
import { agrupar, mesmoNome, nomeDaLoja, type Transacao } from '@/dominio/comprasDoBanco';
import { categoriaDoRamo } from '@/dominio/ramo';
import { Pluggy } from '@/pluggy/api';
import { buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { comprasParaLancar, conferirDaCompra } from '@/pluggy/compras';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';
import { internet } from './falsos/expo-fetch';

// Tudo inventado: nenhuma compra, loja, valor ou código aqui veio de uma conta real.
const CHAVES = { clientId: 'cliente-falso', clientSecret: 'segredo-falso' };
const CICLO = { diaFechamento: 28, diaVencimento: 5 };

let repo: Repositorio;
let cartao: number;
let outroCartao: number;
let conta: number;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00'), toFake: ['Date'] });
  repo = await abrir();
  cartao = await repo.criarMeio('Cartão', 'credito', CICLO);
  outroCartao = await repo.criarMeio('Outro cartão', 'credito', CICLO);
  conta = await repo.criarMeio('Conta', 'conta', null);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function abrir() {
  const banco = bancoEmMemoria();
  await migrar(banco);
  return new Repositorio(banco);
}

let codigo = 0;
const compra = (t: Partial<Transacao> = {}): Transacao => {
  const data = t.data ?? '2026-12-20';
  return {
    id: `t${++codigo}`, tipo: 'gasto', descricao: 'PADARIA DO LARGO', valor: 1250, data, compradaEm: data, parcela: 1, parcelas: 1,
    pendente: true, ramo: null, final: null, operacao: null, documento: null, motivo: null, ...t,
  };
};
/** Como os bancos mandam: a primeira no dia da compra e as outras já com a data de cada fatura. */
const parceladas = (total: number, t: Partial<Transacao> = {}): Transacao[] => Array.from({ length: total }, (_, i) => {
  const mes = 12 + i;
  return compra({
    descricao: `LOJA DO PEDAL${String(i + 1).padStart(2, '0')}/${String(total).padStart(2, '0')}`, valor: 10000, compradaEm: '2026-12-10', parcela: i + 1, parcelas: total,
    data: i === 0 ? '2026-12-10' : `${2026 + Math.floor(mes / 12)}-${String((mes % 12) + 1).padStart(2, '0')}-05`, ...t,
  });
});
const manual = (d: Partial<DadosDoLancamento> = {}): DadosDoLancamento => ({
  tipo: 'gasto', descricao: 'Padaria', valor: 1250, data: '2026-12-20', meioId: cartao, categoriaId: 2, parcelas: 1, ajusteFatura: 0, ...d,
});

async function ligar(contaId = 'conta-1', meioId = cartao, desde = '2026-12-01', em = repo) {
  const [conexao] = await em.conexoes();
  if (!conexao) await em.criarConexao('item-1', 'Banco');
  await em.ligarConta({ contaId, conexaoId: (await em.conexoes())[0]!.id, meioId, desde });
}
const receber = (transacoes: Transacao[], contaId = 'conta-1', inicio = '2026-11-29') => repo.receberDoBanco(contaId, inicio, agrupar(transacoes), 'agora');
const novas = async () => (await comprasParaLancar(repo)).filter((c) => c.situacao === 'nova');
const lancamentos = async () => (await repo.lancamentosDoMes('2026-12')).map((l) => [l.descricao, l.valor]);
async function lancarTodas() { await repo.lancarNovas((await novas()).map(({ id, dados }) => ({ id, dados }))); }

describe('juntar as parcelas de cada compra', () => {
  it('todas as que chegam de uma vez são uma compra só, com o total certo até os centavos', () => {
    const [primeira, ...outras] = parceladas(6, { valor: 8986 });
    const lidas = agrupar([...outras.reverse(), { ...primeira!, valor: 8990 }]);
    expect(lidas).toMatchObject([{ parcelas: 6, valor: 8990 + 5 * 8986, dia: '2026-12-10', descricao: 'LOJA DO PEDAL', motivo: null }]);
    expect(lidas[0]!.ids).toHaveLength(6);
  });

  it('com o nome cortado em tamanhos diferentes, e até com nome nenhum em comum', () => {
    const [um, dois] = parceladas(2) as [Transacao, Transacao];
    expect(agrupar([um, { ...dois, descricao: 'LOJA DO PED 02/02' }])).toHaveLength(1);
    expect(agrupar([um, { ...dois, descricao: 'PARCELA LOJISTA' }])).toHaveLength(1);
  });

  it('duas compras iguais no mesmo dia continuam sendo duas', () => {
    expect(agrupar([...parceladas(3), ...parceladas(3)]).map((c) => c.valor)).toEqual([30000, 30000]);
    expect(agrupar([compra(), compra()])).toHaveLength(2);
  });

  it('duas lojas, com o mesmo valor, as mesmas parcelas e o mesmo dia', () => {
    const outra = parceladas(3).map((t) => ({ ...t, descricao: t.descricao.replace('LOJA DO PEDAL', 'MOVEIS SOL ') }));
    expect(agrupar([...parceladas(3), ...outra]).map((c) => c.descricao).sort()).toEqual(['LOJA DO PEDAL', 'MOVEIS SOL']);
  });

  it('a parcela que entrou na fatura com outro código, e a versão pendente que continua vindo, são a mesma', () => {
    const [um, dois, tres] = parceladas(3) as [Transacao, Transacao, Transacao];
    // Já cobrada, ela repete o dia da cobrança e não diz mais o da compra.
    const cobrada = { ...dois, id: 'outro', pendente: false, data: '2027-01-02', compradaEm: null };
    const lidas = agrupar([um, dois, cobrada, tres]);
    expect(lidas).toMatchObject([{ valor: 30000, dia: '2026-12-10' }]);
    expect(lidas[0]!.ids).toHaveLength(4);
    expect(agrupar([compra(), compra({ pendente: false })])).toHaveLength(1);
  });

  it.each([10, 19, 22, 27])('a mesma mensalidade parcelada, comprada no dia %i de três meses: a cobrada fica com a dela', (dia) => {
    const comprada = (mes: number) => [1, 2, 3, 4].map((parcela) => {
      const cobrada = parcela > 1 && mes + parcela - 1 <= 12;
      return compra({
        descricao: `CLINICA SOL 0${parcela}/04`, valor: 15000, parcela, parcelas: 4, pendente: !cobrada, compradaEm: cobrada ? null : `2026-${mes === 9 ? '09' : mes}-${dia}`,
        data: parcela === 1 ? `2026-${mes === 9 ? '09' : mes}-${dia}` : `${mes + parcela - 1 > 12 ? 2027 : 2026}-${String(((mes + parcela - 2) % 12) + 1).padStart(2, '0')}-02`,
      });
    });
    const lidas = [9, 10, 11].flatMap(comprada).sort((a, b) => a.data.localeCompare(b.data));
    for (const ordem of [lidas, [...lidas].reverse()]) expect(agrupar(ordem).map((c) => [c.ids.length, c.motivo])).toEqual([[4, null], [4, null], [4, null]]);
  });

  it('a loja que termina em número não vira outra a cada parcela', () => {
    for (const loja of ['LOJA SOL 45', 'POSTO 1234', 'MP*STUDIO2']) {
      const lidas = parceladas(4).map((t, i) => ({ ...t, descricao: `${loja}0${i + 1}/04`, compradaEm: i === 1 ? null : t.compradaEm }));
      expect(agrupar(lidas)).toMatchObject([{ descricao: loja, valor: 40000 }]);
    }
    expect(nomeDaLoja('LOJA SOL 4501/06')).toBe('Loja Sol 45');
    expect(nomeDaLoja('SHOW 20/12/26')).toBe('Show 20/12/26');
  });

  it('se só chegaram as últimas, calcula o dia e pede para conferir', () => {
    const [, , , quatro, cinco] = parceladas(5, { compradaEm: null });
    expect(agrupar([quatro!, cinco!])).toMatchObject([{ parcelas: 5, valor: 50000, dia: '2027-01-05', motivo: 'dia' }]);
  });
});

describe('não duplica o que já foi lançado', () => {
  beforeEach(() => ligar());

  it('à mão ou pela foto, com o mesmo cartão, o mesmo valor e o mesmo dia', async () => {
    await repo.criarLancamento(manual());
    await repo.criarLancamento(manual({ valor: 6270, descricao: 'Mercado' }), { cnpj: null, loja: 'Mercado', finalDoCartao: null });
    await receber([compra(), compra({ valor: 6270, descricao: 'SUPERM BOA ESQ' })]);
    expect(await novas()).toEqual([]);
    expect(await lancamentos()).toHaveLength(2);
    expect((await repo.comprasDoBanco()).map((c) => [c.situacao, c.lancadaDaqui])).toEqual([['lancada', false], ['lancada', false]]);
  });

  it.each([['pendente', true], ['cobrada', false]])('com outro valor, a %s avisa que fica o do banco, e é o que acontece', async (_, pendente) => {
    const id = await repo.criarLancamento(manual({ valor: 10000, descricao: 'Bistrô' }));
    await receber([compra({ descricao: 'BISTRO LUA', valor: 11000, pendente, ramo: '5812' })]);
    const [uma] = await novas();
    expect(uma!.duvida).toBe('Você já lançou esta? Bistrô, R$\u00a0100,00 em 20/12, Cartão. Se for, fica o valor do banco.');
    await repo.ligarCompra(uma!.id, id);
    expect(await lancamentos()).toEqual([['Bistrô', 11000]]);
  });

  it('a pendente não muda o valor da que o banco já cobrou, e a pergunta não diz que muda', async () => {
    const id = await repo.criarLancamento(manual({ valor: 10000, descricao: 'Bistrô' }));
    await receber([compra({ id: 'c', descricao: 'BISTRO LUA', valor: 11000, pendente: false, ramo: '5812' })]);
    await repo.ligarCompra((await novas())[0]!.id, id);
    await receber([compra({ id: 'c', descricao: 'BISTRO LUA', valor: 11000, pendente: false, ramo: '5812' }), compra({ id: 'p', descricao: 'BISTRO LUA', valor: 10000, ramo: '5812' })]);
    const [pendente] = await novas();
    expect(pendente?.duvida ?? '').not.toContain('fica o valor do banco');
    if (pendente) await repo.ligarCompra(pendente.id, id);
    expect(await lancamentos()).toEqual([['Bistrô', 11000]]);
  });

  it('um dia ou dois ao lado, pergunta: pode ser a compra igual de outro dia', async () => {
    const id = await repo.criarLancamento(manual({ data: '2026-12-18' }));
    await receber([compra()]);
    expect(await novas()).toMatchObject([{ duvida: 'Você já lançou esta? Padaria, R$\u00a012,50 em 18/12, Cartão.', resposta: 'sim-ou-nao', parecidos: [{ id }] }]);
  });

  it('lançar o café de hoje não some com o de ontem, que ainda esperava', async () => {
    await receber([compra({ id: 'a', data: '2026-12-22' })]);
    await repo.criarLancamento(manual({ data: '2026-12-23' }));
    expect((await novas()).map((c) => c.dia)).toEqual(['2026-12-22']);
    await receber([compra({ id: 'a', data: '2026-12-22' }), compra({ id: 'b', data: '2026-12-23' })]);
    expect(await novas()).toMatchObject([{ dia: '2026-12-22', duvida: null }]);
    await lancarTodas();
    expect(await lancamentos()).toHaveLength(2);
  });

  it('valor igual em outra loja, dias depois, também não', async () => {
    await receber([compra({ descricao: 'UBER TRIP', valor: 2500, data: '2026-12-18' })]);
    await repo.criarLancamento(manual({ descricao: 'Almoço', valor: 2500, data: '2026-12-21' }));
    expect((await novas()).map((c) => c.descricao)).toEqual(['UBER TRIP']);
  });

  it('sem o dia da compra, só liga sozinha se o nome combinar', async () => {
    await repo.criarLancamento(manual({ descricao: 'Sofá', valor: 30000, parcelas: 3, data: '2026-12-15' }));
    await receber([parceladas(3, { compradaEm: null })[1]!]);
    expect(await novas()).toMatchObject([{ motivo: 'dia', parecidos: [{ descricao: 'Sofá' }] }]);
    await repo.criarLancamento(manual({ descricao: 'Loja do Pedal', valor: 30000, parcelas: 3, data: '2026-12-10' }));
    expect(await novas()).toEqual([]);
  });

  it('deixar de fora uma de duas iguais não resolve a outra sem perguntar', async () => {
    const lidas = [compra(), compra()];
    await repo.criarLancamento(manual());
    await receber(lidas);
    await repo.deixarDeFora((await novas())[0]!.id);
    await receber(lidas);
    expect(await novas()).toMatchObject([{ duvida: 'Você já lançou esta? Padaria, R$\u00a012,50 em 20/12, Cartão.' }]);
  });

  it('entre os parecidos, o de valor igual vem primeiro, mesmo mais longe', async () => {
    const certo = await repo.criarLancamento(manual({ data: '2026-12-18' }));
    for (const valor of [1200, 1210, 1290]) await repo.criarLancamento(manual({ valor }));
    await receber([compra()]);
    const [duvida] = await novas();
    expect(duvida!.parecidos).toHaveLength(3);
    expect(duvida!.parecidos[0]!.id).toBe(certo);
  });

  it('a conta do restaurante que passou da meia-noite, com o serviço que não estava na nota, vira pergunta', async () => {
    await repo.criarLancamento(manual({ descricao: 'Jantar', valor: 10000, data: '2026-12-19' }));
    await receber([compra({ descricao: 'BISTRO', valor: 11000, data: '2026-12-20' })]);
    expect(await novas()).toMatchObject([{ parecidos: [{ descricao: 'Jantar' }] }]);
  });

  it('na outra ordem também: a compra já esperava, e a pessoa lançou à mão', async () => {
    await receber([compra()]);
    expect(await novas()).toHaveLength(1);
    await repo.criarLancamento(manual());
    expect(await novas()).toEqual([]);
  });

  it('corrigir o valor do lançamento também serve para ligar', async () => {
    const id = await repo.criarLancamento(manual({ valor: 99999 }));
    await receber([compra()]);
    expect(await novas()).toHaveLength(1);
    await repo.editarLancamento(id, manual());
    expect(await novas()).toEqual([]);
  });

  it('a parcelada, com os centavos divididos de outro jeito', async () => {
    await repo.criarLancamento(manual({ descricao: 'Bicicleta', valor: 30000, parcelas: 3, data: '2026-12-10' }));
    const [um, dois, tres] = parceladas(3) as [Transacao, Transacao, Transacao];
    await receber([{ ...um, valor: 10001 }, dois, tres]);
    expect(await novas()).toEqual([]);
  });

  it('dois cafés iguais no mesmo dia, dos dois lados, são dois', async () => {
    await repo.criarLancamento(manual());
    await repo.criarLancamento(manual());
    await receber([compra(), compra()]);
    expect(await novas()).toEqual([]);
    await receber([compra({ id: 'a' }), compra({ id: 'b' }), compra({ id: 'c' })]);
    expect(await novas()).toHaveLength(1);
  });

  it('uma compra de verdade, igual à de ontem, não some dentro dela', async () => {
    await repo.criarLancamento(manual({ data: '2026-12-19' }));
    await receber([compra({ data: '2026-12-19' }), compra({ data: '2026-12-20' })]);
    expect((await novas()).map((c) => c.dia)).toEqual(['2026-12-20']);
  });

  it('com mais de um gasto possível, pergunta em vez de escolher', async () => {
    const [a, b] = [await repo.criarLancamento(manual({ descricao: 'Café', data: '2026-12-20' })), await repo.criarLancamento(manual({ descricao: 'Lanche', data: '2026-12-20' }))];
    await receber([compra({ id: 'x', descricao: 'BISTRO' })]);
    const [duvida] = await novas();
    expect(duvida).toMatchObject({ duvida: 'É uma destas?', resposta: 'qual' });
    expect(duvida!.parecidos.map((l) => l.id).sort()).toEqual([a, b]);
    await repo.ligarCompra(duvida!.id, b);
    expect(await novas()).toEqual([]);
    expect(await lancamentos()).toHaveLength(2);
  });

  it('pelo nome, escolhe sozinho entre dois de mesmo valor', async () => {
    await repo.criarLancamento(manual({ descricao: 'Lanche' }));
    const padaria = await repo.criarLancamento(manual({ descricao: 'Padaria' }));
    await receber([compra()]);
    expect((await repo.comprasDoBanco())[0]).toMatchObject({ situacao: 'lancada', lancamentoId: padaria });
  });

  it.each([
    ['no cartão errado', { meioId: 2 }], ['sem dizer que foi parcelado', { parcelas: 1 }], ['com a gorjeta de fora', { valor: 27500 }],
  ] satisfies [string, Partial<DadosDoLancamento>][])('lançado %s: pergunta, e a resposta conserta o lançamento sem mexer no nome', async (_, erro) => {
    const id = await repo.criarLancamento(manual({ descricao: 'Bicicleta', valor: 30000, parcelas: 3, data: '2026-12-10', ...erro }));
    await receber(parceladas(3));
    const [duvida] = await novas();
    expect(duvida!.parecidos.map((l) => l.id)).toEqual([id]);
    await repo.ligarCompra(duvida!.id, id);
    expect(await repo.lancamento(id)).toMatchObject({ descricao: 'Bicicleta', categoriaId: 2, valor: 30000, parcelas: 3, meioId: cartao, data: '2026-12-10' });
    expect(await repo.totalDaFatura(cartao, '2027-01')).toBe(10000);
    expect(await repo.totalDaFatura(outroCartao, '2027-01')).toBe(0);
  });

  it('vale e convênio não passam pelo banco: não se confundem com a compra', async () => {
    const vale = await repo.criarMeio('Vale', 'vale', null, 50000);
    await repo.criarLancamento(manual({ meioId: vale }));
    await receber([compra()]);
    expect(await novas()).toMatchObject([{ duvida: null, parecidos: [] }]);
  });

  it('a foto tirada depois avisa que o gasto já veio do banco, mesmo com um dia de diferença', async () => {
    await receber([compra({ data: '2026-12-19' })]);
    await lancarTodas();
    expect(await repo.gastoIgual({ valor: 1250, data: '2026-12-20', meioId: cartao }, null)).toMatchObject({ data: '2026-12-19' });
    expect(await repo.gastoIgual({ valor: 1250, data: '2026-12-20', meioId: outroCartao }, null)).toBeNull();
    expect(await repo.gastoIgual({ valor: 1250, data: '2026-12-21', meioId: cartao }, null)).toBeNull();
  });
});

describe('ler de novo não traz de volta o que já foi tratado', () => {
  beforeEach(() => ligar());

  it('nada vira lançamento sozinho, e o que a pessoa lançou não volta', async () => {
    const lidas = [compra(), ...parceladas(3)];
    await receber(lidas);
    expect(await lancamentos()).toEqual([]);
    await lancarTodas();
    await receber(lidas);
    expect(await novas()).toEqual([]);
    expect((await lancamentos()).sort()).toEqual([['Loja do Pedal', 30000], ['Padaria do Largo', 1250]]);
    expect(await repo.totalDaFatura(cartao, '2027-01')).toBe(11250);
    expect(await repo.totalDaFatura(cartao, '2027-03')).toBe(10000);
  });

  it('mesmo que todos os códigos mudem, com duas iguais no mesmo dia', async () => {
    const lidas = [compra(), compra(), ...parceladas(3)];
    await receber(lidas);
    await lancarTodas();
    await receber(lidas.map((t, i) => ({ ...t, id: `novo${i}`, pendente: false })));
    expect(await novas()).toEqual([]);
    // E uma terceira, de verdade, aparece.
    await receber([...lidas.map((t, i) => ({ ...t, id: `novo${i}` })), compra()]);
    expect(await novas()).toHaveLength(1);
  });

  it('nem quando a pendente fica e a cobrada chega com outro código, uma leitura depois', async () => {
    const lidas = parceladas(3);
    await receber(lidas);
    await lancarTodas();
    await receber([...lidas, { ...lidas[1]!, id: 'cobrada', pendente: false, data: '2027-01-02', compradaEm: null }]);
    expect(await novas()).toEqual([]);
  });

  it('nem quando só restam as últimas parcelas e o banco esqueceu o dia da compra', async () => {
    await receber(parceladas(3));
    await lancarTodas();
    const ultima = { ...parceladas(3)[2]!, id: 'ultima', pendente: false, compradaEm: null };
    await receber([ultima], 'conta-1', '2027-02-01');
    expect(await novas()).toEqual([]);
    expect(await repo.comprasDoBanco()).toMatchObject([{ dia: '2026-12-10', motivo: null }]);
  });

  it('a que a pessoa deixou de fora, e a que ela apagou depois de lançar, não voltam', async () => {
    const lidas = [compra({ descricao: 'UM' }), compra({ descricao: 'DOIS' })];
    await receber(lidas);
    await repo.deixarDeFora((await novas()).find((c) => c.descricao === 'UM')!.id);
    await lancarTodas();
    await repo.removerLancamento((await repo.lancamentosDoMes('2026-12'))[0]!.id);
    await receber(lidas);
    expect(await novas()).toEqual([]);
    expect(await lancamentos()).toEqual([]);
  });

  it('nem ao reconectar o banco, quando contas e códigos são outros', async () => {
    const lidas = [compra(), ...parceladas(3)];
    await receber(lidas);
    await lancarTodas();
    await repo.desligarPluggy();
    await repo.criarConexao('item-2', 'Banco');
    await ligar('conta-nova');
    await receber(lidas.map((t) => ({ ...t, id: `${t.id}-novo` })), 'conta-nova');
    expect(await novas()).toEqual([]);
  });

  describe('reconectar o banco sem tirar a conexão antiga', () => {
    const lidas = [compra(), ...parceladas(3), compra({ descricao: 'FORA', valor: 4500 })];
    const comOutroCodigo = lidas.map((t) => ({ ...t, id: `${t.id}-r` }));
    beforeEach(async () => {
      await receber(lidas);
      await repo.deixarDeFora((await novas()).find((c) => c.descricao === 'FORA')!.id);
      await lancarTodas();
      await repo.criarConexao('item-2', 'Banco de novo');
    });

    it('dizendo que é a mesma conta, nada volta', async () => {
      await repo.ligarConta({ contaId: 'conta-9', conexaoId: 2, meioId: cartao, desde: '2026-12-01' }, 'conta-1');
      expect((await repo.contasLigadas()).map((c) => c.contaId)).toEqual(['conta-9']);
      await receber(comOutroCodigo, 'conta-9');
      expect(await novas()).toEqual([]);
      expect(await lancamentos()).toHaveLength(2);
    });

    it('a cobrada com outro valor pergunta, mesmo com a pendente na conta antiga', async () => {
      await repo.ligarConta({ contaId: 'conta-9', conexaoId: 2, meioId: cartao, desde: '2026-12-01' }, 'conta-1');
      await receber([compra({ id: 'final', descricao: 'FORA', valor: 4700, pendente: false })], 'conta-9');
      expect(await novas()).toMatchObject([{ duvida: expect.stringContaining('você deixou de fora por') }]);
    });

    it('em outro cartão do app, tudo vira pergunta, até a parcelada que voltou com centavos a menos', async () => {
      await repo.removerConexao(1);
      await repo.ligarConta({ contaId: 'conta-9', conexaoId: 2, meioId: outroCartao, desde: '2026-12-01' });
      await receber(comOutroCodigo.map((t) => (t.parcelas > 1 ? { ...t, valor: 9999 } : t)), 'conta-9');
      expect((await novas()).map((c) => c.duvida)).toEqual([expect.stringContaining('o banco também mostrou em Cartão'),
        expect.stringContaining('você deixou de fora em Cartão'), expect.stringContaining('o banco também mostrou em Cartão')]);
    });

    it('dizendo que são duas, cada repetida vira pergunta, até a deixada de fora', async () => {
      await repo.ligarConta({ contaId: 'conta-9', conexaoId: 2, meioId: cartao, desde: '2026-12-01' });
      await receber(comOutroCodigo, 'conta-9');
      expect(await novas()).toHaveLength(3);
      expect((await novas()).filter((c) => !c.duvida)).toEqual([]);
    });
  });

  it('trocar ou remover o cartão não esquece o que foi deixado de fora', async () => {
    const lidas = [compra()];
    await receber(lidas);
    await repo.deixarDeFora((await novas())[0]!.id);
    await repo.removerMeio(cartao);
    await ligar('conta-1', outroCartao);
    await receber(lidas);
    expect(await novas()).toEqual([]);
    await repo.desligarPluggy();
    await ligar('conta-9', outroCartao);
    await receber(lidas.map((t) => ({ ...t, id: 'outro' })), 'conta-9');
    expect(await novas()).toEqual([]);
  });

  it('o mesmo café em dois cartões de crédito em uso são dois cafés', async () => {
    await repo.ligarConta({ contaId: 'conta-2', conexaoId: 1, meioId: outroCartao, desde: '2026-12-01' });
    await receber([compra()]);
    await receber([compra({ data: '2026-12-21' })], 'conta-2');
    expect((await novas()).map((c) => c.duvida)).toEqual([null, null]);
  });

  it('o cartão perdido foi trocado, e as parcelas que faltam vieram no novo: pergunta', async () => {
    const [um, ...outras] = parceladas(3, { valor: 3333 });
    await receber([{ ...um!, valor: 3334 }, ...outras]);
    await lancarTodas();
    await repo.ligarConta({ contaId: 'conta-2', conexaoId: 1, meioId: outroCartao, desde: '2026-12-28' });
    await receber(outras.map((t) => ({ ...t, id: `${t.id}-n` })), 'conta-2', '2026-12-26');
    expect(await novas()).toMatchObject([{ valor: 9999, duvida: 'Parece a mesma que o banco também mostrou em Cartão. Se for, deixe de fora.' }]);
  });

  it('apagar um lançamento antigo põe a compra entre as deixadas de fora há pouco', async () => {
    await receber([compra()]);
    await lancarTodas();
    vi.setSystemTime(new Date('2027-03-20T12:00:00'));
    await repo.removerLancamento(1);
    expect(await repo.comprasDoBanco()).toMatchObject([{ situacao: 'lancada', lancamentoId: null, tratadaEm: '2027-03-20' }]);
  });

  it('duas idênticas em dias seguidos: a de ontem não engole a de hoje no limite da leitura', async () => {
    await receber([compra({ data: '2026-12-10' })]);
    await lancarTodas();
    await receber([compra({ data: '2026-12-11' })], 'conta-1', '2026-12-11');
    expect(await novas()).toHaveLength(1);
  });

  it('duas passagens por dia, com uma cobrada antes da outra: a do dia seguinte não some', async () => {
    const ontem = [compra({ data: '2026-12-21' }), compra({ data: '2026-12-21' })];
    await receber(ontem);
    await lancarTodas();
    const hoje = compra({ data: '2026-12-22' });
    await receber([{ ...ontem[0]!, pendente: false }, ontem[1]!, hoje]);
    expect((await novas()).map((c) => c.dia)).toEqual(['2026-12-22']);
    await receber([...ontem.map((t) => ({ ...t, pendente: false })), hoje]);
    expect(await novas()).toMatchObject([{ dia: '2026-12-22', duvida: null }]);
  });

  it('duas parceladas iguais na mesma loja, com um mês entre elas, continuam sendo duas', async () => {
    const consulta = (mes: number, ids: string) => [1, 2].map((parcela) => compra({
      id: `${ids}${parcela}`, descricao: `CLINICA SOL 0${parcela}/02`, valor: 15000, parcela, parcelas: 2, compradaEm: `2026-${mes}-10`,
      data: parcela === 1 ? `2026-${mes}-10` : mes === 11 ? '2026-12-05' : '2027-01-05',
    }));
    const [novembro, dezembro] = [consulta(11, 'n'), consulta(12, 'd')];
    await receber(novembro);
    await lancarTodas();
    const cobrada = { ...novembro[1]!, pendente: false, compradaEm: null };
    for (const lidas of [[novembro[0]!, cobrada, ...dezembro], [...dezembro, cobrada, novembro[0]!]]) {
      await receber(lidas);
      expect((await novas()).map((c) => c.dia)).toEqual(['2026-12-10']);
    }
  });

  it.each([['já lançada', true], ['deixada de fora', false]])('cobrada com outro código e outro valor, com a pendente %s ainda vindo: pergunta', async (_, lancou) => {
    const pendente = compra({ descricao: 'BISTRO', valor: 7176 });
    await receber([pendente]);
    if (lancou) await lancarTodas(); else await repo.deixarDeFora((await novas())[0]!.id);
    for (const lidas of [[pendente, compra({ id: 'c', descricao: 'BISTRO', valor: 7290, pendente: false })], [compra({ id: 'c', descricao: 'BISTRO', valor: 7290, pendente: false })]]) {
      await receber(lidas);
      const [duvida, ...resto] = await novas();
      expect(resto).toEqual([]);
      expect(duvida!.duvida).toBe(lancou ? 'Você já lançou esta? Bistro, R$\u00a071,76 em 20/12, Cartão. Se for, fica o valor do banco.' : 'Parece a mesma que você deixou de fora por R$\u00a071,76. Se for, deixe de fora.');
      expect(duvida!.parecidos).toHaveLength(lancou ? 1 : 0);
    }
    if (!lancou) return;
    const [duvida] = await novas();
    await repo.ligarCompra(duvida!.id, duvida!.parecidos[0]!.id);
    expect(await lancamentos()).toEqual([['Bistro', 7290]]);
  });

  describe('as duas versões chegam juntas', () => {
    const lidas = () => [compra({ id: 'p', descricao: 'BISTRO', valor: 7176 }), compra({ id: 'c', descricao: 'BISTRO', valor: 7290, pendente: false })];
    beforeEach(() => receber(lidas()));
    const conferir = async () => (await novas()).map((c) => [c.valor, c.duvida && true]);

    it('deixar a pendente de fora não põe a cobrada em dúvida, nem depois de soltar a conta e ligar de novo', async () => {
      expect(await conferir()).toEqual([[7176, true], [7290, null]]);
      await repo.deixarDeFora((await novas()).find((c) => c.duvida)!.id);
      expect(await conferir()).toEqual([[7290, null]]);
      await repo.soltarConta('conta-1');
      await ligar();
      await receber(lidas());
      expect(await conferir()).toEqual([[7290, null]]);
      await lancarTodas();
      expect(await lancamentos()).toEqual([['Bistro', 7290]]);
    });

    it('dizer que a pendente é outra compra também responde pela cobrada', async () => {
      const pendente = (await novas()).find((c) => c.duvida)!;
      await repo.lancarCompra(pendente, pendente.dados);
      expect(await conferir()).toEqual([[7290, null]]);
    });

    it('lançada a cobrada, "É esta" na pendente não troca o valor final pelo provisório', async () => {
      await repo.lancarNovas((await novas()).filter((c) => !c.duvida).map(({ id, dados }) => ({ id, dados })));
      const [pendente] = await novas();
      await repo.ligarCompra(pendente!.id, pendente!.parecidos[0]!.id);
      await receber(lidas());
      expect(await lancamentos()).toEqual([['Bistro', 7290]]);
      expect(await repo.quantasParaConferir()).toBe(0);
    });
  });

  it('se as duas versões chegam juntas, a dúvida fica na pendente; e o almoço de todo dia não vira dúvida', async () => {
    await receber([compra({ descricao: 'BISTRO', valor: 7176 }), compra({ descricao: 'BISTRO', valor: 7290, pendente: false })]);
    expect((await novas()).filter((c) => c.duvida).map((c) => c.valor)).toEqual([7176]);
    await receber([compra({ data: '2026-12-20', valor: 2500, pendente: false }), compra({ data: '2026-12-21', valor: 2650 }), compra({ data: '2026-12-21', valor: 2700 })]);
    expect((await novas()).filter((c) => c.duvida)).toEqual([]);
  });

  it('o banco desistiu de uma compra: a nova sai da lista, a lançada fica', async () => {
    const [um, dois] = [compra({ descricao: 'UM' }), compra({ descricao: 'DOIS' })];
    await receber([um]);
    await lancarTodas();
    await receber([um, dois]);
    await receber([]);
    expect(await novas()).toEqual([]);
    expect(await lancamentos()).toEqual([['Um', 1250]]);
  });

  it('voltou com outro código e outro valor: pergunta se é a que já foi lançada, e corrige o valor', async () => {
    await receber([compra({ descricao: 'BISTRO', valor: 10000 })]);
    await lancarTodas();
    await receber([compra({ descricao: 'BISTRO', valor: 11000 })]);
    const [duvida] = await novas();
    expect(duvida!.parecidos).toHaveLength(1);
    await repo.ligarCompra(duvida!.id, duvida!.parecidos[0]!.id);
    expect(await lancamentos()).toEqual([['Bistro', 11000]]);
  });

  describe('o banco muda o valor de uma já lançada, sem mudar o código', () => {
    const mudar = (valor: number) => receber([compra({ id: 'y', valor, pendente: false })]);
    beforeEach(async () => {
      await receber([compra({ id: 'y', valor: 7176 })]);
      await lancarTodas();
      await mudar(7290);
    });
    const emDuvida = async () => (await comprasParaLancar(repo)).filter((c) => c.duvida);

    it('pergunta, e usar o do banco corrige o lançamento', async () => {
      expect(await repo.quantasParaConferir()).toBe(1);
      const [duvida] = await emDuvida();
      expect(duvida!.duvida).toMatch(/O seu lançamento está com R\$\s71,76\.$/);
      await mudar(7290);
      expect(await emDuvida()).toHaveLength(1);
      await repo.ligarCompra(duvida!.id, duvida!.lancamentoId!);
      expect([await emDuvida(), await lancamentos()]).toEqual([[], [['Padaria do Largo', 7290]]]);
      await mudar(7290);
      expect(await repo.quantasParaConferir()).toBe(0);
    });

    it('manter o da pessoa vale até o fim, e corrigir à mão também resolve', async () => {
      await repo.manterValor((await emDuvida())[0]!.id);
      await mudar(7290);
      expect([await repo.quantasParaConferir(), await lancamentos()]).toEqual([0, [['Padaria do Largo', 7176]]]);
      await mudar(7176);
      await mudar(7300);
      const [duvida] = await emDuvida();
      const antes = (await repo.lancamento(duvida!.lancamentoId!))!;
      await repo.editarLancamento(antes.id, { ...antes, categoriaId: 3 });
      expect(await repo.quantasParaConferir()).toBe(1);
      await repo.editarLancamento(antes.id, { ...antes, valor: 7300 });
      expect(await repo.quantasParaConferir()).toBe(0);
    });

    it('quem já tinha posto só a sua parte da conta não é perguntado', async () => {
      const [duvida] = await emDuvida();
      const antes = (await repo.lancamento(duvida!.lancamentoId!))!;
      await repo.editarLancamento(antes.id, { ...antes, valor: 3600 });
      await mudar(7400);
      expect(await repo.quantasParaConferir()).toBe(0);
    });
  });

  it('em outra moeda, pergunta se os reais que chegaram não são os que a pessoa digitou', async () => {
    const [certa, outra] = [compra({ id: 'a', descricao: 'NUVEM', valor: 1353, motivo: 'moeda' }), compra({ id: 'b', descricao: 'JOGO', valor: 2000, motivo: 'moeda' })];
    await receber([certa, outra]);
    for (const nova of await novas()) await repo.lancarCompra(nova, { ...nova.dados, valor: 7500 });
    await receber([certa, outra]);
    expect(await repo.quantasParaConferir()).toBe(0);
    await receber([{ ...certa, valor: 7500, motivo: null }, { ...outra, valor: 11200, motivo: null }]);
    expect((await comprasParaLancar(repo)).filter((c) => c.duvida)).toMatchObject([{ descricao: 'JOGO', valor: 11200 }]);
  });

  it('o que mudou no banco muda nas novas, e nunca sozinho nas lançadas', async () => {
    await receber([compra({ id: 'x', descricao: 'COMPRA A VISTA' }), compra({ id: 'y', valor: 500 })]);
    await repo.lancarNovas((await novas()).filter((c) => c.valor === 500).map(({ id, dados }) => ({ id, dados })));
    await receber([compra({ id: 'x', descricao: 'BISTRO', valor: 1300 }), compra({ id: 'y', valor: 900 })]);
    expect(await novas()).toMatchObject([{ descricao: 'BISTRO', valor: 1300 }]);
    expect(await lancamentos()).toEqual([['Padaria do Largo', 500]]);
  });
});

describe('a tela aberta enquanto o banco muda', () => {
  beforeEach(() => ligar());

  it('salvar duas vezes a mesma compra não cria dois lançamentos', async () => {
    await receber([compra()]);
    const [nova] = await novas();
    await repo.lancarCompra(nova!, nova!.dados);
    await expect(repo.lancarCompra(nova!, nova!.dados)).rejects.toThrow('O banco mudou este movimento');
    expect(await lancamentos()).toHaveLength(1);
    // Mas quem viu a que já existe pode criar outro, para desfazer uma ligação errada.
    await repo.lancarCompra({ ...nova!, lancamentoId: 1 }, nova!.dados);
    expect(await lancamentos()).toHaveLength(2);
  });

  it('se o banco mudou o valor com o formulário aberto, não lança o antigo; centavos de parcela não contam', async () => {
    const tres = parceladas(3);
    await receber([compra({ id: 'a' }), ...tres]);
    const [avista, parcelada] = await novas();
    await receber([compra({ id: 'a', valor: 1400 }), { ...tres[0]!, valor: 10001 }, tres[1]!, tres[2]!]);
    await expect(repo.lancarCompra(avista!, avista!.dados)).rejects.toThrow('O banco mudou este movimento');
    await repo.lancarCompra(parcelada!, parcelada!.dados);
    expect((await novas()).map((c) => c.valor)).toEqual([1400]);
  });

  it('o número de uma compra retirada não volta em outra, e a que mudou de valor não é lançada pelo antigo', async () => {
    await receber([compra({ id: 'a', descricao: 'UM' }), compra({ id: 'b', descricao: 'DOIS' })]);
    const naTela = await novas();
    await receber([compra({ id: 'a', descricao: 'UM', valor: 1300 }), compra({ id: 'c', descricao: 'TRES', data: '2026-12-22', valor: 9000 })]);
    expect(await repo.lancarNovas(naTela.map(({ id, dados }) => ({ id, dados })))).toBe(0);
    expect(await lancamentos()).toEqual([]);
    expect((await novas()).map((c) => c.valor).sort()).toEqual([1300, 9000]);
  });

  it('a lista do que foi tratado conta do dia da decisão, e não do dia da compra', async () => {
    await receber([...parceladas(3, { compradaEm: '2026-08-10' }), compra({ descricao: 'FATURA PAGA', motivo: 'fatura' })]);
    await repo.deixarDeFora((await novas())[0]!.id);
    expect((await repo.comprasDoBanco()).map((c) => c.tratadaEm)).toEqual(['2026-12-23', '2026-12-23']);
  });
});

describe('o que entra', () => {
  it('só de quando a pessoa escolheu em diante, mais as parceladas que ainda pesam', async () => {
    await ligar('conta-1', cartao, '2026-12-15');
    await receber([compra({ data: '2026-12-14', descricao: 'ANTES' }), compra({ data: '2026-12-15', descricao: 'NO DIA' }), ...parceladas(3)], 'conta-1', '2026-12-13');
    expect((await novas()).map((c) => c.descricao).sort()).toEqual(['LOJA DO PEDAL', 'NO DIA']);
  });

  it('trocar o dia ou o cartão refaz as novas, e parar de trazer as tira da lista', async () => {
    await ligar();
    await receber([compra(), compra({ descricao: 'BISTRO' })]);
    await repo.lancarNovas((await novas()).slice(0, 1).map(({ id, dados }) => ({ id, dados })));
    await ligar('conta-1', outroCartao, '2026-12-01');
    expect(await novas()).toEqual([]);
    expect((await repo.comprasDoBanco())).toHaveLength(1);
    await receber([compra()]);
    await repo.soltarConta('conta-1');
    expect(await novas()).toEqual([]);
    await receber([compra()]);
    expect(await novas()).toEqual([]);
  });

  it('remover o cartão do app desliga a conta que entrava nele', async () => {
    await ligar();
    await receber([compra()]);
    await repo.removerMeio(cartao);
    expect(await repo.contasLigadas()).toEqual([]);
    expect(await repo.comprasDoBanco()).toEqual([]);
  });

  it('pagamento de fatura fica de fora à vista da pessoa; na conta, o de mesmo valor vira pergunta', async () => {
    await ligar();
    await ligar('conta-2', conta);
    await receber([compra({ tipo: 'receita', descricao: 'PAGAMENTO COM SALDO', valor: 90000, motivo: 'fatura' })]);
    await receber([compra({ descricao: 'PAG BOLETO', valor: 90000, data: '2026-12-21' }), compra({ descricao: 'PIX ENVIADO ANA' })], 'conta-2');
    const compras = await comprasParaLancar(repo);
    expect(compras.find((c) => c.motivo === 'fatura')).toMatchObject({ situacao: 'fora' });
    expect(compras.find((c) => c.descricao === 'PAG BOLETO')!.duvida).toMatch(/^Mesmo valor de um pagamento da fatura/);
    expect(compras.find((c) => c.descricao === 'PIX ENVIADO ANA')!.duvida).toBeNull();
  });

  it('a mesma compra na conta e no cartão, pelo plástico de duas funções: só uma entra sem perguntar', async () => {
    await ligar();
    await ligar('conta-2', conta);
    await receber([compra()]);
    await receber([compra({ descricao: 'Compra débito PADARIA DO LARG', data: '2026-12-21' })], 'conta-2');
    expect((await novas()).filter((c) => c.duvida).map((c) => c.duvida)).toEqual(['Parece a mesma que o banco também mostrou em Cartão. Se for, deixe de fora.']);
  });

  it('o estorno abate a fatura', async () => {
    await ligar();
    await receber([compra(), compra({ tipo: 'receita', descricao: 'BISTRO', valor: 250 })]);
    await lancarTodas();
    expect(await repo.totalDaFatura(cartao, '2027-01')).toBe(1000);
  });

  it('o estorno vai para a categoria das compras da mesma loja, e sem ela fica em Estorno', async () => {
    await ligar();
    const nomes = new Map((await repo.categorias()).map((c) => [c.id, c.nome]));
    const devolvidas = async () => (await novas()).filter((c) => c.tipo === 'receita').map((c) => [c.descricao, nomes.get(c.dados.categoriaId ?? 0) ?? null]);
    const devolvida = (descricao: string, ramo: string | null = null) => compra({ tipo: 'receita', descricao, valor: 250, ramo });
    await repo.criarLancamento(manual({ descricao: 'Pão da manhã', categoriaId: 6 }));
    const doDia = [compra(), devolvida('PADARIA DO LARGO', '5812'), devolvida('SUPERM BOA ESQUINA', '5411'), devolvida('LOJA SEM RAMO')];
    await receber(doDia);
    expect(await devolvidas()).toEqual([['PADARIA DO LARGO', 'Lazer'], ['SUPERM BOA ESQUINA', 'Mercado'], ['LOJA SEM RAMO', 'Estorno']]);
  });

  it('o estorno vai para a categoria da própria compra devolvida, mesmo em loja que vende de tudo', async () => {
    await ligar();
    const nomes = new Map((await repo.categorias()).map((c) => [c.nome, c.id]));
    const doDia = [compra({ descricao: 'MERCADO DO MUNDO', valor: 80000, data: '2026-12-02' }), compra({ descricao: 'MERCADO DO MUNDO', valor: 3000, data: '2026-12-05' })];
    await receber(doDia);
    for (const c of (await novas()).reverse()) await repo.lancarCompra(c, { ...c.dados, categoriaId: nomes.get(c.valor === 80000 ? 'Casa' : 'Saúde')! });
    const volta = async (valor: number) => {
      const chegou = compra({ tipo: 'receita', descricao: 'MERCADO DO MUNDO', valor, data: '2026-12-12' });
      await receber([...doDia, chegou]);
      doDia.push(chegou);
      return (await novas()).find((c) => c.valor === valor)!;
    };
    const inteira = await volta(80000);
    expect(inteira.dados.categoriaId).toBe(nomes.get('Casa'));
    expect((await volta(1111)).dados.categoriaId).toBe(nomes.get('Saúde'));

    // O estorno antigo, de quando todos iam para "Estorno", não prende os próximos.
    await repo.lancarCompra(inteira, { ...inteira.dados, categoriaId: nomes.get('Estorno')! });
    expect((await volta(2222)).dados.categoriaId).toBe(nomes.get('Saúde'));
  });

  it('o estorno de uma conta fixa volta para a categoria dela, sem levar o nome', async () => {
    await ligar();
    const lazer = (await repo.categorias()).find((c) => c.nome === 'Lazer')!.id;
    const contaId = await repo.criarContaFixa({ descricao: 'Filmes em casa', valor: 4000, dia: 5, meioId: cartao, categoriaId: lazer });
    const cobrada = compra({ descricao: 'FILMES', valor: 4000, data: '2026-12-05' });
    await receber([cobrada]);
    const [chegou] = await novas();
    await repo.lancarCompra(chegou!, { ...chegou!.dados, descricao: 'Filmes em casa', categoriaId: lazer, contaFixa: { contaId, mes: '2026-12' } });
    await receber([cobrada, compra({ tipo: 'receita', descricao: 'FILMES', valor: 1500, data: '2026-12-15' })]);
    expect((await novas()).map((c) => [c.dados.descricao, c.dados.categoriaId])).toEqual([['Filmes', lazer]]);
  });

  it('sem o valor em reais, o lançamento abre zerado e pede o valor', async () => {
    await ligar();
    await receber([compra({ motivo: 'moeda', valor: 1353 })]);
    const [estrangeira] = await novas();
    expect(estrangeira).toMatchObject({ dados: { valor: 0 }, duvida: 'O banco só mandou o valor em outra moeda.', parecidos: [] });
    expect(conferirDaCompra(estrangeira!).valor?.texto).toBe('O banco mandou 13,53 em outra moeda. Digite o valor em reais.');

    // Deixada de fora e reaberta, continua pedindo o valor. Ligada à que a pessoa já tinha, fica o valor dela.
    await repo.deixarDeFora(estrangeira!.id);
    expect((await comprasParaLancar(repo))[0]).toMatchObject({ situacao: 'fora', motivo: 'moeda', dados: { valor: 0 } });
    const id = await repo.criarLancamento(manual({ descricao: 'Assinatura', valor: 7520 }));
    await repo.ligarCompra(estrangeira!.id, id);
    expect(await repo.lancamento(id)).toMatchObject({ valor: 7520 });
  });
});

it('quem já usava o app recebe as tabelas novas sem perder nada', async () => {
  const antigo = bancoEmMemoria();
  await migrar(antigo, 6);
  await antigo.execAsync(`
    INSERT INTO meios (id, nome, tipo, dia_fechamento, dia_vencimento, criado_em) VALUES (1, 'Cartão', 'credito', 28, 5, '2026-10-01');
    INSERT INTO lancamentos (id, tipo, descricao, valor_centavos, data, meio_id) VALUES (1, 'gasto', 'Padaria', 1250, '2026-12-20', 1);
    INSERT INTO parcelas (lancamento_id, numero, valor_centavos, competencia) VALUES (1, 1, 1250, '2027-01');
    INSERT INTO pluggy_conexoes (id, item_id, instituicao) VALUES (1, 'item-1', 'Banco');`);
  await migrar(antigo);
  repo = new Repositorio(antigo);
  expect(await repo.conexoes()).toHaveLength(1);
  await ligar('conta-1', 1);
  await receber([compra()]);
  expect(await novas()).toEqual([]);
  expect(await lancamentos()).toEqual([['Padaria', 1250]]);
});

describe('o que sugere', () => {
  beforeEach(() => ligar());

  it('o nome e a categoria que a pessoa deu da última vez, até quando ela só ligou', async () => {
    await repo.criarLancamento(manual({ descricao: 'Pão da manhã', categoriaId: 6 }));
    await receber([compra({ id: 'a' })]);
    await receber([compra({ id: 'a' }), compra({ id: 'b', data: '2026-12-22', valor: 900 })]);
    expect(await novas()).toMatchObject([{ dados: { descricao: 'Pão da manhã', categoriaId: 6, valor: 900 } }]);
  });

  it('sem histórico, a categoria pelo ramo da loja, e nenhuma se ela foi apagada', async () => {
    await receber([compra({ descricao: 'IFD*BISTRO DO SOL', ramo: '5812' }), compra({ descricao: 'POSTO', ramo: '5541' }), compra({ descricao: 'SEM RAMO', ramo: '1' })]);
    const nomes = new Map((await repo.categorias()).map((c) => [c.id, c.nome]));
    expect((await novas()).map((c) => [c.dados.descricao, nomes.get(c.dados.categoriaId ?? 0) ?? null])).toEqual([
      ['Bistro do Sol', 'Restaurante'], ['Posto', 'Transporte'], ['Sem Ramo', null]]);
    await repo.removerCategoria([...nomes].find(([, nome]) => nome === 'Transporte')![0]);
    expect((await novas()).find((c) => c.descricao === 'POSTO')!.dados.categoriaId).toBeNull();
  });

  it.each([
    ['PAG*PADARIADOLARGO', 'Padariadolargo'], ['Compra débito MERCADO SOL', 'Mercado Sol'], ['UBER *TRIP', 'Uber Trip'], ['PIX ENVIADO ANA LIMA', 'Ana Lima'],
    ['LOJA*MOVEIS10/12', 'Loja Moveis'], ['PADARIA SOL       CURITIBA BR', 'Padaria Sol'], ['Pagamento de Pix QR Code BISTRO', 'Bistro'], ['***', '***'],
  ])('%s vira %s', (cru, nome) => { expect(nomeDaLoja(cru)).toBe(nome); });

  it.each([['5411', 'Mercado'], ['5813', 'Restaurante'], ['5912', 'Saúde'], ['3102', 'Viagem'], ['5942', 'Educação'], ['0', null], [null, null]])(
    'ramo %s: %s', (ramo, nome) => { expect(categoriaDoRamo(ramo)).toBe(nome); });

  it.each([['LOJA DO PEDAL03/10', 'loja do ped', true], ['PADARIA', 'PEIXARIA', false], ['', 'PADARIA', false]])('%s e %s', (a, b, mesma) => {
    expect(mesmoNome(a, b)).toBe(mesma);
  });
});

type Resposta = { status: number; dados?: unknown };
function ligarInternet(respostas: Record<string, Resposta | (() => Resposta)>) {
  return vi.spyOn(internet, 'responder').mockImplementation(async (endereco) => {
    const caminho = endereco.replace('https://api.pluggy.ai', '');
    if (caminho === '/auth') return { status: 200, dados: { apiKey: 'sessao' } };
    const resposta = respostas[caminho] ?? { status: 404 };
    return typeof resposta === 'function' ? resposta() : resposta;
  });
}
const naPluggy = (t: Record<string, unknown> = {}) => ({
  id: 'p1', date: '2026-12-20T03:00:00.000Z', description: 'PADARIA DO LARGO', amount: 12.5, currencyCode: 'BRL', type: 'DEBIT', status: 'PENDING', ...t,
});
const pagina = (results: unknown[], next: string | null = null): Resposta => ({ status: 200, dados: { results, next } });
const CAMINHO = '/v2/transactions?accountId=conta-1&dateFrom=2026-12-01';
async function ler(transacao: Record<string, unknown>, noCartao = true) {
  ligarInternet({ [CAMINHO]: pagina([naPluggy(transacao)]) });
  return (await new Pluggy(async () => CHAVES).transacoes('conta-1', '2026-12-01', noCartao))[0];
}

describe('ler cada transação da Pluggy', () => {
  it.each([
    ['meia-noite em Brasília', '2026-12-20T03:00:00.000Z', '2026-12-20'], ['só o dia', '2026-12-20T00:00:00.000Z', '2026-12-20'],
    ['só o dia, com fração', '2026-12-20T00:00:00.001Z', '2026-12-20'], ['o último minuto do dia', '2026-12-21T02:59:59.000Z', '2026-12-20'],
    ['de tarde', '2026-12-20T18:30:00.000Z', '2026-12-20'], ['sem hora', '2026-12-20', '2026-12-20'],
  ])('dia: %s', async (_, date, dia) => { expect(await ler({ date })).toMatchObject({ data: dia, compradaEm: dia }); });

  it('no cartão, gasto é positivo; o negativo é estorno ou pagamento da fatura', async () => {
    expect(await ler({})).toMatchObject({ tipo: 'gasto', valor: 1250, motivo: null, pendente: true });
    expect(await ler({ operationType: 'PAGAMENTO' })).toMatchObject({ tipo: 'gasto', motivo: null });
    expect(await ler({ amount: -12.5, type: 'CREDIT', description: 'BISTRO', operationType: 'ESTORNO' })).toMatchObject({ tipo: 'receita', motivo: null });
    for (const t of [{ description: 'PAGAMENTO COM SALDO' }, { description: 'Pagamento recebido' }, { description: 'X', operationType: 'PAGAMENTO_FATURA' }]) {
      expect(await ler({ amount: -900, type: 'CREDIT', ...t })).toMatchObject({ tipo: 'receita', motivo: 'fatura' });
    }
  });

  it('na conta, o que sai; e o que só mudou de lugar fica de fora', async () => {
    expect(await ler({ amount: -12.5, description: 'Compra débito PADARIA' }, false)).toMatchObject({ tipo: 'gasto', valor: 1250, motivo: null });
    const doBanco = ['Aplicação RDB', 'TRANSFERENCIA PARA POUPANCA', 'Dinheiro retirado', 'APL APLIC AUT MAIS', 'INT APLICACAO CDB', 'Dinheiro guardado no cofrinho', 'SAIDA APLICACAO COFRINHOS'];
    for (const description of doBanco) expect((await ler({ amount: -100, description }, false))!.motivo, description).toBe('guardado');
    const talvez = { 'PAGTO FATURA ENERGIA': 'talvez-fatura', 'DEBITO AUTOMATICO FATURA CLARO': 'talvez-fatura', 'Pix enviado LCA CONTABILIDADE': 'talvez-guardado', 'COMPRA DEBITO POUPANCA MATERIAIS': 'talvez-guardado', 'PAG BOLETO LCA CONTABILIDADE': 'talvez-guardado',
      'Débito automático CDB COLEGIO': 'talvez-guardado', 'Transferência enviada LCA MOVEIS': 'talvez-guardado' };
    for (const [description, motivo] of Object.entries(talvez)) expect((await ler({ amount: -100, description }, false))!.motivo, description).toBe(motivo);
    expect((await ler({ amount: -100, description: 'Dinheiro retirado', operationType: 'SAQUE' }, false))!.motivo).toBeNull();
    const documento = (value: string) => ({ documentNumber: { type: 'CPF', value } });
    for (const [t, motivo] of [
      [{ description: 'Pagamento de fatura FATURA PAGA' }, 'fatura'], [{ description: 'Débito automático fatura' }, 'fatura'],
      [{ description: 'Saída APLICACAO COFRINHOS' }, 'guardado'], [{ description: 'Dinheiro reservado', operationType: 'TRANSFERENCIA_SALDO_RESERVADO' }, 'guardado'],
      [{ description: 'Pix enviado', paymentData: { payer: documento('52998224725'), receiver: documento('529.982.247-25') } }, 'transferencia'],
      [{ description: 'Pix enviado', paymentData: { payer: documento('52998224725'), receiver: documento('012.345.678-90') } }, null],
      [{ description: 'Pix enviado', paymentData: { payer: documento(''), receiver: null } }, null],
      [{ description: 'Pagamento de boleto FATURA ENERGIA' }, null],
    ] as const) expect((await ler({ amount: -100, ...t }, false))!.motivo, t.description).toBe(motivo);
  });

  it('na conta, o número no fim é uma data, e não parcela', async () => {
    expect(await ler({ amount: -12.5, description: 'PIX QRS LOJA 01/09' }, false)).toMatchObject({ parcelas: 1, motivo: null });
  });

  it('parcela: usa o dia da compra, e desconfia dele se repetir o da cobrança', async () => {
    const parcela = (t: Record<string, unknown>, cartao: Record<string, unknown> = {}) =>
      ler({ date: '2027-01-05T03:00:00.000Z', creditCardMetadata: { installmentNumber: 2, totalInstallments: 6, ...cartao }, ...t });
    expect(await parcela({}, { purchaseDate: '2026-12-10T16:20:00.000Z' })).toMatchObject({ parcela: 2, parcelas: 6, data: '2027-01-05', compradaEm: '2026-12-10' });
    expect(await parcela({ status: 'POSTED' }, { purchaseDate: '2027-01-05T03:00:00.000Z' })).toMatchObject({ compradaEm: null });
    expect(await parcela({ status: 'POSTED' }, { purchaseDate: '2027-01-05T03:00:00.000Z', transactionDateTime: '2026-12-10T16:20:00.000Z' })).toMatchObject({ compradaEm: '2026-12-10' });
    expect(await parcela({}, { installmentNumber: 1 })).toMatchObject({ compradaEm: '2027-01-05' });
    expect(await parcela({})).toMatchObject({ compradaEm: null });
  });

  it('sem os campos de parcela, lê do nome e pede para conferir; número impossível também', async () => {
    expect(await ler({ description: 'LOJA*MOVEIS02/06' })).toMatchObject({ parcela: 2, parcelas: 6, motivo: 'parcelas' });
    expect(await ler({ description: 'LOJA 02/06', creditCardMetadata: { paymentType: 'SINGLE' } })).toMatchObject({ parcelas: 1, motivo: null });
    for (const [cardNumber, final] of [['1234', '1234'], ['**** **** **** 5678', '5678'], ['1234-XXXX-9012', '9012'], ['', null], ['**12', null], [null, null]]) {
      expect(await ler({ creditCardMetadata: { cardNumber } })).toMatchObject({ final });
    }
    expect(await ler({ creditCardMetadata: { installmentNumber: 6, totalInstallments: 1 } })).toMatchObject({ parcelas: 1, motivo: 'parcelas' });
    expect(await ler({ creditCardMetadata: { installmentNumber: 1, totalInstallments: 1 } })).toMatchObject({ parcelas: 1, motivo: null });
    // "10/12" era o dia do show: vale o que o banco disse, mas fica para conferir.
    expect(await ler({ description: 'INGRESSO SHOW 10/12', creditCardMetadata: { installmentNumber: 1, totalInstallments: 1 } })).toMatchObject({ parcelas: 1, valor: 1250, motivo: 'parcelas' });
    expect(await ler({ description: 'RESTAURANTE 24/7' })).toMatchObject({ parcelas: 1, motivo: null });
  });

  it('moeda estrangeira: vale o valor em reais, e sem ele pede para conferir', async () => {
    expect(await ler({ currencyCode: 'USD', amount: 13.53, amountInAccountCurrency: 71.76 })).toMatchObject({ valor: 7176, motivo: null });
    expect(await ler({ currencyCode: 'USD', amount: 13.53, amountInAccountCurrency: null })).toMatchObject({ valor: 1353, motivo: 'moeda' });
  });

  it('o ilegível não vira compra', async () => {
    for (const t of [{ id: null }, { date: 'ontem' }, { amount: 0 }, { amount: '12' }, { amount: null }]) expect(await ler(t)).toBeUndefined();
  });

  it('centavos não se perdem na conversão', async () => {
    expect(await ler({ amount: 1.005 * 100 })).toMatchObject({ valor: 10050 });
    expect(await ler({ amount: 19.99 })).toMatchObject({ valor: 1999 });
    expect(await ler({ amount: 0.29 })).toMatchObject({ valor: 29 });
  });
});

describe('ler todas as páginas', () => {
  const todas = () => new Pluggy(async () => CHAVES).transacoes('conta-1', '2026-12-01', true);

  it('repete o filtro de data em cada uma', async () => {
    const espiao = ligarInternet({
      [CAMINHO]: pagina([naPluggy()], '?accountId=conta-1&after=abc%3D%3D'), [`${CAMINHO}&after=abc%3D%3D`]: pagina([naPluggy({ id: 'p2' }), naPluggy()]),
    });
    expect((await todas()).map((t) => t.id)).toEqual(['p1', 'p2']);
    expect(espiao).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['a segunda falha', { status: 500 }], ['volta para a mesma', pagina([], '?after=abc')], ['vem sem marcador', pagina([], '?accountId=1')], ['não traz a lista', { status: 200, dados: {} }],
  ])('se %s, falha tudo', async (_, segunda) => {
    ligarInternet({ [CAMINHO]: pagina([naPluggy()], '?after=abc'), [`${CAMINHO}&after=abc`]: segunda });
    await expect(todas()).rejects.toThrow('A Pluggy está com problemas agora');
  });
});

describe('a busca', () => {
  const ITEM = '/items/item-1';
  const CONTAS = '/accounts?itemId=item-1';
  const item = (lastUpdatedAt: string, resto = {}) => ({ status: 200, dados: { status: 'UPDATED', executionStatus: 'SUCCESS', lastUpdatedAt, ...resto } });
  const contas = { status: 200, dados: { results: [{ id: 'conta-1', type: 'CREDIT', name: 'Cartão', number: '1234' }] } };
  const TRANSACOES = '/v2/transactions?accountId=conta-1&dateFrom=2026-11-29';
  const INVESTIMENTOS = '/v2/investments?itemId=item-1';
  const caminhos = (espiao: ReturnType<typeof ligarInternet>) => espiao.mock.calls.map(([e]) => e.replace('https://api.pluggy.ai', ''));

  beforeEach(async () => {
    await repo.guardarChavesDaPluggy(CHAVES);
    await ligar();
  });

  it('traz as compras, espera uma hora, e depois só baixa de novo se o banco mandou algo', async () => {
    const respostas: Record<string, Resposta> = { [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas, [TRANSACOES]: pagina([naPluggy()]), [INVESTIMENTOS]: pagina([]) };
    let espiao = ligarInternet(respostas);
    await buscarCompras(repo);
    expect(caminhos(espiao)).toEqual(['/auth', ITEM, CONTAS, TRANSACOES, INVESTIMENTOS]);
    expect(await novas()).toMatchObject([{ dia: '2026-12-20', valor: 1250, meioId: cartao }]);
    expect(await ultimaBusca(repo)).toMatchObject({ problemas: [] });

    espiao.mockClear();
    await buscarCompras(repo);
    expect(espiao).not.toHaveBeenCalled();

    vi.setSystemTime(new Date('2026-12-23T13:30:00'));
    await buscarCompras(repo);
    expect(caminhos(espiao)).toEqual(['/auth', ITEM]);

    espiao.mockClear();
    await buscarCompras(repo, true);
    expect(caminhos(espiao)).toEqual(['/auth', ITEM, CONTAS, TRANSACOES, INVESTIMENTOS]);

    vi.setSystemTime(new Date('2027-05-10T12:00:00'));
    espiao = ligarInternet({ ...respostas, [ITEM]: item('2027-05-10T08:00:00.000Z') });
    await buscarCompras(repo);
    // Relê 90 dias antes da última leitura, e não só de agora: nada do meio do caminho se perde.
    expect(caminhos(espiao).at(-2)).toBe(TRANSACOES);
    await buscarCompras(repo, true);
    expect(caminhos(espiao).at(-2)).toBe('/v2/transactions?accountId=conta-1&dateFrom=2027-02-07');
  });

  it('sem autorização, a lista vazia não apaga o que falta conferir', async () => {
    ligarInternet({ [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas, [TRANSACOES]: pagina([naPluggy()]) });
    await buscarCompras(repo);
    ligarInternet({ [ITEM]: item('2026-12-24T08:00:00.000Z', { status: 'LOGIN_ERROR' }), [CONTAS]: { status: 200, dados: { results: [] } }, [TRANSACOES]: pagina([]) });
    await buscarCompras(repo, true);
    expect(await novas()).toHaveLength(1);
    expect((await ultimaBusca(repo)).problemas).toEqual(['Banco: Precisa de uma nova autorização no site da Pluggy.']);
  });

  it('se a conta sumiu da Pluggy, avisa em vez de ficar parada sem dizer nada', async () => {
    ligarInternet({ [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: { status: 200, dados: { results: [] } } });
    await buscarCompras(repo);
    expect((await ultimaBusca(repo)).problemas).toEqual([expect.stringContaining('não aparece mais')]);
    expect((await repo.contasLigadas())[0]!.lidaEm).toBeNull();
  });

  it('uma falha no meio não marca a conta como lida, e um banco não atrapalha o outro', async () => {
    await repo.criarConexao('item-2', 'Segundo');
    await repo.ligarConta({ contaId: 'conta-2', conexaoId: 2, meioId: outroCartao, desde: '2026-12-01' });
    ligarInternet({
      [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas, [TRANSACOES]: { status: 500 },
      '/items/item-2': item('2026-12-23T08:00:00.000Z'), '/accounts?itemId=item-2': { status: 200, dados: { results: [{ id: 'conta-2', type: 'CREDIT' }] } },
      '/v2/transactions?accountId=conta-2&dateFrom=2026-11-29': pagina([naPluggy()]),
    });
    await buscarCompras(repo);
    expect((await repo.contasLigadas()).map((c) => c.lidaEm)).toEqual([null, '2026-12-23T08:00:00.000Z']);
    expect(await novas()).toMatchObject([{ meioId: outroCartao }]);
    expect((await ultimaBusca(repo)).problemas).toEqual(['Banco: A Pluggy está com problemas agora. Tente mais tarde.']);
  });

  it('sem internet, avisa quem pediu e tenta na próxima abertura', async () => {
    vi.spyOn(internet, 'responder').mockRejectedValue(new Error('caiu'));
    await expect(buscarCompras(repo)).rejects.toThrow('A Pluggy não respondeu');
    expect(await ultimaBusca(repo)).toEqual({ em: null, problemas: [] });
  });

  it('duas telas pedindo ao mesmo tempo fazem uma busca só; um app que trancou não segura a próxima', async () => {
    const espiao = ligarInternet({ [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas, [TRANSACOES]: pagina([naPluggy()]) });
    await Promise.all([buscarCompras(repo), buscarCompras(repo)]);
    expect(caminhos(espiao).filter((c) => c === ITEM)).toHaveLength(1);

    const outra = await abrir();
    await outra.guardarChavesDaPluggy(CHAVES);
    await outra.criarMeio('Cartão', 'credito', CICLO);
    await ligar('conta-1', 1, '2026-12-01', outra);
    espiao.mockClear();
    await Promise.all([buscarCompras(repo, true), buscarCompras(outra, true)]);
    expect(caminhos(espiao).filter((c) => c === ITEM)).toHaveLength(2);
  });

  it('escolher um dia anterior no meio da busca não esconde as compras de antes', async () => {
    const ANTES = '/v2/transactions?accountId=conta-1&dateFrom=2026-10-30';
    let trocou: Promise<void> | null = null;
    const espiao = ligarInternet({
      [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas,
      [TRANSACOES]: () => { trocou ??= ligar('conta-1', cartao, '2026-11-01'); return pagina([naPluggy()]); },
      [ANTES]: pagina([naPluggy(), naPluggy({ id: 'p2', date: '2026-11-03T03:00:00.000Z', amount: 40 })]),
    });
    const primeira = buscarCompras(repo);
    const segunda = buscarCompras(repo);
    await Promise.all([primeira, segunda]);
    expect(caminhos(espiao)).toContain(ANTES);
    expect((await novas()).map((c) => c.valor)).toEqual([1250, 4000]);
  });

  it('desligar o banco ou parar de trazer a conta leva junto os avisos dele', async () => {
    for (const sair of [() => repo.desligarPluggy(), () => repo.soltarConta('conta-1'), () => repo.removerConexao(1), () => repo.removerMeio(cartao)]) {
      await repo.guardarPreferencia('busca-do-banco', JSON.stringify({ em: 1, problemas: [{ conexaoId: 1, texto: 'Banco: parou.' }] }));
      expect((await ultimaBusca(repo)).problemas).toHaveLength(1);
      await sair();
      expect(await ultimaBusca(repo)).toEqual({ em: null, problemas: [] });
    }
  });

  it('desligar no meio da busca não deixa um aviso que ninguém mais tira', async () => {
    ligarInternet({ [ITEM]: () => { void repo.desligarPluggy(); return item('2026-12-23T08:00:00.000Z', { status: 'OUTDATED' }); } });
    await buscarCompras(repo);
    expect(await ultimaBusca(repo)).toEqual({ em: null, problemas: [] });
  });

  it('trocar a chave vencida tira o aviso, e a próxima abertura já busca', async () => {
    vi.spyOn(internet, 'responder').mockResolvedValue({ status: 401, dados: { codeDescription: 'CLIENT_SECRET_EXPIRED' } });
    await buscarCompras(repo);
    expect((await ultimaBusca(repo)).problemas).toHaveLength(1);
    await repo.guardarChavesDaPluggy(CHAVES);
    expect((await ultimaBusca(repo)).problemas).toEqual([]);
    ligarInternet({ [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas, [TRANSACOES]: pagina([naPluggy()]) });
    await buscarCompras(repo);
    expect(await novas()).toHaveLength(1);
  });

  it('depois de restaurar um backup, que não leva as chaves, diz o que falta', async () => {
    const bruto = bancoEmMemoria();
    await migrar(bruto);
    const outro = new Repositorio(bruto);
    await outro.criarMeio('Cartão', 'credito', CICLO);
    await ligar('conta-1', 1, '2026-12-01', outro);
    expect((await ultimaBusca(outro)).problemas).toEqual([expect.stringMatching(/^Faltam as chaves da Pluggy/)]);
  });

  it('resolvido o problema no site, a próxima abertura busca sem esperar uma hora', async () => {
    ligarInternet({ [ITEM]: item('2026-12-23T08:00:00.000Z', { status: 'LOGIN_ERROR' }) });
    await buscarCompras(repo);
    const espiao = ligarInternet({ [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas, [TRANSACOES]: pagina([naPluggy()]) });
    espiao.mockClear();
    await buscarCompras(repo);
    expect(espiao).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2026-12-23T12:10:00'));
    await buscarCompras(repo);
    expect((await ultimaBusca(repo)).problemas).toEqual([]);
    expect(await novas()).toHaveLength(1);
  });

  it('um banco que não responde não impede o outro, e chave recusada encerra a busca', async () => {
    await repo.criarConexao('item-2', 'Segundo');
    await repo.ligarConta({ contaId: 'conta-2', conexaoId: 2, meioId: outroCartao, desde: '2026-12-01' });
    const segundo = {
      '/items/item-2': item('2026-12-23T08:00:00.000Z'), '/accounts?itemId=item-2': { status: 200, dados: { results: [{ id: 'conta-2', type: 'CREDIT' }] } },
      '/v2/transactions?accountId=conta-2&dateFrom=2026-11-29': pagina([naPluggy()]),
    };
    ligarInternet({ [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: contas, [TRANSACOES]: () => { throw new Error('caiu'); }, ...segundo });
    await buscarCompras(repo);
    expect(await novas()).toMatchObject([{ meioId: outroCartao }]);
    expect((await ultimaBusca(repo)).problemas).toEqual([expect.stringMatching(/^Banco: A Pluggy não respondeu/)]);
    const espiao = vi.spyOn(internet, 'responder').mockResolvedValue({ status: 401, dados: { codeDescription: 'CLIENT_SECRET_EXPIRED' } });
    espiao.mockClear();
    await buscarCompras(repo, true);
    expect(espiao).toHaveBeenCalledTimes(1);
    expect((await ultimaBusca(repo)).problemas).toEqual([expect.stringMatching(/^Banco: A Client Secret venceu/)]);
  });

  it('compras paradas há dias avisam, mesmo com a conexão se atualizando', async () => {
    const parte = (dia: string, isUpdated = false) => ({ status: 200, dados: { status: 'UPDATED', executionStatus: 'PARTIAL_SUCCESS', lastUpdatedAt: '2026-12-23T08:00:00.000Z', statusDetail: { transactions: { isUpdated, lastUpdatedAt: dia }, investments: { isUpdated: false, lastUpdatedAt: '2026-01-01T00:00:00.000Z' }, identity: null } } });
    const situacao = async (r: Resposta) => { ligarInternet({ [ITEM]: r }); return (await new Pluggy(async () => CHAVES).conexao('item-1')).situacao; };
    expect(await situacao(parte('2026-12-01T08:00:00.000Z'))).toBe('parada');
    expect(await situacao(parte('2026-12-22T08:00:00.000Z'))).toBe('parcial');
    expect(await situacao(parte('2026-12-23T08:00:00.000Z', true))).toBe('parcial');
  });

  it('sem nenhum banco, nem fala com a Pluggy', async () => {
    const espiao = ligarInternet({});
    await repo.removerConexao(1);
    await buscarCompras(repo, true);
    expect(espiao).not.toHaveBeenCalled();
  });

  it('na conta, o que está só agendado espera o dia', async () => {
    await ligar('conta-1', conta);
    ligarInternet({
      [ITEM]: item('2026-12-23T08:00:00.000Z'), [CONTAS]: { status: 200, dados: { results: [{ id: 'conta-1', type: 'BANK' }] } },
      // O de hoje ainda pode ser cancelado: os dados da Pluggy são de hoje cedo.
      [TRANSACOES]: pagina([naPluggy({ amount: -10, date: '2027-01-10T03:00:00.000Z' }), naPluggy({ id: 'p3', amount: -30, date: '2026-12-23T03:00:00.000Z' }), naPluggy({ id: 'p2', amount: -20 })]),
    });
    await buscarCompras(repo);
    expect((await novas()).map((c) => c.valor)).toEqual([2000]);
  });
});
