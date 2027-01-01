// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { NoteListRequest } from '../src/shared/ipc.js';
import { useNoteListState } from '../src/renderer/ui/useNoteListState.js';

const noToast = (): void => undefined;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useNoteListState', () => {
  it('requests 100 notes explicitly and loads the next cursor once', async () => {
    const cursor = {
      filter: 'all',
      sort: 'updated' as const,
      pinned: 0,
      sortValue: 1_700_000_000_000,
      ftsId: 99,
    };
    const listNotes = vi
      .fn()
      .mockResolvedValueOnce(okPage(makeNotes(100), cursor))
      .mockResolvedValueOnce(okPage([makeNote(100)]));
    installApi({ listNotes });

    render(<Probe />);
    await waitFor(() => {
      expect(screen.getByTestId('note-count').textContent).toBe('100');
      expect(screen.getByTestId('loading').textContent).toBe('false');
      expect(screen.getByTestId('has-next-page').textContent).toBe('true');
    });
    expect(listNotes).toHaveBeenCalledWith({
      filter: 'all',
      sort: 'updated',
      limit: 100,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Загрузить ещё' }));
    fireEvent.click(screen.getByRole('button', { name: 'Загрузить ещё' }));
    expect(listNotes).toHaveBeenCalledTimes(2);
    await waitFor(() => {
      expect(screen.getByTestId('note-count').textContent).toBe('101');
    });
    expect(listNotes).toHaveBeenCalledTimes(2);
    expect(listNotes).toHaveBeenLastCalledWith({
      filter: 'all',
      sort: 'updated',
      cursor,
      limit: 100,
    });
  });

  it('discards a stale response after changing the selected view', async () => {
    let resolveAll: ((page: ReturnType<typeof okPage>) => void) | undefined;
    const allPage = new Promise<ReturnType<typeof okPage>>((resolve) => {
      resolveAll = resolve;
    });
    const listNotes = vi.fn((request: NoteListRequest) =>
      request.filter === 'trash'
        ? Promise.resolve(okPage([makeNote(2, 'trash')]))
        : allPage,
    );
    installApi({ listNotes });
    const rendered = render(<Probe view="all" />);

    rendered.rerender(<Probe view="trash" />);
    await waitFor(() => {
      expect(screen.getByTestId('titles').textContent).toBe('trash');
    });
    await act(async () => {
      resolveAll?.(okPage([makeNote(1, 'stale all')]));
    });
    expect(screen.getByTestId('titles').textContent).toBe('trash');
  });

  it('retains the title reindex status returned with the first page', async () => {
    const pendingPage = okPage([makeNote(0)]);
    pendingPage.data.titleMetadataPending = true;
    installApi({ listNotes: vi.fn().mockResolvedValue(pendingPage) });

    render(<Probe />);
    await waitFor(() => {
      expect(screen.getByTestId('title-pending').textContent).toBe('true');
    });
  });

  it('keeps the previous rows on IPC failure and retries the new view from page one', async () => {
    const listNotes = vi
      .fn()
      .mockResolvedValueOnce(okPage([makeNote(0)]))
      .mockResolvedValueOnce({
        ok: false,
        error: { message: 'storage error' },
      })
      .mockResolvedValueOnce(okPage([makeNote(1, 'trash')]));
    installApi({ listNotes });
    const rendered = render(<Probe view="all" />);
    await waitFor(() => {
      expect(screen.getByTestId('titles').textContent).toBe('note-0');
    });

    rendered.rerender(<Probe view="trash" />);
    await waitFor(() => {
      expect(screen.getByTestId('error').textContent).toBe('true');
    });
    expect(screen.getByTestId('titles').textContent).toBe('note-0');

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await waitFor(() => {
      expect(screen.getByTestId('titles').textContent).toBe('trash');
    });
    expect(listNotes).toHaveBeenLastCalledWith({
      filter: 'trash',
      limit: 100,
    });
  });

  it('retries a failed first page and persists changed sorting', async () => {
    const listNotes = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { message: 'storage error' } })
      .mockResolvedValue(okPage([makeNote(0)]));
    const setListView = vi.fn().mockResolvedValue({
      ok: true,
      data: { listView: { sort: 'title' } },
    });
    installApi({ listNotes, setListView });
    render(<Probe />);

    expect(
      await screen.findByText('Не удалось загрузить список заметок.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await waitFor(() => {
      expect(screen.getByTestId('titles').textContent).toBe('note-0');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Название' }));
    await waitFor(
      () => {
        expect(setListView).toHaveBeenCalledWith({
          sort: 'title',
        });
      },
      { timeout: 1_000 },
    );
  });
});

function Probe({ view = 'all' }: { view?: 'all' | 'trash' }) {
  const state = useNoteListState(view, noToast);
  return (
    <div>
      <output data-testid="note-count">{state.dataSource.notes.length}</output>
      <output data-testid="titles">
        {state.dataSource.notes.map((note) => note.title).join(',')}
      </output>
      <output data-testid="sort">{state.sort}</output>
      <output data-testid="loading">{String(state.dataSource.loading)}</output>
      <output data-testid="has-next-page">
        {String(state.dataSource.nextCursor !== undefined)}
      </output>
      <output data-testid="error">{String(state.dataSource.error)}</output>
      <output data-testid="title-pending">
        {String(state.titleMetadataPending)}
      </output>
      {state.dataSource.error ? (
        <span>Не удалось загрузить список заметок.</span>
      ) : null}
      {state.dataSource.error ? (
        <button onClick={() => void state.dataSource.retry()} type="button">
          Повторить
        </button>
      ) : null}
      <button onClick={() => void state.dataSource.loadMore()} type="button">
        Загрузить ещё
      </button>
      <button onClick={() => state.setSort('title')} type="button">
        Название
      </button>
    </div>
  );
}

function installApi(overrides: {
  listNotes: (request: NoteListRequest) => Promise<unknown>;
  setListView?: (listView: { sort: string }) => Promise<unknown>;
}): void {
  Object.defineProperty(window, 'chernovik', {
    configurable: true,
    value: {
      initialListView: { sort: 'updated' },
      getListView: vi.fn().mockResolvedValue({
        ok: true,
        data: { listView: { sort: 'updated' } },
      }),
      setListView:
        overrides.setListView ??
        vi.fn().mockResolvedValue({
          ok: true,
          data: { listView: { sort: 'updated' } },
        }),
      listNotes: overrides.listNotes,
    },
  });
}

function makeNotes(count: number) {
  return Array.from({ length: count }, (_, index) => makeNote(index));
}

function makeNote(index: number, title = `note-${index}`) {
  return {
    id: `018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
    title,
    titleKey: title.toLowerCase(),
    excerpt: '',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    isPinned: false,
    isFavorite: false,
    isArchived: false,
    trashedAt: null,
    tags: [],
  };
}

function okPage(
  notes: ReturnType<typeof makeNote>[],
  nextCursor?: {
    filter: string;
    sort: 'updated';
    pinned: number;
    sortValue: number;
    ftsId: number;
  },
) {
  return {
    ok: true,
    data: {
      notes,
      ...(nextCursor === undefined ? {} : { nextCursor }),
      derivedMetadataPending: false,
      titleMetadataPending: false,
    },
  };
}
