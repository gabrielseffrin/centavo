import { lerAvisosLigados } from '@/dados/lembretes';
import type { Repositorio } from '@/dados/repositorio';
import { avisosLiberados, TEM_AVISOS } from './agenda';

/** Há aviso ligado que o Android não vai mostrar: a permissão foi negada, ou o backup veio de outro celular. */
export async function avisosMudos(repo: Repositorio): Promise<boolean> {
  if (!TEM_AVISOS) return false;
  const { faturas, contas } = await lerAvisosLigados(repo);
  return (faturas || contas) && !(await avisosLiberados());
}
