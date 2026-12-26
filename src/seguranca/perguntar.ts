export type Pergunta = { titulo: string; texto: string; opcoes: string[] };

let aberta: { pergunta: Pergunta; dar: (opcao: string | null) => void } | null = null;
const ouvintes = new Set<() => void>();

function mudar(nova: typeof aberta) {
  aberta = nova;
  ouvintes.forEach((ouvir) => ouvir());
}

/** Null se a pessoa desistir, ou se o app trancar com a pergunta aberta. */
export function perguntar(pergunta: Pergunta): Promise<string | null> {
  responderPergunta(null);
  return new Promise((dar) => mudar({ pergunta, dar }));
}

export function responderPergunta(opcao: string | null): void {
  const respondida = aberta;
  if (!respondida) return;
  mudar(null);
  respondida.dar(opcao);
}

export const lerPergunta = (): Pergunta | null => aberta?.pergunta ?? null;

export function ouvirPerguntas(ouvir: () => void): () => void {
  ouvintes.add(ouvir);
  return () => { ouvintes.delete(ouvir); };
}
