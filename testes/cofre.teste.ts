import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { arquivoDoBanco, caminhoDe } from '@/seguranca/arquivos';
import * as cofre from '@/seguranca/cofre';
import { Repositorio } from '@/dados/repositorio';
import { digitalNovaCadastrada, esvaziar, recusarBiometria } from './falsos/expo-secure-store';
import { pastaPadraoDoSQLite } from './falsos/expo-file-system';
import { temSQLCipher } from './falsos/expo-sqlite';

const SENHA = "d'água é 100% boa";
const bytes = (nome: string) => fs.readFileSync(caminhoDe(arquivoDoBanco(nome)));

describe.skipIf(!temSQLCipher)('cofre com SQLCipher real', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    await cofre.apagarTudo();
    esvaziar();
  });

  it('cria, tranca, recusa senha errada e reabre com os dados', async () => {
    expect(await cofre.estadoDoCofre()).toBe('novo');
    const repo = new Repositorio(await cofre.criarCofre(SENHA));
    await repo.criarMeio('CARTAO-VISIVEL', 'conta', null);
    await repo.fechar();
    expect(await cofre.estadoDoCofre()).toBe('trancado');

    for (const nome of ['centavo.db', 'cofre.db']) {
      expect(bytes(nome).includes('CARTAO-VISIVEL')).toBe(false);
      expect(bytes(nome).subarray(0, 15).toString()).not.toBe('SQLite format 3');
    }

    await expect(cofre.abrirComSenha('outra senha')).rejects.toBeInstanceOf(cofre.SenhaIncorreta);
    const reaberto = new Repositorio(await cofre.abrirComSenha(SENHA));
    expect((await reaberto.meios()).map((m) => m.nome)).toEqual(['CARTAO-VISIVEL']);
    await reaberto.fechar();
    await expect(cofre.criarCofre('nova senha boa')).rejects.toThrow(/Já existe/);
    // Fora da pasta do app, o Expo Go nega a leitura.
    expect(fs.existsSync(pastaPadraoDoSQLite)).toBe(false);
  });

  it('troca a senha', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    await cofre.trocarSenha(SENHA, 'senha trocada');
    await expect(cofre.abrirComSenha(SENHA)).rejects.toBeInstanceOf(cofre.SenhaIncorreta);
    await (await cofre.abrirComSenha('senha trocada')).closeAsync();
  });

  it('bloqueia depois de cinco erros, mesmo com a senha certa', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    for (let i = 0; i < 5; i++) {
      await expect(cofre.abrirComSenha('errada')).rejects.toBeInstanceOf(cofre.SenhaIncorreta);
    }
    await expect(cofre.abrirComSenha(SENHA)).rejects.toBeInstanceOf(cofre.MuitasTentativas);
    const agora = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(agora + 31_000);
    await (await cofre.abrirComSenha(SENHA)).closeAsync();
    vi.restoreAllMocks();
    expect(await cofre.esperaParaTentar()).toBe(0);
  });

  it('biometria abre, e uma digital nova a invalida', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    await cofre.ativarBiometria(SENHA);
    expect(await cofre.biometriaAtiva()).toBe(true);
    const aoLer = vi.fn();
    await (await cofre.abrirComBiometria(aoLer)).closeAsync();
    expect(aoLer).toHaveBeenCalledOnce();
    digitalNovaCadastrada();
    await expect(cofre.abrirComBiometria(aoLer)).rejects.toBeInstanceOf(cofre.BiometriaInvalidada);
    expect(aoLer).toHaveBeenCalledOnce();
    expect(await cofre.biometriaAtiva()).toBe(false);
    await (await cofre.abrirComSenha(SENHA)).closeAsync();
  });

  it('separa quem cancelou a biometria de quando ela falha', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    await cofre.ativarBiometria(SENHA);
    const casos: [motivo: string, cancelada: boolean, mensagem: RegExp][] = [
      ['User canceled the authentication. Cancelar', true, /não respondeu/],
      ['Unknown error (code: 5). Operação cancelada', true, /não respondeu/],
      ['Lockout. Muitas tentativas', false, /excesso de tentativas/],
      ['Authentication is already in progress', false, /feche o app por completo/],
    ];
    for (const [motivo, cancelada, mensagem] of casos) {
      recusarBiometria(motivo);
      const erro = await cofre.abrirComBiometria().catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(cofre.BiometriaNaoLida);
      expect(erro).toMatchObject({ cancelada, message: expect.stringMatching(mensagem) });
    }
    expect(await cofre.biometriaAtiva()).toBe(true);
    await (await cofre.abrirComBiometria()).closeAsync();
  });

  it('percebe quando as chaves do aparelho se perderam', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    esvaziar();
    expect(await cofre.estadoDoCofre()).toBe('chaves-perdidas');
  });
});
