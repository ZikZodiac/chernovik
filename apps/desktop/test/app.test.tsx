// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DesktopApi } from '../src/shared/ipc.js';
import { App } from '../src/renderer/ui/App.js';
import { defaultLayout } from '../src/shared/layout.js';
import {
  defaultListViewSettings,
  defaultNavigationSettings,
  defaultNavigationStartup,
} from '../src/shared/ipc.js';

afterEach(() => {
  cleanup();
  window.history.replaceState({}, '', '/');
  vi.unstubAllEnvs();
});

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
        initialLayout: defaultLayout,
        initialNavigation: defaultNavigationStartup,
        initialListView: defaultListViewSettings,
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
        getNavigation: vi.fn().mockResolvedValue({
          ok: true,
          data: { navigation: defaultNavigationSettings },
        }),
        setNavigation: vi
          .fn<DesktopApi['setNavigation']>()
          .mockImplementation(async (navigation) => ({
            ok: true,
            data: { navigation },
          })),
        getListView: vi.fn().mockResolvedValue({
          ok: true,
          data: { listView: defaultListViewSettings },
        }),
        setListView: vi
          .fn<DesktopApi['setListView']>()
          .mockImplementation(async (listView) => ({
            ok: true,
            data: { listView },
          })),
        createNote: vi.fn<DesktopApi['createNote']>().mockResolvedValue({
          ok: false,
          error: { code: 'STORAGE_ERROR', message: 'Unable to create note.' },
        }),
        listNotes: vi.fn<DesktopApi['listNotes']>().mockResolvedValue({
          ok: true,
          data: {
            notes: [],
            derivedMetadataPending: false,
            titleMetadataPending: false,
            titleMetadataFailed: false,
          },
        }),
        searchNotes: vi.fn<DesktopApi['searchNotes']>().mockResolvedValue({
          ok: true,
          data: { results: [] },
        }),
        getNavigationCounts: vi.fn().mockResolvedValue({
          ok: true,
          data: {
            counts: {
              all: 0,
              untagged: 0,
              tasks: 0,
              today: 0,
              pinned: 0,
              archive: 0,
              trash: 0,
            },
            derivedMetadataPending: false,
            titleMetadataPending: false,
            titleMetadataFailed: false,
          },
        }),
        getTagTree: vi.fn().mockResolvedValue({ ok: true, data: [] }),
        previewTagOperation: vi.fn<DesktopApi['previewTagOperation']>(),
        assignTag: vi.fn<DesktopApi['assignTag']>(),
        renameTag: vi.fn<DesktopApi['renameTag']>(),
        moveTag: vi.fn<DesktopApi['moveTag']>(),
        deleteTag: vi.fn<DesktopApi['deleteTag']>(),
        setTagColor: vi.fn<DesktopApi['setTagColor']>(),
        onThemeChanged: vi.fn(() => () => undefined),
        onLayoutTogglePanel: vi.fn(() => () => undefined),
        onFlushRequested: vi.fn(() => () => undefined),
        acknowledgeFlush: vi.fn(),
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

  it('shows one create action in the editor for an empty library', async () => {
    const { container } = render(<App />);

    expect(
      screen.getByText('Выберите заметку или создайте новую'),
    ).toBeTruthy();
    expect(await screen.findByText('Здесь пока нет заметок')).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: 'Новая заметка' }),
    ).toHaveLength(1);
    expect(
      container.querySelector('.editor-empty-state [role="tooltip"]')
        ?.textContent,
    ).toBe('Создать заметку · Ctrl+N');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('routes Ctrl+N through the note creation action', async () => {
    render(<App />);

    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });

    await waitFor(() => {
      expect(window.chernovik.createNote).toHaveBeenCalledOnce();
    });
    expect(screen.getByRole('alert').textContent).toBe(
      'Не удалось создать заметку.',
    );
  });

  it('searches the current section with Ctrl+F and the whole library with Ctrl+Shift+F', async () => {
    const archiveNavigation = {
      ...defaultNavigationSettings,
      selected: 'archive' as const,
    };
    Object.defineProperty(window, 'chernovik', {
      configurable: true,
      value: {
        ...window.chernovik,
        initialNavigation: {
          ...defaultNavigationStartup,
          selected: 'archive' as const,
        },
        getNavigation: vi.fn().mockResolvedValue({
          ok: true,
          data: { navigation: archiveNavigation },
        }),
      } satisfies DesktopApi,
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: 'Архив' });

    fireEvent.keyDown(window, {
      key: 'а',
      code: 'KeyF',
      ctrlKey: true,
    });
    const search = await screen.findByRole('searchbox', { name: 'Поиск' });
    expect(search.getAttribute('placeholder')).toBe('Поиск в «Архив»');
    await user.type(search, 'запрос');
    await waitFor(() => {
      expect(window.chernovik.searchNotes).toHaveBeenCalledWith({
        query: 'запрос',
        filter: 'archive',
        limit: 200,
        prefix: true,
      });
    });

    fireEvent.keyDown(window, {
      key: 'а',
      code: 'KeyF',
      ctrlKey: true,
      shiftKey: true,
    });
    await screen.findByRole('heading', { name: 'Все заметки' });
    expect(search.getAttribute('placeholder')).toBe('Поиск по всей библиотеке');
    await waitFor(() => {
      expect(window.chernovik.searchNotes).toHaveBeenLastCalledWith({
        query: 'запрос',
        filter: 'all',
        limit: 200,
        prefix: true,
      });
    });
  });

  it('opens the header search with shortcuts and returns focus after Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.keyboard('/');
    const search = await screen.findByRole('searchbox', { name: 'Поиск' });
    expect(document.activeElement).toBe(search);

    await user.type(search, 'черновик');
    await user.keyboard('{Escape}');
    expect((search as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(search);
    await user.keyboard('{Escape}');
    const searchSurface = document.querySelector('.note-list-search-surface');
    if (!searchSurface) {
      throw new Error('The search surface was not rendered.');
    }
    fireEvent.transitionEnd(searchSurface, { propertyName: 'transform' });
    expect(
      screen
        .getByRole('button', { name: 'Поиск' })
        .getAttribute('aria-expanded'),
    ).toBe('false');
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Поиск' }),
    );

    await user.keyboard('{Control>}k{/Control}');
    expect(document.activeElement).toBe(
      await screen.findByRole('searchbox', { name: 'Поиск' }),
    );
  });

  it('omits the navigation landmark on the first render when initially hidden', () => {
    const hiddenLayout = { ...defaultLayout, navigationVisible: false };
    Object.defineProperty(window, 'chernovik', {
      configurable: true,
      value: {
        ...window.chernovik,
        initialLayout: hiddenLayout,
        getLayout: vi.fn().mockResolvedValue({
          ok: true,
          data: { layout: hiddenLayout },
        }),
      } satisfies DesktopApi,
    });

    render(<App />);

    expect(screen.queryByRole('navigation', { name: 'Навигация' })).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'Показать панель навигации' })
        .getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('does not expose the catalog route in a production build', () => {
    window.history.pushState({}, '', '/?catalog=1');
    vi.stubEnv('DEV', false);
    vi.stubEnv('MODE', 'production');

    render(<App />);

    expect(screen.queryByTestId('component-catalog')).toBeNull();
    expect(document.querySelector('.editor-header')).not.toBeNull();
  });

  it('does not render a visible catalog link in development', () => {
    vi.stubEnv('DEV', true);

    render(<App />);

    expect(
      screen.queryByRole('link', { name: 'Каталог компонентов' }),
    ).toBeNull();
  });

  it('opens the component catalog only through its development query route', () => {
    window.history.pushState({}, '', '/?catalog=1');
    vi.stubEnv('DEV', true);

    render(<App />);

    expect(screen.getByTestId('component-catalog')).toBeDefined();
  });
});
