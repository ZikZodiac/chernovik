import { useEffect, useState } from 'react';
import { NotebookPen } from 'lucide-react';

import type {
  AppInfo,
  EffectiveTheme,
  ThemePreference,
} from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';
import { Icon } from './Icon.js';
import { ThemeSwitcher } from './ThemeSwitcher.js';

export function App() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [theme, setTheme] = useState<ThemePreference>(
    window.chernovik.initialThemePreference,
  );
  const [effectiveTheme, setEffectiveTheme] = useState<EffectiveTheme>(
    window.chernovik.initialTheme,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = window.chernovik.onThemeChanged((nextTheme) => {
      document.documentElement.dataset.theme = nextTheme;
      setEffectiveTheme(nextTheme);
    });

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
      unsubscribe();
    };
  }, []);

  return (
    <main className="app-shell" data-effective-theme={effectiveTheme}>
      <header className="app-header">
        <div className="app-brand">
          <Icon icon={NotebookPen} size="navigation" />
          <div>
            <h1>{strings.appTitle}</h1>
            <p>{strings.shellDescription}</p>
          </div>
        </div>
        <ThemeSwitcher theme={theme} onThemeChange={setTheme} />
      </header>
      <section className="app-content" aria-label={strings.appTitle}>
        <p className="app-version" aria-label={strings.appVersionLabel}>
          {appInfo ? strings.formatAppVersion(appInfo) : strings.appInfoLoading}
        </p>
        {error ? (
          <p className="error-message" role="alert">
            {error}
          </p>
        ) : null}
      </section>
    </main>
  );
}
