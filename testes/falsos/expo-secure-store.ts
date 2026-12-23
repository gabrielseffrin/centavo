type Opcoes = { keychainService?: string; requireAuthentication?: boolean };
export type SecureStoreOptions = Opcoes;

const itens = new Map<string, string>();
const nome = (chave: string, o?: Opcoes) => `${o?.keychainService ?? ''}/${o?.requireAuthentication ?? false}/${chave}`;

export const getItemAsync = async (chave: string, o?: Opcoes) => itens.get(nome(chave, o)) ?? null;
export const setItemAsync = async (chave: string, valor: string, o?: Opcoes) => void itens.set(nome(chave, o), valor);
export const deleteItemAsync = async (chave: string, o?: Opcoes) => void itens.delete(nome(chave, o));
export const canUseBiometricAuthentication = () => true;

/** O que o Android faz quando alguém cadastra uma digital nova. */
export function digitalNovaCadastrada() {
  for (const chave of itens.keys()) if (chave.includes('/true/')) itens.delete(chave);
}
export const esvaziar = () => itens.clear();
