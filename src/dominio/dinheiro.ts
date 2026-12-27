/** Todo valor no app é um inteiro em centavos: nunca somamos reais com ponto flutuante. */
export type Centavos = number;

const MAIOR_VALOR: Centavos = 99_999_999_999;

export function formatarReais(valor: Centavos): string {
  const absoluto = Math.abs(Math.trunc(valor));
  const reais = Math.trunc(absoluto / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavos = (absoluto % 100).toString().padStart(2, '0');
  return `${valor < 0 ? '−' : ''}R$\u00A0${reais},${centavos}`;
}

/** Para onde não cabe o valor inteiro, como embaixo de uma barra: "850", "1,2 mil". */
export function valorCurto(valor: Centavos): string {
  const reais = Math.round(Math.abs(valor) / 100);
  if (reais < 1000) return `${valor < 0 && reais > 0 ? '−' : ''}${reais}`;
  const [parte, nome] = reais < 999_500 ? [reais / 1000, 'mil'] : [reais / 1_000_000, 'mi'];
  return `${valor < 0 ? '−' : ''}${(parte < 9.95 ? parte.toFixed(1).replace('.0', '') : parte.toFixed(0)).replace('.', ',')} ${nome}`;
}

export type Tecla = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '00' | 'apagar' | 'zerar';

/** Os dígitos entram pela direita, como nos apps de banco: "1", "12", "123" → 0,01 · 0,12 · 1,23. */
export function comTecla(valor: Centavos, tecla: Tecla): Centavos {
  if (tecla === 'zerar') return 0;
  if (tecla === 'apagar') return Math.trunc(valor / 10);
  const novo = valor * 10 ** tecla.length + Number(tecla);
  return novo <= MAIOR_VALOR ? novo : valor;
}

export const MAXIMO_DE_PARCELAS = 48;

/** Divide sem perder centavos; a sobra vai para a primeira parcela, como fazem os cartões. */
export function dividirEmParcelas(total: Centavos, quantidade: number): Centavos[] {
  if (!Number.isInteger(quantidade) || quantidade < 1) {
    throw new RangeError('A quantidade de parcelas precisa ser um inteiro maior que zero.');
  }
  const base = Math.floor(total / quantidade);
  const sobra = total - base * quantidade;
  return Array.from({ length: quantidade }, (_, i) => (i === 0 ? base + sobra : base));
}
