import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrar } from '@/dados/esquema';
import { entradasAConfirmar, faturasDeAgora, regraDoCiclo, resumo } from '@/dados/panorama';
import { Repositorio } from '@/dados/repositorio';
import { diaDoPagamento, periodoDoDia, periodoDoMes, proximoPagamento, somarDias, type RegraDePagamento } from '@/dominio/periodo';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

const dia10: RegraDePagamento = { dia: 10, fimDeSemana: 'antecipa' };

describe('ciclo do salário', () => {
  it('trata o fim de semana como a pessoa escolheu', () => {
    // 10/01/2027 é domingo; 10/04/2027 é sábado; 10/02/2027 é quarta.
    expect(diaDoPagamento('2027-01', dia10)).toBe('2027-01-08');
    expect(diaDoPagamento('2027-04', dia10)).toBe('2027-04-09');
    expect(diaDoPagamento('2027-02', dia10)).toBe('2027-02-10');
    expect(diaDoPagamento('2027-01', { dia: 10, fimDeSemana: 'adia' })).toBe('2027-01-11');
    expect(diaDoPagamento('2027-04', { dia: 10, fimDeSemana: 'adia' })).toBe('2027-04-12');
    expect(diaDoPagamento('2027-01', { dia: 10, fimDeSemana: 'mantem' })).toBe('2027-01-10');
  });

  it('encontra o período de hoje', () => {
    expect(periodoDoDia('2026-12-22', dia10)).toEqual({ mes: '2026-12', inicio: '2026-12-10', fim: '2027-01-08' });
    expect(periodoDoDia('2027-01-07', dia10).mes).toBe('2026-12');
    expect(periodoDoDia('2027-01-08', dia10).mes).toBe('2027-01');
    expect(periodoDoDia('2026-12-22', null)).toEqual({ mes: '2026-12', inicio: '2026-12-01', fim: '2027-01-01' });
    expect(proximoPagamento('2026-12-22', dia10)).toBe('2027-01-08');
  });

  it('todo dia pertence a exatamente um período, em qualquer regra', () => {
    for (let dia = 1; dia <= 31; dia++) {
      for (const fimDeSemana of ['antecipa', 'mantem', 'adia'] as const) {
        const regra = { dia, fimDeSemana };
        for (let d = '2026-12-01'; d < '2028-04-01'; d = somarDias(d, 1)) {
          const p = periodoDoDia(d, regra);
          if (!(p.inicio <= d && d < p.fim)) throw new Error(`${d} fora de ${JSON.stringify(p)} com ${JSON.stringify(regra)}`);
        }
        expect(periodoDoMes('2027-02', regra).fim).toBe(periodoDoMes('2027-03', regra).inicio);
      }
    }
  });
});

describe('salário dia 10, cartão fecha dia 7 e vence dia 13', () => {
  const HOJE = '2026-12-22';
  let repo: Repositorio;
  let cartao: number;
  let conta: number;

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 12), toFake: ['Date'] });
    const banco = bancoEmMemoria();
    await migrar(banco);
    repo = new Repositorio(banco);
    cartao = await repo.criarMeio('Itaú', 'credito', { diaFechamento: 7, diaVencimento: 13 });
    conta = await repo.criarMeio('Conta', 'conta', null);
    await repo.criarEntradaFixa({ descricao: 'Salário', valor: 500000, ...dia10, meioId: conta });
  });
  afterEach(() => { vi.useRealTimers(); });

  const gasto = (data: string, valor: number, meioId = cartao, parcelas = 1) =>
    repo.criarLancamento({ tipo: 'gasto', descricao: 'x', valor, data, meioId, categoriaId: 1, parcelas, ajusteFatura: 0 });

  it('o salário de janeiro cobre a fatura que vence dia 13', async () => {
    await gasto('2026-12-22', 30000);
    await gasto('2027-01-06', 20000);
    await gasto('2027-01-07', 9900); // dia do fechamento: já é da fatura de fevereiro
    await gasto('2027-01-20', 10000, conta);
    const janeiro = await resumo(repo, '2027-01', HOJE);
    expect(janeiro.periodo).toEqual({ mes: '2027-01', inicio: '2027-01-08', fim: '2027-02-10' });
    expect([janeiro.entra, janeiro.sai]).toEqual([500000, 60000]);
    expect(janeiro.proximos).toEqual([{ mes: '2027-02', total: 9900 }]);
    const [fatura] = await faturasDeAgora(repo, HOJE, regraDoCiclo(await repo.entradasFixas()));
    expect([fatura!.competencia, fatura!.salario]).toEqual(['2027-01', '2027-01-08']);
  });

  it('débito antes do pagamento sai do salário anterior', async () => {
    await gasto('2027-01-05', 7000, conta);
    expect((await resumo(repo, null, HOJE)).sai).toBe(7000);
    expect((await resumo(repo, '2027-01', HOJE)).sai).toBe(0);
  });

  it('confirmar troca a previsão pelo valor real, sem somar os dois', async () => {
    const [prevista, ...resto] = await entradasAConfirmar(repo, HOJE);
    expect(resto).toEqual([]);
    expect([prevista!.mes, prevista!.dia]).toEqual(['2026-12', '2026-12-10']);
    expect(await resumo(repo, null, HOJE)).toMatchObject({ entra: 500000, temPrevisao: true });

    const id = await repo.confirmarEntrada(prevista!.entrada, prevista!.mes, prevista!.dia);
    const real = (await repo.lancamento(id))!;
    await repo.editarLancamento(id, { ...real, valor: 487350, data: '2026-12-09' }); // caiu antes, com desconto
    expect(await resumo(repo, null, HOJE)).toMatchObject({ entra: 487350, temPrevisao: false });
    expect((await resumo(repo, '2026-11', HOJE)).entra).toBe(0);
    expect(await entradasAConfirmar(repo, HOJE)).toEqual([]);
    await expect(repo.confirmarEntrada(prevista!.entrada, prevista!.mes, prevista!.dia)).rejects.toThrow();

    await repo.removerLancamento(id);
    expect((await resumo(repo, null, HOJE)).entra).toBe(500000);
  });

  it('mudar o valor só afeta o que ainda é previsão', async () => {
    const [prevista] = await entradasAConfirmar(repo, HOJE);
    await repo.confirmarEntrada(prevista!.entrada, prevista!.mes, prevista!.dia);
    await repo.editarEntradaFixa(prevista!.entrada.id, { ...prevista!.entrada, valor: 600000 });
    expect((await resumo(repo, null, HOJE)).entra).toBe(500000);
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(600000);
  });

  it('soma um adiantamento e receitas avulsas', async () => {
    await repo.criarEntradaFixa({ descricao: 'Adiantamento', valor: 100000, dia: 25, fimDeSemana: 'mantem', meioId: conta });
    await repo.criarLancamento({ tipo: 'receita', descricao: 'Venda', valor: 5000, data: '2027-01-15', meioId: conta, categoriaId: 14, parcelas: 1, ajusteFatura: 0 });
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(605000);
  });

  it('avisa do pagamento até cinco dias antes', async () => {
    const [dezembro] = await entradasAConfirmar(repo, HOJE);
    await repo.confirmarEntrada(dezembro!.entrada, dezembro!.mes, dezembro!.dia);
    expect(await entradasAConfirmar(repo, '2027-01-02')).toEqual([]);
    expect((await entradasAConfirmar(repo, '2027-01-03')).map((e) => e.mes)).toEqual(['2027-01']);
  });

  it('virar gasto desfaz o vínculo e a previsão volta', async () => {
    const [prevista] = await entradasAConfirmar(repo, HOJE);
    const id = await repo.confirmarEntrada(prevista!.entrada, prevista!.mes, prevista!.dia);
    await repo.editarLancamento(id, { ...(await repo.lancamento(id))!, tipo: 'gasto' });
    expect((await entradasAConfirmar(repo, HOJE)).length).toBe(1);
  });

  it('remover a entrada mantém o que já caiu', async () => {
    const [prevista] = await entradasAConfirmar(repo, HOJE);
    await repo.confirmarEntrada(prevista!.entrada, prevista!.mes, prevista!.dia);
    await repo.removerEntradaFixa(prevista!.entrada.id);
    expect(await resumo(repo, '2026-12', HOJE)).toMatchObject({ regra: null, entra: 500000 });
    await repo.removerMeio(conta);
    expect((await repo.lancamentosDoMes('2026-12')).length).toBe(1);
  });
});
