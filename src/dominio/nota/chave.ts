import type { Competencia } from '../datas';

/** O que a chave de acesso de 44 posições já diz, sem consultar a Sefaz. */
export type Chave = { cnpj: string; mes: Competencia; modelo: 'NFC-e' | 'CF-e SAT' | 'NF-e' };

const UFS = new Set([
  11, 12, 13, 14, 15, 16, 17, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 32, 33, 35, 41, 42, 43, 50, 51, 52, 53,
]);
const MODELOS: Record<string, Chave['modelo'] | undefined> = { 65: 'NFC-e', 59: 'CF-e SAT', 55: 'NF-e' };

/** Módulo 11. Letra vale o código ASCII menos 48, por causa do CNPJ com letras. */
function digitoVerificador(corpo: string, maiorPeso: number): number {
  let soma = 0;
  let peso = 2;
  for (let i = corpo.length - 1; i >= 0; i--) {
    soma += (corpo.charCodeAt(i) - 48) * peso;
    peso = peso === maiorPeso ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export function cnpjValido(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(.)\1{13}$/.test(cnpj)) return false;
  const primeiro = digitoVerificador(cnpj.slice(0, 12), 9);
  const segundo = digitoVerificador(cnpj.slice(0, 12) + primeiro, 9);
  return cnpj.endsWith(`${primeiro}${segundo}`);
}

export function lerChave(texto: string): Chave | null {
  const chave = texto.replace(/[\s.-]/g, '').toUpperCase();
  if (!/^\d{6}[0-9A-Z]{12}\d{26}$/.test(chave)) return null;
  const mes = Number(chave.slice(4, 6));
  const modelo = MODELOS[chave.slice(20, 22)];
  if (!UFS.has(Number(chave.slice(0, 2))) || mes < 1 || mes > 12 || !modelo) return null;
  if (digitoVerificador(chave.slice(0, 43), 9) !== Number(chave[43])) return null;
  return { modelo, cnpj: chave.slice(6, 20), mes: `20${chave.slice(2, 4)}-${chave.slice(4, 6)}` };
}
