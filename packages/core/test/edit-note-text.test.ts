import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createNoteIdGenerator } from '../src/ids.js';
import { getText } from '../src/note-doc.js';
import { editNoteText, NoteStore, openDatabase } from '../src/index.js';
import type { Clock } from '../src/ids.js';
import { NodeSqliteDriver } from './support/node-sqlite-driver.js';

const schema = readFileSync(
  fileURLToPath(new URL('../schema.sql', import.meta.url)),
  'utf8',
);
const drivers: NodeSqliteDriver[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) {
    driver.close();
  }
});

describe('editNoteText', () => {
  it('does not append an update when the edit builder returns no edits', () => {
    const { driver, store } = createStore();
    const noteId = store.createNote('unchanged');
    const updateCount = countUpdates(driver, noteId);

    const result = editNoteText(store, noteId, () => [], { touch: true });

    expect(result).toEqual({ changed: false, update: new Uint8Array([0, 0]) });
    expect(countUpdates(driver, noteId)).toBe(updateCount);
    expect(getText(store.loadDoc(noteId))).toBe('unchanged');
  });

  it('applies edits using UTF-16 ranges without splitting surrogate pairs', () => {
    const { store } = createStore();
    const noteId = store.createNote('до 🐈 после');

    const result = editNoteText(
      store,
      noteId,
      (text) => {
        const from = text.indexOf('🐈');
        return [{ from, to: from + 2, insert: '🦊' }];
      },
      { touch: false },
    );

    expect(result.changed).toBe(true);
    expect(result.update.length).toBeGreaterThan(0);
    expect(getText(store.loadDoc(noteId))).toBe('до 🦊 после');
  });

  it('forwards touch to appendUpdate', () => {
    const { store } = createStore();
    const noteId = store.createNote('старое');
    const originalUpdatedAt = store.getNote(noteId)?.updatedAt;

    const replace = (value: string) =>
      editNoteText(
        store,
        noteId,
        (text) => [{ from: 0, to: text.length, insert: value }],
        { touch: false },
      );
    replace('без касания');
    expect(store.getNote(noteId)?.updatedAt).toBe(originalUpdatedAt);

    const previousUpdatedAt = store.getNote(noteId)?.updatedAt;
    editNoteText(
      store,
      noteId,
      (text) => [{ from: 0, to: text.length, insert: 'с касанием' }],
      { touch: true },
    );
    expect(store.getNote(noteId)?.updatedAt).toBeGreaterThan(
      previousUpdatedAt ?? 0,
    );
  });
});

function createStore(): {
  driver: NodeSqliteDriver;
  store: NoteStore;
} {
  const driver = new NodeSqliteDriver(':memory:');
  drivers.push(driver);
  openDatabase(driver, schema);
  const clock = new TestClock();
  const generateId = createNoteIdGenerator({
    clock,
    random: { fill: (bytes) => bytes.fill(4) },
  });
  return { driver, store: new NoteStore(driver, generateId, clock) };
}

function countUpdates(driver: NodeSqliteDriver, noteId: string): number {
  return (
    driver
      .prepare('SELECT count(*) AS count FROM note_updates WHERE note_id = ?')
      .get<{ count: number }>(noteId)?.count ?? 0
  );
}

class TestClock implements Clock {
  private value = 1_800_000_000_000;

  now(): number {
    this.value += 1;
    return this.value;
  }
}
