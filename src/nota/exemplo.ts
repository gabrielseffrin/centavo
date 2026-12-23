import type { LinhaLida } from '@/dominio/nota';
import { diaCompleto, hoje } from '@/dominio/datas';

const trecho = (texto: string, x: number, linha: number): LinhaLida => {
  const [direita, alto] = [x + texto.length * 12, linha * 30];
  return { texto, cantos: [[x, alto], [direita, alto], [direita, alto + 24], [x, alto + 24]] };
};

/** Nota inventada, para testar as telas no Expo Go. */
export const NOTA_DE_EXEMPLO: LinhaLida[] = [
  trecho('CNPJ: 11.222.333/0001-81 Mercado Boa Esquina Ltda', 0, 0),
  trecho('Documento Auxiliar da Nota Fiscal de Consumidor Eletronica', 0, 1),
  trecho('Valor a Pagar R$', 0, 2), trecho('62,70', 600, 2),
  trecho('Cartao de Credito', 0, 3), trecho('62,70', 600, 3),
  trecho(`NFC-e n 000012345 Serie 001 ${diaCompleto(hoje())} 12:30:00`, 0, 4),
];
