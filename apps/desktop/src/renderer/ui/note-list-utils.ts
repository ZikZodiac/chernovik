import type {
  NavigationCounts,
  NoteListFilter,
  NoteSortOrder,
  NoteRecord,
  TagTreeNode,
} from '@chernovik/core';

import type { NavigationView } from '../../shared/ipc.js';
import { getLocalDayRange } from '../../shared/navigation-time.js';
import { strings } from '../../shared/strings.js';
import { getNavigationViewLabel } from './navigation-utils.js';

export function getNoteListFilter(
  view: NavigationView,
  now: Date = new Date(),
): NoteListFilter {
  if (typeof view !== 'string') {
    return { tag: view.tag };
  }
  if (view === 'today') {
    return { activeBetween: getLocalDayRange(now) };
  }
  return view;
}

export function getNoteListCount(
  view: NavigationView,
  counts: NavigationCounts | null,
  tagTree: readonly TagTreeNode[],
): number | undefined {
  if (counts === null) {
    return undefined;
  }
  if (typeof view !== 'string') {
    return findTagCount(tagTree, view.tag);
  }
  switch (view) {
    case 'all':
      return counts.all;
    case 'untagged':
      return counts.untagged;
    case 'tasks':
      return counts.tasks;
    case 'today':
      return counts.today;
    case 'pinned':
      return counts.pinned;
    case 'archive':
      return counts.archive;
    case 'trash':
      return counts.trash;
  }
}

export function getNoteListLabel(
  view: NavigationView,
  tagTree: readonly TagTreeNode[],
): string {
  if (typeof view !== 'string') {
    return findTagDisplayName(tagTree, view.tag) ?? view.tag;
  }
  return getNavigationViewLabel(view);
}

export function formatNoteDate(
  note: Pick<NoteRecord, 'createdAt' | 'updatedAt'>,
  sort: NoteSortOrder,
  now: Date = new Date(),
): string {
  const timestamp = sort === 'created' ? note.createdAt : note.updatedAt;
  const date = new Date(timestamp);
  const todayRange = getLocalDayRange(now);
  if (timestamp >= todayRange.from && timestamp < todayRange.to) {
    return new Intl.DateTimeFormat('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  }
  const yesterdayRange = getLocalDayRange(new Date(todayRange.from - 1));
  if (timestamp >= yesterdayRange.from && timestamp < yesterdayRange.to) {
    return strings.noteListDateYesterday;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
    }).format(date);
  }
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function findTagCount(
  nodes: readonly TagTreeNode[],
  key: string,
): number | undefined {
  for (const node of nodes) {
    if (node.key === key) {
      return node.count;
    }
    const childCount = findTagCount(node.children, key);
    if (childCount !== undefined) {
      return childCount;
    }
  }
  return undefined;
}

function findTagDisplayName(
  nodes: readonly TagTreeNode[],
  key: string,
): string | undefined {
  for (const node of nodes) {
    if (node.key === key) {
      return node.displayName;
    }
    const childName = findTagDisplayName(node.children, key);
    if (childName !== undefined) {
      return childName;
    }
  }
  return undefined;
}
