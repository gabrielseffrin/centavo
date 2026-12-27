import { nomeDoMes, somarMeses, type Competencia } from './datas';
import { formatarReais, type Centavos } from './dinheiro';
import { comMaiuscula } from './texto';

/** O que foi gasto em uma categoria no mês, pelo dia da compra. A parcelada conta uma parcela por mês. */
export type GastoDoMes = { mes: Competencia; categoriaId: number | null; total: Centavos };
type ComLimite = { id: number; nome: string; icone: string; limite: Centavos | null };
export type GastoDaCategoria = {
  id: number | null; nome: string; icone: string;
  total: Centavos;
  /** Null quando não há com o que comparar: nada tinha sido lançado até ali. */
  anterior: Centavos | null;
  /** Só no mês de hoje. */
  limite: Centavos | null;
  /** Das contas fixas desta categoria, o que ainda vence neste mês. Só com limite. */
  porVir: Centavos;
};
/** O que se sabe para comparar meses e acompanhar limites. */
export type BaseDosGastos = {
  gastos: GastoDoMes[];
  categorias: ComLimite[];
  /**
   * O primeiro mês com uma compra à vista. Os de antes só têm parcelas de compras antigas, que entram mesmo sem o resto
   * daquele mês ter sido lançado: compará-los diria que a pessoa quase não gastou.
   */
  desde: Competencia | null;
  porVir: { categoriaId: number | null; valor: Centavos }[];
};
export type MesDeGastos = { mes: Competencia; total: Centavos; anterior: Centavos | null; categorias: GastoDaCategoria[] };

const SEM_CATEGORIA = { id: null, nome: 'Sem categoria', icone: 'help-outline', limite: null };
const somar = (gastos: GastoDoMes[]) => gastos.reduce((soma, { total }) => soma + total, 0);

/** `agora` é o mês de hoje: o limite é o de hoje, e não diz como foi um mês que já passou. */
export function gastosDoMes({ gastos, categorias, desde, porVir }: BaseDosGastos, mes: Competencia, agora: Competencia): MesDeGastos {
  const mesAnterior = somarMeses(mes, -1);
  const deste = gastos.filter((g) => g.mes === mes);
  const doAnterior = gastos.filter((g) => g.mes === mesAnterior);
  // No mês que vem só há parcelas: comparar com um mês inteiro não diria nada.
  const compara = mes <= agora && desde !== null && desde <= mesAnterior;
  const linhas = [...categorias, SEM_CATEGORIA].map(({ id, nome, icone, limite }): GastoDaCategoria => ({
    id, nome, icone,
    total: somar(deste.filter((g) => g.categoriaId === id)),
    anterior: compara ? somar(doAnterior.filter((g) => g.categoriaId === id)) : null,
    limite: mes === agora ? limite : null,
    porVir: mes === agora && limite !== null ? porVir.reduce((soma, c) => (c.categoriaId === id ? soma + c.valor : soma), 0) : 0,
  }));
  return {
    mes, total: somar(deste), anterior: compara ? somar(doAnterior) : null,
    categorias: linhas.filter((c) => c.total !== 0 || c.anterior || c.limite !== null)
      .sort((a, b) => b.total - a.total || (b.anterior ?? 0) - (a.anterior ?? 0)),
  };
}

const MESES_NO_GRAFICO = 6;

export type TotalDoMes = { mes: Competencia; total: Centavos };

/**
 * Até seis meses: os últimos, ou os que terminam no escolhido, se ele não está entre eles. `categoriaId` ausente é tudo.
 * Dos de antes de `desde`, só o escolhido: quase vazios, pareceriam meses sem gasto.
 */
export function mesesDoGrafico({ gastos, desde }: Pick<BaseDosGastos, 'gastos' | 'desde'>, mes: Competencia, agora: Competencia, categoriaId?: number | null): TotalDoMes[] {
  const fim = mes <= agora && mes > somarMeses(agora, -MESES_NO_GRAFICO) ? agora : mes;
  const meses = Array.from({ length: MESES_NO_GRAFICO }, (_, i) => somarMeses(fim, i + 1 - MESES_NO_GRAFICO));
  const contam = gastos.filter((g) => categoriaId === undefined || g.categoriaId === categoriaId);
  return meses.filter((m) => m === mes || (desde !== null && desde <= m)).map((m) => ({ mes: m, total: somar(contam.filter((g) => g.mes === m)) }));
}

/** Em duas palavras, para quem está com a mão no carrinho. */
export function quantoResta(total: Centavos, limite: Centavos): string {
  if (total === limite) return 'no limite';
  // Com mais estorno que compra, restaria mais que o limite inteiro.
  return total < limite ? `restam ${formatarReais(limite - Math.max(0, total))}` : `passou ${formatarReais(total - limite)}`;
}

/** Onde o valor do limite aparece na mesma tela. */
export const comoEstaOLimite = (total: Centavos, limite: Centavos): string =>
  (total === limite ? 'Chegou ao limite' : `${comMaiuscula(quantoResta(total, limite))} do limite`);

/** Na lista das categorias, onde o valor do limite não aparece em outro lugar. */
export const restaDoLimite = (total: Centavos, limite: Centavos): string =>
  (total < limite ? `${comMaiuscula(quantoResta(total, limite))} de ${formatarReais(limite)}` : comoEstaOLimite(total, limite));

const LIMITES_NO_RESUMO = 3;

/** Primeiro quem passou, depois quem está mais perto. Quem passou aparece sempre. */
export function limitesDoResumo(categorias: GastoDaCategoria[]): { aVista: GastoDaCategoria[]; outros: number } {
  const comLimite = categorias.flatMap((c) => (c.limite === null ? [] : [{ c, usado: c.total / c.limite }])).sort((a, b) => b.usado - a.usado);
  const aVista = comLimite.filter(({ usado }, i) => i < LIMITES_NO_RESUMO || usado > 1).map(({ c }) => c);
  return { aVista, outros: comLimite.length - aVista.length };
}

/** O mês anterior inteiro ao lado do que já foi gasto neste, sem dizer se é muito ou pouco. */
export function anteriorInteiro(anterior: Centavos | null, mes: Competencia): string | null {
  if (anterior === null) return null;
  const nome = nomeDoMes(somarMeses(mes, -1));
  if (anterior < 0) return `Em ${nome} voltou mais do que saiu`;
  return anterior === 0 ? `Nada em ${nome}` : `${comMaiuscula(nome)} inteiro: ${formatarReais(anterior)}`;
}

/** Com o mês pela metade, gastar menos que no anterior ainda não quer dizer nada. */
export function comoFoiOAnterior(total: Centavos, anterior: Centavos | null, mes: Competencia, agora: Competencia): string | null {
  if (anterior === null) return null;
  const nome = nomeDoMes(somarMeses(mes, -1));
  if (anterior < 0) return `Em ${nome} voltou mais do que saiu`;
  if (anterior === 0) return total > 0 ? `Nada em ${nome}` : null;
  if (mes === agora) return `${comMaiuscula(nome)}: ${formatarReais(anterior)}`;
  if (total === anterior) return `Igual a ${nome}`;
  return `${formatarReais(Math.abs(total - anterior))} a ${total > anterior ? 'mais' : 'menos'} que em ${nome}`;
}

export const fixasPorVir = (valor: Centavos) => `Ainda vêm ${formatarReais(valor)} de contas fixas`;

/** O que o total de um mês quer dizer, embaixo dele. */
export function oQueEOTotal(total: Centavos, mes: Competencia, agora: Competencia): string {
  if (total < 0) return 'voltou mais do que saiu';
  if (mes > agora) return total === 0 ? 'nada lançado ainda' : 'já lançados para este mês';
  return mes === agora ? 'gastos até agora' : 'gastos no mês';
}

/** Embaixo do total de um mês. No de hoje cabe em uma linha, porque o mês pela metade não diz se foi mais ou menos. */
export function embaixoDoTotal(total: Centavos, anterior: Centavos | null, mes: Competencia, agora: Competencia): string[] {
  const inteiro = mes === agora && total >= 0 ? anteriorInteiro(anterior, mes) : null;
  if (inteiro) return [`até agora. ${inteiro}`];
  return [oQueEOTotal(total, mes, agora), comoFoiOAnterior(total, anterior, mes, agora)].filter((linha) => linha !== null);
}
