import * as Y from 'yjs';
import type { Clock } from '../ids.js';
import {
  applyUpdate,
  createNoteDoc,
  docFromUpdates,
  encodeFullState,
  getText,
} from '../note-doc.js';
import { extractMetadata } from '../markdown/metadata.js';
import type { NoteMetadata } from '../markdown/metadata.js';
import type { SqlDriver } from '../db/sql-driver.js';

const MAX_UPDATE_COUNT = 200;
const MAX_UPDATE_BYTES = 1024 * 1024;

export interface NoteRecord {
  id: string;
  title: string;
  titleKey: string;
  excerpt: string;
  createdAt: number;
  updatedAt: number;
  isPinned: boolean;
  isFavorite: boolean;
  isArchived: boolean;
  trashedAt: number | null;
}

export interface AppendUpdateOptions {
  touch?: boolean;
}

export interface AppendUpdateResult {
  changed: boolean;
  textChanged: boolean;
}

export interface NoteFlags {
  pinned: boolean;
  favorite: boolean;
  archived: boolean;
}

interface UpdateRow {
  sequence: number;
  update_blob: Uint8Array;
}

interface NoteRow {
  id: string;
  title: string;
  title_key: string;
  excerpt: string;
  created_at: number;
  updated_at: number;
  is_pinned: number;
  is_favorite: number;
  is_archived: number;
  trashed_at: number | null;
}

export class NoteNotFoundError extends Error {
  constructor(id: string) {
    super(`Note not found: ${id}`);
    this.name = 'NoteNotFoundError';
  }
}

export class NoteStore {
  constructor(
    private readonly driver: SqlDriver,
    private readonly generateId: () => string,
    private readonly clock: Clock,
  ) {}

  createNote(initialText = ''): string {
    const id = this.generateId();
    const timestamp = this.now();
    const doc = createNoteDoc(id, initialText);
    const update = encodeFullState(doc);
    const metadata = extractMetadata(initialText);

    this.driver.transaction(() => {
      this.driver
        .prepare(
          `INSERT INTO notes (
            id, title, title_key, excerpt, created_at, updated_at,
            search_title, search_text, search_tags
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          metadata.title,
          metadata.titleKey,
          metadata.excerpt,
          timestamp,
          timestamp,
          metadata.searchTitle,
          metadata.searchText,
          metadata.searchTags,
        );
      this.driver
        .prepare(
          `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(id, 1, update, timestamp);
      this.replaceTags(id, metadata);
      this.replaceLinks(id, metadata);
    });

    return id;
  }

  getNote(id: string): NoteRecord | undefined {
    const row = this.driver
      .prepare(
        `SELECT id, title, title_key, excerpt, created_at, updated_at,
                is_pinned, is_favorite, is_archived, trashed_at
         FROM notes WHERE id = ?`,
      )
      .get<NoteRow>(id);
    return row === undefined ? undefined : mapNote(row);
  }

  loadDoc(id: string): Y.Doc {
    const exists = this.getNote(id);
    if (exists === undefined) {
      throw new NoteNotFoundError(id);
    }
    const updates = this.readUpdates(id);
    return docFromUpdates(
      id,
      updates.map((row) => row.update_blob),
    );
  }

  appendUpdate(
    id: string,
    update: Uint8Array,
    options: AppendUpdateOptions = {},
  ): AppendUpdateResult {
    return this.driver.transaction(() => {
      const currentNote = this.getNote(id);
      if (currentNote === undefined) {
        throw new NoteNotFoundError(id);
      }

      const rows = this.readUpdates(id);
      const previousDoc = docFromUpdates(
        id,
        rows.map((row) => row.update_blob),
      );
      const nextDoc = docFromUpdates(
        id,
        rows.map((row) => row.update_blob),
      );
      applyUpdate(nextDoc, update);

      const stateChanged = !sameState(previousDoc, nextDoc);
      const alreadyJournaled = rows.some((row) =>
        bytesEqual(row.update_blob, update),
      );
      if (!stateChanged && alreadyJournaled) {
        return { changed: false, textChanged: false };
      }

      const previousText = getText(previousDoc);
      const nextText = getText(nextDoc);
      const textChanged = previousText !== nextText;
      const nextSequence = (rows.at(-1)?.sequence ?? 0) + 1;
      this.driver
        .prepare(
          `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(id, nextSequence, update, this.now());

      if (textChanged) {
        const metadata = extractMetadata(nextText);
        this.saveMetadata(id, metadata, options.touch !== false);
        this.replaceTags(id, metadata);
        this.replaceLinks(id, metadata);
      }

      this.compactWhenNeeded(id);
      return { changed: true, textChanged };
    });
  }

  compactNote(id: string): void {
    this.driver.transaction(() => {
      this.ensureNoteExists(id);
      this.compactNoteInTransaction(id);
    });
  }

  setFlags(ids: readonly string[], flags: NoteFlags): void {
    const uniqueIds = [...new Set(ids)];
    this.driver.transaction(() => {
      this.ensureNotesExist(uniqueIds);
      const update = this.driver.prepare(
        `UPDATE notes SET
           is_pinned = ?, is_favorite = ?, is_archived = ?
         WHERE id = ?`,
      );
      for (const id of uniqueIds) {
        update.run(
          flags.pinned ? 1 : 0,
          flags.favorite ? 1 : 0,
          flags.archived ? 1 : 0,
          id,
        );
      }
    });
  }

  trashNotes(ids: readonly string[]): void {
    const uniqueIds = [...new Set(ids)];
    this.driver.transaction(() => {
      this.ensureNotesExist(uniqueIds);
      if (uniqueIds.length === 0) {
        return;
      }
      const timestamp = this.now();
      const update = this.driver.prepare(
        'UPDATE notes SET trashed_at = ? WHERE id = ? AND trashed_at IS NULL',
      );
      for (const id of uniqueIds) {
        update.run(timestamp, id);
      }
    });
  }

  restoreNotes(ids: readonly string[]): void {
    const uniqueIds = [...new Set(ids)];
    this.driver.transaction(() => {
      this.ensureNotesExist(uniqueIds);
      const update = this.driver.prepare(
        'UPDATE notes SET trashed_at = NULL WHERE id = ?',
      );
      for (const id of uniqueIds) {
        update.run(id);
      }
    });
  }

  deleteNotesPermanently(ids: readonly string[]): number {
    const uniqueIds = [...new Set(ids)];
    return this.driver.transaction(() => {
      this.ensureNotesExist(uniqueIds);
      const remove = this.driver.prepare('DELETE FROM notes WHERE id = ?');
      let deleted = 0;
      for (const id of uniqueIds) {
        deleted += Number(remove.run(id).changes);
      }
      this.deleteOrphanTags();
      return deleted;
    });
  }

  emptyTrash(): number {
    return this.driver.transaction(() => {
      const result = this.driver
        .prepare('DELETE FROM notes WHERE trashed_at IS NOT NULL')
        .run();
      this.deleteOrphanTags();
      return Number(result.changes);
    });
  }

  private saveMetadata(
    id: string,
    metadata: NoteMetadata,
    touch: boolean,
  ): void {
    const timestamp = touch ? this.now() : null;
    this.driver
      .prepare(
        `UPDATE notes SET
           title = ?, title_key = ?, excerpt = ?,
           search_title = ?, search_text = ?, search_tags = ?,
           updated_at = CASE WHEN ? THEN ? ELSE updated_at END
         WHERE id = ?`,
      )
      .run(
        metadata.title,
        metadata.titleKey,
        metadata.excerpt,
        metadata.searchTitle,
        metadata.searchText,
        metadata.searchTags,
        touch ? 1 : 0,
        timestamp,
        id,
      );
  }

  private replaceTags(id: string, metadata: NoteMetadata): void {
    const tagByKey = new Map<string, string>();
    for (const tag of metadata.tags) {
      if (!tagByKey.has(tag.key)) {
        tagByKey.set(tag.key, tag.display);
      }
    }

    this.driver.prepare('DELETE FROM note_tags WHERE note_id = ?').run(id);
    const insertTag = this.driver.prepare(
      `INSERT INTO tags (tag_key, display_name) VALUES (?, ?)
       ON CONFLICT(tag_key) DO NOTHING`,
    );
    const insertNoteTag = this.driver.prepare(
      'INSERT INTO note_tags (note_id, tag_key) VALUES (?, ?)',
    );
    for (const [key, display] of tagByKey) {
      insertTag.run(key, display);
      insertNoteTag.run(id, key);
    }
    this.deleteOrphanTags();
  }

  private replaceLinks(id: string, metadata: NoteMetadata): void {
    this.driver
      .prepare('DELETE FROM note_links WHERE source_note_id = ?')
      .run(id);
    const insert = this.driver.prepare(
      'INSERT INTO note_links (source_note_id, target_key) VALUES (?, ?)',
    );
    for (const targetKey of new Set(
      metadata.links.map((link) => link.targetKey),
    )) {
      insert.run(id, targetKey);
    }
  }

  private deleteOrphanTags(): void {
    this.driver.exec(
      `DELETE FROM tags AS t
       WHERE NOT EXISTS (
         SELECT 1 FROM note_tags AS nt
         WHERE nt.tag_key = t.tag_key
            OR (nt.tag_key >= t.tag_key || '/'
                AND nt.tag_key < t.tag_key || '0')
       )`,
    );
  }

  private readUpdates(id: string): UpdateRow[] {
    return this.driver
      .prepare(
        `SELECT sequence, update_blob FROM note_updates
         WHERE note_id = ? ORDER BY sequence`,
      )
      .all<UpdateRow>(id);
  }

  private compactWhenNeeded(id: string): void {
    const rows = this.readUpdates(id);
    const byteCount = rows.reduce(
      (total, row) => total + row.update_blob.byteLength,
      0,
    );
    if (rows.length > MAX_UPDATE_COUNT || byteCount > MAX_UPDATE_BYTES) {
      this.compactNoteInTransaction(id);
    }
  }

  private compactNoteInTransaction(id: string): void {
    const rows = this.readUpdates(id);
    if (rows.length === 0) {
      return;
    }

    const before = docFromUpdates(
      id,
      rows.map((row) => row.update_blob),
    );
    if (
      before.store.pendingStructs !== null ||
      before.store.pendingDs !== null
    ) {
      throw new Error(`Cannot compact a note with pending Yjs updates: ${id}`);
    }
    const snapshot = encodeFullState(before);
    const after = docFromUpdates(id, [snapshot]);
    if (!sameState(before, after) || getText(before) !== getText(after)) {
      throw new Error(`Yjs journal compaction changed note state: ${id}`);
    }

    const sequence = (rows.at(-1)?.sequence ?? 0) + 1;
    this.driver.prepare('DELETE FROM note_updates WHERE note_id = ?').run(id);
    this.driver
      .prepare(
        `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(id, sequence, snapshot, this.now());
  }

  private ensureNoteExists(id: string): void {
    if (this.getNote(id) === undefined) {
      throw new NoteNotFoundError(id);
    }
  }

  private ensureNotesExist(ids: readonly string[]): void {
    for (const id of ids) {
      this.ensureNoteExists(id);
    }
  }

  private now(): number {
    const timestamp = this.clock.now();
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
      throw new RangeError('Clock value must be a non-negative safe integer.');
    }
    return timestamp;
  }
}

function mapNote(row: NoteRow): NoteRecord {
  return {
    id: row.id,
    title: row.title,
    titleKey: row.title_key,
    excerpt: row.excerpt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isPinned: row.is_pinned === 1,
    isFavorite: row.is_favorite === 1,
    isArchived: row.is_archived === 1,
    trashedAt: row.trashed_at,
  };
}

function sameState(left: Y.Doc, right: Y.Doc): boolean {
  return (
    bytesEqual(Y.encodeStateVector(left), Y.encodeStateVector(right)) &&
    Y.equalDeleteSets(
      Y.createDeleteSetFromStructStore(left.store),
      Y.createDeleteSetFromStructStore(right.store),
    )
  );
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}
