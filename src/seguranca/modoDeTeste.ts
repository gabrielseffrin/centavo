import { isRunningInExpoGo } from 'expo';

/**
 * O Expo Go não inclui SQLCipher. Para testar telas nele, o app abre SEM criptografia e avisa
 * o tempo todo. São duas travas: o módulo nativo que só existe dentro do Expo Go e o modo de
 * desenvolvimento, que é sempre falso num app instalado.
 */
export const MODO_DE_TESTE: boolean = __DEV__ && isRunningInExpoGo();
