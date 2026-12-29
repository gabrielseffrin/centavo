import type { ConfigContext, ExpoConfig } from 'expo/config';
import { version } from './package.json';

// A versão de uso diário é o padrão e só alcança a Pluggy, que é opcional. As outras duas precisam ser pedidas:
// APP_VARIANT=dev usa a rede para falar com o Metro;
// APP_VARIANT=teste é igual à de uso diário, mas separada dela e dos dados reais, e também alcança a
// Expo, para baixar as próprias atualizações.
const desenvolvimento = process.env.APP_VARIANT === 'dev';
const teste = process.env.APP_VARIANT === 'teste';
const sufixo = desenvolvimento || teste ? process.env.APP_VARIANT : null;
const projeto = '38f6010b-407a-4c28-a8d5-3ff5ab1529a6';

// Já não é pedido (recordAudioAndroid: false, abaixo); o bloqueio garante que nenhum pacote o traga de volta.
const NUNCA_USADAS = ['android.permission.RECORD_AUDIO'];
const ENDERECOS = ['api.pluggy.ai', ...(teste ? ['u.expo.dev', 'assets.eascdn.net'] : [])];
const PERMISSOES_BLOQUEADAS = [
  ...NUNCA_USADAS,
  // Só o atualizador consulta o estado da rede.
  ...(teste ? [] : ['android.permission.ACCESS_NETWORK_STATE']),
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.VIBRATE',
];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: sufixo ? `Centavo (${sufixo})` : 'Centavo',
  slug: 'centavo',
  scheme: sufixo ? `centavo-${sufixo}` : 'centavo',
  version,
  orientation: 'portrait',
  platforms: ['android'],
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  android: {
    package: sufixo ? `app.centavo.${sufixo}` : 'app.centavo',
    // Sobe a cada APK: o Android recusa instalar um número menor por cima.
    versionCode: 2,
    // Sem isto o Android copia os dados do app para o Google Drive do usuário.
    allowBackup: false,
    blockedPermissions: desenvolvimento ? NUNCA_USADAS : PERMISSOES_BLOQUEADAS,
    adaptiveIcon: {
      backgroundColor: '#A34A24',
      foregroundImage: './assets/android-icon-foreground.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    'expo-router',
    // As cores são o fundo do app (src/ui/tema.ts), e a largura é a do símbolo em src/ui/Abertura.tsx: a troca não aparece.
    ['expo-splash-screen', {
      backgroundColor: '#F2F5F3', image: './assets/abertura.png', imageWidth: 150,
      dark: { backgroundColor: '#0F1412', image: './assets/abertura-escuro.png' },
    }],
    ['expo-sqlite', { useSQLCipher: true, enableFTS: false }],
    'expo-secure-store',
    // O esquema exp+centavo só serve ao desenvolvimento; nas outras versões, dois apps responderiam por ele.
    ['expo-dev-client', { addGeneratedScheme: desenvolvimento }],
    // Sem o leitor de códigos do Google. No Android, isto só vale com expo-camera em `buildFromSource` (package.json).
    ['expo-camera', { recordAudioAndroid: false, barcodeScannerEnabled: false }],
    './plugins/sem-telemetria',
    ...(teste ? [] : ['./plugins/sem-atualizador']),
    ...(desenvolvimento ? [] : [['./plugins/internet-fechada', { enderecos: ENDERECOS }] as [string, unknown]]),
    'expo-sharing',
    '@react-native-community/datetimepicker',
  ],
  experiments: { typedRoutes: true },
  // Ao abrir, o app de teste espera até 10 s para já entrar na versão nova. `fingerprint` impede que ele
  // receba uma atualização que dependa de código nativo que não tem.
  ...(teste
    ? { runtimeVersion: { policy: 'fingerprint' as const }, updates: { url: `https://u.expo.dev/${projeto}`, fallbackToCacheTimeout: 10_000 } }
    : { updates: { enabled: false } }),
  // Só identifica o projeto na nuvem da Expo; o app de uso diário não fala com ela.
  extra: { eas: { projectId: projeto } },
});
