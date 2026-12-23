import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type FocusEvent,
  type MutableRefObject,
  type ReactNode,
  type TransitionEvent,
  type UIEvent,
} from 'react';
import {
  Archive,
  CalendarDays,
  Hash,
  Inbox,
  ListTodo,
  MoreVertical,
  NotebookText,
  Pin,
  Search,
  SquarePen,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';

import type {
  NavigationCounts,
  NoteSortOrder,
  TagTreeNode,
} from '@chernovik/core';
import type { NavigationView } from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';
import {
  formatNoteDate,
  getNoteListCount,
  getNoteListLabel,
} from './note-list-utils.js';
import {
  type NoteAction,
  type NoteListDataSource,
  type DesktopListNote,
} from './useNoteListState.js';
import { getWindowRange } from './window-range.js';
import { Button } from './kit/Button.js';
import { Dialog } from './kit/Dialog.js';
import { Icon } from './Icon.js';
import { Menu, type MenuHandle, type MenuItem } from './kit/Menu.js';
import { IconButton } from './kit/IconButton.js';
import {
  noteListExcerptMaxHeight,
  noteListRowHeight,
} from './note-list-layout.js';
type NoteListStyle = CSSProperties & {
  '--note-list-row-height': string;
  '--note-list-excerpt-max-height': string;
};
const rowOverscan = 10;
const pageDownRows = 5;

interface NoteListPanelProps {
  view: NavigationView;
  counts: NavigationCounts | null;
  tagTree: readonly TagTreeNode[];
  sort: NoteSortOrder;
  onSortChange: (sort: NoteSortOrder) => void;
  dataSource: NoteListDataSource;
  derivedMetadataPending: boolean;
  selectedNoteId: string | null;
  onSelectNote: (id: string) => void;
  onOpenNote: (id: string) => void;
  focusListRef: MutableRefObject<(() => void) | null>;
  onRefresh: () => Promise<void>;
  onNewNote: () => void;
  searchOpen: boolean;
  searchText: string;
  onSearchOpenChange: (open: boolean) => void;
  onSearchTextChange: (text: string) => void;
  onAction: (
    id: string,
    action: NoteAction,
    refreshWorkspace: () => Promise<void>,
  ) => Promise<boolean>;
  renderExcerpt?: (note: DesktopListNote) => ReactNode;
}

export function NoteListPanel({
  view,
  counts,
  tagTree,
  sort,
  onSortChange,
  dataSource,
  derivedMetadataPending,
  selectedNoteId,
  onSelectNote,
  onOpenNote,
  focusListRef,
  onRefresh,
  onNewNote,
  searchOpen,
  searchText,
  onSearchOpenChange,
  onSearchTextChange,
  onAction,
  renderExcerpt,
}: NoteListPanelProps) {
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);
  const [deleteNoteId, setDeleteNoteId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchFormRef = useRef<HTMLFormElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const searchOpenRef = useRef(searchOpen);
  const wasSearchOpen = useRef(searchOpen);
  const previousView = useRef(view);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const pendingFocusId = useRef<string | null>(null);
  const [headerContentHidden, setHeaderContentHidden] = useState(false);
  const [searchContentHidden, setSearchContentHidden] = useState(!searchOpen);
  const [restoreSearchFocus, setRestoreSearchFocus] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  const range = useMemo(
    () =>
      getWindowRange(
        scrollTop,
        viewportHeight,
        dataSource.notes.length,
        noteListRowHeight,
        rowOverscan,
      ),
    [dataSource.notes.length, scrollTop, viewportHeight],
  );
  const focusedIndex = dataSource.notes.findIndex(
    (note) => note.id === focusedNoteId,
  );
  const renderedIndexes = useMemo(() => {
    const indexes = Array.from(
      { length: range.endIndex - range.startIndex },
      (_, offset) => range.startIndex + offset,
    );
    if (
      focusedIndex >= 0 &&
      (focusedIndex < range.startIndex || focusedIndex >= range.endIndex)
    ) {
      indexes.push(focusedIndex);
      indexes.sort((left, right) => left - right);
    }
    return indexes;
  }, [focusedIndex, range.endIndex, range.startIndex]);

  const updateViewport = useCallback((): void => {
    const element = listRef.current;
    if (element) {
      setScrollTop(element.scrollTop);
      setViewportHeight(element.clientHeight);
    }
  }, []);

  useLayoutEffect(() => {
    updateViewport();
    if (typeof ResizeObserver === 'undefined' || !listRef.current) {
      return;
    }
    const observer = new ResizeObserver(updateViewport);
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [updateViewport]);

  useLayoutEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [sort, view]);

  useLayoutEffect(() => {
    if (
      focusedNoteId &&
      !dataSource.notes.some((note) => note.id === focusedNoteId)
    ) {
      setFocusedNoteId(
        dataSource.notes.find((note) => note.id === selectedNoteId)?.id ??
          dataSource.notes[0]?.id ??
          null,
      );
    } else if (!focusedNoteId && dataSource.notes[0]) {
      setFocusedNoteId(dataSource.notes[0].id);
    }
  }, [dataSource.notes, focusedNoteId, selectedNoteId]);

  const focusIndex = useCallback(
    (index: number): void => {
      const note = dataSource.notes[index];
      if (!note) {
        return;
      }
      const element = listRef.current;
      if (element && element.clientHeight > 0) {
        const top = index * noteListRowHeight;
        const bottom = top + noteListRowHeight;
        let nextScrollTop = element.scrollTop;
        if (top < nextScrollTop) {
          nextScrollTop = top;
        } else if (bottom > nextScrollTop + element.clientHeight) {
          nextScrollTop = bottom - element.clientHeight;
        }
        if (nextScrollTop !== element.scrollTop) {
          element.scrollTop = nextScrollTop;
          setScrollTop(nextScrollTop);
        }
      }
      setFocusedNoteId(note.id);
      onSelectNote(note.id);
      if (focusedNoteId === note.id) {
        rowRefs.current.get(note.id)?.focus();
      } else {
        pendingFocusId.current = note.id;
      }
    },
    [dataSource.notes, focusedNoteId, onSelectNote],
  );

  const focusSelectedNote = useCallback((): void => {
    const id = selectedNoteId ?? focusedNoteId;
    const index = dataSource.notes.findIndex((note) => note.id === id);
    if (index >= 0) {
      focusIndex(index);
    } else {
      listRef.current?.focus();
    }
  }, [dataSource.notes, focusIndex, focusedNoteId, selectedNoteId]);

  useEffect(() => {
    focusListRef.current = focusSelectedNote;
    return () => {
      if (focusListRef.current === focusSelectedNote) {
        focusListRef.current = null;
      }
    };
  }, [focusListRef, focusSelectedNote]);

  useLayoutEffect(() => {
    if (focusedNoteId && renderedIndexes.includes(focusedIndex)) {
      const pendingId = pendingFocusId.current;
      if (pendingId === focusedNoteId) {
        pendingFocusId.current = null;
        rowRefs.current.get(pendingId)?.focus();
      }
    }
  }, [focusedIndex, focusedNoteId, renderedIndexes]);

  const handleScroll = useCallback(
    (event: UIEvent<HTMLDivElement>): void => {
      const element = event.currentTarget;
      setScrollTop(element.scrollTop);
      setViewportHeight(element.clientHeight);
      const visibleEnd = Math.ceil(
        (element.scrollTop + element.clientHeight) / noteListRowHeight,
      );
      if (
        dataSource.nextCursor !== undefined &&
        !dataSource.loadingMore &&
        dataSource.notes.length - visibleEnd < 20
      ) {
        void dataSource.loadMore();
      }
    },
    [dataSource],
  );

  searchOpenRef.current = searchOpen;

  useLayoutEffect(() => {
    if (searchOpen) {
      setHeaderContentHidden(false);
      setRestoreSearchFocus(false);
      if (searchContentHidden) {
        setSearchContentHidden(false);
      } else {
        searchInputRef.current?.focus({ preventScroll: true });
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setHeaderContentHidden(true);
      }
    } else if (wasSearchOpen.current) {
      setHeaderContentHidden(false);
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setSearchContentHidden(true);
        setRestoreSearchFocus(true);
      }
    }
    wasSearchOpen.current = searchOpen;
  }, [searchContentHidden, searchOpen]);

  useLayoutEffect(() => {
    if (restoreSearchFocus && !headerContentHidden) {
      searchButtonRef.current?.focus({ preventScroll: true });
      setRestoreSearchFocus(false);
    }
  }, [headerContentHidden, restoreSearchFocus]);

  const handleSearchTransitionEnd = (
    event: TransitionEvent<HTMLSpanElement>,
  ): void => {
    if (event.propertyName !== 'transform') {
      return;
    }
    if (searchOpenRef.current) {
      setHeaderContentHidden(true);
    } else {
      setHeaderContentHidden(false);
      setSearchContentHidden(true);
      setRestoreSearchFocus(true);
    }
  };

  useEffect(() => {
    if (previousView.current !== view) {
      previousView.current = view;
      onSearchOpenChange(false);
      onSearchTextChange('');
    }
  }, [view, onSearchOpenChange, onSearchTextChange]);

  const closeSearch = useCallback((): void => {
    onSearchTextChange('');
    onSearchOpenChange(false);
  }, [onSearchOpenChange, onSearchTextChange]);

  const handleSearchBlur = (event: FocusEvent<HTMLInputElement>): void => {
    const nextTarget = event.relatedTarget;
    if (
      searchText.length === 0 &&
      !(
        nextTarget instanceof Node &&
        searchFormRef.current?.contains(nextTarget)
      )
    ) {
      onSearchOpenChange(false);
    }
  };

  const handleSearchKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
  ): void => {
    if (event.key !== 'Escape') {
      return;
    }
    event.preventDefault();
    if (searchText.length > 0) {
      onSearchTextChange('');
    } else {
      closeSearch();
    }
  };

  const handleListKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>): void => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      const id = target.dataset.noteId;
      if (!id) {
        return;
      }
      const index = dataSource.notes.findIndex((note) => note.id === id);
      if (index < 0) {
        return;
      }
      let nextIndex: number | undefined;
      switch (event.key) {
        case 'ArrowDown':
          nextIndex = Math.min(dataSource.notes.length - 1, index + 1);
          break;
        case 'ArrowUp':
          nextIndex = Math.max(0, index - 1);
          break;
        case 'Home':
          nextIndex = 0;
          break;
        case 'End':
          nextIndex = dataSource.notes.length - 1;
          break;
        case 'PageDown':
          nextIndex = Math.min(
            dataSource.notes.length - 1,
            index + pageDownRows,
          );
          break;
        case 'PageUp':
          nextIndex = Math.max(0, index - pageDownRows);
          break;
        case 'Enter':
          event.preventDefault();
          onOpenNote(id);
          return;
        case ' ':
          event.preventDefault();
          onSelectNote(id);
          return;
        case 'Delete':
          event.preventDefault();
          if (view !== 'trash') {
            void onAction(id, 'trash', onRefresh);
          }
          return;
        default:
          if (
            event.key === 'ContextMenu' ||
            (event.shiftKey && event.key === 'F10')
          ) {
            event.preventDefault();
            rowRefs.current
              .get(id)
              ?.querySelector<HTMLButtonElement>(
                '.note-context-menu .kit-button',
              )
              ?.click();
          }
          return;
      }
      event.preventDefault();
      if (nextIndex !== undefined) {
        focusIndex(nextIndex);
      }
    },
    [
      dataSource.notes,
      focusIndex,
      onAction,
      onOpenNote,
      onRefresh,
      onSelectNote,
      view,
    ],
  );

  const items = dataSource.notes;
  const count = getNoteListCount(view, counts, tagTree);
  const sortItems: MenuItem[] = [
    {
      id: 'updated',
      label: strings.noteListSortUpdated,
      checked: sort === 'updated',
    },
    {
      id: 'created',
      label: strings.noteListSortCreated,
      checked: sort === 'created',
    },
    {
      id: 'title',
      label: strings.noteListSortTitle,
      checked: sort === 'title',
    },
  ];
  const noteListStyle: NoteListStyle = {
    '--note-list-row-height': `${noteListRowHeight}px`,
    '--note-list-excerpt-max-height': `${noteListExcerptMaxHeight}px`,
  };

  return (
    <section
      aria-label={strings.notesListPanelLabel}
      className="workspace-panel notes-list-panel"
      role="region"
      style={noteListStyle}
    >
      <header className="note-list-header">
        <div
          aria-hidden={headerContentHidden}
          className="note-list-header-content"
          inert={headerContentHidden}
        >
          <div className="note-list-heading">
            <Icon icon={getNoteListIcon(view)} />
            <div className="note-list-heading-text">
              <h2
                className="workspace-panel-heading"
                title={getNoteListLabel(view, tagTree)}
              >
                {getNoteListLabel(view, tagTree)}
              </h2>
            </div>
          </div>
          <div className="note-list-header-actions">
            <IconButton
              icon={SquarePen}
              label={strings.newNote}
              onClick={onNewNote}
              size="sm"
              variant="ghost"
            />
            <button
              aria-expanded={searchOpen}
              aria-label={strings.searchLabel}
              className="panel-icon-button"
              onClick={() => {
                setHeaderContentHidden(false);
                setSearchContentHidden(false);
                onSearchOpenChange(true);
              }}
              ref={searchButtonRef}
              title={strings.searchLabel}
              type="button"
            >
              <Icon icon={Search} />
            </button>
            <Menu
              disabled={view === 'trash'}
              items={sortItems}
              label={strings.noteListSort}
              onSelect={(id) => {
                if (id === 'updated' || id === 'created' || id === 'title') {
                  onSortChange(id);
                }
              }}
              triggerIcon={MoreVertical}
            />
          </div>
        </div>
        <form
          aria-label={strings.searchLabel}
          aria-hidden={searchContentHidden}
          className={`note-list-search${searchOpen ? ' is-open' : ''}`}
          inert={searchContentHidden}
          onSubmit={(event) => event.preventDefault()}
          ref={searchFormRef}
          role="search"
        >
          <span
            aria-hidden="true"
            className="note-list-search-surface"
            onTransitionEnd={handleSearchTransitionEnd}
          />
          <div className="note-list-search-content">
            <Icon icon={Search} size="small" />
            <input
              aria-label={strings.searchLabel}
              autoComplete="off"
              onBlur={handleSearchBlur}
              onChange={(event) =>
                onSearchTextChange(event.currentTarget.value)
              }
              onKeyDown={handleSearchKeyDown}
              placeholder={strings.searchPlaceholder}
              ref={searchInputRef}
              type="search"
              value={searchText}
            />
            <button
              aria-label={
                searchText.length > 0 ? strings.clearInput : strings.closeSearch
              }
              className="panel-icon-button"
              onClick={() => {
                if (searchText.length > 0) {
                  onSearchTextChange('');
                  searchInputRef.current?.focus({ preventScroll: true });
                } else {
                  closeSearch();
                }
              }}
              title={
                searchText.length > 0 ? strings.clearInput : strings.closeSearch
              }
              type="button"
            >
              <Icon icon={X} />
            </button>
          </div>
        </form>
      </header>
      <p className="visually-hidden" id="note-list-shortcut-hint">
        {strings.noteListShortcutHint}
      </p>
      {dataSource.loading && items.length === 0 ? (
        <p aria-live="polite" className="note-list-status" role="status">
          {strings.noteListLoading}
        </p>
      ) : dataSource.error && items.length === 0 ? (
        <p className="note-list-error" role="alert">
          <span>{strings.noteListError}</span>
          <Button
            onClick={() => void dataSource.retry()}
            size="sm"
            variant="secondary"
          >
            {strings.noteListRetry}
          </Button>
        </p>
      ) : items.length === 0 ? (
        <p className="note-list-empty" role="status">
          {strings.noteListEmpty(view)}
        </p>
      ) : (
        <div
          aria-label={strings.notesListPanelLabel}
          aria-describedby="note-list-shortcut-hint"
          aria-multiselectable="false"
          aria-busy={dataSource.loading || dataSource.loadingMore}
          className="note-listbox"
          onKeyDown={handleListKeyDown}
          onScroll={handleScroll}
          ref={listRef}
          role="listbox"
          tabIndex={-1}
        >
          <div
            aria-hidden="true"
            className="note-list-spacer"
            style={{ height: range.topSpacerHeight }}
          />
          {renderedIndexes.map((index) => {
            const note = items[index];
            if (!note) {
              return null;
            }
            const retainer =
              index === focusedIndex &&
              (index < range.startIndex || index >= range.endIndex);
            return (
              <div
                className={
                  retainer ? 'note-list-retainer' : 'note-list-positioned-row'
                }
                key={note.id}
                role="none"
                style={
                  retainer ? { top: index * noteListRowHeight } : undefined
                }
              >
                <NoteListRow
                  ariaPosition={index + 1}
                  ariaSetSize={count ?? -1}
                  focused={note.id === focusedNoteId}
                  note={note}
                  {...(renderExcerpt === undefined ? {} : { renderExcerpt })}
                  selected={note.id === selectedNoteId}
                  sort={sort}
                  view={view}
                  onAction={(action) => {
                    if (action === 'deleteForever') {
                      setDeleteNoteId(note.id);
                    } else {
                      void onAction(note.id, action, onRefresh);
                    }
                  }}
                  onFocus={() => setFocusedNoteId(note.id)}
                  onSelect={() => onSelectNote(note.id)}
                  onOpen={() => onOpenNote(note.id)}
                  onFocusRow={() => rowRefs.current.get(note.id)?.focus()}
                  refMap={rowRefs.current}
                />
              </div>
            );
          })}
          <div
            aria-hidden="true"
            className="note-list-spacer"
            style={{ height: range.bottomSpacerHeight }}
          />
          {dataSource.loadingMore ? (
            <p
              aria-live="polite"
              className="note-list-loading-more"
              role="status"
            >
              {strings.noteListLoading}
            </p>
          ) : null}
        </div>
      )}
      {dataSource.error && items.length > 0 ? (
        <p className="note-list-error" role="alert">
          <span>{strings.noteListError}</span>
          <Button
            onClick={() => void dataSource.retry()}
            size="sm"
            variant="secondary"
          >
            {strings.noteListRetry}
          </Button>
        </p>
      ) : null}
      {view === 'tasks' && derivedMetadataPending ? (
        <p className="note-list-pending" role="status">
          {strings.noteListPending}
        </p>
      ) : null}
      <Dialog
        cancelLabel={strings.cancel}
        confirmLabel={strings.noteDeleteForever}
        description={strings.noteDeleteForeverDescription}
        onConfirm={() => {
          const id = deleteNoteId;
          setDeleteNoteId(null);
          if (id) {
            void onAction(id, 'deleteForever', onRefresh);
          }
        }}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteNoteId(null);
          }
        }}
        open={deleteNoteId !== null}
        showTrigger={false}
        title={strings.noteDeleteForeverTitle}
        triggerLabel={strings.noteDeleteForever}
      />
    </section>
  );
}

const NoteListRow = memo(function NoteListRow({
  note,
  view,
  sort,
  selected,
  focused,
  ariaPosition,
  ariaSetSize,
  renderExcerpt,
  onSelect,
  onOpen,
  onFocus,
  onFocusRow,
  onAction,
  refMap,
}: {
  note: DesktopListNote;
  view: NavigationView;
  sort: NoteSortOrder;
  selected: boolean;
  focused: boolean;
  ariaPosition: number;
  ariaSetSize: number;
  renderExcerpt?: (note: DesktopListNote) => ReactNode;
  onSelect: () => void;
  onOpen: () => void;
  onFocus: () => void;
  onFocusRow: () => void;
  onAction: (action: NoteAction) => void;
  refMap: Map<string, HTMLDivElement>;
}) {
  const menuRef = useRef<MenuHandle>(null);
  const title = note.title || strings.noteListUntitled;
  const menuItems: MenuItem[] =
    view === 'trash'
      ? [
          { id: 'restore', label: strings.noteRestore },
          { id: 'deleteForever', label: strings.noteDeleteForever },
        ]
      : [
          {
            id: 'pin',
            label: note.isPinned ? strings.noteUnpin : strings.notePin,
          },
          {
            id: 'favorite',
            label: note.isFavorite
              ? strings.noteUnfavorite
              : strings.noteFavorite,
          },
          {
            id: 'archive',
            label:
              view === 'archive' ? strings.noteUnarchive : strings.noteArchive,
          },
          { id: 'trash', label: strings.noteTrash },
        ];

  return (
    <>
      <div
        aria-label={`${title}, ${formatNoteDate(note, sort)}`}
        aria-posinset={ariaPosition}
        aria-selected={selected}
        aria-setsize={ariaSetSize}
        className={`note-list-option${selected ? ' is-selected' : ''}${note.trashedAt !== null ? ' is-trashed' : ''}`}
        data-note-id={note.id}
        onClick={onSelect}
        onDoubleClick={onOpen}
        onContextMenu={(event) => {
          event.preventDefault();
          onFocus();
          menuRef.current?.open();
        }}
        onFocus={onFocus}
        onKeyDown={(event) => {
          if (
            event.key === 'ContextMenu' ||
            (event.shiftKey && event.key === 'F10')
          ) {
            event.preventDefault();
            event.stopPropagation();
            menuRef.current?.open();
          }
        }}
        ref={(element) => {
          if (element) {
            refMap.set(note.id, element);
          } else {
            refMap.delete(note.id);
          }
        }}
        role="option"
        tabIndex={focused ? 0 : -1}
      >
        <span className="note-list-title-row">
          <span
            className={`note-list-title${note.title ? '' : ' is-untitled'}`}
          >
            {title}
          </span>
          <span className="note-list-indicators">
            {note.isPinned ? (
              <span aria-label={strings.pinnedNote} title={strings.pinnedNote}>
                <Icon className="note-list-pinned" icon={Pin} size="small" />
              </span>
            ) : null}
          </span>
        </span>
        <span className="note-list-excerpt">
          {renderExcerpt
            ? renderExcerpt(note)
            : note.excerpt || strings.emptyExcerpt}
        </span>
        <span className="note-list-metadata">
          <time
            dateTime={new Date(
              sort === 'created' ? note.createdAt : note.updatedAt,
            ).toISOString()}
          >
            {formatNoteDate(note, sort)}
          </time>
        </span>
      </div>
      <Menu
        className="note-context-menu"
        items={menuItems}
        label={strings.noteListActions(title)}
        onClose={onFocusRow}
        onSelect={(id) => {
          if (
            id === 'pin' ||
            id === 'favorite' ||
            id === 'archive' ||
            id === 'trash' ||
            id === 'restore' ||
            id === 'deleteForever'
          ) {
            onAction(id);
          }
        }}
        ref={menuRef}
        triggerTabIndex={-1}
      />
    </>
  );
});

function getNoteListIcon(view: NavigationView): LucideIcon {
  if (typeof view !== 'string') {
    return Hash;
  }
  switch (view) {
    case 'all':
      return NotebookText;
    case 'untagged':
      return Inbox;
    case 'tasks':
      return ListTodo;
    case 'today':
      return CalendarDays;
    case 'pinned':
      return Pin;
    case 'archive':
      return Archive;
    case 'trash':
      return Trash2;
  }
}
