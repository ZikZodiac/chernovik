import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { SettingsStore } from '../src/main/settings-store.js';
import {
  defaultListViewSettings,
  defaultNavigationSettings,
  type NavigationSettings,
} from '../src/shared/ipc.js';
import { defaultLayout } from '../src/shared/layout.js';

let userDataPath: string | undefined;

afterEach(() => {
  if (userDataPath) {
    rmSync(userDataPath, { recursive: true, force: true });
    userDataPath = undefined;
  }
});

function createUserDataPath(): string {
  userDataPath = mkdtempSync(join(tmpdir(), 'chernovik-settings-'));
  return userDataPath;
}

describe('SettingsStore', () => {
  it('uses the system theme by default', () => {
    const store = new SettingsStore(createUserDataPath());

    expect(store.get()).toEqual({
      theme: 'system',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
  });

  it('persists defaults atomically on first launch', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');

    new SettingsStore(directory);

    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'system',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(() => readFileSync(`${settingsPath}.tmp`, 'utf8')).toThrow();
  });

  it('backs up invalid settings and restores defaults', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    writeFileSync(settingsPath, '{"theme":"invalid"}', 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({
      theme: 'system',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(readFileSync(`${settingsPath}.bak`, 'utf8')).toBe(
      '{"theme":"invalid"}',
    );
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'system',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
  });

  it('migrates settings without a layout while preserving the theme', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    writeFileSync(settingsPath, '{"theme":"dark"}', 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({
      theme: 'dark',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'dark',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
  });

  it('recovers a malformed layout without resetting a valid theme', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const damagedSettings =
      '{"theme":"dark","layout":{"navigationWidth":"wide"}}';
    writeFileSync(settingsPath, damagedSettings, 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({
      theme: 'dark',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(readFileSync(`${settingsPath}.bak`, 'utf8')).toBe(damagedSettings);
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'dark',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
  });

  it('clamps out-of-range widths when reading valid settings', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    writeFileSync(
      settingsPath,
      JSON.stringify({
        theme: 'light',
        layout: {
          ...defaultLayout,
          navigationWidth: 999,
          listWidth: 1,
        },
      }),
      'utf8',
    );

    const store = new SettingsStore(directory);

    expect(store.get().layout).toEqual({
      ...defaultLayout,
      navigationWidth: 360,
      listWidth: 280,
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).layout).toEqual({
      ...defaultLayout,
      navigationWidth: 360,
      listWidth: 280,
    });
  });

  it('writes theme updates atomically and persists them', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const store = new SettingsStore(directory);

    expect(store.setTheme('dark')).toEqual({
      theme: 'dark',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'dark',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(() => readFileSync(`${settingsPath}.tmp`, 'utf8')).toThrow();
  });

  it('writes clamped layout updates without losing the theme', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const store = new SettingsStore(directory);
    store.setTheme('dark');

    const settings = store.setLayout({
      ...defaultLayout,
      navigationWidth: 500,
      listVisible: false,
    });

    expect(settings).toEqual({
      theme: 'dark',
      layout: {
        ...defaultLayout,
        navigationWidth: 360,
        listVisible: false,
      },
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual(settings);
  });

  it('recovers only an invalid navigation block and keeps other settings', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const damaged = JSON.stringify({
      theme: 'dark',
      layout: { ...defaultLayout, navigationVisible: false },
      navigation: {
        selected: 'unknown',
        notesGroupExpanded: false,
        expandedTags: ['work'],
      },
    });
    writeFileSync(settingsPath, damaged, 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({
      theme: 'dark',
      layout: { ...defaultLayout, navigationVisible: false },
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(readFileSync(`${settingsPath}.bak`, 'utf8')).toBe(damaged);
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).navigation).toEqual(
      defaultNavigationSettings,
    );
  });

  it('drops extra and over-limit expanded tags when reading valid JSON', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const validTags = Array.from(
      { length: 2001 },
      (_, index) => `tag-${index}`,
    );
    writeFileSync(
      settingsPath,
      JSON.stringify({
        theme: 'light',
        layout: defaultLayout,
        navigation: {
          selected: { tag: 'work' },
          notesGroupExpanded: false,
          expandedTags: ['valid', 'x'.repeat(513), ...validTags],
          legacy: true,
        },
      }),
      'utf8',
    );

    const store = new SettingsStore(directory);

    expect(store.get().navigation).toEqual({
      selected: { tag: 'work' },
      notesGroupExpanded: false,
      expandedTags: ['valid', ...validTags.slice(0, 1999)],
    } satisfies NavigationSettings);
    expect(store.get().navigation.expandedTags).toHaveLength(2000);
    expect(
      JSON.parse(readFileSync(settingsPath, 'utf8')).navigation.legacy,
    ).toBeUndefined();
  });

  it('writes navigation state atomically without losing other settings', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const store = new SettingsStore(directory);
    const navigation: NavigationSettings = {
      selected: { tag: 'work/project' },
      notesGroupExpanded: false,
      expandedTags: ['work', 'work/project'],
    };

    expect(store.setNavigation(navigation)).toEqual({
      theme: 'system',
      layout: defaultLayout,
      navigation,
      listView: defaultListViewSettings,
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).navigation).toEqual(
      navigation,
    );
    expect(() => readFileSync(`${settingsPath}.tmp`, 'utf8')).toThrow();
  });

  it('replaces an invalid list sort with updated while preserving other settings', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    writeFileSync(
      settingsPath,
      JSON.stringify({
        theme: 'dark',
        layout: defaultLayout,
        navigation: defaultNavigationSettings,
        listView: { sort: 'unsupported' },
      }),
      'utf8',
    );

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({
      theme: 'dark',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: defaultListViewSettings,
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).listView).toEqual(
      defaultListViewSettings,
    );
  });

  it('persists list sorting atomically without losing existing settings', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const store = new SettingsStore(directory);

    expect(store.setListView({ sort: 'created' })).toEqual({
      theme: 'system',
      layout: defaultLayout,
      navigation: defaultNavigationSettings,
      listView: { sort: 'created' },
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).listView).toEqual({
      sort: 'created',
    });
    expect(() => readFileSync(`${settingsPath}.tmp`, 'utf8')).toThrow();
  });
});
