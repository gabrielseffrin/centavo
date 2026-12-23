import { DatabaseSync } from 'node:sqlite';
import type { Banco } from '@/dados/banco';

export function bancoEmMemoria(): Banco {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const banco: Banco = {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, v) => {
      const r = db.prepare(sql).run(...v);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    getAllAsync: async <T>(sql: string, v: (string | number | null)[]) => db.prepare(sql).all(...v) as T[],
    getFirstAsync: async <T>(sql: string, v: (string | number | null)[]) => (db.prepare(sql).get(...v) as T) ?? null,
    withTransactionAsync: async (tarefa) => {
      db.exec('BEGIN');
      try { await tarefa(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    closeAsync: async () => db.close(),
  };
  return banco;
}
