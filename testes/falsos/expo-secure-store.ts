type Opcoes = { keychainService?: string; requireAuthentication?: boolean };
export type SecureStoreOptions = Opcoes;

const itens = new Map<string, string>();
const nome = (chave: string, o?: Opcoes) => `${o?.keychainService ?? ''}/${o?.requireAuthentication ?? false}/${chave}`;

let recusa: string | null = null;
/** O texto com que o Android recusa a próxima leitura com biometria. */
export const recusarBiometria = (motivo: string) => { recusa = motivo; };
export const getItemAsync = async (chave: string, o?: Opcoes) => {
  if (o?.requireAuthentication && recusa) {
    const motivo = recusa;
    recusa = null;
    throw new Error(`Could not authenticate the user: ${motivo}`);
  }
  return itens.get(nome(chave, o)) ?? null;
};
export const setItemAsync = async (chave: string, valor: string, o?: Opcoes) => void itens.set(nome(chave, o), valor);
export const deleteItemAsync = async (chave: string, o?: Opcoes) => void itens.delete(nome(chave, o));
export const canUseBiometricAuthentication = () => true;

/** O que o Android faz quando alguém cadastra uma digital nova. */
export function digitalNovaCadastrada() {
  for (const chave of itens.keys()) if (chave.includes('/true/')) itens.delete(chave);
}
export const esvaziar = () => itens.clear();
