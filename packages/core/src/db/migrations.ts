import { splitSchemaStatements } from './schema-statements.js';
import type { SqlDriver } from './sql-driver.js';

export interface Migration {
  version: number;
  up(driver: SqlDriver): void;
}

export const INITIAL_SCHEMA_VERSION = 1;
export const LATEST_SCHEMA_VERSION = 2;

export function createSqlMigration(
  version: number,
  migrationSql: string,
): Migration {
  const statements = splitSchemaStatements(migrationSql);
  if (!Number.isSafeInteger(version) || version <= INITIAL_SCHEMA_VERSION) {
    throw new RangeError('Migration version must be a safe integer above v1.');
  }
  if (statements.length === 0) {
    throw new Error('Migration SQL must contain at least one statement.');
  }
  return {
    version,
    up(driver) {
      for (const statement of statements) {
        driver.exec(statement);
      }
    },
  };
}

export function openDatabase(
  driver: SqlDriver,
  schemaSql: string,
  futureMigrations: readonly Migration[] = [],
): void {
  driver.exec('PRAGMA foreign_keys = ON');
  driver.exec('PRAGMA journal_mode = WAL');
  driver.exec('PRAGMA synchronous = NORMAL');

  const migrations = [...futureMigrations].sort(
    (left, right) => left.version - right.version,
  );
  validateMigrations(migrations);

  const currentVersion = readUserVersion(driver);
  const latestVersion = migrations.at(-1)?.version ?? INITIAL_SCHEMA_VERSION;
  if (currentVersion > latestVersion) {
    throw new Error(
      `Database version ${currentVersion} is newer than the latest supported version ${latestVersion}.`,
    );
  }

  if (currentVersion < INITIAL_SCHEMA_VERSION) {
    driver.transaction(() => {
      for (const statement of splitSchemaStatements(schemaSql)) {
        driver.exec(statement);
      }
    });
  }

  for (const migration of migrations) {
    if (migration.version <= currentVersion) {
      continue;
    }
    driver.transaction(() => {
      migration.up(driver);
      driver.exec(`PRAGMA user_version = ${migration.version}`);
    });
  }
}

function readUserVersion(driver: SqlDriver): number {
  const result = driver.prepare('PRAGMA user_version').get<{
    user_version: number;
  }>();
  const version = result?.user_version;
  if (version === undefined || !Number.isSafeInteger(version) || version < 0) {
    throw new Error('Unable to read a valid SQLite user_version.');
  }
  return version;
}

function validateMigrations(migrations: readonly Migration[]): void {
  let expectedVersion = INITIAL_SCHEMA_VERSION + 1;
  for (const migration of migrations) {
    if (migration.version !== expectedVersion) {
      throw new Error(
        `Future migrations must be contiguous starting at version ${INITIAL_SCHEMA_VERSION + 1}; expected ${expectedVersion}, received ${migration.version}.`,
      );
    }
    expectedVersion += 1;
  }
}
