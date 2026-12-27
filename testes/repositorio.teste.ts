import { beforeEach, describe, expect, it } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar, VERSAO_DO_ESQUEMA, versaoDoBanco } from '@/dados/esquema';
import { periodoDoMes } from '@/dominio/periodo';
import { ehCartao, Repositorio, type DadosDoLancamento } from '@/dados/repositorio';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

let repo: Repositorio;
let banco: Banco;
let itau: number;
let conta: number;
const compra = (d: Partial<DadosDoLancamento> = {}): DadosDoLancamento => ({
  tipo: 'gasto', descricao: 'Compra', valor: 10000, data: '2026-12-22', meioId: itau,
  categoriaId: 1, parcelas: 1, ajusteFatura: 0, ...d,
});

beforeEach(async () => {
  banco = bancoEmMemoria();
  await migrar(banco);
  repo = new Repositorio(banco);
  itau = await repo.criarMeio('Itaú', 'credito', { diaFechamento: 28, diaVencimento: 5 });
  conta = await repo.criarMeio('Conta', 'conta', null);
});

describe('repositório', () => {
  it('migra uma vez só', async () => {
    await migrar(banco);
    expect(await versaoDoBanco(banco)).toBe(VERSAO_DO_ESQUEMA);
  });

  it('distribui as parcelas pelas faturas certas', async () => {
    await repo.criarLancamento(compra({ parcelas: 3 }));
    expect(await repo.saidasDesde('2026-12-01')).toEqual([
      { dia: '2027-01-05', total: 3334 },
      { dia: '2027-02-05', total: 3333 },
      { dia: '2027-03-05', total: 3333 },
    ]);
  });

  it('mostra as parcelas nos meses seguintes ao da compra', async () => {
    const id = await repo.criarLancamento(compra({ data: '2026-11-30', parcelas: 4 }));
    await repo.criarLancamento(compra({ data: '2026-11-15', parcelas: 2, tipo: 'receita', valor: 3000, descricao: 'Devolução' }));
    await repo.criarLancamento(compra({ data: '2026-12-31' }));
    const parcelas = async (mes: string) => (await repo.parcelasDoMes(mes)).map((p) => [p.descricao, p.numero, p.valor]);
    expect(await parcelas('2026-11')).toEqual([]);
    expect(await parcelas('2026-12')).toEqual([['Compra', 2, 2500], ['Devolução', 2, -1500]]);
    expect(await parcelas('2027-01')).toEqual([['Compra', 3, 2500]]);
    // Fevereiro não tem dia 30.
    expect(await repo.parcelasDoMes('2027-02')).toMatchObject([{ lancamentoId: id, numero: 4, parcelas: 4, data: '2026-11-30', meioNome: 'Itaú', donoId: null }]);
    expect(await parcelas('2027-03')).toEqual([]);
  });

  it('salvar um lançamento lembra o meio usado e avisa as telas uma vez só', async () => {
    let avisos = 0;
    const avisando = new Repositorio(banco, () => { avisos++; });
    await avisando.criarLancamento(compra({ meioId: conta }));
    expect(avisos).toBe(1);
    expect(await avisando.preferencia('ultimo-meio')).toBe(String(conta));
  });

  it('separa o que sai, o que entra e o estorno', async () => {
    await repo.criarLancamento(compra({ data: '2026-11-30' }));
    await repo.criarLancamento(compra({ data: '2026-11-30', tipo: 'receita', valor: 2500, categoriaId: 13 }));
    await repo.criarLancamento(compra({ data: '2027-01-02', meioId: conta, valor: 1500 }));
    await repo.criarLancamento(compra({ data: '2027-01-05', meioId: conta, tipo: 'receita', valor: 500000 }));
    const resumo = await repo.movimentoDoPeriodo(periodoDoMes('2027-01', null));
    expect(resumo.sai).toBe(10000 - 2500 + 1500);
    expect(resumo.entraAvulsa).toBe(500000);
    expect(resumo.porCategoria.reduce((t, c) => t + c.total, 0)).toBe(resumo.sai);
    expect(await repo.totalDaFatura(itau, '2027-01')).toBe(7500);
  });

  it('mudar o ciclo do cartão não mexe em compras já lançadas', async () => {
    const id = await repo.criarLancamento(compra());
    await repo.editarMeio(itau, 'Itaú', { diaFechamento: 10, diaVencimento: 17 });
    await repo.editarLancamento(id, compra({ descricao: 'Nome novo', categoriaId: 2 }));
    expect(await repo.totalDaFatura(itau, '2027-01')).toBe(10000);
    await repo.editarLancamento(id, compra({ valor: 12000 }));
    expect(await repo.totalDaFatura(itau, '2027-01')).toBe(12000);
    await repo.editarLancamento(id, compra({ data: '2027-01-15' }));
    expect(await repo.totalDaFatura(itau, '2027-01')).toBe(0);
    expect(await repo.totalDaFatura(itau, '2027-02')).toBe(10000);
  });

  it('remove as parcelas junto e preserva o histórico do cartão', async () => {
    const id = await repo.criarLancamento(compra({ parcelas: 5 }));
    await repo.removerMeio(itau);
    expect((await repo.meios()).map((m) => m.nome)).toEqual(['Conta']);
    expect((await repo.lancamento(id))?.meioNome).toBe('Itaú');
    await repo.removerLancamento(id);
    expect(await banco.getAllAsync('SELECT * FROM parcelas', [])).toEqual([]);
  });

  it('desfaz tudo quando uma gravação falha', async () => {
    await expect(repo.criarLancamento(compra({ meioId: conta, parcelas: 2 }))).rejects.toThrow(/crédito/);
    await expect(repo.criarLancamento(compra({ valor: 0 }))).rejects.toThrow();
    expect(await repo.lancamentosDoMes('2026-12')).toEqual([]);
  });

  it('aguenta gravações simultâneas', async () => {
    await Promise.all(Array.from({ length: 20 }, () => repo.criarLancamento(compra())));
    expect(await repo.totalDaFatura(itau, '2027-01')).toBe(200000);
  });

  it('marca fatura como paga e ignora as anteriores ao cadastro', async () => {
    const cartao = (await repo.meio(itau))!;
    if (!ehCartao(cartao)) throw new Error('esperava cartão');
    expect(await repo.faturaEstaPaga(cartao, '2020-01')).toBe(true);
    expect(await repo.faturaEstaPaga(cartao, '2099-01')).toBe(false);
    await repo.marcarFatura(itau, '2099-01', true);
    expect(await repo.faturaEstaPaga(cartao, '2099-01')).toBe(true);
  });

  it('filtra categorias por tipo e solta os lançamentos da removida', async () => {
    expect((await repo.categorias('receita')).every((c) => c.tipo === 'receita')).toBe(true);
    expect((await repo.categorias()).length).toBe(14);
    const id = await repo.criarLancamento(compra());
    await repo.removerCategoria(1);
    expect((await repo.lancamento(id))?.categoriaId).toBeNull();
  });
});
