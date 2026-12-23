import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Banco, Valor } from '@/dados/banco';
import { pastaPadraoDoSQLite } from './expo-file-system';

/** Conversa com o programa `sqlcipher` real, uma instância por conexão. */
const PROGRAMA = process.env.SQLCIPHER_BIN ?? 'sqlcipher';
export const temSQLCipher = spawnSync(PROGRAMA, ['--version']).status === 0;

export const defaultDatabaseDirectory = pastaPadraoDoSQLite;

/** Como o módulo Android: junta pasta e nome, lê como URI (decodificando) e cria a pasta. */
function caminhoNoAparelho(nome: string, pasta: string): string {
  const caminho = decodeURIComponent(`${pasta.replace(/\/*$/, '')}/${nome}`.replace(/^file:\/\//, ''));
  fs.mkdirSync(path.dirname(caminho), { recursive: true });
  return caminho;
}

const literal = (v: Valor) =>
  v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`;

export async function openDatabaseAsync(nome: string, _opcoes?: object, pasta = defaultDatabaseDirectory): Promise<Banco> {
  const processo = spawn('stdbuf', ['-oL', PROGRAMA, caminhoNoAparelho(nome, pasta)]);
  let saida = '';
  let avisar = () => {};
  const receber = (pedaco: Buffer) => { saida += pedaco; avisar(); };
  processo.stdout.on('data', receber);
  processo.stderr.on('data', receber);
  processo.stdin.write('.mode json\n');

  let fila: Promise<unknown> = Promise.resolve();
  let n = 0;
  const enviar = (sql: string): Promise<string> => {
    const tarefa = fila.then(() => new Promise<string>((ok, falha) => {
      const marca = `=====${++n}=====`;
      saida = '';
      avisar = () => {
        const fim = saida.indexOf(marca);
        if (fim < 0) return;
        // stderr chega por outro cano: um respiro garante que a mensagem de erro já veio.
        avisar = () => {};
        setTimeout(() => {
          const texto = saida.replace(marca, '').trim();
          const erro = /^.*\b(?:Error|error)\b.*$/m.exec(texto);
          if (erro) falha(new Error(erro[0]));
          else ok(texto);
        }, 8);
      };
      processo.stdin.write(`${sql.trim().replace(/;?$/, ';')}\n.print ${marca}\n`);
    }));
    fila = tarefa.catch(() => {});
    return tarefa;
  };

  const comValores = (sql: string, valores: Valor[]) => {
    let i = 0;
    return sql.replace(/\?(\d+)?/g, (_, k?: string) => literal(valores[k ? Number(k) - 1 : i++] ?? null));
  };
  const linhas = async <T>(sql: string, valores: Valor[]) => {
    const texto = await enviar(comValores(sql, valores));
    return (texto ? JSON.parse(texto) : []) as T[];
  };

  const banco: Banco = {
    execAsync: async (sql) => void (await enviar(sql)),
    runAsync: async (sql, valores) => {
      await enviar(comValores(sql, valores));
      const [r] = await linhas<{ id: number; n: number }>('SELECT last_insert_rowid() AS id, changes() AS n', []);
      return { lastInsertRowId: r!.id, changes: r!.n };
    },
    getAllAsync: linhas,
    getFirstAsync: async <T>(sql: string, valores: Valor[]) => (await linhas<T>(sql, valores))[0] ?? null,
    withTransactionAsync: async (tarefa) => {
      await enviar('BEGIN');
      try { await tarefa(); await enviar('COMMIT'); } catch (erro) { await enviar('ROLLBACK'); throw erro; }
    },
    closeAsync: () => fila.then(() => new Promise<void>((ok) => {
      processo.once('close', () => ok());
      processo.stdin.end();
    })),
  };
  return banco;
}
