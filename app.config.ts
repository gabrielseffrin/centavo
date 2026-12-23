import type { ConfigContext, ExpoConfig } from 'expo/config';

// A versão de uso diário é o padrão. A de desenvolvimento precisa ser pedida com
// APP_VARIANT=dev, porque só ela pode ter acesso à rede (para falar com o Metro).
const desenvolvimento = process.env.APP_VARIANT === 'dev';

const PERMISSOES_BLOQUEADAS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.SYSTEM_ALERT_WINDOW',
];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: desenvolvimento ? 'Centavo (dev)' : 'Centavo',
  slug: 'centavo',
  scheme: desenvolvimento ? 'centavo-dev' : 'centavo',
  version: '0.1.0',
  orientation: 'portrait',
  platforms: ['android'],
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  android: {
    package: desenvolvimento ? 'app.centavo.dev' : 'app.centavo',
    // Sem isto o Android copia os dados do app para o Google Drive do usuário.
    allowBackup: false,
    blockedPermissions: desenvolvimento ? [] : PERMISSOES_BLOQUEADAS,
    adaptiveIcon: {
      backgroundColor: '#B4532A',
      foregroundImage: './assets/android-icon-foreground.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    'expo-router',
    ['expo-sqlite', { useSQLCipher: true, enableFTS: false }],
    'expo-secure-store',
    'expo-sharing',
    '@react-native-community/datetimepicker',
  ],
  experiments: { typedRoutes: true },
  // Só identifica o projeto na nuvem de compilação da Expo; o app não fala com ela.
  extra: { eas: { projectId: '38f6010b-407a-4c28-a8d5-3ff5ab1529a6' } },
});
