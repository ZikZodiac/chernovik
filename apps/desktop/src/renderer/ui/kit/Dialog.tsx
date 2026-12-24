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
  open?: boolean;
  showTrigger?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Dialog({
  cancelLabel,
  confirmLabel,
  description,
  onConfirm,
  title,
  triggerLabel,
  open,
  showTrigger = true,
  onOpenChange,
}: DialogProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const previousOverflow = useRef('');
  const closeNotificationPending = useRef(false);

  const restoreScroll = (): void => {
    document.documentElement.style.overflow = previousOverflow.current;
  };

  useEffect(
    () => () => {
      if (dialog.current?.open) {
        closeNotificationPending.current = true;
        dialog.current.close();
      }
      restoreScroll();
    },
    [],
  );

  useEffect(() => {
    if (open === undefined || !dialog.current) {
      return;
    }
    if (open && !dialog.current.open) {
      previousOverflow.current = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      dialog.current.showModal();
    } else if (!open && dialog.current.open) {
      closeNotificationPending.current = true;
      dialog.current.close();
    }
  }, [open]);

  return (
    <>
      {showTrigger ? (
        <Button
          onClick={() => {
            if (dialog.current && !dialog.current.open) {
              previousOverflow.current =
                document.documentElement.style.overflow;
              document.documentElement.style.overflow = 'hidden';
              dialog.current.showModal();
            }
          }}
          ref={trigger}
          variant="secondary"
        >
          {triggerLabel}
        </Button>
      ) : null}
      <dialog
        aria-describedby={`${id}-description`}
        aria-labelledby={`${id}-title`}
        className="kit-dialog"
        onCancel={(event) => {
          event.preventDefault();
          if (dialog.current?.open) {
            closeNotificationPending.current = true;
            dialog.current.close();
            onOpenChange?.(false);
          }
        }}
        onClose={() => {
          if (dialog.current?.open) {
            closeNotificationPending.current = false;
            return;
          }
          restoreScroll();
          if (showTrigger) {
            trigger.current?.focus();
          }
          if (closeNotificationPending.current) {
            closeNotificationPending.current = false;
          } else {
            onOpenChange?.(false);
          }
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
          <Button
            onClick={() => {
              if (dialog.current?.open) {
                closeNotificationPending.current = true;
                dialog.current.close();
                onOpenChange?.(false);
              }
            }}
            variant="secondary"
          >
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
