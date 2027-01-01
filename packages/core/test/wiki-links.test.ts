import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import { createNoteIdGenerator } from '../src/ids.js';
import { getText } from '../src/note-doc.js';
import { NoteStore, openDatabase } from '../src/index.js';
import type { Clock } from '../src/ids.js';
import type {
  SqlDriver,
  SqlRunResult,
  SqlStatement,
} from '../src/db/sql-driver.js';
import { NodeSqliteDriver } from './support/node-sqlite-driver.js';
import { schemaSql, schemaV2Migration } from './support/sqlite-schema.js';
const drivers: NodeSqliteDriver[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) {
    driver.close();
  }
});

describe('NoteStore wiki links', () => {
  it('resolves case-insensitively with whitespace folding and NFC normalization', () => {
    const { store } = createStore();
    const cafe = store.createNote('# Cafe\u0301 Ёж');
    const hedgehog = store.createNote('# Ёж');
    const source = store.createNote(
      '[[CAFÉ   ёж]] [[ЁЖ]] [[Ёж]] [[не найдено]]',
    );

    expect(store.resolveLink('Cafe\u0301   ЁЖ')).toMatchObject({
      targetKey: 'café ёж',
      status: 'resolved',
      noteId: cafe,
      ambiguous: false,
    });
    expect(store.resolveLinks(source)).toEqual([
      expect.objectContaining({ noteId: cafe, status: 'resolved' }),
      expect.objectContaining({ noteId: hedgehog, status: 'resolved' }),
      expect.objectContaining({ noteId: hedgehog, status: 'resolved' }),
      expect.objectContaining({
        targetKey: 'не найдено',
        status: 'unresolved',
        ambiguous: false,
      }),
    ]);
    expect(store.resolveLink(' \t ')).toEqual({
      targetKey: '',
      status: 'unresolved',
      ambiguous: false,
    });
  });

  it('chooses the earliest non-trashed duplicate by created_at and then id', () => {
    const { driver, store } = createStore();
    const ids = Array.from({ length: 3 }, () => store.createNote('# Дубль'));
    const setCreatedAt = driver.prepare(
      'UPDATE notes SET created_at = ? WHERE id = ?',
    );
    setCreatedAt.run(5, ids[0]);
    setCreatedAt.run(5, ids[1]);
    setCreatedAt.run(1, ids[2]);

    expect(store.resolveLink('дубль')).toMatchObject({
      noteId: ids[2],
      ambiguous: true,
    });

    store.trashNotes([ids[2]!]);
    const tiedWinner = [ids[0]!, ids[1]!].sort()[0];
    expect(store.resolveLink('дубль')).toMatchObject({
      noteId: tiedWinner,
      ambiguous: true,
    });

    store.trashNotes([tiedWinner!]);
    expect(store.resolveLink('дубль')).toMatchObject({
      noteId: tiedWinner === ids[0] ? ids[1] : ids[0],
      ambiguous: false,
    });
  });

  it('lists unresolved note-target pairs and treats trashed targets as unresolved', () => {
    const { store } = createStore();
    const target = store.createNote('# Цель');
    const source = store.createNote('[[Цель]] [[Отсутствует]]');

    expect(store.getUnresolvedLinks()).toEqual([
      { noteId: source, targetKey: 'отсутствует' },
    ]);

    store.trashNotes([target]);

    expect(store.getUnresolvedLinks()).toEqual([
      { noteId: source, targetKey: 'отсутствует' },
      { noteId: source, targetKey: 'цель' },
    ]);
  });

  it('returns a context per backlink occurrence and preserves archive/trash status', () => {
    const { store } = createStore();
    const target = store.createNote('# Цель\n\n[[цель]]');
    const source = store.createNote(
      '[[Цель]] начало **выделено** середина [[цель]] конец',
    );
    const archived = store.createNote('архивная [[Цель]]');
    const trashed = store.createNote('в корзине [[Цель]]');
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.trashNotes([trashed]);

    const backlinks = store.getBacklinks(target);
    const sourceLinks = backlinks.filter((link) => link.id === source);

    expect(sourceLinks).toHaveLength(2);
    expect(sourceLinks[0]?.context).toContain('выделено');
    expect(sourceLinks[0]?.context).not.toContain('**');
    expect(sourceLinks[0]?.context).not.toContain('[[');
    expect(sourceLinks[0]?.context.startsWith('Цель')).toBe(true);
    expect(sourceLinks[1]?.context.endsWith('конец')).toBe(true);
    expect(backlinks.some((link) => link.id === target)).toBe(false);
    expect(backlinks.find((link) => link.id === archived)).toMatchObject({
      isArchived: true,
      trashedAt: null,
    });
    expect(
      backlinks.find((link) => link.id === trashed)?.trashedAt,
    ).not.toBeNull();
  });

  it('plans and propagates title changes to all link occurrences without touching notes', () => {
    const { driver, store } = createStore();
    const target = store.createNote(
      '# Старый заголовок\n\n[[Старый заголовок]]',
    );
    const source = store.createNote(
      'до [[   Старый   заголовок   ]] и [[старый заголовок]] после',
    );
    const archived = store.createNote('# Архивная\n\n[[Старый заголовок]]');
    const trashed = store.createNote('# Корзина\n\n[[старый заголовок]]');
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.trashNotes([trashed]);
    replaceNoteText(store, target, '# Новый заголовок\n\n[[Старый заголовок]]');

    const beforeUpdates = getUpdateRows(driver);
    const beforeUpdatedAt = new Map(
      [target, source, archived, trashed].map((id) => [
        id,
        store.getNote(id)?.updatedAt,
      ]),
    );
    expect(
      store.planPropagateTitleChange({
        noteId: target,
        oldTitle: 'Старый заголовок',
        newTitle: 'Новый заголовок',
      }),
    ).toEqual({ affectedNoteCount: 4, affectedLinkCount: 5 });
    expect(getUpdateRows(driver)).toEqual(beforeUpdates);

    const result = store.propagateTitleChange({
      noteId: target,
      oldTitle: 'Старый заголовок',
      newTitle: 'Новый заголовок',
    });

    expect(result.affectedNoteIds).toEqual(
      [target, source, archived, trashed].sort(),
    );
    expect(getText(store.loadDoc(target))).toBe(
      '# Новый заголовок\n\n[[Новый заголовок]]',
    );
    expect(getText(store.loadDoc(source))).toBe(
      'до [[   Новый заголовок   ]] и [[Новый заголовок]] после',
    );
    for (const id of [target, source, archived, trashed]) {
      expect(store.getNote(id)?.updatedAt).toBe(beforeUpdatedAt.get(id));
    }
    expect(
      store.propagateTitleChange({
        noteId: target,
        oldTitle: 'Старый заголовок',
        newTitle: 'Новый заголовок',
      }),
    ).toEqual({ affectedNoteIds: [] });
  });

  it('propagates title changes when the first line has no heading marker', () => {
    const { store } = createStore();
    const target = store.createNote('Старое имя\nСодержимое');
    const source = store.createNote('Ссылка: [[Старое имя]]');
    replaceNoteText(store, target, 'Новое имя\nСодержимое');

    expect(store.getNote(target)?.title).toBe('Новое имя');
    expect(
      store.propagateTitleChange({
        noteId: target,
        oldTitle: 'Старое имя',
        newTitle: 'Новое имя',
      }),
    ).toEqual({ affectedNoteIds: [source] });
    expect(getText(store.loadDoc(source))).toBe('Ссылка: [[Новое имя]]');
    expect(getText(store.loadDoc(target))).toBe('Новое имя\nСодержимое');
  });

  it('does not rewrite wiki links inside code or protected Markdown nodes', () => {
    const { store } = createStore();
    const target = store.createNote('# Old');
    const source = store.createNote(
      '# Source\n\n[[Old]] `[[Old]]`\n\n```md\n[[Old]]\n```\n\n[link](https://x.test/[[Old]])',
    );
    replaceNoteText(store, target, '# New');

    store.propagateTitleChange({
      noteId: target,
      oldTitle: 'Old',
      newTitle: 'New',
    });

    expect(getText(store.loadDoc(source))).toBe(
      '# Source\n\n[[New]] `[[Old]]`\n\n```md\n[[Old]]\n```\n\n[link](https://x.test/[[Old]])',
    );
  });

  it.each([
    ['bracketed title', '[x] Купить молоко'],
    ['closing bracket', 'a]b'],
    ['LF line break', 'line one\nline two'],
    ['CR line break', 'line one\rline two'],
    ['513 Unicode code points', '😀'.repeat(513)],
  ])('does not propagate an invalid target: %s', (_description, newTitle) => {
    const { driver, store } = createStore();
    const target = store.createNote('# Old');
    store.createNote('# Old');
    const source = store.createNote('# Source\n\n[[Old]]');
    replaceNoteText(store, target, '# New');
    const beforeUpdates = getUpdateRows(driver);
    const input = { noteId: target, oldTitle: 'Old', newTitle };

    expect(store.planPropagateTitleChange(input)).toEqual({
      affectedNoteCount: 0,
      affectedLinkCount: 0,
      warning: 'invalid_target',
    });
    expect(getUpdateRows(driver)).toEqual(beforeUpdates);
    expect(store.propagateTitleChange(input)).toEqual({
      affectedNoteIds: [],
      warning: 'invalid_target',
    });
    expect(getUpdateRows(driver)).toEqual(beforeUpdates);
    expect(getText(store.loadDoc(source))).toBe('# Source\n\n[[Old]]');
  });

  it('accepts 512 code points and titles containing pipe and hash', () => {
    const { store } = createStore();
    const target = store.createNote('# Old');
    const source = store.createNote('# Source\n\n[[Old]]');
    replaceNoteText(store, target, '# New');
    const boundaryTitle = 'a'.repeat(512);
    const boundaryInput = {
      noteId: target,
      oldTitle: 'Old',
      newTitle: boundaryTitle,
    };

    expect(store.planPropagateTitleChange(boundaryInput)).toEqual({
      affectedNoteCount: 1,
      affectedLinkCount: 1,
    });
    expect(store.propagateTitleChange(boundaryInput)).toEqual({
      affectedNoteIds: [source],
    });
    expect(store.resolveLinks(source)).toEqual([
      expect.objectContaining({ target: boundaryTitle }),
    ]);

    const secondTarget = store.createNote('# Old section');
    const secondSource = store.createNote(
      '# Another source\n\n[[Old section]]',
    );
    replaceNoteText(store, secondTarget, '# Changed');
    const ordinaryTitle = 'New | section #anchor';
    expect(
      store.propagateTitleChange({
        noteId: secondTarget,
        oldTitle: 'Old section',
        newTitle: ordinaryTitle,
      }),
    ).toEqual({ affectedNoteIds: [secondSource] });
    expect(getText(store.loadDoc(secondSource))).toBe(
      `# Another source\n\n[[${ordinaryTitle}]]`,
    );
  });

  it('returns an ambiguous warning for old or new active title collisions', () => {
    const { store } = createStore();
    const target = store.createNote('# Old');
    const oldCollision = store.createNote('# Old');
    const source = store.createNote('# Source\n\n[[Old]]');
    replaceNoteText(store, target, '# New');

    const oldCollisionResult = store.propagateTitleChange({
      noteId: target,
      oldTitle: 'Old',
      newTitle: 'New',
    });
    expect(oldCollisionResult).toEqual({
      affectedNoteIds: [],
      warning: 'ambiguous',
    });
    expect(getText(store.loadDoc(source))).toBe('# Source\n\n[[Old]]');

    store.trashNotes([oldCollision]);
    const plan = store.planPropagateTitleChange({
      noteId: target,
      oldTitle: 'Old',
      newTitle: 'New',
    });
    expect(plan).toMatchObject({ affectedLinkCount: 1 });
    expect(plan).not.toHaveProperty('warning');
    const newCollision = store.createNote('# New');
    store.setFlags([newCollision], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    expect(
      store.planPropagateTitleChange({
        noteId: target,
        oldTitle: 'Old',
        newTitle: 'New',
      }),
    ).toEqual({
      affectedNoteCount: 0,
      affectedLinkCount: 0,
      warning: 'ambiguous',
    });
  });

  it('does not propagate automatically from appendUpdate and treats empty/equal keys as no-op', () => {
    const { store } = createStore();
    const target = store.createNote('# Old');
    const source = store.createNote('[[Old]]');
    replaceNoteText(store, target, '# New');

    expect(getText(store.loadDoc(source))).toBe('[[Old]]');
    expect(
      store.propagateTitleChange({
        noteId: target,
        oldTitle: 'Old',
        newTitle: ' old ',
      }),
    ).toEqual({ affectedNoteIds: [] });
    expect(
      store.propagateTitleChange({
        noteId: target,
        oldTitle: 'Old',
        newTitle: ' \t ',
      }),
    ).toEqual({ affectedNoteIds: [] });
    expect(getText(store.loadDoc(source))).toBe('[[Old]]');
  });

  it('rolls back all propagated links and derived rows when a middle update fails', () => {
    const { driver, store, clock } = createStore();
    const target = store.createNote('# Old');
    const sources = Array.from({ length: 3 }, (_, index) =>
      store.createNote(`# Source ${index}\n\n[[Old]]`),
    );
    replaceNoteText(store, target, '# New');
    const before = snapshotDatabase(driver);
    const failingDriver = new FailOnSecondNoteUpdateDriver(driver);
    const failingStore = new NoteStore(failingDriver, () => 'unused', clock);

    expect(() =>
      failingStore.propagateTitleChange({
        noteId: target,
        oldTitle: 'Old',
        newTitle: 'New',
      }),
    ).toThrow('Injected failure on second wiki-link update');
    expect(failingDriver.noteUpdateInsertCount).toBe(2);
    expect(snapshotDatabase(driver)).toEqual(before);
    expect(sources.map((id) => getText(failingStore.loadDoc(id)))).toEqual([
      '# Source 0\n\n[[Old]]',
      '# Source 1\n\n[[Old]]',
      '# Source 2\n\n[[Old]]',
    ]);
    expect(() =>
      driver.exec(
        "INSERT INTO notes_fts(notes_fts, rank) VALUES ('integrity-check', 1)",
      ),
    ).not.toThrow();
  });
});

function createStore(): {
  driver: NodeSqliteDriver;
  store: NoteStore;
  clock: TestClock;
} {
  const driver = new NodeSqliteDriver(':memory:');
  drivers.push(driver);
  openDatabase(driver, schemaSql, [schemaV2Migration]);
  const clock = new TestClock();
  const generateId = createNoteIdGenerator({
    clock,
    random: { fill: (bytes) => bytes.fill(6) },
  });
  return { driver, store: new NoteStore(driver, generateId, clock), clock };
}

function replaceNoteText(
  store: NoteStore,
  noteId: string,
  replacement: string,
): void {
  const doc = store.loadDoc(noteId);
  const content = doc.getText('content');
  content.delete(0, content.length);
  content.insert(0, replacement);
  store.appendUpdate(noteId, Y.encodeStateAsUpdate(doc));
}

function getUpdateRows(driver: NodeSqliteDriver): Record<string, unknown>[] {
  return driver
    .prepare(
      'SELECT note_id, sequence, update_blob FROM note_updates ORDER BY note_id, sequence',
    )
    .all();
}

function snapshotDatabase(
  driver: NodeSqliteDriver,
): Record<string, Record<string, unknown>[]> {
  return {
    notes: driver
      .prepare(
        'SELECT id, title, title_key, updated_at, search_text FROM notes ORDER BY id',
      )
      .all(),
    updates: getUpdateRows(driver),
    links: driver
      .prepare(
        'SELECT source_note_id, target_key FROM note_links ORDER BY source_note_id, target_key',
      )
      .all(),
    fts: driver
      .prepare(
        'SELECT rowid, search_title, search_text, search_tags FROM notes_fts ORDER BY rowid',
      )
      .all(),
  };
}

class TestClock implements Clock {
  private value = 1_800_000_000_000;

  now(): number {
    this.value += 1;
    return this.value;
  }
}

class FailOnSecondNoteUpdateDriver implements SqlDriver {
  noteUpdateInsertCount = 0;

  constructor(private readonly driver: SqlDriver) {}

  exec(sql: string): void {
    this.driver.exec(sql);
  }

  prepare(sql: string): SqlStatement {
    const statement = this.driver.prepare(sql);
    return {
      run: (...parameters): SqlRunResult => {
        if (/^\s*INSERT INTO note_updates\b/iu.test(sql)) {
          this.noteUpdateInsertCount += 1;
          if (this.noteUpdateInsertCount === 2) {
            throw new Error('Injected failure on second wiki-link update');
          }
        }
        return statement.run(...parameters);
      },
      get: (...parameters) => statement.get(...parameters),
      all: (...parameters) => statement.all(...parameters),
    };
  }

  transaction<Result>(operation: () => Result): Result {
    return this.driver.transaction(operation);
  }

  close(): void {
    this.driver.close();
  }
}
