import {
  app,
  BrowserWindow,
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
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
  'theme:changed' | 'layout:toggle-panel' | 'notes:flush-request'
>;
let nextFlushRequestId = 0;
let e2eWriteFailureEnabled = false;
let e2eWriteFailureIsPermanent = false;
let e2eWriteDelayMs = 0;
let e2eAppendUpdateCount = 0;
interface FlushAcknowledgement {
  success: boolean;
  reason?: 'save-failed' | 'busy';
}
const pendingFlushRequests = new Map<
  number,
  (acknowledgement: FlushAcknowledgement) => void
>();

export function registerIpcHandlers(
  settingsStore: SettingsStore,
  windowStateStore: WindowStateStore,
  applyTheme: (theme: ThemePreference) => void,
  storageWorker: StorageWorkerClient,
): void {
  ipcMain.on('notes:flush-request', handleFlushAcknowledgement);
  if (import.meta.env.MODE === 'e2e' && process.env.CHERNOVIK_E2E === '1') {
    ipcMain.handle(
      '__e2e:configure-writes',
      (event: IpcMainInvokeEvent, untrustedSettings: unknown) => {
        if (!isTrustedFrame(event)) {
          return false;
        }
        if (
          typeof untrustedSettings !== 'object' ||
          untrustedSettings === null ||
          !('fail' in untrustedSettings) ||
          typeof untrustedSettings.fail !== 'boolean' ||
          !('delayMs' in untrustedSettings) ||
          typeof untrustedSettings.delayMs !== 'number' ||
          !Number.isInteger(untrustedSettings.delayMs) ||
          untrustedSettings.delayMs < 0 ||
          untrustedSettings.delayMs > 5000 ||
          ('permanentFailure' in untrustedSettings &&
            typeof untrustedSettings.permanentFailure !== 'boolean') ||
          Object.keys(untrustedSettings).some(
            (key) =>
              key !== 'fail' && key !== 'delayMs' && key !== 'permanentFailure',
          )
        ) {
          return false;
        }
        e2eWriteFailureEnabled = untrustedSettings.fail;
        e2eWriteDelayMs = untrustedSettings.delayMs;
        e2eWriteFailureIsPermanent =
          'permanentFailure' in untrustedSettings &&
          untrustedSettings.permanentFailure === true;
        return true;
      },
    );
    ipcMain.handle('__e2e:get-write-count', (event: IpcMainInvokeEvent) =>
      isTrustedFrame(event) ? e2eAppendUpdateCount : -1,
    );
  }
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

export function requestRendererFlush(
  window: BrowserWindow,
  timeoutMs = 3000,
): Promise<FlushAcknowledgement> {
  if (window.isDestroyed() || !isTrustedWindow(window)) {
    return Promise.resolve({ success: false, reason: 'busy' });
  }
  const requestId = ++nextFlushRequestId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingFlushRequests.delete(requestId);
      resolve({ success: false, reason: 'busy' });
    }, timeoutMs);
    timeout.unref();
    pendingFlushRequests.set(requestId, (acknowledgement) => {
      clearTimeout(timeout);
      resolve(acknowledgement);
    });
    try {
      window.webContents.send('notes:flush-request', {
        type: 'request',
        requestId,
      });
    } catch (error) {
      clearTimeout(timeout);
      pendingFlushRequests.delete(requestId);
      reject(error);
    }
  });
}

function handleFlushAcknowledgement(
  event: IpcMainEvent,
  untrustedMessage: unknown,
): void {
  if (!isTrustedFrame(event)) {
    console.error(
      'Refused a note flush acknowledgement from an untrusted frame.',
    );
    return;
  }
  const message =
    ipcContracts['notes:flush-request'].event.safeParse(untrustedMessage);
  if (!message.success || message.data.type !== 'ack') {
    console.error('Refused an invalid note flush acknowledgement.');
    return;
  }
  const resolveRequest = pendingFlushRequests.get(message.data.requestId);
  if (!resolveRequest) {
    return;
  }
  pendingFlushRequests.delete(message.data.requestId);
  resolveRequest({
    success: message.data.success,
    ...(message.data.reason === undefined
      ? {}
      : { reason: message.data.reason }),
  });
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
    async (request) => {
      if (channel === 'notes:appendUpdate') {
        if (
          import.meta.env.MODE === 'e2e' &&
          process.env.CHERNOVIK_E2E === '1'
        ) {
          e2eAppendUpdateCount += 1;
        }
        if (e2eWriteFailureEnabled) {
          return {
            ok: false,
            error: {
              code: e2eWriteFailureIsPermanent
                ? 'NOTE_NOT_FOUND'
                : 'STORAGE_ERROR',
              message: strings.storageError,
            },
          };
        }
        if (e2eWriteDelayMs > 0) {
          await new Promise<void>((resolveDelay) =>
            setTimeout(resolveDelay, e2eWriteDelayMs),
          );
        }
      }
      return {
        ok: true,
        data: await storageWorker.request(channel, request),
      };
    },
  );
}

function isTrustedFrame(
  event: Pick<IpcMainInvokeEvent | IpcMainEvent, 'sender' | 'senderFrame'>,
): boolean {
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
