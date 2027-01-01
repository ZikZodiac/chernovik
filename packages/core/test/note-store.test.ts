import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import { createNoteIdGenerator } from '../src/ids.js';
import { extractMetadata } from '../src/markdown/metadata.js';
import { createNoteDoc, encodeFullState, getText } from '../src/note-doc.js';
import { NoteStore, openDatabase } from '../src/index.js';
import type { Clock } from '../src/ids.js';
import { FaultInjectingDriver } from './support/fault-injecting-driver.js';
import { NodeSqliteDriver } from './support/node-sqlite-driver.js';
import { schemaSql, schemaV2Migration } from './support/sqlite-schema.js';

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

  it('reopens a file-backed database with the same note text and SQLite modes', () => {
    const directory = mkdtempSync(join(tmpdir(), 'chernovik-store-'));
    const databasePath = join(directory, 'notes.sqlite');
    let driver = new NodeSqliteDriver(databasePath);
    try {
      openDatabase(driver, schemaSql, [schemaV2Migration]);
      const clock = new TestClock();
      const generateId = createNoteIdGenerator({
        clock,
        random: { fill: (bytes) => bytes.fill(2) },
      });
      const id = new NoteStore(driver, generateId, clock).createNote(
        '# Перезапуск\n\nДанные сохранены',
      );
      driver.close();

      driver = new NodeSqliteDriver(databasePath);
      openDatabase(driver, schemaSql, [schemaV2Migration]);
      expect(
        getText(new NoteStore(driver, generateId, clock).loadDoc(id)),
      ).toBe('# Перезапуск\n\nДанные сохранены');
      expect(driver.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe(
        'wal',
      );
      expect(driver.prepare('PRAGMA synchronous').get()?.synchronous).toBe(1);
    } finally {
      driver.close();
      rmSync(directory, { recursive: true, force: true });
    }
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

  it('deduplicates tag keys while keeping the first display spelling', () => {
    const { driver, store } = createStore();
    const id = store.createNote('#Метка #метка #МЕТКА');

    expect(store.getTagKeysForNote(id)).toEqual(['метка']);
    expect(
      driver
        .prepare('SELECT display_name FROM tags WHERE tag_key = ?')
        .get('метка')?.display_name,
    ).toBe('Метка');
  });

  it('gets tags for a batch of notes without duplicates and includes empty notes', () => {
    const { store } = createStore();
    const untagged = store.createNote('Без тегов');
    const tagged = store.createNote('#Работа/Проект #работа/проект #Личное');

    expect(store.getTagsForNotes([tagged, untagged, tagged])).toEqual(
      new Map([
        [
          tagged,
          [
            { key: 'личное', displayName: 'Личное' },
            { key: 'работа/проект', displayName: 'Работа/Проект' },
          ],
        ],
        [untagged, []],
      ]),
    );
    expect(store.getTagsForNotes([])).toEqual(new Map());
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

  it('rolls back three nested appendUpdate calls with the outer transaction', () => {
    const { driver, store } = createStore();
    const ids = Array.from({ length: 3 }, (_, index) =>
      store.createNote(
        `# Старое\n\nЗаметка ${index} #старое/метка [[старое имя]]`,
      ),
    );
    const updates = ids.map((id) =>
      replaceNoteText(
        store,
        id,
        '# Новое\n\nИзменённый текст #новое/метка [[новое имя]]',
      ),
    );
    const snapshots = ids.map((id) => snapshotNoteState(driver, id));

    expect(() =>
      store.runInTransaction(() => {
        for (const [index, id] of ids.entries()) {
          const update = updates[index];
          if (update === undefined) {
            throw new Error('Missing fixture update.');
          }
          store.appendUpdate(id, update);
        }
        throw new Error('abort outer transaction');
      }),
    ).toThrow('abort outer transaction');

    for (const [index, id] of ids.entries()) {
      expect(snapshotNoteState(driver, id)).toEqual(snapshots[index]);
    }
    expect(ftsMatchCount(driver, 'старое')).toBe(3);
    expect(ftsMatchCount(driver, 'новое')).toBe(0);
  });

  it('rolls back a caught nested runInTransaction error but commits outer work', () => {
    const { driver, store, clock } = createStore();
    const ids = Array.from({ length: 3 }, (_, index) =>
      store.createNote(
        `# Старое\n\nЗаметка ${index} #старое/метка [[старое имя]]`,
      ),
    );
    const updates = ids.map((id) =>
      replaceNoteText(
        store,
        id,
        '# Новое\n\nИзменённый текст #новое/метка [[новое имя]]',
      ),
    );
    const faultDriver = new FaultInjectingDriver(driver);
    const transactionalStore = new NoteStore(
      faultDriver,
      () => 'unused-id',
      clock,
    );

    transactionalStore.runInTransaction(() => {
      const firstUpdate = updates[0];
      const secondUpdate = updates[1];
      const thirdUpdate = updates[2];
      if (
        firstUpdate === undefined ||
        secondUpdate === undefined ||
        thirdUpdate === undefined
      ) {
        throw new Error('Missing fixture update.');
      }

      transactionalStore.appendUpdate(ids[0]!, firstUpdate);
      expect(() =>
        transactionalStore.runInTransaction(() => {
          transactionalStore.appendUpdate(ids[1]!, secondUpdate);
          throw new Error('abort nested transaction');
        }),
      ).toThrow('abort nested transaction');
      transactionalStore.appendUpdate(ids[2]!, thirdUpdate);
    });

    expect(faultDriver.transactionCount).toBe(1);
    expect(updateCount(driver, ids[0]!)).toBe(2);
    expect(updateCount(driver, ids[1]!)).toBe(1);
    expect(updateCount(driver, ids[2]!)).toBe(2);
    expect(getText(transactionalStore.loadDoc(ids[0]!))).toContain('# Новое');
    expect(getText(transactionalStore.loadDoc(ids[1]!))).toContain('# Старое');
    expect(getText(transactionalStore.loadDoc(ids[2]!))).toContain('# Новое');
    expect(ftsMatchCount(driver, 'старое')).toBe(1);
    expect(ftsMatchCount(driver, 'новое')).toBe(2);
  });

  it('rolls back every appendUpdate write failure, including journal and FTS changes', () => {
    const successfulFixture = createUpdateFixture();
    successfulFixture.store.appendUpdate(
      successfulFixture.id,
      successfulFixture.update,
    );
    const writeCount = successfulFixture.faultDriver.mutationCount;
    expect(writeCount).toBe(8);

    for (let failAt = 1; failAt <= writeCount; failAt += 1) {
      const fixture = createUpdateFixture(failAt);
      const before = snapshotNoteState(fixture.driver, fixture.id);

      expect(() =>
        fixture.store.appendUpdate(fixture.id, fixture.update),
      ).toThrow('Injected SQL write failure');
      expect(snapshotNoteState(fixture.driver, fixture.id)).toEqual(before);
      expect(ftsMatchCount(fixture.driver, 'старое')).toBe(1);
      expect(ftsMatchCount(fixture.driver, 'новое')).toBe(0);
    }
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
    const update = Y.encodeStateAsUpdate(before);
    store.appendUpdate(id, update);
    const updatedAt = store.getNote(id)?.updatedAt;
    const expectedText = getText(store.loadDoc(id));
    const noteBeforeDuplicate = store.getNote(id);

    store.compactNote(id);

    expect(updateCount(driver, id)).toBe(1);
    expect(getText(store.loadDoc(id))).toBe(expectedText);
    expect(store.getNote(id)?.updatedAt).toBe(updatedAt);
    expect(store.appendUpdate(id, update)).toEqual({
      changed: false,
      textChanged: false,
    });
    expect(updateCount(driver, id)).toBe(1);
    expect(store.getNote(id)).toEqual(noteBeforeDuplicate);
    expect(store.appendUpdate(id, new Uint8Array([0, 0]))).toEqual({
      changed: false,
      textChanged: false,
    });
    expect(updateCount(driver, id)).toBe(1);
  });

  it('automatically compacts after the update count exceeds the ADR threshold', () => {
    const { driver, store } = createStore();
    const id = store.createNote();
    const doc = store.loadDoc(id);
    for (let index = 0; index < 200; index += 1) {
      doc.getText('content').insert(index, 'x');
      store.appendUpdate(id, Y.encodeStateAsUpdate(doc));
    }

    expect(updateCount(driver, id)).toBe(1);
    expect(getText(store.loadDoc(id))).toBe('x'.repeat(200));
    expect(
      driver
        .prepare(
          'SELECT sequence FROM note_updates WHERE note_id = ? ORDER BY sequence',
        )
        .get(id)?.sequence,
    ).toBe(202);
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
    const firstId = store.createNote('# Заголовок');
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

describe('NoteStore lists, search, and tags', () => {
  it('resumes transactional derived-metadata backfill after reopening a v1 database', () => {
    const directory = mkdtempSync(join(tmpdir(), 'chernovik-backfill-'));
    const databasePath = join(directory, 'notes.sqlite');
    let driver: NodeSqliteDriver | undefined = new NodeSqliteDriver(
      databasePath,
    );
    try {
      openDatabase(driver, schemaSql);
      const oldNotes = [
        { id: 'legacy-one', text: '- [ ] legacy task', updatedAt: 123 },
        { id: 'legacy-two', text: '`- [ ] code only`', updatedAt: 456 },
      ];
      for (const note of oldNotes) {
        driver
          .prepare(
            'INSERT INTO notes (id, created_at, updated_at) VALUES (?, ?, ?)',
          )
          .run(note.id, note.updatedAt - 10, note.updatedAt);
        const doc = createNoteDoc(note.id, note.text);
        driver
          .prepare(
            'INSERT INTO note_updates (note_id, sequence, update_blob, created_at) VALUES (?, ?, ?, ?)',
          )
          .run(note.id, 1, encodeFullState(doc), note.updatedAt);
        doc.destroy();
      }

      openDatabase(driver, schemaSql, [schemaV2Migration]);
      const clock = new TestClock();
      const store = new NoteStore(driver, () => 'unused', clock);
      expect(store.backfillDerivedMetadata({ batchSize: 1 })).toEqual({
        processed: 1,
        failed: 0,
        remaining: 1,
      });
      expect(
        driver
          .prepare('SELECT open_task_count FROM notes WHERE id = ?')
          .get('legacy-one')?.open_task_count,
      ).toBe(1);
      expect(
        driver
          .prepare('SELECT updated_at FROM notes WHERE id = ?')
          .get('legacy-one')?.updated_at,
      ).toBe(123);
      expect(updateCount(driver, 'legacy-one')).toBe(1);
      driver.close();
      driver = undefined;

      driver = new NodeSqliteDriver(databasePath);
      openDatabase(driver, schemaSql, [schemaV2Migration]);
      const resumedStore = new NoteStore(driver, () => 'unused', clock);
      expect(resumedStore.backfillDerivedMetadata({ batchSize: 1 })).toEqual({
        processed: 1,
        failed: 0,
        remaining: 0,
      });
      expect(
        driver
          .prepare('SELECT open_task_count FROM notes WHERE id = ?')
          .get('legacy-two')?.open_task_count,
      ).toBe(0);
      expect(
        driver.prepare('PRAGMA integrity_check').get()?.integrity_check,
      ).toBe('ok');
      expect(
        resumedStore.getNavigationCounts({ today: { from: 0, to: 1000 } })
          .derivedMetadataPending,
      ).toBe(false);
    } finally {
      driver?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('resumes title metadata reindexing after reopening without changing note journals', () => {
    const directory = mkdtempSync(join(tmpdir(), 'chernovik-title-reindex-'));
    const databasePath = join(directory, 'notes.sqlite');
    let driver = new NodeSqliteDriver(databasePath);
    try {
      openDatabase(driver, schemaSql, [schemaV2Migration]);
      const clock = new TestClock();
      let nextId = 0;
      let store = new NoteStore(driver, () => `title-${++nextId}`, clock);
      const texts = [
        'Первая строка\n# Поздний заголовок\nСодержание',
        'Вторая строка\nЕщё содержание',
      ];
      const ids = texts.map((text) => store.createNote(text));
      driver
        .prepare('DELETE FROM settings WHERE key = ?')
        .run('title_metadata_version');
      driver
        .prepare(
          `UPDATE notes SET title = 'старое', title_key = 'старое',
             excerpt = 'старый excerpt', search_title = 'старое'`,
        )
        .run();
      const before = ids.map((id) => ({
        id,
        updatedAt: store.getNote(id)?.updatedAt,
        journalCount: updateCount(driver, id),
        searchText: driver
          .prepare('SELECT search_text FROM notes WHERE id = ?')
          .get<{ search_text: string }>(id)?.search_text,
      }));

      expect(store.isTitleMetadataPending()).toBe(true);
      expect(store.reindexTitleMetadata({ batchSize: 1 })).toEqual({
        processed: 1,
        remaining: 1,
        pending: true,
      });
      expect(store.listNotes().titleMetadataPending).toBe(true);
      driver.close();

      driver = new NodeSqliteDriver(databasePath);
      openDatabase(driver, schemaSql, [schemaV2Migration]);
      store = new NoteStore(driver, () => `unused-${++nextId}`, clock);
      expect(store.reindexTitleMetadata({ batchSize: 10 })).toEqual({
        processed: 1,
        remaining: 0,
        pending: false,
      });
      expect(store.isTitleMetadataPending()).toBe(false);

      for (const [index, id] of ids.entries()) {
        const text = texts[index];
        if (text === undefined) {
          throw new Error('Missing title reindex fixture.');
        }
        const metadata = extractMetadata(text);
        expect(store.getNote(id)).toMatchObject({
          title: metadata.title,
          titleKey: metadata.titleKey,
          excerpt: metadata.excerpt,
          updatedAt: before[index]?.updatedAt,
        });
        expect(updateCount(driver, id)).toBe(before[index]?.journalCount);
        expect(
          driver
            .prepare('SELECT search_text FROM notes WHERE id = ?')
            .get<{ search_text: string }>(id)?.search_text,
        ).toBe(before[index]?.searchText);
        expect(
          driver
            .prepare(
              `SELECT search_title FROM notes_fts
               WHERE rowid = (SELECT fts_id FROM notes WHERE id = ?)`,
            )
            .get<{ search_title: string }>(id)?.search_title,
        ).toBe(metadata.searchTitle);
      }
      expect(() =>
        driver.exec(
          "INSERT INTO notes_fts(notes_fts, rank) VALUES ('integrity-check', 1)",
        ),
      ).not.toThrow();
    } finally {
      driver.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('rolls back a title reindex batch on corrupt updates and retries it', () => {
    const { driver, store } = createStore();
    const first = store.createNote('Новая строка\nСодержание');
    const corrupt = store.createNote('Другая строка\nСодержание');
    const validUpdate = driver
      .prepare(
        'SELECT update_blob FROM note_updates WHERE note_id = ? ORDER BY sequence',
      )
      .get<{ update_blob: Uint8Array }>(corrupt)?.update_blob;
    if (validUpdate === undefined) {
      throw new Error('Missing valid title reindex update fixture.');
    }
    driver
      .prepare('DELETE FROM settings WHERE key = ?')
      .run('title_metadata_version');
    driver
      .prepare(
        `UPDATE notes SET title = 'старое', title_key = 'старое',
           excerpt = 'старый excerpt', search_title = 'старое'`,
      )
      .run();
    store.markTitleMetadataReindexFailed();
    driver
      .prepare('UPDATE note_updates SET update_blob = ? WHERE note_id = ?')
      .run(Uint8Array.of(0xff), corrupt);

    expect(() => store.reindexTitleMetadata({ batchSize: 2 })).toThrow();
    expect(store.getNote(first)?.title).toBe('старое');
    expect(store.isTitleMetadataPending()).toBe(true);
    expect(store.isTitleMetadataReindexFailed()).toBe(true);
    expect(
      driver
        .prepare('SELECT value FROM settings WHERE key = ?')
        .get('title_metadata_cursor'),
    ).toBeUndefined();

    driver
      .prepare('UPDATE note_updates SET update_blob = ? WHERE note_id = ?')
      .run(validUpdate, corrupt);
    expect(store.reindexTitleMetadata({ batchSize: 2 })).toEqual({
      processed: 2,
      remaining: 0,
      pending: false,
    });
    expect(store.getNote(first)?.title).toBe('Новая строка');
    expect(store.getNote(corrupt)?.title).toBe('Другая строка');
    expect(store.isTitleMetadataReindexFailed()).toBe(false);
  });

  it('continues past malformed Yjs state and records a safe task count', () => {
    const { driver, store } = createStore();
    const taskId = store.createNote('- [ ] ordinary task');
    const plainId = store.createNote('ordinary note');
    const corruptedId = store.createNote('- [ ] corrupted task');
    const pendingIds = [taskId, plainId, corruptedId];
    driver
      .prepare('UPDATE notes SET open_task_count = -1 WHERE id IN (?, ?, ?)')
      .run(...pendingIds);
    driver
      .prepare('UPDATE note_updates SET update_blob = ? WHERE note_id = ?')
      .run(Uint8Array.of(0xff), corruptedId);

    expect(store.backfillDerivedMetadata({ batchSize: 10 })).toEqual({
      processed: 3,
      failed: 1,
      remaining: 0,
    });
    expect(
      driver
        .prepare('SELECT open_task_count FROM notes WHERE id = ?')
        .get(taskId)?.open_task_count,
    ).toBe(1);
    expect(
      driver
        .prepare('SELECT open_task_count FROM notes WHERE id = ?')
        .get(plainId)?.open_task_count,
    ).toBe(0);
    expect(
      driver
        .prepare('SELECT open_task_count FROM notes WHERE id = ?')
        .get(corruptedId)?.open_task_count,
    ).toBe(0);
    expect(
      store.getNavigationCounts({ today: { from: 0, to: 10_000_000_000_000 } })
        .derivedMetadataPending,
    ).toBe(false);
  });

  it('keeps metadata pending after a failed database write and can retry', () => {
    const { driver, store, clock } = createStore();
    const id = store.createNote('- [ ] retry task');
    driver
      .prepare('UPDATE notes SET open_task_count = -1 WHERE id = ?')
      .run(id);
    const faultDriver = new FaultInjectingDriver(driver, 1);
    const retryStore = new NoteStore(faultDriver, () => 'unused', clock);

    expect(() => retryStore.backfillDerivedMetadata({ batchSize: 10 })).toThrow(
      'Injected SQL write failure',
    );
    expect(
      retryStore.getNavigationCounts({
        today: { from: 0, to: 10_000_000_000_000 },
      }).derivedMetadataPending,
    ).toBe(true);

    expect(retryStore.backfillDerivedMetadata({ batchSize: 10 })).toEqual({
      processed: 1,
      failed: 0,
      remaining: 0,
    });
    expect(
      driver.prepare('SELECT open_task_count FROM notes WHERE id = ?').get(id)
        ?.open_task_count,
    ).toBe(1);
    expect(
      retryStore.getNavigationCounts({
        today: { from: 0, to: 10_000_000_000_000 },
      }).derivedMetadataPending,
    ).toBe(false);
  });

  it('filters untagged, open tasks, pinned notes, and active date ranges', () => {
    const { store } = createStore();
    const untagged = store.createNote('`#не-тег`');
    const openTask = store.createNote('- [ ] Открытая задача');
    const nestedTask = store.createNote('- пункт\n  - [ ] Вложенная задача');
    const completed = store.createNote('- [x] готово\n- [X] тоже готово');
    const codeOnly = store.createNote(
      '`- [ ] inline`\n\n```\n- [ ] block\n```',
    );
    const archivedTask = store.createNote('- [ ] архивная');
    const trashedTask = store.createNote('- [ ] удалённая');
    const pinned = store.createNote('Закреплённая');
    const pinnedArchive = store.createNote('Закреплённая архивная');
    store.setFlags([archivedTask], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.setFlags([pinned], {
      pinned: true,
      favorite: false,
      archived: false,
    });
    store.setFlags([pinnedArchive], {
      pinned: true,
      favorite: false,
      archived: true,
    });
    store.trashNotes([trashedTask]);

    expect(store.getTagKeysForNote(untagged)).toEqual([]);
    expect(
      store.listNotes({ filter: 'untagged' }).notes.map(({ id }) => id),
    ).toContain(untagged);
    expect(
      store.listNotes({ filter: 'tasks' }).notes.map(({ id }) => id),
    ).toEqual(expect.arrayContaining([openTask, nestedTask]));
    const taskIds = store
      .listNotes({ filter: 'tasks' })
      .notes.map(({ id }) => id);
    for (const id of [completed, codeOnly, archivedTask, trashedTask]) {
      expect(taskIds).not.toContain(id);
    }
    expect(
      store.listNotes({ filter: 'pinned' }).notes.map(({ id }) => id),
    ).toEqual([pinned]);
    expect(
      store.listNotes({ filter: { activeBetween: { from: 0, to: 10 } } }).notes,
    ).toEqual([]);
    expect(() =>
      store.listNotes({ filter: { activeBetween: { from: 10, to: 10 } } }),
    ).toThrow(RangeError);
  });

  it('uses inclusive start and exclusive end for date filters and cursor identity', () => {
    const { store } = createStore();
    const from = 1_700_000_000_000;
    const to = from + 86_400_000;
    const yesterdayUpdatedToday = store.createNote('Вчера создана', {
      createdAt: from - 1,
      updatedAt: from,
    });
    const startsAtBoundary = store.createNote('На границе', {
      createdAt: from,
      updatedAt: from,
    });
    const atEnd = store.createNote('На следующем дне', {
      createdAt: to,
      updatedAt: to,
    });
    const page = store.listNotes({
      filter: { activeBetween: { from, to } },
      limit: 1,
    });

    expect(page.notes.map(({ id }) => id)).toEqual([startsAtBoundary]);
    expect(page.nextCursor).toBeDefined();
    expect(() =>
      store.listNotes({
        filter: { activeBetween: { from: from + 1, to } },
        cursor: page.nextCursor,
      }),
    ).toThrow('List cursor does not match');
    expect(
      store
        .listNotes({ filter: { activeBetween: { from, to } }, limit: 10 })
        .notes.map(({ id }) => id),
    ).toEqual(expect.arrayContaining([yesterdayUpdatedToday]));
    expect(
      store
        .listNotes({ filter: { activeBetween: { from, to } }, limit: 10 })
        .notes.map(({ id }) => id),
    ).not.toContain(atEnd);
    expect(() =>
      store.search('', {
        filter: { activeBetween: { from: to, to } },
      }),
    ).toThrow(RangeError);
    expect(
      store
        .search('создана', {
          filter: { activeBetween: { from, to } },
        })
        .map(({ id }) => id),
    ).toContain(yesterdayUpdatedToday);
  });

  it('matches one-pass navigation counts to complete cursor-paginated lists', () => {
    const { store } = createStore();
    const from = 1_700_000_000_000;
    const to = from + 86_400_000;
    store.createNote('Без тегов', { createdAt: from, updatedAt: from });
    store.createNote('- [ ] Задача', {
      createdAt: from + 1,
      updatedAt: from + 1,
    });
    const pinned = store.createNote('Закреплённая', {
      createdAt: from + 2,
      updatedAt: from + 2,
    });
    store.setFlags([pinned], {
      pinned: true,
      favorite: false,
      archived: false,
    });
    const archived = store.createNote('Архив', {
      createdAt: from + 3,
      updatedAt: from + 3,
    });
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    const trashed = store.createNote('Корзина', {
      createdAt: from + 4,
      updatedAt: from + 4,
    });
    store.trashNotes([trashed]);

    const { counts, derivedMetadataPending } = store.getNavigationCounts({
      today: { from, to },
    });
    expect(derivedMetadataPending).toBe(false);
    const filters = {
      all: 'all',
      untagged: 'untagged',
      tasks: 'tasks',
      today: { activeBetween: { from, to } },
      pinned: 'pinned',
      archive: 'archive',
      trash: 'trash',
    } as const;
    for (const [key, filter] of Object.entries(filters)) {
      let page = store.listNotes({ filter, limit: 1 });
      let total = page.notes.length;
      while (page.nextCursor !== undefined) {
        page = store.listNotes({
          filter,
          limit: 1,
          cursor: page.nextCursor,
        });
        total += page.notes.length;
      }
      expect(counts[key as keyof typeof counts]).toBe(total);
    }
  });

  it('filters active, favorite, archived, trashed, and descendant-tag notes', () => {
    const { store } = createStore();
    const active = store.createNote('# Активная\n\n#проект/работа');
    const favorite = store.createNote('# Избранная\n\n#проект/дом');
    const archived = store.createNote('# Архивная\n\n#проект/работа');
    const trashed = store.createNote('# Удалённая\n\n#проект/работа');
    store.setFlags([favorite], {
      pinned: false,
      favorite: true,
      archived: false,
    });
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.trashNotes([trashed]);

    expect(store.listNotes().notes.map((note) => note.id)).toEqual([
      favorite,
      active,
    ]);
    expect(
      store.listNotes({ filter: 'favorite' }).notes.map((note) => note.id),
    ).toEqual([favorite]);
    expect(
      store.listNotes({ filter: 'archive' }).notes.map((note) => note.id),
    ).toEqual([archived]);
    expect(
      store.listNotes({ filter: 'trash' }).notes.map((note) => note.id),
    ).toEqual([trashed]);
    expect(
      store
        .listNotes({ filter: { tag: 'проект' } })
        .notes.map((note) => note.id),
    ).toEqual([favorite, active]);
    expect(
      store
        .listNotes({ filter: 'all', sort: 'updated' })
        .notes.map((note) => note.id),
    ).toEqual([favorite, active]);
  });

  it('paginates equal sort keys stably and keeps pinned notes first', () => {
    const { driver, store } = createStore();
    const ids = Array.from({ length: 5 }, () =>
      store.createNote('# Одинаково'),
    );
    driver
      .prepare('UPDATE notes SET updated_at = ? WHERE id = ?')
      .run(10, ids[0]);
    const setEqualDates = driver.prepare(
      'UPDATE notes SET updated_at = ? WHERE id = ?',
    );
    for (const id of ids) {
      setEqualDates.run(10, id);
    }
    store.setFlags([ids[1]!], {
      pinned: true,
      favorite: false,
      archived: false,
    });

    const pages = [];
    let page = store.listNotes({ sort: 'updated', limit: 2 });
    pages.push(...page.notes.map((note) => note.id));
    while (page.nextCursor !== undefined) {
      page = store.listNotes({
        sort: 'updated',
        limit: 2,
        cursor: page.nextCursor,
      });
      pages.push(...page.notes.map((note) => note.id));
    }

    expect(pages).toHaveLength(5);
    expect(new Set(pages).size).toBe(5);
    expect(pages[0]).toBe(ids[1]);
    expect(pages.slice(1)).toEqual(
      ids
        .slice(0, 5)
        .filter((id) => id !== ids[1])
        .reverse(),
    );
    expect(() =>
      store.listNotes({
        sort: 'title',
        cursor: {
          filter: 'all',
          sort: 'updated',
          pinned: 0,
          sortValue: 1,
          ftsId: 1,
        },
      }),
    ).toThrow('List cursor does not match');
  });

  it('handles 100, 101, 200, and 201 note cursor-pagination boundaries', () => {
    for (const noteCount of [100, 101, 200, 201]) {
      const { store } = createStore();
      for (let index = 0; index < noteCount; index += 1) {
        store.createNote(`# Note ${index}`);
      }

      const pageSizes: number[] = [];
      let page = store.listNotes({ limit: 100 });
      pageSizes.push(page.notes.length);
      while (page.nextCursor !== undefined) {
        page = store.listNotes({ limit: 100, cursor: page.nextCursor });
        pageSizes.push(page.notes.length);
      }

      expect(pageSizes.reduce((total, size) => total + size, 0)).toBe(
        noteCount,
      );
      expect(pageSizes).toEqual(
        Array.from({ length: Math.ceil(noteCount / 100) }, (_, index) =>
          index === Math.ceil(noteCount / 100) - 1
            ? noteCount % 100 || 100
            : 100,
        ),
      );
    }
  });

  it('sorts titles by key and creation dates newest-first', () => {
    const { store } = createStore();
    const first = store.createNote('# Ёж');
    const second = store.createNote('# Абажур');
    const third = store.createNote('# Середина');

    expect(
      store.listNotes({ sort: 'title' }).notes.map((note) => note.id),
    ).toEqual([second, third, first]);
    expect(
      store.listNotes({ sort: 'created' }).notes.map((note) => note.id),
    ).toEqual([third, second, first]);
  });

  it('searches Cyrillic case-insensitively, by prefix, and folds ё to е', () => {
    const { store } = createStore();
    const id = store.createNote('# Ёлка\n\nПриветствие и слово AND');

    expect(store.search('ЕЛКА')[0]?.id).toBe(id);
    expect(store.search('прив', { prefix: true })[0]?.id).toBe(id);
    expect(store.search('елк', { prefix: true })[0]?.id).toBe(id);
    expect(store.search('AND')[0]?.id).toBe(id);
    expect(store.search('елка')[0]?.snippet).toContain('\u0002');
  });

  it('matches the FTS index normalization for й, Latin accents, and mixed digits', () => {
    const { store } = createStore();
    const iodine = store.createNote('# Йод');
    const coffee = store.createNote('# Café');
    const numbered = store.createNote('# Release42');

    expect(store.search('йод')[0]?.id).toBe(iodine);
    expect(store.search('иод')).toEqual([]);
    expect(store.search('cafe')[0]?.id).toBe(coffee);
    expect(store.search('release42')[0]?.id).toBe(numbered);
  });

  it('preserves BM25 order and stable tie order across search page boundaries', () => {
    const { driver, store } = createStore();
    [
      'sharedranktoken common phrase',
      'sharedranktoken common phrase',
      'sharedranktoken sharedranktoken common phrase',
      'sharedranktoken common phrase',
      'sharedranktoken common phrase',
    ].forEach((content) => store.createNote(content));

    const baselineQuery = driver.prepare(
      `SELECT n.id
       FROM notes_fts
       JOIN notes AS n ON n.fts_id = notes_fts.rowid
       WHERE notes_fts MATCH ?
         AND n.trashed_at IS NULL
         AND n.is_archived = 0
       ORDER BY bm25(notes_fts), n.fts_id DESC
       LIMIT ?`,
    );

    for (const limit of [1, 2, 3, 4, 10]) {
      const expected = baselineQuery
        .all<{ id: string }>('"sharedranktoken"', limit)
        .map(({ id }) => id);
      const actual = store
        .search('sharedranktoken', { limit })
        .map(({ id }) => id);
      expect(actual).toEqual(expected);
    }
  });

  it('handles FTS operators and punctuation as literal input without errors', () => {
    const { store } = createStore();
    store.createNote('Текст для поиска');

    for (const query of [
      '"',
      '*',
      '-',
      ':',
      '(',
      'AND',
      'OR',
      'NEAR',
      'NEAR(',
      'title:текст',
      '" OR * NEAR(текст)',
      '🐈',
      '🐈'.repeat(512),
      '',
    ]) {
      expect(() => store.search(query)).not.toThrow();
    }
    expect(store.search('"')).toEqual([]);
    expect(store.search('*')).toEqual([]);
    expect(store.search('')).toEqual([]);
  });

  it('treats underscores and percent signs in tag filters as literals', () => {
    const { driver, store } = createStore();
    const underscore = store.createNote('#a_b');
    const other = store.createNote('#axb');
    const percent = store.createNote('процент');
    driver
      .prepare('INSERT INTO tags (tag_key, display_name) VALUES (?, ?)')
      .run('a%', 'a%');
    driver
      .prepare('INSERT INTO note_tags (note_id, tag_key) VALUES (?, ?)')
      .run(percent, 'a%');

    expect(
      store.listNotes({ filter: { tag: 'a_b' } }).notes.map((note) => note.id),
    ).toEqual([underscore]);
    expect(
      store.listNotes({ filter: { tag: 'a%' } }).notes.map((note) => note.id),
    ).toEqual([percent]);
    expect(
      store.listNotes({ filter: { tag: 'a_b' } }).notes.map((note) => note.id),
    ).not.toContain(other);
  });

  it('builds descendant counts and supports tag colors and per-note tag keys', () => {
    const { store } = createStore();
    const first = store.createNote('#проект/работа');
    const second = store.createNote('#Проект/дом');
    const archived = store.createNote('#проект/работа');
    const trashed = store.createNote('#проект/работа');
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.trashNotes([trashed]);
    store.setTagColor('проект', '#AABBCC');

    const tree = store.getTagTree();
    expect(tree).toContainEqual({
      key: 'проект',
      displayName: 'проект',
      color: '#AABBCC',
      count: 2,
      children: [
        {
          key: 'проект/дом',
          displayName: 'Проект/дом',
          color: null,
          count: 1,
          children: [],
        },
        {
          key: 'проект/работа',
          displayName: 'проект/работа',
          color: null,
          count: 1,
          children: [],
        },
      ],
    });
    expect(store.getTagKeysForNote(first)).toEqual(['проект/работа']);
    expect(store.getTagKeysForNote(second)).toEqual(['проект/дом']);

    store.setTagColor('проект', null);
    expect(store.getTagTree()[0]?.color).toBeNull();
    expect(() => store.getTagKeysForNote('missing')).toThrow(
      'Note not found: missing',
    );
  });

  it('counts shared ancestors once and excludes archived and trashed notes', () => {
    const { store } = createStore();
    const active = store.createNote(
      '# Активная\n\n#parent/left\n#parent/right',
    );
    const archived = store.createNote('# Архивная\n\n#parent/archived');
    const trashed = store.createNote('# В корзине\n\n#parent/trashed');
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.trashNotes([trashed]);

    expect(store.getTagTree()).toContainEqual({
      key: 'parent',
      displayName: 'parent',
      color: null,
      count: 1,
      children: [
        {
          key: 'parent/archived',
          displayName: 'parent/archived',
          color: null,
          count: 0,
          children: [],
        },
        {
          key: 'parent/left',
          displayName: 'parent/left',
          color: null,
          count: 1,
          children: [],
        },
        {
          key: 'parent/right',
          displayName: 'parent/right',
          color: null,
          count: 1,
          children: [],
        },
        {
          key: 'parent/trashed',
          displayName: 'parent/trashed',
          color: null,
          count: 0,
          children: [],
        },
      ],
    });
    expect(store.getTagKeysForNote(active)).toEqual([
      'parent/left',
      'parent/right',
    ]);
  });

  it('matches the legacy per-node counts on seeded tag data', () => {
    const { driver, store } = createStore();
    const random = seededRandom(20261221);
    const tagPaths = [
      'alpha/left',
      'alpha/right',
      'alpha/left/deep',
      'beta/one',
      'beta/two',
      'beta/two/deep',
      'gamma',
      'gamma/child/grandchild',
      'delta/child',
    ];
    const archivedIds: string[] = [];
    const trashedIds: string[] = [];
    store.runInTransaction(() => {
      for (let index = 0; index < 80; index += 1) {
        const noteTags = new Set<string>();
        const tagCount = 1 + Math.floor(random() * 4);
        while (noteTags.size < tagCount) {
          const tag = tagPaths[Math.floor(random() * tagPaths.length)];
          if (tag !== undefined) {
            noteTags.add(tag);
          }
        }
        const text = `# Seeded ${index}\n\n${[...noteTags]
          .map((tag) => `#${tag}`)
          .join('\n')}`;
        const id = store.createNote(text);
        if (index % 9 === 0) {
          archivedIds.push(id);
        } else if (index % 11 === 0) {
          trashedIds.push(id);
        }
      }
    });
    store.setFlags(archivedIds, {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.trashNotes(trashedIds);

    const actual = store.getTagTree();
    const legacyCount = driver.prepare(
      `SELECT count(DISTINCT nt.note_id) AS count
       FROM note_tags AS nt
       JOIN notes AS n ON n.id = nt.note_id
       WHERE (nt.tag_key = ?1
              OR (nt.tag_key >= ?1 || '/' AND nt.tag_key < ?1 || '0'))
         AND n.trashed_at IS NULL
         AND n.is_archived = 0`,
    );
    const withLegacyCounts = (nodes: typeof actual): typeof actual =>
      nodes.map((node) => ({
        ...node,
        count: legacyCount.get<{ count: number }>(node.key)?.count ?? 0,
        children: withLegacyCounts(node.children),
      }));

    expect(actual).toEqual(withLegacyCounts(actual));
  });

  it('uses tag and active-list indexes for the default and descendant queries', () => {
    const { driver } = createStore();
    const defaultPlan = driver
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT n.id FROM notes AS n
         WHERE n.trashed_at IS NULL AND n.is_archived = 0
         ORDER BY n.is_pinned DESC, n.updated_at DESC, n.fts_id DESC
         LIMIT ?`,
      )
      .all(50)
      .map((row) => row.detail as string)
      .join('\n');
    const tagPlan = driver
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT n.id FROM notes AS n
         WHERE n.trashed_at IS NULL AND n.is_archived = 0
           AND n.id IN (
             SELECT nt.note_id FROM note_tags AS nt
             WHERE nt.tag_key = ?1
                OR (nt.tag_key >= ?1 || '/' AND nt.tag_key < ?1 || '0')
           )
         ORDER BY n.is_pinned DESC, n.updated_at DESC, n.fts_id DESC
         LIMIT ?`,
      )
      .all('проект', 50)
      .map((row) => row.detail as string)
      .join('\n');

    expect(defaultPlan).toContain('idx_notes_active_updated');
    expect(defaultPlan).not.toMatch(/SCAN n(?! USING INDEX)/u);
    expect(tagPlan).toContain('idx_note_tags_tag_note');
    expect(tagPlan).toContain('idx_notes_active_updated');
    expect(tagPlan).not.toMatch(/SCAN n(?! USING INDEX)/u);
  });

  it('lists and searches 2,000 notes in under 100 ms per query', () => {
    const { driver, store } = createStore();
    const insert = driver.prepare(
      `INSERT INTO notes (
         id, title, title_key, excerpt, created_at, updated_at, search_title,
         search_text, search_tags
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    driver.transaction(() => {
      for (let index = 0; index < 2_000; index += 1) {
        const title = `Заметка ${index}`;
        insert.run(
          `benchmark-${index}`,
          title,
          title.toLowerCase(),
          'поисковый текст',
          index,
          index,
          title,
          `Индексируемый текст для поиска ${index}`,
          '',
        );
      }
    });

    const listStart = performance.now();
    expect(store.listNotes({ limit: 50 }).notes).toHaveLength(50);
    const listMilliseconds = performance.now() - listStart;
    const searchStart = performance.now();
    expect(store.search('индексируемый', { limit: 50 })).toHaveLength(50);
    const searchMilliseconds = performance.now() - searchStart;
    console.info(
      `2,000-note query times: list=${listMilliseconds.toFixed(2)} ms, search=${searchMilliseconds.toFixed(2)} ms`,
    );

    expect(listMilliseconds).toBeLessThan(100);
    expect(searchMilliseconds).toBeLessThan(100);
  });

  it('keeps extracted metadata, note_tags, and FTS consistent after seeded updates', () => {
    const { driver, store } = createStore();
    const ids = Array.from({ length: 6 }, (_, index) =>
      store.createNote(`# Заметка ${index}\n\nНачальный текст`),
    );
    const random = seededRandom(20261220);
    for (let operation = 0; operation < 30; operation += 1) {
      const id = ids[Math.floor(random() * ids.length)];
      if (id === undefined) {
        throw new Error('Seeded note selection failed.');
      }
      const doc = store.loadDoc(id);
      const text = doc.getText('content');
      text.insert(
        text.length,
        ` ${operation} #проект/${operation % 3} [[цель ${operation % 2}]]`,
      );
      store.appendUpdate(id, Y.encodeStateAsUpdate(doc));
    }

    for (const id of ids) {
      const metadata = extractMetadata(getText(store.loadDoc(id)));
      const note = driver
        .prepare(
          `SELECT title, title_key, excerpt, search_title, search_text, search_tags
           FROM notes WHERE id = ?`,
        )
        .get(id);
      expect(note).toMatchObject({
        title: metadata.title,
        title_key: metadata.titleKey,
        excerpt: metadata.excerpt,
        search_title: metadata.searchTitle,
        search_text: metadata.searchText,
        search_tags: metadata.searchTags,
      });
      expect(store.getTagKeysForNote(id)).toEqual([...metadata.tagKeys].sort());
    }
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

function createUpdateFixture(failAtMutation?: number): {
  driver: NodeSqliteDriver;
  faultDriver: FaultInjectingDriver;
  store: NoteStore;
  id: string;
  update: Uint8Array;
} {
  const { driver, store, clock } = createStore();
  const id = store.createNote('# Старое\n\n#старый/тег [[старое]]');
  const doc = store.loadDoc(id);
  const text = doc.getText('content');
  text.delete(0, text.length);
  text.insert(0, '# Новое\n\n#новый/тег [[новое]]');
  const faultDriver = new FaultInjectingDriver(driver, failAtMutation);
  return {
    driver,
    faultDriver,
    store: new NoteStore(faultDriver, () => 'unused-id', clock),
    id,
    update: Y.encodeStateAsUpdate(doc),
  };
}

function replaceNoteText(
  store: NoteStore,
  id: string,
  replacement: string,
): Uint8Array {
  const doc = store.loadDoc(id);
  const text = doc.getText('content');
  text.delete(0, text.length);
  text.insert(0, replacement);
  return Y.encodeStateAsUpdate(doc);
}

function snapshotNoteState(
  driver: NodeSqliteDriver,
  id: string,
): Record<string, unknown> {
  return {
    note: driver.prepare('SELECT * FROM notes WHERE id = ?').get(id),
    updates: driver
      .prepare(
        'SELECT sequence, update_blob, created_at FROM note_updates WHERE note_id = ? ORDER BY sequence',
      )
      .all(id),
    tags: driver
      .prepare('SELECT tag_key, display_name, color FROM tags ORDER BY tag_key')
      .all(),
    noteTags: driver
      .prepare(
        'SELECT note_id, tag_key FROM note_tags WHERE note_id = ? ORDER BY tag_key',
      )
      .all(id),
    links: driver
      .prepare(
        'SELECT source_note_id, target_key FROM note_links WHERE source_note_id = ? ORDER BY target_key',
      )
      .all(id),
  };
}

function ftsMatchCount(driver: NodeSqliteDriver, query: string): number {
  return (
    driver
      .prepare(
        'SELECT count(*) AS count FROM notes_fts WHERE notes_fts MATCH ?',
      )
      .get<{ count: number }>(query)?.count ?? 0
  );
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}
