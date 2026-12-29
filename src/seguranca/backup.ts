import { Directory, File, Paths } from 'expo-file-system';
import { noArquivo } from '@/dados/backupFeito';
import type { Banco } from '@/dados/banco';
import { VERSAO_DO_ESQUEMA, versaoDoBanco } from '@/dados/esquema';
import type { Repositorio } from '@/dados/repositorio';
import { hoje } from '@/dominio/datas';
import { abrirArquivo, apagarBanco, arquivoDoBanco, caminhoDe, copiarParaBanco } from './arquivos';
import { criarCofre } from './cofre';
import { chaveCrua, exigirBackupDisponivel, textoSQL, usarChave } from './sqlcipher';

/*
 * O backup sai do aparelho, então não pode depender da pimenta: só a senha o protege.
 * Por isso a derivação é mais lenta que a do cofre.
 */
const ITERACOES = 1_000_000;
const CONFERENCIA = 'conferencia-backup.db';
const EXTENSAO = '.centavo';

export class BackupIlegivel extends Error {
  constructor() {
    super('A senha não abre este arquivo, ou ele não é um backup do Centavo.');
  }
}

// O prefixo impede que uma senha no formato x'…' seja lida como chave crua.
const segredo = (senha: string) => textoSQL(`centavo:${senha.normalize('NFKC')}`);

/** Abre uma cópia do backup; quem chama fecha e apaga. */
async function abrirCopia(origem: File, senha: string): Promise<Banco> {
  apagarBanco(CONFERENCIA);
  copiarParaBanco(origem, CONFERENCIA);
  const copia = await abrirArquivo(CONFERENCIA);
  try {
    if (!(await usarChave(copia, segredo(senha), ITERACOES))) throw new BackupIlegivel();
    return copia;
  } catch (erro) {
    await copia.closeAsync();
    throw erro;
  }
}

const contar = async (banco: Banco) =>
  (await banco.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM parcelas', []))?.n;

/** Gera o arquivo e só o devolve depois de reabri-lo com a senha e conferir o conteúdo. */
export async function gerarBackup(repositorio: Repositorio, senha: string): Promise<File> {
  try {
    return await repositorio.exclusivo((banco) => copiar(banco, senha));
  } catch (erro) {
    // Uma cópia pela metade ainda pode ter as chaves da Pluggy.
    limparBackupsTemporarios();
    throw erro;
  }
}

async function copiar(banco: Banco, senha: string): Promise<File> {
  exigirBackupDisponivel();
  limparBackupsTemporarios();
  const arquivo = new File(Paths.cache, `centavo-${hoje()}${EXTENSAO}`);
  await banco.execAsync(`ATTACH DATABASE ${textoSQL(caminhoDe(arquivo))} AS copia KEY ${segredo(senha)};`);
  try {
    await banco.execAsync(`PRAGMA copia.kdf_iter = ${ITERACOES};`);
    await banco.execAsync(`SELECT sqlcipher_export('copia');`);
    // As chaves da Pluggy não saem do aparelho. `secure_delete` apaga também o espaço que elas ocupavam.
    await banco.execAsync('PRAGMA copia.secure_delete = ON; DELETE FROM copia.pluggy_chaves;');
    await noArquivo(banco, 'copia', hoje());
    await banco.execAsync(`PRAGMA copia.user_version = ${await versaoDoBanco(banco)};`);
  } finally {
    await banco.execAsync('DETACH DATABASE copia;');
  }

  const copia = await abrirCopia(arquivo, senha);
  try {
    if ((await contar(copia)) !== (await contar(banco))) {
      throw new Error('O backup saiu incompleto e foi descartado. Tente de novo.');
    }
  } finally {
    await copia.closeAsync();
    apagarBanco(CONFERENCIA);
  }
  return arquivo;
}

/**
 * O arquivo compartilhado fica no cache até outro app terminar de lê-lo, e a cópia do escolhido para restaurar, até os
 * dados abrirem. Nenhuma das duas depende do Keystore: só a senha do backup as protege.
 */
export function limparBackupsTemporarios(): void {
  const escolhidos = new Directory(Paths.cache, 'DocumentPicker');
  if (escolhidos.exists) escolhidos.delete();
  for (const item of Paths.cache.list()) {
    if (item instanceof File && item.name.endsWith(EXTENSAO)) item.delete();
  }
}

export async function restaurarBackup(origem: File, senhaDoBackup: string, senhaNova: string): Promise<Banco> {
  exigirBackupDisponivel();
  try {
    const copia = await abrirCopia(origem, senhaDoBackup);
    try {
      const versao = await versaoDoBanco(copia);
      if (versao < 1) throw new BackupIlegivel();
      if (versao > VERSAO_DO_ESQUEMA) {
        throw new Error('Este backup é de uma versão mais nova do Centavo. Atualize o app antes de restaurar.');
      }
      return await criarCofre(senhaNova, async (chave, nome) => {
        await copia.execAsync(
          `ATTACH DATABASE ${textoSQL(caminhoDe(arquivoDoBanco(nome)))} AS destino KEY ${chaveCrua(chave)};`);
        try {
          await copia.execAsync(`SELECT sqlcipher_export('destino');`);
          await copia.execAsync(`PRAGMA destino.user_version = ${versao};`);
        } finally {
          await copia.execAsync('DETACH DATABASE destino;');
        }
      });
    } finally {
      await copia.closeAsync();
    }
  } finally {
    apagarBanco(CONFERENCIA);
  }
}
