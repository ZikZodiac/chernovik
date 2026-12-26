// @vitest-environment jsdom

import {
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

import type { TagTreeNode } from '@chernovik/core';
import type {
  DesktopNavigationCounts,
  NavigationSettings,
} from '../src/shared/ipc.js';
import { strings } from '../src/shared/strings.js';
import { NavigationPanel } from '../src/renderer/ui/NavigationPanel.js';

afterEach(cleanup);

const originalShowPopover = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'showPopover',
);
const originalHidePopover = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'hidePopover',
);

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'showPopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.removeAttribute('popover');
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'hidePopover', {
    configurable: true,
    value(this: HTMLElement) {
      this.setAttribute('popover', 'manual');
    },
  });
});

afterAll(() => {
  restoreDescriptor('showPopover', originalShowPopover);
  restoreDescriptor('hidePopover', originalHidePopover);
});

const counts: DesktopNavigationCounts = {
  all: 12,
  untagged: 2,
  tasks: 5,
  today: 1,
  pinned: 1,
  archive: 0,
  trash: 2,
};

const tags: TagTreeNode[] = [
  {
    key: 'work',
    displayName: 'Работа',
    color: null,
    count: 2,
    children: [
      {
        key: 'work/project',
        displayName: 'Работа/Проект',
        color: null,
        count: 1,
        children: [],
      },
    ],
  },
];

const navigation: NavigationSettings = {
  selected: 'tasks',
  notesGroupExpanded: true,
  expandedTags: [],
};

function renderPanel(
  overrides: {
    state?: NavigationSettings;
    dataCounts?: DesktopNavigationCounts | null;
    pending?: boolean;
    tagNodes?: TagTreeNode[];
  } = {},
) {
  const onSelect = vi.fn();
  const onToggleNotesGroup = vi.fn();
  const onToggleTag = vi.fn();
  const onTagAction = vi.fn();
  const result = render(
    <NavigationPanel
      appInfo={null}
      counts={
        overrides.dataCounts === undefined ? counts : overrides.dataCounts
      }
      derivedMetadataPending={overrides.pending ?? false}
      navigation={overrides.state ?? navigation}
      onSelect={onSelect}
      onToggleNotesGroup={onToggleNotesGroup}
      onToggleTag={onToggleTag}
      onTagAction={onTagAction}
      tagTree={overrides.tagNodes ?? tags}
      tagTreeLoaded
    />,
  );
  return { ...result, onSelect, onToggleNotesGroup, onToggleTag, onTagAction };
}

describe('NavigationPanel', () => {
  it('renders the fixed items and real tag counts', () => {
    const { container } = renderPanel();

    expect(
      screen.getByRole('treeitem', { name: 'Заметки, 12 заметок' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('treeitem', { name: 'Без тегов, 2 заметки' }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('treeitem', { name: 'Задачи, 5 заметок, выбрано' })
        .getAttribute('aria-selected'),
    ).toBe('true');
    expect(
      screen.getByRole('treeitem', { name: 'Сегодня, 1 заметка' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('treeitem', { name: 'Закреплённые, 1 заметка' }),
    ).toBeTruthy();
    expect(screen.getByRole('treeitem', { name: 'Архив' })).toBeTruthy();
    expect(
      screen.getByRole('treeitem', { name: 'Корзина, 2 заметки' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('treeitem', { name: 'Работа, 2 заметки' }),
    ).toBeTruthy();
    const tagRoot = screen.getByRole('treeitem', { name: 'Работа, 2 заметки' });
    expect(tagRoot.getAttribute('aria-level')).toBe('1');
    expect(tagRoot.getAttribute('aria-setsize')).toBe('4');
    expect(tagRoot.getAttribute('aria-posinset')).toBe('4');
    expect(
      screen.getAllByRole('treeitem', {
        name: /Заметки|Без тегов|Задачи|Сегодня|Закреплённые|Архив|Корзина|Работа/u,
      }),
    ).toHaveLength(8);
    expect(
      container.querySelectorAll('[role="treeitem"][tabindex="0"]'),
    ).toHaveLength(1);
  });

  it('selects all notes from the group row but not from its disclosure button', async () => {
    const user = userEvent.setup();
    const { onSelect, onToggleNotesGroup } = renderPanel();
    const group = screen.getByRole('treeitem', { name: 'Заметки, 12 заметок' });

    await user.click(
      within(group).getByText('Заметки', { selector: '.navigation-row-label' }),
    );
    expect(onSelect).toHaveBeenCalledWith('all');

    onSelect.mockClear();
    await user.click(
      screen.getByRole('button', {
        name: strings.navigationToggleGroup,
      }),
    );
    expect(onToggleNotesGroup).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('selects nested tags and toggles their disclosure independently', async () => {
    const user = userEvent.setup();
    const { onSelect, onToggleTag } = renderPanel();

    await user.click(
      screen.getByRole('button', { name: 'Развернуть тег Работа' }),
    );
    expect(onToggleTag).toHaveBeenCalledWith('work');
    expect(onSelect).not.toHaveBeenCalled();

    cleanup();
    const expanded = renderPanel({
      state: { ...navigation, expandedTags: ['work'] },
    });
    const child = screen.getByRole('treeitem', {
      name: 'Работа/Проект, 1 заметка',
    });
    expect(
      within(child).getByText('Проект', {
        selector: '.navigation-row-label',
      }),
    ).toBeTruthy();
    expect(child.getAttribute('aria-label')).toBe('Работа/Проект, 1 заметка');
    expect(
      within(child).getByText('Работа/Проект', {
        selector: '.kit-tooltip-surface',
      }),
    ).toBeTruthy();
    await user.click(
      within(child).getByText('Проект', {
        selector: '.navigation-row-label',
      }),
    );
    expect(expanded.onSelect).toHaveBeenCalledWith({ tag: 'work/project' });
  });

  it('supports roving keyboard focus and tree expansion', async () => {
    const user = userEvent.setup();
    const { container } = renderPanel({
      state: { ...navigation, expandedTags: ['work'] },
    });
    const group = screen.getByRole('treeitem', { name: 'Заметки, 12 заметок' });
    const nestedTag = screen.getByRole('treeitem', {
      name: 'Работа/Проект, 1 заметка',
    });
    expect(nestedTag.getAttribute('aria-level')).toBe('2');
    expect(nestedTag.getAttribute('aria-setsize')).toBe('1');
    expect(nestedTag.getAttribute('aria-posinset')).toBe('1');

    group.focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement?.getAttribute('data-navigation-id')).toBe(
      'fixed:untagged',
    );
    await user.keyboard('{End}');
    expect(document.activeElement?.getAttribute('data-navigation-id')).toBe(
      'tag:work/project',
    );
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement?.getAttribute('data-navigation-id')).toBe(
      'tag:work',
    );
    expect(
      container.querySelectorAll('[role="treeitem"][tabindex="0"]'),
    ).toHaveLength(1);
  });

  it('opens tag actions from the context menu', () => {
    renderPanel();
    const tag = screen.getByRole('treeitem', { name: 'Работа, 2 заметки' });

    tag.focus();
    expect(fireEvent.contextMenu(tag)).toBe(false);

    expect(screen.getByRole('menu')).toBeTruthy();
    expect(
      screen.getByRole('menuitem', { name: strings.tagRename }),
    ).toBeTruthy();
  });

  it('renders token-mapped color dots in the tag tree', () => {
    const coloredTags = tags.map((tag) => ({
      ...tag,
      color: '#E55353',
    }));
    const { container } = renderPanel({ tagNodes: coloredTags });

    expect(
      container
        .querySelector('.navigation-tag-color-dot')
        ?.getAttribute('style'),
    ).toContain('var(--chernovik-tag-red)');
  });

  it('shows the task refresh indicator and always displays tag counts', () => {
    renderPanel({
      dataCounts: {
        all: 0,
        untagged: 0,
        tasks: 0,
        today: 0,
        pinned: 0,
        archive: 0,
        trash: 0,
      },
      pending: true,
      tagNodes: [
        {
          key: 'empty',
          displayName: 'Пустой',
          color: null,
          count: 0,
          children: [],
        },
      ],
    });

    const task = screen.getByRole('treeitem', {
      name: 'Задачи, обновляется, выбрано',
    });
    expect(
      within(task).getByRole('status', { name: 'Обновляется' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('treeitem', { name: 'Пустой, 0 заметок' }),
    ).toBeTruthy();
    expect(screen.getByRole('treeitem', { name: 'Заметки' })).toBeTruthy();
  });

  it('shows the empty tag hint when no tags exist', () => {
    const { container } = renderPanel({ tagNodes: [] });

    expect(
      screen.getAllByText('Теги появятся, когда вы добавите #тег в заметку'),
    ).toHaveLength(1);
    expect(
      container.querySelector('.navigation-virtual-entry--empty'),
    ).not.toBeNull();
  });

  it('renders only the first 50 items when the viewport is unmeasurable', () => {
    const manyTags = Array.from({ length: 60 }, (_, index) => ({
      key: `tag-${String(index).padStart(2, '0')}`,
      displayName: `Тег ${index}`,
      color: null,
      count: 0,
      children: [],
    }));
    renderPanel({ tagNodes: manyTags });

    expect(
      screen.getByRole('treeitem', { name: 'Тег 41, 0 заметок' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('treeitem', { name: 'Тег 42, 0 заметок' }),
    ).toBeNull();
    expect(
      screen.queryByRole('treeitem', { name: 'Тег 59, 0 заметок' }),
    ).toBeNull();
  });

  it('uses Russian plural forms in accessible navigation labels', () => {
    expect(
      [1, 2, 5, 21].map((count) => strings.navigationCount(count)),
    ).toEqual(['1 заметка', '2 заметки', '5 заметок', '21 заметка']);
    expect(strings.navigationItemLabel('Задачи', 12, true)).toBe(
      'Задачи, 12 заметок, выбрано',
    );
  });
});

function restoreDescriptor(
  property: 'showPopover' | 'hidePopover',
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor) {
    Object.defineProperty(HTMLElement.prototype, property, descriptor);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, property);
  }
}
