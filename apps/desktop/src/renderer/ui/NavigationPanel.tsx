import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type UIEvent,
} from 'react';
import {
  Archive,
  CalendarDays,
  ChevronRight,
  Hash,
  Inbox,
  ListTodo,
  NotebookText,
  Pin,
  Settings,
  Trash2,
  type LucideIcon,
} from 'lucide-react';

import {
  normalizeTag,
  normalizeTagOperation,
  TagOperationError,
  type TagTreeNode,
} from '@chernovik/core';
import { tokens } from '@chernovik/tokens/tokens';
import type {
  DesktopNavigationCounts,
  NavigationSettings,
  NavigationView,
  ThemePreference,
} from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';
import { Icon } from './Icon.js';
import { ThemeSwitcher } from './ThemeSwitcher.js';
import { Tooltip } from './kit/Tooltip.js';
import { Menu, type MenuHandle, type MenuItem } from './kit/Menu.js';
import { getWindowRange } from './window-range.js';
import { getTagColorStyle } from './tag-colors.js';

interface NavigationPanelProps {
  navigation: NavigationSettings;
  counts: DesktopNavigationCounts | null;
  derivedMetadataPending: boolean;
  tagTree: TagTreeNode[];
  tagTreeLoaded: boolean;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  onSettingsClick: () => void;
  onSelect: (view: NavigationView) => void;
  onToggleNotesGroup: () => void;
  onToggleTag: (key: string) => void;
  onTagAction: (key: string, action: TagRowAction) => void;
  onDropNote?: ((noteId: string, tagKey: string) => void) | undefined;
  onDropTag?:
    | ((sourceDisplayName: string, targetDisplayName: string | null) => void)
    | undefined;
}

export type TagRowAction = 'rename' | 'move' | 'color' | 'delete';

interface TreeRow {
  id: string;
  label: string;
  displayLabel?: string;
  icon: LucideIcon;
  level: number;
  position: number;
  setSize: number;
  view?: NavigationView;
  tagKey?: string;
  count?: number;
  pending?: boolean;
  color?: string | null;
  parentId?: string;
  children: TreeRow[];
}

type NavigationEntry =
  | { kind: 'item'; id: string; row: TreeRow }
  | { kind: 'heading'; id: 'tag-heading' }
  | { kind: 'empty'; id: 'tag-empty' };

const navigationRowHeight = tokens.space['space-8'];
const navigationIndentStep = tokens.space['space-4'];
const navigationOverscan = 10;
const dragAutoScrollEdge = navigationRowHeight * 2;
const dragAutoScrollSpeed = navigationRowHeight * 6;

let activeTagDragSource: string | null = null;

const fixedItems: {
  view: Exclude<NavigationView, { tag: string } | 'all'>;
  label: string;
  icon: LucideIcon;
  countKey: keyof DesktopNavigationCounts;
}[] = [
  {
    view: 'untagged',
    label: strings.navigationUntagged,
    icon: Inbox,
    countKey: 'untagged',
  },
  {
    view: 'tasks',
    label: strings.navigationTasks,
    icon: ListTodo,
    countKey: 'tasks',
  },
  {
    view: 'today',
    label: strings.navigationToday,
    icon: CalendarDays,
    countKey: 'today',
  },
  {
    view: 'pinned',
    label: strings.navigationPinned,
    icon: Pin,
    countKey: 'pinned',
  },
];

export function NavigationPanel({
  navigation,
  counts,
  derivedMetadataPending,
  tagTree,
  tagTreeLoaded,
  theme,
  onThemeChange,
  onSettingsClick,
  onSelect,
  onToggleNotesGroup,
  onToggleTag,
  onTagAction,
  onDropNote,
  onDropTag,
}: NavigationPanelProps) {
  const tagRows = useMemo(() => buildTagRows(tagTree), [tagTree]);
  const rows = useMemo(
    () => buildNavigationRows(counts, derivedMetadataPending, tagRows.length),
    [counts, derivedMetadataPending, tagRows.length],
  );
  const expandedTagKeys = useMemo(
    () => new Set(navigation.expandedTags),
    [navigation.expandedTags],
  );
  const visibleRows = useMemo(
    () =>
      flattenVisibleRows(
        rows,
        tagRows,
        navigation.notesGroupExpanded,
        expandedTagKeys,
      ),
    [expandedTagKeys, navigation.notesGroupExpanded, rows, tagRows],
  );
  const entries = useMemo(
    () => buildNavigationEntries(visibleRows, tagTreeLoaded, tagTree.length),
    [tagTree.length, tagTreeLoaded, visibleRows],
  );
  const entryIndexById = useMemo(
    () =>
      new Map(
        entries.flatMap((entry, index) =>
          entry.kind === 'item' ? [[entry.id, index] as const] : [],
        ),
      ),
    [entries],
  );
  const entryIndexByIdRef = useRef(entryIndexById);
  entryIndexByIdRef.current = entryIndexById;
  const treeRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const requestedFocus = useRef<string | null>(null);
  const initialSelectionScrolled = useRef(false);
  const [focusedId, setFocusedId] = useState(
    getSelectedRowId(navigation.selected),
  );
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const dragPointerY = useRef<number | null>(null);
  const dragAutoScrollFrame = useRef<number | undefined>(undefined);
  const dragAutoScrollPreviousTime = useRef<number | undefined>(undefined);
  const focusedIdRef = useRef(focusedId);
  focusedIdRef.current = focusedId;
  const visibleIds = useMemo(
    () => new Set(visibleRows.map((row) => row.id)),
    [visibleRows],
  );
  const virtualRange = useMemo(
    () =>
      getWindowRange(
        scrollTop,
        viewportHeight,
        entries.length,
        navigationRowHeight,
        navigationOverscan,
      ),
    [entries.length, scrollTop, viewportHeight],
  );

  const updateViewport = useCallback((): void => {
    const element = treeRef.current;
    if (element) {
      setScrollTop(element.scrollTop);
      setViewportHeight(element.clientHeight);
    }
  }, []);

  useLayoutEffect(() => {
    updateViewport();
    if (typeof ResizeObserver === 'undefined' || !treeRef.current) {
      return;
    }
    const observer = new ResizeObserver(updateViewport);
    observer.observe(treeRef.current);
    return () => observer.disconnect();
  }, [updateViewport]);

  const stopDragAutoScroll = useCallback((): void => {
    dragPointerY.current = null;
    dragAutoScrollPreviousTime.current = undefined;
    if (dragAutoScrollFrame.current !== undefined) {
      window.cancelAnimationFrame(dragAutoScrollFrame.current);
      dragAutoScrollFrame.current = undefined;
    }
  }, []);

  const scheduleDragAutoScroll = useCallback((): void => {
    if (dragAutoScrollFrame.current !== undefined) {
      return;
    }
    const scroll = (time: number): void => {
      const tree = treeRef.current;
      const pointerY = dragPointerY.current;
      if (!tree || pointerY === null) {
        dragAutoScrollFrame.current = undefined;
        dragAutoScrollPreviousTime.current = undefined;
        return;
      }

      const bounds = tree.getBoundingClientRect();
      const direction =
        pointerY < bounds.top + dragAutoScrollEdge
          ? -1
          : pointerY > bounds.bottom - dragAutoScrollEdge
            ? 1
            : 0;
      if (direction === 0) {
        dragAutoScrollFrame.current = undefined;
        dragAutoScrollPreviousTime.current = undefined;
        return;
      }

      const previousTime = dragAutoScrollPreviousTime.current ?? time;
      const elapsed = Math.min(time - previousTime, 32);
      dragAutoScrollPreviousTime.current = time;
      const nextScrollTop = Math.max(
        0,
        Math.min(
          tree.scrollHeight - tree.clientHeight,
          tree.scrollTop + direction * dragAutoScrollSpeed * (elapsed / 1000),
        ),
      );
      if (nextScrollTop !== tree.scrollTop) {
        tree.scrollTop = nextScrollTop;
        setScrollTop(nextScrollTop);
      }
      dragAutoScrollFrame.current = window.requestAnimationFrame(scroll);
    };

    dragAutoScrollFrame.current = window.requestAnimationFrame(scroll);
  }, []);

  useEffect(() => {
    const handleDragEnd = (): void => {
      activeTagDragSource = null;
      stopDragAutoScroll();
    };
    window.addEventListener('dragend', handleDragEnd);
    return () => {
      window.removeEventListener('dragend', handleDragEnd);
      stopDragAutoScroll();
      activeTagDragSource = null;
    };
  }, [stopDragAutoScroll]);

  const scrollIndexIntoView = useCallback((index: number): void => {
    const element = treeRef.current;
    if (!element || element.clientHeight <= 0) {
      return;
    }
    const itemTop = index * navigationRowHeight;
    const itemBottom = itemTop + navigationRowHeight;
    let nextScrollTop = element.scrollTop;
    if (itemTop < nextScrollTop) {
      nextScrollTop = itemTop;
    } else if (itemBottom > nextScrollTop + element.clientHeight) {
      nextScrollTop = itemBottom - element.clientHeight;
    }
    if (nextScrollTop !== element.scrollTop) {
      element.scrollTop = nextScrollTop;
      setScrollTop(nextScrollTop);
    }
  }, []);

  const focusRow = useCallback(
    (id: string): void => {
      const index = entryIndexByIdRef.current.get(id);
      if (index !== undefined) {
        scrollIndexIntoView(index);
      }
      if (focusedIdRef.current === id) {
        rowRefs.current.get(id)?.focus();
        return;
      }
      requestedFocus.current = id;
      setFocusedId(id);
    },
    [scrollIndexIntoView],
  );

  useLayoutEffect(() => {
    if (!initialSelectionScrolled.current) {
      const selectedIndex = entryIndexById.get(
        getSelectedRowId(navigation.selected),
      );
      if (selectedIndex !== undefined) {
        scrollIndexIntoView(selectedIndex);
        initialSelectionScrolled.current = true;
      } else if (tagTreeLoaded) {
        initialSelectionScrolled.current = true;
      }
    }
    if (!visibleIds.has(focusedId)) {
      if (!tagTreeLoaded && focusedId.startsWith('tag:')) {
        return;
      }
      const selectedId = getSelectedRowId(navigation.selected);
      const fallbackId = visibleIds.has(selectedId)
        ? selectedId
        : (visibleRows[0]?.id ?? '');
      requestedFocus.current = fallbackId;
      setFocusedId(fallbackId);
      return;
    }
    if (requestedFocus.current === focusedId) {
      rowRefs.current.get(focusedId)?.focus();
      requestedFocus.current = null;
    }
  }, [
    entryIndexById,
    focusedId,
    navigation.selected,
    scrollIndexIntoView,
    tagTreeLoaded,
    visibleIds,
    visibleRows,
  ]);

  const toggleRow = useCallback(
    (row: TreeRow): void => {
      if (row.id === 'notes') {
        onToggleNotesGroup();
      } else if (row.tagKey !== undefined) {
        onToggleTag(row.tagKey);
      }
    },
    [onToggleNotesGroup, onToggleTag],
  );

  const handleTreeKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>): void => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) {
        return;
      }
      const currentId = target.dataset.navigationId;
      if (!currentId) {
        return;
      }
      const currentIndex = visibleRows.findIndex((row) => row.id === currentId);
      const currentRow = visibleRows[currentIndex];
      if (!currentRow) {
        return;
      }
      const expanded = isRowExpanded(
        currentRow,
        navigation.notesGroupExpanded,
        expandedTagKeys,
      );

      let nextId: string | undefined;
      switch (event.key) {
        case 'ArrowDown':
          nextId = visibleRows[currentIndex + 1]?.id;
          break;
        case 'ArrowUp':
          nextId = visibleRows[currentIndex - 1]?.id;
          break;
        case 'Home':
          nextId = visibleRows[0]?.id;
          break;
        case 'End':
          nextId = visibleRows.at(-1)?.id;
          break;
        case 'ArrowRight':
          if (currentRow.children.length > 0 && !expanded) {
            toggleRow(currentRow);
          } else {
            nextId = currentRow.children[0]?.id;
          }
          break;
        case 'ArrowLeft':
          if (currentRow.children.length > 0 && expanded) {
            toggleRow(currentRow);
          } else {
            nextId = currentRow.parentId;
          }
          break;
        case 'Enter':
        case ' ':
          if (currentRow.view !== undefined) {
            onSelect(currentRow.view);
          }
          break;
        default:
          return;
      }
      event.preventDefault();
      if (nextId) {
        focusRow(nextId);
      }
    },
    [
      expandedTagKeys,
      focusRow,
      navigation.notesGroupExpanded,
      onSelect,
      toggleRow,
      visibleRows,
    ],
  );
  const handleTreeScroll = useCallback(
    (event: UIEvent<HTMLDivElement>): void => {
      setScrollTop(event.currentTarget.scrollTop);
    },
    [],
  );
  const focusedIndex = entryIndexById.get(focusedId);
  const renderedEntryIndices = useMemo(() => {
    const indices = Array.from(
      { length: virtualRange.endIndex - virtualRange.startIndex },
      (_, offset) => virtualRange.startIndex + offset,
    );
    if (
      focusedIndex !== undefined &&
      (focusedIndex < virtualRange.startIndex ||
        focusedIndex >= virtualRange.endIndex)
    ) {
      indices.push(focusedIndex);
      indices.sort((left, right) => left - right);
    }
    return indices;
  }, [focusedIndex, virtualRange.endIndex, virtualRange.startIndex]);

  return (
    <nav
      aria-label={strings.navigationPanelLabel}
      className="workspace-panel navigation-panel"
    >
      <header className="navigation-header">
        <h2 className="workspace-panel-heading">{strings.appTitle}</h2>
      </header>
      <div
        aria-label={strings.navigationPanelLabel}
        className="navigation-tree"
        onDragLeave={(event) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            stopDragAutoScroll();
          }
        }}
        onDragOver={(event) => {
          if (isTagDropType(event.dataTransfer.types)) {
            dragPointerY.current = event.clientY;
            scheduleDragAutoScroll();
          }
        }}
        onKeyDown={handleTreeKeyDown}
        onScroll={handleTreeScroll}
        onDrop={stopDragAutoScroll}
        ref={treeRef}
        role="tree"
      >
        <div
          aria-hidden="true"
          className="navigation-virtual-spacer"
          style={{ height: virtualRange.topSpacerHeight }}
        />
        {renderedEntryIndices.map((index) => {
          const entry = entries[index];
          if (!entry) {
            return null;
          }
          const isFocusedRetainer =
            index === focusedIndex &&
            (index < virtualRange.startIndex || index >= virtualRange.endIndex);
          return (
            <div
              className={
                isFocusedRetainer
                  ? 'navigation-focused-retainer'
                  : entry.kind === 'empty'
                    ? 'navigation-virtual-entry navigation-virtual-entry--empty'
                    : 'navigation-virtual-entry'
              }
              key={entry.id}
              role="none"
              style={
                isFocusedRetainer
                  ? { top: index * navigationRowHeight }
                  : undefined
              }
            >
              {renderNavigationEntry({
                entry,
                focusedId,
                expandedTagKeys,
                navigation,
                derivedMetadataPending,
                rowRefs: rowRefs.current,
                focusRow,
                onSelect,
                toggleRow,
                onTagAction,
                onDropNote,
                onDropTag,
              })}
            </div>
          );
        })}
        <div
          aria-hidden="true"
          className="navigation-virtual-spacer"
          style={{ height: virtualRange.bottomSpacerHeight }}
        />
      </div>
      <footer className="navigation-footer">
        <button
          aria-label={strings.settings}
          className="navigation-settings-button"
          onClick={onSettingsClick}
          title={strings.settings}
          type="button"
        >
          <Icon icon={Settings} />
          <span>{strings.settings}</span>
        </button>
        {/* Temporarily placed here; move it to the settings screen later. */}
        <ThemeSwitcher theme={theme} onThemeChange={onThemeChange} />
      </footer>
    </nav>
  );
}

function buildNavigationEntries(
  visibleRows: readonly TreeRow[],
  tagTreeLoaded: boolean,
  tagCount: number,
): NavigationEntry[] {
  const firstTagIndex = visibleRows.findIndex(
    (row) => row.tagKey !== undefined,
  );
  const entries: NavigationEntry[] = visibleRows
    .slice(0, firstTagIndex < 0 ? visibleRows.length : firstTagIndex)
    .map((row) => ({ kind: 'item', id: row.id, row }));
  if (firstTagIndex >= 0 || (tagTreeLoaded && tagCount === 0)) {
    entries.push({ kind: 'heading', id: 'tag-heading' });
  }
  if (firstTagIndex >= 0) {
    entries.push(
      ...visibleRows
        .slice(firstTagIndex)
        .map((row) => ({ kind: 'item' as const, id: row.id, row })),
    );
  } else if (tagTreeLoaded && tagCount === 0) {
    entries.push({ kind: 'empty', id: 'tag-empty' });
  }
  return entries;
}

function renderNavigationEntry({
  entry,
  focusedId,
  expandedTagKeys,
  navigation,
  derivedMetadataPending,
  rowRefs,
  focusRow,
  onSelect,
  toggleRow,
  onTagAction,
  onDropNote,
  onDropTag,
}: {
  entry: NavigationEntry;
  focusedId: string;
  expandedTagKeys: ReadonlySet<string>;
  navigation: NavigationSettings;
  derivedMetadataPending: boolean;
  rowRefs: Map<string, HTMLDivElement>;
  focusRow: (id: string) => void;
  onSelect: (view: NavigationView) => void;
  toggleRow: (row: TreeRow) => void;
  onTagAction: (key: string, action: TagRowAction) => void;
  onDropNote?: ((noteId: string, tagKey: string) => void) | undefined;
  onDropTag?:
    | ((sourceDisplayName: string, targetDisplayName: string | null) => void)
    | undefined;
}) {
  if (entry.kind === 'heading') {
    return (
      <h2
        className="navigation-section-title"
        onDragEnter={(event) => {
          if (
            activeTagDragSource !== null &&
            canDropTag(activeTagDragSource, null)
          ) {
            event.currentTarget.classList.add('is-drop-target');
          }
        }}
        onDragLeave={(event) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            event.currentTarget.classList.remove('is-drop-target');
          }
        }}
        onDragOver={(event) => {
          if (
            activeTagDragSource !== null &&
            canDropTag(activeTagDragSource, null)
          ) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            event.currentTarget.classList.add('is-drop-target');
          } else {
            event.dataTransfer.dropEffect = 'none';
            event.currentTarget.classList.remove('is-drop-target');
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.currentTarget.classList.remove('is-drop-target');
          const source = activeTagDragSource;
          if (source !== null && canDropTag(source, null)) {
            onDropTag?.(source, null);
          }
        }}
        key={entry.id}
        role="presentation"
      >
        {strings.navigationTags}
      </h2>
    );
  }
  if (entry.kind === 'empty') {
    return (
      <p className="navigation-empty-tags" key={entry.id} role="presentation">
        {strings.navigationEmptyTags}
      </p>
    );
  }
  return (
    <NavigationTreeItem
      derivedMetadataPending={derivedMetadataPending}
      expanded={isRowExpanded(
        entry.row,
        navigation.notesGroupExpanded,
        expandedTagKeys,
      )}
      focused={focusedId === entry.id}
      key={entry.id}
      onFocusRow={focusRow}
      onSelect={onSelect}
      onToggle={toggleRow}
      onTagAction={onTagAction}
      onDropNote={onDropNote}
      onDropTag={onDropTag}
      refMap={rowRefs}
      row={entry.row}
      selected={
        entry.row.view !== undefined &&
        isSelectedView(navigation.selected, entry.row.view)
      }
    />
  );
}

const NavigationTreeItem = memo(function NavigationTreeItem({
  row,
  focused,
  expanded,
  selected,
  derivedMetadataPending,
  refMap,
  onFocusRow,
  onSelect,
  onToggle,
  onTagAction,
  onDropNote,
  onDropTag,
}: {
  row: TreeRow;
  focused: boolean;
  expanded: boolean;
  selected: boolean;
  derivedMetadataPending: boolean;
  refMap: Map<string, HTMLDivElement>;
  onFocusRow: (id: string) => void;
  onSelect: (view: NavigationView) => void;
  onToggle: (row: TreeRow) => void;
  onTagAction: (key: string, action: TagRowAction) => void;
  onDropNote?: ((noteId: string, tagKey: string) => void) | undefined;
  onDropTag?:
    | ((sourceDisplayName: string, targetDisplayName: string | null) => void)
    | undefined;
}) {
  const menuRef = useRef<MenuHandle>(null);
  const dragExpandTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      window.clearTimeout(dragExpandTimer.current);
      dragExpandTimer.current = undefined;
    },
    [],
  );
  const countLabel =
    row.pending && derivedMetadataPending ? undefined : getCountLabel(row);
  const ariaLabel =
    row.pending && derivedMetadataPending
      ? `${row.label}, ${strings.navigationUpdated.toLowerCase()}${selected ? ', выбрано' : ''}`
      : strings.navigationItemLabel(row.label, countLabel, selected);

  return (
    <div
      aria-expanded={row.children.length > 0 ? expanded : undefined}
      aria-label={ariaLabel}
      aria-level={row.level}
      aria-posinset={row.position}
      aria-selected={selected}
      aria-setsize={row.setSize}
      className="navigation-treeitem"
      data-navigation-id={row.id}
      draggable={row.tagKey !== undefined}
      onDragStart={(event) => {
        if (row.tagKey !== undefined) {
          activeTagDragSource = row.label;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('application/x-chernovik-tag', row.label);
        }
      }}
      onDragEnd={() => {
        activeTagDragSource = null;
        window.clearTimeout(dragExpandTimer.current);
        dragExpandTimer.current = undefined;
      }}
      onDragEnter={(event) => {
        if (
          row.tagKey === undefined ||
          !isTagDropType(event.dataTransfer.types)
        ) {
          return;
        }
        const validTarget = event.dataTransfer.types.includes(
          'application/x-chernovik-tag',
        )
          ? activeTagDragSource !== null &&
            canDropTag(activeTagDragSource, row.label)
          : event.dataTransfer.types.includes(
              'application/x-chernovik-note-id',
            );
        if (!validTarget) {
          event.currentTarget.classList.remove('is-drop-target');
          window.clearTimeout(dragExpandTimer.current);
          dragExpandTimer.current = undefined;
          return;
        }
        event.currentTarget.classList.add('is-drop-target');
        if (
          !expanded &&
          row.children.length > 0 &&
          dragExpandTimer.current === undefined
        ) {
          dragExpandTimer.current = window.setTimeout(() => {
            dragExpandTimer.current = undefined;
            onToggle(row);
          }, 600);
        }
      }}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          event.currentTarget.classList.remove('is-drop-target');
          window.clearTimeout(dragExpandTimer.current);
          dragExpandTimer.current = undefined;
        }
      }}
      onDragOver={(event) => {
        if (
          row.tagKey !== undefined &&
          isTagDropType(event.dataTransfer.types)
        ) {
          const validTarget = event.dataTransfer.types.includes(
            'application/x-chernovik-tag',
          )
            ? activeTagDragSource !== null &&
              canDropTag(activeTagDragSource, row.label)
            : event.dataTransfer.types.includes(
                'application/x-chernovik-note-id',
              );
          if (!validTarget) {
            event.dataTransfer.dropEffect = 'none';
            event.currentTarget.classList.remove('is-drop-target');
            window.clearTimeout(dragExpandTimer.current);
            dragExpandTimer.current = undefined;
            return;
          }
          event.preventDefault();
          event.currentTarget.classList.add('is-drop-target');
          event.dataTransfer.dropEffect = event.dataTransfer.types.includes(
            'application/x-chernovik-tag',
          )
            ? 'move'
            : 'copy';
        }
      }}
      onDrop={(event) => {
        if (row.tagKey === undefined) {
          return;
        }
        event.preventDefault();
        event.currentTarget.classList.remove('is-drop-target');
        window.clearTimeout(dragExpandTimer.current);
        dragExpandTimer.current = undefined;
        const sourceDisplayName = event.dataTransfer.getData(
          'application/x-chernovik-tag',
        );
        if (sourceDisplayName) {
          if (canDropTag(sourceDisplayName, row.label)) {
            onDropTag?.(sourceDisplayName, row.label);
          }
          return;
        }
        const noteId = event.dataTransfer.getData(
          'application/x-chernovik-note-id',
        );
        if (noteId) {
          onDropNote?.(noteId, row.tagKey);
        }
      }}
      onContextMenu={(event) => {
        if (row.tagKey === undefined) {
          return;
        }
        event.preventDefault();
        menuRef.current?.open();
      }}
      onFocus={(event) => {
        if (event.target === event.currentTarget) {
          onFocusRow(row.id);
        }
      }}
      onKeyDown={(event) => {
        if (
          row.tagKey !== undefined &&
          (event.key === 'ContextMenu' ||
            event.key === 'Menu' ||
            (event.shiftKey && event.key === 'F10'))
        ) {
          event.preventDefault();
          event.stopPropagation();
          menuRef.current?.open();
        }
      }}
      ref={(element) => {
        if (element) {
          refMap.set(row.id, element);
        } else {
          refMap.delete(row.id);
        }
      }}
      role="treeitem"
      tabIndex={focused ? 0 : -1}
    >
      <Tooltip label={row.label}>
        <div
          className={`navigation-tree-row${selected ? ' is-selected' : ''}`}
          style={{
            paddingInlineStart: (row.level - 1) * navigationIndentStep,
          }}
          onClick={() => {
            if (row.view !== undefined) {
              onSelect(row.view);
            }
            onFocusRow(row.id);
          }}
        >
          {row.children.length > 0 ? (
            <button
              aria-label={
                row.tagKey === undefined
                  ? strings.navigationToggleGroup
                  : expanded
                    ? strings.navigationCollapseTag(row.label)
                    : strings.navigationExpandTag(row.label)
              }
              className="navigation-disclosure"
              onClick={(event) => {
                event.stopPropagation();
                onFocusRow(row.id);
                onToggle(row);
              }}
              tabIndex={-1}
              type="button"
            >
              <Icon icon={ChevronRight} size="small" />
            </button>
          ) : (
            <span aria-hidden="true" className="navigation-disclosure-slot" />
          )}
          {row.tagKey !== undefined && row.color ? (
            <span
              aria-hidden="true"
              className="navigation-tag-color-dot"
              style={{ color: getTagColorStyle(row.color) }}
            />
          ) : (
            <span className="navigation-row-icon">
              <Icon icon={row.icon} size="small" />
            </span>
          )}
          <span className="navigation-row-label">
            {row.displayLabel ?? row.label}
          </span>
          {row.pending && derivedMetadataPending ? (
            <span
              aria-label={strings.navigationUpdated}
              className="navigation-updating"
              role="status"
            >
              {strings.navigationUpdated.toLowerCase()}
            </span>
          ) : countLabel !== undefined ? (
            <span className="navigation-count">{formatCount(countLabel)}</span>
          ) : null}
        </div>
      </Tooltip>
      {row.tagKey === undefined ? null : (
        <Menu
          className="navigation-context-menu"
          items={tagMenuItems}
          label={strings.navigationTagActions(row.label)}
          onClose={() => refMap.get(row.id)?.focus()}
          onSelect={(action) => {
            if (
              action === 'rename' ||
              action === 'move' ||
              action === 'color' ||
              action === 'delete'
            ) {
              onTagAction(row.tagKey ?? '', action);
            }
          }}
          ref={menuRef}
          showTrigger={false}
        />
      )}
    </div>
  );
});

const tagMenuItems: MenuItem[] = [
  { id: 'rename', label: strings.tagRename },
  { id: 'move', label: strings.tagMove },
  { id: 'color', label: strings.tagColor },
  { id: 'delete', label: strings.tagDelete },
];

function isTagDropType(types: readonly string[]): boolean {
  return (
    types.includes('application/x-chernovik-note-id') ||
    types.includes('application/x-chernovik-tag')
  );
}

function canDropTag(
  sourceDisplayName: string,
  parentDisplayName: string | null,
): boolean {
  try {
    const source = normalizeTag(sourceDisplayName);
    const normalized = normalizeTagOperation({
      type: 'move',
      from: sourceDisplayName,
      newParent: parentDisplayName,
    });
    if (normalized.type !== 'move' && normalized.type !== 'rename') {
      return false;
    }
    return source.key !== normalized.to.key;
  } catch (error) {
    if (error instanceof TagOperationError) {
      return false;
    }
    throw error;
  }
}

function buildNavigationRows(
  counts: DesktopNavigationCounts | null,
  derivedMetadataPending: boolean,
  tagRootCount: number,
): TreeRow[] {
  const hasLibraryData =
    counts !== null && Object.values(counts).some((count) => count > 0);
  const rootSetSize = 3 + tagRootCount;
  const notesChildren = fixedItems.map((item, index) => ({
    id: `fixed:${item.view}`,
    label: item.label,
    icon: item.icon,
    level: 2,
    position: index + 1,
    setSize: fixedItems.length,
    view: item.view,
    ...(hasLibraryData && counts ? { count: counts[item.countKey] } : {}),
    pending: item.view === 'tasks' && derivedMetadataPending,
    parentId: 'notes',
    children: [],
  }));
  return [
    {
      id: 'notes',
      label: strings.navigationNotesGroup,
      icon: NotebookText,
      level: 1,
      position: 1,
      setSize: rootSetSize,
      view: 'all',
      ...(hasLibraryData && counts ? { count: counts.all } : {}),
      children: notesChildren,
    },
    {
      id: 'fixed:archive',
      label: strings.navigationArchive,
      icon: Archive,
      level: 1,
      position: 2,
      setSize: rootSetSize,
      view: 'archive',
      ...(hasLibraryData && counts ? { count: counts.archive } : {}),
      children: [],
    },
    {
      id: 'fixed:trash',
      label: strings.navigationTrash,
      icon: Trash2,
      level: 1,
      position: 3,
      setSize: rootSetSize,
      view: 'trash',
      ...(hasLibraryData && counts ? { count: counts.trash } : {}),
      children: [],
    },
  ];
}

function buildTagRows(nodes: readonly TagTreeNode[]): TreeRow[] {
  const build = (
    currentNodes: readonly TagTreeNode[],
    parentId?: string,
    level = 1,
    isRoot = false,
  ): TreeRow[] =>
    currentNodes.map((node, index) => ({
      id: `tag:${node.key}`,
      label: node.displayName,
      displayLabel: node.displayName.split('/').at(-1) ?? node.displayName,
      icon: Hash,
      level,
      position: isRoot ? index + 4 : index + 1,
      setSize: isRoot ? currentNodes.length + 3 : currentNodes.length,
      view: { tag: node.key },
      tagKey: node.key,
      color: node.color,
      count: node.count,
      ...(parentId === undefined ? {} : { parentId }),
      children: build(node.children, `tag:${node.key}`, level + 1),
    }));
  return build(nodes, undefined, 1, true);
}

function flattenVisibleRows(
  fixedRows: readonly TreeRow[],
  tagRows: readonly TreeRow[],
  notesGroupExpanded: boolean,
  expandedTagKeys: ReadonlySet<string>,
): TreeRow[] {
  const result: TreeRow[] = [];
  const addVisible = (rows: readonly TreeRow[]): void => {
    for (const row of rows) {
      result.push(row);
      if (
        row.children.length > 0 &&
        (row.id === 'notes'
          ? notesGroupExpanded
          : row.tagKey !== undefined && expandedTagKeys.has(row.tagKey))
      ) {
        addVisible(row.children);
      }
    }
  };
  addVisible(fixedRows);
  addVisible(tagRows);
  return result;
}

function isRowExpanded(
  row: TreeRow,
  notesGroupExpanded: boolean,
  expandedTagKeys: ReadonlySet<string>,
): boolean {
  if (row.id === 'notes') {
    return notesGroupExpanded;
  }
  return row.tagKey !== undefined && expandedTagKeys.has(row.tagKey);
}

function getSelectedRowId(view: NavigationView): string {
  return typeof view === 'string'
    ? view === 'all'
      ? 'notes'
      : `fixed:${view}`
    : `tag:${view.tag}`;
}

function isSelectedView(
  current: NavigationView,
  candidate: NavigationView,
): boolean {
  if (typeof current === 'string' || typeof candidate === 'string') {
    return current === candidate;
  }
  return current.tag === candidate.tag;
}

function getCountLabel(row: TreeRow): number | undefined {
  if (row.tagKey !== undefined) {
    return row.count;
  }
  if (row.count === undefined || row.count === 0) {
    return undefined;
  }
  return row.count;
}

function formatCount(count: number): string {
  return count > 99_999
    ? '99 999+'
    : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(
        count,
      );
}
