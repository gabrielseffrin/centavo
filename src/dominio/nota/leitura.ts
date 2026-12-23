/** O que deu para ler de um campo do papel. Sem certeza, a pessoa escolhe entre os candidatos. */
export type Leitura<T> =
  /** `confirmado`: o papel diz a mesma coisa em mais de um lugar. */
  | { valor: T; confirmado: boolean; porque: string }
  | { valor: null; porque: string; candidatos: T[] };

export const lido = <T>(valor: T, confirmado: boolean, porque: string): Leitura<T> => ({ valor, confirmado, porque });

export const perguntar = <T>(porque: string, candidatos: T[] = []): Leitura<T> =>
  ({ valor: null, porque, candidatos: [...new Set(candidatos)] });
