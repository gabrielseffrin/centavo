import { Alert, ToastAndroid } from 'react-native';
import { perguntar } from '@/seguranca/perguntar';

export const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : 'Algo deu errado. Tente de novo.');

/** Continua na tela depois de o app trancar: nunca leva valores. */
export const avisar = (titulo: string, texto?: string) => Alert.alert(titulo, texto);

/** Some sozinho. Também pode continuar na tela depois de a pessoa sair do app: nunca leva valores. */
export const avisoCurto = (texto: string) => ToastAndroid.show(texto, ToastAndroid.SHORT);

export const confirmar = async (titulo: string, texto: string, acao: string): Promise<boolean> =>
  (await perguntar({ titulo, texto, opcoes: [acao] })) === acao;

/** Null se a pessoa desistir. */
export const escolherEntre = async <T extends string>(titulo: string, texto: string, opcoes: [T, T]): Promise<T | null> =>
  await perguntar({ titulo, texto, opcoes }) as T | null;
