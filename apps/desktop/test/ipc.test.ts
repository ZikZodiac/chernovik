import { describe, expect, it } from 'vitest';

import { resolveInitialThemeArguments } from '../src/preload/theme-arguments.js';
import { ipcContracts } from '../src/shared/ipc.js';

describe('IPC schemas', () => {
  it('rejects invalid theme values and extra request properties', () => {
    const schema = ipcContracts['theme:set'].request;

    expect(schema.safeParse({ theme: 'automatic' }).success).toBe(false);
    expect(schema.safeParse({ theme: 'dark', extra: true }).success).toBe(
      false,
    );
  });

  it('rejects renderer responses with invalid theme values', () => {
    const schema = ipcContracts['theme:changed'].event;

    expect(schema.safeParse('sepia').success).toBe(false);
  });

  it('validates layout requests and panel-toggle events', () => {
    expect(
      ipcContracts['layout:set'].request.safeParse({
        layout: {
          navigationWidth: -10,
          listWidth: 999,
          navigationVisible: true,
          listVisible: false,
        },
      }).success,
    ).toBe(true);
    expect(
      ipcContracts['layout:set'].request.safeParse({
        layout: {
          navigationWidth: 236,
          listWidth: 300,
          navigationVisible: true,
          listVisible: true,
          extra: true,
        },
      }).success,
    ).toBe(false);
    expect(
      ipcContracts['layout:toggle-panel'].event.safeParse({
        panel: 'sidebar',
      }).success,
    ).toBe(false);
  });

  it('falls back to the system theme for unknown preload arguments', () => {
    expect(
      resolveInitialThemeArguments(
        [
          '--chernovik-theme-preference=sepia',
          '--chernovik-initial-theme=sepia',
        ],
        'dark',
      ),
    ).toEqual({ initialTheme: 'dark', themePreference: 'system' });
  });
});
