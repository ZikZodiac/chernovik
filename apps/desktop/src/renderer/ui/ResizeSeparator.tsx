import { useEffect, useRef } from 'react';

import { clampPanelWidth, layoutLimits } from '../../shared/layout.js';

interface ResizeSeparatorProps {
  panel: 'navigation' | 'list';
  value: number;
  label: string;
  visible: boolean;
  onResize: (width: number) => void;
  onCommit: (width: number) => void;
  onReset: () => void;
  onResizeStart: () => void;
  onResizeEnd: () => void;
}

interface DragSession {
  pointerId: number;
  startX: number;
  startWidth: number;
  currentWidth: number;
}

export function ResizeSeparator({
  panel,
  value,
  label,
  visible,
  onResize,
  onCommit,
  onReset,
  onResizeStart,
  onResizeEnd,
}: ResizeSeparatorProps) {
  const limits = layoutLimits[panel];
  const separator = useRef<HTMLDivElement>(null);
  const drag = useRef<DragSession | null>(null);
  const currentWidth = useRef(value);
  const pendingKeyboardWidth = useRef<number | null>(null);
  const finishDragHandler = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!drag.current && pendingKeyboardWidth.current === null) {
      currentWidth.current = value;
    }
  }, [value]);

  const finishDrag = (): void => {
    const activeDrag = drag.current;
    if (!activeDrag) {
      return;
    }
    drag.current = null;
    if (activeDrag.currentWidth !== activeDrag.startWidth) {
      onCommit(activeDrag.currentWidth);
    }
    onResizeEnd();
    const element = separator.current;
    if (element?.hasPointerCapture(activeDrag.pointerId)) {
      element.releasePointerCapture(activeDrag.pointerId);
    }
  };
  finishDragHandler.current = finishDrag;

  useEffect(() => {
    const finishOnWindowBlur = (): void => finishDragHandler.current();
    window.addEventListener('blur', finishOnWindowBlur);
    return () => window.removeEventListener('blur', finishOnWindowBlur);
  }, []);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: currentWidth.current,
      currentWidth: currentWidth.current,
    };
    onResizeStart();
  };

  const moveDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    const activeDrag = drag.current;
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) {
      return;
    }
    const nextWidth = clampPanelWidth(
      panel,
      activeDrag.startWidth + event.clientX - activeDrag.startX,
    );
    activeDrag.currentWidth = nextWidth;
    currentWidth.current = nextWidth;
    onResize(nextWidth);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      pendingKeyboardWidth.current = null;
      const next = limits.default;
      currentWidth.current = next;
      onResize(next);
      onReset();
      return;
    }

    let nextWidth: number | undefined;
    const step = event.shiftKey ? 32 : 8;
    if (event.key === 'ArrowLeft') {
      nextWidth = currentWidth.current - step;
    } else if (event.key === 'ArrowRight') {
      nextWidth = currentWidth.current + step;
    } else if (event.key === 'Home') {
      nextWidth = limits.min;
    } else if (event.key === 'End') {
      nextWidth = limits.max;
    }
    if (nextWidth === undefined) {
      return;
    }

    event.preventDefault();
    const clampedWidth = clampPanelWidth(panel, nextWidth);
    currentWidth.current = clampedWidth;
    pendingKeyboardWidth.current = clampedWidth;
    onResize(clampedWidth);
  };

  const handleKeyUp = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (
      !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) ||
      pendingKeyboardWidth.current === null
    ) {
      return;
    }
    event.preventDefault();
    onCommit(pendingKeyboardWidth.current);
    pendingKeyboardWidth.current = null;
  };

  const resetWidth = (): void => {
    pendingKeyboardWidth.current = null;
    currentWidth.current = limits.default;
    onResize(limits.default);
    onReset();
  };

  return (
    <div
      ref={separator}
      aria-label={label}
      aria-hidden={!visible}
      aria-orientation="vertical"
      aria-valuemax={limits.max}
      aria-valuemin={limits.min}
      aria-valuenow={value}
      className="resize-separator"
      data-panel={panel}
      onDoubleClick={resetWidth}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onLostPointerCapture={finishDrag}
      onPointerCancel={finishDrag}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={finishDrag}
      role="separator"
      tabIndex={visible ? 0 : -1}
    />
  );
}
