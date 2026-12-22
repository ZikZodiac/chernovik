import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { splitSchemaStatements } from '../src/index.js';

const schema = readFileSync(
  fileURLToPath(new URL('../schema.sql', import.meta.url)),
  'utf8',
);
const schemaV2 = readFileSync(
  fileURLToPath(new URL('../schema-v2.sql', import.meta.url)),
  'utf8',
);

function createDatabase(): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  for (const statement of splitSchemaStatements(schema)) {
    database.exec(statement);
  }
  return database;
}

describe('SQLite schema', () => {
  it('splits only at separator lines and keeps trigger statements intact', () => {
    const statements = splitSchemaStatements(schema);
    const triggers = statements.filter((statement) =>
      statement.startsWith('CREATE TRIGGER'),
    );

    expect(statements).toHaveLength(22);
    expect(triggers).toHaveLength(3);
    expect(triggers.map((statement) => statement.match(/;/gu)?.length)).toEqual(
      [2, 2, 3],
    );
  });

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
          'note_attachments',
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

  it('keeps the FTS index synchronized on note update and deletion', () => {
    const database = createDatabase();
    try {
      database
        .prepare(
          'INSERT INTO notes (id, created_at, updated_at, search_text) VALUES (?, ?, ?, ?)',
        )
        .run('fts-note', 1, 1, 'старое слово');

      const countMatches = (query: string) =>
        database
          .prepare(
            'SELECT count(*) AS count FROM notes_fts WHERE notes_fts MATCH ?',
          )
          .get(query)?.count ?? 0;

      expect(countMatches('старое')).toBe(1);

      database
        .prepare('UPDATE notes SET search_text = ? WHERE id = ?')
        .run('новое слово', 'fts-note');

      expect(countMatches('старое')).toBe(0);
      expect(countMatches('новое')).toBe(1);

      database.prepare('DELETE FROM notes WHERE id = ?').run('fts-note');
      expect(countMatches('новое')).toBe(0);
    } finally {
      database.close();
    }
  });

  it('searches folded title and tag projections and updates the title projection', () => {
    const database = createDatabase();
    try {
      database
        .prepare(
          `INSERT INTO notes (
            id, title, created_at, updated_at, search_title, search_text, search_tags
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('folded-search-note', 'Ёж', 1, 1, 'Еж', 'мой', 'елка');

      const countMatches = (query: string) =>
        database
          .prepare(
            'SELECT count(*) AS count FROM notes_fts WHERE notes_fts MATCH ?',
          )
          .get(query)?.count ?? 0;

      expect(countMatches('еж')).toBe(1);
      expect(countMatches('елка')).toBe(1);
      expect(countMatches('мои')).toBe(0);

      database
        .prepare('UPDATE notes SET search_title = ? WHERE id = ?')
        .run('другой', 'folded-search-note');

      expect(countMatches('еж')).toBe(0);
      expect(countMatches('другой')).toBe(1);
    } finally {
      database.close();
    }
  });

  it('measures raw FTS5 matching before search folding and safely quotes punctuation-only queries', () => {
    const database = createDatabase();
    try {
      const measurements = [
        { query: 'еж', text: 'Ёж', matches: false },
        { query: 'мои', text: 'мой', matches: false },
        { query: 'cafe', text: 'Café', matches: true },
        { query: 'ПРИВЕТ', text: 'привет', matches: true },
        { query: 'прив*', text: 'Привет', matches: true },
      ];

      for (const [index, measurement] of measurements.entries()) {
        database
          .prepare(
            'INSERT INTO notes (id, created_at, updated_at, search_text) VALUES (?, ?, ?, ?)',
          )
          .run(`note-${index}`, index, index, measurement.text);

        const rows = database
          .prepare('SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?')
          .all(measurement.query);
        expect(rows.length > 0, measurement.query).toBe(measurement.matches);
      }

      for (const [index, input] of ['"', '*', '-', ':', '('].entries()) {
        const escaped = `"${input.replaceAll('"', '""')}"`;
        expect(() =>
          database
            .prepare('SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?')
            .all(escaped),
        ).not.toThrow();
        expect(
          database
            .prepare('SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?')
            .all(escaped),
          `punctuation query ${index}`,
        ).toHaveLength(0);
      }
    } finally {
      database.close();
    }
  });

  it('finds a note by a parent segment in its full-path search tag', () => {
    const database = createDatabase();
    try {
      database
        .prepare(
          'INSERT INTO notes (id, created_at, updated_at, search_tags) VALUES (?, ?, ?, ?)',
        )
        .run('tagged-note', 1, 1, 'План/Работа');

      const rows = database
        .prepare('SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?')
        .all('план');

      expect(rows).toHaveLength(1);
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

  it('uses the title-key index for note resolution', () => {
    const database = createDatabase();
    try {
      const plan = database
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT id FROM notes
           WHERE title_key = ?
           ORDER BY created_at, id
           LIMIT 1`,
        )
        .all('черновик')
        .map((row) => row.detail);

      expect(plan.join('\n')).toContain('idx_notes_title_key');
    } finally {
      database.close();
    }
  });

  it('selects tag descendants without treating underscores as wildcards', () => {
    const database = createDatabase();
    try {
      database
        .prepare('INSERT INTO tags (tag_key, display_name) VALUES (?, ?)')
        .run('a_b', 'a_b');
      database
        .prepare('INSERT INTO tags (tag_key, display_name) VALUES (?, ?)')
        .run('a_b/child', 'a_b/child');
      database
        .prepare('INSERT INTO tags (tag_key, display_name) VALUES (?, ?)')
        .run('axb', 'axb');
      database
        .prepare('INSERT INTO tags (tag_key, display_name) VALUES (?, ?)')
        .run('a/b', 'a/b');

      const rows = database
        .prepare(
          `SELECT tag_key FROM tags
           WHERE tag_key = ?1
              OR (tag_key >= ?1 || '/' AND tag_key < ?1 || '0')
           ORDER BY tag_key`,
        )
        .all('a_b')
        .map((row) => row.tag_key);

      expect(rows).toEqual(['a_b', 'a_b/child']);
      expect(rows).not.toContain('axb');
    } finally {
      database.close();
    }
  });

  it('enforces tag color and attachment hash formats', () => {
    const database = createDatabase();
    try {
      database
        .prepare(
          'INSERT INTO tags (tag_key, display_name, color) VALUES (?, ?, ?)',
        )
        .run('valid', 'valid', '#aB09Ff');

      expect(() =>
        database
          .prepare(
            'INSERT INTO tags (tag_key, display_name, color) VALUES (?, ?, ?)',
          )
          .run('invalid', 'invalid', '#fff'),
      ).toThrow(/CHECK constraint failed/);

      expect(() =>
        database
          .prepare(
            'INSERT INTO attachments (id, relative_path, mime_type, byte_size, created_at) VALUES (?, ?, ?, ?, ?)',
          )
          .run('not-a-hash', 'files/a', 'image/png', 1, 1),
      ).toThrow(/CHECK constraint failed/);
    } finally {
      database.close();
    }
  });

  it('cascades note-attachment links without deleting shared attachments', () => {
    const database = createDatabase();
    try {
      database
        .prepare(
          'INSERT INTO notes (id, created_at, updated_at) VALUES (?, ?, ?)',
        )
        .run('note-one', 1, 1);
      database
        .prepare(
          'INSERT INTO notes (id, created_at, updated_at) VALUES (?, ?, ?)',
        )
        .run('note-two', 2, 2);
      database
        .prepare(
          'INSERT INTO attachments (id, relative_path, mime_type, byte_size, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run('a'.repeat(64), 'files/content-hash', 'image/png', 10, 1);
      database
        .prepare(
          'INSERT INTO note_attachments (note_id, attachment_id) VALUES (?, ?)',
        )
        .run('note-one', 'a'.repeat(64));
      database
        .prepare(
          'INSERT INTO note_attachments (note_id, attachment_id) VALUES (?, ?)',
        )
        .run('note-two', 'a'.repeat(64));

      database.prepare('DELETE FROM notes WHERE id = ?').run('note-one');

      expect(
        database.prepare('SELECT count(*) AS count FROM note_attachments').get()
          ?.count,
      ).toBe(1);
      expect(
        database.prepare('SELECT count(*) AS count FROM attachments').get()
          ?.count,
      ).toBe(1);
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

  it('uses the task index and note_tags primary-key index for navigation filters', () => {
    const database = createDatabase();
    try {
      for (const statement of splitSchemaStatements(schemaV2)) {
        database.exec(statement);
      }
      const taskPlan = database
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT id FROM notes
           WHERE trashed_at IS NULL AND is_archived = 0 AND open_task_count > 0
           ORDER BY is_pinned DESC, updated_at DESC, fts_id DESC
           LIMIT 50`,
        )
        .all()
        .map((row) => row.detail);
      const untaggedPlan = database
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT n.id FROM notes AS n
           WHERE n.trashed_at IS NULL AND n.is_archived = 0
             AND NOT EXISTS (
               SELECT 1 FROM note_tags AS nt WHERE nt.note_id = n.id
             )`,
        )
        .all()
        .map((row) => row.detail);

      expect(taskPlan.join('\n')).toContain('idx_notes_active_tasks');
      expect(untaggedPlan.join('\n')).toContain('sqlite_autoindex_note_tags_1');
    } finally {
      database.close();
    }
  });
});
