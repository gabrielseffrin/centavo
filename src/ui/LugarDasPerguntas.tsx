import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { lerPergunta, ouvirPerguntas, responderPergunta, type Pergunta } from '@/seguranca/perguntar';
import { Botao, Texto } from './basico';
import { espaco, raio, useCores } from './tema';

/**
 * As perguntas aparecem aqui, dentro do app, e não em uma janela do Android: aquela continuaria aberta por cima da tela de
 * senha depois de o app trancar, com os valores à vista e ainda aceitando a resposta.
 */
export function LugarDasPerguntas({ children }: { children: ReactNode }) {
  const pergunta = useSyncExternalStore(ouvirPerguntas, lerPergunta);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} importantForAccessibility={pergunta ? 'no-hide-descendants' : 'auto'}>{children}</View>
      {pergunta ? <Janela {...pergunta} /> : null}
    </View>
  );
}

/** O segundo toque de um toque duplo não pode responder a uma pergunta que a pessoa ainda não leu. */
const PARA_LER_MS = 400;

function Janela({ titulo, texto, opcoes }: Pergunta) {
  const cores = useCores();
  const lida = useRef(false);
  useEffect(() => {
    Keyboard.dismiss();
    const relogio = setTimeout(() => { lida.current = true; }, PARA_LER_MS);
    const voltar = BackHandler.addEventListener('hardwareBackPress', () => { responderPergunta(null); return true; });
    return () => { clearTimeout(relogio); voltar.remove(); };
  }, []);
  const responder = (opcao: string | null) => { if (lida.current) responderPergunta(opcao); };

  return (
    <View style={estilos.fundo}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => responder(null)} />
      <View accessibilityLiveRegion="polite" style={[estilos.janela, { backgroundColor: cores.superficie }]}>
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: espaco.p }}>
          <Texto tipo="titulo">{titulo}</Texto>
          <Texto>{texto}</Texto>
        </ScrollView>
        {/* Com mais de uma resposta, uma embaixo da outra: lado a lado, a última cairia sozinha para a linha de baixo. */}
        <View style={opcoes.length > 1 ? estilos.empilhadas : estilos.respostas}>
          {[...opcoes.toReversed().map((opcao) => <Botao justo key={opcao} titulo={opcao} tipo="vazado" aoTocar={() => responder(opcao)} />),
            <Botao justo discreto key="" titulo="Cancelar" tipo="vazado" aoTocar={() => responder(null)} />]}
        </View>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  fundo: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', padding: espaco.g, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  janela: { width: '100%', maxWidth: 420, maxHeight: '85%', borderRadius: raio, padding: espaco.g, paddingBottom: espaco.m, gap: espaco.m },
  respostas: { flexDirection: 'row-reverse', flexWrap: 'wrap', columnGap: espaco.m },
  empilhadas: { alignItems: 'flex-end' },
});
