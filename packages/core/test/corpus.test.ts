import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  extractMetadata,
  type NoteMetadata,
} from '../src/markdown/metadata.js';

type CorpusExpectation = Pick<
  NoteMetadata,
  'title' | 'excerpt' | 'tags' | 'links' | 'wordCount' | 'charCount'
> & { searchText?: string; openTaskCount?: number };

const corpusDirectory = fileURLToPath(new URL('./corpus/', import.meta.url));
const corpusFiles = readdirSync(corpusDirectory).sort();
const markdownFiles = corpusFiles.filter(
  (name) => name.endsWith('.md') && name !== 'README.md',
);
const metadataFiles = corpusFiles.filter((name) => name.endsWith('.meta.json'));

describe('Markdown golden corpus', () => {
  it('covers the stage 1 acceptance cases', () => {
    expect(markdownFiles.length).toBeGreaterThanOrEqual(120);

    const long20k = readFileSync(join(corpusDirectory, '104.md'), 'utf8');
    const long50k = readFileSync(join(corpusDirectory, '105.md'), 'utf8');
    const manyTags = JSON.parse(
      readFileSync(join(corpusDirectory, '106.meta.json'), 'utf8'),
    ) as { tags?: unknown };
    const zwjEmoji = readFileSync(join(corpusDirectory, '102.md'), 'utf8');
    const nestedLists = readFileSync(join(corpusDirectory, '097.md'), 'utf8');
    const checkboxes = readFileSync(join(corpusDirectory, '098.md'), 'utf8');
    const alignedTable = readFileSync(join(corpusDirectory, '099.md'), 'utf8');
    const rtlText = readFileSync(join(corpusDirectory, '103.md'), 'utf8');
    const incompleteMarkup = readFileSync(
      join(corpusDirectory, '108.md'),
      'utf8',
    );
    const htmlComment = readFileSync(join(corpusDirectory, '109.md'), 'utf8');
    const mixedEndings = readFileSync(join(corpusDirectory, '107.md'));
    const bom = readFileSync(join(corpusDirectory, '110.md'));

    expect([...long20k].length).toBe(20_000);
    expect([...long50k].length).toBe(50_000);
    expect(Array.isArray(manyTags.tags) ? manyTags.tags.length : 0).toBe(200);
    expect(zwjEmoji).toContain('👩‍💻');
    expect(nestedLists).toContain('Уровень 5');
    expect(checkboxes).toContain('[x]');
    expect(alignedTable).toContain(':---:');
    expect(rtlText).toContain('العربية');
    expect(incompleteMarkup).toContain('[[незакрытая');
    expect(htmlComment).toContain('<!--');
    expect(mixedEndings.includes(0x0d)).toBe(true);
    expect(mixedEndings.includes(0x0a)).toBe(true);
    expect(
      mixedEndings.some(
        (byte, index) => byte === 0x0d && mixedEndings[index + 1] !== 0x0a,
      ),
    ).toBe(true);
    expect(bom.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });

  it('retains CRLF bytes in the raw corpus source', () => {
    const bytes = readFileSync(join(corpusDirectory, '086.md'));

    expect(bytes.includes(0x0d)).toBe(true);
    expect(
      bytes.some((byte, index) => byte === 0x0d && bytes[index + 1] === 0x0a),
    ).toBe(true);
  });

  it('has a metadata pair for every Markdown example', () => {
    expect(metadataFiles).toHaveLength(markdownFiles.length);
    for (const markdownFile of markdownFiles) {
      expect(metadataFiles).toContain(
        markdownFile.replace(/\.md$/u, '.meta.json'),
      );
    }
    expect(markdownFiles.length).toBeGreaterThan(0);
  });

  it.each(markdownFiles)('%s', (markdownFile) => {
    const markdown = readFileSync(join(corpusDirectory, markdownFile)).toString(
      'utf8',
    );
    const parsed: unknown = JSON.parse(
      readFileSync(
        join(corpusDirectory, markdownFile.replace(/\.md$/u, '.meta.json')),
      ).toString('utf8'),
    );
    if (!isCorpusExpectation(parsed)) {
      throw new Error(`Invalid golden metadata in ${markdownFile}`);
    }

    const actual = extractMetadata(markdown);
    expect({
      title: actual.title,
      excerpt: actual.excerpt,
      tags: actual.tags,
      links: actual.links,
      wordCount: actual.wordCount,
      charCount: actual.charCount,
      ...(parsed.searchText === undefined
        ? {}
        : { searchText: actual.searchText }),
      ...(parsed.openTaskCount === undefined
        ? {}
        : { openTaskCount: actual.openTaskCount }),
    }).toEqual(parsed);
  });
});

function isCorpusExpectation(value: unknown): value is CorpusExpectation {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (
    !('title' in value) ||
    typeof value.title !== 'string' ||
    !('excerpt' in value) ||
    typeof value.excerpt !== 'string' ||
    !('wordCount' in value) ||
    typeof value.wordCount !== 'number' ||
    !('charCount' in value) ||
    typeof value.charCount !== 'number' ||
    !('tags' in value) ||
    !Array.isArray(value.tags) ||
    !value.tags.every(isTagExpectation) ||
    !('links' in value) ||
    !Array.isArray(value.links) ||
    !value.links.every(isLinkExpectation)
  ) {
    return false;
  }
  if ('searchText' in value && typeof value.searchText !== 'string') {
    return false;
  }
  if ('openTaskCount' in value && typeof value.openTaskCount !== 'number') {
    return false;
  }
  return true;
}

function isTagExpectation(
  value: unknown,
): value is NoteMetadata['tags'][number] {
  return (
    typeof value === 'object' &&
    value !== null &&
    'key' in value &&
    typeof value.key === 'string' &&
    'display' in value &&
    typeof value.display === 'string' &&
    'from' in value &&
    typeof value.from === 'number' &&
    'to' in value &&
    typeof value.to === 'number'
  );
}

function isLinkExpectation(
  value: unknown,
): value is NoteMetadata['links'][number] {
  return (
    typeof value === 'object' &&
    value !== null &&
    'target' in value &&
    typeof value.target === 'string' &&
    'targetKey' in value &&
    typeof value.targetKey === 'string' &&
    'from' in value &&
    typeof value.from === 'number' &&
    'to' in value &&
    typeof value.to === 'number'
  );
}
