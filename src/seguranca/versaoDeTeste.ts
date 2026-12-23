import { requireOptionalNativeModule } from 'expo';

// Só o app de teste tem este módulo, porque só ele se atualiza pela internet.
const publicada = requireOptionalNativeModule<{ commitTime?: string }>('ExpoUpdates')?.commitTime;

/** Quando a versão em uso foi publicada. Null fora do "Centavo (teste)". */
export const VERSAO_DE_TESTE = publicada ? new Date(publicada).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : null;
