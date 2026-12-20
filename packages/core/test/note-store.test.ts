import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import { createNoteIdGenerator } from '../src/ids.js';
import { openDatabase } from '../src/db/migrations.js';
import { getText } from '../src/note-doc.js';
import { NoteStore } from '../src/store/note-store.js';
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

describe('NoteStore core operations', () => {
  it('creates an empty note and loads its persisted Yjs document', () => {
    const { driver, store } = createStore();
    const id = store.createNote();

    expect(store.getNote(id)).toMatchObject({
      id,
      title: '',
      titleKey: '',
      excerpt: '',
    });
    expect(getText(store.loadDoc(id))).toBe('');
    expect(
      driver
        .prepare('SELECT count(*) AS count FROM note_updates WHERE note_id = ?')
        .get(id)?.count,
    ).toBe(1);
  });

  it('extracts metadata from initial text and restores text from the update journal', () => {
    const { store } = createStore();
    const id = store.createNote('# Привет\n\nТекст #Работа/дом [[Друг]]');

    expect(store.getNote(id)).toMatchObject({
      title: 'Привет',
      titleKey: 'привет',
      excerpt: 'Текст #Работа/дом [[Друг]]',
    });
    expect(getText(store.loadDoc(id))).toBe(
      '# Привет\n\nТекст #Работа/дом [[Друг]]',
    );
  });

  it('appends a text change once and preserves metadata for a duplicate update', () => {
    const { driver, store, clock } = createStore();
    const id = store.createNote('# Заголовок\n\nСтарый текст');
    const noteDoc = store.loadDoc(id);
    noteDoc
      .getText('content')
      .insert(noteDoc.getText('content').length, ' новый');
    const update = Y.encodeStateAsUpdate(noteDoc);
    const createdAt = store.getNote(id)?.createdAt;

    expect(store.appendUpdate(id, update)).toEqual({
      changed: true,
      textChanged: true,
    });
    const updatedNote = store.getNote(id);
    const journalCount = updateCount(driver, id);
    const metadata = driver
      .prepare('SELECT title, search_text, updated_at FROM notes WHERE id = ?')
      .get(id);

    expect(store.appendUpdate(id, update)).toEqual({
      changed: false,
      textChanged: false,
    });
    expect(updateCount(driver, id)).toBe(journalCount);
    expect(
      driver
        .prepare(
          'SELECT title, search_text, updated_at FROM notes WHERE id = ?',
        )
        .get(id),
    ).toEqual(metadata);
    expect(updatedNote?.updatedAt).toBeGreaterThan(createdAt ?? 0);
    expect(clock.value).toBe(updatedNote?.updatedAt);
    expect(getText(store.loadDoc(id))).toBe(
      '# Заголовок\n\nСтарый текст новый',
    );
  });

  it('does not touch updated_at when touch is false', () => {
    const { driver, store } = createStore();
    const id = store.createNote('Первый текст');
    const initialUpdatedAt = store.getNote(id)?.updatedAt;
    const noteDoc = store.loadDoc(id);
    noteDoc.getText('content').insert(noteDoc.getText('content').length, '!');

    store.appendUpdate(id, Y.encodeStateAsUpdate(noteDoc), { touch: false });

    expect(store.getNote(id)?.updatedAt).toBe(initialUpdatedAt);
    expect(
      driver.prepare('SELECT search_text FROM notes WHERE id = ?').get(id)
        ?.search_text,
    ).toBe('Первый текст!');
  });

  it('compacts the update journal without changing text or updated_at', () => {
    const { driver, store } = createStore();
    const id = store.createNote('исходный текст');
    const before = store.loadDoc(id);
    before.getText('content').insert(before.getText('content').length, '!');
    store.appendUpdate(id, Y.encodeStateAsUpdate(before));
    const updatedAt = store.getNote(id)?.updatedAt;
    const expectedText = getText(store.loadDoc(id));

    store.compactNote(id);

    expect(updateCount(driver, id)).toBe(1);
    expect(getText(store.loadDoc(id))).toBe(expectedText);
    expect(store.getNote(id)?.updatedAt).toBe(updatedAt);
  });

  it('keeps pending Yjs updates in the journal until their dependencies arrive', () => {
    const { driver, store } = createStore();
    const id = store.createNote();
    const source = new Y.Doc({ guid: id });
    const initialVector = Y.encodeStateVector(source);
    source.getText('content').insert(0, 'a');
    const firstUpdate = Y.encodeStateAsUpdate(source, initialVector);
    const vectorAfterFirst = Y.encodeStateVector(source);
    source.getText('content').insert(1, 'b');
    const secondUpdate = Y.encodeStateAsUpdate(source, vectorAfterFirst);

    store.appendUpdate(id, secondUpdate);
    expect(getText(store.loadDoc(id))).toBe('');
    expect(() => store.compactNote(id)).toThrow(
      'Cannot compact a note with pending Yjs updates',
    );
    expect(updateCount(driver, id)).toBe(2);

    store.appendUpdate(id, firstUpdate);
    expect(getText(store.loadDoc(id))).toBe('ab');
  });

  it('throws an explicit error when reading or updating a missing note', () => {
    const { store } = createStore();

    expect(() => store.loadDoc('missing')).toThrow('Note not found: missing');
    expect(() => store.appendUpdate('missing', new Uint8Array())).toThrow(
      'Note not found: missing',
    );
  });
});

function createStore(): {
  driver: NodeSqliteDriver;
  store: NoteStore;
  clock: TestClock;
} {
  const driver = new NodeSqliteDriver(':memory:');
  drivers.push(driver);
  openDatabase(driver, schema);
  const clock = new TestClock();
  const generateId = createNoteIdGenerator({
    clock,
    random: { fill: (bytes) => bytes.fill(1) },
  });
  return {
    driver,
    store: new NoteStore(driver, generateId, clock),
    clock,
  };
}

class TestClock implements Clock {
  value = 1_800_000_000_000;

  now(): number {
    this.value += 1;
    return this.value;
  }
}

function updateCount(driver: NodeSqliteDriver, id: string): number {
  return (
    driver
      .prepare('SELECT count(*) AS count FROM note_updates WHERE note_id = ?')
      .get<{ count: number }>(id)?.count ?? 0
  );
}
