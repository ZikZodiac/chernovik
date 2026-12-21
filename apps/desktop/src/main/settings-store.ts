import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

import { writeJsonAtomically } from './atomic-json.js';
import { themePreferenceSchema, type ThemePreference } from '../shared/ipc.js';

const settingsSchema = z.object({ theme: themePreferenceSchema }).strict();
const defaultSettings = { theme: 'system' } as const;

export type Settings = z.infer<typeof settingsSchema>;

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
    const nextSettings = settingsSchema.parse({ theme });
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
    if (parsedSettings.success) {
      return parsedSettings.data;
    }
    return this.resetCorruptSettings();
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
