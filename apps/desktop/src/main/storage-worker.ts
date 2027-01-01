import { randomFillSync } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';

import {
  createNoteIdGenerator,
  encodeFullState,
  NoteNotFoundError,
  NoteStore,
  TagOperationError,
} from '@chernovik/core';
import type {
  NoteFlags,
  NoteListQuery,
  SearchOptions,
  TagOperation,
} from '@chernovik/core';
import { z } from 'zod';

import { strings } from '../shared/strings.js';
import { ipcContracts, type IpcError } from '../shared/ipc.js';
import {
  storageMessageSchema,
  type StorageChannel,
  type StorageMessage,
} from '../shared/storage-protocol.js';
import {
  DatabaseSchemaTooNewError,
  initializeSqliteDatabase,
  SqliteDriver,
} from './sqlite-driver.js';
import { createDerivedMetadataBackfillRunner } from './derived-metadata-backfill.js';
import schemaSql from '../../../../packages/core/schema.sql?raw';
import migrationSql from '../../../../packages/core/schema-v2.sql?raw';

const port = requireParentPort();

const workerDataSchema = z.object({ databasePath: z.string().min(1) }).strict();
const { databasePath } = workerDataSchema.parse(workerData);
type ListRequest = z.infer<(typeof ipcContracts)['notes:list']['request']>;
type SearchRequest = z.infer<(typeof ipcContracts)['notes:search']['request']>;
const clock = { now: () => Date.now() };
const pauseTitleMetadataReindex =
  import.meta.env.MODE === 'e2e' &&
  process.env.CHERNOVIK_E2E === '1' &&
  process.env.CHERNOVIK_E2E_PAUSE_TITLE_REINDEX === '1';
const createId = createNoteIdGenerator({
  clock,
  random: { fill: (bytes) => randomFillSync(bytes) },
});

let driver: SqliteDriver | undefined;
let store: NoteStore | undefined;
let initializationError: IpcError | undefined;
let closed = false;
const backfillRunner = createDerivedMetadataBackfillRunner({
  runBatch: () => {
    const noteStore = store;
    if (!noteStore) {
      throw new Error('Note store is not initialized.');
    }
    return noteStore.backfillDerivedMetadata({ batchSize: 50 });
  },
  onSkippedNotes: (failed) => {
    console.warn(
      'Derived metadata backfill could not parse notes in this batch:',
      failed,
    );
  },
  onStopped: () => {
    console.error(
      'Derived metadata backfill stopped after five consecutive failures; derived metadata remains pending.',
    );
  },
});
const titleMetadataReindexRunner = createDerivedMetadataBackfillRunner({
  runBatch: () => {
    const noteStore = store;
    if (!noteStore) {
      throw new Error('Note store is not initialized.');
    }
    const result = noteStore.reindexTitleMetadata({ batchSize: 50 });
    return { processed: result.processed, remaining: result.remaining };
  },
  onStopped: (error) => {
    const errorType = error instanceof Error ? error.name : typeof error;
    try {
      store?.markTitleMetadataReindexFailed();
    } catch (failure) {
      const failureType =
        failure instanceof Error ? failure.name : typeof failure;
      console.error(
        'Could not persist the title metadata reindex failure state.',
        failureType,
      );
    }
    console.error(
      'Title metadata reindex stopped after five consecutive failures; titles remain pending.',
      errorType,
    );
  },
});

void initializeSqliteDatabase(databasePath, schemaSql, migrationSql)
  .then((database) => {
    driver = database.driver;
    store = new NoteStore(driver, createId, clock);
    console.info(
      'SQLite runtime:',
      JSON.stringify({
        nodeVersion: process.versions.node,
        sqliteVersion: database.sqliteVersion,
        compileOptions: database.compileOptions,
        fts5: database.compileOptions.includes('ENABLE_FTS5'),
      }),
    );
    port.postMessage({
      type: 'ready',
      ok: true,
      sqliteVersion: database.sqliteVersion,
      compileOptions: database.compileOptions,
    });
    backfillRunner.start();
    if (!pauseTitleMetadataReindex) {
      titleMetadataReindexRunner.start();
    }
  })
  .catch((error: unknown) => {
    initializationError = getInitializationError(error);
    port.postMessage({ type: 'ready', ok: false, error: initializationError });
  });

port.on('message', (message: unknown) => {
  const parsed = storageMessageSchema.safeParse(message);
  if (!parsed.success) {
    console.error('Rejected an invalid internal storage-worker message.');
    return;
  }
  if (parsed.data.type === 'close') {
    closeDatabase();
    port.postMessage({
      type: 'response',
      requestId: parsed.data.requestId,
      ok: true,
      data: null,
    });
    port.close();
    return;
  }
  handleRequest(parsed.data);
});

function handleRequest(
  message: Extract<StorageMessage, { type: 'request' }>,
): void {
  if (initializationError) {
    port.postMessage({
      type: 'response',
      requestId: message.requestId,
      ok: false,
      error: initializationError,
    });
    return;
  }
  const noteStore = store;
  if (!noteStore) {
    port.postMessage({
      type: 'response',
      requestId: message.requestId,
      ok: false,
      error: {
        code: 'STORAGE_UNAVAILABLE',
        message: strings.storageUnavailable,
      },
    });
    return;
  }

  try {
    const data = performOperation(noteStore, message.channel, message.request);
    port.postMessage({
      type: 'response',
      requestId: message.requestId,
      ok: true,
      data,
    });
  } catch (error) {
    port.postMessage({
      type: 'response',
      requestId: message.requestId,
      ok: false,
      error: getOperationError(error),
    });
  }
}

function performOperation(
  noteStore: NoteStore,
  channel: StorageChannel,
  untrustedRequest: unknown,
): unknown {
  switch (channel) {
    case 'notes:create': {
      ipcContracts[channel].request.parse(untrustedRequest);
      return { id: noteStore.createNote() };
    }
    case 'notes:open': {
      const { id } = ipcContracts[channel].request.parse(untrustedRequest);
      const note = requireNote(noteStore, id);
      const doc = noteStore.loadDoc(id);
      try {
        return {
          id,
          state: encodeFullState(doc),
          flags: {
            pinned: note.isPinned,
            favorite: note.isFavorite,
            archived: note.isArchived,
          },
        };
      } finally {
        doc.destroy();
      }
    }
    case 'notes:appendUpdate': {
      const { id, update } =
        ipcContracts[channel].request.parse(untrustedRequest);
      noteStore.appendUpdate(id, update);
      const note = requireNote(noteStore, id);
      return { updatedAt: note.updatedAt };
    }
    case 'notes:list': {
      const request = ipcContracts[channel].request.parse(untrustedRequest);
      const page = noteStore.listNotes(toNoteListQuery(request));
      const tagsByNote = noteStore.getTagsForNotes(
        page.notes.map((note) => note.id),
      );
      return {
        ...page,
        notes: page.notes.map((note) => {
          const tags = tagsByNote.get(note.id) ?? [];
          return {
            ...note,
            tags: tags.slice(0, 10),
            ...(tags.length > 10 ? { tagCount: tags.length } : {}),
          };
        }),
      };
    }
    case 'notes:search': {
      const { query, ...options } =
        ipcContracts[channel].request.parse(untrustedRequest);
      return { results: noteStore.search(query, toSearchOptions(options)) };
    }
    case 'notes:navigationCounts': {
      const request = ipcContracts[channel].request.parse(untrustedRequest);
      return noteStore.getNavigationCounts(request);
    }
    case 'notes:setFlag': {
      const { id, flag, value } =
        ipcContracts[channel].request.parse(untrustedRequest);
      const note = requireNote(noteStore, id);
      const flags: NoteFlags = {
        pinned: note.isPinned,
        favorite: note.isFavorite,
        archived: note.isArchived,
        [flag]: value,
      };
      noteStore.setFlags([id], flags);
      return { id, flags };
    }
    case 'notes:trash': {
      const { id } = ipcContracts[channel].request.parse(untrustedRequest);
      noteStore.trashNotes([id]);
      return { id };
    }
    case 'notes:restore': {
      const { id } = ipcContracts[channel].request.parse(untrustedRequest);
      noteStore.restoreNotes([id]);
      return { id };
    }
    case 'notes:deleteForever': {
      const { id } = ipcContracts[channel].request.parse(untrustedRequest);
      const note = requireNote(noteStore, id);
      if (note.trashedAt === null) {
        throw new NoteNotTrashedError();
      }
      noteStore.deleteNotesPermanently([id]);
      return { deleted: true };
    }
    case 'tags:tree':
      ipcContracts[channel].request.parse(untrustedRequest);
      return noteStore.getTagTree();
    case 'tags:preview': {
      const { operation } =
        ipcContracts[channel].request.parse(untrustedRequest);
      return noteStore.previewTagOperation(operation as TagOperation);
    }
    case 'tags:assign': {
      const { noteIds, tag } =
        ipcContracts[channel].request.parse(untrustedRequest);
      return noteStore.assignTag(noteIds, tag);
    }
    case 'tags:rename': {
      const { from, to } =
        ipcContracts[channel].request.parse(untrustedRequest);
      return noteStore.renameTag(from, to);
    }
    case 'tags:move': {
      const { from, newParent } =
        ipcContracts[channel].request.parse(untrustedRequest);
      return noteStore.moveTag(from, newParent);
    }
    case 'tags:delete': {
      const { tag } = ipcContracts[channel].request.parse(untrustedRequest);
      return noteStore.deleteTag(tag);
    }
    case 'tags:setColor': {
      const { key, color } =
        ipcContracts[channel].request.parse(untrustedRequest);
      noteStore.setTagColor(key, color);
      return { key, color };
    }
  }
}

function requireNote(noteStore: NoteStore, id: string) {
  const note = noteStore.getNote(id);
  if (!note) {
    throw new NoteNotFoundError(id);
  }
  return note;
}

class NoteNotTrashedError extends Error {
  constructor() {
    super('Only a trashed note can be permanently deleted.');
    this.name = 'NoteNotTrashedError';
  }
}

function getInitializationError(error: unknown): IpcError {
  if (error instanceof DatabaseSchemaTooNewError) {
    return {
      code: 'DATABASE_NEWER',
      message: strings.databaseSchemaTooNew,
    };
  }
  console.error('Failed to initialize the note database.');
  return { code: 'STORAGE_ERROR', message: strings.storageError };
}

function getOperationError(error: unknown): IpcError {
  if (error instanceof TagOperationError) {
    return {
      code: error.code,
      message:
        error.code === 'INVALID_TAG_NAME'
          ? strings.tagInvalidName
          : strings.tagCycle,
    };
  }
  if (error instanceof NoteNotFoundError) {
    return { code: 'NOTE_NOT_FOUND', message: strings.noteNotFound };
  }
  if (error instanceof NoteNotTrashedError) {
    return { code: 'NOTE_NOT_TRASHED', message: strings.noteNotTrashed };
  }
  console.error('A note storage operation failed.');
  return { code: 'STORAGE_ERROR', message: strings.storageError };
}

function closeDatabase(): void {
  if (closed) {
    return;
  }
  closed = true;
  backfillRunner.close();
  titleMetadataReindexRunner.close();
  driver?.close();
}

function toNoteListQuery(request: ListRequest): NoteListQuery {
  const { filter, sort, cursor, limit } = request;
  return {
    ...(filter === undefined ? {} : { filter }),
    ...(sort === undefined ? {} : { sort }),
    ...(limit === undefined ? {} : { limit }),
    ...(cursor === undefined
      ? {}
      : {
          cursor: {
            filter: cursor.filter,
            sort: cursor.sort,
            pinned: cursor.pinned,
            sortValue: cursor.sortValue,
            ftsId: cursor.ftsId,
            ...(cursor.updatedAt === undefined
              ? {}
              : { updatedAt: cursor.updatedAt }),
          },
        }),
  };
}

function toSearchOptions(options: Omit<SearchRequest, 'query'>): SearchOptions {
  const { filter, limit, prefix } = options;
  return {
    ...(filter === undefined ? {} : { filter }),
    ...(limit === undefined ? {} : { limit }),
    ...(prefix === undefined ? {} : { prefix }),
  };
}

function requireParentPort(): NonNullable<typeof parentPort> {
  if (!parentPort) {
    throw new Error('Storage worker requires a parent port.');
  }
  return parentPort;
}
