import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

const schema = readFileSync(
  fileURLToPath(new URL('../schema.sql', import.meta.url)),
  'utf8',
);

function createDatabase(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  database.exec(schema);
  return database;
}

describe('SQLite schema', () => {
  it('creates all required tables and enables FTS5', () => {
    const database = createDatabase();
    try {
      const tables = database
        .prepare(
          "SELECT name FROM sqlite_master WHERE type IN ('table', 'view')",
        )
        .all()
        .map((row) => row.name);

      expect(tables).toEqual(
        expect.arrayContaining([
          'notes',
          'note_updates',
          'tags',
          'note_tags',
          'note_links',
          'attachments',
          'settings',
          'notes_fts',
        ]),
      );
      expect(
        database
          .prepare("SELECT sql FROM sqlite_master WHERE name = 'notes_fts'")
          .get()?.sql,
      ).toContain('fts5');
      expect(database.prepare('PRAGMA user_version').get()?.user_version).toBe(
        1,
      );
    } finally {
      database.close();
    }
  });

  it('finds a case-insensitive Cyrillic prefix in indexed note text', () => {
    const database = createDatabase();
    try {
      database
        .prepare(
          `INSERT INTO notes (
            id, title, title_key, created_at, updated_at, search_text
          ) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          '018f0000-0000-7000-8000-000000000001',
          'Покупки',
          'покупки',
          1,
          1,
          'Молоко и хлеб',
        );

      const rows = database
        .prepare(
          'SELECT notes.id FROM notes_fts JOIN notes ON notes.fts_id = notes_fts.rowid WHERE notes_fts MATCH ?',
        )
        .all('"МОЛО"*');

      expect(rows).toHaveLength(1);
      expect(rows[0]?.id).toBe('018f0000-0000-7000-8000-000000000001');
    } finally {
      database.close();
    }
  });

  it('enforces foreign keys and cascades note deletion', () => {
    const database = createDatabase();
    try {
      database
        .prepare(
          'INSERT INTO notes (id, created_at, updated_at) VALUES (?, ?, ?)',
        )
        .run('018f0000-0000-7000-8000-000000000001', 1, 1);
      database
        .prepare(
          'INSERT INTO note_updates (note_id, sequence, update_blob, created_at) VALUES (?, ?, ?, ?)',
        )
        .run('018f0000-0000-7000-8000-000000000001', 1, Uint8Array.of(1), 1);

      expect(() =>
        database
          .prepare(
            'INSERT INTO note_updates (note_id, sequence, update_blob, created_at) VALUES (?, ?, ?, ?)',
          )
          .run('missing-note', 1, Uint8Array.of(1), 1),
      ).toThrow(/FOREIGN KEY constraint failed/);

      database
        .prepare('DELETE FROM notes WHERE id = ?')
        .run('018f0000-0000-7000-8000-000000000001');
      expect(
        database.prepare('SELECT count(*) AS count FROM note_updates').get()
          ?.count,
      ).toBe(0);
    } finally {
      database.close();
    }
  });

  it('uses the tag and backlink indexes for their primary lookups', () => {
    const database = createDatabase();
    try {
      const tagPlan = database
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT n.id
           FROM note_tags nt
           JOIN notes n ON n.id = nt.note_id
           WHERE nt.tag_key = ? AND n.trashed_at IS NULL
           ORDER BY n.is_pinned DESC, n.updated_at DESC`,
        )
        .all('работа')
        .map((row) => row.detail);
      const backlinkPlan = database
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT n.id
           FROM note_links nl
           JOIN notes n ON n.id = nl.source_note_id
           WHERE nl.target_key = ? AND n.trashed_at IS NULL`,
        )
        .all('черновик')
        .map((row) => row.detail);

      expect(tagPlan.join('\n')).toContain('idx_note_tags_tag_note');
      expect(backlinkPlan.join('\n')).toContain('idx_note_links_target_source');
    } finally {
      database.close();
    }
  });
});
