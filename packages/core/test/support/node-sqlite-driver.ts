import { DatabaseSync } from 'node:sqlite';
import type {
  SqlDriver,
  SqlRunResult,
  SqlStatement,
} from '../../src/db/sql-driver.js';

export class NodeSqliteDriver implements SqlDriver {
  private readonly database: DatabaseSync;
  private transactionDepth = 0;
  private savepointSequence = 0;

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
    if (this.transactionDepth > 0) {
      return this.runNestedTransaction(operation);
    }

    this.database.exec('BEGIN');
    this.transactionDepth = 1;
    try {
      const result = operation();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.database.exec('ROLLBACK');
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'Transaction failed and rollback also failed.',
          { cause: rollbackError },
        );
      }
      throw error;
    } finally {
      this.transactionDepth = 0;
    }
  }

  private runNestedTransaction<Result>(operation: () => Result): Result {
    const savepoint = `node_sqlite_${++this.savepointSequence}`;
    this.database.exec(`SAVEPOINT ${savepoint}`);
    this.transactionDepth += 1;
    try {
      const result = operation();
      this.database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      try {
        this.database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        this.database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      } catch (rollbackError) {
        throw new AggregateError(
          [error, rollbackError],
          'Nested transaction failed and savepoint rollback also failed.',
          { cause: rollbackError },
        );
      }
      throw error;
    } finally {
      this.transactionDepth -= 1;
    }
  }

  close(): void {
    this.database.close();
  }
}
