import { useEffect, useId, useRef } from 'react';

import { strings } from '../../../shared/strings.js';
import { Button } from './Button.js';

interface DialogProps {
  triggerLabel: string;
  title: string;
  description: string;
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
}

export function Dialog({
  cancelLabel,
  confirmLabel,
  description,
  onConfirm,
  title,
  triggerLabel,
}: DialogProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const previousOverflow = useRef('');

  const restoreScroll = (): void => {
    document.documentElement.style.overflow = previousOverflow.current;
  };

  useEffect(
    () => () => {
      if (dialog.current?.open) {
        dialog.current.close();
      }
      restoreScroll();
    },
    [],
  );

  return (
    <>
      <Button
        onClick={() => {
          if (dialog.current && !dialog.current.open) {
            previousOverflow.current = document.documentElement.style.overflow;
            document.documentElement.style.overflow = 'hidden';
            dialog.current.showModal();
          }
        }}
        ref={trigger}
        variant="secondary"
      >
        {triggerLabel}
      </Button>
      <dialog
        aria-describedby={`${id}-description`}
        aria-labelledby={`${id}-title`}
        className="kit-dialog"
        onCancel={(event) => {
          event.preventDefault();
          dialog.current?.close();
        }}
        onClose={() => {
          restoreScroll();
          trigger.current?.focus();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            dialog.current?.close();
          }
        }}
        ref={dialog}
      >
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-description`}>{description}</p>
        <div className="kit-dialog-actions">
          <Button onClick={() => dialog.current?.close()} variant="secondary">
            {cancelLabel || strings.cancel}
          </Button>
          <Button
            onClick={() => {
              onConfirm();
              dialog.current?.close();
            }}
          >
            {confirmLabel || strings.confirm}
          </Button>
        </div>
      </dialog>
    </>
  );
}
