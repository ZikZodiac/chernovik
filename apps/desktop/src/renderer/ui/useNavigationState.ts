import { useCallback, useEffect, useRef, useState } from 'react';

import type { TagTreeNode } from '@chernovik/core';
import type {
  DesktopNavigationCounts,
  NavigationSettings,
  NavigationView,
} from '../../shared/ipc.js';
import { defaultNavigationSettings } from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';
import { getLocalDayRange } from '../../shared/navigation-time.js';

const navigationSaveDelay = 300;
const pendingRefreshDelay = 2000;

interface NavigationCountsState {
  counts: DesktopNavigationCounts | null;
  derivedMetadataPending: boolean;
  titleMetadataPending: boolean;
  titleMetadataFailed: boolean;
}

interface UseNavigationStateResult extends NavigationCountsState {
  navigation: NavigationSettings;
  tagTree: TagTreeNode[];
  tagTreeLoaded: boolean;
  refreshNavigation: () => Promise<void>;
  selectView: (view: NavigationView) => void;
  toggleNotesGroup: () => void;
  toggleTag: (key: string) => void;
  rewriteTagKeys: (from: string, to: string | null) => void;
}

export function useNavigationState(
  showToast: (message: string, role?: 'status' | 'alert') => void,
  options: { refreshOnFocus?: boolean } = {},
): UseNavigationStateResult {
  const [navigation, setNavigation] = useState<NavigationSettings>(() => ({
    ...defaultNavigationSettings,
    ...window.chernovik.initialNavigation,
    expandedTags: [],
  }));
  const [navigationLoaded, setNavigationLoaded] = useState(false);
  const [counts, setCounts] = useState<DesktopNavigationCounts | null>(null);
  const [derivedMetadataPending, setDerivedMetadataPending] = useState(false);
  const [titleMetadataPending, setTitleMetadataPending] = useState(false);
  const [titleMetadataFailed, setTitleMetadataFailed] = useState(false);
  const [tagTree, setTagTree] = useState<TagTreeNode[]>([]);
  const [tagTreeLoaded, setTagTreeLoaded] = useState(false);
  const latestNavigationRequest = useRef(0);
  const changedFields = useRef(new Set<keyof NavigationSettings>());
  const hasShownError = useRef(false);

  const showErrorOnce = useCallback(
    (message: string): void => {
      if (hasShownError.current) {
        return;
      }
      hasShownError.current = true;
      showToast(message, 'alert');
    },
    [showToast],
  );
  const refreshOnFocus = options.refreshOnFocus ?? true;

  const refreshNavigation = useCallback(async (): Promise<void> => {
    const requestId = ++latestNavigationRequest.current;
    try {
      const [countsResponse, tagsResponse] = await Promise.all([
        window.chernovik.getNavigationCounts({
          today: getLocalDayRange(),
        }),
        window.chernovik.getTagTree(),
      ]);
      if (requestId !== latestNavigationRequest.current) {
        return;
      }
      if (!countsResponse.ok || !tagsResponse.ok) {
        showErrorOnce(strings.navigationRefreshError);
        return;
      }
      setCounts(countsResponse.data.counts);
      setDerivedMetadataPending(countsResponse.data.derivedMetadataPending);
      setTitleMetadataPending(countsResponse.data.titleMetadataPending);
      setTitleMetadataFailed(countsResponse.data.titleMetadataFailed);
      setTagTree(tagsResponse.data);
      setTagTreeLoaded(true);
    } catch {
      if (requestId === latestNavigationRequest.current) {
        showErrorOnce(strings.navigationRefreshError);
      }
    }
  }, [showErrorOnce]);

  useEffect(() => {
    let active = true;
    void window.chernovik
      .getNavigation()
      .then((response) => {
        if (!active) {
          return;
        }
        if (!response.ok) {
          showErrorOnce(strings.navigationRefreshError);
          return;
        }
        const persisted = response.data.navigation;
        setNavigation((current) => ({
          selected: changedFields.current.has('selected')
            ? current.selected
            : persisted.selected,
          notesGroupExpanded: changedFields.current.has('notesGroupExpanded')
            ? current.notesGroupExpanded
            : persisted.notesGroupExpanded,
          expandedTags: changedFields.current.has('expandedTags')
            ? current.expandedTags
            : persisted.expandedTags,
        }));
      })
      .catch(() => {
        if (active) {
          showErrorOnce(strings.navigationRefreshError);
        }
      })
      .finally(() => {
        if (active) {
          setNavigationLoaded(true);
        }
      });

    return () => {
      active = false;
    };
  }, [showErrorOnce]);

  useEffect(() => {
    if (!refreshOnFocus) {
      void refreshNavigation();
      return;
    }
    let active = true;
    let midnightTimer: number | undefined;
    const scheduleMidnightRefresh = (): void => {
      if (midnightTimer !== undefined) {
        window.clearTimeout(midnightTimer);
      }
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
      );
      midnightTimer = window.setTimeout(
        () => {
          if (active) {
            void refreshNavigation();
            scheduleMidnightRefresh();
          }
        },
        Math.max(1, nextMidnight.getTime() - now.getTime()),
      );
    };
    const refreshIfVisible = (): void => {
      if (document.visibilityState === 'visible') {
        void refreshNavigation();
        scheduleMidnightRefresh();
      }
    };
    const refreshOnWindowFocus = (): void => {
      void refreshNavigation();
      scheduleMidnightRefresh();
    };
    void refreshNavigation();
    scheduleMidnightRefresh();
    window.addEventListener('focus', refreshOnWindowFocus);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      active = false;
      if (midnightTimer !== undefined) {
        window.clearTimeout(midnightTimer);
      }
      latestNavigationRequest.current += 1;
      window.removeEventListener('focus', refreshOnWindowFocus);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [refreshNavigation, refreshOnFocus]);

  useEffect(() => {
    if (
      !derivedMetadataPending &&
      (!titleMetadataPending || titleMetadataFailed)
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshNavigation();
    }, pendingRefreshDelay);
    return () => window.clearInterval(timer);
  }, [
    derivedMetadataPending,
    refreshNavigation,
    titleMetadataFailed,
    titleMetadataPending,
  ]);

  useEffect(() => {
    if (!navigationLoaded || changedFields.current.size === 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      void window.chernovik
        .setNavigation(navigation)
        .then((response) => {
          if (!response.ok) {
            showErrorOnce(strings.navigationSaveError);
          }
        })
        .catch(() => showErrorOnce(strings.navigationSaveError));
    }, navigationSaveDelay);
    return () => window.clearTimeout(timer);
  }, [navigation, navigationLoaded, showErrorOnce]);

  useEffect(() => {
    if (!tagTreeLoaded || typeof navigation.selected === 'string') {
      return;
    }
    if (!findTag(tagTree, navigation.selected.tag)) {
      changedFields.current.add('selected');
      setNavigation((current) => ({ ...current, selected: 'all' }));
    }
  }, [navigation.selected, tagTree, tagTreeLoaded]);

  const selectView = useCallback((view: NavigationView): void => {
    changedFields.current.add('selected');
    setNavigation((current) => ({ ...current, selected: view }));
  }, []);

  const toggleNotesGroup = useCallback((): void => {
    changedFields.current.add('notesGroupExpanded');
    setNavigation((current) => ({
      ...current,
      notesGroupExpanded: !current.notesGroupExpanded,
    }));
  }, []);

  const toggleTag = useCallback((key: string): void => {
    changedFields.current.add('expandedTags');
    setNavigation((current) => {
      const expanded = new Set(current.expandedTags);
      if (expanded.has(key)) {
        expanded.delete(key);
      } else {
        expanded.add(key);
      }
      return {
        ...current,
        expandedTags: [...expanded].slice(-2000),
      };
    });
  }, []);

  const rewriteTagKeys = useCallback(
    (from: string, to: string | null): void => {
      const rewrite = (key: string): string | null => {
        if (key !== from && !key.startsWith(`${from}/`)) {
          return key;
        }
        return to === null ? null : `${to}${key.slice(from.length)}`;
      };
      changedFields.current.add('selected');
      changedFields.current.add('expandedTags');
      setNavigation((current) => {
        let selected: NavigationView = current.selected;
        if (typeof current.selected !== 'string') {
          const nextKey = rewrite(current.selected.tag);
          selected = nextKey === null ? 'all' : { tag: nextKey };
        }
        const expandedTags = current.expandedTags.flatMap((key) => {
          const nextKey = rewrite(key);
          return nextKey === null ? [] : [nextKey];
        });
        return { ...current, selected, expandedTags };
      });
    },
    [],
  );

  return {
    navigation,
    counts,
    derivedMetadataPending,
    titleMetadataPending,
    titleMetadataFailed,
    tagTree,
    tagTreeLoaded,
    refreshNavigation,
    selectView,
    toggleNotesGroup,
    toggleTag,
    rewriteTagKeys,
  };
}

function findTag(
  nodes: readonly TagTreeNode[],
  key: string,
): TagTreeNode | null {
  for (const node of nodes) {
    if (node.key === key) {
      return node;
    }
    const child = findTag(node.children, key);
    if (child) {
      return child;
    }
  }
  return null;
}
