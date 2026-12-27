/** `quando` é a hora da última falha em um relógio que só avança. */
export type Tentativas = { falhas: number; quando: number };

export const SEM_FALHAS: Tentativas = { falhas: 0, quando: 0 };

const LIVRES = 5;
const ESPERAS_EM_SEGUNDOS = [30, 60, 5 * 60, 15 * 60, 60 * 60];

/** Milissegundos que faltam até a próxima tentativa de senha. */
export function esperaRestante({ falhas, quando }: Tentativas, agora: number): number {
  if (falhas < LIVRES) return 0;
  const indice = Math.min(falhas - LIVRES, ESPERAS_EM_SEGUNDOS.length - 1);
  const espera = ESPERAS_EM_SEGUNDOS[indice]! * 1000;
  return Math.max(0, espera - Math.max(0, agora - quando));
}

/** Antes de qualquer relógio: a espera acabou, e religar o aparelho não a traz de volta. */
const CUMPRIDA = -Math.max(...ESPERAS_EM_SEGUNDOS) * 1000;

/** O que deve ficar guardado depois de olhar o relógio. Sem mudança, devolve o mesmo objeto. */
export function emDia(guardadas: Tentativas, agora: number): Tentativas {
  const { falhas, quando } = guardadas;
  // O relógio voltou atrás, porque o aparelho foi religado: a espera recomeça inteira.
  if (!(quando <= agora)) return { falhas, quando: agora };
  const acabou = falhas >= LIVRES && esperaRestante(guardadas, agora) === 0;
  return acabou && quando !== CUMPRIDA ? { falhas, quando: CUMPRIDA } : guardadas;
}
