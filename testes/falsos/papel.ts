import type { LinhaLida, Ponto } from '@/dominio/nota';

const LARGURA_DA_LETRA = 12;
const ALTURA_DA_LETRA = 24;
const ENTRELINHA = 30;

/**
 * Transforma um texto monoespaçado no que o leitor devolveria da foto: três espaços ou mais
 * separam trechos, o papel pode estar girado e os trechos vêm fora de ordem. `entortar` recebe um ponto
 * do papel liso e diz onde ele sai na foto de um papel curvo.
 */
export function papel(texto: string, graus = 0.7, entortar = (x: number, y: number): Ponto => [x, y]): LinhaLida[] {
  const angulo = (graus * Math.PI) / 180;
  const girar = (...liso: Ponto): Ponto => {
    const [x, y] = entortar(...liso);
    return [x * Math.cos(angulo) - y * Math.sin(angulo), x * Math.sin(angulo) + y * Math.cos(angulo)];
  };
  const linhas = texto.replace(/^\n/, '').split('\n').flatMap((linha, n) =>
    [...linha.matchAll(/\S(?:.*?\S)??(?=\s{3,}|\s*$)/g)].map((m): LinhaLida => {
      const esquerda = m.index * LARGURA_DA_LETRA;
      const direita = esquerda + m[0].length * LARGURA_DA_LETRA;
      const alto = n * ENTRELINHA;
      const baixo = alto + ALTURA_DA_LETRA;
      return { texto: m[0], cantos: [girar(esquerda, alto), girar(direita, alto), girar(direita, baixo), girar(esquerda, baixo)] };
    }));
  const embaralhado = ({ texto: t, cantos: [[x, y]] }: LinhaLida) => Math.abs(Math.round(x * 7919 + y * 31 + t.length)) % 1013;
  return linhas.sort((a, b) => embaralhado(a) - embaralhado(b));
}
