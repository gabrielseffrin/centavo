import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const em = (caminho: string) => fileURLToPath(new URL(caminho, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': em('./src'),
      'expo/fetch': em('./testes/falsos/expo-fetch.ts'),
      expo: em('./testes/falsos/expo.ts'),
      'expo-crypto': em('./testes/falsos/expo-crypto.ts'),
      'expo-file-system': em('./testes/falsos/expo-file-system.ts'),
      'expo-secure-store': em('./testes/falsos/expo-secure-store.ts'),
      'expo-sharing': em('./testes/falsos/expo-sharing.ts'),
      'expo-sqlite': em('./testes/falsos/expo-sqlite.ts'),
    },
  },
  test: { setupFiles: ['./testes/falsos/ambiente.ts'], include: ['testes/**/*.teste.ts'], testTimeout: 40_000 },
});
