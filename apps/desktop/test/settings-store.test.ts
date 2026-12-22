import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { SettingsStore } from '../src/main/settings-store.js';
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

    expect(store.get()).toEqual({ theme: 'system', layout: defaultLayout });
  });

  it('persists defaults atomically on first launch', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');

    new SettingsStore(directory);

    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'system',
      layout: defaultLayout,
    });
    expect(() => readFileSync(`${settingsPath}.tmp`, 'utf8')).toThrow();
  });

  it('backs up invalid settings and restores defaults', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    writeFileSync(settingsPath, '{"theme":"invalid"}', 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({ theme: 'system', layout: defaultLayout });
    expect(readFileSync(`${settingsPath}.bak`, 'utf8')).toBe(
      '{"theme":"invalid"}',
    );
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'system',
      layout: defaultLayout,
    });
  });

  it('migrates settings without a layout while preserving the theme', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    writeFileSync(settingsPath, '{"theme":"dark"}', 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({ theme: 'dark', layout: defaultLayout });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'dark',
      layout: defaultLayout,
    });
  });

  it('recovers a malformed layout without resetting a valid theme', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const damagedSettings =
      '{"theme":"dark","layout":{"navigationWidth":"wide"}}';
    writeFileSync(settingsPath, damagedSettings, 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({ theme: 'dark', layout: defaultLayout });
    expect(readFileSync(`${settingsPath}.bak`, 'utf8')).toBe(damagedSettings);
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'dark',
      layout: defaultLayout,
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
      navigationWidth: 250,
      listWidth: 280,
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8')).layout).toEqual({
      ...defaultLayout,
      navigationWidth: 250,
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
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'dark',
      layout: defaultLayout,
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
        navigationWidth: 250,
        listVisible: false,
      },
    });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual(settings);
  });
});
