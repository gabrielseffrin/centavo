import { HankenGrotesk_400Regular } from '@expo-google-fonts/hanken-grotesk/400Regular';
import { HankenGrotesk_500Medium } from '@expo-google-fonts/hanken-grotesk/500Medium';
import { HankenGrotesk_700Bold } from '@expo-google-fonts/hanken-grotesk/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { StatusBar } from 'expo-status-bar';
import { setBackgroundColorAsync } from 'expo-system-ui';
import { useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAgenda } from '@/lembretes/useAgenda';
import { MODO_DE_TESTE } from '@/seguranca/modoDeTeste';
import { ProvedorDeSessao, useSessao } from '@/seguranca/Sessao';
import { Abertura } from '@/ui/Abertura';
import { Acesso } from '@/ui/Acesso';
import { Texto } from '@/ui/basico';
import { LugarDasPerguntas } from '@/ui/LugarDasPerguntas';
import { fontes, useCores } from '@/ui/tema';

// No Expo Go não há dado real para esconder, e prints ajudam a apontar problemas.
const useTelaProtegida = MODO_DE_TESTE ? () => {} : usePreventScreenCapture;

export default function Raiz() {
  // Bloqueia prints e deixa a miniatura em branco na lista de apps recentes.
  useTelaProtegida();
  const [carregadas, falha] = useFonts({ HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_700Bold });
  // Sem a fonte do app, o Android usa a dele.
  const prontas = carregadas || falha !== null;
  const { fundo } = useCores();
  // No Expo Go, do Android 11 ao 14, a janela encolhe com o teclado: sem isto, o lugar dele aparece branco.
  useEffect(() => { void setBackgroundColorAsync(fundo); }, [fundo]);
  return (
    <ProvedorDeSessao>
      <StatusBar style="auto" />
      {/* No Android, a pilha de telas não tem fundo próprio: sem este, as animações mostram o branco da janela. */}
      <SafeAreaProvider style={{ flex: 1, backgroundColor: fundo }}>
        <Conteudo fontesProntas={prontas} />
      </SafeAreaProvider>
      {MODO_DE_TESTE ? <AvisoDeTeste /> : null}
    </ProvedorDeSessao>
  );
}

function AvisoDeTeste() {
  const cores = useCores();
  const margens = useSafeAreaInsets();
  return (
    <View style={{ backgroundColor: cores.alerta, paddingTop: 6, paddingBottom: margens.bottom + 4, paddingHorizontal: 16 }}>
      <Texto tipo="nota" cor="superficie" style={{ textAlign: 'center' }}>Teste no Expo Go, sem criptografia. Use dados e senha inventados.</Texto>
    </View>
  );
}

function Conteudo({ fontesProntas }: { fontesProntas: boolean }) {
  const { fase } = useSessao();
  const pronta = fontesProntas && fase !== 'carregando';
  return <Abertura pronta={pronta}><LugarDasPerguntas><Telas prontas={pronta} /></LugarDasPerguntas></Abertura>;
}

function Telas({ prontas }: { prontas: boolean }) {
  const cores = useCores();
  const { fase, desfeitas } = useSessao();
  useAgenda();
  if (!prontas) return <View style={{ flex: 1, backgroundColor: cores.fundo }} />;
  // As telas só existem com o cofre aberto: trancar desmonta tudo o que mostrava dados.
  if (fase !== 'aberto') return <Acesso key={desfeitas} />;
  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: cores.fundo },
      headerTintColor: cores.tinta,
      headerTitleStyle: { fontFamily: fontes.forte },
      headerShadowVisible: false,
      contentStyle: { backgroundColor: cores.fundo },
      // A padrão do Android abre uma fresta ao voltar; nesta, uma tela sempre cobre a outra, e o movimento começa na hora.
      animation: 'ios_from_right',
    }}>
      <Stack.Screen name="(abas)" options={{ headerShown: false }} />
      <Stack.Screen name="lancamento" options={{ presentation: 'modal' }} />
      <Stack.Screen name="nota" options={{ presentation: 'modal', title: 'Fotografar a nota' }} />
      <Stack.Screen name="meio/editar" options={{ presentation: 'modal' }} />
      <Stack.Screen name="meio/pessoas" options={{ title: 'Quem usa este cartão' }} />
      <Stack.Screen name="acerto" options={{ presentation: 'modal', title: '' }} />
      <Stack.Screen name="entrada" options={{ presentation: 'modal' }} />
      <Stack.Screen name="conta-fixa" options={{ presentation: 'modal' }} />
      <Stack.Screen name="convenio" options={{ presentation: 'modal', title: 'Convênio' }} />
      <Stack.Screen name="investimento/editar" options={{ presentation: 'modal' }} />
      <Stack.Screen name="investimento/registro" options={{ presentation: 'modal' }} />
      <Stack.Screen name="meio/[id]" options={{ title: '' }} />
      <Stack.Screen name="investimento/[id]" options={{ title: '' }} />
      <Stack.Screen name="investimento/posicao" options={{ title: '' }} />
      <Stack.Screen name="categorias" options={{ title: 'Categorias e limites' }} />
      <Stack.Screen name="gastos" options={{ title: 'Gastos por mês' }} />
      <Stack.Screen name="categoria" options={{ title: '' }} />
      <Stack.Screen name="limite" options={{ presentation: 'modal', title: '' }} />
      <Stack.Screen name="planilha" options={{ title: 'Exportar para planilha' }} />
      <Stack.Screen name="banco" options={{ title: 'Para conferir' }} />
      <Stack.Screen name="pluggy" options={{ title: 'Conexão com o banco' }} />
      <Stack.Screen name="senha" options={{ title: 'Trocar senha' }} />
      <Stack.Screen name="backup" options={{ title: 'Fazer backup' }} />
    </Stack>
  );
}
