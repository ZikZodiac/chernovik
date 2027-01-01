import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectListDecorationRanges } from '../src/list-decorations.js';

const corpusDirectory = fileURLToPath(
  new URL('../../core/test/corpus/', import.meta.url),
);
const markdownFiles = readdirSync(corpusDirectory)
  .filter((fileName) => fileName.endsWith('.md') && fileName !== 'README.md')
  .sort();

describe('Markdown list decorations', () => {
  it('replaces bullet and task markers, styles ordered markers, and skips code', () => {
    const text = [
      '- bullet',
      '  * nested',
      '      + deep',
      '1. numbered',
      '2) also numbered',
      '- [ ] open task',
      '- [x] checked task',
      '```md',
      '- code sample',
      '```',
      '> - quoted bullet',
    ].join('\n');
    const ranges = collectListDecorationRanges(
      text,
      [{ from: 0, to: text.length }],
      [],
    );

    expect(
      ranges
        .filter((range) => range.widget === 'bullet')
        .map((range) => ({
          value: range.value,
          depth: range.depth,
          source: text.slice(range.from, range.to),
        })),
    ).toEqual([
      { value: '•', depth: 1, source: '- ' },
      { value: '◦', depth: 2, source: '* ' },
      { value: '▪', depth: 3, source: '+ ' },
      { value: '•', depth: 1, source: '- ' },
    ]);
    expect(
      ranges
        .filter((range) => range.widget === 'task')
        .map((range) => ({
          marker: range.markerText,
          checked: range.checked,
          source: text.slice(range.from, range.to),
        })),
    ).toEqual([
      { marker: '- [ ] ', checked: false, source: '- [ ] ' },
      { marker: '- [x] ', checked: true, source: '- [x] ' },
    ]);
    expect(
      ranges
        .filter((range) => range.widget === 'ordered')
        .map((range) => ({
          value: range.value,
          source: text.slice(range.from, range.to),
        })),
    ).toEqual([
      { value: '1.', source: '1. ' },
      { value: '2)', source: '2) ' },
    ]);
    expect(ranges.map((range) => range.className)).toContain(
      'cm-chernovik-list-level-3',
    );
    expect(
      ranges.some(
        (range) => text.slice(range.from, range.to) === '- code sample',
      ),
    ).toBe(false);
  });

  it('keeps source markers visible on the active line and leaves source unchanged', () => {
    const text = '- first\n- [ ] task';
    const ranges = collectListDecorationRanges(
      text,
      [{ from: 0, to: text.length }],
      [{ from: 1, to: 1, empty: true }],
    );

    expect(
      ranges.find(
        (range) =>
          range.className === 'cm-chernovik-list-mark-visible' &&
          range.from === 0,
      )?.kind,
    ).toBe('mark');
    expect(
      ranges.find((range) =>
        text.slice(range.from, range.to).startsWith('- [ ]'),
      )?.widget,
    ).toBe('task');
    expect(text).toBe('- first\n- [ ] task');
  });

  it.each(markdownFiles)(
    'matches independently derived visible list markers in corpus file %s',
    (fileName) => {
      const text = readFileSync(join(corpusDirectory, fileName), 'utf8');
      const actual = collectListDecorationRanges(
        text,
        [{ from: 0, to: text.length }],
        [],
      )
        .filter((range) => range.widget !== undefined)
        .map(({ from, to, widget, value }) =>
          value === undefined
            ? { from, to, widget }
            : { from, to, widget, value },
        );
      const expected = collectExpectedListMarkers(text);

      expect(actual, fileName).toEqual(expected);
      expect(
        renderReplacements(
          text,
          actual.map((range) => ({
            ...range,
            replacement: range.value ?? '',
          })),
        ),
        fileName,
      ).toBe(
        renderReplacements(
          text,
          expected.map((range) => ({
            ...range,
            replacement: range.value ?? '',
          })),
        ),
      );
    },
  );
});

interface ExpectedListMarker {
  from: number;
  to: number;
  widget: 'bullet' | 'ordered' | 'task';
  value?: string;
}

function collectExpectedListMarkers(text: string): ExpectedListMarker[] {
  const expected: ExpectedListMarker[] = [];
  const depths: number[] = [];
  const glyphs = ['•', '◦', '▪'];
  let quoteContext = '';
  let fence: string | undefined;

  for (let from = 0; from < text.length;) {
    const newline = text.indexOf('\n', from);
    const to = newline < 0 ? text.length : newline;
    const line = text.slice(from, to).replace(/\r$/u, '');
    const quote = /^(?:[ \t]{0,3}>[ \t]?)+/u.exec(line)?.[0] ?? '';
    const afterQuote = line.slice(quote.length);
    if (fence !== undefined) {
      const closingFence = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(afterQuote);
      if (closingFence?.[1]?.[0] === fence) {
        fence = undefined;
      }
    } else {
      const match =
        /^([ \t]*)([-*+]|\d+[.)])([ \t]+)(?:\[([ xX])\]([ \t]*))?/u.exec(
          afterQuote,
        );
      const indentation = match?.[1] ?? '';
      const marker = match?.[2];
      const separator = match?.[3];
      const checked = match?.[4];
      const taskSpacing = match?.[5] ?? '';
      if (marker !== undefined && separator !== undefined) {
        if (quote !== quoteContext) {
          depths.length = 0;
          quoteContext = quote;
        }
        while (
          depths.at(-1) !== undefined &&
          (depths.at(-1) ?? -1) >= indentation.length
        ) {
          depths.pop();
        }
        const depth = Math.min(depths.length + 1, 8);
        depths.push(indentation.length);
        const markerFrom = from + quote.length + indentation.length;
        if (checked !== undefined) {
          expected.push({
            from: markerFrom,
            to:
              markerFrom +
              marker.length +
              separator.length +
              3 +
              taskSpacing.length,
            widget: 'task',
          });
        } else if (/^[-*+]$/u.test(marker)) {
          expected.push({
            from: markerFrom,
            to: markerFrom + marker.length + separator.length,
            widget: 'bullet',
            value: glyphs[(depth - 1) % glyphs.length] ?? '•',
          });
        } else {
          expected.push({
            from: markerFrom,
            to: markerFrom + marker.length + separator.length,
            widget: 'ordered',
            value: marker,
          });
        }
      }
      const fenceContent =
        match === null ? afterQuote : afterQuote.slice(match[0].length);
      const openingFence = /^ {0,3}(`{3,}|~{3,})/u.exec(fenceContent);
      if (openingFence !== null) {
        fence = openingFence[1]?.[0];
      }
    }
    if (newline < 0) {
      break;
    }
    from = newline + 1;
  }
  return expected;
}

function renderReplacements(
  text: string,
  ranges: readonly (ExpectedListMarker & { replacement: string })[],
): string {
  let result = '';
  let position = 0;
  for (const range of ranges) {
    result += text.slice(position, range.from) + range.replacement;
    position = range.to;
  }
  return result + text.slice(position);
}
