import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native';
import type { Tecla } from '@/dominio/dinheiro';

/**
 * Digitação com dois polegares. O React Native entrega todos os dedos à primeira tecla tocada, então
 * o Pressable perde dígitos quando um desce antes de o outro subir. Com um dedo só, vale o Pressable;
 * a partir do segundo, as teclas são contadas aqui, pela posição de cada toque.
 */
export function leitorDeDedos(teclas: Tecla[][]) {
  const grade = { x: 0, y: 0, largura: 1, altura: 1 };
  /** Teclas sob dedos que ainda não subiram. */
  const pendentes = new Map<unknown, Tecla>();
  let juntos = false;
  let aoTeclar: (tecla: Tecla) => void = () => {};

  return {
    /** O campo pode mudar com o teclado aberto; as medidas das teclas continuam valendo. */
    mandarPara(destino: (tecla: Tecla) => void) {
      aoTeclar = destino;
    },
    /** Todas as teclas têm o mesmo tamanho. */
    mediu({ nativeEvent: { layout } }: LayoutChangeEvent) {
      grade.largura = layout.width;
      grade.altura = layout.height;
    },
    /** `linha` e `coluna` são as da tecla que recebeu o evento, isto é, a do primeiro dedo. */
    desceu(linha: number, coluna: number, { nativeEvent }: GestureResponderEvent) {
      const [dedo] = nativeEvent.changedTouches;
      if (!dedo) return;
      juntos = nativeEvent.touches.length > 1;
      // Como nos teclados comuns, um novo dedo confirma os anteriores: a ordem é a de descida.
      const anteriores = juntos ? [...pendentes.values()] : [];
      pendentes.clear();
      anteriores.forEach((tecla) => aoTeclar(tecla));
      if (!juntos) {
        grade.x = dedo.pageX - dedo.locationX - coluna * grade.largura;
        grade.y = dedo.pageY - dedo.locationY - linha * grade.altura;
      }
      const tecla = juntos
        ? teclas[Math.floor((dedo.pageY - grade.y) / grade.altura)]?.[Math.floor((dedo.pageX - grade.x) / grade.largura)]
        : teclas[linha]?.[coluna];
      if (tecla) pendentes.set(dedo.identifier, tecla);
    },
    subiu({ nativeEvent }: GestureResponderEvent) {
      const dedo = nativeEvent.changedTouches[0]?.identifier;
      const tecla = pendentes.get(dedo);
      if (!juntos || !tecla) return;
      pendentes.delete(dedo);
      aoTeclar(tecla);
    },
    /** O sistema tomou o gesto, como no Voltar pela borda da tela. */
    cancelou: () => pendentes.clear(),
    /** Toque de um dedo só, ou do leitor de tela. */
    tocou(tecla: Tecla) {
      if (!juntos) aoTeclar(tecla);
    },
  };
}
