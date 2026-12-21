import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';

import { strings } from '../shared/strings.js';
import {
  effectiveThemeSchema,
  ipcContracts,
  ipcFailure,
  type EffectiveTheme,
  type ThemePreference,
} from '../shared/ipc.js';
import { SettingsStore } from './settings-store.js';
import { WindowStateStore } from './window-state.js';

const requestOrigin =
  process.env.NODE_ENV === 'development'
    ? new URL(process.env.ELECTRON_RENDERER_URL ?? 'http://localhost').origin
    : 'app://bundle';

type RequestChannel = Exclude<keyof typeof ipcContracts, 'theme:changed'>;

export function registerIpcHandlers(
  settingsStore: SettingsStore,
  windowStateStore: WindowStateStore,
  applyTheme: (theme: ThemePreference) => void,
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
        console.error(`IPC channel ${channel} failed.`, error);
        return responseSchema.parse(
          ipcFailure('INTERNAL_ERROR', strings.ipcInternalError),
        );
      }
    },
  );
}

function isTrustedFrame(event: IpcMainInvokeEvent): boolean {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
    return false;
  }
  try {
    return isTrustedOrigin(new URL(event.senderFrame.url));
  } catch {
    return false;
  }
}

function isTrustedOrigin(url: URL): boolean {
  if (requestOrigin === 'app://bundle') {
    return url.protocol === 'app:' && url.host === 'bundle';
  }
  return url.origin === requestOrigin;
}
