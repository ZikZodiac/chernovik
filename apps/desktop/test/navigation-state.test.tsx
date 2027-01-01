// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  DesktopApi,
  DesktopNavigationCounts,
  NavigationSettings,
  NavigationStartupSettings,
} from '../src/shared/ipc.js';
import { defaultLayout } from '../src/shared/layout.js';
import {
  defaultListViewSettings,
  defaultNavigationSettings,
} from '../src/shared/ipc.js';
import { ToastProvider, useToast } from '../src/renderer/ui/kit/Toast.js';
import { useNavigationState } from '../src/renderer/ui/useNavigationState.js';
import { getLocalDayRange } from '../src/shared/navigation-time.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function countsFor(all: number): DesktopNavigationCounts {
  return {
    all,
    untagged: all,
    tasks: all,
    today: all,
    pinned: all,
    archive: 0,
    trash: 0,
  };
}

function createApi(
  initialNavigation: NavigationStartupSettings = {
    selected: 'all',
    notesGroupExpanded: true,
  },
): DesktopApi {
  const savedNavigation: NavigationSettings = {
    ...defaultNavigationSettings,
    ...initialNavigation,
  };
  return {
    initialTheme: 'light',
    initialThemePreference: 'system',
    initialLayout: defaultLayout,
    initialNavigation,
    initialListView: defaultListViewSettings,
    getAppInfo: vi.fn<DesktopApi['getAppInfo']>(),
    getTheme: vi.fn<DesktopApi['getTheme']>(),
    setTheme: vi.fn<DesktopApi['setTheme']>(),
    getWindowState: vi.fn<DesktopApi['getWindowState']>(),
    getLayout: vi.fn<DesktopApi['getLayout']>(),
    setLayout: vi.fn<DesktopApi['setLayout']>(),
    getNavigation: vi.fn<DesktopApi['getNavigation']>().mockResolvedValue({
      ok: true,
      data: { navigation: savedNavigation },
    }),
    setNavigation: vi
      .fn<DesktopApi['setNavigation']>()
      .mockImplementation(async (navigation) => ({
        ok: true,
        data: { navigation },
      })),
    getListView: vi.fn<DesktopApi['getListView']>().mockResolvedValue({
      ok: true,
      data: { listView: defaultListViewSettings },
    }),
    setListView: vi
      .fn<DesktopApi['setListView']>()
      .mockImplementation(async (listView) => ({
        ok: true,
        data: { listView },
      })),
    createNote: vi.fn<DesktopApi['createNote']>(),
    openNote: vi.fn<DesktopApi['openNote']>(),
    appendNoteUpdate: vi.fn<DesktopApi['appendNoteUpdate']>(),
    listNotes: vi.fn<DesktopApi['listNotes']>(),
    searchNotes: vi.fn<DesktopApi['searchNotes']>(),
    getNavigationCounts: vi
      .fn<DesktopApi['getNavigationCounts']>()
      .mockResolvedValue({
        ok: true,
        data: {
          counts: countsFor(0),
          derivedMetadataPending: false,
          titleMetadataPending: false,
          titleMetadataFailed: false,
        },
      }),
    setNoteFlag: vi.fn<DesktopApi['setNoteFlag']>(),
    trashNote: vi.fn<DesktopApi['trashNote']>(),
    restoreNote: vi.fn<DesktopApi['restoreNote']>(),
    deleteNoteForever: vi.fn<DesktopApi['deleteNoteForever']>(),
    getTagTree: vi
      .fn<DesktopApi['getTagTree']>()
      .mockResolvedValue({ ok: true, data: [] }),
    previewTagOperation: vi.fn<DesktopApi['previewTagOperation']>(),
    assignTag: vi.fn<DesktopApi['assignTag']>(),
    renameTag: vi.fn<DesktopApi['renameTag']>(),
    moveTag: vi.fn<DesktopApi['moveTag']>(),
    deleteTag: vi.fn<DesktopApi['deleteTag']>(),
    setTagColor: vi.fn<DesktopApi['setTagColor']>(),
    onThemeChanged: vi.fn(() => () => undefined),
    onLayoutTogglePanel: vi.fn(() => () => undefined),
  };
}

function installApi(api: DesktopApi): void {
  Object.defineProperty(window, 'chernovik', {
    configurable: true,
    value: api,
  });
}

function Probe() {
  const { showToast } = useToast();
  const state = useNavigationState(showToast);
  return (
    <>
      <output data-testid="selected">
        {JSON.stringify(state.navigation.selected)}
      </output>
      <output data-testid="all-count">
        {state.counts?.all ?? 'not-loaded'}
      </output>
      <output data-testid="pending">
        {String(state.derivedMetadataPending || state.titleMetadataPending)}
      </output>
      <output data-testid="title-failed">
        {String(state.titleMetadataFailed)}
      </output>
      <button onClick={() => void state.refreshNavigation()} type="button">
        Refresh
      </button>
      <button onClick={() => state.selectView('tasks')} type="button">
        Select tasks
      </button>
      <button onClick={() => state.selectView('pinned')} type="button">
        Select pinned
      </button>
    </>
  );
}

function renderProbe(api: DesktopApi) {
  installApi(api);
  return render(
    <ToastProvider>
      <Probe />
    </ToastProvider>,
  );
}

async function flushPromises(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe('useNavigationState', () => {
  it('does not let older refresh responses overwrite newer data', async () => {
    const api = createApi();
    const oldCounts =
      deferred<Awaited<ReturnType<DesktopApi['getNavigationCounts']>>>();
    const oldTags = deferred<Awaited<ReturnType<DesktopApi['getTagTree']>>>();
    api.getNavigationCounts
      .mockImplementationOnce(() => oldCounts.promise)
      .mockResolvedValueOnce({
        ok: true,
        data: {
          counts: countsFor(2),
          derivedMetadataPending: false,
          titleMetadataPending: false,
          titleMetadataFailed: false,
        },
      });
    api.getTagTree
      .mockImplementationOnce(() => oldTags.promise)
      .mockResolvedValueOnce({ ok: true, data: [] });
    renderProbe(api);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await flushPromises();
    expect(screen.getByTestId('all-count').textContent).toBe('2');

    await act(async () => {
      oldCounts.resolve({
        ok: true,
        data: {
          counts: countsFor(1),
          derivedMetadataPending: false,
          titleMetadataPending: false,
          titleMetadataFailed: false,
        },
      });
      oldTags.resolve({ ok: true, data: [] });
    });
    await flushPromises();
    expect(screen.getByTestId('all-count').textContent).toBe('2');
  });

  it('shows only one toast when refresh IPC repeatedly fails', async () => {
    const api = createApi();
    api.getNavigationCounts.mockResolvedValue({
      ok: false,
      error: { code: 'INTERNAL_ERROR', message: 'IPC failed' },
    });
    renderProbe(api);
    await flushPromises();

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('focus'));
    });
    await flushPromises();

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).toContain(
      'Не удалось обновить навигацию.',
    );
    expect(screen.getByTestId('all-count').textContent).toBe('not-loaded');
  });

  it('falls back to all notes when the persisted selected tag disappeared', async () => {
    const api = createApi({
      selected: { tag: 'removed/tag' },
      notesGroupExpanded: true,
    });
    api.getNavigation.mockResolvedValue({
      ok: true,
      data: {
        navigation: {
          selected: { tag: 'removed/tag' },
          notesGroupExpanded: true,
          expandedTags: ['removed'],
        },
      },
    });
    renderProbe(api);
    await flushPromises();

    expect(screen.getByTestId('selected').textContent).toBe('"all"');
  });

  it('refreshes at the next local midnight using the new day range', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 23, 59, 58));
    const api = createApi();
    renderProbe(api);
    await flushPromises();
    const firstRange = api.getNavigationCounts.mock.calls[0]?.[0].today;
    expect(firstRange).toEqual(getLocalDayRange());

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(api.getNavigationCounts).toHaveBeenCalledTimes(2);
    expect(api.getNavigationCounts.mock.calls[1]?.[0].today).toEqual(
      getLocalDayRange(),
    );
  });

  it('polls while either metadata reindex is pending and stops when it finishes', async () => {
    vi.useFakeTimers();
    const api = createApi();
    api.getNavigationCounts
      .mockResolvedValueOnce({
        ok: true,
        data: {
          counts: countsFor(4),
          derivedMetadataPending: false,
          titleMetadataPending: true,
          titleMetadataFailed: false,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          counts: countsFor(4),
          derivedMetadataPending: false,
          titleMetadataPending: false,
          titleMetadataFailed: false,
        },
      });
    renderProbe(api);
    await flushPromises();

    expect(screen.getByTestId('pending').textContent).toBe('true');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_999);
    });
    expect(api.getNavigationCounts).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(api.getNavigationCounts).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('pending').textContent).toBe('false');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(api.getNavigationCounts).toHaveBeenCalledTimes(2);
  });

  it('stops polling after a title reindex failure is reported', async () => {
    vi.useFakeTimers();
    const api = createApi();
    api.getNavigationCounts.mockResolvedValue({
      ok: true,
      data: {
        counts: countsFor(4),
        derivedMetadataPending: false,
        titleMetadataPending: true,
        titleMetadataFailed: true,
      },
    });
    renderProbe(api);
    await flushPromises();

    expect(screen.getByTestId('pending').textContent).toBe('true');
    expect(screen.getByTestId('title-failed').textContent).toBe('true');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(api.getNavigationCounts).toHaveBeenCalledTimes(1);
  });

  it('debounces writes and persists the last navigation action', async () => {
    vi.useFakeTimers();
    const api = createApi();
    renderProbe(api);
    await flushPromises();

    fireEvent.click(screen.getByRole('button', { name: 'Select tasks' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Select pinned' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(api.setNavigation).toHaveBeenCalledOnce();
    expect(api.setNavigation).toHaveBeenCalledWith(
      expect.objectContaining({ selected: 'pinned' }),
    );
  });
});
