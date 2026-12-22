import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

import { writeJsonAtomically } from './atomic-json.js';
import {
  layoutValueSchema,
  themePreferenceSchema,
  type ThemePreference,
} from '../shared/ipc.js';
import {
  clampLayoutSettings,
  defaultLayout,
  type LayoutSettings,
} from '../shared/layout.js';

const settingsSchema = z
  .object({ theme: themePreferenceSchema, layout: z.unknown().optional() })
  .strict();
const defaultSettings = { theme: 'system', layout: defaultLayout } as const;

export interface Settings {
  theme: ThemePreference;
  layout: LayoutSettings;
}

export class SettingsStore {
  private readonly filePath: string;
  private currentSettings: Settings;

  constructor(userDataPath: string) {
    this.filePath = join(userDataPath, 'settings.json');
    this.currentSettings = this.readSettings();
  }

  get(): Settings {
    return this.currentSettings;
  }

  setTheme(theme: ThemePreference): Settings {
    const nextSettings = { ...this.currentSettings, theme };
    writeJsonAtomically(this.filePath, nextSettings);
    this.currentSettings = nextSettings;
    return nextSettings;
  }

  setLayout(layout: LayoutSettings): Settings {
    const nextSettings = {
      ...this.currentSettings,
      layout: clampLayoutSettings(layout),
    };
    writeJsonAtomically(this.filePath, nextSettings);
    this.currentSettings = nextSettings;
    return nextSettings;
  }

  private readSettings(): Settings {
    let rawSettings: string;
    try {
      rawSettings = readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) {
        writeJsonAtomically(this.filePath, defaultSettings);
        return defaultSettings;
      }
      throw error;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawSettings);
    } catch (error) {
      if (!(error instanceof SyntaxError)) {
        throw error;
      }
      return this.resetCorruptSettings();
    }

    const parsedSettings = settingsSchema.safeParse(parsedJson);
    if (!parsedSettings.success) {
      return this.resetCorruptSettings();
    }

    const { theme, layout } = parsedSettings.data;
    if (layout === undefined) {
      const migratedSettings = { theme, layout: defaultLayout };
      writeJsonAtomically(this.filePath, migratedSettings);
      return migratedSettings;
    }

    const parsedLayout = layoutValueSchema.safeParse(layout);
    if (!parsedLayout.success) {
      copyFileSync(this.filePath, `${this.filePath}.bak`);
      const recoveredSettings = { theme, layout: defaultLayout };
      writeJsonAtomically(this.filePath, recoveredSettings);
      return recoveredSettings;
    }

    const normalizedLayout = clampLayoutSettings(parsedLayout.data);
    const normalizedSettings = { theme, layout: normalizedLayout };
    if (JSON.stringify(layout) !== JSON.stringify(normalizedLayout)) {
      writeJsonAtomically(this.filePath, normalizedSettings);
    }
    return normalizedSettings;
  }

  private resetCorruptSettings(): Settings {
    copyFileSync(this.filePath, `${this.filePath}.bak`);
    writeJsonAtomically(this.filePath, defaultSettings);
    return defaultSettings;
  }
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
