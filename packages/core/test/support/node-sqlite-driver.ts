import { DatabaseSync } from 'node:sqlite';
import type {
  SqlDriver,
  SqlRunResult,
  SqlStatement,
} from '../../src/db/sql-driver.js';

export class NodeSqliteDriver implements SqlDriver {
  private readonly database: DatabaseSync;

  constructor(path: string) {
    this.database = new DatabaseSync(path);
  }

  exec(sql: string): void {
    this.database.exec(sql);
  }

  prepare(sql: string): SqlStatement {
    const statement = this.database.prepare(sql);
    return {
      run: (...parameters): SqlRunResult =>
        statement.run(...parameters) as SqlRunResult,
      get: <Row extends object>(...parameters: readonly unknown[]) =>
        statement.get(...parameters) as Row | undefined,
      all: <Row extends object>(...parameters: readonly unknown[]) =>
        statement.all(...parameters) as Row[],
    };
  }

  transaction<Result>(operation: () => Result): Result {
    this.database.exec('BEGIN');
    try {
      const result = operation();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.database.close();
  }
}
