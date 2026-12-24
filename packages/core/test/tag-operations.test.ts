import { afterEach, describe, expect, it } from 'vitest';
import { createNoteIdGenerator } from '../src/ids.js';
import { getText } from '../src/note-doc.js';
import {
  NoteStore,
  openDatabase,
  planTagOperation,
  TagOperationError,
} from '../src/index.js';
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

describe('NoteStore tag operations', () => {
  it('finds exact and descendant tags in archived and trashed notes', () => {
    const { store } = createStore();
    const root = store.createNote('#Topic');
    const child = store.createNote('#topic/child');
    const similar = store.createNote('#topic-two');
    store.setFlags([child], { pinned: false, favorite: false, archived: true });
    store.trashNotes([root]);

    expect(
      store.findNoteIdsByTag('#TOPIC', { includeDescendants: false }),
    ).toEqual([root]);
    expect(
      store.findNoteIdsByTag('Topic', { includeDescendants: true }),
    ).toEqual([child, root].sort());
    expect(
      store.findNoteIdsByTag('topic', { includeDescendants: true }),
    ).not.toContain(similar);
    const updatedAt = store.getNote(child)?.updatedAt;
    expect(store.renameTag('topic', 'renamed').affectedNoteIds).toEqual(
      [child, root].sort(),
    );
    expect(store.getNote(child)?.updatedAt).toBe(updatedAt);
  });

  it('assigns to text using existing line endings and skips unaddable notes', () => {
    const { store } = createStore();
    const plain = store.createNote('Обычный текст\r\n');
    const tagsOnly = store.createNote('#старый #другой\r\n');
    const code = store.createNote('```md\nвнутри кода');
    const archived = store.createNote('Архив');
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    const originalUpdatedAt = store.getNote(plain)?.updatedAt;

    const result = store.assignTag([plain, tagsOnly, code, archived], '#новый');

    expect(result.affectedNoteIds).toEqual([plain, tagsOnly, archived]);
    expect(result.skipped).toEqual([{ noteId: code, reason: 'NOT_ADDABLE' }]);
    expect(getText(store.loadDoc(plain))).toBe('Обычный текст\r\n\r\n#новый');
    expect(getText(store.loadDoc(tagsOnly))).toBe('#старый #другой #новый\r\n');
    expect(getText(store.loadDoc(archived))).toBe('Архив\n\n#новый');
    expect(store.getNote(plain)?.updatedAt).toBeGreaterThan(
      originalUpdatedAt ?? 0,
    );
  });

  it('preserves existing blank lines and appends to empty notes', () => {
    const { store } = createStore();
    const blankSeparated = store.createNote('Текст\n\n');
    const empty = store.createNote();

    store.assignTag([blankSeparated, empty], 'метка');

    expect(getText(store.loadDoc(blankSeparated))).toBe('Текст\n\n#метка');
    expect(getText(store.loadDoc(empty))).toBe('#метка');
  });

  it('plans edits without changing notes or the update journal', () => {
    const { driver, store } = createStore();
    const first = store.createNote('#a #a/b');
    const second = store.createNote('текст без тегов');
    const code = store.createNote('```md\nвнутри');
    const beforeUpdates = getUpdateRows(driver);

    expect(
      planTagOperation(store, { type: 'rename', from: 'a', to: 'x' }),
    ).toEqual({
      affectedNoteIds: [first],
      editCount: 2,
      skipped: [],
    });
    expect(
      planTagOperation(store, { type: 'assign', noteIds: [code], tag: 'x' }),
    ).toEqual({
      affectedNoteIds: [],
      editCount: 0,
      skipped: [{ noteId: code, reason: 'NOT_ADDABLE' }],
    });
    expect(getUpdateRows(driver)).toEqual(beforeUpdates);
    expect(getText(store.loadDoc(first))).toBe('#a #a/b');
    expect(store.getNote(second)?.id).toBe(second);
  });

  it('previews tag operations without database or Yjs side effects', () => {
    const { driver, store } = createStore();
    const source = store.createNote('#old #old/child');
    store.createNote('#target');
    const unaddable = store.createNote('```md\nnot addable');
    const before = snapshotDatabase(driver);

    expect(
      store.previewTagOperation({
        type: 'rename',
        from: 'old',
        to: 'target',
      }),
    ).toEqual({
      affectedNoteCount: 1,
      skippedCount: 0,
      collision: true,
      collisionTarget: { key: 'target', displayName: 'target' },
      descendantCount: 0,
    });
    expect(
      store.previewTagOperation({
        type: 'assign',
        noteIds: [source, unaddable],
        tag: 'new',
      }),
    ).toMatchObject({ affectedNoteCount: 1, skippedCount: 1 });
    expect(
      store.previewTagOperation({ type: 'delete', tag: 'old' }),
    ).toMatchObject({
      affectedNoteCount: 1,
      collision: false,
      descendantCount: 1,
    });
    expect(snapshotDatabase(driver)).toEqual(before);
  });

  it('renames every parsed occurrence and preserves nested suffix spelling', () => {
    const { store } = createStore();
    const id = store.createNote(
      '#a #A/B/C #a #abc\n\n`#a` https://example.test/#a',
    );
    const updatedAt = store.getNote(id)?.updatedAt;

    const result = store.renameTag('a', 'X');

    expect(result).toEqual({ affectedNoteIds: [id], skipped: [] });
    expect(getText(store.loadDoc(id))).toBe(
      '#X #X/B/C #X #abc\n\n`#a` https://example.test/#a',
    );
    expect(store.getNote(id)?.updatedAt).toBe(updatedAt);
    expect(store.getTagKeysForNote(id)).toEqual(['abc', 'x', 'x/b/c']);
  });

  it('merges tag rows and keeps the target color over the source color', () => {
    const { driver, store } = createStore();
    const source = store.createNote('#source #source/child #source/unique');
    const target = store.createNote('#target #target/child');
    store.setTagColor('source', '#112233');
    store.setTagColor('target', '#AABBCC');

    store.renameTag('source', 'target');

    expect(getText(store.loadDoc(source))).toBe(
      '#target #target/child #target/unique',
    );
    expect(store.getTagKeysForNote(source)).toEqual([
      'target',
      'target/child',
      'target/unique',
    ]);
    expect(store.getTagKeysForNote(target)).toEqual(['target', 'target/child']);
    expect(
      driver.prepare('SELECT tag_key, color FROM tags ORDER BY tag_key').all(),
    ).toEqual([
      { tag_key: 'target', color: '#AABBCC' },
      { tag_key: 'target/child', color: null },
      { tag_key: 'target/unique', color: null },
    ]);
  });

  it('transfers source color when a colliding target has no color', () => {
    const { driver, store } = createStore();
    store.createNote('#source');
    store.createNote('#target');
    store.setTagColor('source', '#123456');
    store.setTagColor('target', null);

    store.renameTag('source', 'target');

    expect(
      driver.prepare('SELECT color FROM tags WHERE tag_key = ?').get('target')
        ?.color,
    ).toBe('#123456');
  });

  it('moves a tag below a new parent and does not touch updated_at', () => {
    const { store } = createStore();
    const id = store.createNote('#a #a/Child/Leaf');
    const updatedAt = store.getNote(id)?.updatedAt;
    store.setTagColor('a', '#654321');

    const result = store.moveTag('a', 'folder');

    expect(result.affectedNoteIds).toEqual([id]);
    expect(getText(store.loadDoc(id))).toBe('#folder/a #folder/a/Child/Leaf');
    expect(store.getNote(id)?.updatedAt).toBe(updatedAt);
    expect(store.getTagTree()[0]).toMatchObject({
      key: 'folder',
      children: [{ key: 'folder/a', color: '#654321' }],
    });
  });

  it('moves a nested tag to the root while preserving its leaf name', () => {
    const { store } = createStore();
    const id = store.createNote('#parent/child #parent/child/grandchild');

    expect(store.moveTag('parent/child', null).affectedNoteIds).toEqual([id]);
    expect(getText(store.loadDoc(id))).toBe('#child #child/grandchild');
  });

  it('deletes tokens without extra spaces or blank lines and preserves protected text', () => {
    const { store } = createStore();
    const id = store.createNote(
      'текст #a ещё\n- #a\n#b #a\n\n`#a` https://example.test/#a',
    );
    const updatedAt = store.getNote(id)?.updatedAt;
    store.setTagColor('a', '#112233');

    const result = store.deleteTag('a');

    expect(result).toEqual({ affectedNoteIds: [id], skipped: [] });
    expect(getText(store.loadDoc(id))).toBe(
      'текст ещё\n#b\n\n`#a` https://example.test/#a',
    );
    expect(store.getTagKeysForNote(id)).toEqual(['b']);
    expect(store.getNote(id)?.updatedAt).toBe(updatedAt);
    expect(store.getTagTree().flatMap((node) => [node.key])).toEqual(['b']);
  });

  it('deletes a task-marker-only line with its boundary newline', () => {
    const { store } = createStore();
    const id = store.createNote('оставить\n- [ ] #a\nконец');

    store.deleteTag('a');

    expect(getText(store.loadDoc(id))).toBe('оставить\nконец');
  });

  it('rejects invalid names and cyclic moves or renames with stable codes', () => {
    const { store } = createStore();
    const id = store.createNote('#a #a/b');

    expect(() => store.assignTag([id], 'неверный тег')).toThrow(
      expect.objectContaining({ code: 'INVALID_TAG_NAME' }),
    );
    expect(() => store.renameTag('a', 'a/b')).toThrow(
      expect.objectContaining({ code: 'TAG_CYCLE' }),
    );
    expect(() => store.renameTag('a/b', 'a')).toThrow(
      expect.objectContaining({ code: 'TAG_CYCLE' }),
    );
    expect(() => store.moveTag('a', 'a/child')).toThrow(
      expect.objectContaining({ code: 'TAG_CYCLE' }),
    );
    expect(() => store.moveTag('a/b', 'a')).toThrow(
      expect.objectContaining({ code: 'TAG_CYCLE' }),
    );
    expect(() => store.deleteTag('invalid/')).toThrow(TagOperationError);
  });

  it('is idempotent and reports only notes changed by each operation', () => {
    const { store } = createStore();
    const id = store.createNote('текст');

    expect(store.assignTag([id], 'a').affectedNoteIds).toEqual([id]);
    expect(store.assignTag([id], '#A').affectedNoteIds).toEqual([]);
    expect(store.renameTag('a', 'b').affectedNoteIds).toEqual([id]);
    expect(store.renameTag('a', 'b').affectedNoteIds).toEqual([]);
    expect(store.deleteTag('b').affectedNoteIds).toEqual([id]);
    expect(store.deleteTag('b').affectedNoteIds).toEqual([]);
    expect(getText(store.loadDoc(id))).toBe('текст\n');
  });

  it('measures each tag edit phase around the real operation', () => {
    const { driver, store, clock } = createStore();
    const id = store.createNote('#old');
    const phases: string[] = [];
    const measuredStore = new NoteStore(
      driver,
      () => 'unused',
      clock,
      (phase, operation) => {
        phases.push(phase);
        return operation();
      },
    );

    measuredStore.renameTag('old', 'new');

    expect(phases).toEqual([
      'yjs-load',
      'parse-and-plan',
      'apply-edits',
      'persist',
    ]);
    expect(getText(store.loadDoc(id))).toBe('#new');
  });

  it('rolls back all five notes, journals, tags, and FTS on the third update failure', () => {
    const { driver, store, clock } = createStore();
    const ids = Array.from({ length: 5 }, (_, index) =>
      store.createNote(`заметка ${index} #old`),
    );
    store.setTagColor('old', '#ABCDEF');
    const before = snapshotDatabase(driver);
    const faultDriver = new FailOnThirdNoteUpdateDriver(driver);
    const faultingStore = new NoteStore(faultDriver, () => 'unused', clock);

    expect(() => faultingStore.renameTag('old', 'new')).toThrow(
      'Injected failure on third note update',
    );
    expect(faultDriver.noteUpdateInsertCount).toBe(3);
    expect(snapshotDatabase(driver)).toEqual(before);
    expect(ids.map((id) => getText(faultingStore.loadDoc(id)))).toEqual(
      ids.map((_, index) => `заметка ${index} #old`),
    );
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
    random: { fill: (bytes) => bytes.fill(5) },
  });
  return { driver, store: new NoteStore(driver, generateId, clock), clock };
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
        'SELECT id, title, updated_at, search_tags FROM notes ORDER BY id',
      )
      .all(),
    updates: getUpdateRows(driver),
    tags: driver
      .prepare('SELECT tag_key, display_name, color FROM tags ORDER BY tag_key')
      .all(),
    noteTags: driver
      .prepare(
        'SELECT note_id, tag_key FROM note_tags ORDER BY note_id, tag_key',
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

class FailOnThirdNoteUpdateDriver implements SqlDriver {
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
          if (this.noteUpdateInsertCount === 3) {
            throw new Error('Injected failure on third note update');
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
