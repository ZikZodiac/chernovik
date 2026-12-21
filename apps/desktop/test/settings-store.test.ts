import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { SettingsStore } from '../src/main/settings-store.js';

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

    expect(store.get()).toEqual({ theme: 'system' });
  });

  it('backs up invalid settings and restores defaults', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    writeFileSync(settingsPath, '{"theme":"invalid"}', 'utf8');

    const store = new SettingsStore(directory);

    expect(store.get()).toEqual({ theme: 'system' });
    expect(readFileSync(`${settingsPath}.bak`, 'utf8')).toBe(
      '{"theme":"invalid"}',
    );
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'system',
    });
  });

  it('writes theme updates atomically and persists them', () => {
    const directory = createUserDataPath();
    const settingsPath = join(directory, 'settings.json');
    const store = new SettingsStore(directory);

    expect(store.setTheme('dark')).toEqual({ theme: 'dark' });
    expect(JSON.parse(readFileSync(settingsPath, 'utf8'))).toEqual({
      theme: 'dark',
    });
    expect(() => readFileSync(`${settingsPath}.tmp`, 'utf8')).toThrow();
  });
});
