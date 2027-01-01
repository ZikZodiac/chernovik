import { z } from 'zod';

import type {
  NoteFlags,
  NoteListFilter,
  NoteRecord,
  NoteSortOrder,
  SearchResult,
  TagTreeNode,
} from '@chernovik/core';
import { layoutLimits, type LayoutSettings } from './layout.js';

export const themePreferenceSchema = z.enum(['system', 'light', 'dark']);
export const effectiveThemeSchema = z.enum(['light', 'dark']);

export const layoutValueSchema = z
  .object({
    navigationWidth: z.number().int(),
    listWidth: z.number().int(),
    navigationVisible: z.boolean(),
    listVisible: z.boolean(),
  })
  .strict();

export const layoutSettingsSchema = z
  .object({
    navigationWidth: z
      .number()
      .int()
      .min(layoutLimits.navigation.min)
      .max(layoutLimits.navigation.max),
    listWidth: z
      .number()
      .int()
      .min(layoutLimits.list.min)
      .max(layoutLimits.list.max),
    navigationVisible: z.boolean(),
    listVisible: z.boolean(),
  })
  .strict();

export const navigationViewSchema = z.union([
  z.enum(['all', 'untagged', 'tasks', 'today', 'pinned', 'archive', 'trash']),
  z.object({ tag: z.string().min(1).max(512) }).strict(),
]);
export const navigationSettingsSchema = z
  .object({
    selected: navigationViewSchema,
    notesGroupExpanded: z.boolean(),
    expandedTags: z.array(z.string().min(1).max(512)).max(2000),
  })
  .strict();
export const navigationStartupSchema = z
  .object({
    selected: navigationViewSchema,
    notesGroupExpanded: z.boolean(),
  })
  .strict();
export const listViewSettingsSchema = z
  .object({
    sort: z.enum(['updated', 'created', 'title']),
  })
  .strict();
export const listViewStartupSchema = listViewSettingsSchema;

const ipcErrorSchema = z
  .object({
    code: z.enum([
      'INVALID_REQUEST',
      'UNTRUSTED_ORIGIN',
      'INVALID_RESPONSE',
      'INTERNAL_ERROR',
      'DATABASE_NEWER',
      'STORAGE_UNAVAILABLE',
      'STORAGE_ERROR',
      'NOTE_NOT_FOUND',
      'NOTE_NOT_TRASHED',
      'INVALID_TAG_NAME',
      'TAG_CYCLE',
    ]),
    message: z.string(),
  })
  .strict();

function resultSchema<T extends z.ZodType>(dataSchema: T) {
  return z.union([
    z.object({ ok: z.literal(true), data: dataSchema }).strict(),
    z.object({ ok: z.literal(false), error: ipcErrorSchema }).strict(),
  ]);
}

const noteIdSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
  );
const noteFlagsSchema = z
  .object({
    pinned: z.boolean(),
    favorite: z.boolean(),
    archived: z.boolean(),
  })
  .strict();
const noteRecordSchema = z
  .object({
    id: noteIdSchema,
    title: z.string(),
    titleKey: z.string(),
    excerpt: z.string(),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
    isPinned: z.boolean(),
    isFavorite: z.boolean(),
    isArchived: z.boolean(),
    trashedAt: z.number().int().nonnegative().nullable(),
  })
  .strict();
const noteListRecordSchema = noteRecordSchema
  .extend({
    tags: z
      .array(
        z
          .object({
            key: z.string(),
            displayName: z.string(),
          })
          .strict(),
      )
      .max(10),
    tagCount: z.number().int().nonnegative().optional(),
  })
  .strict();
const noteFilterSchema = z.union([
  z.enum([
    'all',
    'favorite',
    'archive',
    'trash',
    'untagged',
    'tasks',
    'pinned',
  ]),
  z.object({ tag: z.string().min(1).max(512) }).strict(),
  z
    .object({
      activeBetween: z
        .object({
          from: z.number().refine(Number.isSafeInteger).nonnegative(),
          to: z.number().refine(Number.isSafeInteger).nonnegative(),
        })
        .strict()
        .refine(
          ({ from, to }) => from < to && to - from <= 48 * 60 * 60 * 1000,
          'Date range must be increasing and no longer than 48 hours.',
        ),
    })
    .strict(),
]);
const noteCursorSchema = z
  .object({
    filter: z.string().min(1).max(512),
    sort: z.enum(['title', 'created', 'updated', 'trash']),
    pinned: z.union([z.literal(0), z.literal(1)]),
    sortValue: z.union([z.number(), z.string()]),
    updatedAt: z.number().int().nonnegative().optional(),
    ftsId: z.number().int().positive(),
  })
  .strict();
const listNotesRequestSchema = z
  .object({
    filter: noteFilterSchema.optional(),
    sort: z.enum(['title', 'created', 'updated']).optional(),
    cursor: noteCursorSchema.optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .strict();
const searchRequestSchema = z
  .object({
    query: z.string().max(512),
    filter: noteFilterSchema.optional(),
    limit: z.number().int().min(1).max(200).optional(),
    prefix: z.boolean().optional(),
  })
  .strict();
const updateBytesSchema = z.custom<Uint8Array<ArrayBufferLike>>(
  (value) => value instanceof Uint8Array && value.byteLength <= 8 * 1024 * 1024,
);
const noteListPageSchema = z
  .object({
    notes: z.array(noteListRecordSchema),
    nextCursor: noteCursorSchema.optional(),
    derivedMetadataPending: z.boolean(),
    titleMetadataPending: z.boolean(),
  })
  .strict();
const navigationCountsSchema = z
  .object({
    all: z.number().int().nonnegative(),
    untagged: z.number().int().nonnegative(),
    tasks: z.number().int().nonnegative(),
    today: z.number().int().nonnegative(),
    pinned: z.number().int().nonnegative(),
    archive: z.number().int().nonnegative(),
    trash: z.number().int().nonnegative(),
  })
  .strict();
const tagTreeNodeSchema: z.ZodType<TagTreeNode> = z.lazy(() =>
  z
    .object({
      key: z.string(),
      displayName: z.string(),
      color: z.string().nullable(),
      count: z.number().int().nonnegative(),
      children: z.array(tagTreeNodeSchema),
    })
    .strict(),
);
const tagNameSchema = z.string().min(1).max(512);
const tagOperationSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('assign'),
      noteIds: z.array(noteIdSchema).max(200),
      tag: tagNameSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('rename'),
      from: tagNameSchema,
      to: tagNameSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('move'),
      from: tagNameSchema,
      newParent: tagNameSchema.nullable(),
    })
    .strict(),
  z.object({ type: z.literal('delete'), tag: tagNameSchema }).strict(),
]);
const tagOperationResultSchema = z
  .object({
    affectedNoteIds: z.array(noteIdSchema),
    skipped: z
      .array(
        z
          .object({ noteId: noteIdSchema, reason: z.literal('NOT_ADDABLE') })
          .strict(),
      )
      .max(200),
  })
  .strict();
const tagOperationPreviewSchema = z
  .object({
    affectedNoteCount: z.number().int().nonnegative(),
    skippedCount: z.number().int().nonnegative(),
    collision: z.boolean(),
    collisionTarget: z
      .object({ key: tagNameSchema, displayName: tagNameSchema })
      .strict()
      .optional(),
    descendantCount: z.number().int().nonnegative(),
  })
  .strict();

export const appInfoSchema = z
  .object({
    version: z.string(),
    electron: z.string(),
    chromium: z.string(),
    platform: z.string(),
  })
  .strict();

export const windowBoundsSchema = z
  .object({
    x: z.number().int(),
    y: z.number().int(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict();

export const windowStateSchema = z
  .object({
    bounds: windowBoundsSchema,
    isMaximized: z.boolean(),
    displayId: z.string(),
  })
  .strict();

export const ipcContracts = {
  'app:getInfo': {
    request: z.object({}).strict(),
    response: resultSchema(appInfoSchema),
  },
  'theme:get': {
    request: z.object({}).strict(),
    response: resultSchema(z.object({ theme: themePreferenceSchema }).strict()),
  },
  'theme:set': {
    request: z.object({ theme: themePreferenceSchema }).strict(),
    response: resultSchema(z.object({ theme: themePreferenceSchema }).strict()),
  },
  'window:getState': {
    request: z.object({}).strict(),
    response: resultSchema(windowStateSchema),
  },
  'layout:get': {
    request: z.object({}).strict(),
    response: resultSchema(z.object({ layout: layoutSettingsSchema }).strict()),
  },
  'layout:set': {
    request: z.object({ layout: layoutValueSchema }).strict(),
    response: resultSchema(z.object({ layout: layoutSettingsSchema }).strict()),
  },
  'navigation:get': {
    request: z.object({}).strict(),
    response: resultSchema(
      z.object({ navigation: navigationSettingsSchema }).strict(),
    ),
  },
  'navigation:set': {
    request: z.object({ navigation: navigationSettingsSchema }).strict(),
    response: resultSchema(
      z.object({ navigation: navigationSettingsSchema }).strict(),
    ),
  },
  'listView:get': {
    request: z.object({}).strict(),
    response: resultSchema(
      z.object({ listView: listViewSettingsSchema }).strict(),
    ),
  },
  'listView:set': {
    request: z.object({ listView: listViewSettingsSchema }).strict(),
    response: resultSchema(
      z.object({ listView: listViewSettingsSchema }).strict(),
    ),
  },
  'notes:create': {
    request: z.object({}).strict(),
    response: resultSchema(z.object({ id: noteIdSchema }).strict()),
  },
  'notes:open': {
    request: z.object({ id: noteIdSchema }).strict(),
    response: resultSchema(
      z
        .object({
          id: noteIdSchema,
          state: updateBytesSchema,
          flags: noteFlagsSchema,
        })
        .strict(),
    ),
  },
  'notes:appendUpdate': {
    request: z.object({ id: noteIdSchema, update: updateBytesSchema }).strict(),
    response: resultSchema(
      z.object({ updatedAt: z.number().int().nonnegative() }).strict(),
    ),
  },
  'notes:list': {
    request: listNotesRequestSchema,
    response: resultSchema(noteListPageSchema),
  },
  'notes:search': {
    request: searchRequestSchema,
    response: resultSchema(
      z
        .object({
          results: z.array(
            z
              .object({ ...noteRecordSchema.shape, snippet: z.string() })
              .strict(),
          ),
        })
        .strict(),
    ),
  },
  'notes:navigationCounts': {
    request: z
      .object({
        today: z
          .object({
            from: z.number().refine(Number.isSafeInteger).nonnegative(),
            to: z.number().refine(Number.isSafeInteger).nonnegative(),
          })
          .strict()
          .refine(
            ({ from, to }) => from < to,
            'Date range must be increasing.',
          ),
      })
      .strict(),
    response: resultSchema(
      z
        .object({
          counts: navigationCountsSchema,
          derivedMetadataPending: z.boolean(),
          titleMetadataPending: z.boolean(),
          titleMetadataFailed: z.boolean(),
        })
        .strict(),
    ),
  },
  'notes:setFlag': {
    request: z
      .object({
        id: noteIdSchema,
        flag: z.enum(['pinned', 'favorite', 'archived']),
        value: z.boolean(),
      })
      .strict(),
    response: resultSchema(
      z.object({ id: noteIdSchema, flags: noteFlagsSchema }).strict(),
    ),
  },
  'notes:trash': {
    request: z.object({ id: noteIdSchema }).strict(),
    response: resultSchema(z.object({ id: noteIdSchema }).strict()),
  },
  'notes:restore': {
    request: z.object({ id: noteIdSchema }).strict(),
    response: resultSchema(z.object({ id: noteIdSchema }).strict()),
  },
  'notes:deleteForever': {
    request: z.object({ id: noteIdSchema }).strict(),
    response: resultSchema(z.object({ deleted: z.literal(true) }).strict()),
  },
  'tags:tree': {
    request: z.object({}).strict(),
    response: resultSchema(z.array(tagTreeNodeSchema)),
  },
  'tags:preview': {
    request: z.object({ operation: tagOperationSchema }).strict(),
    response: resultSchema(tagOperationPreviewSchema),
  },
  'tags:assign': {
    request: z
      .object({ noteIds: z.array(noteIdSchema).max(200), tag: tagNameSchema })
      .strict(),
    response: resultSchema(tagOperationResultSchema),
  },
  'tags:rename': {
    request: z.object({ from: tagNameSchema, to: tagNameSchema }).strict(),
    response: resultSchema(tagOperationResultSchema),
  },
  'tags:move': {
    request: z
      .object({ from: tagNameSchema, newParent: tagNameSchema.nullable() })
      .strict(),
    response: resultSchema(tagOperationResultSchema),
  },
  'tags:delete': {
    request: z.object({ tag: tagNameSchema }).strict(),
    response: resultSchema(tagOperationResultSchema),
  },
  'tags:setColor': {
    request: z
      .object({
        key: tagNameSchema,
        color: z
          .string()
          .regex(/^#[\da-f]{6}$/iu)
          .nullable(),
      })
      .strict(),
    response: resultSchema(
      z.object({ key: tagNameSchema, color: z.string().nullable() }).strict(),
    ),
  },
  'theme:changed': {
    event: effectiveThemeSchema,
  },
  'layout:toggle-panel': {
    event: z.object({ panel: z.enum(['navigation', 'list']) }).strict(),
  },
  'notes:flush-request': {
    event: z.discriminatedUnion('type', [
      z
        .object({
          type: z.literal('request'),
          requestId: z.number().int().positive(),
        })
        .strict(),
      z
        .object({
          type: z.literal('ack'),
          requestId: z.number().int().positive(),
          success: z.boolean(),
          reason: z.enum(['save-failed', 'busy']).optional(),
        })
        .strict()
        .refine(
          (acknowledgement) =>
            !acknowledgement.success || !acknowledgement.reason,
        ),
    ]),
  },
} as const;

export type ThemePreference = z.infer<typeof themePreferenceSchema>;
export type EffectiveTheme = z.infer<typeof effectiveThemeSchema>;
export type LayoutPreference = LayoutSettings;
export type NavigationView = z.infer<typeof navigationViewSchema>;
export type NavigationSettings = z.infer<typeof navigationSettingsSchema>;
export type NavigationStartupSettings = z.infer<typeof navigationStartupSchema>;
export type ListViewSettings = z.infer<typeof listViewSettingsSchema>;
export const defaultNavigationSettings: NavigationSettings = {
  selected: 'all',
  notesGroupExpanded: true,
  expandedTags: [],
};
export const defaultNavigationStartup: NavigationStartupSettings = {
  selected: 'all',
  notesGroupExpanded: true,
};
export const defaultListViewSettings: ListViewSettings = {
  sort: 'updated',
};
export type AppInfo = z.infer<typeof appInfoSchema>;
export type WindowBounds = z.infer<typeof windowBoundsSchema>;
export type WindowState = z.infer<typeof windowStateSchema>;
export type DesktopNoteFlags = NoteFlags;
export type DesktopNoteRecord = NoteRecord;
export type DesktopNoteListPage = z.infer<typeof noteListPageSchema>;
export type DesktopNoteCursor = z.infer<typeof noteCursorSchema>;
export type DesktopSearchResult = SearchResult;
export type DesktopNavigationCounts = z.infer<typeof navigationCountsSchema>;

export interface NoteListRequest {
  filter?: NoteListFilter;
  sort?: NoteSortOrder;
  cursor?: DesktopNoteCursor;
  limit?: number;
}

export interface NoteSearchRequest {
  query: string;
  filter?: NoteListFilter;
  limit?: number;
  prefix?: boolean;
}

export type IpcError = z.infer<typeof ipcErrorSchema>;
export type IpcResult<T> =
  { ok: true; data: T } | { ok: false; error: IpcError };

export interface DesktopApi {
  readonly initialTheme: EffectiveTheme;
  readonly initialThemePreference: ThemePreference;
  readonly initialLayout: LayoutPreference;
  readonly initialNavigation: NavigationStartupSettings;
  readonly initialListView: ListViewSettings;
  getAppInfo(): Promise<IpcResult<AppInfo>>;
  getTheme(): Promise<IpcResult<{ theme: ThemePreference }>>;
  setTheme(
    theme: ThemePreference,
  ): Promise<IpcResult<{ theme: ThemePreference }>>;
  getWindowState(): Promise<IpcResult<WindowState>>;
  getLayout(): Promise<IpcResult<{ layout: LayoutPreference }>>;
  setLayout(
    layout: LayoutPreference,
  ): Promise<IpcResult<{ layout: LayoutPreference }>>;
  getNavigation(): Promise<IpcResult<{ navigation: NavigationSettings }>>;
  setNavigation(
    navigation: NavigationSettings,
  ): Promise<IpcResult<{ navigation: NavigationSettings }>>;
  getListView(): Promise<IpcResult<{ listView: ListViewSettings }>>;
  setListView(
    listView: ListViewSettings,
  ): Promise<IpcResult<{ listView: ListViewSettings }>>;
  createNote(): Promise<IpcResult<{ id: string }>>;
  openNote(
    id: string,
  ): Promise<IpcResult<{ id: string; state: Uint8Array; flags: NoteFlags }>>;
  appendNoteUpdate(
    id: string,
    update: Uint8Array,
  ): Promise<IpcResult<{ updatedAt: number }>>;
  listNotes(request?: NoteListRequest): Promise<IpcResult<DesktopNoteListPage>>;
  searchNotes(
    request: NoteSearchRequest,
  ): Promise<IpcResult<{ results: SearchResult[] }>>;
  getNavigationCounts(request: {
    today: { from: number; to: number };
  }): Promise<
    IpcResult<{
      counts: DesktopNavigationCounts;
      derivedMetadataPending: boolean;
      titleMetadataPending: boolean;
      titleMetadataFailed: boolean;
    }>
  >;
  setNoteFlag(
    id: string,
    flag: 'pinned' | 'favorite' | 'archived',
    value: boolean,
  ): Promise<IpcResult<{ id: string; flags: NoteFlags }>>;
  trashNote(id: string): Promise<IpcResult<{ id: string }>>;
  restoreNote(id: string): Promise<IpcResult<{ id: string }>>;
  deleteNoteForever(id: string): Promise<IpcResult<{ deleted: true }>>;
  getTagTree(): Promise<IpcResult<TagTreeNode[]>>;
  previewTagOperation(
    operation: z.infer<typeof tagOperationSchema>,
  ): Promise<IpcResult<z.infer<typeof tagOperationPreviewSchema>>>;
  assignTag(
    noteIds: readonly string[],
    tag: string,
  ): Promise<IpcResult<z.infer<typeof tagOperationResultSchema>>>;
  renameTag(
    from: string,
    to: string,
  ): Promise<IpcResult<z.infer<typeof tagOperationResultSchema>>>;
  moveTag(
    from: string,
    newParent: string | null,
  ): Promise<IpcResult<z.infer<typeof tagOperationResultSchema>>>;
  deleteTag(
    tag: string,
  ): Promise<IpcResult<z.infer<typeof tagOperationResultSchema>>>;
  setTagColor(
    key: string,
    color: string | null,
  ): Promise<IpcResult<{ key: string; color: string | null }>>;
  onThemeChanged(listener: (theme: EffectiveTheme) => void): () => void;
  onLayoutTogglePanel(
    listener: (panel: 'navigation' | 'list') => void,
  ): () => void;
  onFlushRequested(listener: (requestId: number) => void): () => void;
  acknowledgeFlush(
    requestId: number,
    success: boolean,
    reason?: 'save-failed' | 'busy',
  ): void;
  testConfigureWrites?(settings: {
    fail: boolean;
    delayMs: number;
    permanentFailure?: boolean;
  }): Promise<boolean>;
  testGetWriteCount?(): Promise<number>;
}

export function ipcFailure(
  code: IpcError['code'],
  message: string,
): { ok: false; error: IpcError } {
  return { ok: false, error: { code, message } };
}
