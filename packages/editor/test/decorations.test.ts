import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractMetadata } from '@chernovik/core/markdown';
import {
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
});
