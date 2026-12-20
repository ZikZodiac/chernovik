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

/**
 * Synchronous SQL contract with nestable transactions. Implementations must
 * roll back only the failed nested level and rethrow its error.
 */
export interface SqlDriver {
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
  /**
   * Synchronous and nestable. The outer call uses BEGIN/COMMIT/ROLLBACK;
   * nested calls use SAVEPOINT/RELEASE/ROLLBACK TO. A nested failure rolls
   * back only its savepoint and is rethrown to the caller.
   */
  transaction<Result>(operation: () => Result): Result;
  close(): void;
}
