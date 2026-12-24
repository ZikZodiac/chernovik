import { AlertTriangle, Check } from 'lucide-react';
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
    return (
      <div
        aria-label={label}
        className="save-status save-status--error"
        role="alert"
      >
        <Tooltip label={strings.noteSaveErrorTooltip}>
          <span aria-label={strings.noteSaveErrorTooltip} tabIndex={0}>
            <Icon icon={AlertTriangle} />
          </span>
        </Tooltip>
        <span>{strings.noteSaveError}</span>
        {snapshot.requiresAction ? (
          <span className="save-status-action-required">
            {strings.noteSaveActionRequired}
          </span>
        ) : null}
        <Button
          onClick={() => void onRetry().catch(() => undefined)}
          size="sm"
          variant="secondary"
        >
          {strings.noteSaveRetry}
        </Button>
      </div>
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
