import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  createNoteIdGenerator,
  createSqlMigration,
  encodeFullState,
  NoteStore,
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
    const savepoint = `wiki_bench_${++this.#savepointSequence}`;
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

const sourceCount = 1_000;
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const schemaV2Migration = createSqlMigration(
  2,
  readFileSync(new URL('../schema-v2.sql', import.meta.url), 'utf8'),
);
const driver = new BenchSqliteDriver(':memory:');
let timestamp = 1_800_000_000_000;
const clock = { now: () => (timestamp += 1) };
const generateId = createNoteIdGenerator({
  clock,
  random: { fill: (bytes) => bytes.fill(7) },
});

try {
  openDatabase(driver, schema, [schemaV2Migration]);
  const store = new NoteStore(driver, generateId, clock);
  let targetId = '';
  driver.transaction(() => {
    targetId = store.createNote('# Old title');
    for (let index = 0; index < sourceCount; index += 1) {
      store.createNote(`# Источник ${index}\n\n[[Old title]]`);
    }
  });

  const targetDoc = store.loadDoc(targetId);
  const targetText = targetDoc.getText('content');
  targetText.delete(0, targetText.length);
  targetText.insert(0, '# New title');
  store.appendUpdate(targetId, encodeFullState(targetDoc));

  const start = performance.now();
  const result = store.propagateTitleChange({
    noteId: targetId,
    oldTitle: 'Old title',
    newTitle: 'New title',
  });
  const elapsedMilliseconds = performance.now() - start;
  if (result.affectedNoteIds.length !== sourceCount) {
    throw new Error(
      `Expected ${sourceCount} changed source notes, got ${result.affectedNoteIds.length}.`,
    );
  }
  if (elapsedMilliseconds >= 2_000) {
    throw new Error(
      'propagateTitleChange exceeded the 2-second acceptance limit.',
    );
  }
  console.log(
    `propagateTitleChange: ${sourceCount} notes, ${sourceCount} links, ${elapsedMilliseconds.toFixed(2)} ms`,
  );
} finally {
  driver.close();
}
