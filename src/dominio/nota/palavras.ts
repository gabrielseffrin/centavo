/** Uma linha do papel, com as formas de comparar já prontas: cada regra consulta todas as linhas. */
export type Fileira = { texto: string; limpa: string; palavras: string[]; colada: string };

/** U com V e M com N se confundem na fonte das impressoras térmicas ("CUPON", "RODOUIA"). */
const igualar = (s: string) => s.replace(/U/g, 'V').replace(/N/g, 'M');
const trocarNumeroPorLetra = (s: string) =>
  s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B');

export const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

export function fileira(texto: string): Fileira {
  const limpa = semAcento(texto);
  const palavras = limpa.split(/[^A-Z0-9$]+/).filter(Boolean).map((p) => igualar(/[A-Z]/.test(p) ? trocarNumeroPorLetra(p) : p));
  return { texto, limpa, palavras, colada: palavras.join('') };
}

/** Menor número de letras trocadas, a mais ou a menos. `dentro` procura em qualquer ponto do texto. */
function erros(certa: string, lida: string, dentro: boolean): number {
  let anterior = Array.from({ length: lida.length + 1 }, (_, i) => (dentro ? 0 : i));
  for (let i = 1; i <= certa.length; i++) {
    const atual = [i];
    for (let j = 1; j <= lida.length; j++) {
      const troca = certa[i - 1] === lida[j - 1] ? 0 : 1;
      atual[j] = Math.min(anterior[j]! + 1, atual[j - 1]! + 1, anterior[j - 1]! + troca);
    }
    anterior = atual;
  }
  return dentro ? Math.min(...anterior) : anterior[lida.length]!;
}

/**
 * O leitor cola palavras ("ValoraPagarR$"): frase comprida é procurada sem espaços, e palavra
 * curta, só inteira. Dois erros, só em frase longa: com menos letras, PARCELADO viraria
 * CANCELADO e "VALOR PAGO R$" viraria "VALOR A PAGAR".
 */
export function tem({ palavras, colada }: Fileira, ...frases: string[]): boolean {
  return frases.some((frase) => {
    const certa = igualar(frase.replace(/ /g, ''));
    if (certa.length < 5) return palavras.includes(certa);
    if (colada.includes(certa)) return true;
    if (certa.length < 8) return palavras.some((p) => Math.abs(p.length - certa.length) <= 1 && erros(certa, p, false) <= 1);
    return erros(certa, colada, true) <= (certa.length >= 14 ? 2 : 1);
  });
}
