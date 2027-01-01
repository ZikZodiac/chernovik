import * as Y from 'yjs';
import type { Clock } from '../ids.js';
import {
  applyUpdate,
  createNoteDoc,
  docFromUpdates,
  encodeFullState,
  getText,
} from '../note-doc.js';
import {
  extractMetadata,
  foldForSearch,
  normalizeKey,
} from '../markdown/metadata.js';
import { isValidWikiTarget } from '../markdown/parser.js';
import type { NoteMetadata } from '../markdown/metadata.js';
import type { SqlDriver } from '../db/sql-driver.js';
import { editNoteText } from './edit-note-text.js';
import type { EditNoteTextMeasure } from './edit-note-text.js';
import {
  buildTagEdits,
  getOperationNoteIds,
  getTagOperationSource,
  normalizeTag,
  normalizeTagOperation,
  previewTagOperation as createTagOperationPreview,
} from './tag-operations.js';
import type {
  TagOperation,
  TagOperationPreview,
  TagOperationResult,
} from './tag-operations.js';
import { buildTitleChangeEdits, getBacklinkContext } from './wiki-links.js';
import type {
  BacklinkRecord,
  LinkResolution,
  PropagateTitleChangeInput,
  PropagateTitleChangePlan,
  PropagateTitleChangeResult,
  ResolvedNoteLink,
  UnresolvedLink,
} from './wiki-links.js';

const MAX_UPDATE_COUNT = 200;
const MAX_UPDATE_BYTES = 1024 * 1024;
const TITLE_METADATA_VERSION = '1';
const TITLE_METADATA_VERSION_KEY = 'title_metadata_version';
const TITLE_METADATA_CURSOR_KEY = 'title_metadata_cursor';
const TITLE_METADATA_FAILURE_KEY = 'title_metadata_reindex_failed';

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
  deferOrphanCleanup?: boolean;
}

export interface CreateNoteOptions {
  createdAt?: number;
  updatedAt?: number;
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

export type NoteListFilter =
  | 'all'
  | 'favorite'
  | 'archive'
  | 'trash'
  | 'untagged'
  | 'tasks'
  | 'pinned'
  | { tag: string }
  | { activeBetween: { from: number; to: number } };

export type NoteSortOrder = 'title' | 'created' | 'updated';

export interface NoteListCursor {
  filter: string;
  sort: NoteSortOrder | 'trash';
  pinned: number;
  sortValue: number | string;
  updatedAt?: number;
  ftsId: number;
}

export interface NoteListQuery {
  filter?: NoteListFilter;
  sort?: NoteSortOrder;
  limit?: number;
  cursor?: NoteListCursor;
}

export interface NoteListPage {
  notes: NoteRecord[];
  nextCursor?: NoteListCursor;
  derivedMetadataPending: boolean;
  titleMetadataPending: boolean;
}

export interface NavigationCounts {
  all: number;
  untagged: number;
  tasks: number;
  today: number;
  pinned: number;
  archive: number;
  trash: number;
}

export interface NavigationCountsResult {
  counts: NavigationCounts;
  derivedMetadataPending: boolean;
  titleMetadataPending: boolean;
  titleMetadataFailed: boolean;
}

export interface BackfillDerivedMetadataResult {
  processed: number;
  failed: number;
  remaining: number;
}

export interface ReindexTitleMetadataResult {
  processed: number;
  remaining: number;
  pending: boolean;
}

export interface NavigationCountsOptions {
  today: { from: number; to: number };
}

export interface SearchOptions {
  filter?: NoteListFilter;
  limit?: number;
  prefix?: boolean;
}

export interface SearchResult extends NoteRecord {
  snippet: string;
}

export interface TagTreeNode {
  key: string;
  displayName: string;
  color: string | null;
  count: number;
  children: TagTreeNode[];
}

export interface NoteTag {
  key: string;
  displayName: string;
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

interface ListRow extends NoteRow {
  fts_id: number;
}

interface TagRow {
  tag_key: string;
  display_name: string;
  color: string | null;
}

interface MutableTagTreeNode extends TagTreeNode {
  children: MutableTagTreeNode[];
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
    private readonly measureTagOperationPhase?: EditNoteTextMeasure,
  ) {}

  /**
   * Runs synchronous NoteStore operations in one transaction. Each nested
   * NoteStore operation participates through the driver's savepoints.
   */
  runInTransaction<T>(fn: () => T): T {
    return this.driver.transaction(fn);
  }

  createNote(initialText = '', options: CreateNoteOptions = {}): string {
    const fallbackTimestamp =
      options.createdAt === undefined || options.updatedAt === undefined
        ? this.now()
        : undefined;
    const createdAt = options.createdAt ?? fallbackTimestamp;
    const updatedAt = options.updatedAt ?? fallbackTimestamp;
    if (
      createdAt === undefined ||
      updatedAt === undefined ||
      !Number.isSafeInteger(createdAt) ||
      createdAt < 0 ||
      !Number.isSafeInteger(updatedAt) ||
      updatedAt < createdAt
    ) {
      throw new RangeError(
        'Note timestamps must be non-negative safe integers with updatedAt >= createdAt.',
      );
    }

    const id = this.generateId();
    const doc = createNoteDoc(id, initialText);
    const update = encodeFullState(doc);
    const metadata = extractMetadata(initialText);

    this.driver.transaction(() => {
      const noteCount =
        this.driver
          .prepare('SELECT count(*) AS count FROM notes')
          .get<{ count: number }>()?.count ?? 0;
      if (
        noteCount === 0 &&
        this.getSetting(TITLE_METADATA_VERSION_KEY) === undefined
      ) {
        this.setSetting(TITLE_METADATA_VERSION_KEY, TITLE_METADATA_VERSION);
        this.driver
          .prepare('DELETE FROM settings WHERE key IN (?, ?)')
          .run(TITLE_METADATA_CURSOR_KEY, TITLE_METADATA_FAILURE_KEY);
      }
      this.driver
        .prepare(
          `INSERT INTO notes (
            id, title, title_key, excerpt, created_at, updated_at,
            search_title, search_text, search_tags, open_task_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          metadata.title,
          metadata.titleKey,
          metadata.excerpt,
          createdAt,
          updatedAt,
          metadata.searchTitle,
          metadata.searchText,
          metadata.searchTags,
          metadata.openTaskCount,
        );
      this.driver
        .prepare(
          `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(id, 1, update, createdAt);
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
      const hasPendingUpdate =
        nextDoc.store.pendingStructs !== null ||
        nextDoc.store.pendingDs !== null;
      if (!stateChanged && (!hasPendingUpdate || alreadyJournaled)) {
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
        this.replaceTags(id, metadata, options.deferOrphanCleanup === true);
        this.replaceLinks(id, metadata);
      } else if (this.isDerivedMetadataPending(id)) {
        this.saveOpenTaskCount(id, extractMetadata(nextText).openTaskCount);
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

  /**
   * Lists notes with stable keyset pagination. The "all" filter excludes both
   * archived and trashed notes; "recent" is represented by all + updated sort.
   */
  listNotes(query: NoteListQuery = {}): NoteListPage {
    const filter = query.filter ?? 'all';
    const filterKey = getFilterKey(filter);
    const sort: NoteSortOrder | 'trash' =
      filter === 'trash' ? 'trash' : (query.sort ?? 'updated');
    const limit = validateLimit(query.limit);
    if (
      query.cursor !== undefined &&
      (query.cursor.filter !== filterKey || query.cursor.sort !== sort)
    ) {
      throw new Error(
        'List cursor does not match the requested filter and sort.',
      );
    }
    if (query.cursor !== undefined) {
      validateCursor(query.cursor);
    }

    const where: string[] = [];
    const parameters: unknown[] = [];
    addFilterConditions(filter, where, parameters);
    if (query.cursor !== undefined) {
      addCursorCondition(query.cursor, where, parameters);
    }

    const rows = this.driver
      .prepare(
        `SELECT n.id, n.title, n.title_key, n.excerpt, n.created_at,
                n.updated_at, n.is_pinned, n.is_favorite, n.is_archived,
                n.trashed_at, n.fts_id
         FROM notes AS n
         WHERE ${where.join(' AND ')}
         ORDER BY ${getOrderBy(sort)}
         LIMIT ?`,
      )
      .all<ListRow>(...parameters, limit + 1);
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const notes = pageRows.map(mapNote);
    const lastRow = pageRows.at(-1);
    const nextCursor =
      hasMore && lastRow !== undefined
        ? {
            filter: filterKey,
            sort,
            pinned: lastRow.is_pinned,
            sortValue:
              sort === 'title'
                ? lastRow.title_key
                : sort === 'trash'
                  ? (lastRow.trashed_at ?? 0)
                  : sort === 'created'
                    ? lastRow.created_at
                    : lastRow.updated_at,
            ...(sort === 'trash' ? { updatedAt: lastRow.updated_at } : {}),
            ftsId: lastRow.fts_id,
          }
        : undefined;
    return {
      notes,
      ...(nextCursor === undefined ? {} : { nextCursor }),
      derivedMetadataPending: this.hasPendingDerivedMetadata(),
      titleMetadataPending: this.isTitleMetadataPending(),
    };
  }

  getNavigationCounts(
    options: NavigationCountsOptions,
  ): NavigationCountsResult {
    validateActiveBetween(options.today);
    const row = this.driver
      .prepare(
        `SELECT
           COUNT(CASE WHEN trashed_at IS NULL AND is_archived = 0
                      THEN 1 END) AS all_count,
           COUNT(CASE WHEN trashed_at IS NULL AND is_archived = 0
                           AND NOT EXISTS (
                             SELECT 1 FROM note_tags
                             WHERE note_tags.note_id = notes.id
                           )
                      THEN 1 END) AS untagged_count,
           COUNT(CASE WHEN trashed_at IS NULL AND is_archived = 0
                           AND open_task_count > 0
                      THEN 1 END) AS tasks_count,
           COUNT(CASE WHEN trashed_at IS NULL AND is_archived = 0
                           AND ((created_at >= ? AND created_at < ?)
                             OR (updated_at >= ? AND updated_at < ?))
                      THEN 1 END) AS today_count,
           COUNT(CASE WHEN trashed_at IS NULL AND is_archived = 0
                           AND is_pinned = 1
                      THEN 1 END) AS pinned_count,
           COUNT(CASE WHEN trashed_at IS NULL AND is_archived = 1
                      THEN 1 END) AS archive_count,
           COUNT(CASE WHEN trashed_at IS NOT NULL
                      THEN 1 END) AS trash_count,
           COUNT(CASE WHEN open_task_count = -1 THEN 1 END) AS pending_count
         FROM notes`,
      )
      .get<{
        all_count: number;
        untagged_count: number;
        tasks_count: number;
        today_count: number;
        pinned_count: number;
        archive_count: number;
        trash_count: number;
        pending_count: number;
      }>(
        options.today.from,
        options.today.to,
        options.today.from,
        options.today.to,
      );
    if (row === undefined) {
      throw new Error('Unable to read navigation counts.');
    }
    return {
      counts: {
        all: row.all_count,
        untagged: row.untagged_count,
        tasks: row.tasks_count,
        today: row.today_count,
        pinned: row.pinned_count,
        archive: row.archive_count,
        trash: row.trash_count,
      },
      derivedMetadataPending: row.pending_count > 0,
      titleMetadataPending: this.isTitleMetadataPending(),
      titleMetadataFailed: this.isTitleMetadataReindexFailed(),
    };
  }

  backfillDerivedMetadata({
    batchSize,
  }: {
    batchSize: number;
  }): BackfillDerivedMetadataResult {
    if (!Number.isSafeInteger(batchSize) || batchSize <= 0) {
      throw new RangeError(
        'Backfill batch size must be a positive safe integer.',
      );
    }
    return this.driver.transaction(() => {
      const rows = this.driver
        .prepare(
          `SELECT id FROM notes
           WHERE open_task_count = -1
           ORDER BY fts_id
           LIMIT ?`,
        )
        .all<{ id: string }>(batchSize);
      const update = this.driver.prepare(
        'UPDATE notes SET open_task_count = ? WHERE id = ? AND open_task_count = -1',
      );
      let failed = 0;
      for (const { id } of rows) {
        const updates = this.readUpdates(id).map((row) => row.update_blob);
        const doc = createNoteDoc(id);
        let openTaskCount: number;
        try {
          for (const updateBlob of updates) {
            applyUpdate(doc, updateBlob);
          }
          openTaskCount = extractMetadata(getText(doc)).openTaskCount;
        } catch {
          openTaskCount = 0;
          failed += 1;
        } finally {
          doc.destroy();
        }
        update.run(openTaskCount, id);
      }
      const remaining =
        this.driver
          .prepare(
            'SELECT count(*) AS count FROM notes WHERE open_task_count = -1',
          )
          .get<{ count: number }>()?.count ?? 0;
      return { processed: rows.length, failed, remaining };
    });
  }

  reindexTitleMetadata({
    batchSize,
  }: {
    batchSize: number;
  }): ReindexTitleMetadataResult {
    if (!Number.isSafeInteger(batchSize) || batchSize <= 0) {
      throw new RangeError(
        'Title metadata reindex batch size must be a positive safe integer.',
      );
    }

    return this.driver.transaction(() => {
      const version = this.getSetting(TITLE_METADATA_VERSION_KEY);
      if (version === TITLE_METADATA_VERSION) {
        return { processed: 0, remaining: 0, pending: false };
      }
      if (version !== undefined && !/^(0|[1-9]\d*)$/u.test(version)) {
        throw new Error('Stored title metadata version is invalid.');
      }
      if (
        version !== undefined &&
        Number(version) > Number(TITLE_METADATA_VERSION)
      ) {
        throw new Error(
          `Title metadata version ${version} is newer than supported version ${TITLE_METADATA_VERSION}.`,
        );
      }

      this.driver
        .prepare('DELETE FROM settings WHERE key = ?')
        .run(TITLE_METADATA_FAILURE_KEY);
      const storedCursor = this.getSetting(TITLE_METADATA_CURSOR_KEY);
      const cursor = storedCursor === undefined ? 0 : Number(storedCursor);
      if (
        (storedCursor !== undefined && !/^(0|[1-9]\d*)$/u.test(storedCursor)) ||
        !Number.isSafeInteger(cursor) ||
        cursor < 0
      ) {
        throw new Error('Stored title metadata reindex cursor is invalid.');
      }

      const rows = this.driver
        .prepare(
          `SELECT fts_id, id FROM notes
           WHERE fts_id > ?
           ORDER BY fts_id
           LIMIT ?`,
        )
        .all<{ fts_id: number; id: string }>(cursor, batchSize);
      const update = this.driver.prepare(
        `UPDATE notes SET title = ?, title_key = ?, excerpt = ?, search_title = ?
         WHERE id = ?`,
      );
      for (const { id } of rows) {
        const doc = docFromUpdates(
          id,
          this.readUpdates(id).map((row) => row.update_blob),
        );
        try {
          const metadata = extractMetadata(getText(doc));
          update.run(
            metadata.title,
            metadata.titleKey,
            metadata.excerpt,
            metadata.searchTitle,
            id,
          );
        } finally {
          doc.destroy();
        }
      }

      const nextCursor = rows.at(-1)?.fts_id ?? cursor;
      const remaining =
        this.driver
          .prepare('SELECT count(*) AS count FROM notes WHERE fts_id > ?')
          .get<{ count: number }>(nextCursor)?.count ?? 0;
      if (remaining > 0) {
        this.setSetting(TITLE_METADATA_CURSOR_KEY, String(nextCursor));
        return { processed: rows.length, remaining, pending: true };
      }

      this.driver
        .prepare('DELETE FROM settings WHERE key = ?')
        .run(TITLE_METADATA_CURSOR_KEY);
      this.setSetting(TITLE_METADATA_VERSION_KEY, TITLE_METADATA_VERSION);
      return { processed: rows.length, remaining: 0, pending: false };
    });
  }

  isTitleMetadataPending(): boolean {
    if (
      this.getSetting(TITLE_METADATA_VERSION_KEY) === TITLE_METADATA_VERSION
    ) {
      return false;
    }
    return (
      this.driver.prepare('SELECT 1 FROM notes LIMIT 1').get() !== undefined
    );
  }

  isTitleMetadataReindexFailed(): boolean {
    return this.getSetting(TITLE_METADATA_FAILURE_KEY) === '1';
  }

  markTitleMetadataReindexFailed(): void {
    this.driver.transaction(() => {
      this.setSetting(TITLE_METADATA_FAILURE_KEY, '1');
    });
  }

  search(text: string, options: SearchOptions = {}): SearchResult[] {
    const limit = validateLimit(options.limit);
    const filter = options.filter ?? 'all';
    if (typeof filter !== 'string' && 'activeBetween' in filter) {
      validateActiveBetween(filter.activeBetween);
    }
    const match = createMatchExpression(text, options.prefix ?? false);
    if (match === undefined) {
      return [];
    }
    const where: string[] = ['notes_fts MATCH ?'];
    const parameters: unknown[] = [match];
    addFilterConditions(filter, where, parameters, 'n');

    const rows = this.driver
      .prepare(
        `SELECT n.id, n.title, n.title_key, n.excerpt, n.created_at,
                n.updated_at, n.is_pinned, n.is_favorite, n.is_archived,
                n.trashed_at,
                snippet(notes_fts, -1, char(2), char(3), '…', 18) AS snippet
         FROM notes_fts
         JOIN notes AS n ON n.fts_id = notes_fts.rowid
         WHERE ${where.join(' AND ')}
         ORDER BY rank, n.fts_id DESC
         LIMIT ?`,
      )
      .all<NoteRow & { snippet: string }>(...parameters, limit);
    return rows.map((row) => ({ ...mapNote(row), snippet: row.snippet }));
  }

  resolveLink(targetKey: string): LinkResolution {
    const key = normalizeKey(targetKey);
    if (key.length === 0) {
      return { targetKey: key, status: 'unresolved', ambiguous: false };
    }

    const candidates = this.driver
      .prepare(
        `SELECT id FROM notes
         WHERE title_key = ? AND trashed_at IS NULL
         ORDER BY created_at ASC, id ASC
         LIMIT 2`,
      )
      .all<{ id: string }>(key);
    const candidate = candidates[0];
    if (candidate === undefined) {
      return { targetKey: key, status: 'unresolved', ambiguous: false };
    }
    return {
      targetKey: key,
      status: 'resolved',
      noteId: candidate.id,
      ambiguous: candidates.length > 1,
    };
  }

  resolveLinks(noteId: string): ResolvedNoteLink[] {
    const text = getText(this.loadDoc(noteId));
    const metadata = extractMetadata(text);
    const resolutions = new Map<string, LinkResolution>();
    return metadata.links.map((link) => {
      let resolution = resolutions.get(link.targetKey);
      if (resolution === undefined) {
        resolution = this.resolveLink(link.targetKey);
        resolutions.set(link.targetKey, resolution);
      }
      return { ...link, ...resolution };
    });
  }

  getBacklinks(noteId: string): BacklinkRecord[] {
    const target = this.getNote(noteId);
    if (target === undefined) {
      throw new NoteNotFoundError(noteId);
    }
    if (target.titleKey.length === 0) {
      return [];
    }

    const sourceRows = this.driver
      .prepare(
        `SELECT n.id FROM note_links AS nl
         JOIN notes AS n ON n.id = nl.source_note_id
         WHERE nl.target_key = ? AND n.id != ?
         ORDER BY n.created_at ASC, n.id ASC`,
      )
      .all<{ id: string }>(target.titleKey, noteId);
    const backlinks: BacklinkRecord[] = [];

    for (const { id } of sourceRows) {
      const source = this.getNote(id);
      if (source === undefined) {
        throw new NoteNotFoundError(id);
      }
      const text = getText(this.loadDoc(id));
      const links = extractMetadata(text).links;
      for (const link of links) {
        if (link.targetKey !== target.titleKey) {
          continue;
        }
        backlinks.push({
          ...source,
          target: link.target,
          targetKey: link.targetKey,
          from: link.from,
          to: link.to,
          context: getBacklinkContext(text, link.from, link.to),
        });
      }
    }
    return backlinks;
  }

  getUnresolvedLinks(): UnresolvedLink[] {
    return this.driver
      .prepare(
        `SELECT nl.source_note_id AS noteId, nl.target_key AS targetKey
         FROM note_links AS nl
         WHERE NOT EXISTS (
           SELECT 1 FROM notes AS target
           WHERE target.title_key = nl.target_key
             AND target.trashed_at IS NULL
         )
         ORDER BY nl.source_note_id, nl.target_key`,
      )
      .all<UnresolvedLink>();
  }

  planPropagateTitleChange(
    input: PropagateTitleChangeInput,
  ): PropagateTitleChangePlan {
    this.ensureNoteExists(input.noteId);
    const oldKey = normalizeKey(input.oldTitle);
    const newKey = normalizeKey(input.newTitle);
    if (oldKey.length === 0 || newKey.length === 0 || oldKey === newKey) {
      return { affectedNoteCount: 0, affectedLinkCount: 0 };
    }

    if (!isValidWikiTarget(input.newTitle)) {
      return {
        affectedNoteCount: 0,
        affectedLinkCount: 0,
        warning: 'invalid_target',
      };
    }

    if (this.hasAmbiguousTitleChange(input.noteId, oldKey, newKey)) {
      return {
        affectedNoteCount: 0,
        affectedLinkCount: 0,
        warning: 'ambiguous',
      };
    }

    let affectedNoteCount = 0;
    let affectedLinkCount = 0;
    for (const sourceId of this.findNoteIdsByLinkTarget(oldKey)) {
      const text = getText(this.loadDoc(sourceId));
      const linkCount = extractMetadata(text).links.filter(
        (link) => link.targetKey === oldKey,
      ).length;
      if (linkCount > 0) {
        affectedNoteCount += 1;
        affectedLinkCount += linkCount;
      }
    }
    return { affectedNoteCount, affectedLinkCount };
  }

  propagateTitleChange(
    input: PropagateTitleChangeInput,
  ): PropagateTitleChangeResult {
    return this.runInTransaction(() => {
      this.ensureNoteExists(input.noteId);
      const oldKey = normalizeKey(input.oldTitle);
      const newKey = normalizeKey(input.newTitle);
      if (oldKey.length === 0 || newKey.length === 0 || oldKey === newKey) {
        return { affectedNoteIds: [] };
      }
      if (!isValidWikiTarget(input.newTitle)) {
        return { affectedNoteIds: [], warning: 'invalid_target' };
      }
      if (this.hasAmbiguousTitleChange(input.noteId, oldKey, newKey)) {
        return { affectedNoteIds: [], warning: 'ambiguous' };
      }

      const affectedNoteIds: string[] = [];
      for (const sourceId of this.findNoteIdsByLinkTarget(oldKey)) {
        const result = editNoteText(
          this,
          sourceId,
          (text, metadata) =>
            buildTitleChangeEdits(text, metadata, oldKey, input.newTitle),
          { touch: false },
        );
        if (result.changed) {
          affectedNoteIds.push(sourceId);
        }
      }
      return { affectedNoteIds };
    });
  }

  /**
   * Builds all tag paths; each count includes descendants and only active
   * notes. Thus archived and trashed notes are excluded from "all" counts.
   */
  getTagTree(): TagTreeNode[] {
    const rows = this.driver
      .prepare('SELECT tag_key, display_name, color FROM tags ORDER BY tag_key')
      .all<TagRow>();
    const nodes = new Map<string, MutableTagTreeNode>();
    for (const row of rows) {
      const keySegments = row.tag_key.split('/');
      const displaySegments = row.display_name.split('/');
      for (let index = 0; index < keySegments.length; index += 1) {
        const key = keySegments.slice(0, index + 1).join('/');
        if (!nodes.has(key)) {
          nodes.set(key, {
            key,
            displayName: displaySegments.slice(0, index + 1).join('/'),
            color: null,
            count: 0,
            children: [],
          });
        }
      }
      const node = nodes.get(row.tag_key);
      if (node !== undefined) {
        node.displayName = row.display_name;
        node.color = row.color;
      }
    }

    const activeTagRows = this.driver
      .prepare(
        `SELECT nt.note_id, nt.tag_key
       FROM note_tags AS nt
       JOIN notes AS n ON n.id = nt.note_id
       WHERE n.trashed_at IS NULL AND n.is_archived = 0`,
      )
      .all<{ note_id: string; tag_key: string }>();
    const tagsByNote = new Map<string, Set<string>>();
    for (const row of activeTagRows) {
      let noteTags = tagsByNote.get(row.note_id);
      if (noteTags === undefined) {
        noteTags = new Set();
        tagsByNote.set(row.note_id, noteTags);
      }

      const segments = row.tag_key.split('/');
      let ancestorKey = '';
      for (const segment of segments) {
        ancestorKey =
          ancestorKey.length === 0 ? segment : `${ancestorKey}/${segment}`;
        noteTags.add(ancestorKey);
      }
    }
    for (const noteTags of tagsByNote.values()) {
      for (const key of noteTags) {
        const node = nodes.get(key);
        if (node !== undefined) {
          node.count += 1;
        }
      }
    }

    const roots: MutableTagTreeNode[] = [];
    for (const node of nodes.values()) {
      const parentKey = node.key.includes('/')
        ? node.key.slice(0, node.key.lastIndexOf('/'))
        : undefined;
      const parent = parentKey === undefined ? undefined : nodes.get(parentKey);
      if (parent === undefined) {
        roots.push(node);
      } else {
        parent.children.push(node);
      }
    }
    return roots;
  }

  setTagColor(key: string, color: string | null): void {
    const normalizedKey = normalizeKey(key.replace(/^#/u, ''));
    if (normalizedKey.length === 0) {
      throw new Error('Tag key must not be empty.');
    }
    this.driver.transaction(() => {
      if (color === null) {
        this.driver
          .prepare('UPDATE tags SET color = NULL WHERE tag_key = ?')
          .run(normalizedKey);
      } else {
        this.driver
          .prepare(
            `INSERT INTO tags (tag_key, display_name, color)
             VALUES (?, ?, ?)
             ON CONFLICT(tag_key) DO NOTHING`,
          )
          .run(normalizedKey, key.trim().replace(/^#/u, ''), color);
        this.driver
          .prepare('UPDATE tags SET color = ? WHERE tag_key = ?')
          .run(color, normalizedKey);
      }
      this.deleteOrphanTags();
    });
  }

  findNoteIdsByTag(
    tagKey: string,
    { includeDescendants }: { includeDescendants: boolean },
  ): string[] {
    const key = normalizeTag(tagKey).key;
    const query = includeDescendants
      ? `SELECT DISTINCT note_id FROM note_tags
         WHERE tag_key = ?
            OR (tag_key >= ? AND tag_key < ?)
         ORDER BY note_id`
      : `SELECT note_id FROM note_tags
         WHERE tag_key = ?
         ORDER BY note_id`;
    const rows = this.driver
      .prepare(query)
      .all<{ note_id: string }>(
        ...(includeDescendants ? [key, `${key}/`, `${key}0`] : [key]),
      );
    return rows.map((row) => row.note_id);
  }

  assignTag(noteIds: readonly string[], tag: string): TagOperationResult {
    return this.runTagOperation({ type: 'assign', noteIds, tag });
  }

  previewTagOperation(operation: TagOperation): TagOperationPreview {
    return createTagOperationPreview(this, operation);
  }

  renameTag(from: string, to: string): TagOperationResult {
    return this.runTagOperation({ type: 'rename', from, to });
  }

  moveTag(from: string, newParent: string | null): TagOperationResult {
    return this.runTagOperation({ type: 'move', from, newParent });
  }

  deleteTag(tag: string): TagOperationResult {
    return this.runTagOperation({ type: 'delete', tag });
  }

  getTagKeysForNote(id: string): string[] {
    this.ensureNoteExists(id);
    return this.driver
      .prepare(
        'SELECT tag_key FROM note_tags WHERE note_id = ? ORDER BY tag_key',
      )
      .all<{ tag_key: string }>(id)
      .map((row) => row.tag_key);
  }

  getTagsForNotes(ids: readonly string[]): Map<string, NoteTag[]> {
    const uniqueIds = [...new Set(ids)];
    const tagsByNote = new Map(uniqueIds.map((id) => [id, [] as NoteTag[]]));
    if (uniqueIds.length === 0) {
      return tagsByNote;
    }

    const placeholders = uniqueIds.map(() => '?').join(', ');
    const rows = this.driver
      .prepare(
        `SELECT nt.note_id, nt.tag_key, t.display_name
         FROM note_tags AS nt
         JOIN tags AS t ON t.tag_key = nt.tag_key
         WHERE nt.note_id IN (${placeholders})
         ORDER BY nt.note_id, nt.tag_key`,
      )
      .all<{ note_id: string; tag_key: string; display_name: string }>(
        ...uniqueIds,
      );
    const seenByNote = new Map<string, Set<string>>();
    for (const row of rows) {
      const tags = tagsByNote.get(row.note_id);
      if (tags === undefined) {
        continue;
      }
      let seen = seenByNote.get(row.note_id);
      if (seen === undefined) {
        seen = new Set();
        seenByNote.set(row.note_id, seen);
      }
      if (seen.has(row.tag_key)) {
        continue;
      }
      seen.add(row.tag_key);
      tags.push({ key: row.tag_key, displayName: row.display_name });
    }
    return tagsByNote;
  }

  private findNoteIdsByLinkTarget(targetKey: string): string[] {
    return this.driver
      .prepare(
        `SELECT source_note_id FROM note_links
         WHERE target_key = ?
         ORDER BY source_note_id`,
      )
      .all<{ source_note_id: string }>(targetKey)
      .map((row) => row.source_note_id);
  }

  private hasAmbiguousTitleChange(
    noteId: string,
    oldKey: string,
    newKey: string,
  ): boolean {
    const hasOtherOldTitle = this.driver
      .prepare(
        `SELECT 1 FROM notes
         WHERE title_key = ? AND trashed_at IS NULL AND id != ?
         LIMIT 1`,
      )
      .get(oldKey, noteId);
    if (hasOtherOldTitle !== undefined) {
      return true;
    }

    return (
      this.driver
        .prepare(
          `SELECT 1 FROM notes
           WHERE title_key = ? AND trashed_at IS NULL AND id != ?
           LIMIT 1`,
        )
        .get(newKey, noteId) !== undefined
    );
  }

  private runTagOperation(operation: TagOperation): TagOperationResult {
    const normalized = normalizeTagOperation(operation);
    if (
      normalized.type === 'rename' &&
      normalized.from.key === normalized.to.key
    ) {
      return { affectedNoteIds: [], skipped: [] };
    }

    return this.runInTransaction(() => {
      const source = getTagOperationSource(normalized);
      const sourceRows =
        source === undefined ? [] : this.getTagRowsByPrefix(source.key);
      const affectedNoteIds: string[] = [];
      const skipped: TagOperationResult['skipped'] = [];

      for (const noteId of getOperationNoteIds(this, normalized)) {
        let notAddable = false;
        const result = editNoteText(
          this,
          noteId,
          (text, metadata) => {
            const built = buildTagEdits(text, metadata, normalized);
            notAddable = built.skipped;
            return built.edits;
          },
          {
            touch: normalized.type === 'assign',
            deferOrphanCleanup: true,
            measure: this.measureTagOperationPhase,
          },
        );
        if (result.changed) {
          affectedNoteIds.push(noteId);
        } else if (notAddable) {
          skipped.push({ noteId, reason: 'NOT_ADDABLE' });
        }
      }

      if (normalized.type === 'rename' || normalized.type === 'move') {
        this.moveTagRows(normalized.from, normalized.to, sourceRows);
      } else if (normalized.type === 'delete') {
        this.deleteTagRowsByPrefix(normalized.tag.key);
      }
      this.deleteOrphanTags();

      return { affectedNoteIds, skipped };
    });
  }

  private getTagRowsByPrefix(key: string): TagRow[] {
    return this.driver
      .prepare(
        `SELECT tag_key, display_name, color FROM tags
         WHERE tag_key = ?
            OR (tag_key >= ? AND tag_key < ?)
         ORDER BY tag_key`,
      )
      .all<TagRow>(key, `${key}/`, `${key}0`);
  }

  private moveTagRows(
    from: { key: string },
    to: { display: string; key: string },
    rows: readonly TagRow[],
  ): void {
    const sourceSegments = from.key.split('/').length;
    const insertTag = this.driver.prepare(
      `INSERT INTO tags (tag_key, display_name, color)
       VALUES (?, ?, ?)
       ON CONFLICT(tag_key) DO NOTHING`,
    );
    const fillTargetColor = this.driver.prepare(
      `UPDATE tags SET color = ?
       WHERE tag_key = ? AND color IS NULL AND ? IS NOT NULL`,
    );

    for (const row of rows) {
      const keySuffix = row.tag_key.split('/').slice(sourceSegments);
      const displaySuffix = row.display_name.split('/').slice(sourceSegments);
      const targetKey = [to.key, ...keySuffix].join('/');
      const targetDisplay = [to.display, ...displaySuffix].join('/');
      insertTag.run(targetKey, targetDisplay, row.color);
      fillTargetColor.run(row.color, targetKey, row.color);
    }

    this.deleteTagRowsByPrefix(from.key);
  }

  private deleteTagRowsByPrefix(key: string): void {
    this.driver
      .prepare(
        `DELETE FROM tags
         WHERE tag_key = ?
            OR (tag_key >= ? AND tag_key < ?)`,
      )
      .run(key, `${key}/`, `${key}0`);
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
           open_task_count = ?,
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
        metadata.openTaskCount,
        touch ? 1 : 0,
        timestamp,
        id,
      );
  }

  private saveOpenTaskCount(id: string, openTaskCount: number): void {
    this.driver
      .prepare('UPDATE notes SET open_task_count = ? WHERE id = ?')
      .run(openTaskCount, id);
  }

  private hasPendingDerivedMetadata(): boolean {
    return (
      this.driver
        .prepare('SELECT 1 FROM notes WHERE open_task_count = -1 LIMIT 1')
        .get() !== undefined
    );
  }

  private isDerivedMetadataPending(id: string): boolean {
    return (
      this.driver
        .prepare('SELECT 1 FROM notes WHERE id = ? AND open_task_count = -1')
        .get(id) !== undefined
    );
  }

  private getSetting(key: string): string | undefined {
    return this.driver
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get<{ value: string }>(key)?.value;
  }

  private setSetting(key: string, value: string): void {
    this.driver
      .prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  private replaceTags(
    id: string,
    metadata: NoteMetadata,
    deferOrphanCleanup = false,
  ): void {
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
    if (!deferOrphanCleanup) {
      this.deleteOrphanTags();
    }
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

function getFilterKey(filter: NoteListFilter): string {
  if (typeof filter === 'string') {
    return filter;
  }
  if ('tag' in filter) {
    return `tag:${normalizeKey(filter.tag.replace(/^#/u, ''))}`;
  }
  validateActiveBetween(filter.activeBetween);
  return `activeBetween:${filter.activeBetween.from}:${filter.activeBetween.to}`;
}

function addFilterConditions(
  filter: NoteListFilter,
  where: string[],
  parameters: unknown[],
  alias = 'n',
): void {
  if (typeof filter === 'string') {
    switch (filter) {
      case 'all':
        where.push(`${alias}.trashed_at IS NULL`, `${alias}.is_archived = 0`);
        return;
      case 'favorite':
        where.push(
          `${alias}.trashed_at IS NULL`,
          `${alias}.is_archived = 0`,
          `${alias}.is_favorite = 1`,
        );
        return;
      case 'untagged':
        where.push(
          `${alias}.trashed_at IS NULL`,
          `${alias}.is_archived = 0`,
          `NOT EXISTS (
            SELECT 1 FROM note_tags AS nt WHERE nt.note_id = ${alias}.id
          )`,
        );
        return;
      case 'tasks':
        where.push(
          `${alias}.trashed_at IS NULL`,
          `${alias}.is_archived = 0`,
          `${alias}.open_task_count > 0`,
        );
        return;
      case 'pinned':
        where.push(
          `${alias}.trashed_at IS NULL`,
          `${alias}.is_archived = 0`,
          `${alias}.is_pinned = 1`,
        );
        return;
      case 'archive':
        where.push(`${alias}.trashed_at IS NULL`, `${alias}.is_archived = 1`);
        return;
      case 'trash':
        where.push(`${alias}.trashed_at IS NOT NULL`);
        return;
      default:
        throw new Error(`Unknown note filter: ${filter satisfies never}`);
    }
  }

  if (!('tag' in filter)) {
    validateActiveBetween(filter.activeBetween);
    where.push(
      `${alias}.trashed_at IS NULL`,
      `${alias}.is_archived = 0`,
      `((${alias}.created_at >= ? AND ${alias}.created_at < ?)
        OR (${alias}.updated_at >= ? AND ${alias}.updated_at < ?))`,
    );
    parameters.push(
      filter.activeBetween.from,
      filter.activeBetween.to,
      filter.activeBetween.from,
      filter.activeBetween.to,
    );
    return;
  }

  const tagKey = normalizeKey(filter.tag.replace(/^#/u, ''));
  if (tagKey.length === 0) {
    throw new Error('Tag filter key must not be empty.');
  }
  where.push(
    `${alias}.trashed_at IS NULL`,
    `${alias}.is_archived = 0`,
    `${alias}.id IN (
       SELECT nt.note_id FROM note_tags AS nt
       WHERE nt.tag_key = ?
          OR (nt.tag_key >= ? || '/' AND nt.tag_key < ? || '0')
     )`,
  );
  parameters.push(tagKey, tagKey, tagKey);
}

function validateActiveBetween(range: { from: number; to: number }): void {
  if (
    !Number.isSafeInteger(range.from) ||
    range.from < 0 ||
    !Number.isSafeInteger(range.to) ||
    range.to < 0 ||
    range.from >= range.to
  ) {
    throw new RangeError(
      'Active date range must contain increasing non-negative safe integers.',
    );
  }
}

function addCursorCondition(
  cursor: NoteListCursor,
  where: string[],
  parameters: unknown[],
): void {
  if (cursor.sort === 'trash') {
    where.push(
      `(n.trashed_at < ?
        OR (n.trashed_at = ? AND n.updated_at < ?)
        OR (n.trashed_at = ? AND n.updated_at = ? AND n.fts_id < ?))`,
    );
    parameters.push(
      cursor.sortValue,
      cursor.sortValue,
      cursor.updatedAt,
      cursor.sortValue,
      cursor.updatedAt,
      cursor.ftsId,
    );
    return;
  }

  const column =
    cursor.sort === 'title'
      ? 'n.title_key'
      : cursor.sort === 'created'
        ? 'n.created_at'
        : 'n.updated_at';
  const comparator = cursor.sort === 'title' ? '>' : '<';
  where.push(
    `(n.is_pinned < ? OR
      (n.is_pinned = ? AND
        (${column} ${comparator} ?
         OR (${column} = ? AND n.fts_id < ?))))`,
  );
  parameters.push(
    cursor.pinned,
    cursor.pinned,
    cursor.sortValue,
    cursor.sortValue,
    cursor.ftsId,
  );
}

function getOrderBy(sort: NoteSortOrder | 'trash'): string {
  switch (sort) {
    case 'title':
      return 'n.is_pinned DESC, n.title_key ASC, n.fts_id DESC';
    case 'created':
      return 'n.is_pinned DESC, n.created_at DESC, n.fts_id DESC';
    case 'updated':
      return 'n.is_pinned DESC, n.updated_at DESC, n.fts_id DESC';
    case 'trash':
      return 'n.trashed_at DESC, n.updated_at DESC, n.fts_id DESC';
    default:
      throw new Error(`Unknown note sort: ${sort satisfies never}`);
  }
}

function validateLimit(limit: number | undefined): number {
  const value = limit ?? 50;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError('Query limit must be a positive safe integer.');
  }
  return value;
}

function validateCursor(cursor: NoteListCursor): void {
  const validSortValue =
    cursor.sort === 'title'
      ? typeof cursor.sortValue === 'string'
      : typeof cursor.sortValue === 'number' &&
        Number.isSafeInteger(cursor.sortValue);
  if (
    !validSortValue ||
    !Number.isSafeInteger(cursor.ftsId) ||
    cursor.ftsId < 0 ||
    (cursor.pinned !== 0 && cursor.pinned !== 1) ||
    (cursor.sort === 'trash' &&
      (!Number.isSafeInteger(cursor.updatedAt) || (cursor.updatedAt ?? -1) < 0))
  ) {
    throw new Error('List cursor contains invalid values.');
  }
}

function createMatchExpression(
  text: string,
  prefix: boolean,
): string | undefined {
  const tokens = foldForSearch(text).match(/[\p{L}\p{N}]+/gu);
  if (tokens === null || tokens.length === 0) {
    return undefined;
  }
  return tokens
    .map((token) => `"${token.replaceAll('"', '""')}"${prefix ? '*' : ''}`)
    .join(' AND ');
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
