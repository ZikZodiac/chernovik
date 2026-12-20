import schemaSql from '../../../../packages/core/schema.sql?raw';
import { generateDataset } from '../../../../packages/core/bench/dataset.mjs';
import { createBridgeDriver } from './bridge-driver.js';

interface SpikeHost {
  call(request: string): string;
  createDriver?(): ReturnType<typeof createBridgeDriver>;
  engineReady(): number;
  finish(result: string): void;
  memory(): string;
}

interface CoreApi {
  NoteStore: new (
    driver: ReturnType<typeof createBridgeDriver>,
    generateId: () => string,
    clock: { now: () => number },
  ) => {
    runInTransaction<T>(operation: () => T): T;
    createNote(text: string): string;
    loadDoc(id: string): {
      getText(name: string): {
        length: number;
        insert(index: number, value: string): void;
        delete(index: number, length: number): void;
      };
    };
    appendUpdate(
      id: string,
      update: Uint8Array,
      options?: { touch?: boolean },
    ): { changed: boolean };
    renameTag(from: string, to: string): { affectedNoteIds: string[] };
    propagateTitleChange(input: {
      noteId: string;
      oldTitle: string;
      newTitle: string;
    }): { affectedNoteIds: string[]; warning?: string };
  };
  encodeFullState(doc: unknown): Uint8Array;
  encodeStateVector(doc: unknown): Uint8Array;
  encodeDiff(doc: unknown, stateVector: Uint8Array): Uint8Array;
  extractMetadata(text: string): { links: unknown[]; tags: unknown[] };
  createNoteDoc(id: string, text?: string): unknown;
  docFromUpdates(id: string, updates: readonly Uint8Array[]): unknown;
  getText(doc: unknown): string;
  openDatabase(
    driver: ReturnType<typeof createBridgeDriver>,
    schema: string,
  ): void;
}

declare global {
  var ChernovikCore: CoreApi;
  var ChernovikBenchmark: { run(mode: string): string };
  var ChernovikSpikeHost: SpikeHost;
  var cherSpikeNow: () => number;
}

const NOTE_COUNT = 10_000;
const OPERATION_COUNT = 1_000;
const SAMPLE_COUNT = 5;
const FTS_SCHEMA_MARKER = 'CREATE VIRTUAL TABLE notes_fts USING fts5(';

function getBenchmarkSchema(): string {
  const markerIndex = schemaSql.indexOf(FTS_SCHEMA_MARKER);
  if (markerIndex < 0) {
    throw new Error('The core schema no longer contains its FTS5 table.');
  }
  return `${schemaSql.slice(0, markerIndex)}
CREATE TABLE notes_fts (
  rowid INTEGER PRIMARY KEY,
  search_title TEXT NOT NULL,
  search_text TEXT NOT NULL,
  search_tags TEXT NOT NULL
);
--#
CREATE TRIGGER notes_fts_insert AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts (rowid, search_title, search_text, search_tags)
  VALUES (new.fts_id, new.search_title, new.search_text, new.search_tags);
END;
--#
CREATE TRIGGER notes_fts_delete AFTER DELETE ON notes BEGIN
  DELETE FROM notes_fts WHERE rowid = old.fts_id;
END;
--#
CREATE TRIGGER notes_fts_update
AFTER UPDATE OF search_title, search_text, search_tags ON notes BEGIN
  UPDATE notes_fts
  SET search_title = new.search_title,
      search_text = new.search_text,
      search_tags = new.search_tags
  WHERE rowid = new.fts_id;
END;
--#`;
}

function now(): number {
  return globalThis.cherSpikeNow();
}

function measure<T>(operation: () => T): { elapsedMs: number; value: T } {
  const start = now();
  const value = operation();
  return { elapsedMs: now() - start, value };
}

function summarize(samples: number[]): { medianMs: number; p95Ms: number } {
  const sorted = [...samples].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return {
    medianMs:
      sorted.length % 2 === 0
        ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
        : (sorted[middle] ?? 0),
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
  };
}

function replaceTitle(
  core: CoreApi,
  store: InstanceType<CoreApi['NoteStore']>,
  id: string,
  title: string,
): void {
  const doc = store.loadDoc(id);
  const content = doc.getText('content');
  content.delete(0, content.length);
  content.insert(0, `# ${title}\n\nFixture note.`);
  store.appendUpdate(id, core.encodeFullState(doc), { touch: false });
}

function featureReport(core: CoreApi): Record<string, boolean> {
  const text = '# Ёж\n\n#ёлка\n\n[[Ссылка]]';
  const doc = core.createNoteDoc('feature-probe', text);
  const update = core.encodeFullState(doc);
  const restored = core.docFromUpdates('feature-probe', [update]);
  return {
    bigint: typeof BigInt === 'function' && BigInt(2) ** BigInt(53) > BigInt(1),
    cryptoGetRandomValues:
      typeof crypto !== 'undefined' &&
      typeof crypto.getRandomValues === 'function',
    intl: typeof Intl !== 'undefined',
    lezerAndYjsRoundTrip: (() => {
      const restoredText = core.getText(restored);
      const metadata = core.extractMetadata(restoredText);
      return (
        restoredText === text &&
        metadata.tags.length === 1 &&
        metadata.links.length === 1
      );
    })(),
    textDecoder: typeof TextDecoder === 'function',
    textEncoder: typeof TextEncoder === 'function',
    unicodePropertyEscapes: new RegExp('\\p{L}', 'u').test('Ж'),
  };
}

function run(mode: string): string {
  const core = globalThis.ChernovikCore;
  const host = globalThis.ChernovikSpikeHost;
  const startupMs = host.engineReady();
  const memoryBefore = JSON.parse(host.memory()) as Record<string, number>;
  const featureSupport = featureReport(core);

  const data = generateDataset() as {
    markdown: string;
    hasWikiLink: boolean;
  }[];
  if (data.length !== NOTE_COUNT) {
    throw new Error(
      `Expected ${NOTE_COUNT} generated notes, received ${data.length}.`,
    );
  }

  let metadataTagCount = 0;
  const metadataMeasurement = measure(() => {
    for (const note of data) {
      metadataTagCount += core.extractMetadata(note.markdown).tags.length;
    }
  });

  const driver =
    host.createDriver?.() ??
    createBridgeDriver((request) => host.call(request));
  core.openDatabase(driver, getBenchmarkSchema());
  let nextId = 0;
  const clock = { now: () => 1_800_000_000_000 + nextId };
  const store = new core.NoteStore(
    driver,
    () => `bench-note-${String(nextId++).padStart(5, '0')}`,
    clock,
  );
  const targetId = 'bench-note-00000';
  const sourceIds: string[] = [];

  store.runInTransaction(() => {
    for (let index = 0; index < data.length; index += 1) {
      const note = data[index];
      if (note === undefined) {
        throw new Error(`Missing benchmark note ${index}.`);
      }

      let markdown = note.markdown;
      if (index === 0) {
        markdown = '# Old target\n\nTarget note.\n\n#старый/раздел';
      } else {
        if (note.hasWikiLink) {
          markdown = markdown.replaceAll(
            '[[Целевая заметка]]',
            '[[Old target]]',
          );
          sourceIds.push(`bench-note-${String(index).padStart(5, '0')}`);
        }
        if (index < OPERATION_COUNT) {
          markdown += '\n\n#старый/раздел';
        }
      }
      store.createNote(markdown);
    }
  });

  if (sourceIds.length !== OPERATION_COUNT) {
    throw new Error(
      `Expected ${OPERATION_COUNT} incoming-link notes, received ${sourceIds.length}.`,
    );
  }

  const renameSamples: number[] = [];
  let renamedNoteCount = 0;
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    const from = index % 2 === 0 ? 'старый' : 'новый';
    const to = index % 2 === 0 ? 'новый' : 'старый';
    const measured = measure(() => store.renameTag(from, to));
    renamedNoteCount = measured.value.affectedNoteIds.length;
    renameSamples.push(measured.elapsedMs);
  }
  if (renamedNoteCount !== OPERATION_COUNT) {
    throw new Error(`renameTag changed ${renamedNoteCount} notes.`);
  }

  const propagationSamples: number[] = [];
  let propagatedNoteCount = 0;
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    const oldTitle = index % 2 === 0 ? 'Old target' : 'New target';
    const newTitle = index % 2 === 0 ? 'New target' : 'Old target';
    replaceTitle(core, store, targetId, newTitle);
    const measured = measure(() =>
      store.propagateTitleChange({
        noteId: targetId,
        oldTitle,
        newTitle,
      }),
    );
    propagatedNoteCount = measured.value.affectedNoteIds.length;
    propagationSamples.push(measured.elapsedMs);
  }
  if (propagatedNoteCount !== OPERATION_COUNT) {
    throw new Error(
      `propagateTitleChange changed ${propagatedNoteCount} notes.`,
    );
  }

  const longNotePrefix = '# Performance target\n\n';
  const appendId = store.createNote(
    `${longNotePrefix}${'т'.repeat(50_000 - longNotePrefix.length)}`,
  );
  const journalDoc = store.loadDoc(appendId);
  const journalText = journalDoc.getText('content');
  const insertJournalUpdate = driver.prepare(
    `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
     VALUES (?, ?, ?, ?)`,
  );
  for (let sequence = 2; sequence <= 50; sequence += 1) {
    const vector = core.encodeStateVector(journalDoc);
    journalText.insert(0, 'x');
    journalText.delete(0, 1);
    insertJournalUpdate.run(
      appendId,
      sequence,
      core.encodeDiff(journalDoc, vector),
      1_800_000_000_000 + sequence,
    );
  }

  const appendSamples: number[] = [];
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    const doc = store.loadDoc(appendId);
    const vector = core.encodeStateVector(doc);
    const content = doc.getText('content');
    const lastCharacter = core.getText(doc).slice(-1);
    content.delete(content.length - 1, 1);
    content.insert(content.length, lastCharacter === '!' ? '.' : '!');
    const update = core.encodeDiff(doc, vector);
    const measured = measure(() => store.appendUpdate(appendId, update));
    if (!measured.value.changed) {
      throw new Error('appendUpdate did not append a new Yjs update.');
    }
    appendSamples.push(measured.elapsedMs);
  }

  const result = {
    appendUpdate50k: summarize(appendSamples),
    dataset: { notes: NOTE_COUNT, operationNotes: OPERATION_COUNT },
    engine: mode,
    extractMetadata10k: { elapsedMs: metadataMeasurement.elapsedMs },
    featureSupport,
    memoryAfter: JSON.parse(host.memory()) as Record<string, number>,
    memoryBefore,
    metadataTags: metadataTagCount,
    propagateTitleChange1k: summarize(propagationSamples),
    propagatedNoteCount,
    renameTag1k: summarize(renameSamples),
    renamedNoteCount,
    startupMs,
  };

  driver.close();
  host.finish(JSON.stringify(result));
  return JSON.stringify(result);
}

globalThis.ChernovikBenchmark = { run };
