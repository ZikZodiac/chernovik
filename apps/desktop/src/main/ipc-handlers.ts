import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';

import { strings } from '../shared/strings.js';
import {
  effectiveThemeSchema,
  ipcContracts,
  ipcFailure,
  layoutSettingsSchema,
  listViewSettingsSchema,
  navigationSettingsSchema,
  type EffectiveTheme,
  type ListViewSettings,
  type NavigationSettings,
  type ThemePreference,
} from '../shared/ipc.js';
import {
  storageChannels,
  type StorageChannel,
} from '../shared/storage-protocol.js';
import { SettingsStore } from './settings-store.js';
import {
  StorageWorkerClient,
  StorageWorkerError,
} from './storage-worker-client.js';
import { WindowStateStore } from './window-state.js';

const requestOrigin =
  process.env.NODE_ENV === 'development'
    ? new URL(process.env.ELECTRON_RENDERER_URL ?? 'http://localhost').origin
    : 'app://bundle';

type RequestChannel = Exclude<
  keyof typeof ipcContracts,
  'theme:changed' | 'layout:toggle-panel'
>;

export function registerIpcHandlers(
  settingsStore: SettingsStore,
  windowStateStore: WindowStateStore,
  applyTheme: (theme: ThemePreference) => void,
  storageWorker: StorageWorkerClient,
): void {
  registerHandler(
    'app:getInfo',
    ipcContracts['app:getInfo'].request,
    ipcContracts['app:getInfo'].response,
    () => ({
      ok: true,
      data: {
        version: app.getVersion(),
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        platform: process.platform,
      },
    }),
  );

  registerHandler(
    'theme:get',
    ipcContracts['theme:get'].request,
    ipcContracts['theme:get'].response,
    () => ({ ok: true, data: { theme: settingsStore.get().theme } }),
  );

  registerHandler(
    'theme:set',
    ipcContracts['theme:set'].request,
    ipcContracts['theme:set'].response,
    ({ theme }) => {
      const settings = settingsStore.setTheme(theme);
      applyTheme(settings.theme);
      return { ok: true, data: { theme: settings.theme } };
    },
  );

  registerHandler(
    'window:getState',
    ipcContracts['window:getState'].request,
    ipcContracts['window:getState'].response,
    () => {
      const state = windowStateStore.read();
      return state
        ? { ok: true, data: state }
        : {
            ok: false,
            error: {
              code: 'INTERNAL_ERROR',
              message: strings.windowStateUnavailable,
            },
          };
    },
  );

  registerHandler(
    'layout:get',
    ipcContracts['layout:get'].request,
    ipcContracts['layout:get'].response,
    () => ({
      ok: true,
      data: { layout: layoutSettingsSchema.parse(settingsStore.get().layout) },
    }),
  );

  registerHandler(
    'layout:set',
    ipcContracts['layout:set'].request,
    ipcContracts['layout:set'].response,
    ({ layout }) => {
      const settings = settingsStore.setLayout(layout);
      return {
        ok: true,
        data: {
          layout: layoutSettingsSchema.parse(settings.layout),
        },
      };
    },
  );

  registerHandler(
    'navigation:get',
    ipcContracts['navigation:get'].request,
    ipcContracts['navigation:get'].response,
    () => ({
      ok: true,
      data: {
        navigation: navigationSettingsSchema.parse(
          settingsStore.get().navigation,
        ),
      },
    }),
  );

  registerHandler(
    'navigation:set',
    ipcContracts['navigation:set'].request,
    ipcContracts['navigation:set'].response,
    ({ navigation }: { navigation: NavigationSettings }) => ({
      ok: true,
      data: {
        navigation: settingsStore.setNavigation(navigation).navigation,
      },
    }),
  );

  registerHandler(
    'listView:get',
    ipcContracts['listView:get'].request,
    ipcContracts['listView:get'].response,
    () => ({
      ok: true,
      data: {
        listView: listViewSettingsSchema.parse(settingsStore.get().listView),
      },
    }),
  );

  registerHandler(
    'listView:set',
    ipcContracts['listView:set'].request,
    ipcContracts['listView:set'].response,
    ({ listView }: { listView: ListViewSettings }) => ({
      ok: true,
      data: {
        listView: settingsStore.setListView(listView).listView,
      },
    }),
  );

  for (const channel of storageChannels) {
    registerStorageHandler(channel, storageWorker);
  }
}

export function emitThemeChanged(theme: EffectiveTheme): void {
  const parsedTheme = effectiveThemeSchema.safeParse(theme);
  if (!parsedTheme.success) {
    console.error('Refused to emit an invalid theme event.');
    return;
  }
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send('theme:changed', parsedTheme.data);
  }
}

function registerHandler<
  RequestSchema extends z.ZodType,
  ResponseSchema extends z.ZodType,
>(
  channel: RequestChannel,
  requestSchema: RequestSchema,
  responseSchema: ResponseSchema,
  handler: (request: z.infer<RequestSchema>) => unknown | Promise<unknown>,
): void {
  ipcMain.handle(
    channel,
    async (event: IpcMainInvokeEvent, untrustedRequest: unknown) => {
      if (!isTrustedFrame(event)) {
        return responseSchema.parse(
          ipcFailure('UNTRUSTED_ORIGIN', strings.ipcUntrustedOrigin),
        );
      }

      const request = requestSchema.safeParse(untrustedRequest);
      if (!request.success) {
        return responseSchema.parse(
          ipcFailure('INVALID_REQUEST', strings.ipcInvalidRequest),
        );
      }

      try {
        const response = responseSchema.safeParse(await handler(request.data));
        if (!response.success) {
          console.error(`Invalid response for IPC channel ${channel}.`);
          return responseSchema.parse(
            ipcFailure('INVALID_RESPONSE', strings.ipcInvalidResponse),
          );
        }
        return response.data;
      } catch (error) {
        if (error instanceof StorageWorkerError) {
          return responseSchema.parse(
            ipcFailure(error.ipcError.code, error.ipcError.message),
          );
        }
        console.error(`IPC channel ${channel} failed.`);
        return responseSchema.parse(
          ipcFailure('INTERNAL_ERROR', strings.ipcInternalError),
        );
      }
    },
  );
}

function registerStorageHandler(
  channel: StorageChannel,
  storageWorker: StorageWorkerClient,
): void {
  const contract = ipcContracts[channel];
  registerHandler(
    channel,
    contract.request,
    contract.response,
    async (request) => ({
      ok: true,
      data: await storageWorker.request(channel, request),
    }),
  );
}

function isTrustedFrame(event: IpcMainInvokeEvent): boolean {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
    return false;
  }
  try {
    return isTrustedUrl(event.senderFrame.url);
  } catch {
    return false;
  }
}

export function isTrustedWindow(window: BrowserWindow): boolean {
  return isTrustedUrl(window.webContents.getURL());
}

export function sendLayoutTogglePanel(panel: 'navigation' | 'list'): void {
  const parsed = ipcContracts['layout:toggle-panel'].event.safeParse({ panel });
  if (!parsed.success) {
    console.error('Refused to emit an invalid layout panel event.');
    return;
  }
  const window = BrowserWindow.getFocusedWindow();
  if (!window || !isTrustedWindow(window)) {
    return;
  }
  window.webContents.send('layout:toggle-panel', parsed.data);
}

function isTrustedUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return isTrustedOrigin(url);
}

function isTrustedOrigin(url: URL): boolean {
  if (requestOrigin === 'app://bundle') {
    return url.protocol === 'app:' && url.host === 'bundle';
  }
  return url.origin === requestOrigin;
}
