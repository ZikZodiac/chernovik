// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesktopApi, DesktopSearchResult } from '../src/shared/ipc.js';
import { useNoteSearchState } from '../src/renderer/ui/useNoteSearchState.js';

type SearchResponse = Awaited<ReturnType<DesktopApi['searchNotes']>>;

describe('desktop search state', () => {
  let searchNotes: ReturnType<typeof vi.fn<DesktopApi['searchNotes']>>;
  let pendingResponses: Array<(response: SearchResponse) => void>;
  const showToast = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    pendingResponses = [];
    searchNotes = vi.fn<DesktopApi['searchNotes']>(
      () =>
        new Promise((resolve) => {
          pendingResponses.push(resolve);
        }),
    );
    Object.defineProperty(window, 'chernovik', {
      configurable: true,
      value: { searchNotes },
    });
    showToast.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('debounces 20 requests and only applies the latest scoped response', async () => {
    const { rerender } = render(
      <SearchProbe query="first" view="archive" showToast={showToast} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120);
    });
    expect(searchNotes).toHaveBeenCalledOnce();

    await act(async () => {
      rerender(
        <SearchProbe query="query-1" view="archive" showToast={showToast} />,
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120);
    });
    expect(searchNotes).toHaveBeenCalledTimes(2);
    expect(searchNotes).toHaveBeenCalledWith({
      query: 'query-1',
      filter: 'archive',
      limit: 200,
      prefix: true,
    });

    for (let index = 2; index < 20; index += 1) {
      await act(async () => {
        rerender(
          <SearchProbe
            query={`query-${index}`}
            view="archive"
            showToast={showToast}
          />,
        );
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(120);
      });
    }
    expect(searchNotes).toHaveBeenCalledTimes(20);

    await act(async () => {
      for (let index = 0; index < 19; index += 1) {
        const resolver = pendingResponses[index];
        if (!resolver) {
          throw new Error(`Search request ${index} was not started.`);
        }
        resolver({
          ok: true,
          data: { results: [makeResult(`Устаревший ${index}`)] },
        });
      }
    });
    expect(screen.queryByText(/Устаревший/u)).toBeNull();

    const latestResolver = pendingResponses[19];
    if (!latestResolver) {
      throw new Error('The latest search request was not started.');
    }
    await act(async () => {
      latestResolver({
        ok: true,
        data: { results: [makeResult('Последний')] },
      });
    });
    expect(screen.getByText('Последний')).toBeTruthy();
  });

  it('ignores punctuation-only input and reports IPC errors without dropping the query', async () => {
    const { rerender } = render(
      <SearchProbe query="!!!" view="all" showToast={showToast} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(searchNotes).not.toHaveBeenCalled();

    rerender(<SearchProbe query="слово" view="all" showToast={showToast} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120);
    });
    const resolver = pendingResponses[0];
    if (!resolver) {
      throw new Error('The current search request was not started.');
    }
    await act(async () => {
      resolver({
        ok: false,
        error: { code: 'STORAGE_ERROR', message: 'Search failed.' },
      });
    });

    expect(showToast).toHaveBeenCalledWith(
      'Не удалось выполнить поиск',
      'alert',
    );
    expect(screen.getByLabelText('query').textContent).toBe('слово');
  });
});

function SearchProbe({
  query,
  view,
  showToast,
}: {
  query: string;
  view: 'all' | 'archive';
  showToast: (message: string, role?: 'status' | 'alert') => void;
}) {
  const state = useNoteSearchState(view, true, query, 0, showToast);
  return (
    <div>
      <output aria-label="query">{query}</output>
      <output aria-label="active">{String(state.active)}</output>
      {state.results.map((result) => (
        <span key={result.id}>{result.title}</span>
      ))}
    </div>
  );
}

function makeResult(title: string): DesktopSearchResult {
  return {
    id: '018f0000-0000-7000-8000-000000000001',
    title,
    titleKey: title.toLowerCase(),
    excerpt: title,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    isPinned: false,
    isFavorite: false,
    isArchived: false,
    trashedAt: null,
    snippet: `\u0002${title}\u0003`,
  };
}
