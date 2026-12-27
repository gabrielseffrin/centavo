import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar } from '@/dados/esquema';
import { lerGastos, verGrafico, verMes } from '@/dados/gastos';
import { resumo } from '@/dados/panorama';
import { Repositorio, type DadosDoLancamento } from '@/dados/repositorio';
import { valorCurto } from '@/dominio/dinheiro';
import { anteriorInteiro, comoEstaOLimite, comoFoiOAnterior, embaixoDoTotal, fixasPorVir, limitesDoResumo, oQueEOTotal, quantoResta, restaDoLimite, type GastoDaCategoria } from '@/dominio/gastos';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

// Tudo inventado: nenhum nome ou valor aqui veio de uma conta real.
let banco: Banco;
let repo: Repositorio;
let cartao: number;
let conta: number;
let categoria: Map<string, number>;
const irPara = (dia: string) => vi.setSystemTime(new Date(`${dia}T12:00:00`));
/** Os espaços do valor não quebram a linha, e aqui só atrapalham. */
const plano = (texto: string | null) => texto?.replaceAll('\u00A0', ' ') ?? null;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-10-01T12:00:00'), toFake: ['Date'] });
  banco = bancoEmMemoria();
  await migrar(banco);
  repo = new Repositorio(banco);
  cartao = await repo.criarMeio('Cartão', 'credito', { diaFechamento: 28, diaVencimento: 5 });
  conta = await repo.criarMeio('Conta', 'conta', null);
  categoria = new Map((await repo.categorias()).map((c) => [c.nome, c.id]));
  irPara('2026-12-12');
});
afterEach(() => { vi.useRealTimers(); });

const lancar = (d: Partial<DadosDoLancamento> & { categoria?: string } = {}) => {
  const { categoria: nome = 'Mercado', ...dados } = d;
  return repo.criarLancamento({
    tipo: 'gasto', descricao: 'Compra', valor: 10000, data: '2026-12-10', meioId: cartao, categoriaId: categoria.get(nome) ?? null, parcelas: 1, ajusteFatura: 0, ...dados,
  });
};
const ver = async (mes: string, agora = '2026-12') => {
  const { total, anterior, categorias } = verMes(await lerGastos(repo), mes, agora);
  return { total, anterior, categorias: categorias.map((c) => [c.nome, c.total, c.anterior, c.limite]) };
};

describe('gastos por mês', () => {
  it('conta quantas vezes cada categoria foi usada, sem o último dia', async () => {
    for (const data of ['2026-11-01', '2026-11-30', '2026-12-01', '2026-10-31']) await lancar({ data });
    await lancar({ data: '2026-11-15', categoria: 'Lazer' });
    await lancar({ data: '2026-11-15', categoria: 'não existe' });
    expect(await repo.usoDasCategorias('2026-11-01', '2026-12-01')).toEqual(new Map([[categoria.get('Mercado'), 2], [categoria.get('Lazer'), 1]]));
  });

  it('conta no mês da compra, mesmo que a fatura vença depois', async () => {
    await lancar({ data: '2026-12-30', valor: 5000 });
    expect(await ver('2026-12')).toMatchObject({ total: 5000, categorias: [['Mercado', 5000, null, null]] });
    expect((await resumo(repo, '2026-12', '2026-12-12')).porCategoria).toEqual([]);
  });

  it('conta uma parcela por mês, e os meses somam a compra inteira', async () => {
    await lancar({ data: '2026-11-30', valor: 10000, parcelas: 3, categoria: 'Compras' });
    expect((await ver('2026-11')).total).toBe(3334);
    expect((await ver('2026-12')).total).toBe(3333);
    expect((await ver('2027-01')).total).toBe(3333);
    expect((await ver('2027-02')).total).toBe(0);
  });

  it('o ajuste da fatura não muda o mês da compra', async () => {
    await lancar({ data: '2026-12-10', ajusteFatura: 1 });
    expect((await ver('2026-12')).total).toBe(10000);
  });

  it('o estorno abate a categoria dele no mês em que veio', async () => {
    await lancar({ data: '2026-11-10', valor: 10000 });
    await lancar({ data: '2026-12-02', valor: 3000 });
    await lancar({ data: '2026-12-05', valor: 4000, tipo: 'receita' });
    expect(await ver('2026-12')).toEqual({ total: -1000, anterior: 10000, categorias: [['Mercado', -1000, 10000, null]] });
  });

  it('dinheiro que entrou na conta e recarga do vale não são gasto; o que se gasta no vale é', async () => {
    const vale = await repo.criarMeio('Vale', 'vale', null);
    await lancar({ tipo: 'receita', meioId: conta, categoria: 'Outras receitas' });
    await lancar({ tipo: 'receita', meioId: vale, categoria: 'Outras receitas' });
    await lancar({ meioId: vale, valor: 2500 });
    expect(await ver('2026-12')).toMatchObject({ total: 2500, categorias: [['Mercado', 2500, null, null]] });
  });

  it('o convênio conta quando sai do salário do dono, e não quando sai da folha de outra pessoa', async () => {
    const id = await repo.criarMeio('Convênio', 'conta', null);
    await banco.runAsync(`UPDATE meios SET modalidade = 'convenio', desconto = 'meu' WHERE id = ?`, [id]);
    await lancar({ meioId: id, valor: 2000 });
    await lancar({ meioId: id, valor: 500, tipo: 'receita' });
    expect((await ver('2026-12')).total).toBe(1500);
    await banco.runAsync(`UPDATE meios SET desconto = 'outro' WHERE id = ?`, [id]);
    expect((await ver('2026-12')).total).toBe(0);
    expect(await repo.itensDoGasto('2026-12', categoria.get('Mercado')!)).toEqual([]);
  });

  it('o que outra pessoa comprou no cartão fica fora', async () => {
    const pessoaId = await repo.criarPessoa('Ana');
    await lancar({ pessoaId, valor: 7000 });
    await lancar({ valor: 1000 });
    expect((await ver('2026-12')).total).toBe(1000);
  });

  it('a lista da categoria soma o mesmo que a linha dela', async () => {
    await lancar({ data: '2026-10-31', valor: 10001, parcelas: 4 });
    await lancar({ valor: 990 });
    await lancar({ valor: 100, tipo: 'receita' });
    await lancar({ valor: 777, categoria: 'sem' });
    for (const mes of ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02']) {
      const { categorias } = verMes(await lerGastos(repo), mes, '2026-12');
      for (const c of categorias) {
        const itens = await repo.itensDoGasto(mes, c.id);
        expect(itens.reduce((soma, i) => soma + i.valor, 0)).toBe(c.total);
      }
    }
    expect((await repo.itensDoGasto('2026-12', null)).map((i) => i.valor)).toEqual([777]);
    expect((await repo.itensDoGasto('2027-01', categoria.get('Mercado')!)).map((i) => i.numero)).toEqual([4]);
  });
});

describe('limite', () => {
  it('é um por categoria de gasto, e aparece só no mês de hoje, mesmo sem gasto', async () => {
    await repo.definirLimite(categoria.get('Lazer')!, 20000);
    await repo.definirLimite(categoria.get('Salário')!, 20000);
    await lancar({ data: '2026-11-10', valor: 100 });
    expect((await ver('2026-12')).categorias).toEqual([['Mercado', 0, 100, null], ['Lazer', 0, 0, 20000]]);
    expect((await ver('2026-11')).categorias).toEqual([['Mercado', 100, null, null]]);
    await repo.definirLimite(categoria.get('Lazer')!, null);
    expect((await repo.categorias()).every((c) => c.limite === null)).toBe(true);
    await expect(repo.definirLimite(categoria.get('Lazer')!, 0)).rejects.toThrow();
  });

  it('avisa da conta fixa da categoria que ainda vence no mês, até ela ser paga', async () => {
    const casa = categoria.get('Casa')!;
    await repo.definirLimite(casa, 200000);
    const contaId = await repo.criarContaFixa({ descricao: 'Aluguel', valor: 180000, dia: 28, meioId: conta, categoriaId: casa });
    await repo.criarContaFixa({ descricao: 'Internet', valor: 9000, dia: 20, meioId: conta, categoriaId: categoria.get('Assinaturas')! });
    const porVir = async (mes = '2026-12') => verMes(await lerGastos(repo), mes, '2026-12').categorias.map((c) => [c.nome, c.total, c.porVir]);
    expect(await porVir()).toEqual([['Casa', 0, 180000]]);
    expect(plano(fixasPorVir(180000))).toBe('Ainda vêm R$ 1.800,00 de contas fixas');
    await lancar({ data: '2026-12-12', valor: 180000, meioId: conta, categoria: 'Casa', contaFixa: { contaId, mes: '2026-12' } });
    expect(await porVir()).toEqual([['Casa', 180000, 0]]);
    expect(await porVir('2027-01')).toEqual([]);
  });

  it('diz o que é o total do mês', () => {
    const dizer = (total: number, mes: string) => oQueEOTotal(total, mes, '2026-12');
    expect([dizer(100, '2026-12'), dizer(100, '2026-11'), dizer(100, '2027-01'), dizer(0, '2027-01'), dizer(-1, '2026-12')])
      .toEqual(['gastos até agora', 'gastos no mês', 'já lançados para este mês', 'nada lançado ainda', 'voltou mais do que saiu']);
  });

  it('diz quanto resta ou quanto passou', () => {
    const totais = [40000, 60000, 65000, -1000];
    expect(totais.map((total) => plano(comoEstaOLimite(total, 60000)))).toEqual(['Restam R$ 200,00 do limite', 'Chegou ao limite', 'Passou R$ 50,00 do limite', 'Restam R$ 600,00 do limite']);
    expect(totais.map((total) => plano(restaDoLimite(total, 60000)))).toEqual(['Restam R$ 200,00 de R$ 600,00', 'Chegou ao limite', 'Passou R$ 50,00 do limite', 'Restam R$ 600,00 de R$ 600,00']);
  });

  it('no Resumo, diz primeiro quanto resta', () => {
    expect([40000, 60000, 65000, -1000].map((total) => plano(quantoResta(total, 60000)))).toEqual(['restam R$ 200,00', 'no limite', 'passou R$ 50,00', 'restam R$ 600,00']);
  });

  it('no Resumo, quem passou aparece sempre e vem primeiro', () => {
    const c = (id: number, total: number, limite: number | null) => ({ id, nome: String(id), icone: '', total, limite, anterior: null, porVir: 0 }) as GastoDaCategoria;
    const ver = (...lista: GastoDaCategoria[]) => { const { aVista, outros } = limitesDoResumo(lista); return [aVista.map((x) => x.id), outros]; };
    expect(ver(c(1, 900, null), c(2, 10, 100), c(3, 150, 100), c(4, 90, 100))).toEqual([[3, 4, 2], 0]);
    expect(ver(c(1, 10, 100), c(2, 20, 100), c(3, 30, 100), c(4, 40, 100))).toEqual([[4, 3, 2], 1]);
    expect(ver(c(1, 101, 100), c(2, 200, 100), c(3, 300, 100), c(4, 400, 100), c(5, 100, 100))).toEqual([[4, 3, 2, 1], 1]);
  });
});

describe('comparação com o mês anterior', () => {
  it('no Resumo, mostra o mês anterior inteiro sem dizer se é muito', () => {
    expect([null, 0, -500, 10000].map((anterior) => plano(anteriorInteiro(anterior, '2026-12')))).toEqual([null, 'Nada em novembro', 'Em novembro voltou mais do que saiu', 'Novembro inteiro: R$ 100,00']);
  });

  const dizer = (total: number, anterior: number | null, mes = '2026-11') => plano(comoFoiOAnterior(total, anterior, mes, '2026-12'));

  it('mês encerrado diz a diferença', () => {
    expect(dizer(15000, 10000)).toBe('R$ 50,00 a mais que em outubro');
    expect(dizer(8000, 10000)).toBe('R$ 20,00 a menos que em outubro');
    expect(dizer(10000, 10000)).toBe('Igual a outubro');
    expect(dizer(10000, 0)).toBe('Nada em outubro');
    expect(dizer(10000, -500)).toBe('Em outubro voltou mais do que saiu');
    expect(dizer(0, -500)).toBe('Em outubro voltou mais do que saiu');
    expect(dizer(0, 0)).toBeNull();
  });

  it('mês pela metade não diz se foi mais nem menos', () => {
    expect(dizer(8000, 10000, '2026-12')).toBe('Novembro: R$ 100,00');
    expect(dizer(10000, 10000, '2026-12')).toBe('Novembro: R$ 100,00');
    expect(dizer(15000, 10000, '2026-12')).toBe('Novembro: R$ 100,00');
  });

  it('embaixo do total, o mês de hoje cabe em uma linha', () => {
    const linhas = (total: number, anterior: number | null, mes: string) => embaixoDoTotal(total, anterior, mes, '2026-12').map(plano);
    expect(linhas(15000, 10000, '2026-12')).toEqual(['até agora. Novembro inteiro: R$ 100,00']);
    expect(linhas(15000, null, '2026-12')).toEqual(['gastos até agora']);
    expect(linhas(-100, 10000, '2026-12')).toEqual(['voltou mais do que saiu', 'Novembro: R$ 100,00']);
    expect(linhas(15000, 10000, '2026-11')).toEqual(['gastos no mês', 'R$ 50,00 a mais que em outubro']);
    expect(linhas(15000, null, '2027-01')).toEqual(['já lançados para este mês']);
  });

  it('a parcela de uma compra antiga não faz um mês parecer lançado', async () => {
    await lancar({ data: '2026-10-08', valor: 100000, parcelas: 10 });
    expect((await ver('2026-12')).anterior).toBeNull();
    expect(verGrafico(await lerGastos(repo), '2026-12', '2026-12')).toEqual([{ mes: '2026-12', total: 10000 }]);
    await lancar({ data: '2026-12-05', valor: 5000 });
    expect(await ver('2026-12')).toMatchObject({ total: 15000, anterior: null });
    expect(verGrafico(await lerGastos(repo), '2026-12', '2026-12')).toEqual([{ mes: '2026-12', total: 15000 }]);
    await lancar({ data: '2026-11-20', valor: 2000 });
    expect((await ver('2026-12')).anterior).toBe(12000);
  });

  it('o que outra pessoa comprou não começa o histórico', async () => {
    await lancar({ data: '2026-11-10', pessoaId: await repo.criarPessoa('Ana') });
    await lancar({ data: '2026-12-10' });
    expect((await ver('2026-12')).anterior).toBeNull();
  });

  it('não compara antes do primeiro gasto nem no mês que vem', async () => {
    await lancar({ data: '2026-11-10', valor: 100, parcelas: 1 });
    await lancar({ data: '2026-12-10', valor: 200, parcelas: 2 });
    expect((await ver('2026-11')).anterior).toBeNull();
    expect((await ver('2026-12')).anterior).toBe(100);
    expect((await ver('2027-01')).anterior).toBeNull();
  });
});

describe('gráfico', () => {
  it('mostra os seis últimos meses, a partir do primeiro com gasto', async () => {
    await lancar({ data: '2026-10-10', valor: 300, categoria: 'Lazer' });
    await lancar({ data: '2026-12-10', valor: 200, parcelas: 2 });
    const lidos = await lerGastos(repo);
    const grafico = (mes: string, id?: number | null) => verGrafico(lidos, mes, '2026-12', id).map((m) => `${m.mes} ${m.total}`);
    expect(grafico('2026-12')).toEqual(['2026-10 300', '2026-11 0', '2026-12 100']);
    expect(grafico('2026-10')).toEqual(grafico('2026-12'));
    expect(grafico('2026-12', categoria.get('Mercado'))).toEqual(['2026-10 0', '2026-11 0', '2026-12 100']);
    expect(grafico('2026-12', null)).toEqual(['2026-10 0', '2026-11 0', '2026-12 0']);
    expect(grafico('2027-01').at(-1)).toBe('2027-01 100');
  });

  it('o mês escolhido está sempre no gráfico', async () => {
    await lancar({ data: '2025-01-10' });
    const lidos = await lerGastos(repo);
    for (const mes of ['2025-01', '2026-06', '2026-07', '2026-12', '2027-05']) {
      const meses = verGrafico(lidos, mes, '2026-12').map((m) => m.mes);
      expect(meses).toContain(mes);
      expect(meses.length).toBeLessThanOrEqual(6);
    }
  });

  it('o valor da barra é curto', () => {
    expect([0, 49, 85000, 99949, 99950, 120000, 995000, 1234500, 99940000, 123456789, -50000, -49].map(valorCurto))
      .toEqual(['0', '0', '850', '999', '1 mil', '1,2 mil', '10 mil', '12 mil', '999 mil', '1,2 mi', '−500', '0']);
  });
});
