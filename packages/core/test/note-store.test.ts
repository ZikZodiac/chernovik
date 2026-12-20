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

  it('updates all flags atomically without touching updated_at', () => {
    const { driver, store } = createStore();
    const firstId = store.createNote('Первая');
    const secondId = store.createNote('Вторая');
    const firstUpdatedAt = store.getNote(firstId)?.updatedAt;
    const secondUpdatedAt = store.getNote(secondId)?.updatedAt;

    store.setFlags([firstId, secondId, firstId], {
      pinned: true,
      favorite: true,
      archived: true,
    });

    expect(store.getNote(firstId)).toMatchObject({
      isPinned: true,
      isFavorite: true,
      isArchived: true,
      updatedAt: firstUpdatedAt,
    });
    expect(store.getNote(secondId)).toMatchObject({
      isPinned: true,
      isFavorite: true,
      isArchived: true,
      updatedAt: secondUpdatedAt,
    });
    expect(
      driver.prepare('SELECT updated_at FROM notes WHERE id = ?').get(firstId)
        ?.updated_at,
    ).toBe(firstUpdatedAt);
  });

  it('trashes and restores notes without changing their content timestamps', () => {
    const { store, clock } = createStore();
    const firstId = store.createNote('# #');
    const secondId = store.createNote('Вторая');
    const updatedAt = store.getNote(firstId)?.updatedAt;

    store.trashNotes([firstId, secondId]);
    const trashedAt = store.getNote(firstId)?.trashedAt;

    expect(trashedAt).toBe(clock.value);
    expect(store.getNote(secondId)?.trashedAt).toBe(trashedAt);
    expect(store.getNote(firstId)?.updatedAt).toBe(updatedAt);

    store.restoreNotes([firstId, firstId]);

    expect(store.getNote(firstId)?.trashedAt).toBeNull();
    expect(store.getNote(secondId)?.trashedAt).toBe(trashedAt);
    expect(store.getNote(firstId)?.updatedAt).toBe(updatedAt);
  });

  it('permanently deletes note data, FTS entries, and orphaned tags', () => {
    const { driver, store } = createStore();
    const id = store.createNote('Текст #проект/рабочий [[Цель]]');

    expect(
      driver
        .prepare('SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?')
        .all('проект'),
    ).toHaveLength(1);
    expect(store.deleteNotesPermanently([id, id])).toBe(1);
    expect(store.getNote(id)).toBeUndefined();
    expect(updateCount(driver, id)).toBe(0);
    expect(
      driver.prepare('SELECT count(*) AS count FROM note_links').get()?.count,
    ).toBe(0);
    expect(
      driver.prepare('SELECT count(*) AS count FROM note_tags').get()?.count,
    ).toBe(0);
    expect(
      driver.prepare('SELECT count(*) AS count FROM tags').get()?.count,
    ).toBe(0);
    expect(
      driver
        .prepare('SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?')
        .all('проект'),
    ).toHaveLength(0);
  });

  it('empties only the trash and reports how many notes were removed', () => {
    const { store } = createStore();
    const trashedOne = store.createNote('# Один\n\n#проект');
    const trashedTwo = store.createNote('# Два\n\n#личное');
    const active = store.createNote('# Три\n\n#активное');
    store.trashNotes([trashedOne, trashedTwo]);

    expect(store.emptyTrash()).toBe(2);
    expect(store.getNote(trashedOne)).toBeUndefined();
    expect(store.getNote(trashedTwo)).toBeUndefined();
    expect(store.getNote(active)).toBeDefined();
  });

  it('rolls back a batch flag change if any note does not exist', () => {
    const { store } = createStore();
    const id = store.createNote('Не менять');

    expect(() =>
      store.setFlags([id, 'missing'], {
        pinned: true,
        favorite: true,
        archived: true,
      }),
    ).toThrow('Note not found: missing');
    expect(store.getNote(id)).toMatchObject({
      isPinned: false,
      isFavorite: false,
      isArchived: false,
    });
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
