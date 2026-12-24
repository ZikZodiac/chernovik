// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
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

import type { TagTreeNode } from '@chernovik/core';
import { strings } from '../src/shared/strings.js';
import {
  TagOperationDialogs,
  type TagDialogState,
} from '../src/renderer/ui/TagOperationDialogs.js';

afterEach(cleanup);

const originalShowModal = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'showModal',
);
const originalClose = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  'close',
);

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
});

afterAll(() => {
  restoreDescriptor('showModal', originalShowModal);
  restoreDescriptor('close', originalClose);
});

const tree: TagTreeNode[] = [
  {
    key: 'projects',
    displayName: 'Проекты',
    color: null,
    count: 0,
    children: [],
  },
  {
    key: 'work',
    displayName: 'Работа',
    color: null,
    count: 1,
    children: [
      {
        key: 'work/ideas',
        displayName: 'Работа/Идеи',
        color: null,
        count: 1,
        children: [],
      },
    ],
  },
];

function renderDialog(dialog: TagDialogState) {
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  const onSetTagColor = vi.fn();
  const result = render(
    <TagOperationDialogs
      dialog={dialog}
      onClose={onClose}
      onSetTagColor={onSetTagColor}
      onSubmit={onSubmit}
      tagTree={tree}
    />,
  );
  return { ...result, onClose, onSubmit, onSetTagColor };
}

describe('TagOperationDialogs', () => {
  it('validates a leaf rename with the shared core tag grammar', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      type: 'rename',
      key: 'work/ideas',
      displayName: 'Работа/Идеи',
    });

    const nameInput = screen.getByLabelText(strings.tagNameLabel);
    await user.clear(nameInput);
    await user.type(nameInput, 'заметки');
    await user.click(screen.getByRole('button', { name: strings.confirm }));

    expect(onSubmit).toHaveBeenCalledWith({
      type: 'rename',
      from: 'work/ideas',
      to: 'Работа/заметки',
    });
  });

  it('shows deletion preview counts and requires explicit confirmation', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      type: 'delete',
      key: 'work',
      preview: {
        affectedNoteCount: 2,
        skippedCount: 0,
        collision: false,
        descendantCount: 1,
      },
    });

    expect(
      screen.getByText(strings.tagDeleteDescription('Работа', 2, 1)),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: strings.tagDelete }));
    expect(onSubmit).toHaveBeenCalledWith(
      { type: 'delete', tag: 'work' },
      true,
    );
  });

  it('applies a canonical palette color immediately', async () => {
    const user = userEvent.setup();
    const { onSetTagColor } = renderDialog({
      type: 'color',
      key: 'work',
      color: null,
    });

    await user.click(
      screen.getByRole('button', { name: strings.tagPalette.red }),
    );

    expect(onSetTagColor).toHaveBeenCalledWith('work', '#E55353');
  });

  it('preserves the selected parent display name when moving a tag', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderDialog({
      type: 'move',
      key: 'work',
      displayName: 'Работа',
    });

    await user.selectOptions(
      screen.getByLabelText(strings.tagParentLabel),
      'Проекты',
    );
    await user.click(screen.getByRole('button', { name: strings.confirm }));

    expect(onSubmit).toHaveBeenCalledWith({
      type: 'move',
      from: 'Работа',
      newParent: 'Проекты',
    });
  });
});

function restoreDescriptor(
  name: 'showModal' | 'close',
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor) {
    Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
  } else {
    Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
}
