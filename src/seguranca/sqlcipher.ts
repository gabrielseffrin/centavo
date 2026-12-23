import type { Banco } from '@/dados/banco';
import { MODO_DE_TESTE } from './modoDeTeste';

const CHAVE_HEX = /^[0-9a-f]{64}$/;

export const textoSQL = (texto: string) => `'${texto.replaceAll("'", "''")}'`;

/** Chave de 256 bits já aleatória: o SQLCipher usa direto, sem derivar. */
export function chaveCrua(hex: string): string {
  if (!CHAVE_HEX.test(hex)) throw new Error('Chave do banco em formato inesperado.');
  return `"x'${hex}'"`;
}

/**
 * Num app compilado sem SQLCipher, `PRAGMA key` é ignorado em silêncio e o banco seria
 * gravado em texto puro. Preferimos não abrir.
 */
export async function exigirSQLCipher(banco: Banco): Promise<void> {
  if (MODO_DE_TESTE) return;
  const linha = await banco.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version', []);
  if (!linha?.cipher_version) {
    throw new Error('Esta instalação do Centavo não tem criptografia. Por segurança, ele não vai abrir.');
  }
}

/** O backup inteiro depende de `sqlcipher_export`, que não tem equivalente no modo de teste. */
export function exigirBackupDisponivel(): void {
  if (MODO_DE_TESTE) throw new Error('Backup só funciona no app instalado. O Expo Go não tem a criptografia que ele usa.');
}

/** Aplica a chave e diz se ela abre o banco. Num banco novo, passa a ser a chave dele. */
export async function usarChave(banco: Banco, chave: string, iteracoes?: number): Promise<boolean> {
  if (MODO_DE_TESTE) return conferirChaveDeTeste(banco, chave);
  await banco.execAsync(`PRAGMA key = ${chave};`);
  if (iteracoes) await banco.execAsync(`PRAGMA kdf_iter = ${iteracoes};`);
  try {
    await banco.getFirstAsync('SELECT count(*) AS n FROM sqlite_master', []);
    return true;
  } catch (erro) {
    // Com chave errada, a primeira leitura falha com SQLITE_NOTADB.
    if (String(erro).includes('not a database')) return false;
    throw erro;
  }
}

export async function trocarChave(banco: Banco, nova: string): Promise<void> {
  if (MODO_DE_TESTE) await banco.runAsync('UPDATE chave_de_teste SET valor = ?', [nova]);
  else await banco.execAsync(`PRAGMA rekey = ${nova};`);
}

/** Só faz a tela de senha se comportar como a real. Não protege nada. */
async function conferirChaveDeTeste(banco: Banco, chave: string): Promise<boolean> {
  await banco.execAsync('CREATE TABLE IF NOT EXISTS chave_de_teste (valor TEXT NOT NULL);');
  const linha = await banco.getFirstAsync<{ valor: string }>('SELECT valor FROM chave_de_teste', []);
  if (linha) return linha.valor === chave;
  await banco.runAsync('INSERT INTO chave_de_teste (valor) VALUES (?)', [chave]);
  return true;
}
