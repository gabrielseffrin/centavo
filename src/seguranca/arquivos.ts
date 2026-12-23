import { Directory, File, Paths } from 'expo-file-system';
import { openDatabaseAsync } from 'expo-sqlite';
import type { Banco } from '@/dados/banco';
import { exigirSQLCipher } from './sqlcipher';

/**
 * A mesma pasta para os dois módulos, sempre informada ao SQLite. A padrão dele nem sempre é
 * acessível ao expo-file-system: no Expo Go, fica fora da área permitida a cada app.
 */
const pasta = () => new Directory(Paths.document, 'SQLite');

export const arquivoDoBanco = (nome: string) => new File(pasta(), nome);

/** O ATTACH do SQLite recebe caminho do sistema de arquivos, não URI. */
export const caminhoDe = (arquivo: File) => decodeURIComponent(arquivo.uri.replace(/^file:\/\//, ''));

export async function abrirArquivo(nome: string): Promise<Banco> {
  const banco = await openDatabaseAsync(nome, { useNewConnection: true }, pasta().uri);
  try {
    await exigirSQLCipher(banco);
    return banco;
  } catch (erro) {
    await banco.closeAsync();
    throw erro;
  }
}

/** Num aparelho novo a pasta ainda não existe: quem a cria normalmente é o SQLite, ao abrir. */
export function copiarParaBanco(origem: File, nome: string): void {
  pasta().create({ intermediates: true, idempotent: true });
  origem.copySync(arquivoDoBanco(nome));
}

export function apagarBanco(nome: string): void {
  for (const sufixo of ['', '-journal', '-wal', '-shm']) {
    const arquivo = arquivoDoBanco(nome + sufixo);
    if (arquivo.exists) arquivo.delete();
  }
}
