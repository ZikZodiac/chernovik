import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { List, PanelLeft } from 'lucide-react';

import type { EffectiveTheme, ThemePreference } from '../../shared/ipc.js';
import { layoutLimits } from '../../shared/layout.js';
import { strings } from '../../shared/strings.js';
import { ComponentCatalog } from './ComponentCatalog.js';
import { createDesktopEditor, ensureEditorAssets } from '../editor-assets.js';
import { Icon } from './Icon.js';
import { ResizeSeparator } from './ResizeSeparator.js';
import { NavigationPanel } from './NavigationPanel.js';
import { NoteListPanel } from './NoteListPanel.js';
import { useNavigationState } from './useNavigationState.js';
import { useNoteListState } from './useNoteListState.js';
import { useNoteSearchState } from './useNoteSearchState.js';
import { useLayoutState } from './useLayoutState.js';
import { ToastProvider, useToast } from './kit/Toast.js';
import { Button } from './kit/Button.js';
import { NoteSessionController } from '../note-session.js';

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
        () => window.chernovik.acknowledgeFlush(requestId, false),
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
  const searchState = useNoteSearchState(
    navigationState.navigation.selected,
    searchOpen,
    searchText,
    searchRefreshVersion,
    showToast,
  );
  const editorHostRef = useRef<HTMLDivElement>(null);
  const listFocusRef = useRef<(() => void) | null>(null);
  const searchInputFocusRef = useRef<(() => void) | null>(null);
  const focusAfterOpen = useRef(false);
  const focusPendingNoteId = useRef<string | null>(null);
  const pendingCreatedNoteId = useRef<string | null>(null);
  const workspaceRefreshTimer = useRef<number | undefined>(undefined);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [restoredNoteId, setRestoredNoteId] = useState<string | null>(null);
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
          createDesktopEditor(parent, text, theme, readOnly),
        onSessionChange: setActiveNoteId,
        onSaved: () => refreshAfterSave.current(),
        onSaveError: () => showToast(strings.noteSaveError, 'alert'),
        onOpenError: () => showToast(strings.noteOpenError, 'alert'),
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

  const openNote = useCallback(
    (id: string): void => {
      focusAfterOpen.current = true;
      noteListState.setSelectedNoteId(id);
      if (noteSession.currentNoteId === id) {
        focusAfterOpen.current = false;
        noteSession.focus();
      }
    },
    [noteListState.setSelectedNoteId, noteSession],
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
    const shouldFocus = focusAfterOpen.current;
    focusAfterOpen.current = false;
    focusPendingNoteId.current = shouldFocus ? selectedId : null;
    const readOnly =
      navigationState.navigation.selected === 'trash' &&
      restoredNoteId !== selectedId;
    void noteSession
      .open(selectedId, parent, effectiveTheme, readOnly)
      .then((opened) => {
        if (!opened && focusPendingNoteId.current === selectedId) {
          focusPendingNoteId.current = null;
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
  ]);

  useEffect(() => {
    if (activeNoteId !== null && focusPendingNoteId.current === activeNoteId) {
      focusPendingNoteId.current = null;
      noteSession.focus();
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
    const refreshIfVisible = (): void => {
      if (document.visibilityState === 'visible') {
        refreshOnFocus();
      }
    };
    scheduleMidnightRefresh();
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      active = false;
      if (midnightTimer !== undefined) {
        window.clearTimeout(midnightTimer);
      }
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [refreshWorkspace]);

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

      if (commandPressed && event.key.toLowerCase() === 'f' && !event.repeat) {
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
            onAction={performNoteAction}
            onRefresh={refreshWorkspace}
            onNewNote={() => void createNote()}
            onSearchOpenChange={(open) => {
              setSearchOpen(open);
              setSearchAllLibrary(false);
            }}
            onSearchTextChange={setSearchText}
            onSelectNote={noteListState.setSelectedNoteId}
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
                  <Button onClick={() => void createNote()} variant="primary">
                    {strings.newNote}
                  </Button>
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

      {layout.error || error ? (
        <p className="error-message app-error" role="alert">
          {layout.error || error}
        </p>
      ) : null}
    </div>
  );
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
