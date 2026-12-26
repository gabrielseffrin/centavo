import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { folhasDaPlanilha } from '@/dados/planilha';
import type { Repositorio } from '@/dados/repositorio';
import { hoje } from '@/dominio/datas';
import { montarPlanilha } from '@/dominio/planilha';

/*
 * O único arquivo sem senha que o app de uso diário gera. Quem chama já avisou, e já conferiu a senha do app.
 */
const EXTENSAO = '.xlsx';

/** Compartilhar tranca o app: ao entrar de novo, o outro app já leu o arquivo, e ele não precisa mais existir aqui. */
export function apagarPlanilhas(): void {
  for (const item of Paths.cache.list()) {
    if (item instanceof File && item.name.endsWith(EXTENSAO)) item.delete();
  }
}

/** `ano` null é tudo. */
export async function gerarPlanilha(repo: Repositorio, ano: string | null): Promise<File> {
  apagarPlanilhas();
  const arquivo = new File(Paths.cache, `centavo-${ano ?? hoje()}${EXTENSAO}`);
  const conteudo = montarPlanilha(await folhasDaPlanilha(repo, ano));
  try {
    arquivo.create();
    await arquivo.write(conteudo);
    return arquivo;
  } catch (erro) {
    apagarPlanilhas();
    throw erro;
  }
}

export const compartilharPlanilha = (arquivo: File) =>
  shareAsync(arquivo.uri, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', dialogTitle: 'Guardar a planilha' });
