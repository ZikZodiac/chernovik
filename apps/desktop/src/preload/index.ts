import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { z } from 'zod';

import {
  effectiveThemeSchema,
  ipcContracts,
  ipcFailure,
  themePreferenceSchema,
  type DesktopApi,
  type EffectiveTheme,
  type ThemePreference,
} from '../shared/ipc.js';
import { strings } from '../shared/strings.js';

const initialTheme = readArgument(
  '--chernovik-initial-theme=',
  effectiveThemeSchema,
);
const initialThemePreference = readArgument(
  '--chernovik-theme-preference=',
  themePreferenceSchema,
);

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

function readArgument<T extends z.ZodType>(
  prefix: string,
  schema: T,
): z.infer<T> {
  const argument = process.argv.find((value) => value.startsWith(prefix));
  const value = argument?.slice(prefix.length);
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Missing or invalid preload argument: ${prefix}`);
  }
  return parsed.data;
}

const api: DesktopApi = Object.freeze({
  initialTheme,
  initialThemePreference,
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
});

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
