type Opcoes = { keychainService?: string; requireAuthentication?: boolean };
export type SecureStoreOptions = Opcoes;

const itens = new Map<string, string>();
const nome = (chave: string, o?: Opcoes) => `${o?.keychainService ?? ''}/${o?.requireAuthentication ?? false}/${chave}`;

/** Como no Android: a memória muda sempre, e o disco só se houver espaço. Gravar não avisa que falhou; apagar, sim. */
let noDisco = new Map(itens);
let cheio = false;
function gravar() {
  if (!cheio) noDisco = new Map(itens);
  return !cheio;
}
export const encherArmazenamento = (sim: boolean) => { cheio = sim; };
/** Só volta o que chegou ao disco. */
export function reabrirApp() {
  itens.clear();
  for (const [chave, valor] of noDisco) itens.set(chave, valor);
}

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
export const setItemAsync = async (chave: string, valor: string, o?: Opcoes) => {
  itens.set(nome(chave, o), valor);
  gravar();
};
export const deleteItemAsync = async (chave: string, o?: Opcoes) => {
  itens.delete(nome(chave, o));
  if (!gravar()) throw new Error('Could not delete the item from SecureStore');
};
export const canUseBiometricAuthentication = () => true;

/** O que o Android faz quando alguém cadastra uma digital nova. */
export function digitalNovaCadastrada() {
  for (const chave of itens.keys()) if (chave.includes('/true/')) itens.delete(chave);
  gravar();
}
export function esvaziar() {
  cheio = false;
  itens.clear();
  gravar();
}
