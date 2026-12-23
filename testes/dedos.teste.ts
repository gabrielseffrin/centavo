import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Tecla } from '@/dominio/dinheiro';
import { leitorDeDedos } from '@/ui/dedos';

const TECLAS: Tecla[][] = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['00', '0', 'apagar']];
const LARGURA = 120, ALTURA = 54, ESQUERDA = 8, TOPO = 500;

let digitado: Tecla[];
let leitor: ReturnType<typeof leitorDeDedos>;
let naTela: number[];
let alvo: [number, number];

/** Como no JSTouchDispatcher e no TouchesHelper: todos os dedos vão para a tecla do primeiro. */
const evento = (dedo: number, x = 0, y = 0) => ({ nativeEvent: {
  touches: naTela.map((identifier) => ({ identifier })),
  changedTouches: [{ identifier: dedo, pageX: x, pageY: y,
    locationX: x - ESQUERDA - alvo[1] * LARGURA, locationY: y - TOPO - alvo[0] * ALTURA }],
} }) as unknown as GestureResponderEvent;
function desce(dedo: number, tecla: Tecla) {
  const linha = TECLAS.findIndex((l) => l.includes(tecla)), coluna = TECLAS[linha]!.indexOf(tecla);
  if (naTela.length === 0) alvo = [linha, coluna];
  naTela.push(dedo);
  leitor.desceu(...alvo, evento(dedo, ESQUERDA + (coluna + 0.8) * LARGURA, TOPO + (linha + 0.2) * ALTURA));
}
function sobe(dedo: number) {
  naTela = naTela.filter((d) => d !== dedo);
  leitor.subiu(evento(dedo));
}

beforeEach(() => {
  digitado = [];
  naTela = [];
  leitor = leitorDeDedos(TECLAS);
  leitor.mandarPara((tecla) => digitado.push(tecla));
  leitor.mediu({ nativeEvent: { layout: { width: LARGURA, height: ALTURA } } } as LayoutChangeEvent);
});

describe('dois polegares no teclado de valor', () => {
  it('com um dedo só, quem conta é o Pressable', () => {
    desce(0, '5');
    leitor.tocou('5');
    sobe(0);
    expect(digitado).toEqual(['5']);
  });

  it('conta cada tecla uma vez, na ordem em que os dedos descem', () => {
    desce(0, '1'); desce(1, '6'); sobe(0); desce(0, '00'); sobe(1); sobe(0);
    leitor.tocou('1');
    expect(digitado).toEqual(['1', '6', '00']);
  });

  it('não depende de qual dedo sobe primeiro', () => {
    desce(0, '9'); desce(1, '1'); sobe(1); sobe(0);
    leitor.tocou('9');
    expect(digitado).toEqual(['9', '1']);
  });

  it('o Voltar pela borda não digita', () => {
    desce(0, '1'); leitor.cancelou(); naTela = [];
    desce(0, '2'); desce(1, '3'); leitor.cancelou(); naTela = [];
    expect(digitado).toEqual(['2']);
    desce(0, '4'); leitor.tocou('4'); sobe(0);
    expect(digitado).toEqual(['2', '4']);
  });

  it('ao trocar de campo com o teclado aberto, os dois polegares seguem valendo', () => {
    const outroCampo: Tecla[] = [];
    leitor.mandarPara((tecla) => outroCampo.push(tecla));
    desce(0, '7'); desce(1, 'apagar'); sobe(0); sobe(1);
    expect(outroCampo).toEqual(['7', 'apagar']);
    expect(digitado).toEqual([]);
  });

  it('ignora um segundo dedo fora das teclas', () => {
    desce(0, '1');
    naTela.push(1);
    leitor.desceu(...alvo, evento(1, 200, 100));
    sobe(1); sobe(0);
    expect(digitado).toEqual(['1']);
  });
});
