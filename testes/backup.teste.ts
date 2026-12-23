import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { arquivoDoBanco, caminhoDe } from '@/seguranca/arquivos';
import * as cofre from '@/seguranca/cofre';
import { BackupIlegivel, gerarBackup, limparBackupsTemporarios, restaurarBackup } from '@/seguranca/backup';
import { Repositorio } from '@/dados/repositorio';
import { acompanhar } from '@/dominio/investimento';
import { File, Paths } from './falsos/expo-file-system';
import { esvaziar } from './falsos/expo-secure-store';
import { temSQLCipher } from './falsos/expo-sqlite';

describe.skipIf(!temSQLCipher)('backup com SQLCipher real', () => {
  it('sai cifrado e volta inteiro em outro aparelho, com outra senha', async () => {
    const repo = new Repositorio(await cofre.criarCofre('senha do aparelho'));
    const cartao = await repo.criarMeio('CARTAO-VISIVEL', 'credito', { diaFechamento: 28, diaVencimento: 5 });
    await repo.criarLancamento({
      tipo: 'gasto', descricao: 'Geladeira', valor: 300001, data: '2026-12-22', meioId: cartao,
      categoriaId: 4, parcelas: 10, ajusteFatura: 0,
    });
    await repo.criarInvestimento({ nome: 'CDB', instituicao: 'Itaú', tipo: 'cdb', vencimento: '2030-01-10' }, { valor: 1200000, aplicado: 1000000 });
    const arquivo = await gerarBackup(repo, "x'00' senha do backup");
    expect(fs.readFileSync(fileURLToPath(arquivo.uri)).includes('CARTAO-VISIVEL')).toBe(false);
    expect((await repo.meios()).length).toBe(1);
    await repo.fechar();

    // Aparelho novo: nem os arquivos nem o Keystore antigo existem.
    await cofre.apagarTudo();
    esvaziar();
    fs.rmSync(path.dirname(caminhoDe(arquivoDoBanco('x'))), { recursive: true });

    await expect(restaurarBackup(arquivo, 'senha errada', 'senha nova')).rejects.toBeInstanceOf(BackupIlegivel);
    expect(await cofre.estadoDoCofre()).toBe('novo');

    const volta = new Repositorio(await restaurarBackup(arquivo, "x'00' senha do backup", 'senha nova'));
    expect(await volta.totalDaFatura(cartao, '2027-01')).toBe(30001);
    expect((await volta.saidasDesde('2027-01-01')).length).toBe(10);
    expect(acompanhar((await volta.investimentos())[0]!.registros).rendimento).toBe(200000);
    await volta.criarMeio('Depois', 'dinheiro', null);
    await volta.fechar();
    const reaberto = new Repositorio(await cofre.abrirComSenha('senha nova'));
    expect((await reaberto.meios()).length).toBe(2);
    await reaberto.fechar();

    limparBackupsTemporarios();
    expect(arquivo.exists).toBe(false);
  });

  it('recusa um arquivo qualquer sem estragar o que existe', async () => {
    const intruso = new File(Paths.cache, 'foto.jpg');
    fs.writeFileSync(fileURLToPath(intruso.uri), 'isto não é um backup'.repeat(500));
    await expect(restaurarBackup(intruso as never, 'qualquer', 'senha nova')).rejects.toBeInstanceOf(BackupIlegivel);
    expect(await cofre.estadoDoCofre()).toBe('trancado');
  });
});
