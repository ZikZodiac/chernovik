// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import type { TagTreeNode } from '@chernovik/core';
import type { DesktopSearchResult, NavigationView } from '../src/shared/ipc.js';
import { NoteListPanel } from '../src/renderer/ui/NoteListPanel.js';
import { noteListRowHeight } from '../src/renderer/ui/note-list-layout.js';
import type {
  DesktopListNote,
  NoteListDataSource,
} from '../src/renderer/ui/useNoteListState.js';

const originalShowPopover = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'showPopover',
);
const originalHidePopover = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'hidePopover',
);
const originalShowModal = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'showModal',
);
const originalClose = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'close',
);

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.setAttribute('data-test-open', '');
      this.removeAttribute('popover');
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.removeAttribute('data-test-open');
      this.setAttribute('popover', 'auto');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    },
  });
});

afterEach(cleanup);

afterAll(() => {
  restoreDescriptor(HTMLElement.prototype, 'showPopover', originalShowPopover);
  restoreDescriptor(HTMLElement.prototype, 'hidePopover', originalHidePopover);
  restoreDescriptor(
    HTMLDialogElement.prototype,
    'showModal',
    originalShowModal,
  );
  restoreDescriptor(HTMLDialogElement.prototype, 'close', originalClose);
});

describe('NoteListPanel', () => {
  it('renders note preview and ARIA positions against the full count', () => {
    const notes = Array.from({ length: 80 }, (_, index) =>
      makeNote(index, index === 0 ? 12 : 0),
    );
    renderPanel(notes);

    const first = screen.getByRole('option', {
      name: /Заметка 0/u,
    });
    expect(first.getAttribute('aria-posinset')).toBe('1');
    expect(first.getAttribute('aria-setsize')).toBe('80');
    expect(screen.getByText('Фрагмент заметки 0')).toBeTruthy();
    expect(first.querySelector('.note-list-tags')).toBeNull();
    expect(noteListRowHeight).toBeGreaterThan(104);
    expect(screen.getAllByRole('option').length).toBeLessThanOrEqual(60);
  });

  it('renders an empty title with the muted untitled treatment', () => {
    const untitled = { ...makeNote(1), title: '', titleKey: '' };
    renderPanel([makeNote(0), untitled]);

    const title = screen.getByText('Без названия');
    expect(title.classList.contains('is-untitled')).toBe(true);
  });

  it('labels a blank note as new and keeps its empty excerpt and date', () => {
    const blank = {
      ...makeNote(1),
      title: '',
      titleKey: '',
      excerpt: '',
    };
    renderPanel([blank]);

    expect(
      screen.getByText('Новая заметка').classList.contains('is-untitled'),
    ).toBe(true);
    expect(screen.getByText('Нет фрагмента')).toBeTruthy();
    expect(document.querySelector('.note-list-metadata time')).not.toBeNull();
  });

  it('omits the note count from the selected category heading', () => {
    renderPanel([makeNote(0)]);

    expect(screen.getByRole('heading', { name: 'Все заметки' })).toBeTruthy();
    expect(
      document.querySelector('.note-list-heading .navigation-selection-count'),
    ).toBeNull();
  });

  it('uses the note-writing icon while preserving the new-note label', () => {
    renderPanel([makeNote(0)]);

    const newNoteButton = screen.getByRole('button', {
      name: 'Новая заметка',
    });
    expect(newNoteButton.getAttribute('title')).toBe('Новая заметка');
    expect(
      newNoteButton
        .querySelector('svg')
        ?.classList.contains('lucide-square-pen'),
    ).toBe(true);
  });

  it('does not render favorite or tag indicators on note cards', () => {
    const note = makeNote(0);
    note.isFavorite = true;
    note.tags = [{ key: 'проект/план', displayName: 'проект/план' }];
    renderPanel([note]);

    const option = screen.getByRole('option', { name: /Заметка 0/u });
    expect(option.querySelector('.note-list-favorite')).toBeNull();
    expect(option.querySelector('.note-list-tags')).toBeNull();
  });

  it('opens the header search and removes other header actions from interaction', async () => {
    const user = userEvent.setup();
    const { onSearchOpenChange, rerenderSearch } = renderPanel([makeNote(0)]);

    await user.click(screen.getByRole('button', { name: 'Поиск' }));
    expect(onSearchOpenChange).toHaveBeenCalledWith(true);

    rerenderSearch(true);
    const search = screen.getByRole('search', { name: 'Поиск' });
    expect(search.getAttribute('aria-hidden')).toBe('false');
    expect(document.activeElement).toBe(
      screen.getByRole('searchbox', { name: 'Поиск' }),
    );
    const searchSurface = document.querySelector('.note-list-search-surface');
    if (!searchSurface) {
      throw new Error('The search surface was not rendered.');
    }
    fireEvent.transitionEnd(searchSurface, { propertyName: 'transform' });
    expect(
      document
        .querySelector(
          '.note-list-header-content button[aria-label="Новая заметка"]',
        )
        ?.closest('[inert]'),
    ).not.toBeNull();
  });

  it('renders highlighted virtual search results and the 200-result limit', () => {
    const results = Array.from({ length: 200 }, (_, index) =>
      makeSearchResult(index),
    );
    renderPanel([makeNote(0)], 'all', {
      searchActive: true,
      searchOpen: true,
      searchText: 'работа',
      searchResults: results,
      searchTerms: ['работа'],
    });

    expect(screen.getByText('Найдено: 200')).toBeTruthy();
    expect(
      screen.getByText('Показаны первые 200 результатов — уточните запрос'),
    ).toBeTruthy();
    expect(screen.getAllByRole('option').length).toBeLessThanOrEqual(60);
    expect(
      screen
        .getByRole('option', { name: /Результат 0/u })
        .querySelectorAll('mark').length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      screen
        .getByRole('searchbox', { name: 'Поиск' })
        .getAttribute('maxlength'),
    ).toBe('512');
  });

  it('shows a safe empty-search message with a query hint', () => {
    renderPanel([makeNote(0)], 'all', {
      searchActive: true,
      searchOpen: true,
      searchText: '<опасный запрос>',
      searchResults: [],
      searchTerms: ['опасный', 'запрос'],
    });
    expect(
      screen.getByText('Ничего не найдено по запросу «<опасный запрос>»')
        .textContent,
    ).toBe('Ничего не найдено по запросу «<опасный запрос>»');
    expect(
      screen.queryByText('Искать по всей библиотеке — Ctrl+Shift+F'),
    ).toBeNull();
  });

  it('offers library-wide search only when the current search is scoped', () => {
    const { rerenderSearchState } = renderPanel([makeNote(0)], 'archive', {
      searchActive: true,
      searchOpen: true,
      searchText: 'missing',
      searchResults: [],
    });

    expect(
      screen.getByText('Искать по всей библиотеке — Ctrl+Shift+F'),
    ).toBeTruthy();
    rerenderSearchState({ searchAllLibrary: true });
    expect(
      screen.queryByText('Искать по всей библиотеке — Ctrl+Shift+F'),
    ).toBeNull();
  });

  it('does not present an IPC error as an empty search result', () => {
    const { rerenderSearchState } = renderPanel([makeNote(0)], 'all', {
      searchActive: true,
      searchLoading: true,
      searchOpen: true,
      searchText: 'работа',
      searchResults: [],
      searchTerms: ['работа'],
    });

    expect(screen.getAllByText('Поиск…').length).toBe(2);
    rerenderSearchState({ searchLoading: false, searchError: true });
    expect(screen.getByRole('alert').textContent).toBe(
      'Не удалось выполнить поиск',
    );
    expect(
      screen.queryByText('Ничего не найдено по запросу «работа»'),
    ).toBeNull();
  });

  it('opens results from the search field and returns to it with Escape', async () => {
    const user = userEvent.setup();
    const { onOpenNote, onSelectNote } = renderPanel([makeNote(0)], 'all', {
      searchActive: true,
      searchOpen: true,
      searchText: 'работа',
      searchResults: [makeSearchResult(0)],
      searchTerms: ['работа'],
    });
    const search = screen.getByRole('searchbox', { name: 'Поиск' });
    const option = screen.getByRole('option', { name: /Результат 0/u });

    await user.keyboard('{Enter}');
    expect(onOpenNote).toHaveBeenCalledWith(makeSearchResult(0).id);
    await user.keyboard('{ArrowDown}');
    expect(onSelectNote).toHaveBeenCalledWith(makeSearchResult(0).id);
    expect(document.activeElement).toBe(option);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(search);
  });

  it('keeps the focused option mounted while scrolling and supports list keyboard selection', async () => {
    const user = userEvent.setup();
    const notes = Array.from({ length: 100 }, (_, index) => makeNote(index));
    const { onOpenNote } = renderPanel(notes);
    const listbox = screen.getByRole('listbox');
    Object.defineProperty(listbox, 'clientHeight', {
      configurable: true,
      value: 320,
    });
    const first = screen.getByRole('option', { name: /Заметка 0/u });
    first.focus();
    Object.defineProperty(listbox, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 5_000,
    });
    fireEvent.scroll(listbox);
    await waitFor(() => {
      expect(listbox.scrollTop).toBe(5_000);
    });
    expect(screen.getByRole('option', { name: /Заметка 0/u }).isConnected).toBe(
      true,
    );
    expect(document.activeElement).toBe(first);

    await user.keyboard('{End}{Enter}');
    expect(onOpenNote).toHaveBeenCalledWith(notes.at(-1)?.id);
  });

  it('moves roving focus with arrows, Home, End, PageUp, and PageDown', async () => {
    const user = userEvent.setup();
    const notes = Array.from({ length: 10 }, (_, index) => makeNote(index));
    const { onOpenNote, onSelectNote } = renderPanel(notes);
    const option = (index: number) =>
      screen.getByRole('option', { name: new RegExp(`Заметка ${index}`, 'u') });

    option(0).focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(option(1));
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(option(0));
    await user.keyboard('{PageDown}');
    expect(document.activeElement).toBe(option(5));
    await user.keyboard('{PageUp}');
    expect(document.activeElement).toBe(option(0));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(option(9));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(option(0));
    await user.keyboard('{Enter}');
    fireEvent.keyDown(option(0), { key: ' ' });

    expect(onSelectNote).toHaveBeenCalledWith(notes[1]?.id);
    expect(onSelectNote).toHaveBeenCalledWith(notes[0]?.id);
    expect(onOpenNote).toHaveBeenCalledWith(notes[0]?.id);
  });

  it('opens a note in the editor on a double click', async () => {
    const user = userEvent.setup();
    const note = makeNote(0);
    const { onOpenNote } = renderPanel([note]);

    await user.dblClick(screen.getByRole('option', { name: /Заметка 0/u }));

    expect(onOpenNote).toHaveBeenCalledWith(note.id);
  });

  it('opens the context menu on right click and confirms permanent deletion without a note title', async () => {
    const user = userEvent.setup();
    const { onAction } = renderPanel([makeNote(0)], 'trash');
    const option = screen.getByRole('option', { name: /Заметка 0/u });

    fireEvent.contextMenu(option);
    await user.click(
      screen.getByRole('menuitem', {
        name: 'Удалить навсегда',
        hidden: true,
      }),
    );

    const dialog = screen.getByRole('dialog', {
      name: 'Удалить заметку навсегда?',
    });
    expect(dialog.textContent).toContain('Это действие необратимо.');
    expect(dialog.textContent).not.toContain('Заметка 0');
    await user.click(screen.getByRole('button', { name: 'Удалить навсегда' }));
    expect(onAction).toHaveBeenCalledWith(
      '018f0000-0000-7000-8000-000000000001',
      'deleteForever',
      expect.any(Function),
    );
  });

  it.each([
    { key: 'F10', shiftKey: true },
    { key: 'ContextMenu', shiftKey: false },
  ])('opens the context menu from keyboard key $key', ({ key, shiftKey }) => {
    renderPanel([makeNote(0)]);
    const option = screen.getByRole('option', { name: /Заметка 0/u });

    fireEvent.keyDown(option, { key, shiftKey });

    expect(
      document.querySelector('[role="menu"][data-test-open]'),
    ).toBeTruthy();
  });

  it('requests the next page only when fewer than 20 rows remain', () => {
    const loadMore = vi.fn<() => Promise<void>>().mockResolvedValue();
    renderPanel(
      [makeNote(0), ...Array.from({ length: 99 }, (_, i) => makeNote(i + 1))],
      'all',
      {
        loadMore,
        nextCursor: {
          filter: 'all',
          sort: 'updated',
          pinned: 0,
          sortValue: 1_700_000_000_000,
          ftsId: 99,
        },
      },
    );
    const listbox = screen.getByRole('listbox');
    Object.defineProperty(listbox, 'clientHeight', {
      configurable: true,
      value: noteListRowHeight,
    });
    Object.defineProperty(listbox, 'scrollTop', {
      configurable: true,
      writable: true,
      value: 79 * noteListRowHeight,
    });

    fireEvent.scroll(listbox);
    expect(loadMore).not.toHaveBeenCalled();

    listbox.scrollTop = 80 * noteListRowHeight;
    fireEvent.scroll(listbox);
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it.each([
    { view: 'all', message: 'Здесь пока нет заметок' },
    { view: 'untagged', message: 'Все заметки уже с тегами' },
    {
      view: 'tasks',
      message: 'Нет открытых задач. Добавьте в заметку - [ ]',
    },
    { view: 'today', message: 'Сегодня заметок не было' },
    { view: 'pinned', message: 'Закреплённых заметок нет' },
    { view: 'archive', message: 'Архив пуст' },
    { view: 'trash', message: 'Корзина пуста' },
    { view: { tag: 'пустой' }, message: 'В этом теге нет заметок' },
  ] as const)('shows the empty message for $view', ({ view, message }) => {
    const { container } = renderPanel([], view);

    expect(container.querySelector('.note-list-empty')?.textContent).toBe(
      message,
    );
    if (view === 'tasks') {
      expect(
        container.querySelector('.note-list-empty code')?.textContent,
      ).toBe('- [ ]');
    }
  });

  it('shows the task metadata pending notice alongside its empty state', () => {
    renderPanel([], 'tasks', { derivedMetadataPending: true });

    expect(document.querySelector('.note-list-empty')?.textContent).toBe(
      'Нет открытых задач. Добавьте в заметку - [ ]',
    );
    expect(screen.getByText('Список ещё уточняется').isConnected).toBe(true);
  });

  it('hides stale titles and delays the reindex notice for 500 ms', async () => {
    vi.useFakeTimers();
    try {
      renderPanel([makeNote(0)], 'all', { titleMetadataPending: true });

      expect(screen.queryByRole('option')).toBeNull();
      expect(screen.queryByText('Обновляем названия заметок…')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(499);
      });
      expect(screen.queryByText('Обновляем названия заметок…')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(
        screen.getByText('Обновляем названия заметок…').getAttribute('role'),
      ).toBe('status');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a user-visible error when title reindex stops', async () => {
    vi.useFakeTimers();
    try {
      renderPanel([makeNote(0)], 'all', {
        titleMetadataPending: true,
        titleMetadataFailed: true,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(screen.getByRole('alert').textContent).toBe(
        'Не удалось обновить названия заметок. Перезапустите приложение, чтобы повторить.',
      );
      expect(screen.queryByRole('option')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not sort the trash and disables its sorting menu', () => {
    renderPanel([makeNote(0)], 'trash');

    expect(
      (screen.getByRole('button', { name: 'Сортировка' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

function renderPanel(
  notes: DesktopListNote[],
  view: NavigationView = 'all',
  overrides: {
    derivedMetadataPending?: boolean;
    titleMetadataPending?: boolean;
    titleMetadataFailed?: boolean;
    loadMore?: () => Promise<void>;
    nextCursor?: NoteListDataSource['nextCursor'];
    searchActive?: boolean;
    searchAllLibrary?: boolean;
    searchLoading?: boolean;
    searchError?: boolean;
    searchOpen?: boolean;
    searchText?: string;
    searchResults?: readonly DesktopSearchResult[];
    searchTerms?: readonly string[];
  } = {},
) {
  const onSelectNote = vi.fn();
  const onOpenNote = vi.fn();
  const onSearchOpenChange = vi.fn();
  const onSearchTextChange = vi.fn();
  const onRefresh = vi.fn<() => Promise<void>>().mockResolvedValue();
  const onAction = vi
    .fn<
      (
        id: string,
        action:
          | 'pin'
          | 'favorite'
          | 'archive'
          | 'trash'
          | 'restore'
          | 'deleteForever',
        refresh: () => Promise<void>,
      ) => Promise<boolean>
    >()
    .mockResolvedValue(true);
  const loadMore =
    overrides.loadMore ?? vi.fn<() => Promise<void>>().mockResolvedValue();
  const dataSource: NoteListDataSource = {
    notes,
    nextCursor: overrides.nextCursor,
    loading: false,
    loadingMore: false,
    error: false,
    loadMore,
    retry: vi.fn<() => Promise<void>>().mockResolvedValue(),
  };
  const tagTree: TagTreeNode[] = [];

  const props = {
    counts: {
      all: notes.length,
      untagged: 0,
      tasks: 0,
      today: 0,
      pinned: 0,
      archive: 0,
      trash: view === 'trash' ? notes.length : 0,
    },
    dataSource,
    derivedMetadataPending: overrides.derivedMetadataPending ?? false,
    titleMetadataPending: overrides.titleMetadataPending ?? false,
    titleMetadataFailed: overrides.titleMetadataFailed ?? false,
    onAction,
    onRefresh,
    onNewNote: vi.fn(),
    onSearchOpenChange,
    onSearchTextChange,
    onSelectNote,
    onOpenNote,
    focusListRef: { current: null },
    searchInputFocusRef: { current: null },
    onSortChange: vi.fn(),
    searchOpen: overrides.searchOpen ?? false,
    searchText: overrides.searchText ?? '',
    searchActive: overrides.searchActive ?? false,
    searchAllLibrary: overrides.searchAllLibrary ?? false,
    searchLoading: overrides.searchLoading ?? false,
    searchError: overrides.searchError ?? false,
    searchResults: overrides.searchResults ?? [],
    searchTerms: overrides.searchTerms ?? [],
    selectedNoteId: null,
    sort: 'updated' as const,
    tagTree,
    view,
  };
  const result = render(<NoteListPanel {...props} />);
  const rerenderSearch = (searchOpen: boolean, searchText = ''): void => {
    rerenderSearchState({ searchOpen, searchText });
  };
  const rerenderSearchState = (updates: Partial<typeof props>): void => {
    result.rerender(<NoteListPanel {...props} {...updates} />);
  };
  return {
    container: result.container,
    onAction,
    onOpenNote,
    onSelectNote,
    onRefresh,
    loadMore,
    onSearchOpenChange,
    rerenderSearch,
    rerenderSearchState,
  };
}

function makeNote(index: number, tagCount = 0): DesktopListNote {
  const id =
    index === 0
      ? '018f0000-0000-7000-8000-000000000001'
      : `018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;
  const tags = Array.from(
    { length: Math.min(tagCount, 10) },
    (_, tagIndex) => ({
      key: `tag-${tagIndex}`,
      displayName: `Тег ${tagIndex}`,
    }),
  );
  return {
    id,
    title: `Заметка ${index}`,
    titleKey: `заметка ${index}`,
    excerpt: `Фрагмент заметки ${index}`,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    isPinned: false,
    isFavorite: false,
    isArchived: false,
    trashedAt: null,
    tags,
    ...(tagCount > 10 ? { tagCount } : {}),
  };
}

function makeSearchResult(index: number): DesktopSearchResult {
  return {
    id: `018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`,
    title: `Результат ${index} Работа`,
    titleKey: `результат ${index} работа`,
    excerpt: 'Excerpt ignored in search mode',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    isPinned: index === 0,
    isFavorite: false,
    isArchived: false,
    trashedAt: null,
    snippet: 'До \u0002работа\u0003 после',
  };
}

function restoreDescriptor(
  prototype: object,
  name: string,
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor) {
    Object.defineProperty(prototype, name, descriptor);
  } else {
    Reflect.deleteProperty(prototype, name);
  }
}
