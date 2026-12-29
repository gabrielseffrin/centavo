import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { arquivoDoBanco, caminhoDe } from '@/seguranca/arquivos';
import * as cofre from '@/seguranca/cofre';
import { BackupIlegivel, gerarBackup, limparBackupsTemporarios, restaurarBackup } from '@/seguranca/backup';
import { backupGerado, lerBackupFeito } from '@/dados/backupFeito';
import { Repositorio } from '@/dados/repositorio';
import { hoje } from '@/dominio/datas';
import { agrupar } from '@/dominio/comprasDoBanco';
import { acompanhar } from '@/dominio/investimento';
import { Directory, File, Paths } from './falsos/expo-file-system';
import { esvaziar } from './falsos/expo-secure-store';
import { temSQLCipher } from './falsos/expo-sqlite';

describe.skipIf(!temSQLCipher)('backup com SQLCipher real', () => {
  it('se falhar no meio, não deixa para trás uma cópia com as chaves da Pluggy', async () => {
    const repo = new Repositorio(await cofre.criarCofre('senha do aparelho'));
    const exclusivo = repo.exclusivo.bind(repo);
    vi.spyOn(repo, 'exclusivo').mockImplementation((tarefa) => exclusivo((banco) => tarefa({
      ...banco,
      execAsync: (sql) => (sql.includes('DELETE FROM copia') ? Promise.reject(new Error('disco cheio')) : banco.execAsync(sql)),
    })));
    await expect(gerarBackup(repo, 'senha do backup')).rejects.toThrow('disco cheio');
    expect(Paths.cache.list().filter((item) => item.name.endsWith('.centavo'))).toEqual([]);
    await repo.fechar();
    await cofre.apagarTudo();
    esvaziar();
  });

  it('sai cifrado e volta inteiro em outro aparelho, com outra senha', async () => {
    const repo = new Repositorio(await cofre.criarCofre('senha do aparelho'));
    const cartao = await repo.criarMeio('CARTAO-VISIVEL', 'credito', { diaFechamento: 28, diaVencimento: 5 });
    await repo.criarLancamento({
      tipo: 'gasto', descricao: 'Geladeira', valor: 300001, data: '2026-12-22', meioId: cartao,
      categoriaId: 4, parcelas: 10, ajusteFatura: 0,
    });
    await repo.criarInvestimento({ nome: 'CDB', instituicao: 'Itaú', tipo: 'cdb', vencimento: '2030-01-10' }, { valor: 1200000, aplicado: 1000000 });
    await repo.guardarChavesDaPluggy({ clientId: 'CLIENTE-VISIVEL', clientSecret: 'SEGREDO-VISIVEL' });
    await repo.criarConexao('0f0f', 'Banco Inventado');
    const doBanco = agrupar(['a', 'b'].map((id) => ({
      id, tipo: 'gasto' as const, descricao: `LOJA ${id}`, valor: 1250, data: '2026-12-20', compradaEm: null, parcela: 1, parcelas: 1, pendente: false, ramo: null, final: null, operacao: null, documento: null, motivo: null,
    })));
    await repo.ligarConta({ contaId: 'conta-1', conexaoId: 1, meioId: cartao, desde: '2026-12-01' });
    await repo.receberDoBanco('conta-1', '2026-11-29', doBanco, '2026-12-22T12:00:00.000Z');
    await repo.deixarDeFora((await repo.comprasDoBanco())[0]!.id);
    const ana = await repo.criarPessoa('Ana');
    await repo.responderFinais(cartao, ['5678'], ana);
    await repo.criarLancamento({
      tipo: 'gasto', descricao: 'Livraria', valor: 5000, data: '2026-12-22', meioId: cartao, categoriaId: null, parcelas: 1, ajusteFatura: 1, pessoaId: ana,
    });
    await repo.registrarAcerto(ana, cartao, '2027-02', 2000);
    await repo.receberPosicoes({ id: 1, itemId: '0f0f' }, {
      investimentos: [{
        id: 'p1', contaId: null, classe: 'FIXED_INCOME', subtipo: 'CDB', situacao: 'ACTIVE', nome: 'CDB', liquido: 150000, bruto: 151000, aplicado: 140000,
        aplicadoEm: '2026-08-10', vencimento: '2028-02-10', dia: '2026-12-21', encerrada: false,
      }],
      reservas: [], lidosEm: '2026-12-22T12:00:00.000Z', investimentosDe: '2026-12-22', dadosDe: '2026-12-22',
    });
    const posicoesAntes = await repo.posicoes();
    const historico = (r: Repositorio) => r.exclusivo((b) => b.getAllAsync('SELECT * FROM historico_das_posicoes', []));
    const historicoAntes = await historico(repo);
    const comprasAntes = await repo.comprasDoBanco();
    const [partesAntes, donosAntes] = [await repo.partesDasFaturas(), await repo.donosDosFinais()];
    await backupGerado(repo, '2026-12-10');
    const arquivo = await gerarBackup(repo, "x'00' senha do backup");
    expect(await lerBackupFeito(repo)).toEqual({ ultimo: null, porConfirmar: '2026-12-10' });
    expect(await repo.chavesDaPluggy()).toMatchObject({ clientSecret: 'SEGREDO-VISIVEL' });
    expect(fs.readFileSync(fileURLToPath(arquivo.uri)).includes('CARTAO-VISIVEL')).toBe(false);
    expect((await repo.meios()).length).toBe(1);
    await repo.fechar();

    // Aparelho novo: nem os arquivos nem o Keystore antigo existem.
    await cofre.apagarTudo();
    esvaziar();
    fs.rmSync(path.dirname(caminhoDe(arquivoDoBanco('x'))), { recursive: true });

    await expect(restaurarBackup(arquivo, 'senha errada', 'senha nova')).rejects.toBeInstanceOf(BackupIlegivel);
    expect(await cofre.estadoDoCofre()).toBe('novo');

    // O seletor do Android entrega uma cópia, em uma pasta só dele.
    const doSeletor = new Directory(Paths.cache, 'DocumentPicker');
    doSeletor.create();
    const escolhido = new File(doSeletor, 'escolhido.centavo');
    arquivo.copySync(escolhido as never);
    const volta = new Repositorio(await restaurarBackup(escolhido as never, "x'00' senha do backup", 'senha nova'));
    // O arquivo que a pessoa acabou de abrir é o backup que ela tem.
    expect(await lerBackupFeito(volta)).toEqual({ ultimo: hoje(), porConfirmar: null });
    expect(await volta.totalDaFatura(cartao, '2027-01')).toBe(30001);
    expect((await volta.saidasDesde('2027-01-01')).length).toBe(10);
    expect(acompanhar((await volta.investimentos())[0]!.registros).rendimento).toBe(200000);
    // As chaves da Pluggy não saem do aparelho; o banco adicionado continua anotado.
    expect([await volta.chavesDaPluggy(), (await volta.conexoes()).length]).toEqual([null, 1]);
    expect(posicoesAntes).toMatchObject([{ id: 'p1', dia: '2026-12-21' }]);
    expect(await volta.posicoes()).toEqual(posicoesAntes);
    expect(historicoAntes).toMatchObject([{ posicao_id: 'p1', dia: '2026-12-21', liquido_centavos: 150000 }]);
    expect(await historico(volta)).toEqual(historicoAntes);
    expect(partesAntes).toMatchObject([{ nome: 'Ana', valor: 5000, recebido: 2000 }]);
    expect([await volta.partesDasFaturas(), await volta.donosDosFinais()]).toEqual([partesAntes, donosAntes]);
    // E o que já foi tratado não volta como novo.
    expect(await volta.comprasDoBanco()).toEqual(comprasAntes);
    await volta.receberDoBanco('conta-1', '2026-11-29', doBanco, '2026-12-23T12:00:00.000Z');
    expect((await volta.comprasDoBanco()).map((c) => c.situacao).sort()).toEqual(['fora', 'nova']);
    await volta.criarMeio('Depois', 'dinheiro', null);
    await volta.fechar();
    const reaberto = new Repositorio(await cofre.abrirComSenha('senha nova'));
    expect((await reaberto.meios()).length).toBe(2);
    await reaberto.fechar();

    limparBackupsTemporarios();
    expect([arquivo.exists, escolhido.exists, doSeletor.exists]).toEqual([false, false, false]);
  });

  it('recusa um arquivo qualquer sem estragar o que existe', async () => {
    const intruso = new File(Paths.cache, 'foto.jpg');
    fs.writeFileSync(fileURLToPath(intruso.uri), 'isto não é um backup'.repeat(500));
    await expect(restaurarBackup(intruso as never, 'qualquer', 'senha nova')).rejects.toBeInstanceOf(BackupIlegivel);
    expect(await cofre.estadoDoCofre()).toBe('trancado');
  });
});
