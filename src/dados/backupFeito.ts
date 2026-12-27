import type { Dia } from '@/dominio/datas';
import type { Banco } from './banco';
import type { Repositorio } from './repositorio';

const ULTIMO = 'ultimo-backup';
const POR_CONFIRMAR = 'backup-por-confirmar';

type Preferencias = Pick<Repositorio, 'preferencia' | 'guardarPreferencia'>;
export type BackupFeito = { ultimo: Dia | null; porConfirmar: Dia | null };

export async function lerBackupFeito(repo: Preferencias): Promise<BackupFeito> {
  const [ultimo, porConfirmar] = await Promise.all([repo.preferencia(ULTIMO), repo.preferencia(POR_CONFIRMAR)]);
  return { ultimo, porConfirmar: porConfirmar || null };
}

/** O Android não conta se o arquivo foi guardado ou se a pessoa desistiu. Até ela dizer, vale o backup anterior. */
export const backupGerado = (repo: Preferencias, dia: Dia): Promise<void> => repo.guardarPreferencia(POR_CONFIRMAR, dia);

export async function responderBackup(repo: Preferencias, dia: Dia, guardou: boolean): Promise<void> {
  if (guardou) await repo.guardarPreferencia(ULTIMO, dia);
  await repo.guardarPreferencia(POR_CONFIRMAR, '');
}

/** Quem abre o arquivo em outro celular tem um backup daquele dia, e nada a responder sobre ele. */
export async function noArquivo(banco: Banco, copia: string, dia: Dia): Promise<void> {
  await banco.runAsync(`INSERT OR REPLACE INTO ${copia}.preferencias (chave, valor) VALUES (?, ?)`, [ULTIMO, dia]);
  await banco.runAsync(`DELETE FROM ${copia}.preferencias WHERE chave = ?`, [POR_CONFIRMAR]);
}
