export const isRunningInExpoGo = () => false;

/** Faz as vezes do módulo nativo `modules/leitor-de-nota`; cada teste diz o que ele lê. */
export const leitorFalso = { ler: async (_foto: unknown, _giro: number): Promise<unknown[]> => [] };
export const requireOptionalNativeModule = () => leitorFalso;
