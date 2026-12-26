import { hoje, type Competencia } from '@/dominio/datas';
import { gastosDoMes, mesesDoGrafico, type BaseDosGastos, type MesDeGastos, type TotalDoMes } from '@/dominio/gastos';
import { contasFixasPorVir } from './contas';
import type { Categoria, Repositorio } from './repositorio';

export type Gastos = Omit<BaseDosGastos, 'categorias'> & { categorias: Categoria[] };

/** Todos os meses de uma vez: são poucas linhas, e trocar de mês na tela não espera o banco. */
export async function lerGastos(repo: Repositorio): Promise<Gastos> {
  const [gastos, categorias, desde, porVir] = await Promise.all([
    repo.gastosPorMes(), repo.categorias(), repo.primeiroMesDeGasto(), contasFixasPorVir(repo, hoje()),
  ]);
  return { gastos, categorias, desde, porVir };
}

export const verMes = (lidos: Gastos, mes: Competencia, agora: Competencia): MesDeGastos => gastosDoMes(lidos, mes, agora);
export const verGrafico = (lidos: Gastos, mes: Competencia, agora: Competencia, categoriaId?: number | null): TotalDoMes[] =>
  mesesDoGrafico(lidos, mes, agora, categoriaId);
