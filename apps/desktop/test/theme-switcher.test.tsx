// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DesktopApi } from '../src/shared/ipc.js';
import { ThemeSwitcher } from '../src/renderer/ui/ThemeSwitcher.js';

afterEach(cleanup);

describe('ThemeSwitcher', () => {
  const setTheme = vi.fn<DesktopApi['setTheme']>();

  beforeEach(() => {
    setTheme.mockReset();
    setTheme.mockResolvedValue({ ok: true, data: { theme: 'dark' } });
    Object.defineProperty(window, 'chernovik', {
      configurable: true,
      value: { setTheme } satisfies Pick<DesktopApi, 'setTheme'>,
    });
  });

  it('updates the theme attribute and sends theme changes through IPC', async () => {
    document.documentElement.dataset.theme = 'light';
    const user = userEvent.setup();
    const onThemeChange = vi.fn();

    render(<ThemeSwitcher theme="light" onThemeChange={onThemeChange} />);
    await user.click(screen.getByRole('button', { name: 'Тёмная' }));

    expect(setTheme).toHaveBeenCalledWith('dark');
    expect(onThemeChange).toHaveBeenCalledWith('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('shows a typed IPC error without changing the selected theme', async () => {
    setTheme.mockResolvedValue({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'Не удалось сохранить тему.' },
    });
    const user = userEvent.setup();

    render(<ThemeSwitcher theme="light" onThemeChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Тёмная' }));

    expect(screen.getByRole('alert').textContent).toContain(
      'Не удалось сохранить тему.',
    );
    expect(
      screen
        .getByRole('button', { name: 'Светлая' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });
});
