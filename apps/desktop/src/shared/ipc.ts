import { z } from 'zod';

export const themePreferenceSchema = z.enum(['system', 'light', 'dark']);
export const effectiveThemeSchema = z.enum(['light', 'dark']);

const ipcErrorSchema = z.object({
  code: z.enum([
    'INVALID_REQUEST',
    'UNTRUSTED_ORIGIN',
    'INVALID_RESPONSE',
    'INTERNAL_ERROR',
  ]),
  message: z.string(),
});

function resultSchema<T extends z.ZodType>(dataSchema: T) {
  return z.union([
    z.object({ ok: z.literal(true), data: dataSchema }),
    z.object({ ok: z.literal(false), error: ipcErrorSchema }),
  ]);
}

export const appInfoSchema = z.object({
  version: z.string(),
  electron: z.string(),
  chromium: z.string(),
  platform: z.string(),
});

export const windowBoundsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const windowStateSchema = z.object({
  bounds: windowBoundsSchema,
  isMaximized: z.boolean(),
  displayId: z.string(),
});

export const ipcContracts = {
  'app:getInfo': {
    request: z.object({}).strict(),
    response: resultSchema(appInfoSchema),
  },
  'theme:get': {
    request: z.object({}).strict(),
    response: resultSchema(z.object({ theme: themePreferenceSchema })),
  },
  'theme:set': {
    request: z.object({ theme: themePreferenceSchema }).strict(),
    response: resultSchema(z.object({ theme: themePreferenceSchema })),
  },
  'window:getState': {
    request: z.object({}).strict(),
    response: resultSchema(windowStateSchema),
  },
  'theme:changed': {
    event: effectiveThemeSchema,
  },
} as const;

export type ThemePreference = z.infer<typeof themePreferenceSchema>;
export type EffectiveTheme = z.infer<typeof effectiveThemeSchema>;
export type AppInfo = z.infer<typeof appInfoSchema>;
export type WindowBounds = z.infer<typeof windowBoundsSchema>;
export type WindowState = z.infer<typeof windowStateSchema>;

export type IpcResult<T> =
  { ok: true; data: T } | { ok: false; error: z.infer<typeof ipcErrorSchema> };

export interface DesktopApi {
  readonly initialTheme: EffectiveTheme;
  readonly initialThemePreference: ThemePreference;
  getAppInfo(): Promise<IpcResult<AppInfo>>;
  getTheme(): Promise<IpcResult<{ theme: ThemePreference }>>;
  setTheme(
    theme: ThemePreference,
  ): Promise<IpcResult<{ theme: ThemePreference }>>;
  getWindowState(): Promise<IpcResult<WindowState>>;
  onThemeChanged(listener: (theme: EffectiveTheme) => void): () => void;
}

export function ipcFailure(
  code: z.infer<typeof ipcErrorSchema>['code'],
  message: string,
): { ok: false; error: z.infer<typeof ipcErrorSchema> } {
  return { ok: false, error: { code, message } };
}
