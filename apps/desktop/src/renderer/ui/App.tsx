import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { List, PanelLeft, Plus, Search, Settings } from 'lucide-react';

import type {
  AppInfo,
  EffectiveTheme,
  ThemePreference,
} from '../../shared/ipc.js';
import { layoutLimits } from '../../shared/layout.js';
import { strings } from '../../shared/strings.js';
import { Icon } from './Icon.js';
import { Notice } from './Notice.js';
import { ResizeSeparator } from './ResizeSeparator.js';
import { ThemeSwitcher } from './ThemeSwitcher.js';
import { useLayoutState } from './useLayoutState.js';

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
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(
    window.chernovik.initialThemePreference,
  );
  const [effectiveTheme, setEffectiveTheme] = useState<EffectiveTheme>(
    window.chernovik.initialTheme,
  );
  const [error, setError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [resizing, setResizing] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const searchInput = useRef<HTMLInputElement>(null);
  const editorInput = useRef<HTMLTextAreaElement>(null);
  const keyboardPanelShortcut = useRef<PanelShortcut | null>(null);
  const menuPanelShortcut = useRef<PanelShortcut | null>(null);
  const layout = useLayoutState(viewportWidth);
  const dismissNotice = useCallback(() => setNotice(null), []);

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
    void window.chernovik.getAppInfo().then((response) => {
      if (!active) {
        return;
      }
      if (response.ok) {
        setAppInfo(response.data);
      } else {
        setError(response.error.message || strings.appInfoUnavailable);
      }
    });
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
        searchInput.current?.focus();
        return;
      }

      if (event.key === '/' && !isEditableTarget(event.target)) {
        event.preventDefault();
        searchInput.current?.focus();
        return;
      }

      if (event.key === 'Escape' && event.target === searchInput.current) {
        event.preventDefault();
        setSearchText('');
        editorInput.current?.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [layout.togglePanel]);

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

  const showNextStageNotice = (): void => setNotice(strings.nextStageNotice);

  return (
    <main
      className={`app-shell${resizing ? ' is-resizing' : ''}`}
      data-effective-theme={effectiveTheme}
    >
      <div
        aria-label={strings.appShellLabel}
        className="workspace"
        data-testid="workspace"
        style={workspaceStyle}
      >
        <h1 className="visually-hidden">{strings.appTitle}</h1>
        <aside
          aria-hidden={!geometry.navigationVisible}
          aria-label={strings.navigationPanelLabel}
          className="workspace-panel navigation-panel"
          data-visible={geometry.navigationVisible}
          inert={!geometry.navigationVisible}
        >
          <h2>{strings.navigationPanelLabel}</h2>
          <p>{strings.navigationPlaceholder}</p>
          {appInfo ? (
            <p className="app-version" aria-label={strings.appVersionLabel}>
              {strings.formatAppVersion(appInfo)}
            </p>
          ) : null}
        </aside>
        <ResizeSeparator
          panel="navigation"
          value={geometry.navigationWidth}
          label={strings.toggleNavigationSeparator}
          visible={geometry.navigationSplitterVisible}
          onResize={(width) => layout.updateDraft('navigation', width)}
          onCommit={(width) => layout.commitWidth('navigation', width)}
          onReset={() => layout.resetPanel('navigation')}
          onResizeStart={() => setResizing(true)}
          onResizeEnd={() => setResizing(false)}
        />
        <section
          aria-hidden={!geometry.listVisible}
          aria-label={strings.notesListPanelLabel}
          className="workspace-panel notes-list-panel"
          data-visible={geometry.listVisible}
          inert={!geometry.listVisible}
        >
          <h2>{strings.notesListPanelLabel}</h2>
          <p>{strings.notesListPlaceholder}</p>
        </section>
        <ResizeSeparator
          panel="list"
          value={geometry.listWidth}
          label={strings.toggleListSeparator}
          visible={geometry.listSplitterVisible}
          onResize={(width) => layout.updateDraft('list', width)}
          onCommit={(width) => layout.commitWidth('list', width)}
          onReset={() => layout.resetPanel('list')}
          onResizeStart={() => setResizing(true)}
          onResizeEnd={() => setResizing(false)}
        />
        <section
          aria-label={strings.editorPanelLabel}
          className="workspace-panel editor-panel"
        >
          <textarea
            ref={editorInput}
            aria-label={strings.editorTextLabel}
            className="editor-placeholder"
            placeholder={strings.editorPlaceholder}
            readOnly
          />
        </section>
      </div>

      <header className="app-toolbar" aria-label={strings.appTitle}>
        <div className="toolbar-panel-controls">
          <button
            aria-label={navigationLabel}
            aria-pressed={geometry.navigationVisible}
            className="toolbar-icon-button"
            onClick={() => layout.togglePanel('navigation')}
            title={navigationLabel}
            type="button"
          >
            <Icon icon={PanelLeft} />
          </button>
          <button
            aria-label={listLabel}
            aria-pressed={geometry.listVisible}
            className="toolbar-icon-button"
            onClick={() => layout.togglePanel('list')}
            title={listLabel}
            type="button"
          >
            <Icon icon={List} />
          </button>
        </div>

        <label className="search-field">
          <Icon icon={Search} size="small" />
          <input
            ref={searchInput}
            aria-label={strings.searchLabel}
            onChange={(event) => setSearchText(event.currentTarget.value)}
            placeholder={strings.searchPlaceholder}
            title={strings.searchLabel}
            type="search"
            value={searchText}
          />
        </label>

        <div className="toolbar-actions">
          <button
            aria-label={strings.newNote}
            className="toolbar-icon-button"
            onClick={showNextStageNotice}
            title={strings.newNote}
            type="button"
          >
            <Icon icon={Plus} />
          </button>
          <button
            aria-label={strings.settings}
            className="toolbar-icon-button"
            onClick={showNextStageNotice}
            title={strings.settings}
            type="button"
          >
            <Icon icon={Settings} />
          </button>
          <ThemeSwitcher theme={theme} onThemeChange={setTheme} />
        </div>
      </header>

      {layout.error || error ? (
        <p className="error-message app-error" role="alert">
          {layout.error || error}
        </p>
      ) : null}
      {notice ? <Notice message={notice} onDismiss={dismissNotice} /> : null}
    </main>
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
