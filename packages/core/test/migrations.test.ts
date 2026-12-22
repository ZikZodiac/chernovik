import { describe, expect, it } from 'vitest';
import { LATEST_SCHEMA_VERSION, openDatabase } from '../src/db/migrations.js';
import { NoteStore } from '../src/store/note-store.js';
import { NodeSqliteDriver } from './support/node-sqlite-driver.js';
import { schemaSql, schemaV2Migration } from './support/sqlite-schema.js';

describe('SQLite migrations', () => {
  it('creates schema v1 and applies the v2 migration', () => {
    const driver = new NodeSqliteDriver(':memory:');
    try {
      openDatabase(driver, schemaSql, [schemaV2Migration]);

      expect(userVersion(driver)).toBe(LATEST_SCHEMA_VERSION);
      expect(
        driver
          .prepare('PRAGMA table_info(notes)')
          .all<{ name: string }>()
          .map(({ name }) => name),
      ).toContain('open_task_count');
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

  it('produces the same schema and list from fresh and pre-existing v1 databases', () => {
    const fresh = new NodeSqliteDriver(':memory:');
    const legacy = new NodeSqliteDriver(':memory:');
    try {
      openDatabase(fresh, schemaSql, [schemaV2Migration]);
      openDatabase(legacy, schemaSql);
      for (const driver of [fresh, legacy]) {
        driver
          .prepare(
            `INSERT INTO notes (
              id, title, title_key, excerpt, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run('same-note', 'Заметка', 'заметка', 'Фрагмент', 1, 2);
      }
      openDatabase(legacy, schemaSql, [schemaV2Migration]);

      const schemaObjects = (driver: NodeSqliteDriver) =>
        driver
          .prepare(
            `SELECT type, name, tbl_name, sql FROM sqlite_master
             WHERE name NOT LIKE 'sqlite_%'
             ORDER BY type, name`,
          )
          .all();
      expect(schemaObjects(legacy)).toEqual(schemaObjects(fresh));
      const clock = { now: () => 10 };
      expect(
        new NoteStore(fresh, () => 'unused', clock).listNotes().notes,
      ).toEqual(new NoteStore(legacy, () => 'unused', clock).listNotes().notes);
    } finally {
      fresh.close();
      legacy.close();
    }
  });

  it('can open an already migrated database again', () => {
    const driver = new NodeSqliteDriver(':memory:');
    try {
      openDatabase(driver, schemaSql, [schemaV2Migration]);
      driver
        .prepare(
          'INSERT INTO notes (id, created_at, updated_at) VALUES (?, ?, ?)',
        )
        .run('persisted-note', 1, 1);

      expect(() =>
        openDatabase(driver, schemaSql, [schemaV2Migration]),
      ).not.toThrow();
      expect(userVersion(driver)).toBe(LATEST_SCHEMA_VERSION);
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
      driver.exec('PRAGMA user_version = 3');

      expect(() =>
        openDatabase(driver, schemaSql, [schemaV2Migration]),
      ).toThrow(
        'Database version 3 is newer than the latest supported version 2.',
      );
    } finally {
      driver.close();
    }
  });

  it('provides a fixture seam for future forward migrations', () => {
    const driver = new NodeSqliteDriver(':memory:');
    try {
      openDatabase(driver, schemaSql, [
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
