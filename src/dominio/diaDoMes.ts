/** Lê um campo de "dia do mês"; null enquanto não for de 1 a 31. */
export function lerDiaDoMes(texto: string): number | null {
  const n = Number(texto);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}

/** O que dizer embaixo do campo. Um zero sozinho é o começo de "05", e ainda não é erro. */
export const erroNoDia = (texto: string): string | null =>
  (texto.trim() === '' || texto === '0' || lerDiaDoMes(texto) !== null ? null : 'Use um dia de 1 a 31');
