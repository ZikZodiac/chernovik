export { createNoteIdGenerator, isNoteId } from './ids.js';
export type { Clock, RandomSource } from './ids.js';
export {
  NOTE_CONTENT_TYPE,
  applyUpdate,
  createNoteDoc,
  docFromUpdates,
  encodeDiff,
  encodeFullState,
  encodeStateVector,
  getText,
  mergeUpdates,
} from './note-doc.js';
export { replaceRanges, TextEditError } from './text-edit.js';
export type { TextEdit, TextEditErrorCode } from './text-edit.js';
export {
  extractMetadata,
  findTitleRange,
  foldForSearch,
  normalizeKey,
} from './markdown/metadata.js';
export type { NoteMetadata } from './markdown/metadata.js';
export {
  INVALID_WIKI_LINK_NODE_NAME,
  isProtected,
  markdownParser,
  tagExtension,
  TAG_MARK_NODE_NAME,
  TAG_NODE_NAME,
  wikiLinkExtension,
  WIKI_LINK_MARK_NODE_NAME,
  WIKI_LINK_NODE_NAME,
  WIKI_LINK_TARGET_NODE_NAME,
} from './markdown/parser.js';
export { toPlainText } from './markdown/plain-text.js';
export type { PlainTextMode, PlainTextOptions } from './markdown/plain-text.js';
export { splitSchemaStatements } from './db/schema-statements.js';
export {
  createSqlMigration,
  INITIAL_SCHEMA_VERSION,
  LATEST_SCHEMA_VERSION,
  openDatabase,
} from './db/migrations.js';
export type { Migration } from './db/migrations.js';
export type { SqlDriver, SqlRunResult, SqlStatement } from './db/sql-driver.js';
export { NoteNotFoundError, NoteStore } from './store/note-store.js';
export type { CreateNoteOptions } from './store/note-store.js';
export { exportAll, exportNote, importFiles } from './store/import-export.js';
export type {
  ExportOptions,
  FileSystemPort,
  ImportOptions,
  ImportResult,
  SkippedImport,
} from './store/import-export.js';
export { editNoteText } from './store/edit-note-text.js';
export {
  buildTagEdits,
  planTagOperation,
  normalizeTag,
  normalizeTagOperation,
  previewTagOperation,
  TagOperationError,
} from './store/tag-operations.js';
export type {
  EditNoteTextOptions,
  EditNoteTextResult,
  EditNoteTextMeasure,
  EditNoteTextPhase,
} from './store/edit-note-text.js';
export type {
  SkippedTagNote,
  TagOperation,
  TagOperationPlan,
  TagOperationPreview,
  TagOperationResult,
} from './store/tag-operations.js';
export type {
  BacklinkRecord,
  LinkResolution,
  PropagateTitleChangeInput,
  PropagateTitleChangePlan,
  PropagateTitleChangeResult,
  ResolvedNoteLink,
  UnresolvedLink,
} from './store/wiki-links.js';
export type {
  AppendUpdateOptions,
  AppendUpdateResult,
  BackfillDerivedMetadataResult,
  ReindexTitleMetadataResult,
  NavigationCounts,
  NavigationCountsOptions,
  NavigationCountsResult,
  NoteFlags,
  NoteListCursor,
  NoteListFilter,
  NoteListPage,
  NoteListQuery,
  NoteRecord,
  NoteSortOrder,
  NoteTag,
  SearchOptions,
  SearchResult,
  TagTreeNode,
} from './store/note-store.js';

export type Entitlement = {
  plan: 'free' | 'pro';
  source: 'none' | 'local' | 'server';
  expiresAt?: number;
};

export interface EntitlementProvider {
  getEntitlement(): Promise<Entitlement>;
  subscribe(listener: (e: Entitlement) => void): () => void;
}

export class FreeEntitlementProvider implements EntitlementProvider {
  async getEntitlement(): Promise<Entitlement> {
    return { plan: 'free', source: 'none' };
  }

  subscribe(listener: (e: Entitlement) => void): () => void {
    listener({ plan: 'free', source: 'none' });
    return () => {};
  }
}
