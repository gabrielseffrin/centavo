import { Alert } from 'react-native';

export const mensagemDe = (erro: unknown) => (erro instanceof Error ? erro.message : 'Algo deu errado. Tente de novo.');

export const avisar = (titulo: string, texto?: string) => Alert.alert(titulo, texto);

export function confirmar(titulo: string, texto: string, acao: string): Promise<boolean> {
  return new Promise((responder) => {
    Alert.alert(titulo, texto, [
      { text: 'Cancelar', style: 'cancel', onPress: () => responder(false) },
      { text: acao, style: 'destructive', onPress: () => responder(true) },
    ], { cancelable: true, onDismiss: () => responder(false) });
  });
}
