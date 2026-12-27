import { requireOptionalNativeModule } from 'expo';
import type { Lembrete } from '@/dominio/lembretes';

type AgendaNativa = { guardar(lista: string): Promise<void>; limpar(): Promise<void>; liberados(): Promise<boolean> };

/** `modules/lembretes`. O Expo Go e os apps instalados antes dele não o incluem. */
const agenda = requireOptionalNativeModule<AgendaNativa>('Lembretes');

export const TEM_AVISOS = agenda !== null;

/** Troca tudo o que estava marcado. O de hoje só continua se ainda não apareceu. */
export const marcar = async (lembretes: Lembrete[]): Promise<void> => agenda?.guardar(JSON.stringify(lembretes));

/** Tira da tela os avisos que já apareceram. */
export const limpar = async (): Promise<void> => agenda?.limpar();

/** Se o Android deixa os avisos aparecerem. */
export const avisosLiberados = async (): Promise<boolean> => (await agenda?.liberados()) ?? false;
