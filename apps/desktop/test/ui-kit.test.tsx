// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Plus, Search } from 'lucide-react';

import { strings } from '../src/shared/strings.js';
import {
  Button,
  Chip,
  Dialog,
  IconButton,
  Input,
  ListItem,
  Menu,
  Popover,
  ToastProvider,
  Tooltip,
  useToast,
} from '../src/renderer/ui/kit/index.js';

const originalShowPopover = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'showPopover',
);
const originalHidePopover = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'hidePopover',
);
const originalMatches = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'matches',
);
const originalShowModal = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'showModal',
);
const originalClose = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'close',
);

beforeAll(() => {
  const nativeMatches = HTMLElement.prototype.matches;
  Object.defineProperty(HTMLElement.prototype, 'matches', {
    configurable: true,
    value(this: HTMLElement, selector: string) {
      if (selector === ':popover-open') {
        return this.hasAttribute('data-test-open');
      }
      return nativeMatches.call(this, selector);
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'showPopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.setAttribute('data-test-open', '');
      this.removeAttribute('popover');
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.removeAttribute('data-test-open');
      this.setAttribute('popover', 'auto');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

afterAll(() => {
  restoreDescriptor(HTMLElement.prototype, 'showPopover', originalShowPopover);
  restoreDescriptor(HTMLElement.prototype, 'hidePopover', originalHidePopover);
  restoreDescriptor(HTMLElement.prototype, 'matches', originalMatches);
  restoreDescriptor(
    HTMLDialogElement.prototype,
    'showModal',
    originalShowModal,
  );
  restoreDescriptor(HTMLDialogElement.prototype, 'close', originalClose);
});

describe('desktop UI kit', () => {
  it('renders Button variants and exposes loading and disabled states', () => {
    render(
      <>
        <Button>Основное</Button>
        <Button loading>Загрузка</Button>
        <Button disabled>Недоступно</Button>
      </>,
    );

    expect(
      (screen.getByRole('button', { name: 'Основное' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(
      (screen.getByRole('button', { name: 'Загрузка' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'Загрузка' })
        .getAttribute('aria-busy'),
    ).toBe('true');
    expect(
      (screen.getByRole('button', { name: 'Недоступно' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('uses the required label for IconButton access and tooltip text', () => {
    render(<IconButton icon={Plus} label="Создать заметку" />);

    const button = screen.getByRole('button', { name: 'Создать заметку' });
    expect(button.getAttribute('aria-label')).toBe('Создать заметку');
    expect(button.getAttribute('title')).toBe('Создать заметку');
  });

  it('labels Input errors and clears a value through its icon button', async () => {
    const user = userEvent.setup();
    const onClear = vi.fn();
    render(
      <Input
        aria-label="Название"
        errorMessage="Нужно ввести название."
        icon={Search}
        onChange={() => undefined}
        onClear={onClear}
        value="Черновик"
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Название' });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(
      screen.getByRole('alert').id,
    );
    await user.click(screen.getByRole('button', { name: strings.clearInput }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it('exposes the disabled Input state to its visual container', () => {
    render(<Input aria-label="Неактивное поле" disabled />);

    const input = screen.getByRole('textbox', { name: 'Неактивное поле' });
    expect((input as HTMLInputElement).disabled).toBe(true);
    expect(input.parentElement?.getAttribute('data-disabled')).toBe('true');
  });

  it('opens Tooltip immediately on focus and closes on Escape', () => {
    render(
      <Tooltip label="Сохранить заметку">
        <button type="button">Сохранить</button>
      </Tooltip>,
    );
    const trigger = screen.getByRole('button', { name: 'Сохранить' });
    fireEvent.focus(trigger);

    const tooltip = document.querySelector('[role="tooltip"]');
    if (!tooltip) {
      throw new Error('The Tooltip element was not rendered.');
    }
    expect(trigger.getAttribute('aria-describedby')).toContain(tooltip.id);
    expect(tooltip.hasAttribute('data-test-open')).toBe(true);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(tooltip.hasAttribute('data-test-open')).toBe(false);
  });

  it('waits 500 ms before showing Tooltip on hover', async () => {
    vi.useFakeTimers();
    render(
      <Tooltip label="Подсказка">
        <button type="button">Действие</button>
      </Tooltip>,
    );
    const trigger = screen.getByRole('button', { name: 'Действие' });
    const anchor = trigger.parentElement;
    const tooltip = document.querySelector('[role="tooltip"]');
    if (!anchor || !tooltip) {
      throw new Error('Tooltip elements were not rendered.');
    }

    fireEvent.mouseEnter(anchor);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(499);
    });
    expect(tooltip.hasAttribute('data-test-open')).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(tooltip.hasAttribute('data-test-open')).toBe(true);
    fireEvent.mouseLeave(anchor);
    expect(tooltip.hasAttribute('data-test-open')).toBe(false);
  });

  it('supports Menu navigation, typeahead, selection, and focus restoration', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Menu
        label="Действия"
        items={[
          { id: 'open', label: 'Открыть' },
          { id: 'separator', separator: true },
          { id: 'disabled', label: 'Недоступно', disabled: true },
          { id: 'save', label: 'Сохранить', checked: true },
        ]}
        onSelect={onSelect}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Действия' });
    await user.click(trigger);
    const menu = screen.getByRole('menu', { hidden: true });
    const openItem = screen.getByRole('menuitem', {
      name: 'Открыть',
      hidden: true,
    });
    expect(document.activeElement).toBe(openItem);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(
      screen.getByRole('menuitemcheckbox', {
        name: 'Сохранить',
        hidden: true,
      }),
    );
    await user.keyboard('о');
    expect(document.activeElement).toBe(openItem);
    await user.keyboard('{End}{Enter}');
    expect(onSelect).toHaveBeenCalledWith('save');
    expect(document.activeElement).toBe(trigger);
    expect(menu.hasAttribute('data-test-open')).toBe(false);
    await user.click(trigger);
    await user.keyboard('{Home} ');
    expect(onSelect).toHaveBeenNthCalledWith(2, 'open');
    expect(document.activeElement).toBe(trigger);
  });

  it('does not let deferred initial focus override menu navigation', async () => {
    const user = userEvent.setup();
    const pendingFrames: FrameRequestCallback[] = [];
    const requestAnimationFrame = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        pendingFrames.push(callback);
        return pendingFrames.length;
      });
    const focusEvents: { index: string; open: boolean }[] = [];

    try {
      render(
        <Menu
          label="Действия"
          items={[
            { id: 'open', label: 'Открыть' },
            { id: 'save', label: 'Сохранить' },
          ]}
          onSelect={() => undefined}
        />,
      );
      const trigger = screen.getByRole('button', { name: 'Действия' });
      const menu = screen.getByRole('menu', { hidden: true });
      menu.addEventListener('focusin', (event) => {
        const target = event.target;
        if (target instanceof HTMLButtonElement) {
          focusEvents.push({
            index: target.dataset.menuIndex ?? '',
            open: menu.hasAttribute('data-test-open'),
          });
        }
      });

      await user.click(trigger);
      const firstItem = screen.getByRole('menuitem', {
        name: 'Открыть',
        hidden: true,
      });
      expect(menu.hasAttribute('data-test-open')).toBe(true);
      expect(document.activeElement).toBe(firstItem);

      await user.keyboard('{ArrowDown}');
      const secondItem = screen.getByRole('menuitem', {
        name: 'Сохранить',
        hidden: true,
      });
      expect(document.activeElement).toBe(secondItem);

      while (pendingFrames.length > 0) {
        pendingFrames.shift()?.(0);
      }

      expect(focusEvents).toEqual([
        { index: '0', open: true },
        { index: '1', open: true },
      ]);
      expect(document.activeElement).toBe(secondItem);
    } finally {
      requestAnimationFrame.mockRestore();
    }
  });

  it('closes Popover on Escape and restores focus to its trigger', async () => {
    const user = userEvent.setup();
    render(
      <Popover label="Дополнительные сведения" triggerLabel="Подробнее">
        <p>Сведения</p>
      </Popover>,
    );
    const trigger = screen.getByRole('button', { name: 'Подробнее' });
    await user.click(trigger);
    const popover = screen.getByRole('dialog', { hidden: true });
    expect(popover.hasAttribute('data-test-open')).toBe(true);
    fireEvent.keyDown(popover, { key: 'Escape' });
    expect(popover.hasAttribute('data-test-open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('makes Dialog modal, describes it, closes on Escape, and restores focus', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <Dialog
        cancelLabel="Отмена"
        confirmLabel="Удалить"
        description="Удалить выбранную заметку?"
        onConfirm={onConfirm}
        title="Подтвердите удаление"
        triggerLabel="Удалить заметку"
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Удалить заметку' });
    await user.click(trigger);
    const dialog = screen.getByRole('dialog', {
      name: 'Подтвердите удаление',
    }) as HTMLDialogElement;
    expect(dialog.getAttribute('aria-describedby')).toBe(
      screen.getByText('Удалить выбранную заметку?').id,
    );
    expect(dialog.open).toBe(true);
    expect(document.documentElement.style.overflow).toBe('hidden');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(dialog.open).toBe(false);
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.activeElement).toBe(trigger);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('ignores a stale close event after a controlled Dialog is reopened', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <Dialog
        cancelLabel="Отмена"
        description="Сохранить изменения?"
        onConfirm={vi.fn()}
        onOpenChange={onOpenChange}
        open
        showTrigger={false}
        title="Сохранить"
        triggerLabel="Сохранить"
        confirmLabel="Сохранить"
      />,
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Сохранить',
    }) as HTMLDialogElement;
    let dispatchClose: (() => void) | undefined;
    vi.spyOn(dialog, 'close').mockImplementation(() => {
      dialog.open = false;
      dispatchClose = () => dialog.dispatchEvent(new Event('close'));
    });

    await user.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    rerender(
      <Dialog
        cancelLabel="Отмена"
        description="Сохранить изменения?"
        onConfirm={vi.fn()}
        onOpenChange={onOpenChange}
        open={false}
        showTrigger={false}
        title="Сохранить"
        triggerLabel="Сохранить"
        confirmLabel="Сохранить"
      />,
    );
    rerender(
      <Dialog
        cancelLabel="Отмена"
        description="Сохранить изменения?"
        onConfirm={vi.fn()}
        onOpenChange={onOpenChange}
        open
        showTrigger={false}
        title="Сохранить"
        triggerLabel="Сохранить"
        confirmLabel="Сохранить"
      />,
    );
    act(() => dispatchClose?.());

    expect(dialog.open).toBe(true);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(document.documentElement.style.overflow).toBe('hidden');
  });

  it('renders selected and removable Chips without nesting controls', async () => {
    const user = userEvent.setup();
    const onSelectedChange = vi.fn();
    const onRemove = vi.fn();
    render(
      <Chip
        label="Работа"
        onRemove={onRemove}
        onSelectedChange={onSelectedChange}
        selected
      />,
    );
    const chip = screen.getByRole('button', { name: 'Работа' });
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    await user.click(chip);
    await user.click(screen.getByRole('button', { name: 'Удалить Работа' }));
    expect(onSelectedChange).toHaveBeenCalledWith(false);
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('exposes ListItem selection and pinned state without relying on color', () => {
    render(
      <ListItem
        description="Описание заметки."
        onSelect={() => undefined}
        pinned
        secondaryText="Изменено сегодня"
        selected
        title="План проекта"
      />,
    );

    expect(
      screen
        .getByRole('button', { name: /План проекта/ })
        .getAttribute('aria-current'),
    ).toBe('true');
    expect(screen.getByLabelText(strings.pinnedNote).isConnected).toBe(true);
    expect(screen.getByText('Описание заметки.').isConnected).toBe(true);
  });

  it('limits Toasts to three, supports alert roles, and pauses its timer', async () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastTestActions />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Показать очередь' }));
    expect(screen.getAllByRole('status')).toHaveLength(2);
    expect(screen.queryByText('Уведомление 1')).toBeNull();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Ошибка');
    fireEvent.click(
      within(alert).getByRole('button', {
        name: strings.dismissNotification,
      }),
    );
    expect(alert.isConnected).toBe(false);

    const toast = screen.getByText('Уведомление 2').closest('[role="status"]');
    if (!toast) {
      throw new Error('A status Toast was not rendered.');
    }
    const dismissButton = within(toast).getByRole('button', {
      name: strings.dismissNotification,
    });
    fireEvent.mouseEnter(toast);
    fireEvent.focus(dismissButton);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(toast.isConnected).toBe(true);

    fireEvent.mouseLeave(toast);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(toast.isConnected).toBe(true);
    fireEvent.blur(dismissButton, { relatedTarget: document.body });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4999);
    });
    expect(toast.isConnected).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(toast.isConnected).toBe(false);
  });

  it('invokes an optional Toast action and dismisses its notification', () => {
    const onUndo = vi.fn();
    render(
      <ToastProvider>
        <ToastActionTest onUndo={onUndo} />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Показать отмену' }));
    const toast = screen.getByRole('status');
    fireEvent.click(within(toast).getByRole('button', { name: 'Отменить' }));

    expect(onUndo).toHaveBeenCalledOnce();
    expect(toast.isConnected).toBe(false);
  });
});

function ToastTestActions() {
  const { showToast } = useToast();
  return (
    <>
      <button
        onClick={() => {
          for (let index = 1; index <= 3; index += 1) {
            showToast(`Уведомление ${index}`);
          }
          showToast('Ошибка', 'alert');
        }}
        type="button"
      >
        Показать очередь
      </button>
    </>
  );
}

function ToastActionTest({ onUndo }: { onUndo: () => void }) {
  const { showToast } = useToast();
  return (
    <button
      onClick={() =>
        showToast('Заметка в корзине', 'status', {
          label: 'Отменить',
          onClick: onUndo,
        })
      }
      type="button"
    >
      Показать отмену
    </button>
  );
}

function restoreDescriptor(
  prototype: object,
  name: string,
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor) {
    Object.defineProperty(prototype, name, descriptor);
  } else {
    Reflect.deleteProperty(prototype, name);
  }
}
