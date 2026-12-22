// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DesktopApi } from '../src/shared/ipc.js';
import { App } from '../src/renderer/ui/App.js';
import { defaultLayout } from '../src/shared/layout.js';

afterEach(cleanup);

describe('Desktop App', () => {
  const setLayout = vi.fn<DesktopApi['setLayout']>();

  beforeEach(() => {
    setLayout.mockImplementation(async (layout) => ({
      ok: true,
      data: { layout },
    }));
    Object.defineProperty(window, 'chernovik', {
      configurable: true,
      value: {
        initialTheme: 'light',
        initialThemePreference: 'system',
        getAppInfo: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            version: '0.0.0',
            electron: '45.8.2',
            chromium: '140.0',
            platform: 'linux',
          },
        }),
        getTheme: vi.fn().mockResolvedValue({
          ok: true,
          data: { theme: 'system' },
        }),
        setTheme: vi.fn().mockResolvedValue({
          ok: true,
          data: { theme: 'system' },
        }),
        getWindowState: vi.fn(),
        getLayout: vi.fn().mockResolvedValue({
          ok: true,
          data: { layout: defaultLayout },
        }),
        setLayout,
        onThemeChanged: vi.fn(() => () => undefined),
        onLayoutTogglePanel: vi.fn(() => () => undefined),
      } satisfies DesktopApi,
    });
  });

  it('toggles panels through the shared action and persists visibility', async () => {
    const user = userEvent.setup();
    render(<App />);

    const hideNavigation = await screen.findByRole('button', {
      name: 'Скрыть панель навигации',
    });
    await user.click(hideNavigation);

    expect(setLayout).toHaveBeenCalledWith({
      ...defaultLayout,
      navigationVisible: false,
    });
    await waitFor(() => {
      expect(
        screen
          .getByRole('button', { name: 'Показать панель навигации' })
          .getAttribute('aria-pressed'),
      ).toBe('false');
    });
  });

  it('focuses search with slash and Ctrl+K, then Escape clears and returns focus', async () => {
    const user = userEvent.setup();
    render(<App />);

    const search = screen.getByRole('searchbox', { name: 'Поиск' });
    await user.keyboard('/');
    expect(document.activeElement).toBe(search);

    await user.type(search, 'черновик');
    await user.keyboard('{Escape}');
    expect((search as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(
      screen.getByRole('textbox', { name: 'Текст заметки' }),
    );

    await user.keyboard('{Control>}k{/Control}');
    expect(document.activeElement).toBe(search);
  });
});
