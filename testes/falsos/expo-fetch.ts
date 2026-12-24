type Pedido = { method?: string; headers: Record<string, string>; body?: string; credentials?: string; redirect?: string; signal?: AbortSignal };
type Resposta = { status: number; dados?: unknown };

/** Faz as vezes da internet; cada teste diz o que ela responde. */
export const internet = { responder: async (_endereco: string, _pedido: Pedido): Promise<Resposta> => { throw new Error('sem internet'); } };

export async function fetch(endereco: string, pedido: Pedido) {
  const { status, dados } = await internet.responder(endereco, pedido);
  return { status, json: async () => { if (dados === undefined) throw new SyntaxError('não é JSON'); return dados; } };
}
