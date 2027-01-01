import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';

import { markdownLanguage } from '../src/language.js';
import {
  filterTagSuggestions,
  getTagQuery,
  type TagSuggestion,
} from '../src/tag-completion.js';

describe('tag completion queries', () => {
  it('accepts tag starts at line start, after whitespace, and core punctuation', () => {
    expect(getQuery('#', 1)?.prefix).toBe('');
    expect(getQuery('текст #пр', 9)?.prefix).toBe('пр');
    expect(getQuery('(#тег', 5)?.prefix).toBe('тег');
    expect(getQuery('слово#тег', 9)).toBeNull();
    expect(getQuery('слово.#тег', 10)).toBeNull();
  });

  it('rejects code, URLs, Markdown headings, and tags without a letter first', () => {
    expect(getQuery('`#код`', 5)).toBeNull();
    expect(getQuery('```md\n#код\n```', 11)).toBeNull();
    expect(getQuery('https://example.test/#часть', 27)).toBeNull();
    expect(getQuery('# Заголовок #тег', 16)).toBeNull();
    expect(getQuery('#1', 2)).toBeNull();
  });

  it('rejects composition, read-only documents, and multiple selections', () => {
    const state = makeState('#тег');
    expect(getTagQuery(state, 4, true)).toBeNull();
    expect(
      getTagQuery(makeState('#тег', { readOnly: true }), 4, false),
    ).toBeNull();
    const multiple = makeState('#тег', { allowMultiple: true }).update({
      selection: EditorSelection.create([
        EditorSelection.cursor(4),
        EditorSelection.cursor(2),
      ]),
    }).state;
    expect(getTagQuery(multiple, 4, false)).toBeNull();
  });
});

describe('tag suggestion filtering', () => {
  it('matches prefixes and nested segments while preserving ё/е distinction', () => {
    const suggestions: TagSuggestion[] = [
      { name: 'работа/проекты', count: 8 },
      { name: 'Ёлка', count: 1 },
      { name: 'Елка', count: 1 },
      { name: 'CAFÉ', count: 3 },
    ];

    expect(filterTagSuggestions(suggestions, 'пр')).toMatchObject([
      { name: 'работа/проекты' },
    ]);
    expect(filterTagSuggestions(suggestions, 'ел')).toMatchObject([
      { name: 'Елка' },
    ]);
    expect(filterTagSuggestions(suggestions, 'ё')).toMatchObject([
      { name: 'Ёлка' },
    ]);
    expect(filterTagSuggestions(suggestions, 'cafe')).toMatchObject([
      { name: 'CAFÉ' },
    ]);
  });

  it('orders exact matches first, then count and alphabetically, capped at eight', () => {
    const suggestions: TagSuggestion[] = [
      { name: 'Пример/z', count: 90 },
      { name: 'пример', count: 1 },
      { name: 'ПРИМЕР/a', count: 10 },
      ...Array.from({ length: 10 }, (_, index) => ({
        name: `Пример/${String(index).padStart(2, '0')}`,
        count: index + 2,
      })),
    ];

    expect(filterTagSuggestions(suggestions, 'ПРИМЕР')).toEqual([
      { name: 'пример', count: 1 },
      { name: 'Пример/z', count: 90 },
      { name: 'Пример/09', count: 11 },
      { name: 'Пример/08', count: 10 },
      { name: 'ПРИМЕР/a', count: 10 },
      { name: 'Пример/07', count: 9 },
      { name: 'Пример/06', count: 8 },
      { name: 'Пример/05', count: 7 },
    ]);
  });

  it('filters 5,000 suggestions and returns the eight highest-ranked matches', () => {
    const suggestions = Array.from({ length: 5_000 }, (_, index) => ({
      name: `пример-${String(index).padStart(4, '0')}`,
      count: index,
    }));

    expect(filterTagSuggestions(suggestions, 'ПРИМЕР')).toEqual(
      Array.from({ length: 8 }, (_, offset) => ({
        name: `пример-${String(4_999 - offset).padStart(4, '0')}`,
        count: 4_999 - offset,
      })),
    );
  });
});

function getQuery(
  text: string,
  position: number,
): ReturnType<typeof getTagQuery> {
  return getTagQuery(makeState(text), position, false);
}

function makeState(
  doc: string,
  options: { allowMultiple?: boolean; readOnly?: boolean } = {},
): EditorState {
  return EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: [
      markdownLanguage.extension,
      EditorState.allowMultipleSelections.of(options.allowMultiple ?? false),
      EditorState.readOnly.of(options.readOnly ?? false),
    ],
  });
}
