export type Valor = string | number | null;

/** A parte do SQLiteDatabase que usamos, para os testes rodarem fora do celular. */
export interface Banco {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, parametros: Valor[]): Promise<{ lastInsertRowId: number; changes: number }>;
  getAllAsync<T>(sql: string, parametros: Valor[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, parametros: Valor[]): Promise<T | null>;
  withTransactionAsync(tarefa: () => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}
