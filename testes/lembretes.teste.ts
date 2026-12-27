import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrar } from '@/dados/esquema';
import { lembretes, lerAvisosLigados, ligarAvisos } from '@/dados/lembretes';
import { Repositorio, type DadosDaContaFixa } from '@/dados/repositorio';
import { lembretesDe, type Vencimentos } from '@/dominio/lembretes';
import { avisosMudos } from '@/lembretes/mudos';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';
import { agendaFalsa } from './falsos/expo';

// Tudo inventado: nenhum dia, nome ou valor daqui veio de uma conta real.
const as = (dia: string) => new Date(`${dia}T12:00:00`);
const nada: Vencimentos = { faturas: [], contas: [], contasNoCartao: [] };
const emTexto = (lista: { dia: string; texto: string }[]) => lista.map((l) => `${l.dia} ${l.texto}`);

describe('quando e o que avisar', () => {
  it('a fatura, 3 dias antes e na véspera; a conta fixa, na véspera', () => {
    expect(emTexto(lembretesDe({ faturas: ['2026-06-10'], contas: ['2026-06-10'], contasNoCartao: ['2026-07-01'] }, '2026-06-01'))).toEqual([
      '2026-06-07 Uma fatura vence em 3 dias',
      '2026-06-09 Uma fatura vence amanhã',
      '2026-06-09 Uma conta fixa vence amanhã',
      '2026-06-30 Uma conta fixa cai no cartão amanhã',
    ]);
  });
  it('as do mesmo dia viram um aviso só', () => {
    expect(emTexto(lembretesDe({ ...nada, faturas: ['2026-06-10', '2026-06-10'], contas: ['2026-06-05', '2026-06-05', '2026-06-05'], contasNoCartao: ['2026-06-20', '2026-06-20'] }, '2026-06-01'))).toEqual([
      '2026-06-04 3 contas fixas vencem amanhã',
      '2026-06-07 2 faturas vencem em 3 dias',
      '2026-06-09 2 faturas vencem amanhã',
      '2026-06-19 2 contas fixas caem no cartão amanhã',
    ]);
  });
  it('o de hoje continua na lista, e o de ontem não', () => {
    const vencimentos = { ...nada, contas: ['2026-06-10'] };
    expect(lembretesDe(vencimentos, '2026-06-09')).toHaveLength(1);
    expect(lembretesDe(vencimentos, '2026-06-10')).toEqual([]);
  });
});

describe('o que está no app', () => {
  let repo: Repositorio;
  let cartao: number;
  let conta: number;
  const HOJE = '2026-06-01';
  const irPara = (dia: string) => vi.setSystemTime(as(dia));
  const marcados = async (agora = HOJE) => emTexto(await lembretes(repo, agora));
  const comprar = (data: string, parcelas = 1) =>
    repo.criarLancamento({ tipo: 'gasto', descricao: 'Mercado da Esquina', valor: 9000, data, meioId: cartao, categoriaId: null, parcelas, ajusteFatura: 0 });
  const fixa = (d: Partial<DadosDaContaFixa> = {}) => repo.criarContaFixa({ descricao: 'Internet', valor: 10000, dia: 15, meioId: conta, categoriaId: null, ...d });

  beforeEach(async () => {
    vi.useFakeTimers({ now: as('2026-05-01'), toFake: ['Date'] });
    const banco = bancoEmMemoria();
    await migrar(banco);
    repo = new Repositorio(banco);
    cartao = await repo.criarMeio('Cartão Azul', 'credito', { diaFechamento: 3, diaVencimento: 10 });
    conta = await repo.criarMeio('Conta', 'conta', null);
    irPara(HOJE);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('começa sem avisar nada, e cada assunto liga e desliga sozinho', async () => {
    await comprar('2026-05-20');
    await fixa();
    expect(await lerAvisosLigados(repo)).toEqual({ faturas: false, contas: false });
    expect(await marcados()).toEqual([]);
    await ligarAvisos(repo, 'faturas', true);
    expect(await marcados()).toEqual(['2026-06-07 Uma fatura vence em 3 dias', '2026-06-09 Uma fatura vence amanhã']);
    await ligarAvisos(repo, 'faturas', false);
    await ligarAvisos(repo, 'contas', true);
    expect(await marcados()).toEqual(['2026-06-14 Uma conta fixa vence amanhã', '2026-07-14 Uma conta fixa vence amanhã']);
  });

  it('a fatura paga ou sem compra não avisa, e a parcelada avisa em cada mês', async () => {
    await ligarAvisos(repo, 'faturas', true);
    expect(await marcados()).toEqual([]);
    await comprar('2026-05-20', 2);
    const deJulho = ['2026-07-07 Uma fatura vence em 3 dias', '2026-07-09 Uma fatura vence amanhã'];
    expect(await marcados()).toEqual(['2026-06-07 Uma fatura vence em 3 dias', '2026-06-09 Uma fatura vence amanhã', ...deJulho]);
    await repo.marcarFatura(cartao, '2026-06', true);
    expect(await marcados()).toEqual(deJulho);
    // O estorno maior que as compras deixa crédito: não há o que pagar.
    await repo.criarLancamento({ tipo: 'receita', descricao: 'Estorno', valor: 50000, data: '2026-06-10', meioId: cartao, categoriaId: null, parcelas: 1, ajusteFatura: 0 });
    expect(await marcados()).toEqual([]);
  });

  it('alcança 60 dias mesmo quando eles tocam um quarto mês', async () => {
    await ligarAvisos(repo, 'faturas', true);
    const diaUm = await repo.criarMeio('Cartão Verde', 'credito', { diaFechamento: 20, diaVencimento: 1 });
    irPara('2027-01-31');
    await repo.criarLancamento({ tipo: 'gasto', descricao: 'Curso', valor: 60000, data: '2027-01-10', meioId: diaUm, categoriaId: null, parcelas: 6, ajusteFatura: 0 });
    expect(await marcados('2027-01-31')).toEqual(expect.arrayContaining(['2027-03-29 Uma fatura vence em 3 dias', '2027-03-31 Uma fatura vence amanhã']));
  });

  it('a conta fixa paga, dispensada ou encerrada não avisa', async () => {
    await ligarAvisos(repo, 'contas', true);
    const internet = await fixa();
    await fixa({ descricao: 'Música', dia: 20, meioId: cartao });
    expect(await marcados()).toEqual([
      '2026-06-14 Uma conta fixa vence amanhã', '2026-06-19 Uma conta fixa cai no cartão amanhã',
      '2026-07-14 Uma conta fixa vence amanhã', '2026-07-19 Uma conta fixa cai no cartão amanhã',
    ]);
    await repo.dispensarConta(internet, ['2026-06']);
    expect(await marcados()).not.toContain('2026-06-14 Uma conta fixa vence amanhã');
    await repo.criarLancamento({ tipo: 'gasto', descricao: 'Internet', valor: 10000, data: HOJE, meioId: conta, categoriaId: null, parcelas: 1, ajusteFatura: 0, contaFixa: { contaId: internet, mes: '2026-07' } });
    expect(await marcados()).not.toContain('2026-07-14 Uma conta fixa vence amanhã');
    await repo.encerrarContaFixa(internet);
    expect(await marcados()).toEqual(['2026-06-19 Uma conta fixa cai no cartão amanhã', '2026-07-19 Uma conta fixa cai no cartão amanhã']);
  });

  it('percebe quando há aviso ligado que o Android não mostra', async () => {
    vi.spyOn(agendaFalsa, 'liberados').mockResolvedValue(false);
    expect(await avisosMudos(repo)).toBe(false);
    await ligarAvisos(repo, 'contas', true);
    expect(await avisosMudos(repo)).toBe(true);
    await ligarAvisos(repo, 'contas', false);
    await ligarAvisos(repo, 'faturas', true);
    expect(await avisosMudos(repo)).toBe(true);
    vi.restoreAllMocks();
    expect(await avisosMudos(repo)).toBe(false);
  });

  it('nenhum texto leva nome nem valor', async () => {
    await ligarAvisos(repo, 'faturas', true);
    await ligarAvisos(repo, 'contas', true);
    await comprar('2026-05-20', 3);
    await fixa();
    const tudo = JSON.stringify(await lembretes(repo, HOJE));
    for (const proibido of ['Azul', 'Internet', 'Mercado', 'Conta"', '90', '100', 'R$']) expect(tudo).not.toContain(proibido);
  });
});
