import type {
  SqlDriver,
  SqlRunResult,
  SqlStatement,
} from '../../src/db/sql-driver.js';

export class FaultInjectingDriver implements SqlDriver {
  mutationCount = 0;
  transactionCount = 0;
  private transactionDepth = 0;
  private savepointSequence = 0;

  constructor(
    private readonly driver: SqlDriver,
    private readonly failAtMutation = Number.POSITIVE_INFINITY,
  ) {}

  exec(sql: string): void {
    if (isMutation(sql)) {
      this.beforeMutation(sql);
    }
    this.driver.exec(sql);
  }

  prepare(sql: string): SqlStatement {
    const statement = this.driver.prepare(sql);
    return {
      run: (...parameters): SqlRunResult => {
        if (isMutation(sql)) {
          this.beforeMutation(sql);
        }
        return statement.run(...parameters);
      },
      get: (...parameters) => statement.get(...parameters),
      all: (...parameters) => statement.all(...parameters),
    };
  }

  transaction<Result>(operation: () => Result): Result {
    if (this.transactionDepth > 0) {
      return this.runNestedTransaction(operation);
    }

    this.transactionCount += 1;
    return this.driver.transaction(() => {
      this.transactionDepth = 1;
      try {
        return operation();
      } finally {
        this.transactionDepth = 0;
      }
    });
  }

  close(): void {
    this.driver.close();
  }

  private beforeMutation(sql: string): void {
    this.mutationCount += 1;
    if (this.mutationCount === this.failAtMutation) {
      throw new Error(`Injected SQL write failure: ${sql}`);
    }
  }

  private runNestedTransaction<Result>(operation: () => Result): Result {
    const savepoint = `fault_driver_${++this.savepointSequence}`;
    this.driver.exec(`SAVEPOINT ${savepoint}`);
    this.transactionDepth += 1;
    try {
      const result = operation();
      this.driver.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      try {
        this.driver.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        this.driver.exec(`RELEASE SAVEPOINT ${savepoint}`);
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
}

function isMutation(sql: string): boolean {
  return /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/iu.test(sql);
}
