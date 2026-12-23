export type Tentativas = { falhas: number; ultimaFalha: number };

export const SEM_FALHAS: Tentativas = { falhas: 0, ultimaFalha: 0 };

const LIVRES = 5;
const ESPERAS_EM_SEGUNDOS = [30, 60, 5 * 60, 15 * 60, 60 * 60];

/** Milissegundos que faltam até a próxima tentativa de senha. */
export function esperaRestante({ falhas, ultimaFalha }: Tentativas, agora: number): number {
  if (falhas < LIVRES) return 0;
  const indice = Math.min(falhas - LIVRES, ESPERAS_EM_SEGUNDOS.length - 1);
  const espera = ESPERAS_EM_SEGUNDOS[indice]! * 1000;
  // Relógio atrasado de propósito não pode encurtar a espera.
  const decorrido = Math.max(0, agora - ultimaFalha);
  return Math.max(0, espera - decorrido);
}
