import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Check, ChevronDown, type LucideIcon } from 'lucide-react';

import { Icon } from '../Icon.js';
import { Button } from './Button.js';
import { useAnchorStyle } from './anchor.js';

export type MenuItem =
  | { id: string; label: string; disabled?: boolean; checked?: never }
  | { id: string; label: string; disabled?: boolean; checked: boolean }
  | { id: string; separator: true };

interface MenuProps {
  label: string;
  items: readonly MenuItem[];
  onSelect: (id: string) => void;
  className?: string;
  disabled?: boolean;
  triggerTabIndex?: number;
  onClose?: () => void;
  triggerIcon?: LucideIcon;
  showTrigger?: boolean;
}

export interface MenuHandle {
  open: () => void;
}

export const Menu = forwardRef<MenuHandle, MenuProps>(function Menu(
  {
    className,
    disabled = false,
    items,
    label,
    onClose,
    onSelect,
    triggerTabIndex,
    triggerIcon,
    showTrigger = true,
  },
  ref,
) {
  const anchorStyle = useAnchorStyle();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  const searchText = useRef('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const enabledIndexes = items.flatMap((item, index) =>
    'separator' in item || item.disabled ? [] : [index],
  );

  const focusItem = (index: number): void => {
    const normalizedIndex =
      ((index % items.length) + items.length) % items.length;
    setActiveIndex(normalizedIndex);
    menu.current
      ?.querySelector<HTMLButtonElement>(
        `[data-menu-index="${normalizedIndex}"]`,
      )
      ?.focus();
  };

  const close = (restoreFocus: boolean): void => {
    window.clearTimeout(searchTimer.current);
    searchTimer.current = undefined;
    searchText.current = '';
    if (open) {
      menu.current?.hidePopover();
    }
    setOpen(false);
    if (restoreFocus) {
      trigger.current?.focus();
      onClose?.();
    }
  };

  const show = useCallback((): void => {
    if (open || !menu.current) {
      return;
    }
    menu.current.showPopover();
    setOpen(true);
    const firstIndex = enabledIndexes[0];
    if (firstIndex !== undefined) {
      focusItem(firstIndex);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          menu.current
            ?.querySelector<HTMLButtonElement>(
              `[data-menu-index="${firstIndex}"]`,
            )
            ?.focus();
        });
      });
    }
  }, [enabledIndexes, open]);

  useImperativeHandle(ref, () => ({ open: show }), [show]);

  const moveActive = (direction: number): void => {
    if (enabledIndexes.length === 0) {
      return;
    }
    const currentPosition = enabledIndexes.indexOf(activeIndex);
    const nextPosition =
      currentPosition < 0
        ? direction > 0
          ? 0
          : enabledIndexes.length - 1
        : (currentPosition + direction + enabledIndexes.length) %
          enabledIndexes.length;
    const nextIndex = enabledIndexes[nextPosition];
    if (nextIndex !== undefined) {
      focusItem(nextIndex);
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      const firstIndex = enabledIndexes[0];
      if (firstIndex !== undefined) {
        focusItem(firstIndex);
      }
    } else if (event.key === 'End') {
      event.preventDefault();
      const lastIndex = enabledIndexes.at(-1);
      if (lastIndex !== undefined) {
        focusItem(lastIndex);
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      menu.current
        ?.querySelector<HTMLButtonElement>(`[data-menu-index="${activeIndex}"]`)
        ?.click();
    } else if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const query = `${searchText.current}${event.key}`.toLocaleLowerCase('ru');
      searchText.current = query;
      window.clearTimeout(searchTimer.current);
      searchTimer.current = window.setTimeout(() => {
        searchText.current = '';
      }, 700);
      const currentPosition = enabledIndexes.indexOf(activeIndex);
      const orderedIndexes = [
        ...enabledIndexes.slice(currentPosition + 1),
        ...enabledIndexes.slice(0, currentPosition + 1),
      ];
      const match = orderedIndexes.find((index) => {
        const item = items[index];
        return (
          item &&
          !('separator' in item) &&
          item.label.toLocaleLowerCase('ru').startsWith(query)
        );
      });
      if (match !== undefined) {
        event.preventDefault();
        focusItem(match);
      }
    }
  };

  return (
    <span
      className={`kit-menu-anchor${className ? ` ${className}` : ''}`}
      style={anchorStyle}
    >
      {showTrigger ? (
        <Button
          aria-expanded={open}
          aria-haspopup="menu"
          disabled={disabled}
          onClick={() => (open ? close(false) : show())}
          ref={trigger}
          tabIndex={triggerTabIndex}
          variant="secondary"
          aria-label={label}
          className={triggerIcon ? 'kit-menu-icon-trigger' : undefined}
        >
          {triggerIcon ? (
            <Icon icon={triggerIcon} />
          ) : (
            <>
              {label}
              <Icon icon={ChevronDown} size="small" />
            </>
          )}
        </Button>
      ) : null}
      <div
        aria-label={label}
        className="kit-menu-surface"
        onKeyDown={handleMenuKeyDown}
        onToggle={(event) => setOpen(event.newState === 'open')}
        popover="auto"
        ref={menu}
        role="menu"
      >
        {items.map((item, index) =>
          'separator' in item ? (
            <hr className="kit-menu-separator" key={item.id} role="separator" />
          ) : (
            <button
              aria-checked={'checked' in item ? item.checked : undefined}
              aria-disabled={item.disabled || undefined}
              className="kit-menu-item"
              data-menu-index={index}
              disabled={item.disabled}
              key={item.id}
              onClick={() => {
                onSelect(item.id);
                close(true);
              }}
              role={'checked' in item ? 'menuitemcheckbox' : 'menuitem'}
              tabIndex={activeIndex === index ? 0 : -1}
              type="button"
            >
              {'checked' in item ? (
                item.checked ? (
                  <Icon icon={Check} size="small" />
                ) : (
                  <span aria-hidden="true" className="kit-menu-check-slot" />
                )
              ) : null}
              {item.label}
            </button>
          ),
        )}
      </div>
    </span>
  );
});
