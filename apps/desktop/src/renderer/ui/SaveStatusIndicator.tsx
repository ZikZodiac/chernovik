import { AlertTriangle, Check, RotateCw } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { strings } from '../../shared/strings.js';
import { Icon } from './Icon.js';
import { Button } from './kit/Button.js';
import { Tooltip } from './kit/Tooltip.js';
import type { NoteSaveStatusStore } from './save-status.js';

interface SaveStatusIndicatorProps {
  store: NoteSaveStatusStore;
  visible: boolean;
  onRetry: () => Promise<void>;
}

export function SaveStatusIndicator({
  onRetry,
  store,
  visible,
}: SaveStatusIndicatorProps) {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const [shownStatus, setShownStatus] = useState(snapshot.status);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (snapshot.status === 'saved') {
      setShownStatus('saved');
      setFading(false);
    } else if (snapshot.status === 'idle' && shownStatus === 'saved') {
      setFading(true);
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        setShownStatus('idle');
        setFading(false);
      }
    } else {
      setShownStatus(snapshot.status);
      setFading(false);
    }
  }, [shownStatus, snapshot.status]);

  if (!visible || shownStatus === 'idle') {
    return null;
  }

  if (shownStatus === 'error') {
    const label = strings.noteSaveErrorLabel(
      snapshot.pendingUpdates,
      snapshot.requiresAction,
    );
    const description = strings.noteSaveErrorTooltip(snapshot.requiresAction);
    return (
      <Tooltip label={description}>
        <span
          aria-description={description}
          aria-label={label}
          className="save-status save-status--error"
          role="alert"
          tabIndex={0}
        >
          <span aria-hidden="true" className="save-status-warning-icon">
            <Icon icon={AlertTriangle} />
          </span>
          <span className="save-status-error-label">
            {strings.noteSaveErrorShort}
          </span>
          <Button
            aria-label={strings.noteSaveRetry}
            className="save-status-retry"
            onClick={() => void onRetry().catch(() => undefined)}
            size="sm"
            variant="secondary"
          >
            <span className="save-status-retry-label">
              {strings.noteSaveRetry}
            </span>
            <Icon
              className="save-status-retry-icon"
              icon={RotateCw}
              size="small"
            />
          </Button>
        </span>
      </Tooltip>
    );
  }

  const saved = shownStatus === 'saved';
  return (
    <span
      aria-live="polite"
      className={`save-status${saved ? ' save-status--saved' : ' save-status--saving'}${fading ? ' is-fading' : ''}`}
      onAnimationEnd={() => {
        if (fading) {
          setShownStatus('idle');
          setFading(false);
        }
      }}
      role="status"
    >
      {saved ? <Icon icon={Check} /> : <span className="kit-spinner" />}
      <span>{saved ? strings.noteSaved : strings.noteSaving}</span>
    </span>
  );
}
