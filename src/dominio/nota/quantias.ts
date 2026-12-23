import type { Centavos } from '../dinheiro';

/** `exata`: lida com vírgula e só com algarismos, sem conserto. */
export type Quantia = { centavos: Centavos; exata: boolean };

const DIGITO = '[\\dOoIlSB|]';
/** Não pega "2026, 13:30", que é data com hora. */
export const QUANTIA = new RegExp(
  `(?<![\\w|.,/*-])(-?)(${DIGITO}{1,3}(?:[.]${DIGITO}{3}){1,3}|${DIGITO}{1,7})( ?[.,] ?)(${DIGITO}{2})(?![\\w.,/%]| ?%|:\\d)`, 'g');

/** Letras que o leitor põe no lugar de algarismos. */
export const consertar = (s: string) =>
  s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/[. ]/g, '');

/**
 * "RS 240,00" e "R5240,00" são cifrão mal lido; sem isto, viram 5.240,00. Em "VALOR 52,90", o R é
 * da palavra e o 5 é do número. Pontilhado e ponto solto também atrapalham: "TOTAL....9,90", "1. 234,56".
 */
const arrumar = (s: string) => s.replace(/(?<![A-Za-z])R(?:\s?[$S]|5)\s*(?=-?[\dOIl])/g, 'R$ ')
  .replace(/[.*_]{2,}/g, ' ').replace(/(\d) ?\. ?(?=\d{3}[.,]\d{2}(?!\d))/g, '$1.');

export function quantias(crua: string): Quantia[] {
  const texto = arrumar(crua);
  const achadas: Quantia[] = [];
  for (const m of texto.matchAll(QUANTIA)) {
    const [tudo, , inteiro = '', separador, decimais = ''] = m;
    // "40,50L" e "X 5,99" são quantidade e preço unitário.
    const antes = texto.slice(0, m.index);
    if (/(?:\b|\d|UN|KG)[xX×]\s{0,2}$/i.test(antes)) continue;
    // "1 234,56" pode ser 1.234,56.
    if (/\d $/.test(antes) && inteiro.length === 3) continue;
    if (/^\s?(?:KG|UN|LT|L|ML|M3|X|×)\b/i.test(texto.slice(m.index + tudo.length))) continue;
    const escrito = (inteiro + decimais).replace(/[. ]/g, '');
    if (escrito.replace(/\D/g, '').length * 2 < escrito.length) continue;
    achadas.push({
      centavos: Number(consertar(inteiro) + consertar(decimais)),
      exata: separador === ',' && /^\d+(?:\.\d{3})*$/.test(inteiro) && /^\d\d$/.test(decimais),
    });
  }
  return achadas;
}

/** "140 60" e "14060" no fim da linha talvez sejam 140,60. Nunca vale sozinho. */
export function semVirgula(texto: string): Centavos | null {
  const m = /(?:^|\s)(\d{1,5}) ?(\d{2})\s*$/.exec(texto.replace(/^.*[A-Za-z$)]/, ' '));
  return m ? Number(m[1]! + m[2]!) : null;
}

/** "250,8" ou "250," no fim: a borda do papel ficou fora da foto. */
export const cortada = (texto: string) => /\d[.,]\d?\s*$/.test(texto);
