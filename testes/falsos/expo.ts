export const isRunningInExpoGo = () => false;

/** Faz as vezes do módulo nativo `modules/leitor-de-nota`; cada teste diz o que ele lê. */
export const leitorFalso = { ler: async (_foto: unknown, _giro: number): Promise<unknown[]> => [] };
/** Faz as vezes de `modules/lembretes`. */
export const agendaFalsa = { lista: '[]', guardar: async (lista: string) => { agendaFalsa.lista = lista; }, limpar: async () => {}, liberados: async () => true };
const nativos: Record<string, unknown> = { LeitorDeNota: leitorFalso, Lembretes: agendaFalsa };
export const requireOptionalNativeModule = (nome: string) => nativos[nome] ?? null;
