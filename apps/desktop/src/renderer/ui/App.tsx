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
import { Icon } from './Icon.js';
import { ResizeSeparator } from './ResizeSeparator.js';
import { NavigationPanel } from './NavigationPanel.js';
import { NoteListPanel } from './NoteListPanel.js';
import { useNavigationState } from './useNavigationState.js';
import { useNoteListState } from './useNoteListState.js';
import { useLayoutState } from './useLayoutState.js';
import { ToastProvider, useToast } from './kit/Toast.js';

type WorkspaceStyle = CSSProperties & {
  '--layout-navigation-track': string;
  '--layout-navigation-divider-track': string;
  '--layout-list-track': string;
  '--layout-list-divider-track': string;
  '--layout-editor-min': string;
};

interface PanelShortcut {
  panel: 'navigation' | 'list';
  time: number;
}

const shortcutDeduplicationWindow = 100;

export function App() {
  useEffect(() => {
    document.title = strings.appTitle;
  }, []);

  const catalogRequested =
    new URLSearchParams(window.location.search).get('catalog') === '1';
  const catalogEnabled = import.meta.env.DEV || import.meta.env.MODE === 'e2e';

  return (
    <ToastProvider>
      {catalogRequested && catalogEnabled ? <ComponentCatalog /> : <AppShell />}
    </ToastProvider>
  );
}

function AppShell() {
  const [theme, setTheme] = useState<ThemePreference>(
    window.chernovik.initialThemePreference,
  );
  const [effectiveTheme, setEffectiveTheme] = useState<EffectiveTheme>(
    window.chernovik.initialTheme,
  );
  const [error, setError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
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
  const editorInput = useRef<HTMLTextAreaElement>(null);
  const keyboardPanelShortcut = useRef<PanelShortcut | null>(null);
  const menuPanelShortcut = useRef<PanelShortcut | null>(null);
  const layout = useLayoutState(viewportWidth, window.chernovik.initialLayout);
  const openListSearch = useCallback((): void => {
    if (!layout.geometry.listVisible) {
      layout.togglePanel('list');
    }
    setSearchOpen(true);
  }, [layout.geometry.listVisible, layout.togglePanel]);
  const refreshWorkspace = useCallback(async (): Promise<void> => {
    await Promise.all([
      navigationState.refreshNavigation(),
      noteListState.refreshList(),
    ]);
  }, [navigationState.refreshNavigation, noteListState.refreshList]);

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
  }, [layout.togglePanel]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
      const commandPressed = isMac ? event.metaKey : event.ctrlKey;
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
  }, [openListSearch]);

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
            onSelect={navigationState.selectView}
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
            onAction={noteListState.performAction}
            onRefresh={refreshWorkspace}
            onNewNote={showNextStageNotice}
            onSearchOpenChange={setSearchOpen}
            onSearchTextChange={setSearchText}
            onSelectNote={noteListState.setSelectedNoteId}
            onSortChange={noteListState.setSort}
            searchOpen={searchOpen}
            searchText={searchText}
            selectedNoteId={noteListState.selectedNoteId}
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
          <textarea
            ref={editorInput}
            aria-label={strings.editorTextLabel}
            className="editor-placeholder"
            placeholder={strings.editorPlaceholder}
            readOnly
          />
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
