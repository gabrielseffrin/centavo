import { afterEach, describe, expect, it, vi } from 'vitest';
import { temSQLCipher } from './falsos/expo-sqlite';

const carregar = async (dev: boolean, expoGo: boolean) => {
  vi.resetModules();
  vi.stubGlobal('__DEV__', dev);
  vi.doMock('expo', () => ({ isRunningInExpoGo: () => expoGo }));
  return (await import('@/seguranca/modoDeTeste')).MODO_DE_TESTE;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('expo');
  vi.doUnmock('@/seguranca/modoDeTeste');
  vi.resetModules();
});

describe('modo de teste do Expo Go', () => {
  it('exige as duas travas', async () => {
    expect(await carregar(true, true)).toBe(true);
    expect(await carregar(true, false)).toBe(false);
    expect(await carregar(false, true)).toBe(false);
    expect(await carregar(false, false)).toBe(false);
  });

  it('fora dele, um banco sem criptografia é recusado', async () => {
    vi.doMock('@/seguranca/modoDeTeste', () => ({ MODO_DE_TESTE: false }));
    const { exigirSQLCipher } = await import('@/seguranca/sqlcipher');
    const semCifra = { getFirstAsync: async () => null } as never;
    await expect(exigirSQLCipher(semCifra)).rejects.toThrow(/não tem criptografia/);
  });

  it.skipIf(!temSQLCipher)('dentro dele, a senha ainda é conferida e o backup avisa que não existe', async () => {
    vi.doMock('@/seguranca/modoDeTeste', () => ({ MODO_DE_TESTE: true }));
    const cofre = await import('@/seguranca/cofre');
    const { gerarBackup } = await import('@/seguranca/backup');
    const { Repositorio } = await import('@/dados/repositorio');
    const repo = new Repositorio(await cofre.criarCofre('senha de teste'));
    await repo.criarMeio('Conta', 'conta', null);
    await expect(gerarBackup(repo, 'outra senha')).rejects.toThrow(/app instalado/);
    await repo.fechar();
    await expect(cofre.abrirComSenha('errada')).rejects.toBeInstanceOf(cofre.SenhaIncorreta);
    await cofre.trocarSenha('senha de teste', 'senha nova');
    await expect(cofre.abrirComSenha('senha de teste')).rejects.toBeInstanceOf(cofre.SenhaIncorreta);
    const volta = new Repositorio(await cofre.abrirComSenha('senha nova'));
    expect((await volta.meios()).length).toBe(1);
    await volta.fechar();
  });
});
