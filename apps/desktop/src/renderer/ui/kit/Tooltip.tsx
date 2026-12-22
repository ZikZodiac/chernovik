import {
  cloneElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
} from 'react';

import { useAnchorStyle } from './anchor.js';

interface TooltipProps {
  label: string;
  children: ReactElement<{ 'aria-describedby'?: string }>;
}

export function Tooltip({ children, label }: TooltipProps) {
  const id = useId();
  const anchorStyle = useAnchorStyle();
  const wrapper = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const describedBy = [children.props['aria-describedby'], id]
    .filter(Boolean)
    .join(' ');

  const close = (): void => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const tooltip = wrapper.current?.querySelector<HTMLElement>(
      '.kit-tooltip-surface',
    );
    if (tooltip && visible) {
      tooltip.hidePopover();
    }
    setVisible(false);
  };

  const open = (): void => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const tooltip = wrapper.current?.querySelector<HTMLElement>(
      '.kit-tooltip-surface',
    );
    if (tooltip && !visible) {
      tooltip.showPopover();
    }
    setVisible(true);
  };

  const scheduleOpen = (): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(open, 500);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <span
      className="kit-tooltip-anchor"
      onBlurCapture={(event) => {
        const nextTarget = event.relatedTarget;
        if (
          !(nextTarget instanceof Node) ||
          !event.currentTarget.contains(nextTarget)
        ) {
          close();
        }
      }}
      onFocusCapture={open}
      onKeyDownCapture={(event) => {
        if (event.key === 'Escape' && visible) {
          event.preventDefault();
          close();
        }
      }}
      onMouseEnter={scheduleOpen}
      onMouseLeave={close}
      ref={wrapper}
      style={anchorStyle}
    >
      {cloneElement(children, { 'aria-describedby': describedBy })}
      <span
        className="kit-tooltip-surface"
        id={id}
        onToggle={(event) => setVisible(event.newState === 'open')}
        popover="manual"
        role="tooltip"
      >
        {label}
      </span>
    </span>
  );
}
