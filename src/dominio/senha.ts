export const TAMANHO_MINIMO_DA_SENHA = 8;

/** Devolve o que falta corrigir, ou null quando a senha serve. */
export function problemaDaSenha(senha: string, confirmacao: string): string | null {
  if (senha.length < TAMANHO_MINIMO_DA_SENHA) {
    return `Use pelo menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.`;
  }
  if (/^(.)\1+$/.test(senha) || '01234567890'.includes(senha) || '9876543210'.includes(senha)) {
    return 'Essa senha é fácil de adivinhar. Misture palavras ou números sem sequência.';
  }
  if (senha !== confirmacao) return 'As duas senhas estão diferentes.';
  return null;
}
