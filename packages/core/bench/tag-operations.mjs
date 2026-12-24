import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  buildTagEdits,
  createNoteDoc,
  createSqlMigration,
  encodeFullState,
  extractMetadata,
  getText,
  NoteStore,
  normalizeTagOperation,
  openDatabase,
} from '../dist/index.js';

class BenchSqliteDriver {
  #database;
  #transactionDepth = 0;
  #savepointSequence = 0;

  constructor(path) {
    this.#database = new DatabaseSync(path);
  }

  exec(sql) {
    this.#database.exec(sql);
  }

  prepare(sql) {
    const statement = this.#database.prepare(sql);
    return {
      run: (...parameters) => statement.run(...parameters),
      get: (...parameters) => statement.get(...parameters),
      all: (...parameters) => statement.all(...parameters),
    };
  }

  transaction(operation) {
    if (this.#transactionDepth > 0) {
      return this.#runNestedTransaction(operation);
    }

    this.#database.exec('BEGIN');
    this.#transactionDepth = 1;
    try {
      const result = operation();
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    } finally {
      this.#transactionDepth = 0;
    }
  }

  close() {
    this.#database.close();
  }

  #runNestedTransaction(operation) {
    const savepoint = `bench_${++this.#savepointSequence}`;
    this.#database.exec(`SAVEPOINT ${savepoint}`);
    this.#transactionDepth += 1;
    try {
      const result = operation();
      this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      this.#database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      throw error;
    } finally {
      this.#transactionDepth -= 1;
    }
  }
}

const noteCount = 5_000;
const taggedCount = 5_000;
const runCount = 3;
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const schemaV2Migration = createSqlMigration(
  2,
  readFileSync(new URL('../schema-v2.sql', import.meta.url), 'utf8'),
);
const driver = new BenchSqliteDriver(':memory:');
const timings = new Map([
  ['renameTag', []],
  ['moveTag', []],
  ['deleteTag', []],
]);

try {
  openDatabase(driver, schema, [schemaV2Migration]);
  const insertNote = driver.prepare(
    `INSERT INTO notes (
       id, title, title_key, excerpt, created_at, updated_at,
       search_title, search_text, search_tags
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertUpdate = driver.prepare(
    `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
     VALUES (?, 1, ?, ?)`,
  );
  const insertTag = driver.prepare(
    `INSERT INTO tags (tag_key, display_name) VALUES (?, ?)
     ON CONFLICT(tag_key) DO NOTHING`,
  );
  const insertNoteTag = driver.prepare(
    'INSERT INTO note_tags (note_id, tag_key) VALUES (?, ?)',
  );

  driver.transaction(() => {
    for (let index = 0; index < noteCount; index += 1) {
      const id = `benchmark-${index}`;
      const text =
        index < taggedCount
          ? `Заметка ${index} #old/topic\n\nТекст для измерения`
          : `Заметка ${index}\n\nТекст для измерения`;
      const metadata = extractMetadata(text);
      const update = encodeFullState(createNoteDoc(id, text));
      insertNote.run(
        id,
        metadata.title,
        metadata.titleKey,
        metadata.excerpt,
        index,
        index,
        metadata.searchTitle,
        metadata.searchText,
        metadata.searchTags,
      );
      insertUpdate.run(id, update, index);
      if (index < taggedCount) {
        insertTag.run('old/topic', 'old/topic');
        insertNoteTag.run(id, 'old/topic');
      }
    }
  });

  const store = new NoteStore(driver, () => 'unused', {
    now: () => 1_800_000_000_000,
  });
  const taggedIds = Array.from(
    { length: taggedCount },
    (_, index) => `benchmark-${index}`,
  );
  for (let run = 0; run < runCount; run += 1) {
    measure(
      'renameTag',
      () => store.renameTag('old', 'new'),
      () => store.renameTag('new', 'old'),
    );
    measure(
      'moveTag',
      () => store.moveTag('old', 'folder'),
      () => store.moveTag('folder/old', null),
    );
    measure(
      'deleteTag',
      () => store.deleteTag('old'),
      () => store.assignTag(taggedIds, 'old/topic'),
    );
  }

  const renameProfile = profileRename(store, taggedIds);
  console.log(
    `renameTag profile: load Yjs=${renameProfile.load.toFixed(2)} ms, parse=${renameProfile.parse.toFixed(2)} ms, apply=${renameProfile.apply.toFixed(2)} ms, db/write=${renameProfile.write.toFixed(2)} ms, total=${renameProfile.total.toFixed(2)} ms`,
  );

  for (const [operation, durations] of timings) {
    const worst = Math.max(...durations);
    console.log(
      `${operation}: ${noteCount} notes, ${taggedCount} tagged, runs=${durations.map((value) => value.toFixed(2)).join(', ')} ms, worst=${worst.toFixed(2)} ms`,
    );
    if (worst > 3_000) {
      console.warn(`${operation} exceeded the 3-second target.`);
    }
    if (worst >= 10_000) {
      throw new Error(`${operation} exceeded the 10-second refusal threshold.`);
    }
  }
} finally {
  driver.close();
}

function measure(operation, run, restore) {
  const start = performance.now();
  const result = run();
  const elapsedMilliseconds = performance.now() - start;
  if (result.affectedNoteIds.length !== taggedCount) {
    throw new Error(
      `${operation} expected ${taggedCount} changed notes, got ${result.affectedNoteIds.length}.`,
    );
  }
  timings.get(operation)?.push(elapsedMilliseconds);
  restore();
}

function profileRename(store, taggedIds) {
  store.renameTag('old', 'new');

  const texts = [];
  let start = performance.now();
  for (const id of taggedIds) {
    const doc = store.loadDoc(id);
    texts.push(getText(doc));
    doc.destroy();
  }
  const load = performance.now() - start;

  const metadata = [];
  start = performance.now();
  for (const text of texts) {
    metadata.push(extractMetadata(text));
  }
  const parse = performance.now() - start;

  const normalized = normalizeTagOperation({
    type: 'rename',
    from: 'new',
    to: 'renamed',
  });
  start = performance.now();
  for (let index = 0; index < texts.length; index += 1) {
    buildTagEdits(texts[index], metadata[index], normalized);
  }
  const apply = performance.now() - start;

  start = performance.now();
  store.renameTag('new', 'renamed');
  const total = performance.now() - start;

  store.renameTag('renamed', 'old');
  const write = Math.max(0, total - load - parse - apply);
  return { load, parse, apply, write, total };
}
