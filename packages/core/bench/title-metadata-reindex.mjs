import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createSqlMigration, NoteStore, openDatabase } from '../dist/index.js';

const noteCount = 10_000;
const largeNoteLength = 130_000;
const batchSize = 1_000;
const targetMs = 15_000;
const failureMs = targetMs * 2;
const userDataDirectory = mkdtempSync(
  join(tmpdir(), 'chernovik-title-reindex-bench-'),
);
const databaseDirectory = join(userDataDirectory, 'library');
const databasePath = join(databaseDirectory, 'chernovik.db');
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const schemaV2Migration = createSqlMigration(
  2,
  readFileSync(new URL('../schema-v2.sql', import.meta.url), 'utf8'),
);
let driver;

function openStore() {
  driver = new BenchSqliteDriver(databasePath);
  openDatabase(driver, schema, [schemaV2Migration]);
  let noteSequence = 0;
  return new NoteStore(driver, () => `title-bench-${noteSequence++}`, {
    now: () => 1_800_000_000_000,
  });
}

function seedDatabase(store) {
  const title = 'Длинная заметка';
  const largeText = `${title}\n${'x'.repeat(largeNoteLength - title.length - 1)}`;
  if (largeText.length !== largeNoteLength) {
    throw new Error('The large title benchmark note has an unexpected length.');
  }

  let largeNoteId = '';
  store.runInTransaction(() => {
    for (let index = 0; index < noteCount; index += 1) {
      const text =
        index === 0
          ? largeText
          : `Заметка ${index}\nСинтетическое содержимое ${index}`;
      const id = store.createNote(text);
      if (index === 0) {
        largeNoteId = id;
      }
    }
  });

  driver
    .prepare(
      `UPDATE notes SET title = 'устаревший заголовок',
         title_key = 'устаревший заголовок',
         excerpt = 'устаревший фрагмент',
         search_title = 'устаревший заголовок'`,
    )
    .run();
  driver
    .prepare('DELETE FROM settings WHERE key IN (?, ?, ?)')
    .run(
      'title_metadata_version',
      'title_metadata_cursor',
      'title_metadata_reindex_failed',
    );
  return { largeNoteId };
}

function runBenchmark() {
  mkdirSync(databaseDirectory, { recursive: true });
  try {
    const seededStore = openStore();
    const { largeNoteId } = seedDatabase(seededStore);
    driver.close();

    let store = openStore();
    const startedAt = performance.now();
    const firstBatch = store.reindexTitleMetadata({ batchSize });
    if (!firstBatch.pending || firstBatch.processed !== batchSize) {
      throw new Error(
        `Expected an interrupted partial reindex after ${batchSize} notes.`,
      );
    }
    driver.close();

    store = openStore();
    let result = firstBatch;
    let resumedProcessed = 0;
    while (result.pending) {
      result = store.reindexTitleMetadata({ batchSize });
      resumedProcessed += result.processed;
      if (result.pending && result.processed === 0) {
        throw new Error('Title metadata reindex stopped making progress.');
      }
    }
    const durationMs = performance.now() - startedAt;
    const summary = {
      noteCount,
      largeNoteCharacters: largeNoteLength,
      interruptedAfter: firstBatch.processed,
      resumedProcessed,
      durationMs: Number(durationMs.toFixed(2)),
      targetMs,
      failureMs,
      userDataDirectory: 'isolated temporary userData',
    };
    const status =
      durationMs > failureMs ? 'FAIL' : durationMs > targetMs ? 'WARN' : 'PASS';
    console.log(
      `TITLE_METADATA_REINDEX_BENCHMARK ${status} ${JSON.stringify(summary)}`,
    );
    if (durationMs > targetMs) {
      console.warn(
        `Title metadata reindex exceeded the ${targetMs} ms target.`,
      );
    }
    if (durationMs > failureMs) {
      throw new Error(
        `Title metadata reindex exceeded the ${failureMs} ms hard limit.`,
      );
    }

    const remainingOldTitles =
      driver
        .prepare(
          "SELECT count(*) AS count FROM notes WHERE title = 'устаревший заголовок'",
        )
        .get()?.count ?? -1;
    const largeNoteTitle = driver
      .prepare('SELECT title FROM notes WHERE id = ?')
      .get(largeNoteId)?.title;
    const totalNotes =
      driver.prepare('SELECT count(*) AS count FROM notes').get()?.count ?? -1;
    if (
      result.remaining !== 0 ||
      remainingOldTitles !== 0 ||
      largeNoteTitle !== 'Длинная заметка' ||
      totalNotes !== noteCount
    ) {
      throw new Error('Title metadata reindex benchmark verification failed.');
    }
  } finally {
    driver?.close();
    rmSync(userDataDirectory, { recursive: true, force: true });
  }
}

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
      const savepoint = `title_bench_${++this.#savepointSequence}`;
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
}

runBenchmark();
