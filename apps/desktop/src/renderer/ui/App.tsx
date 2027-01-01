import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { List, PanelLeft } from 'lucide-react';
import {
  normalizeTag,
  type TagOperation,
  type TagTreeNode,
} from '@chernovik/core';

import type { EffectiveTheme, ThemePreference } from '../../shared/ipc.js';
import { layoutLimits } from '../../shared/layout.js';
import { strings } from '../../shared/strings.js';
import { ComponentCatalog } from './ComponentCatalog.js';
import { createDesktopEditor, ensureEditorAssets } from '../editor-assets.js';
import { Icon } from './Icon.js';
import { ResizeSeparator } from './ResizeSeparator.js';
import { SaveStatusIndicator } from './SaveStatusIndicator.js';
import { NoteSaveStatusStore } from './save-status.js';
import { NavigationPanel } from './NavigationPanel.js';
import { NoteListPanel } from './NoteListPanel.js';
import { useNavigationState } from './useNavigationState.js';
import { useNoteListState } from './useNoteListState.js';
import { useNoteSearchState } from './useNoteSearchState.js';
import { useLayoutState } from './useLayoutState.js';
import { ToastProvider, useToast } from './kit/Toast.js';
import { Button } from './kit/Button.js';
import { Dialog } from './kit/Dialog.js';
import { Tooltip } from './kit/Tooltip.js';
import {
  NoteSessionController,
  type NoteSessionViewState,
} from '../note-session.js';
import {
  TagOperationDialogs,
  type TagDialogState,
} from './TagOperationDialogs.js';
import type { TagRowAction } from './NavigationPanel.js';

type WorkspaceStyle = CSSProperties & {
  '--layout-navigation-track': string;
  '--layout-navigation-divider-track': string;
  '--layout-list-track': string;
  '--layout-list-divider-track': string;
  '--layout-editor-min': string;
};

type FlushHandlerRef = { current: () => Promise<void> };

interface PanelShortcut {
  panel: 'navigation' | 'list';
  time: number;
}

const shortcutDeduplicationWindow = 100;

export function App() {
  const flushHandlerRef = useRef<() => Promise<void>>(() => Promise.resolve());

  useEffect(() => {
    document.title = strings.appTitle;
    const unsubscribeFlush = window.chernovik.onFlushRequested((requestId) => {
      void flushHandlerRef.current().then(
        () => window.chernovik.acknowledgeFlush(requestId, true),
        () =>
          window.chernovik.acknowledgeFlush(requestId, false, 'save-failed'),
      );
    });
    return unsubscribeFlush;
  }, []);

  const catalogRequested =
    new URLSearchParams(window.location.search).get('catalog') === '1';
  const catalogEnabled = import.meta.env.DEV || import.meta.env.MODE === 'e2e';

  return (
    <ToastProvider>
      {catalogRequested && catalogEnabled ? (
        <ComponentCatalog />
      ) : (
        <AppShell flushHandlerRef={flushHandlerRef} />
      )}
    </ToastProvider>
  );
}

function AppShell({ flushHandlerRef }: { flushHandlerRef: FlushHandlerRef }) {
  if (import.meta.env.MODE === 'e2e') {
    const profiledWindow = window as Window & {
      __chernovikAppShellRenderCount?: number;
    };
    profiledWindow.__chernovikAppShellRenderCount =
      (profiledWindow.__chernovikAppShellRenderCount ?? 0) + 1;
  }
  const [theme, setTheme] = useState<ThemePreference>(
    window.chernovik.initialThemePreference,
  );
  const [effectiveTheme, setEffectiveTheme] = useState<EffectiveTheme>(
    window.chernovik.initialTheme,
  );
  const [error, setError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchAllLibrary, setSearchAllLibrary] = useState(false);
  const [searchRefreshVersion, setSearchRefreshVersion] = useState(0);
  const [resizing, setResizing] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const { showToast } = useToast();
  const navigationState = useNavigationState(showToast, {
    refreshOnFocus: false,
  });
  const noteListState = useNoteListState(
    navigationState.navigation.selected,
    showToast,
  );
  useEffect(() => {
    if (
      !navigationState.titleMetadataPending &&
      noteListState.titleMetadataPending
    ) {
      void noteListState.refreshList();
    }
  }, [
    navigationState.titleMetadataPending,
    noteListState.refreshList,
    noteListState.titleMetadataPending,
  ]);
  const searchState = useNoteSearchState(
    navigationState.navigation.selected,
    searchOpen,
    searchText,
    searchRefreshVersion,
    showToast,
  );
  const editorHostRef = useRef<HTMLDivElement>(null);
  const tagOperationBlockerRef = useRef<HTMLDivElement>(null);
  const pendingEditorView = useRef<{
    noteId: string;
    state: NoteSessionViewState;
    restoreFocus: boolean;
  } | null>(null);
  const listFocusRef = useRef<(() => void) | null>(null);
  const searchInputFocusRef = useRef<(() => void) | null>(null);
  const pendingCreatedNoteId = useRef<string | null>(null);
  const onTagActivateRef = useRef<(tag: string) => void>(() => undefined);
  const workspaceRefreshTimer = useRef<number | undefined>(undefined);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [restoredNoteId, setRestoredNoteId] = useState<string | null>(null);
  const [tagDialog, setTagDialog] = useState<TagDialogState | null>(null);
  const [tagOperationBusy, setTagOperationBusy] = useState(false);
  const [sessionReloadVersion, setSessionReloadVersion] = useState(0);
  const [switchNoteTarget, setSwitchNoteTarget] = useState<string | null>(null);
  const [saveStatusStore] = useState(() => new NoteSaveStatusStore());
  const refreshFunctions = useRef({
    refreshList: noteListState.refreshList,
    refreshNavigation: navigationState.refreshNavigation,
    refreshSearch: () => setSearchRefreshVersion((version) => version + 1),
  });
  refreshFunctions.current = {
    refreshList: noteListState.refreshList,
    refreshNavigation: navigationState.refreshNavigation,
    refreshSearch: () => setSearchRefreshVersion((version) => version + 1),
  };
  useEffect(() => {
    if (tagOperationBusy) {
      tagOperationBlockerRef.current?.focus();
    }
  }, [tagOperationBusy]);
  const refreshAfterSave = useRef<() => void>(() => undefined);
  refreshAfterSave.current = () => {
    if (workspaceRefreshTimer.current !== undefined) {
      window.clearTimeout(workspaceRefreshTimer.current);
    }
    workspaceRefreshTimer.current = window.setTimeout(() => {
      workspaceRefreshTimer.current = undefined;
      void Promise.all([
        refreshFunctions.current.refreshList(),
        refreshFunctions.current.refreshNavigation(),
      ]);
      refreshFunctions.current.refreshSearch();
    }, 500);
  };
  const [noteSession] = useState(
    () =>
      new NoteSessionController({
        api: window.chernovik,
        ensureEditorAssets,
        createEditor: (parent, text, theme, readOnly) =>
          createDesktopEditor(parent, text, theme, readOnly, (tag) =>
            onTagActivateRef.current(tag),
          ),
        onSessionChange: setActiveNoteId,
        onSaved: () => refreshAfterSave.current(),
        onOpenError: () => showToast(strings.noteOpenError, 'alert'),
        onStateChange: saveStatusStore.update.bind(saveStatusStore),
      }),
  );
  const keyboardPanelShortcut = useRef<PanelShortcut | null>(null);
  const menuPanelShortcut = useRef<PanelShortcut | null>(null);
  const layout = useLayoutState(viewportWidth, window.chernovik.initialLayout);
  const openListSearch = useCallback(
    (allLibrary = false): void => {
      if (!layout.geometry.listVisible) {
        layout.togglePanel('list');
      }
      setSearchAllLibrary(allLibrary);
      setSearchOpen(true);
    },
    [layout.geometry.listVisible, layout.togglePanel],
  );
  const selectNavigationView = useCallback(
    (
      view: Parameters<typeof navigationState.selectView>[0],
      preserveSearch = false,
    ): void => {
      if (!preserveSearch) {
        setSearchOpen(false);
        setSearchText('');
        setSearchAllLibrary(false);
      }
      navigationState.selectView(view);
    },
    [navigationState.selectView],
  );
  onTagActivateRef.current = (tag): void => {
    const node = findTagNode(navigationState.tagTree, normalizeTag(tag).key);
    if (node) {
      selectNavigationView({ tag: node.key });
    }
  };
  const tagSuggestions = useMemo(
    () => flattenTagSuggestions(navigationState.tagTree),
    [navigationState.tagTree],
  );
  const tagSuggestionsSignature = useMemo(
    () => JSON.stringify(tagSuggestions),
    [tagSuggestions],
  );
  const lastTagSuggestionsSignature = useRef<string | null>(null);
  useEffect(() => {
    if (
      !navigationState.tagTreeLoaded ||
      lastTagSuggestionsSignature.current === tagSuggestionsSignature
    ) {
      return;
    }
    lastTagSuggestionsSignature.current = tagSuggestionsSignature;
    noteSession.setTagSuggestions(tagSuggestions);
  }, [
    navigationState.tagTreeLoaded,
    noteSession,
    tagSuggestions,
    tagSuggestionsSignature,
  ]);
  const openLibrarySearch = useCallback((): void => {
    selectNavigationView('all', true);
    openListSearch(true);
  }, [openListSearch, selectNavigationView]);
  const refreshWorkspace = useCallback(async (): Promise<void> => {
    await Promise.all([
      navigationState.refreshNavigation(),
      noteListState.refreshList(),
    ]);
    setSearchRefreshVersion((version) => version + 1);
  }, [navigationState.refreshNavigation, noteListState.refreshList]);

  const runTagOperation = useCallback(
    async (
      operation: TagOperation,
      confirmCollision = false,
    ): Promise<void> => {
      if (!confirmCollision) {
        const ipcOperation =
          operation.type === 'assign'
            ? { ...operation, noteIds: [...operation.noteIds] }
            : operation;
        const preview =
          await window.chernovik.previewTagOperation(ipcOperation);
        if (!preview.ok) {
          showToast(preview.error.message || strings.tagPreviewError, 'alert');
          return;
        }
        if (preview.data.collision) {
          if (!preview.data.collisionTarget) {
            showToast(strings.tagPreviewError, 'alert');
            return;
          }
          setTagDialog({
            type: 'merge',
            operation,
            preview: preview.data,
          });
          return;
        }
      }

      const focusedEditor =
        editorHostRef.current?.contains(document.activeElement) ?? false;
      const currentEditorView = noteSession.getViewState();
      setTagDialog(null);
      setTagOperationBusy(true);
      try {
        await noteSession.flush();
      } catch {
        setTagOperationBusy(false);
        showToast(strings.tagFlushError, 'alert');
        return;
      }
      noteSession.setReadOnly(true);
      try {
        let response:
          | Awaited<ReturnType<typeof window.chernovik.assignTag>>
          | Awaited<ReturnType<typeof window.chernovik.renameTag>>
          | Awaited<ReturnType<typeof window.chernovik.moveTag>>
          | Awaited<ReturnType<typeof window.chernovik.deleteTag>>;
        switch (operation.type) {
          case 'assign':
            response = await window.chernovik.assignTag(
              operation.noteIds,
              operation.tag,
            );
            break;
          case 'rename':
            response = await window.chernovik.renameTag(
              operation.from,
              operation.to,
            );
            break;
          case 'move':
            response = await window.chernovik.moveTag(
              operation.from,
              operation.newParent,
            );
            break;
          case 'delete':
            response = await window.chernovik.deleteTag(operation.tag);
            break;
        }
        if (!response.ok) {
          showToast(
            response.error.message || strings.tagOperationError,
            'alert',
          );
          return;
        }
        const result = response.data;
        if (operation.type === 'rename' || operation.type === 'move') {
          const target = getTagOperationTarget(operation);
          navigationState.rewriteTagKeys(
            normalizeTag(operation.from).key,
            target,
          );
        } else if (operation.type === 'delete') {
          navigationState.rewriteTagKeys(normalizeTag(operation.tag).key, null);
        }
        if (result.affectedNoteIds.includes(activeNoteId ?? '')) {
          if (currentEditorView && activeNoteId) {
            pendingEditorView.current = {
              noteId: activeNoteId,
              state: currentEditorView,
              restoreFocus: focusedEditor,
            };
          }
          await noteSession.close();
          setSessionReloadVersion((version) => version + 1);
        }
        await refreshWorkspace();
        if (operation.type === 'assign') {
          if (result.skipped.length > 0) {
            showToast(strings.tagAssignSkipped, 'alert');
          } else if (result.affectedNoteIds.length === 0) {
            showToast(strings.tagAlreadyAssigned);
          } else {
            showToast(strings.tagAssigned(result.affectedNoteIds.length));
          }
        } else if (operation.type === 'rename') {
          showToast(strings.tagRenamed(result.affectedNoteIds.length));
        } else if (operation.type === 'move') {
          showToast(strings.tagMoved(result.affectedNoteIds.length));
        } else {
          showToast(strings.tagDeleted(result.affectedNoteIds.length));
        }
        if (
          focusedEditor &&
          !result.affectedNoteIds.includes(activeNoteId ?? '')
        ) {
          noteSession.focus();
        }
      } catch {
        showToast(strings.tagOperationError, 'alert');
      } finally {
        noteSession.setReadOnly(false);
        setTagOperationBusy(false);
      }
    },
    [
      activeNoteId,
      navigationState.rewriteTagKeys,
      noteSession,
      refreshWorkspace,
      showToast,
    ],
  );

  const confirmUnsavedNoteSwitch = useCallback((): void => {
    const target = switchNoteTarget;
    if (!target) {
      return;
    }
    void noteSession.discardCurrentAndClose().then(() => {
      setSwitchNoteTarget(null);
      noteListState.setSelectedNoteId(target);
    });
  }, [noteListState.setSelectedNoteId, noteSession, switchNoteTarget]);

  const requestTagAction = useCallback(
    async (key: string, action: TagRowAction): Promise<void> => {
      const selectedTag = findTagNode(navigationState.tagTree, key);
      if (!selectedTag) {
        return;
      }
      if (action === 'color') {
        setTagDialog({ type: 'color', key, color: selectedTag.color });
      } else if (action === 'delete') {
        const preview = await window.chernovik.previewTagOperation({
          type: 'delete',
          tag: key,
        });
        if (!preview.ok) {
          showToast(preview.error.message || strings.tagPreviewError, 'alert');
          return;
        }
        setTagDialog({ type: 'delete', key, preview: preview.data });
      } else {
        setTagDialog({
          type: action,
          key,
          displayName: selectedTag.displayName,
        });
      }
    },
    [navigationState.tagTree, showToast],
  );

  const runTagColorChange = useCallback(
    async (key: string, color: string | null): Promise<void> => {
      setTagDialog(null);
      setTagOperationBusy(true);
      try {
        await noteSession.flush();
      } catch {
        setTagOperationBusy(false);
        showToast(strings.tagFlushError, 'alert');
        return;
      }
      noteSession.setReadOnly(true);
      try {
        const response = await window.chernovik.setTagColor(key, color);
        if (!response.ok) {
          showToast(
            response.error.message || strings.tagOperationError,
            'alert',
          );
          return;
        }
        await navigationState.refreshNavigation();
        showToast(strings.tagColorChanged);
      } catch {
        showToast(strings.tagOperationError, 'alert');
      } finally {
        noteSession.setReadOnly(false);
        setTagOperationBusy(false);
      }
    },
    [navigationState.refreshNavigation, noteSession, showToast],
  );

  const dropNoteOnTag = useCallback(
    (noteId: string, key: string): void => {
      if (navigationState.navigation.selected === 'trash') {
        return;
      }
      const target = findTagNode(navigationState.tagTree, key);
      if (target) {
        void runTagOperation({
          type: 'assign',
          noteIds: [noteId],
          tag: target.displayName,
        });
      }
    },
    [
      navigationState.navigation.selected,
      navigationState.tagTree,
      runTagOperation,
    ],
  );

  const dropTagOnTag = useCallback(
    (from: string, target: string | null): void => {
      void runTagOperation({ type: 'move', from, newParent: target });
    },
    [runTagOperation],
  );

  const selectNote = useCallback(
    async (id: string, focus = false): Promise<void> => {
      if (activeNoteId && activeNoteId !== id) {
        try {
          await noteSession.flush();
        } catch {
          setSwitchNoteTarget(id);
          return;
        }
      }
      if (focus) {
        if (activeNoteId === id) {
          noteSession.focus();
        } else {
          noteSession.requestFocus(id);
        }
      }
      noteListState.setSelectedNoteId(id);
    },
    [activeNoteId, noteListState.setSelectedNoteId, noteSession],
  );
  const openNote = useCallback(
    (id: string): void => {
      void selectNote(id, true);
    },
    [activeNoteId, noteSession, selectNote],
  );

  const createNote = useCallback(async (): Promise<void> => {
    const response = await window.chernovik.createNote();
    if (!response.ok) {
      showToast(strings.noteCreateError, 'alert');
      return;
    }
    const id = response.data.id;
    const view = navigationState.navigation.selected;
    if (view !== 'all' && view !== 'today' && view !== 'untagged') {
      pendingCreatedNoteId.current = id;
      selectNavigationView('all');
      return;
    }
    await noteListState.refreshList();
    openNote(id);
  }, [
    navigationState.navigation.selected,
    selectNavigationView,
    noteListState.refreshList,
    openNote,
    showToast,
  ]);

  const performNoteAction = useCallback(
    async (
      id: string,
      action: Parameters<typeof noteListState.performAction>[1],
      refresh: () => Promise<void>,
      fallbackNote?: Parameters<typeof noteListState.performAction>[3],
    ): Promise<boolean> => {
      const closesSession =
        id === noteSession.currentNoteId &&
        (action === 'trash' || action === 'deleteForever');
      if (closesSession && !(await noteSession.close())) {
        return false;
      }
      const succeeded = await noteListState.performAction(
        id,
        action,
        refresh,
        fallbackNote,
      );
      if (!succeeded) {
        return false;
      }
      if (closesSession) {
        noteListState.setSelectedNoteId(null);
        setRestoredNoteId(null);
      } else if (action === 'restore' && id === noteSession.currentNoteId) {
        setRestoredNoteId(id);
        noteListState.setSelectedNoteId(id);
        noteSession.setReadOnly(false);
      }
      return true;
    },
    [noteListState.performAction, noteListState.setSelectedNoteId, noteSession],
  );

  useEffect(() => {
    const id = pendingCreatedNoteId.current;
    if (!id || navigationState.navigation.selected !== 'all') {
      return;
    }
    pendingCreatedNoteId.current = null;
    void noteListState.refreshList().then(() => openNote(id));
  }, [
    navigationState.navigation.selected,
    noteListState.refreshList,
    openNote,
  ]);

  useEffect(() => {
    const selectedId = noteListState.selectedNoteId;
    if (!selectedId) {
      void noteSession.close();
      return;
    }
    const parent = editorHostRef.current;
    if (!parent) {
      return;
    }
    const readOnly =
      navigationState.navigation.selected === 'trash' &&
      restoredNoteId !== selectedId;
    void noteSession
      .open(selectedId, parent, effectiveTheme, readOnly)
      .then((opened) => {
        const viewState = pendingEditorView.current;
        if (opened && viewState?.noteId === selectedId) {
          noteSession.restoreViewState(viewState.state);
          pendingEditorView.current = null;
          if (viewState.restoreFocus) {
            noteSession.focus();
          }
        }
        if (
          !opened &&
          noteListState.selectedNoteId === selectedId &&
          noteSession.currentNoteId
        ) {
          noteListState.setSelectedNoteId(noteSession.currentNoteId);
        }
      });
  }, [
    effectiveTheme,
    navigationState.navigation.selected,
    noteListState.selectedNoteId,
    noteListState.setSelectedNoteId,
    noteSession,
    restoredNoteId,
    sessionReloadVersion,
  ]);

  useEffect(() => {
    if (activeNoteId !== null) {
      noteSession.focusPending(activeNoteId);
    }
  }, [activeNoteId, noteSession]);

  useEffect(() => {
    if (
      activeNoteId === null ||
      activeNoteId !== noteListState.selectedNoteId
    ) {
      return;
    }
    const terms = searchState.active ? searchState.terms : null;
    noteSession.setSearchHighlights(terms);
    if (terms !== null) {
      noteSession.scrollToFirstSearchMatch(terms);
    }
  }, [
    activeNoteId,
    noteListState.selectedNoteId,
    noteSession,
    searchState.active,
    searchState.terms,
  ]);

  useEffect(() => {
    noteSession.setTheme(effectiveTheme);
  }, [effectiveTheme, noteSession]);

  useEffect(
    () => () => {
      if (workspaceRefreshTimer.current !== undefined) {
        window.clearTimeout(workspaceRefreshTimer.current);
      }
      void noteSession.close();
    },
    [noteSession],
  );

  useEffect(() => {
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
          if (!active) {
            return;
          }
          void refreshWorkspace();
          scheduleMidnightRefresh();
        },
        Math.max(1, nextMidnight.getTime() - now.getTime()),
      );
    };
    const refreshOnFocus = (): void => {
      void refreshWorkspace();
      scheduleMidnightRefresh();
    };
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        refreshOnFocus();
      } else {
        void noteSession.flush().catch(() => undefined);
      }
    };
    const handleWindowBlur = (): void => {
      void noteSession.flush().catch(() => undefined);
    };
    scheduleMidnightRefresh();
    window.addEventListener('focus', refreshOnFocus);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      if (midnightTimer !== undefined) {
        window.clearTimeout(midnightTimer);
      }
      window.removeEventListener('focus', refreshOnFocus);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [noteSession, refreshWorkspace]);

  useEffect(() => {
    const updateViewportWidth = (): void => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', updateViewportWidth);
    return () => window.removeEventListener('resize', updateViewportWidth);
  }, []);

  useEffect(() => {
    flushHandlerRef.current = () => noteSession.flush();
    return () => {
      flushHandlerRef.current = () => Promise.resolve();
    };
  }, [flushHandlerRef, noteSession]);

  useEffect(() => {
    const unsubscribeTheme = window.chernovik.onThemeChanged((nextTheme) => {
      document.documentElement.dataset.theme = nextTheme;
      setEffectiveTheme(nextTheme);
    });
    const unsubscribePanel = window.chernovik.onLayoutTogglePanel((panel) => {
      const recentShortcut = keyboardPanelShortcut.current;
      const now = performance.now();
      if (
        recentShortcut?.panel === panel &&
        now - recentShortcut.time < shortcutDeduplicationWindow
      ) {
        keyboardPanelShortcut.current = null;
        return;
      }
      menuPanelShortcut.current = { panel, time: now };
      layout.togglePanel(panel);
    });

    let active = true;
    void window.chernovik.getTheme().then((response) => {
      if (!active) {
        return;
      }
      if (response.ok) {
        setTheme(response.data.theme);
      } else {
        setError(response.error.message || strings.themeUnavailable);
      }
    });

    return () => {
      active = false;
      unsubscribeTheme();
      unsubscribePanel();
    };
  }, [layout.togglePanel, noteSession]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
      const commandPressed = isMac ? event.metaKey : event.ctrlKey;
      if (commandPressed && event.key.toLowerCase() === 'n' && !event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        void createNote();
        return;
      }
      if (commandPressed && event.key.toLowerCase() === 'b' && !event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        const panel = event.altKey ? 'list' : 'navigation';
        const recentMenuShortcut = menuPanelShortcut.current;
        const now = performance.now();
        if (
          recentMenuShortcut?.panel === panel &&
          now - recentMenuShortcut.time < shortcutDeduplicationWindow
        ) {
          menuPanelShortcut.current = null;
          return;
        }
        keyboardPanelShortcut.current = { panel, time: now };
        layout.togglePanel(panel);
        return;
      }

      if (commandPressed && event.code === 'KeyF' && !event.repeat) {
        event.preventDefault();
        event.stopPropagation();
        if (event.shiftKey) {
          openLibrarySearch();
        } else {
          openListSearch();
        }
        return;
      }

      if (commandPressed && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        event.stopPropagation();
        openListSearch();
        return;
      }

      if (event.key === '/' && !isEditableTarget(event.target)) {
        event.preventDefault();
        openListSearch();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [createNote, openLibrarySearch, openListSearch]);

  const geometry = layout.geometry;
  const workspaceStyle: WorkspaceStyle = {
    '--layout-navigation-track': `${geometry.navigationVisible ? geometry.navigationWidth : 0}px`,
    '--layout-navigation-divider-track': `${geometry.navigationSplitterVisible ? layoutLimits.splitterWidth : 0}px`,
    '--layout-list-track': `${geometry.listVisible ? geometry.listWidth : 0}px`,
    '--layout-list-divider-track': `${geometry.listSplitterVisible ? layoutLimits.splitterWidth : 0}px`,
    '--layout-editor-min': `${layoutLimits.editorMin}px`,
  };
  const navigationLabel = geometry.navigationVisible
    ? strings.hideNavigation
    : strings.showNavigation;
  const listLabel = geometry.listVisible
    ? strings.hideNotesList
    : strings.showNotesList;

  const selectedNoteId = noteListState.selectedNoteId;
  const selectedSessionIsActive =
    selectedNoteId !== null && activeNoteId === selectedNoteId;
  const selectedNoteIsTrashed =
    navigationState.navigation.selected === 'trash' &&
    restoredNoteId !== selectedNoteId;
  const showNextStageNotice = (): void => showToast(strings.nextStageNotice);
  return (
    <div
      className={`app-shell${resizing ? ' is-resizing' : ''}`}
      data-effective-theme={effectiveTheme}
      onKeyDownCapture={(event) => {
        if (tagOperationBusy) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <a className="skip-link" href="#main-content">
        {strings.skipToContent}
      </a>

      <main
        aria-label={strings.appShellLabel}
        className="workspace"
        data-testid="workspace"
        id="main-content"
        style={workspaceStyle}
      >
        <h1 className="visually-hidden">{strings.appTitle}</h1>
        {geometry.navigationVisible ? (
          <NavigationPanel
            counts={navigationState.counts}
            derivedMetadataPending={navigationState.derivedMetadataPending}
            navigation={navigationState.navigation}
            onSelect={selectNavigationView}
            onSettingsClick={showNextStageNotice}
            onTagAction={(key, action) => void requestTagAction(key, action)}
            onDropNote={dropNoteOnTag}
            onDropTag={dropTagOnTag}
            onThemeChange={setTheme}
            onToggleNotesGroup={navigationState.toggleNotesGroup}
            onToggleTag={navigationState.toggleTag}
            tagTree={navigationState.tagTree}
            tagTreeLoaded={navigationState.tagTreeLoaded}
            theme={theme}
          />
        ) : null}
        {geometry.navigationSplitterVisible ? (
          <ResizeSeparator
            panel="navigation"
            value={geometry.navigationWidth}
            label={strings.toggleNavigationSeparator}
            visible
            onResize={(width) => layout.updateDraft('navigation', width)}
            onCommit={(width) => layout.commitWidth('navigation', width)}
            onReset={() => layout.resetPanel('navigation')}
            onResizeStart={() => setResizing(true)}
            onResizeEnd={() => setResizing(false)}
          />
        ) : null}
        {geometry.listVisible ? (
          <NoteListPanel
            counts={navigationState.counts}
            dataSource={noteListState.dataSource}
            derivedMetadataPending={navigationState.derivedMetadataPending}
            titleMetadataPending={
              navigationState.titleMetadataPending ||
              noteListState.titleMetadataPending
            }
            titleMetadataFailed={navigationState.titleMetadataFailed}
            onAction={performNoteAction}
            onAddTag={(noteId) => setTagDialog({ type: 'assign', noteId })}
            onRefresh={refreshWorkspace}
            onNewNote={() => void createNote()}
            onSearchOpenChange={(open) => {
              setSearchOpen(open);
              setSearchAllLibrary(false);
            }}
            onSearchTextChange={setSearchText}
            onSelectNote={(id) => void selectNote(id)}
            onOpenNote={openNote}
            focusListRef={listFocusRef}
            onSortChange={noteListState.setSort}
            searchOpen={searchOpen}
            searchText={searchText}
            searchActive={searchState.active}
            searchAllLibrary={searchAllLibrary}
            searchLoading={searchState.loading}
            searchError={searchState.error}
            searchResults={searchState.results}
            searchTerms={searchState.terms}
            searchInputFocusRef={searchInputFocusRef}
            selectedNoteId={selectedNoteId}
            sort={noteListState.sort}
            tagTree={navigationState.tagTree}
            view={navigationState.navigation.selected}
          />
        ) : null}
        {geometry.listSplitterVisible ? (
          <ResizeSeparator
            panel="list"
            value={geometry.listWidth}
            label={strings.toggleListSeparator}
            visible
            onResize={(width) => layout.updateDraft('list', width)}
            onCommit={(width) => layout.commitWidth('list', width)}
            onReset={() => layout.resetPanel('list')}
            onResizeStart={() => setResizing(true)}
            onResizeEnd={() => setResizing(false)}
          />
        ) : null}
        <section
          aria-label={strings.editorPanelLabel}
          className="workspace-panel editor-panel"
          role="region"
        >
          <header
            aria-label={strings.editorPanelLabel}
            className="editor-header"
          >
            <div className="editor-panel-controls">
              <button
                aria-expanded={geometry.navigationVisible}
                aria-label={navigationLabel}
                aria-pressed={geometry.navigationVisible}
                className="panel-icon-button"
                onClick={() => layout.togglePanel('navigation')}
                title={navigationLabel}
                type="button"
              >
                <Icon icon={PanelLeft} />
              </button>
              <button
                aria-expanded={geometry.listVisible}
                aria-label={listLabel}
                aria-pressed={geometry.listVisible}
                className="panel-icon-button"
                onClick={() => layout.togglePanel('list')}
                title={listLabel}
                type="button"
              >
                <Icon icon={List} />
              </button>
            </div>
            <SaveStatusIndicator
              onRetry={() => noteSession.flush()}
              store={saveStatusStore}
              visible={selectedSessionIsActive && !selectedNoteIsTrashed}
            />
          </header>
          <div className="editor-body">
            {selectedSessionIsActive && selectedNoteIsTrashed ? (
              <div className="editor-info-banner" role="status">
                <span>{strings.noteInTrash}</span>
                <Button
                  onClick={() => {
                    if (activeNoteId) {
                      void performNoteAction(
                        activeNoteId,
                        'restore',
                        refreshWorkspace,
                      );
                    }
                  }}
                  size="sm"
                  variant="secondary"
                >
                  {strings.noteRestore}
                </Button>
              </div>
            ) : null}
            <div
              className="editor-document-shell"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  if (searchState.active) {
                    searchInputFocusRef.current?.();
                  } else {
                    listFocusRef.current?.();
                  }
                }
              }}
            >
              <div
                aria-label={strings.editorTextLabel}
                className="editor-content-column"
                data-active={selectedSessionIsActive}
              >
                <div className="editor-document" ref={editorHostRef} />
              </div>
              {selectedNoteId === null ? (
                <div className="editor-empty-state">
                  <p>{strings.editorEmptyState}</p>
                  <Tooltip
                    label={strings.newNoteShortcutHint(
                      /Mac|iPhone|iPad/.test(navigator.platform),
                    )}
                  >
                    <Button onClick={() => void createNote()} variant="primary">
                      {strings.newNote}
                    </Button>
                  </Tooltip>
                </div>
              ) : !selectedSessionIsActive ? (
                <p aria-live="polite" className="editor-loading" role="status">
                  {strings.editorLoading}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      </main>

      <TagOperationDialogs
        dialog={tagDialog}
        onClose={() => setTagDialog(null)}
        onSetTagColor={(key, color) => void runTagColorChange(key, color)}
        onSubmit={(operation, confirmed) =>
          void runTagOperation(operation, confirmed)
        }
        tagTree={navigationState.tagTree}
      />
      <Dialog
        cancelLabel={strings.noteSwitchStay}
        confirmLabel={strings.noteSwitchDiscard}
        description={strings.noteSwitchUnsavedDescription}
        onConfirm={confirmUnsavedNoteSwitch}
        onOpenChange={(open) => {
          if (!open) {
            setSwitchNoteTarget(null);
          }
        }}
        open={switchNoteTarget !== null}
        showTrigger={false}
        title={strings.noteSwitchUnsavedTitle}
        triggerLabel={strings.noteSwitchUnsavedTitle}
      />
      {tagOperationBusy ? (
        <div
          aria-modal="true"
          className="tag-operation-blocker"
          ref={tagOperationBlockerRef}
          role="alertdialog"
          tabIndex={-1}
        >
          <span className="kit-spinner" />
          <span>{strings.tagOperationApplying}</span>
        </div>
      ) : null}

      {layout.error || error ? (
        <p className="error-message app-error" role="alert">
          {layout.error || error}
        </p>
      ) : null}
    </div>
  );
}

function findTagNode(
  nodes: readonly TagTreeNode[],
  key: string,
): TagTreeNode | null {
  for (const node of nodes) {
    if (node.key === key) {
      return node;
    }
    const child = findTagNode(node.children, key);
    if (child) {
      return child;
    }
  }
  return null;
}

function flattenTagSuggestions(
  nodes: readonly TagTreeNode[],
): { name: string; count: number }[] {
  return nodes.flatMap((node) => [
    { name: node.displayName, count: node.count },
    ...flattenTagSuggestions(node.children),
  ]);
}

function getTagOperationTarget(operation: TagOperation): string | null {
  if (operation.type === 'rename') {
    return normalizeTag(operation.to).key;
  }
  if (operation.type !== 'move') {
    return null;
  }
  const sourceLeaf = normalizeTag(operation.from).display.split('/').at(-1);
  if (sourceLeaf === undefined) {
    return null;
  }
  return normalizeTag(
    operation.newParent ? `${operation.newParent}/${sourceLeaf}` : sourceLeaf,
  ).key;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement
  );
}
