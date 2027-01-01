import {
  cloneElement,
  useEffect,
  useId,
  useRef,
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
  const describedBy = [children.props['aria-describedby'], id]
    .filter(Boolean)
    .join(' ');

  const close = (): void => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const tooltip = wrapper.current?.querySelector<HTMLElement>(
      '.kit-tooltip-surface',
    );
    if (tooltip?.matches(':popover-open')) {
      tooltip.hidePopover();
    }
  };

  const open = (): void => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const tooltip = wrapper.current?.querySelector<HTMLElement>(
      '.kit-tooltip-surface',
    );
    if (tooltip && !tooltip.matches(':popover-open')) {
      tooltip.showPopover();
    }
  };

  const scheduleOpen = (): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(open, 500);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);
  const tooltipIsOpen = (): boolean =>
    wrapper.current
      ?.querySelector<HTMLElement>('.kit-tooltip-surface')
      ?.matches(':popover-open') ?? false;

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
        if (event.key === 'Escape' && tooltipIsOpen()) {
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
        popover="manual"
        role="tooltip"
      >
        {label}
      </span>
    </span>
  );
}
