import { DatabaseSync } from 'node:sqlite';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  assertSupportedSqliteRuntime,
  checkDatabaseIntegrity,
  DatabaseSchemaTooNewError,
  initializeSqliteDatabase,
} from '../src/main/sqlite-driver.js';

const schemaSql = readFileSync(
  new URL('../../../packages/core/schema.sql', import.meta.url),
  'utf8',
);
const migrationSql = readFileSync(
  new URL('../../../packages/core/schema-v2.sql', import.meta.url),
  'utf8',
);

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('SQLite driver', () => {
  it('requires SQLite 3.27.0 or newer with FTS5 enabled', () => {
    expect(() =>
      assertSupportedSqliteRuntime('3.27.0', ['ENABLE_FTS5']),
    ).not.toThrow();
    expect(() =>
      assertSupportedSqliteRuntime('3.26.9', ['ENABLE_FTS5']),
    ).toThrow('SQLite 3.27.0 or newer is required.');
    expect(() => assertSupportedSqliteRuntime('3.54.1', [])).toThrow(
      'SQLite must be compiled with FTS5 support.',
    );
  });

  it('initializes the core schema with WAL, foreign keys, busy timeout and FTS5', async () => {
    const directory = makeTemporaryDirectory();
    const databasePath = join(directory, 'library', 'chernovik.db');
    const { driver, sqliteVersion, compileOptions } =
      await initializeSqliteDatabase(databasePath, schemaSql, migrationSql);

    try {
      expect(sqliteVersion).toMatch(/^\d+\.\d+\.\d+$/u);
      expect(compileOptions).toContain('ENABLE_FTS5');
      expect(driver.prepare('PRAGMA journal_mode').get()).toEqual({
        journal_mode: 'wal',
      });
      expect(driver.prepare('PRAGMA synchronous').get()).toEqual({
        synchronous: 1,
      });
      expect(driver.prepare('PRAGMA foreign_keys').get()).toEqual({
        foreign_keys: 1,
      });
      expect(driver.prepare('PRAGMA busy_timeout').get()).toEqual({
        timeout: 5000,
      });
      expect(
        driver
          .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
          )
          .get('notes_fts'),
      ).toEqual({ name: 'notes_fts' });

      driver.exec('CREATE TABLE transaction_probe (value TEXT)');
      expect(() =>
        driver.transaction(() => {
          driver
            .prepare('INSERT INTO transaction_probe VALUES (?)')
            .run('outer');
          try {
            driver.transaction(() => {
              driver
                .prepare('INSERT INTO transaction_probe VALUES (?)')
                .run('nested');
              throw new Error('rollback nested savepoint');
            });
          } catch {
            driver
              .prepare('INSERT INTO transaction_probe VALUES (?)')
              .run('after nested rollback');
          }
          throw new Error('rollback outer transaction');
        }),
      ).toThrow('rollback outer transaction');
      expect(
        driver.prepare('SELECT value FROM transaction_probe').all(),
      ).toEqual([]);
    } finally {
      driver.close();
    }

    expect(checkDatabaseIntegrity(databasePath)).toEqual(['ok']);
  });

  it('creates a consistent pre-migration backup before applying schema version 1', async () => {
    const directory = makeTemporaryDirectory();
    const databasePath = join(directory, 'library', 'chernovik.db');
    mkdirSyncForDatabase(databasePath);
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(
      "CREATE TABLE retained_data (value TEXT); INSERT INTO retained_data VALUES ('preserved'); PRAGMA user_version = 0;",
    );
    legacy.close();

    const { driver } = await initializeSqliteDatabase(
      databasePath,
      schemaSql,
      migrationSql,
    );
    driver.close();

    const backupNames = readdirSync(dirname(databasePath)).filter((name) =>
      name.startsWith('chernovik.db.bak-0-'),
    );
    expect(backupNames).toHaveLength(1);
    const backupPath = join(dirname(databasePath), backupNames[0] ?? '');
    const backupDatabase = new DatabaseSync(backupPath, { readOnly: true });
    try {
      expect(
        backupDatabase.prepare('SELECT value FROM retained_data').get(),
      ).toEqual({ value: 'preserved' });
      expect(checkDatabaseIntegrity(databasePath)).toEqual(['ok']);
    } finally {
      backupDatabase.close();
    }
  });

  it('backs up a v1 database before migrating it to v2', async () => {
    const directory = makeTemporaryDirectory();
    const databasePath = join(directory, 'library', 'chernovik.db');
    mkdirSyncForDatabase(databasePath);
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(schemaSql);
    legacy
      .prepare(
        'INSERT INTO notes (id, created_at, updated_at) VALUES (?, ?, ?)',
      )
      .run('legacy-v1-note', 10, 20);
    legacy.close();

    const { driver } = await initializeSqliteDatabase(
      databasePath,
      schemaSql,
      migrationSql,
    );
    try {
      expect(driver.getUserVersion()).toBe(2);
      expect(
        driver
          .prepare('SELECT open_task_count FROM notes WHERE id = ?')
          .get('legacy-v1-note'),
      ).toEqual({ open_task_count: -1 });
    } finally {
      driver.close();
    }

    const backupNames = readdirSync(dirname(databasePath)).filter((name) =>
      name.startsWith('chernovik.db.bak-1-'),
    );
    expect(backupNames).toHaveLength(1);
    const backupDatabase = new DatabaseSync(
      join(dirname(databasePath), backupNames[0] ?? ''),
      { readOnly: true },
    );
    try {
      expect(
        backupDatabase.prepare('PRAGMA user_version').get()?.user_version,
      ).toBe(1);
      expect(
        backupDatabase
          .prepare('SELECT id FROM notes WHERE id = ?')
          .get('legacy-v1-note'),
      ).toEqual({ id: 'legacy-v1-note' });
    } finally {
      backupDatabase.close();
    }
  });

  it('creates a new backup on retry after a failed migration', async () => {
    const directory = makeTemporaryDirectory();
    const databasePath = join(directory, 'library', 'chernovik.db');
    mkdirSyncForDatabase(databasePath);
    const legacy = new DatabaseSync(databasePath);
    legacy.exec(
      "CREATE TABLE retained_data (value TEXT); INSERT INTO retained_data VALUES ('preserved'); PRAGMA user_version = 0;",
    );
    legacy.close();

    await expect(
      initializeSqliteDatabase(
        databasePath,
        `${schemaSql}\n--#\nTHIS IS NOT VALID SQL`,
        migrationSql,
      ),
    ).rejects.toThrow();

    const { driver } = await initializeSqliteDatabase(
      databasePath,
      schemaSql,
      migrationSql,
    );
    driver.close();

    const backupNames = readdirSync(dirname(databasePath)).filter((name) =>
      name.startsWith('chernovik.db.bak-0-'),
    );
    expect(backupNames).toHaveLength(2);
    expect(new Set(backupNames).size).toBe(2);
    for (const backupName of backupNames) {
      const backupDatabase = new DatabaseSync(
        join(dirname(databasePath), backupName),
        { readOnly: true },
      );
      try {
        expect(
          backupDatabase.prepare('SELECT value FROM retained_data').get(),
        ).toEqual({ value: 'preserved' });
      } finally {
        backupDatabase.close();
      }
    }
    expect(checkDatabaseIntegrity(databasePath)).toEqual(['ok']);
  });

  it('refuses a newer schema without changing the database file', async () => {
    const directory = makeTemporaryDirectory();
    const databasePath = join(directory, 'library', 'chernovik.db');
    mkdirSyncForDatabase(databasePath);
    const future = new DatabaseSync(databasePath);
    future.exec(
      "CREATE TABLE future_data (value TEXT); INSERT INTO future_data VALUES ('keep'); PRAGMA user_version = 3;",
    );
    future.close();
    const before = readFileSync(databasePath);

    await expect(
      initializeSqliteDatabase(databasePath, schemaSql, migrationSql),
    ).rejects.toBeInstanceOf(DatabaseSchemaTooNewError);
    expect(readFileSync(databasePath)).toEqual(before);
  });
});

function makeTemporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'chernovik-sqlite-driver-'));
  temporaryDirectories.push(directory);
  return directory;
}

function mkdirSyncForDatabase(databasePath: string): void {
  mkdirSync(dirname(databasePath), { recursive: true });
}
