import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { arquivoDoBanco, caminhoDe } from '@/seguranca/arquivos';
import * as cofre from '@/seguranca/cofre';
import { Repositorio } from '@/dados/repositorio';
import { marcar } from '@/lembretes/agenda';
import { agendaFalsa } from './falsos/expo';
import { digitalNovaCadastrada, encherArmazenamento, esvaziar, reabrirApp, recusarBiometria } from './falsos/expo-secure-store';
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
    const ligado = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(ligado + 31_000);
    await (await cofre.abrirComSenha(SENHA)).closeAsync();
    vi.restoreAllMocks();
    expect(await cofre.esperaParaTentar()).toBe(0);
  });

  it('nem adiantar a hora nem religar o aparelho libera outra tentativa', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    for (let i = 0; i < 5; i++) await cofre.abrirComSenha('errada').catch(() => {});
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86_400_000);
    await expect(cofre.abrirComSenha(SENHA)).rejects.toBeInstanceOf(cofre.MuitasTentativas);

    const religado = vi.spyOn(performance, 'now').mockReturnValue(10);
    expect(await cofre.esperaParaTentar()).toBe(30_000);
    religado.mockReturnValue(29_000);
    await expect(cofre.abrirComSenha(SENHA)).rejects.toBeInstanceOf(cofre.MuitasTentativas);
    religado.mockReturnValue(30_010);
    expect(await cofre.esperaParaTentar()).toBe(0);
    religado.mockReturnValue(10);
    await (await cofre.abrirComSenha(SENHA)).closeAsync();
    vi.restoreAllMocks();
  });

  it('com o armazenamento cheio, nem testa a senha', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    await cofre.abrirComSenha('errada').catch(() => {});
    encherArmazenamento(true);
    // A certa e a errada têm a mesma resposta: a diferença entregaria a senha.
    await expect(cofre.abrirComSenha('outra errada')).rejects.toBeInstanceOf(cofre.SemEspaco);
    await expect(cofre.abrirComSenha(SENHA)).rejects.toBeInstanceOf(cofre.SemEspaco);
    encherArmazenamento(false);
    reabrirApp();
    await (await cofre.abrirComSenha(SENHA)).closeAsync();
  });

  it('apagar tudo também desmarca os avisos', async () => {
    await marcar([{ dia: '2026-06-09', texto: 'Uma fatura vence amanhã' }]);
    expect(agendaFalsa.lista).toContain('2026-06-09');
    await cofre.apagarTudo();
    expect(agendaFalsa.lista).toBe('[]');
  });

  it('senhas enviadas juntas contam uma a uma', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    const erros = await Promise.all(Array.from({ length: 8 }, (_, i) => cofre.abrirComSenha(`errada ${i}`).catch((e: unknown) => e)));
    expect(erros.filter((e) => e instanceof cofre.SenhaIncorreta)).toHaveLength(5);
    expect(erros.filter((e) => e instanceof cofre.MuitasTentativas)).toHaveLength(3);
  });

  it('biometria abre, e uma digital nova a invalida', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    await cofre.ativarBiometria(SENHA, () => true);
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

  it('não pede a biometria com o app fora da tela', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    await expect(cofre.ativarBiometria(SENHA, () => false)).rejects.toThrow('com o app na tela');
    expect(await cofre.biometriaAtiva()).toBe(false);
  });

  it('cancelar a digital ao ativar deixa a biometria desligada, sem erro em inglês', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    for (const [motivo, cancelada] of [['User canceled the authentication. Cancelar', true], ['Lockout. Muitas tentativas', false]] as const) {
      recusarBiometria(motivo);
      const erro = await cofre.ativarBiometria(SENHA, () => true).catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(cofre.BiometriaNaoLida);
      expect(erro).toMatchObject({ cancelada, message: expect.stringMatching(/Espere um pouco e tente de novo\.$/) });
      expect(await cofre.biometriaAtiva()).toBe(false);
    }
    await cofre.ativarBiometria(SENHA, () => true);
    expect(await cofre.biometriaAtiva()).toBe(true);
  });

  it('separa quem cancelou a biometria de quando ela falha', async () => {
    await (await cofre.criarCofre(SENHA)).closeAsync();
    await cofre.ativarBiometria(SENHA, () => true);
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
