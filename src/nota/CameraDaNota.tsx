import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { LinhaLida } from '@/dominio/nota';
import { Botao, BotaoDeIcone, Tela, Texto } from '@/ui/basico';
import { espaco, raio, useCores } from '@/ui/tema';
import { lerFoto } from './leitor';

const ESPERA_MAXIMA_MS = 10_000;

/** A câmera pode nunca responder, por exemplo se outro app a tomar no meio da captura. */
function comLimite<T>(espera: Promise<T>): Promise<T> {
  let relogio: ReturnType<typeof setTimeout>;
  const limite = new Promise<never>((_, falhar) => { relogio = setTimeout(() => falhar(new Error('A câmera demorou demais.')), ESPERA_MAXIMA_MS); });
  return Promise.race([espera, limite]).finally(() => clearTimeout(relogio));
}

type Props = {
  /** Devolve como abrir o que foi lido, ou null se o papel não serviu: a câmera continua aberta para outra foto. */
  aoLer: (linhas: LinhaLida[]) => Promise<(() => void) | null>;
  aoDigitar: () => void;
};

export function CameraDaNota({ aoLer, aoDigitar }: Props) {
  // Só consulta. Pedir de novo abriria uma tela do Android, e o app trancaria a cada foto.
  const [permissao, pedir] = useCameraPermissions();
  if (!permissao) return null;
  if (permissao.granted) return <Camera aoLer={aoLer} aoDigitar={aoDigitar} />;
  return (
    <Tela>
      <Texto>A câmera serve só para ler notas e comprovantes. A foto fica na memória durante a leitura e não é guardada.</Texto>
      {permissao.canAskAgain ? (
        <>
          <Texto>O Android vai perguntar sobre a câmera, e o Centavo vai trancar por segurança. Entre de novo e volte aqui. Escolha “Durante o uso do app” para ele não perguntar outra vez.</Texto>
          <Botao titulo="Permitir a câmera" aoTocar={() => void pedir()} />
        </>
      ) : (
        <>
          <Texto>O acesso à câmera está negado. Para usar, abra os ajustes do Android e libere em Permissões.</Texto>
          <Botao titulo="Abrir os ajustes" aoTocar={() => void Linking.openSettings()} />
        </>
      )}
      <Botao titulo="Digitar o gasto" tipo="vazado" aoTocar={aoDigitar} />
    </Tela>
  );
}

function Camera({ aoLer, aoDigitar }: Props) {
  const cores = useCores();
  const margens = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const naTela = useRef(true);
  const [fase, setFase] = useState<'abrindo' | 'pronta' | 'lendo'>('abrindo');
  const [luz, setLuz] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    naTela.current = true;
    return () => { naTela.current = false; };
  }, []);
  useEffect(() => {
    if (fase !== 'abrindo') return;
    const relogio = setTimeout(() => setAviso('A câmera não abriu. Volte e tente de novo.'), ESPERA_MAXIMA_MS);
    return () => clearTimeout(relogio);
  }, [fase]);

  async function fotografar() {
    // Antes de a câmera avisar que está pronta, o pedido de foto pode ficar sem resposta.
    if (fase !== 'pronta' || !camera.current) return;
    setFase('lendo');
    setAviso(null);
    try {
      // `pictureRef` entrega a imagem pela memória; as outras opções a gravariam em arquivo.
      const foto = await comLimite(camera.current.takePictureAsync({ pictureRef: true, shutterSound: false }));
      let linhas: LinhaLida[];
      try {
        linhas = await comLimite(lerFoto(foto));
      } finally {
        foto.release();
      }
      const abrir = await aoLer(linhas);
      // Se a pessoa voltou ou o app trancou durante a leitura, esta tela não existe mais.
      if (!naTela.current) return;
      if (abrir) return abrir();
      setAviso('Não achei a compra neste papel. Chegue mais perto ou acenda a luz.');
    } catch {
      setAviso('A foto não saiu. Tente de novo.');
    }
    setFase('pronta');
  }

  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo, padding: espaco.m, paddingBottom: espaco.m + margens.bottom, gap: espaco.m }}>
      <View style={estilos.moldura}>
        <CameraView ref={camera} facing="back" ratio="4:3" enableTorch={luz} style={{ flex: 1 }}
          onCameraReady={() => setFase((f) => (f === 'abrindo' ? 'pronta' : f))}
          onMountError={() => setAviso('A câmera não abriu. Volte e tente de novo.')} />
      </View>
      <Texto tipo="nota" cor={aviso ? 'alerta' : 'suave'} accessibilityLiveRegion="polite" style={estilos.recado}>
        {aviso ?? (fase === 'lendo' ? 'Lendo a nota…' : 'Só um papel na foto, esticado, a um palmo. Se for comprido, pegue a parte do total e da data.')}
      </Texto>
      <View style={estilos.botoes}>
        <BotaoDeIcone nome={luz ? 'flash' : 'flash-off'} rotulo={luz ? 'Apagar a luz' : 'Acender a luz'}
          aoTocar={() => { if (fase !== 'lendo') setLuz(!luz); }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Fotografar" accessibilityState={{ disabled: fase !== 'pronta', busy: fase === 'lendo' }}
          disabled={fase !== 'pronta'} onPress={fotografar}
          style={({ pressed }) => [estilos.disparo, { borderColor: cores.acento, opacity: fase === 'pronta' ? 1 : 0.5 }, pressed && { backgroundColor: cores.acentoFraco }]}>
          {fase === 'lendo' ? <ActivityIndicator color={cores.acento} /> : <View style={[estilos.miolo, { backgroundColor: cores.acento }]} />}
        </Pressable>
        <BotaoDeIcone nome="create-outline" rotulo="Digitar o gasto" aoTocar={aoDigitar} />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  // A mesma proporção da foto, para mostrar o que será lido.
  moldura: { flexShrink: 1, aspectRatio: 3 / 4, alignSelf: 'center', width: '100%', borderRadius: raio, overflow: 'hidden', backgroundColor: '#000' },
  // Sempre duas linhas: se a altura mudasse durante a captura, a câmera mudaria de tamanho junto.
  recado: { textAlign: 'center', minHeight: 38 },
  botoes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' },
  disparo: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, alignItems: 'center', justifyContent: 'center' },
  miolo: { width: 56, height: 56, borderRadius: 28 },
});
