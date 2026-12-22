import { useCallback, useEffect, useRef, useState } from 'react';

import type { LayoutPreference } from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';
import {
  getLayoutGeometry,
  resetPanelWidth,
  resizePanel,
  type LayoutGeometry,
} from '../../shared/layout.js';

export function useLayoutState(
  viewportWidth: number,
  initialLayout: LayoutPreference,
): {
  layout: LayoutPreference;
  geometry: LayoutGeometry;
  error: string | null;
  updateDraft: (panel: 'navigation' | 'list', width: number) => void;
  commitWidth: (panel: 'navigation' | 'list', width: number) => void;
  togglePanel: (panel: 'navigation' | 'list') => void;
  resetPanel: (panel: 'navigation' | 'list') => void;
} {
  const [layout, setLayout] = useState<LayoutPreference>(initialLayout);
  const [error, setError] = useState<string | null>(null);
  const currentLayout = useRef<LayoutPreference>(initialLayout);
  const latestWrite = useRef(0);

  const applyLayout = useCallback((next: LayoutPreference): void => {
    currentLayout.current = next;
    setLayout(next);
  }, []);

  const persistLayout = useCallback(
    (next: LayoutPreference): void => {
      applyLayout(next);
      const write = ++latestWrite.current;
      void window.chernovik.setLayout(next).then((response) => {
        if (write !== latestWrite.current) {
          return;
        }
        if (response.ok) {
          applyLayout(response.data.layout);
          setError(null);
        } else {
          setError(response.error.message || strings.layoutUnavailable);
        }
      });
    },
    [applyLayout],
  );

  useEffect(() => {
    let active = true;
    const requestVersion = latestWrite.current;
    void window.chernovik.getLayout().then((response) => {
      if (!active || requestVersion !== latestWrite.current) {
        return;
      }
      if (response.ok) {
        applyLayout(response.data.layout);
      } else {
        setError(response.error.message || strings.layoutUnavailable);
      }
    });
    return () => {
      active = false;
    };
  }, [applyLayout]);

  const updateDraft = useCallback(
    (panel: 'navigation' | 'list', width: number): void => {
      applyLayout(resizePanel(currentLayout.current, panel, width));
    },
    [applyLayout],
  );

  const commitWidth = useCallback(
    (panel: 'navigation' | 'list', width: number): void => {
      persistLayout(resizePanel(currentLayout.current, panel, width));
    },
    [persistLayout],
  );

  const togglePanel = useCallback(
    (panel: 'navigation' | 'list'): void => {
      const current = currentLayout.current;
      const next =
        panel === 'navigation'
          ? { ...current, navigationVisible: !current.navigationVisible }
          : { ...current, listVisible: !current.listVisible };
      persistLayout(next);
    },
    [persistLayout],
  );

  const resetPanel = useCallback(
    (panel: 'navigation' | 'list'): void => {
      persistLayout(resetPanelWidth(currentLayout.current, panel));
    },
    [persistLayout],
  );

  return {
    layout,
    geometry: getLayoutGeometry(layout, viewportWidth),
    error,
    updateDraft,
    commitWidth,
    togglePanel,
    resetPanel,
  };
}
