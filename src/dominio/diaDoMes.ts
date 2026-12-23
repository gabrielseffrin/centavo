/** Lê um campo de "dia do mês"; null enquanto não for de 1 a 31. */
export function lerDiaDoMes(texto: string): number | null {
  const n = Number(texto);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}
