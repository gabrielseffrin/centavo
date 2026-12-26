import { describe, expect, it } from 'vitest';
import { backupGerado, lerBackupFeito, responderBackup } from '@/dados/backupFeito';
import { migrar } from '@/dados/esquema';
import { Repositorio } from '@/dados/repositorio';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

describe('backup feito', () => {
  it('só vale depois que a pessoa diz que guardou', async () => {
    const banco = bancoEmMemoria();
    await migrar(banco);
    const repo = new Repositorio(banco);
    expect(await lerBackupFeito(repo)).toEqual({ ultimo: null, porConfirmar: null });
    await backupGerado(repo, '2026-12-10');
    expect(await lerBackupFeito(repo)).toEqual({ ultimo: null, porConfirmar: '2026-12-10' });
    await responderBackup(repo, '2026-12-10', false);
    expect(await lerBackupFeito(repo)).toEqual({ ultimo: null, porConfirmar: null });
    await backupGerado(repo, '2026-12-12');
    await responderBackup(repo, '2026-12-12', true);
    expect(await lerBackupFeito(repo)).toEqual({ ultimo: '2026-12-12', porConfirmar: null });
    await backupGerado(repo, '2026-12-20');
    await responderBackup(repo, '2026-12-20', false);
    expect(await lerBackupFeito(repo)).toEqual({ ultimo: '2026-12-12', porConfirmar: null });
  });
});
