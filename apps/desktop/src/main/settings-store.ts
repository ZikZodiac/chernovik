import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

import { writeJsonAtomically } from './atomic-json.js';
import {
  layoutValueSchema,
  listViewSettingsSchema,
  navigationSettingsSchema,
  themePreferenceSchema,
  defaultListViewSettings,
  defaultNavigationSettings,
  type ListViewSettings,
  type ThemePreference,
  type NavigationSettings,
} from '../shared/ipc.js';
import {
  clampLayoutSettings,
  defaultLayout,
  type LayoutSettings,
} from '../shared/layout.js';

const settingsSchema = z
  .object({
    theme: themePreferenceSchema,
    layout: z.unknown().optional(),
    navigation: z.unknown().optional(),
    listView: z.unknown().optional(),
  })
  .strict();
const defaultSettings = {
  theme: 'system',
  layout: defaultLayout,
  navigation: defaultNavigationSettings,
  listView: defaultListViewSettings,
} as const;

export interface Settings {
  theme: ThemePreference;
  layout: LayoutSettings;
  navigation: NavigationSettings;
  listView: ListViewSettings;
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

  setNavigation(navigation: NavigationSettings): Settings {
    const nextSettings = {
      ...this.currentSettings,
      navigation: navigationSettingsSchema.parse(navigation),
    };
    writeJsonAtomically(this.filePath, nextSettings);
    this.currentSettings = nextSettings;
    return nextSettings;
  }

  setListView(listView: ListViewSettings): Settings {
    const nextSettings = {
      ...this.currentSettings,
      listView: listViewSettingsSchema.parse(listView),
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

    const { theme, layout, navigation, listView } = parsedSettings.data;
    const parsedLayout =
      layout === undefined ? undefined : layoutValueSchema.safeParse(layout);
    const parsedNavigation =
      navigation === undefined
        ? undefined
        : navigationSettingsSchema.safeParse(
            sanitizeNavigationSettings(navigation),
          );
    const parsedListView =
      listView === undefined
        ? undefined
        : listViewSettingsSchema.safeParse(listView);
    const invalidLayout = parsedLayout?.success === false;
    const invalidNavigation = parsedNavigation?.success === false;
    const invalidListView = parsedListView?.success === false;
    if (invalidLayout || invalidNavigation || invalidListView) {
      copyFileSync(this.filePath, `${this.filePath}.bak`);
    }

    const resolvedLayout =
      parsedLayout?.success === true
        ? clampLayoutSettings(parsedLayout.data)
        : defaultLayout;
    const resolvedNavigation =
      parsedNavigation?.success === true
        ? parsedNavigation.data
        : defaultNavigationSettings;
    const resolvedListView =
      parsedListView?.success === true
        ? parsedListView.data
        : defaultListViewSettings;
    const normalizedSettings = {
      theme,
      layout: resolvedLayout,
      navigation: resolvedNavigation,
      listView: resolvedListView,
    };
    const shouldWrite =
      layout === undefined ||
      navigation === undefined ||
      listView === undefined ||
      invalidLayout ||
      invalidNavigation ||
      invalidListView ||
      JSON.stringify(layout) !== JSON.stringify(resolvedLayout) ||
      JSON.stringify(navigation) !== JSON.stringify(resolvedNavigation) ||
      JSON.stringify(listView) !== JSON.stringify(resolvedListView);
    if (shouldWrite) {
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

function sanitizeNavigationSettings(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }

  const record = value as Record<string, unknown>;
  const expandedTags = record.expandedTags;
  if (!Array.isArray(expandedTags)) {
    return value;
  }

  return {
    selected: record.selected,
    notesGroupExpanded: record.notesGroupExpanded,
    expandedTags: [
      ...new Set(
        expandedTags.filter(
          (tag): tag is string =>
            typeof tag === 'string' && tag.length > 0 && tag.length <= 512,
        ),
      ),
    ].slice(0, 2000),
  };
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
