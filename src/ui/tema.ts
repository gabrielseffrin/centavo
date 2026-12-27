import { useColorScheme } from 'react-native';

// O acento vem do cobre da moeda de 1 centavo.
const claro = {
  fundo: '#F2F5F3', superficie: '#FFFFFF', tinta: '#16211C', suave: '#586660', linha: '#D9E1DD',
  /** A borda dos campos de digitar, para se verem de longe. */
  borda: '#7F8C86',
  acento: '#A34A24', sobreAcento: '#FFFFFF', acentoFraco: '#F3E3DA',
  positivo: '#1C7347', alerta: '#B3261E',
};
const escuro: typeof claro = {
  fundo: '#0F1412', superficie: '#19201D', tinta: '#E7EEEA', suave: '#97A59E', linha: '#2A3430',
  borda: '#66746D',
  acento: '#E79A6E', sobreAcento: '#2A1206', acentoFraco: '#3A251A',
  positivo: '#62C592', alerta: '#F28B82',
};

export type Cores = typeof claro;
export const useCores = (): Cores => (useColorScheme() === 'dark' ? escuro : claro);

export const fontes = {
  normal: 'HankenGrotesk_400Regular',
  media: 'HankenGrotesk_500Medium',
  forte: 'HankenGrotesk_700Bold',
} as const;

export const espaco = { p: 8, m: 16, g: 24, xg: 40 } as const;
export const raio = 14;
