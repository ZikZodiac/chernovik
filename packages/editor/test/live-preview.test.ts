import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { markdownParser } from '@chernovik/core/markdown';
import type { isProtected } from '@chernovik/core/markdown';
import {
  collectLivePreviewRanges,
  type LivePreviewRange,
} from '../src/live-preview.js';

const corpusDirectory = fileURLToPath(
  new URL('../../core/test/corpus/', import.meta.url),
);
const markdownFiles = readdirSync(corpusDirectory)
  .filter((name) => name.endsWith('.md') && name !== 'README.md')
  .sort();

describe('live preview ranges', () => {
  it('marks the first non-empty projected line as the note title', () => {
    const text = '---\n\nПлоский **заголовок**\n# Поздний H1';
    const titleStart = text.indexOf('Плоский');
    const ranges = collectLivePreviewRanges(
      text,
      [{ from: 0, to: text.length }],
      [],
    );

    expect(
      ranges.find(
        (range) =>
          range.kind === 'line' &&
          range.className === 'cm-chernovik-title-line',
      ),
    ).toEqual({
      kind: 'line',
      className: 'cm-chernovik-title-line',
      from: titleStart,
      to: titleStart,
    });
  });

  it('hides Markdown markers outside the cursor line', () => {
    const text = [
      '# Heading',
      '**bold** *italic* ~~deleted~~ `code`',
      '> quote',
      '[label](https://example.test) https://plain.test',
      '---',
      '```ts',
      '**code is literal**',
      '```',
    ].join('\n');
    const ranges = collectLivePreviewRanges(
      text,
      [{ from: 0, to: text.length }],
      [{ from: 2, to: 2, empty: true }],
    );
    const hidden = ranges
      .filter((range) => range.kind === 'replace')
      .map((range) => text.slice(range.from, range.to));
    expect(
      ranges.some(
        (range) =>
          range.className === 'cm-chernovik-heading-marker' &&
          text.slice(range.from, range.to) === '# ',
      ),
    ).toBe(true);
    expect(hidden).toContain('**');
    expect(hidden).toContain('~~');
    expect(hidden).toContain('`');
    expect(hidden).toContain('> ');
    expect(hidden).toContain('https://example.test');
    expect(hidden).not.toContain('**code is literal**');
    expect(
      ranges.filter(
        (range) => range.className === 'cm-chernovik-code-fence-line',
      ).length,
    ).toBe(2);
    expect(
      ranges.some(
        (range) =>
          range.kind === 'line' &&
          range.className === 'cm-chernovik-horizontal-rule-line',
      ),
    ).toBe(true);
  });

  it('reveals all lines crossed by a selection and honors read-only mode', () => {
    const text = '# title\n**bold**\n*italic*';
    const wholeDocument = [{ from: 0, to: text.length }];
    const selected = collectLivePreviewRanges(text, wholeDocument, [
      { from: 0, to: text.indexOf('*italic*') - 1, empty: false },
    ]);

    expect(markupKindAt(selected, text.indexOf('#'))).toBe('replace');
    expect(
      selected.some(
        (range) =>
          range.className === 'cm-chernovik-heading-marker' &&
          range.from === text.indexOf('#'),
      ),
    ).toBe(true);
    expect(markupKindAt(selected, text.indexOf('**'))).toBe('mark');
    expect(markupKindAt(selected, text.indexOf('*italic*'))).toBe('replace');

    const readOnlyCursor = collectLivePreviewRanges(
      text,
      wholeDocument,
      [{ from: 0, to: 0, empty: true }],
      true,
    );
    expect(markupKindAt(readOnlyCursor, text.indexOf('#'))).toBe('replace');
  });

  it('styles lazy and nested quote lines while hiding their prefixes', () => {
    const text = '> first\nlazy continuation\n> > nested quote';
    const ranges = collectLivePreviewRanges(
      text,
      [{ from: 0, to: text.length }],
      [],
    );
    const quoteLines = ranges.filter((range) =>
      range.className.startsWith('cm-chernovik-quote-line-'),
    );

    expect(quoteLines.map((range) => text.slice(range.from, range.to))).toEqual(
      ['', '', ''],
    );
    expect(
      quoteLines.some(
        (range) =>
          range.className === 'cm-chernovik-quote-line-2' &&
          range.from === text.indexOf('> > nested quote'),
      ),
    ).toBe(true);
    expect(
      ranges
        .filter((range) => range.kind === 'replace')
        .map((range) => text.slice(range.from, range.to)),
    ).toContain('> ');
  });

  it('decorates every quoted list and blank line at its nesting depth', () => {
    const text = [
      '> Цитата',
      '> - Пункт списка',
      '>   - Вложенный пункт',
      '>',
      '> - После пустой строки',
      '> > Вложенная цитата',
      '> > - Список во вложенной цитате',
      '> >',
      '> > > Глубокая цитата',
    ].join('\n');
    const ranges = collectLivePreviewRanges(
      text,
      [{ from: 0, to: text.length }],
      [],
    );
    const quoteLines = ranges
      .filter((range) => range.className.startsWith('cm-chernovik-quote-line-'))
      .sort((left, right) => left.from - right.from);
    const expectedLines = text.split('\n').map((_, index) => {
      let from = 0;
      for (let current = 0; current < index; current += 1) {
        from = text.indexOf('\n', from) + 1;
      }
      return from;
    });

    expect(quoteLines.map((range) => range.from)).toEqual(expectedLines);
    expect(quoteLines.map((range) => range.className)).toEqual([
      'cm-chernovik-quote-line-1',
      'cm-chernovik-quote-line-1',
      'cm-chernovik-quote-line-1',
      'cm-chernovik-quote-line-1',
      'cm-chernovik-quote-line-1',
      'cm-chernovik-quote-line-2',
      'cm-chernovik-quote-line-2',
      'cm-chernovik-quote-line-2',
      'cm-chernovik-quote-line-3',
    ]);
  });

  it('marks the first and last rendered line of fenced code blocks', () => {
    const closed = '```ts\nconst value = 1;\n```';
    const closedRanges = collectLivePreviewRanges(
      closed,
      [{ from: 0, to: closed.length }],
      [],
    );
    const open = '```ts\nconst value = 1;';
    const openRanges = collectLivePreviewRanges(
      open,
      [{ from: 0, to: open.length }],
      [],
    );

    expect(
      closedRanges.some(
        (range) =>
          range.className === 'cm-chernovik-code-first-line' &&
          range.from === 0,
      ),
    ).toBe(true);
    expect(
      closedRanges.some(
        (range) =>
          range.className === 'cm-chernovik-code-last-line' &&
          range.from === closed.lastIndexOf('\n') + 1,
      ),
    ).toBe(true);
    expect(
      openRanges.some(
        (range) =>
          range.className === 'cm-chernovik-code-last-line' &&
          range.from === open.indexOf('\n') + 1,
      ),
    ).toBe(true);
  });

  it('matches independently collected hidden syntax across the Markdown corpus', () => {
    for (const fileName of markdownFiles) {
      const text = readFileSync(join(corpusDirectory, fileName), 'utf8');
      const actual = collectLivePreviewRanges(
        text,
        [{ from: 0, to: text.length }],
        [],
      )
        .filter((range) => range.kind === 'replace')
        .map(({ from, to }) => ({ from, to }))
        .sort((left, right) => left.from - right.from || left.to - right.to);

      const expected = collectExpectedHiddenRanges(text);
      expect(actual, fileName).toEqual(expected);
      expect(visibleText(text, actual), fileName).toBe(
        visibleText(text, expected),
      );
    }
  });
});

function markupKindAt(
  ranges: readonly LivePreviewRange[],
  position: number,
): LivePreviewRange['kind'] | undefined {
  const range = ranges.find(
    (item) => item.from === position && item.to > position,
  );
  return range?.kind;
}

function visibleText(
  text: string,
  hidden: readonly { from: number; to: number }[],
): string {
  let result = '';
  let position = 0;
  for (const range of hidden) {
    result += text.slice(position, range.from);
    position = range.to;
  }
  return result + text.slice(position);
}

function collectExpectedHiddenRanges(
  text: string,
): { from: number; to: number }[] {
  const tree = markdownParser.parse(text);
  const hidden: { from: number; to: number }[] = [];
  const cursor = tree.cursor();
  do {
    const node = cursor.node;
    if (
      node.name === 'HeaderMark' ||
      node.name === 'EmphasisMark' ||
      node.name === 'StrikethroughMark' ||
      node.name === 'QuoteMark' ||
      node.name === 'LinkMark' ||
      (node.name === 'CodeMark' && !hasAncestor(node, 'FencedCode')) ||
      (node.name === 'URL' && hasAncestor(node, 'Link'))
    ) {
      if (node.name === 'HeaderMark') {
        let markerEnd = node.to;
        while (
          markerEnd < text.length &&
          /[ \t]/u.test(text[markerEnd] ?? '')
        ) {
          markerEnd += 1;
        }
        hidden.push({ from: node.from, to: markerEnd });
      } else if (node.name === 'QuoteMark') {
        const lineStart = text.lastIndexOf('\n', node.from - 1) + 1;
        if (/^[ \t]+$/u.test(text.slice(lineStart, node.from))) {
          hidden.push({ from: lineStart, to: node.from });
        }
        const markerEnd =
          text[node.to] === ' ' || text[node.to] === '\t'
            ? node.to + 1
            : node.to;
        hidden.push({ from: node.from, to: markerEnd });
      } else {
        hidden.push({ from: node.from, to: node.to });
      }
    } else if (node.name === 'HorizontalRule') {
      hidden.push({ from: node.from, to: node.to });
    }
  } while (cursor.next());

  return hidden.sort(
    (left, right) => left.from - right.from || left.to - right.to,
  );
}

function hasAncestor(
  node: Parameters<typeof isProtected>[0],
  name: string,
): boolean {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === name) {
      return true;
    }
  }
  return false;
}
