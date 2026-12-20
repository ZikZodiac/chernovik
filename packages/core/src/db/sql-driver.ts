export interface SqlRunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

export interface SqlStatement {
  run(...parameters: readonly unknown[]): SqlRunResult;
  get<Row extends object = Record<string, unknown>>(
    ...parameters: readonly unknown[]
  ): Row | undefined;
  all<Row extends object = Record<string, unknown>>(
    ...parameters: readonly unknown[]
  ): Row[];
}

export interface SqlDriver {
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
  transaction<Result>(operation: () => Result): Result;
  close(): void;
}
