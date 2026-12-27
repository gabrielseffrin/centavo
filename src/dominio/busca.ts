import { dividirEmParcelas, type Centavos } from './dinheiro';

export const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** O que se procura de um lançamento. `escondidos` são nomes que a tela não mostra, como o que o banco usa. */
export type Pesquisado = { textos: (string | null)[]; escondidos: (string | null)[]; valor: Centavos; parcelas: number };
export type Pronto = { texto: string; escondido: string; valores: string[] };

const emReais = (valor: Centavos) => `${Math.trunc(valor / 100)},${String(valor % 100).padStart(2, '0')}`;

/** Feito uma vez por lançamento: a cada letra digitada, só resta comparar. */
export function preparar({ textos, escondidos, valor, parcelas }: Pesquisado): Pronto {
  const juntar = (partes: (string | null)[]) => normalizar(partes.filter(Boolean).join(' '));
  // Quem procura pela fatura tem na mão o valor da parcela, não o da compra.
  const valores = new Set([valor, ...dividirEmParcelas(valor, parcelas)]);
  return { texto: juntar(textos), escondido: juntar(escondidos), valores: [...valores].map(emReais) };
}

const NUMERO = /^(\d{1,3}(?:\.\d{3})+|\d+)(,\d{0,2})?$/;

/** "50" acha de 50,00 a 50,99, e "49,9" acha 49,90 a 49,99. */
function valorQueServe(palavra: string): (valor: string) => boolean {
  const numero = NUMERO.exec(palavra);
  if (!numero) return () => false;
  const reais = String(Number(numero[1]!.replaceAll('.', '')));
  const comeco = `${reais}${numero[2] ?? ','}`;
  return (valor) => valor.startsWith(comeco);
}

/** Todas as palavras precisam aparecer, em qualquer ordem. Um termo vazio não acha nada. */
export function procurar<T extends { busca: Pronto }>(itens: T[], termo: string): T[] {
  const palavras = normalizar(termo).replaceAll('r$', ' ').split(/\s+/).filter(Boolean).map((palavra) => ({ palavra, serve: valorQueServe(palavra) }));
  if (palavras.length === 0) return [];
  return itens.filter(({ busca }) => palavras.every(({ palavra, serve }) =>
    busca.texto.includes(palavra) || busca.escondido.includes(palavra) || busca.valores.some(serve)));
}

/** O nome escondido que explica por que este apareceu, se o que está na tela não explica. */
export function nomeQueAchou({ busca }: { busca: Pronto }, escondidos: (string | null)[], termo: string): string | null {
  const palavras = normalizar(termo).split(/\s+/).filter((p) => p !== '' && !busca.texto.includes(p));
  return escondidos.find((nome) => nome !== null && palavras.some((p) => normalizar(nome).includes(p))) ?? null;
}
