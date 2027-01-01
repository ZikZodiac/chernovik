import { useCallback, useEffect, useRef, useState } from 'react';

import type { NoteSortOrder } from '@chernovik/core';
import type {
  DesktopNoteListPage,
  ListViewSettings,
  NavigationView,
} from '../../shared/ipc.js';
import { noteListPageSize } from '../../shared/note-list.js';
import { strings } from '../../shared/strings.js';
import { getNoteListFilter } from './note-list-utils.js';

export type DesktopListNote = DesktopNoteListPage['notes'][number];

export interface NoteListDataSource {
  notes: readonly DesktopListNote[];
  nextCursor: DesktopNoteListPage['nextCursor'];
  loading: boolean;
  loadingMore: boolean;
  error: boolean;
  loadMore: () => Promise<void>;
  retry: () => Promise<void>;
}

export type NoteAction =
  'pin' | 'favorite' | 'archive' | 'trash' | 'restore' | 'deleteForever';

export function useNoteListState(
  view: NavigationView,
  showToast: (
    message: string,
    role?: 'status' | 'alert',
    action?: { label: string; onClick: () => void },
  ) => void,
) {
  const [sort, setSortState] = useState<NoteSortOrder>(
    window.chernovik.initialListView.sort,
  );
  const [notes, setNotes] = useState<DesktopListNote[]>([]);
  const [nextCursor, setNextCursor] =
    useState<DesktopNoteListPage['nextCursor']>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [titleMetadataPending, setTitleMetadataPending] = useState(false);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [listViewLoaded, setListViewLoaded] = useState(false);
  const requestId = useRef(0);
  const notesRef = useRef(notes);
  const nextCursorRef = useRef(nextCursor);
  const loadedPageCount = useRef(1);
  const loadMoreInFlight = useRef(false);
  const inFlightPages = useRef(new Map<string, Promise<DesktopNoteListPage>>());
  const sortTouched = useRef(false);
  const settingsLoaded = useRef(false);
  const persistedSort = useRef(sort);
  const errorToastShown = useRef(false);

  const filterKey = JSON.stringify(view);
  const requestSort = view === 'trash' ? undefined : sort;
  const queryKey = `${filterKey}:${requestSort ?? 'trash'}`;

  notesRef.current = notes;
  nextCursorRef.current = nextCursor;

  const notifyError = useCallback((): void => {
    setError(true);
    if (!errorToastShown.current) {
      errorToastShown.current = true;
      showToast(strings.noteListError, 'alert');
    }
  }, [showToast]);

  const fetchPage = useCallback(
    async (
      pageCursor: DesktopNoteListPage['nextCursor'],
    ): Promise<DesktopNoteListPage> => {
      const requestFilter = getNoteListFilter(view);
      const requestKey = JSON.stringify({
        filter: requestFilter,
        sort: requestSort,
        cursor: pageCursor,
      });
      const inFlight = inFlightPages.current.get(requestKey);
      if (inFlight) {
        return inFlight;
      }
      const requestPromise = window.chernovik
        .listNotes({
          filter: requestFilter,
          ...(requestSort === undefined ? {} : { sort: requestSort }),
          ...(pageCursor === undefined ? {} : { cursor: pageCursor }),
          limit: noteListPageSize,
        })
        .then((request) => {
          if (!request.ok) {
            throw new Error(request.error.message);
          }
          return request.data;
        });
      inFlightPages.current.set(requestKey, requestPromise);
      void requestPromise.then(
        () => {
          if (inFlightPages.current.get(requestKey) === requestPromise) {
            inFlightPages.current.delete(requestKey);
          }
        },
        () => {
          if (inFlightPages.current.get(requestKey) === requestPromise) {
            inFlightPages.current.delete(requestKey);
          }
        },
      );
      return requestPromise;
    },
    [requestSort, view],
  );

  const loadFirstPage = useCallback(async (): Promise<void> => {
    const activeRequestId = ++requestId.current;
    loadedPageCount.current = 1;
    nextCursorRef.current = undefined;
    setLoading(true);
    setLoadingMore(false);
    setNextCursor(undefined);
    loadMoreInFlight.current = false;
    try {
      const page = await fetchPage(undefined);
      if (activeRequestId !== requestId.current) {
        return;
      }
      notesRef.current = page.notes;
      nextCursorRef.current = page.nextCursor;
      setNotes(page.notes);
      setNextCursor(page.nextCursor);
      setTitleMetadataPending(page.titleMetadataPending);
      setError(false);
      errorToastShown.current = false;
    } catch {
      if (activeRequestId === requestId.current) {
        notifyError();
      }
    } finally {
      if (activeRequestId === requestId.current) {
        setLoading(false);
      }
    }
  }, [fetchPage, notifyError]);

  const refreshList = useCallback(async (): Promise<void> => {
    const activeRequestId = ++requestId.current;
    const pagesToLoad = loadedPageCount.current;
    const refreshedNotes: DesktopListNote[] = [];
    let refreshedTitleMetadataPending = false;
    let cursor: DesktopNoteListPage['nextCursor'];
    setLoading(true);
    setLoadingMore(false);
    loadMoreInFlight.current = false;
    try {
      for (let pageIndex = 0; pageIndex < pagesToLoad; pageIndex += 1) {
        const page = await fetchPage(cursor);
        if (activeRequestId !== requestId.current) {
          return;
        }
        refreshedNotes.push(...page.notes);
        refreshedTitleMetadataPending = page.titleMetadataPending;
        cursor = page.nextCursor;
        if (cursor === undefined) {
          break;
        }
      }
      if (activeRequestId !== requestId.current) {
        return;
      }
      notesRef.current = refreshedNotes;
      nextCursorRef.current = cursor;
      setNotes(refreshedNotes);
      setNextCursor(cursor);
      setTitleMetadataPending(refreshedTitleMetadataPending);
      setError(false);
      errorToastShown.current = false;
    } catch {
      if (activeRequestId === requestId.current) {
        notifyError();
      }
    } finally {
      if (activeRequestId === requestId.current) {
        setLoading(false);
      }
    }
  }, [fetchPage, notifyError]);

  const loadMore = useCallback(async (): Promise<void> => {
    const cursor = nextCursorRef.current;
    const activeRequestId = requestId.current;
    if (cursor === undefined || loadMoreInFlight.current || loading) {
      return;
    }
    loadMoreInFlight.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchPage(cursor);
      if (activeRequestId !== requestId.current) {
        return;
      }
      const nextNotes = [...notesRef.current, ...page.notes];
      notesRef.current = nextNotes;
      nextCursorRef.current = page.nextCursor;
      loadedPageCount.current += 1;
      setNotes(nextNotes);
      setNextCursor(page.nextCursor);
      setTitleMetadataPending(page.titleMetadataPending);
      setError(false);
      errorToastShown.current = false;
    } catch {
      if (activeRequestId === requestId.current) {
        notifyError();
      }
    } finally {
      if (activeRequestId === requestId.current) {
        loadMoreInFlight.current = false;
        setLoadingMore(false);
      }
    }
  }, [fetchPage, loading, notifyError]);

  const retry = useCallback(async (): Promise<void> => {
    if (nextCursorRef.current !== undefined) {
      await loadMore();
      return;
    }
    await loadFirstPage();
  }, [loadFirstPage, loadMore]);

  const setSort = useCallback((nextSort: NoteSortOrder): void => {
    sortTouched.current = true;
    setSortState(nextSort);
  }, []);

  const performAction = useCallback(
    async (
      id: string,
      action: NoteAction,
      refreshWorkspace: () => Promise<void>,
      fallbackNote?: DesktopListNote,
    ): Promise<boolean> => {
      const currentNote =
        notesRef.current.find((note) => note.id === id) ?? fallbackNote;
      if (!currentNote) {
        showToast(strings.noteActionError, 'alert');
        return false;
      }

      try {
        const response = await runAction(id, action, currentNote, view);
        if (!response.ok) {
          showToast(strings.noteActionError, 'alert');
          return false;
        }

        const updatedNote = applyNoteAction(currentNote, action, response.data);
        const previousNotes = notesRef.current;
        const previousIndex = previousNotes.findIndex((note) => note.id === id);
        const nextNotes = previousNotes.filter(
          (note) =>
            note.id !== id || !isRemovedFromView(view, action, updatedNote),
        );
        if (!isRemovedFromView(view, action, updatedNote)) {
          const noteIndex = nextNotes.findIndex((note) => note.id === id);
          if (noteIndex >= 0) {
            nextNotes[noteIndex] = updatedNote;
          }
          sortNotes(nextNotes, view, sort);
        } else {
          const nextSelection =
            nextNotes[Math.min(previousIndex, nextNotes.length - 1)];
          setSelectedNoteId(nextSelection?.id ?? null);
        }
        notesRef.current = nextNotes;
        setNotes(nextNotes);

        if (action === 'trash') {
          showToast(strings.noteMovedToTrash, 'status', {
            label: strings.undo,
            onClick: () => {
              void performAction(id, 'restore', refreshWorkspace, currentNote);
            },
          });
        } else if (action === 'restore') {
          showToast(strings.noteRestored);
        } else if (action === 'deleteForever') {
          showToast(strings.noteDeletedForever);
        }
        void refreshWorkspace();
        return true;
      } catch {
        showToast(strings.noteActionError, 'alert');
        return false;
      }
    },
    [showToast, sort, view],
  );

  useEffect(() => {
    let active = true;
    void window.chernovik
      .getListView()
      .then((response) => {
        if (!active) {
          return;
        }
        if (!response.ok) {
          showToast(strings.listViewLoadError, 'alert');
          return;
        }
        persistedSort.current = response.data.listView.sort;
        if (!sortTouched.current) {
          setSortState(response.data.listView.sort);
        }
      })
      .catch(() => {
        if (active) {
          showToast(strings.listViewLoadError, 'alert');
        }
      })
      .finally(() => {
        if (active) {
          settingsLoaded.current = true;
          setListViewLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [showToast]);

  useEffect(() => {
    if (!settingsLoaded.current || persistedSort.current === sort) {
      return;
    }
    const timer = window.setTimeout(() => {
      const listView: ListViewSettings = { sort };
      void window.chernovik
        .setListView(listView)
        .then((response) => {
          if (!response.ok) {
            showToast(strings.listViewSaveError, 'alert');
            return;
          }
          persistedSort.current = response.data.listView.sort;
        })
        .catch(() => showToast(strings.listViewSaveError, 'alert'));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [listViewLoaded, showToast, sort]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage, queryKey]);

  return {
    dataSource: {
      notes,
      nextCursor,
      loading,
      loadingMore,
      error,
      loadMore,
      retry,
    } satisfies NoteListDataSource,
    refreshList,
    selectedNoteId,
    titleMetadataPending,
    setSelectedNoteId,
    sort,
    setSort,
    performAction,
  };
}

async function runAction(
  id: string,
  action: NoteAction,
  note: DesktopListNote,
  view: NavigationView,
) {
  switch (action) {
    case 'pin':
      return window.chernovik.setNoteFlag(id, 'pinned', !note.isPinned);
    case 'favorite':
      return window.chernovik.setNoteFlag(id, 'favorite', !note.isFavorite);
    case 'archive':
      return window.chernovik.setNoteFlag(id, 'archived', view !== 'archive');
    case 'trash':
      return window.chernovik.trashNote(id);
    case 'restore':
      return window.chernovik.restoreNote(id);
    case 'deleteForever':
      return window.chernovik.deleteNoteForever(id);
  }
}

function applyNoteAction(
  note: DesktopListNote,
  action: NoteAction,
  result:
    | { id: string }
    | {
        id: string;
        flags: { pinned: boolean; favorite: boolean; archived: boolean };
      }
    | { deleted: true },
): DesktopListNote {
  if (action === 'deleteForever') {
    return note;
  }
  if (action === 'trash') {
    return { ...note, trashedAt: Date.now() };
  }
  if (action === 'restore') {
    return { ...note, trashedAt: null };
  }
  if (!('flags' in result)) {
    return note;
  }
  return {
    ...note,
    isPinned: result.flags.pinned,
    isFavorite: result.flags.favorite,
    isArchived: result.flags.archived,
  };
}

function isRemovedFromView(
  view: NavigationView,
  action: NoteAction,
  note: DesktopListNote,
): boolean {
  if (action === 'deleteForever') {
    return true;
  }
  if (action === 'trash') {
    return view !== 'trash';
  }
  if (action === 'restore') {
    return view === 'trash';
  }
  if (action === 'archive') {
    return view === 'archive' ? !note.isArchived : note.isArchived;
  }
  return view === 'pinned' && !note.isPinned;
}

function sortNotes(
  notes: DesktopListNote[],
  view: NavigationView,
  sort: NoteSortOrder,
): void {
  notes.sort((left, right) => {
    if (view === 'trash') {
      const deletedAt = (right.trashedAt ?? 0) - (left.trashedAt ?? 0);
      return (
        deletedAt ||
        right.updatedAt - left.updatedAt ||
        right.id.localeCompare(left.id)
      );
    }
    const pinned = Number(right.isPinned) - Number(left.isPinned);
    if (pinned !== 0) {
      return pinned;
    }
    if (sort === 'title') {
      return (
        left.titleKey.localeCompare(right.titleKey) ||
        right.id.localeCompare(left.id)
      );
    }
    const timestamp =
      sort === 'created'
        ? right.createdAt - left.createdAt
        : right.updatedAt - left.updatedAt;
    return timestamp || right.id.localeCompare(left.id);
  });
}
