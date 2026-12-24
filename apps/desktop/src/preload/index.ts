import '../shared/zod-csp-config.js';

import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { TagOperation } from '@chernovik/core';
import type { z } from 'zod';

import {
  ipcContracts,
  ipcFailure,
  type DesktopApi,
  type EffectiveTheme,
  type LayoutPreference,
  type ListViewSettings,
  type NavigationSettings,
  type NoteListRequest,
  type NoteSearchRequest,
  type ThemePreference,
} from '../shared/ipc.js';
import { strings } from '../shared/strings.js';
import {
  subscribeValidatedEvent,
  type EventSubscriptionPort,
} from './validated-event.js';
import { resolveInitialLayoutArgument } from './layout-arguments.js';
import { resolveInitialNavigationArgument } from './navigation-arguments.js';
import { resolveInitialListViewArgument } from './list-view-arguments.js';
import { resolveInitialThemeArguments } from './theme-arguments.js';

const initialLayout = resolveInitialLayoutArgument(process.argv);
const initialNavigation = resolveInitialNavigationArgument(process.argv);
const initialListView = resolveInitialListViewArgument(process.argv);
const initialThemeArguments = resolveInitialThemeArguments(
  process.argv,
  window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
);
const initialTheme = initialThemeArguments.initialTheme;
const initialThemePreference = initialThemeArguments.themePreference;

setInitialTheme();

async function invokeValidated<
  RequestSchema extends z.ZodType,
  ResponseSchema extends z.ZodType,
>(
  channel: string,
  requestSchema: RequestSchema,
  responseSchema: ResponseSchema,
  request: z.input<RequestSchema>,
): Promise<z.infer<ResponseSchema>> {
  const parsedRequest = requestSchema.safeParse(request);
  if (!parsedRequest.success) {
    return responseSchema.parse(
      ipcFailure('INVALID_REQUEST', strings.ipcInvalidRequest),
    );
  }

  try {
    return responseSchema.parse(
      await ipcRenderer.invoke(channel, parsedRequest.data),
    );
  } catch {
    return responseSchema.parse(
      ipcFailure('INTERNAL_ERROR', strings.ipcInternalError),
    );
  }
}

const api: DesktopApi = Object.freeze({
  initialTheme,
  initialThemePreference,
  initialLayout,
  initialNavigation,
  initialListView,
  getAppInfo: () =>
    invokeValidated(
      'app:getInfo',
      ipcContracts['app:getInfo'].request,
      ipcContracts['app:getInfo'].response,
      {},
    ),
  getTheme: () =>
    invokeValidated(
      'theme:get',
      ipcContracts['theme:get'].request,
      ipcContracts['theme:get'].response,
      {},
    ),
  setTheme: (theme: ThemePreference) =>
    invokeValidated(
      'theme:set',
      ipcContracts['theme:set'].request,
      ipcContracts['theme:set'].response,
      { theme },
    ),
  getWindowState: () =>
    invokeValidated(
      'window:getState',
      ipcContracts['window:getState'].request,
      ipcContracts['window:getState'].response,
      {},
    ),
  getLayout: () =>
    invokeValidated(
      'layout:get',
      ipcContracts['layout:get'].request,
      ipcContracts['layout:get'].response,
      {},
    ),
  setLayout: (layout: LayoutPreference) =>
    invokeValidated(
      'layout:set',
      ipcContracts['layout:set'].request,
      ipcContracts['layout:set'].response,
      { layout },
    ),
  getNavigation: () =>
    invokeValidated(
      'navigation:get',
      ipcContracts['navigation:get'].request,
      ipcContracts['navigation:get'].response,
      {},
    ),
  setNavigation: (navigation: NavigationSettings) =>
    invokeValidated(
      'navigation:set',
      ipcContracts['navigation:set'].request,
      ipcContracts['navigation:set'].response,
      { navigation },
    ),
  getListView: () =>
    invokeValidated(
      'listView:get',
      ipcContracts['listView:get'].request,
      ipcContracts['listView:get'].response,
      {},
    ),
  setListView: (listView: ListViewSettings) =>
    invokeValidated(
      'listView:set',
      ipcContracts['listView:set'].request,
      ipcContracts['listView:set'].response,
      { listView },
    ),
  createNote: () =>
    invokeValidated(
      'notes:create',
      ipcContracts['notes:create'].request,
      ipcContracts['notes:create'].response,
      {},
    ),
  openNote: (id: string) =>
    invokeValidated(
      'notes:open',
      ipcContracts['notes:open'].request,
      ipcContracts['notes:open'].response,
      { id },
    ),
  appendNoteUpdate: (id: string, update: Uint8Array) =>
    invokeValidated(
      'notes:appendUpdate',
      ipcContracts['notes:appendUpdate'].request,
      ipcContracts['notes:appendUpdate'].response,
      { id, update },
    ),
  listNotes: (request: NoteListRequest = {}) =>
    invokeValidated(
      'notes:list',
      ipcContracts['notes:list'].request,
      ipcContracts['notes:list'].response,
      request,
    ),
  searchNotes: (request: NoteSearchRequest) =>
    invokeValidated(
      'notes:search',
      ipcContracts['notes:search'].request,
      ipcContracts['notes:search'].response,
      request,
    ),
  getNavigationCounts: (request: { today: { from: number; to: number } }) =>
    invokeValidated(
      'notes:navigationCounts',
      ipcContracts['notes:navigationCounts'].request,
      ipcContracts['notes:navigationCounts'].response,
      request,
    ),
  setNoteFlag: (
    id: string,
    flag: 'pinned' | 'favorite' | 'archived',
    value: boolean,
  ) =>
    invokeValidated(
      'notes:setFlag',
      ipcContracts['notes:setFlag'].request,
      ipcContracts['notes:setFlag'].response,
      { id, flag, value },
    ),
  trashNote: (id: string) =>
    invokeValidated(
      'notes:trash',
      ipcContracts['notes:trash'].request,
      ipcContracts['notes:trash'].response,
      { id },
    ),
  restoreNote: (id: string) =>
    invokeValidated(
      'notes:restore',
      ipcContracts['notes:restore'].request,
      ipcContracts['notes:restore'].response,
      { id },
    ),
  deleteNoteForever: (id: string) =>
    invokeValidated(
      'notes:deleteForever',
      ipcContracts['notes:deleteForever'].request,
      ipcContracts['notes:deleteForever'].response,
      { id },
    ),
  getTagTree: () =>
    invokeValidated(
      'tags:tree',
      ipcContracts['tags:tree'].request,
      ipcContracts['tags:tree'].response,
      {},
    ),
  previewTagOperation: (operation: TagOperation) =>
    invokeValidated(
      'tags:preview',
      ipcContracts['tags:preview'].request,
      ipcContracts['tags:preview'].response,
      {
        operation:
          operation.type === 'assign'
            ? { ...operation, noteIds: [...operation.noteIds] }
            : operation,
      },
    ),
  assignTag: (noteIds: readonly string[], tag: string) =>
    invokeValidated(
      'tags:assign',
      ipcContracts['tags:assign'].request,
      ipcContracts['tags:assign'].response,
      { noteIds: [...noteIds], tag },
    ),
  renameTag: (from: string, to: string) =>
    invokeValidated(
      'tags:rename',
      ipcContracts['tags:rename'].request,
      ipcContracts['tags:rename'].response,
      { from, to },
    ),
  moveTag: (from: string, newParent: string | null) =>
    invokeValidated(
      'tags:move',
      ipcContracts['tags:move'].request,
      ipcContracts['tags:move'].response,
      { from, newParent },
    ),
  deleteTag: (tag: string) =>
    invokeValidated(
      'tags:delete',
      ipcContracts['tags:delete'].request,
      ipcContracts['tags:delete'].response,
      { tag },
    ),
  setTagColor: (key: string, color: string | null) =>
    invokeValidated(
      'tags:setColor',
      ipcContracts['tags:setColor'].request,
      ipcContracts['tags:setColor'].response,
      { key, color },
    ),
  onThemeChanged: (listener: (theme: EffectiveTheme) => void) => {
    const handler = (_event: IpcRendererEvent, value: unknown) => {
      const parsed = ipcContracts['theme:changed'].event.safeParse(value);
      if (parsed.success) {
        listener(parsed.data);
      }
    };
    ipcRenderer.on('theme:changed', handler);
    return () => ipcRenderer.removeListener('theme:changed', handler);
  },
  onLayoutTogglePanel: (listener: (panel: 'navigation' | 'list') => void) =>
    subscribeValidatedEvent(
      ipcEventSource,
      'layout:toggle-panel',
      ipcContracts['layout:toggle-panel'].event,
      ({ panel }) => listener(panel),
    ),
  onFlushRequested: (listener: (requestId: number) => void) =>
    subscribeValidatedEvent(
      ipcEventSource,
      'notes:flush-request',
      ipcContracts['notes:flush-request'].event,
      (message) => {
        if (message.type === 'request') {
          listener(message.requestId);
        }
      },
    ),
  acknowledgeFlush: (
    requestId: number,
    success: boolean,
    reason?: 'save-failed' | 'busy',
  ) => {
    const message = ipcContracts['notes:flush-request'].event.parse({
      type: 'ack',
      requestId,
      success,
      ...(reason === undefined ? {} : { reason }),
    });
    ipcRenderer.send('notes:flush-request', message);
  },
  ...(import.meta.env.MODE === 'e2e' && process.env.CHERNOVIK_E2E === '1'
    ? {
        testConfigureWrites: async (settings: {
          fail: boolean;
          delayMs: number;
          permanentFailure?: boolean;
        }) => {
          const response: unknown = await ipcRenderer.invoke(
            '__e2e:configure-writes',
            {
              fail: settings.fail,
              delayMs: settings.delayMs,
              ...(settings.permanentFailure === undefined
                ? {}
                : { permanentFailure: settings.permanentFailure }),
            },
          );
          if (typeof response !== 'boolean') {
            throw new Error('Invalid end-to-end write configuration response.');
          }
          return response;
        },
        testGetWriteCount: async () => {
          const response: unknown = await ipcRenderer.invoke(
            '__e2e:get-write-count',
          );
          if (typeof response !== 'number' || response < 0) {
            throw new Error('Invalid end-to-end write count response.');
          }
          return response;
        },
      }
    : {}),
});

const ipcEventSource: EventSubscriptionPort = {
  on(channel, listener) {
    ipcRenderer.on(channel, listener);
  },
  removeListener(channel, listener) {
    ipcRenderer.removeListener(channel, listener);
  },
};

contextBridge.exposeInMainWorld('chernovik', api);

function setInitialTheme(): void {
  const root = document.documentElement;
  if (root) {
    root.dataset.theme = initialTheme;
    return;
  }

  const observer = new MutationObserver(() => {
    const documentRoot = document.documentElement;
    if (documentRoot) {
      documentRoot.dataset.theme = initialTheme;
      observer.disconnect();
    }
  });
  observer.observe(document, { childList: true });
}
