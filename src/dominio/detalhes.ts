import { diaPorExtenso, type Dia } from './datas';
import { dividirEmParcelas, formatarReais, type Centavos } from './dinheiro';

const NA_FRENTE = 4;

/**
 * As categorias que aparecem sem abrir "Mais". A ordem é a da lista, e os usos são de meses encerrados: dentro do mês nada
 * muda de lugar, para a mão decorar. A escolhida aparece sempre.
 */
export function categoriasDaFrente<C extends { id: number }>(todas: C[], usos: Map<number, number>, escolhida: number | null): { frente: C[]; temMais: boolean } {
  if (todas.length <= NA_FRENTE + 1) return { frente: todas, temMais: false };
  const vezes = ({ id }: C) => usos.get(id) ?? 0;
  const maisUsadas = new Set([...todas].sort((a, b) => vezes(b) - vezes(a)).slice(0, NA_FRENTE));
  return { frente: [...todas.filter((c) => maisUsadas.has(c)), ...todas.filter((c) => c.id === escolhida && !maisUsadas.has(c))], temMais: true };
}

/** A linha fechada: o dia e as parcelas. */
export function quandoFoi(dia: Dia, parcelas: number | null, valor: Centavos, hoje: Dia): string {
  const quando = diaPorExtenso(dia, hoje);
  if (parcelas === null) return quando;
  return `${quando}, ${parcelas === 1 ? 'à vista' : `em ${parcelas}x de ${formatarReais(dividirEmParcelas(valor, parcelas).at(-1)!)}`}`;
}

/** O que foge do comum, junto da fatura. */
export function juntarDetalhes(partes: (string | false | null | undefined)[]): string | undefined {
  const texto = partes.filter(Boolean).join(', ');
  return texto ? `${texto[0]!.toUpperCase()}${texto.slice(1)}` : undefined;
}
