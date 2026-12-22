import type { TagTreeNode } from '@chernovik/core';

import type {
  DesktopNavigationCounts,
  NavigationView,
} from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';

export function getNavigationViewLabel(view: NavigationView): string {
  if (typeof view !== 'string') {
    return view.tag;
  }
  switch (view) {
    case 'all':
      return strings.navigationAllNotes;
    case 'untagged':
      return strings.navigationUntagged;
    case 'tasks':
      return strings.navigationTasks;
    case 'today':
      return strings.navigationToday;
    case 'pinned':
      return strings.navigationPinned;
    case 'archive':
      return strings.navigationArchive;
    case 'trash':
      return strings.navigationTrash;
  }
}

export function getNavigationViewCount(
  view: NavigationView,
  counts: DesktopNavigationCounts | null,
  tagTree: readonly TagTreeNode[],
): number | undefined {
  if (!counts || Object.values(counts).every((count) => count === 0)) {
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
