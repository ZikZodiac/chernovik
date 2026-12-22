import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import {
  createSqlMigration,
  LATEST_SCHEMA_VERSION,
  openDatabase,
  type SqlDriver,
  type SqlRunResult,
  type SqlStatement,
} from '@chernovik/core';

export class DatabaseSchemaTooNewError extends Error {
  constructor(
    readonly foundVersion: number,
    readonly supportedVersion: number,
  ) {
    super('The database schema is newer than this application supports.');
    this.name = 'DatabaseSchemaTooNewError';
  }
}

export function assertSupportedSqliteRuntime(
  version: string,
  compileOptions: readonly string[],
): void {
  const parsed = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version);
  if (!parsed) {
    throw new Error('Unable to parse the SQLite runtime version.');
  }
  const [, majorValue, minorValue, patchValue] = parsed;
  const versionParts = [majorValue, minorValue, patchValue].map(Number);
  const [major, minor, patch] = versionParts;
  if (
    major === undefined ||
    minor === undefined ||
    patch === undefined ||
    versionParts.some((part) => !Number.isSafeInteger(part))
  ) {
    throw new Error('Unable to parse the SQLite runtime version.');
  }
  if (major < 3 || (major === 3 && minor < 27)) {
    throw new Error('SQLite 3.27.0 or newer is required.');
  }
  if (!compileOptions.includes('ENABLE_FTS5')) {
    throw new Error('SQLite must be compiled with FTS5 support.');
  }
}

export class SqliteDriver implements SqlDriver {
  private readonly database: DatabaseSync;
  private readonly statements = new Map<
    string,
    ReturnType<DatabaseSync['prepare']>
  >();
  private transactionDepth = 0;
  private savepointSequence = 0;

  constructor(path: string, readOnly = false) {
    this.database = new DatabaseSync(path, { readOnly });
  }

  exec(sql: string): void {
    this.database.exec(sql);
  }

  prepare(sql: string): SqlStatement {
    let statement = this.statements.get(sql);
    if (statement === undefined) {
      statement = this.database.prepare(sql);
      this.statements.set(sql, statement);
    }
    const prepared = statement;

    return {
      run: (...parameters): SqlRunResult =>
        prepared.run(...toSqlParameters(parameters)),
      get: <Row extends object>(...parameters: readonly unknown[]) =>
        prepared.get(...toSqlParameters(parameters)) as Row | undefined,
      all: <Row extends object>(...parameters: readonly unknown[]) =>
        prepared.all(...toSqlParameters(parameters)) as Row[],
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
      this.rollback('ROLLBACK', error);
      throw error;
    } finally {
      this.transactionDepth = 0;
    }
  }

  getUserVersion(): number {
    const row = this.database.prepare('PRAGMA user_version').get();
    const value = row?.user_version;
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0
    ) {
      throw new Error('Unable to read a valid SQLite user_version.');
    }
    return value;
  }

  sqliteVersion(): string {
    const row = this.database
      .prepare('SELECT sqlite_version() AS version')
      .get();
    const value = row?.version;
    if (typeof value !== 'string') {
      throw new Error('Unable to read the SQLite version.');
    }
    return value;
  }

  compileOptions(): string[] {
    return this.database
      .prepare('PRAGMA compile_options')
      .all()
      .flatMap((row) =>
        typeof row.compile_options === 'string' ? [row.compile_options] : [],
      );
  }

  close(): void {
    this.database.close();
    this.statements.clear();
  }

  private runNestedTransaction<Result>(operation: () => Result): Result {
    const savepoint = `chernovik_${++this.savepointSequence}`;
    this.database.exec(`SAVEPOINT ${savepoint}`);
    this.transactionDepth += 1;
    try {
      const result = operation();
      this.database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      this.rollback(`ROLLBACK TO SAVEPOINT ${savepoint}`, error);
      this.database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      throw error;
    } finally {
      this.transactionDepth -= 1;
    }
  }

  private rollback(statement: string, cause: unknown): void {
    try {
      this.database.exec(statement);
    } catch (rollbackError) {
      throw new AggregateError(
        [cause, rollbackError],
        'Transaction failed and rollback also failed.',
        { cause: rollbackError },
      );
    }
  }
}

export async function initializeSqliteDatabase(
  databasePath: string,
  schemaSql: string,
  migrationSql: string,
): Promise<{
  driver: SqliteDriver;
  sqliteVersion: string;
  compileOptions: string[];
}> {
  mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
  if (existsSync(databasePath)) {
    const reader = new SqliteDriver(databasePath, true);
    let currentVersion: number;
    try {
      currentVersion = reader.getUserVersion();
    } finally {
      reader.close();
    }
    if (currentVersion > LATEST_SCHEMA_VERSION) {
      throw new DatabaseSchemaTooNewError(
        currentVersion,
        LATEST_SCHEMA_VERSION,
      );
    }
    if (currentVersion < LATEST_SCHEMA_VERSION) {
      const backupPath = `${databasePath}.bak-${currentVersion}-${Date.now()}-${randomUUID()}`;
      const source = new DatabaseSync(databasePath, { readOnly: true });
      try {
        await backup(source, backupPath);
      } finally {
        source.close();
      }
    }
  }

  const driver = new SqliteDriver(databasePath);
  try {
    driver.exec('PRAGMA busy_timeout = 5000');
    const sqliteVersion = driver.sqliteVersion();
    const compileOptions = driver.compileOptions();
    assertSupportedSqliteRuntime(sqliteVersion, compileOptions);
    openDatabase(driver, schemaSql, [createSqlMigration(2, migrationSql)]);
    return {
      driver,
      sqliteVersion,
      compileOptions,
    };
  } catch (error) {
    driver.close();
    throw error;
  }
}

export function checkDatabaseIntegrity(databasePath: string): string[] {
  const driver = new SqliteDriver(databasePath, true);
  try {
    return driver
      .prepare('PRAGMA integrity_check')
      .all()
      .flatMap((row) =>
        typeof row.integrity_check === 'string' ? [row.integrity_check] : [],
      );
  } finally {
    driver.close();
  }
}

function toSqlParameters(
  parameters: readonly unknown[],
): (null | number | bigint | string | NodeJS.ArrayBufferView)[] {
  return parameters.map((value) => {
    if (
      value === null ||
      typeof value === 'number' ||
      typeof value === 'bigint' ||
      typeof value === 'string'
    ) {
      return value;
    }
    if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) {
      return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    }
    throw new TypeError('Unsupported SQLite query parameter.');
  });
}
