import Ionicons from '@expo/vector-icons/Ionicons';
import { createContext, use, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { comTecla, type Centavos, type Tecla } from '@/dominio/dinheiro';
import { leitorDeDedos } from './dedos';
import { espaco, fontes, useCores } from './tema';

/*
 * Os campos de dinheiro usam este teclado, e não o do sistema: num Galaxy S23 com Android 17, o do
 * sistema abria e só digitava depois de um segundo toque, e a causa não apareceu nas fontes.
 * De quebra, a tela não espera nem salta quando ele abre.
 */

/** O campo que está recebendo as teclas. */
export type CampoAtivo = { visao: RefObject<HostInstance | null>; aoTeclar: (tecla: Tecla) => void };

type Controle = {
  ativo: CampoAtivo | null;
  ativar: (novo: CampoAtivo | null | ((atual: CampoAtivo | null) => CampoAtivo | null)) => void;
};

/** Quem fornece é a `Tela`, que também desenha o teclado no rodapé. */
export const ControleDoTeclado = createContext<Controle | null>(null);

export function useCampoDeDinheiro(valor: Centavos, aoMudar: (valor: Centavos) => void, jaAberto = false) {
  const { ativo, ativar } = use(ControleDoTeclado)!;
  const visao = useRef<HostInstance>(null);
  // Dois toques seguidos podem chegar antes do próximo desenho: a conta parte sempre do último valor.
  const atual = useRef({ valor, aoMudar });
  useLayoutEffect(() => { atual.current = { valor, aoMudar }; }, [valor, aoMudar]);

  const [campo] = useState<CampoAtivo>(() => ({
    visao,
    aoTeclar: (tecla) => {
      const novo = comTecla(atual.current.valor, tecla);
      atual.current.valor = novo;
      atual.current.aoMudar(novo);
    },
  }));
  const [abreSozinho] = useState(jaAberto);
  useLayoutEffect(() => {
    if (abreSozinho) ativar(campo);
    return () => ativar((outro) => (outro === campo ? null : outro));
  }, [abreSozinho, ativar, campo]);

  return {
    visao,
    ativo: ativo === campo,
    abrir: () => { Keyboard.dismiss(); ativar(campo); },
  };
}

const LINHAS: Tecla[][] = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['00', '0', 'apagar']];

export function TecladoDeValor({ aoTeclar, margem }: { aoTeclar: (tecla: Tecla) => void; margem: number }) {
  const cores = useCores();
  const [dedos] = useState(() => leitorDeDedos(LINHAS));
  useLayoutEffect(() => dedos.mandarPara(aoTeclar), [dedos, aoTeclar]);
  // O segundo toque de um toque duplo em "Lançar gasto" cairia na tecla que surge no mesmo lugar.
  const [pronto, setPronto] = useState(false);
  useEffect(() => {
    const espera = setTimeout(() => setPronto(true), 200);
    return () => clearTimeout(espera);
  }, []);
  return (
    <View style={[estilos.teclado, { backgroundColor: cores.superficie, borderTopColor: cores.linha, paddingBottom: espaco.p + margem }]}>
      {LINHAS.map((teclas, linha) => (
        <View key={linha} style={{ flexDirection: 'row' }}>
          {teclas.map((tecla, coluna) => (
            // box-only: a posição do toque vem medida a partir da tecla, e não do número dentro dela.
            <Pressable key={tecla} pointerEvents={pronto ? 'box-only' : 'none'} accessibilityRole="button"
              accessibilityLabel={tecla === 'apagar' ? 'Apagar' : tecla === '00' ? 'Dois zeros' : tecla}
              accessibilityHint={tecla === 'apagar' ? 'Segure para zerar' : undefined}
              android_ripple={{ color: cores.linha }}
              onLayout={dedos.mediu}
              onTouchStart={(evento) => dedos.desceu(linha, coluna, evento)}
              onTouchEnd={dedos.subiu}
              onTouchCancel={dedos.cancelou}
              onPress={() => dedos.tocou(tecla)}
              onLongPress={tecla === 'apagar' ? () => dedos.tocou('zerar') : undefined}
              style={estilos.tecla}>
              {tecla === 'apagar'
                ? <Ionicons aria-hidden name="backspace-outline" size={26} color={cores.tinta} />
                : <Text style={[estilos.numero, { color: cores.tinta }]}>{tecla}</Text>}
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  teclado: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: espaco.p, paddingHorizontal: espaco.p },
  tecla: { flex: 1, height: 54, alignItems: 'center', justifyContent: 'center' },
  numero: { fontSize: 25, lineHeight: 32, fontFamily: fontes.media },
});
