import { useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

import type { ThemePreference } from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';
import { Icon } from './Icon.js';

interface ThemeSwitcherProps {
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
}

const themeOptions = [
  { value: 'system', label: strings.themeSystem, icon: Monitor },
  { value: 'light', label: strings.themeLight, icon: Sun },
  { value: 'dark', label: strings.themeDark, icon: Moon },
] as const;

export function ThemeSwitcher({ theme, onThemeChange }: ThemeSwitcherProps) {
  const [error, setError] = useState<string | null>(null);

  const selectTheme = async (value: ThemePreference): Promise<void> => {
    const response = await window.chernovik.setTheme(value);
    if (!response.ok) {
      setError(response.error.message || strings.themeUnavailable);
      return;
    }
    if (value !== 'system') {
      document.documentElement.dataset.theme = value;
    }
    setError(null);
    onThemeChange(response.data.theme);
  };

  return (
    <section className="theme-control" aria-labelledby="theme-label">
      <h2 id="theme-label">{strings.themeLabel}</h2>
      <div className="theme-options" role="group" aria-labelledby="theme-label">
        {themeOptions.map((option) => (
          <button
            aria-pressed={theme === option.value}
            className="theme-option"
            key={option.value}
            onClick={() => void selectTheme(option.value)}
            title={option.label}
            type="button"
          >
            <Icon icon={option.icon} size="small" />
            <span>{option.label}</span>
          </button>
        ))}
      </div>
      {error ? (
        <p className="error-message" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
