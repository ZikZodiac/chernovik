import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { INITIAL_SCHEMA_VERSION, openDatabase } from '../src/db/migrations.js';
import { NodeSqliteDriver } from './support/node-sqlite-driver.js';

const schema = readFileSync(
  fileURLToPath(new URL('../schema.sql', import.meta.url)),
  'utf8',
);

describe('SQLite migrations', () => {
  it('creates schema version 1 and enables required connection settings', () => {
    const driver = new NodeSqliteDriver(':memory:');
    try {
      openDatabase(driver, schema);

      expect(userVersion(driver)).toBe(INITIAL_SCHEMA_VERSION);
      expect(driver.prepare('PRAGMA foreign_keys').get()?.foreign_keys).toBe(1);
      expect(
        driver
          .prepare('SELECT name FROM sqlite_master WHERE name = ?')
          .get('notes'),
      ).toBeDefined();
    } finally {
      driver.close();
    }
  });

  it('can open an already migrated database again', () => {
    const driver = new NodeSqliteDriver(':memory:');
    try {
      openDatabase(driver, schema);
      driver
        .prepare(
          'INSERT INTO notes (id, created_at, updated_at) VALUES (?, ?, ?)',
        )
        .run('persisted-note', 1, 1);

      expect(() => openDatabase(driver, schema)).not.toThrow();
      expect(userVersion(driver)).toBe(1);
      expect(
        driver
          .prepare('SELECT id FROM notes WHERE id = ?')
          .get('persisted-note'),
      ).toBeDefined();
    } finally {
      driver.close();
    }
  });

  it('rejects a database newer than the latest known migration', () => {
    const driver = new NodeSqliteDriver(':memory:');
    try {
      driver.exec('PRAGMA user_version = 2');

      expect(() => openDatabase(driver, schema)).toThrow(
        'Database version 2 is newer than the latest supported version 1.',
      );
    } finally {
      driver.close();
    }
  });

  it('provides a fixture seam for future forward migrations', () => {
    const driver = new NodeSqliteDriver(':memory:');
    try {
      openDatabase(driver, schema, [
        {
          version: 2,
          up: (migrationDriver) => {
            migrationDriver.exec(
              'CREATE TABLE migration_fixture (value TEXT NOT NULL)',
            );
          },
        },
      ]);

      expect(userVersion(driver)).toBe(2);
      expect(
        driver
          .prepare(
            "SELECT name FROM sqlite_master WHERE name = 'migration_fixture'",
          )
          .get(),
      ).toBeDefined();
    } finally {
      driver.close();
    }
  });
});

function userVersion(driver: NodeSqliteDriver): number | undefined {
  return driver.prepare('PRAGMA user_version').get<{ user_version: number }>()
    ?.user_version;
}
