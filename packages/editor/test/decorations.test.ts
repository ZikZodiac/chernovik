import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractMetadata } from '@chernovik/core/markdown';
import {
  findSearchMatchRanges,
  tokenizeSearchQuery,
} from '@chernovik/core/markdown';
import {
  collectSearchHighlightRanges,
  collectEditorDecorationRanges,
  collectSemanticDecorationRanges,
} from '../src/decorations.js';

const corpusDirectory = fileURLToPath(
  new URL('../../core/test/corpus/', import.meta.url),
);
const markdownFiles = readdirSync(corpusDirectory)
  .filter((name) => name.endsWith('.md') && name !== 'README.md')
  .sort();

describe('editor semantic decorations', () => {
  it.each(markdownFiles)('matches core metadata for %s', (fileName) => {
    const text = readFileSync(join(corpusDirectory, fileName), 'utf8');
    const metadata = extractMetadata(text);
    const ranges = collectSemanticDecorationRanges(text);

    expect(
      ranges
        .filter((range) => range.kind === 'tag')
        .map(({ from, to, value }) => ({
          from,
          to,
          display: value.slice(1),
        })),
    ).toEqual(
      metadata.tags.map(({ from, to, display }) => ({ from, to, display })),
    );
    expect(
      ranges
        .filter((range) => range.kind === 'wikiLink')
        .map(({ from, to, value }) => ({ from, to, target: value })),
    ).toEqual(
      metadata.links.map(({ from, to, target }) => ({ from, to, target })),
    );
  });

  it('adds only visible Markdown marks and styles checked tasks and tables', () => {
    const text = [
      '#видно [[цель]]',
      '',
      '```md',
      '#скрыто [[скрытая цель]]',
      '```',
      '',
      '- [x] готово',
      '',
      '| столбец |',
      '|---|',
      '| текст |',
      '',
      '---',
      '',
      '[[незакрытая',
    ].join('\n');
    const ranges = collectEditorDecorationRanges(text);

    expect(
      ranges
        .filter((range) => range.kind !== undefined)
        .map(({ kind, value }) => ({ kind, value })),
    ).toEqual([
      { kind: 'tag', value: '#видно' },
      { kind: 'wikiLink', value: 'цель' },
    ]);
    expect(ranges.map(({ className }) => className)).toContain(
      'cm-chernovik-task-checked',
    );
    expect(ranges.map(({ className }) => className)).toContain(
      'cm-chernovik-table',
    );
    expect(ranges.map(({ className }) => className)).toContain(
      'cm-chernovik-code-block',
    );
    expect(ranges.map(({ className }) => className)).toContain(
      'cm-chernovik-horizontal-rule',
    );
  });

  it('styles valid tag chips but excludes code, URLs, headings, and tags without a letter', () => {
    const text = [
      '#latin #кириллица #тег2 #under_score #under-score #parent/child',
      '`#inline` https://example.test/#url',
      '',
      '```md',
      '#fenced',
      '```',
      '# Заголовок #1',
    ].join('\n');
    const tags = collectEditorDecorationRanges(text)
      .filter((range) => range.kind === 'tag')
      .map((range) => range.value);

    expect(tags).toEqual([
      '#latin',
      '#кириллица',
      '#тег2',
      '#under_score',
      '#under-score',
      '#parent/child',
    ]);
  });

  it('limits checked task strikethrough to the checkbox line', () => {
    const text = '- [x] checked task\nplain continuation';
    const ranges = collectEditorDecorationRanges(text).filter(
      ({ className }) => className === 'cm-chernovik-task-checked',
    );

    expect(ranges.map(({ from, to }) => ({ from, to }))).toEqual([
      { from: 0, to: '- [x] checked task'.length },
    ]);
  });

  it('limits search marks to visible ranges and clears them for null terms', () => {
    const text = '#работа [[работа]]\nЙод и Café\u0301';
    const ranges = collectSearchHighlightRanges(
      text,
      [{ from: 0, to: 10 }],
      ['работа'],
    );

    expect(ranges).toEqual([
      {
        className: 'cm-chernovik-search-highlight',
        from: 1,
        to: 7,
      },
    ]);
    expect(
      collectSearchHighlightRanges(text, [{ from: 0, to: text.length }], null),
    ).toEqual([]);
  });

  it('highlights only the matching prefix in a visible word', () => {
    expect(
      collectSearchHighlightRanges('магазин', [{ from: 0, to: 7 }], ['мага']),
    ).toEqual([
      {
        className: 'cm-chernovik-search-highlight',
        from: 0,
        to: 4,
      },
    ]);
  });

  it('keeps incremental visible-line ranges equal to a full scan on the Markdown corpus', () => {
    const terms = ['текст', 'работа', 'йод'];
    for (const fileName of markdownFiles) {
      const text = readFileSync(join(corpusDirectory, fileName), 'utf8');
      const visibleRanges = getLineRanges(text);
      const incremental = collectSearchHighlightRanges(
        text,
        visibleRanges,
        terms,
      );
      const complete = findSearchMatchRanges(text, terms).map((range) => ({
        className: 'cm-chernovik-search-highlight',
        ...range,
      }));

      expect(incremental, fileName).toEqual(complete);
    }
    expect(tokenizeSearchQuery('ЙОД')).toEqual(['йод']);
  });
});

function getLineRanges(text: string): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  let from = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      ranges.push({ from, to: index });
      from = index + 1;
    }
  }
  ranges.push({ from, to: text.length });
  return ranges;
}
