import { describe, expect, it } from 'vitest';

import type { TagTreeNode } from '@chernovik/core';
import {
  formatNoteDate,
  getNoteListCount,
  getNoteListFilter,
  getNoteListLabel,
} from '../src/renderer/ui/note-list-utils.js';

const now = new Date(2026, 11, 16, 9, 42);

describe('note list utilities', () => {
  it('formats today, yesterday, year dates and midnight boundaries in local time', () => {
    expect(
      formatNoteDate(
        { createdAt: 0, updatedAt: new Date(2026, 11, 16, 9, 42).getTime() },
        'updated',
        now,
      ),
    ).toBe('09:42');
    expect(
      formatNoteDate(
        { createdAt: 0, updatedAt: new Date(2026, 11, 15, 23, 59).getTime() },
        'updated',
        new Date(2026, 11, 16, 0, 1),
      ),
    ).toBe('Вчера');
    expect(
      formatNoteDate(
        { createdAt: 0, updatedAt: new Date(2026, 11, 16, 0, 0).getTime() },
        'updated',
        new Date(2026, 11, 16, 0, 1),
      ),
    ).toBe('00:00');
    expect(
      formatNoteDate(
        { createdAt: 0, updatedAt: new Date(2026, 11, 14).getTime() },
        'updated',
        now,
      ),
    ).toBe('14 дек.');
    expect(
      formatNoteDate(
        { createdAt: 0, updatedAt: new Date(2025, 11, 16).getTime() },
        'updated',
        now,
      ),
    ).toBe('16.12.2025');
  });

  it('uses the selected sort field for the preview date', () => {
    const note = {
      createdAt: new Date(2026, 11, 15, 8, 0).getTime(),
      updatedAt: new Date(2026, 11, 16, 9, 42).getTime(),
    };

    expect(formatNoteDate(note, 'created', now)).toBe('Вчера');
    expect(formatNoteDate(note, 'updated', now)).toBe('09:42');
  });

  it('maps navigation filters and reports full tag paths and counts', () => {
    const tagTree: TagTreeNode[] = [
      {
        key: 'work',
        displayName: 'Работа',
        color: null,
        count: 4,
        children: [
          {
            key: 'work/project',
            displayName: 'Работа/Проект',
            color: null,
            count: 2,
            children: [],
          },
        ],
      },
    ];

    expect(getNoteListFilter('today', now)).toEqual({
      activeBetween: {
        from: new Date(2026, 11, 16).getTime(),
        to: new Date(2026, 11, 17).getTime(),
      },
    });
    expect(getNoteListFilter({ tag: 'work/project' }, now)).toEqual({
      tag: 'work/project',
    });
    expect(getNoteListLabel({ tag: 'work/project' }, tagTree)).toBe(
      'Работа/Проект',
    );
    expect(
      getNoteListCount(
        'all',
        {
          all: 0,
          untagged: 0,
          tasks: 0,
          today: 0,
          pinned: 0,
          archive: 0,
          trash: 0,
        },
        tagTree,
      ),
    ).toBe(0);
    expect(
      getNoteListCount({ tag: 'work/project' }, null, tagTree),
    ).toBeUndefined();
  });
});
