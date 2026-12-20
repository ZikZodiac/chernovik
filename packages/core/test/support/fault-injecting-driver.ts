import type {
  SqlDriver,
  SqlRunResult,
  SqlStatement,
} from '../../src/db/sql-driver.js';

export class FaultInjectingDriver implements SqlDriver {
  mutationCount = 0;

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
    return this.driver.transaction(operation);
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
}

function isMutation(sql: string): boolean {
  return /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/iu.test(sql);
}
