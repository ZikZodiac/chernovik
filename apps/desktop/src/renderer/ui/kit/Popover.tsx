import { useId, useRef, useState, type ReactNode } from 'react';

import { Button } from './Button.js';
import { useAnchorStyle } from './anchor.js';

interface PopoverProps {
  label: string;
  triggerLabel: string;
  children: ReactNode;
}

export function Popover({ children, label, triggerLabel }: PopoverProps) {
  const id = useId();
  const anchorStyle = useAnchorStyle();
  const trigger = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const close = (restoreFocus: boolean): void => {
    if (open) {
      surface.current?.hidePopover();
    }
    setOpen(false);
    if (restoreFocus) {
      trigger.current?.focus();
    }
  };

  return (
    <span
      className="kit-popover-anchor"
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          close(true);
        }
      }}
      style={anchorStyle}
    >
      <Button
        aria-controls={id}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          if (!open) {
            surface.current?.showPopover();
            setOpen(true);
          }
        }}
        ref={trigger}
        variant="secondary"
      >
        {triggerLabel}
      </Button>
      <div
        aria-label={label}
        className="kit-popover-surface"
        id={id}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            close(true);
          }
        }}
        onToggle={(event) => setOpen(event.newState === 'open')}
        popover="auto"
        ref={surface}
        role="dialog"
      >
        {children}
      </div>
    </span>
  );
}
