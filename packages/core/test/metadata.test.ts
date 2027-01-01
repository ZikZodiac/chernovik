import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  extractMetadata,
  findTitleRange,
  foldForSearch,
  normalizeKey,
} from '../src/markdown/metadata.js';
import {
  findFirstSearchMatchRange,
  findSearchMatchRanges,
  tokenizeSearchQuery,
} from '../src/markdown/search.js';

describe('Markdown metadata', () => {
  it('normalizes keys without folding ё and folds only for search', () => {
    expect(normalizeKey('  Cafe\u0301\tЁЖ\nРабота  ')).toBe('café ёж работа');
    expect(normalizeKey('a\u0085b\u00a0c')).toBe('a b c');
    expect(normalizeKey('Ёж')).not.toBe(normalizeKey('Еж'));
    expect(foldForSearch('Ёлка и ёж')).toBe('Елка и еж');
  });

  it('normalizes search text like FTS5 for case, ё, й, accents, and digits', () => {
    for (const [indexedText, query] of [
      ['ЁЖ', 'еж'],
      ['Йод', 'йод'],
      ['CAFÉ', 'cafe'],
      ['План 2026', 'ПЛАН-2026'],
    ]) {
      expect(tokenizeSearchQuery(indexedText)).toEqual(
        tokenizeSearchQuery(query),
      );
    }
    expect(tokenizeSearchQuery('#Работа-2026')).toEqual(['работа', '2026']);
    expect(tokenizeSearchQuery('йод')).not.toEqual(tokenizeSearchQuery('иод'));
  });

  it('maps normalized prefix matches back to original UTF-16 ranges', () => {
    const text = '😀 Ёлка, Cafe\u0301, Йод';

    expect(findSearchMatchRanges(text, ['ел', 'cafe', 'йод'])).toEqual([
      { from: 3, to: 5 },
      { from: 9, to: 14 },
      { from: 16, to: 19 },
    ]);
    expect(findSearchMatchRanges(text, ['caf'])).toEqual([{ from: 9, to: 12 }]);
    expect(findSearchMatchRanges('магазин', ['мага'])).toEqual([
      { from: 0, to: 4 },
    ]);
    expect(findSearchMatchRanges('магазин', ['ма', 'мага'])).toEqual([
      { from: 0, to: 4 },
    ]);
    expect(findSearchMatchRanges(text, ['ёл'], false)).toEqual([]);
  });

  it('finds the first normalized range without including a trailing long tail', () => {
    const text = '😀 Ёлка, Cafe\u0301, Йод' + 'x'.repeat(130_000);

    expect(findFirstSearchMatchRange(text, ['ел'])).toEqual({
      from: 3,
      to: 7,
    });
    expect(findFirstSearchMatchRange(text, ['missing'])).toBeUndefined();
  });

  it('uses the first non-empty projected line as title and excludes it from excerpt', () => {
    const text = '---\r\n \r\nДо **первого**\n# **Ёж**\nПосле #Метка';
    const titleStart = text.indexOf('До');
    const titleEnd = text.indexOf('\n', titleStart);
    const metadata = extractMetadata(text);

    expect(metadata).toMatchObject({
      title: 'До первого',
      titleKey: 'до первого',
      excerpt: 'Ёж После #Метка',
      plainText: 'До первого Ёж После #Метка',
      searchTitle: 'До первого',
      searchText: 'До первого Еж После #Метка',
      searchTags: 'Метка',
    });
    expect(findTitleRange(text)).toEqual({ from: titleStart, to: titleEnd });
    expect(findTitleRange('---\n')).toBeNull();
  });

  it('extracts every tag and wiki link with normalized keys and UTF-16 offsets', () => {
    const text = '😀 #Cafe\u0301 #CAFÉ [[  Моя   заметка  ]]';
    const metadata = extractMetadata(text);

    expect(metadata.tags).toEqual([
      {
        key: 'café',
        display: 'Cafe\u0301',
        from: 3,
        to: 9,
      },
      {
        key: 'café',
        display: 'CAFÉ',
        from: 10,
        to: 15,
      },
    ]);
    expect(metadata.tagKeys).toEqual(['café']);
    expect(metadata.searchTags).toBe('Cafe\u0301');
    expect(metadata.links).toEqual([
      {
        target: 'Моя   заметка',
        targetKey: 'моя заметка',
        from: 16,
        to: 37,
      },
    ]);
  });

  it('projects Markdown syntax while preserving code, HTML text, and link URLs', () => {
    const metadata = extractMetadata(
      '# Заголовок\n**Жирный** [ссылка](https://x.test) [[Цель]] `код` <b>HTML</b>',
    );

    expect(metadata.title).toBe('Заголовок');
    expect(metadata.excerpt).toBe('Жирный ссылка [[Цель]] код HTML');
    expect(metadata.plainText).toBe(
      'Заголовок Жирный ссылка https://x.test Цель код HTML',
    );
  });

  it('counts words and Unicode code points in the complete plain-text projection', () => {
    const metadata = extractMetadata('# Ёж\n🐈 can’t well-known');

    expect(metadata.plainText).toBe('Ёж 🐈 can’t well-known');
    expect(metadata.wordCount).toBe(3);
    expect(metadata.charCount).toBe([...metadata.plainText].length);
  });

  it('limits titles and excerpts by Unicode code points, not UTF-16 units', () => {
    const text = `${'ж'.repeat(239)}🐈${'ё'.repeat(20)}\n${'x'.repeat(239)}🐈`;
    const metadata = extractMetadata(text);

    expect([...metadata.title]).toHaveLength(200);
    expect([...metadata.excerpt]).toHaveLength(240);
    expect(metadata.excerpt.endsWith('🐈')).toBe(true);

    const longHeading = extractMetadata(`# ${'т'.repeat(250)}`);
    expect([...longHeading.title]).toHaveLength(200);
  });

  it('does not extract tags from Markdown link, image, or HTML attributes', () => {
    const metadata = extractMetadata(
      '[text #link](url/#destination) ![alt #image](image.png) <a href="x#attr">text #visible</a>',
    );

    expect(metadata.tags.map((tag) => tag.display)).toEqual(['visible']);
  });

  it('keeps malformed wiki-link syntax visible without extracting links', () => {
    for (const { source, visible } of [
      { source: '[[', visible: '[[' },
      { source: '[[]]', visible: '[[]]' },
      { source: '[[ ]]', visible: '[[ ]]' },
      { source: '[[a\nb]]', visible: '[[a b]]' },
      { source: '[[a]', visible: '[[a]' },
      { source: '[[[a]]]', visible: '[[a]]' },
    ]) {
      const metadata = extractMetadata(source);

      expect(metadata.links).toEqual([]);
      expect(metadata.plainText).toBe(visible);
    }
  });

  it('recognizes tags after malformed wiki-link opening markers', () => {
    const cases = [
      { source: '[[ #тег', tags: ['тег'], title: '[[ #тег' },
      {
        source: 'Использую [[ для ссылок, см. #docs',
        tags: ['docs'],
        title: 'Использую [[ для ссылок, см. #docs',
      },
      { source: '[[a] #тег]]', tags: ['тег'], title: '[[a] #тег]]' },
      { source: '[[не [цель]]', tags: [], title: '[[не цель]' },
    ];

    for (const { source, tags, title } of cases) {
      const metadata = extractMetadata(source);

      expect(metadata.title).toBe(title);
      expect(metadata.tags.map((tag) => tag.display)).toEqual(tags);
      expect(metadata.links).toEqual([]);
    }
  });

  it('rejects wiki-link targets longer than 512 Unicode code points', () => {
    const source = `[[${'🐈'.repeat(513)}]]`;
    const metadata = extractMetadata(source);

    expect(metadata.links).toEqual([]);
    expect(metadata.plainText).toBe(source);

    const withFollowingTag = extractMetadata(`[[${'x'.repeat(513)}]] #после`);
    expect(withFollowingTag.tags.map((tag) => tag.display)).toEqual(['после']);
  });

  it('collapses CR, LF, and CRLF in excerpts and search text', () => {
    for (const text of [
      '# Заголовок\r\nтекст #метка\r\n',
      '# Один CR\rтекст #одиночный\r',
      '# Смешанный\nстрока 1\r\nстрока 2 #метка\rфинал',
    ]) {
      const metadata = extractMetadata(text);

      expect(metadata.excerpt).not.toMatch(/[\r\n]/u);
      expect(metadata.searchText).not.toMatch(/[\r\n]/u);
      expect(metadata.searchText).toContain(' ');
    }
    expect(
      extractMetadata('# Смешанный\nстрока 1\r\nстрока 2 #метка\rфинал')
        .searchText,
    ).toBe('Смешанный строка 1 строка 2 #метка финал');
  });

  it('keeps visible text from protected nodes in text projections', () => {
    const metadata = extractMetadata(
      '[link #hidden](url) ![alt #image](image.png) `code #hidden` #shown',
    );

    expect(metadata.tags.map((tag) => tag.display)).toEqual(['shown']);
    expect(metadata.title).toBe('link #hidden alt #image code #hidden #shown');
    expect(metadata.plainText).toBe(
      'link #hidden url alt #image code #hidden #shown',
    );
  });

  it('ignores one leading BOM only when checking the tag boundary', () => {
    const metadata = extractMetadata('\uFEFF#тег');
    const withoutBom = extractMetadata('#тег');

    expect(metadata).toMatchObject({
      title: '#тег',
      excerpt: '',
      tags: [{ key: 'тег', display: 'тег', from: 1, to: 5 }],
      wordCount: 1,
      charCount: 4,
    });
    expect({
      title: metadata.title,
      excerpt: metadata.excerpt,
      wordCount: metadata.wordCount,
      charCount: metadata.charCount,
    }).toEqual({
      title: withoutBom.title,
      excerpt: withoutBom.excerpt,
      wordCount: withoutBom.wordCount,
      charCount: withoutBom.charCount,
    });
    expect(extractMetadata('\uFEFF\uFEFF#тег').tags).toEqual([]);
    expect(extractMetadata('а\uFEFF#тег').tags).toEqual([]);
  });

  it('separates table cells with spaces in the search projection', () => {
    const metadata = extractMetadata('|одно|два|\n|---|---|\n|три|четыре|');

    expect(metadata.wordCount).toBe(4);
    expect(metadata.searchText).toBe('одно два три четыре');
  });

  it('keeps comment and processing-instruction contents only in search text', () => {
    const commentBlock = extractMetadata('<!-- #скрыто [[цель]] -->\n\n#видно');
    expect(commentBlock).toMatchObject({
      title: '#видно',
      excerpt: '',
      searchText: '#скрыто [[цель]] #видно',
      tags: [{ display: 'видно' }],
      links: [],
    });

    const inlineComment = extractMetadata('текст <!-- заметка --> конец');
    expect(inlineComment).toMatchObject({
      title: 'текст конец',
      excerpt: '',
      searchText: 'текст заметка конец',
      tags: [],
      links: [],
    });

    const processingInstruction = extractMetadata(
      '<? #скрыто [[цель]] ?>\n\n#видно',
    );
    expect(processingInstruction).toMatchObject({
      title: '#видно',
      excerpt: '',
      searchText: '#скрыто [[цель]] #видно',
      tags: [{ display: 'видно' }],
      links: [],
    });

    const inlineProcessingInstruction = extractMetadata(
      'текст <? заметка #скрыто [[цель]] ?> конец',
    );
    expect(inlineProcessingInstruction).toMatchObject({
      title: 'текст конец',
      excerpt: '',
      searchText: 'текст заметка #скрыто [[цель]] конец',
      tags: [],
      links: [],
    });

    const htmlBlock = extractMetadata(
      '<div>текст <!-- заметка #скрыто [[цель]] --> конец</div>',
    );
    expect(htmlBlock).toMatchObject({
      title: 'текст конец',
      excerpt: '',
      searchText: 'текст заметка #скрыто [[цель]] конец',
      tags: [],
      links: [],
    });
  });

  it.each([
    ['deep blockquotes', '> '.repeat(20_000) + '#тег'],
    ['deep nested lists', '- '.repeat(5_000) + '#тег'],
    ['100,000 asterisks', '*'.repeat(100_000)],
    ['100,000 opening brackets', '['.repeat(100_000)],
    ['100,000 wiki openers', '[['.repeat(100_000)],
    ['100,000 invalid tag prefixes', '#a/'.repeat(100_000)],
    ['1 MiB without spaces', 'x'.repeat(1_048_576)],
    ['1 MiB seeded Unicode', createSeededUnicodeText(1_048_576)],
  ])('handles hostile input under 2 seconds: %s', (_name, text) => {
    const start = performance.now();

    if (_name === '1 MiB seeded Unicode') {
      expect(text).toContain('🐈');
      expect(text).toContain('\r');
      expect(text).toContain('\u0000');
    }
    expect(() => extractMetadata(text)).not.toThrow();
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it('parses 50,000 characters within the 250 ms regression limit', () => {
    const sample = 'обычный текст #метка [[Заметка]]\n';
    const input = sample
      .repeat(Math.ceil(50_000 / sample.length))
      .slice(0, 50_000);
    const start = performance.now();
    extractMetadata(input);
    const duration = performance.now() - start;

    expect(duration).toBeLessThan(250);
  });
});

function createSeededUnicodeText(codeUnitLength: number): string {
  const alphabet = ['a', 'Ж', '🐈', '𝄞', '\r', '\u0000', '中'];
  const characters: string[] = [];
  let seed = 0x5eed1234;
  let length = 0;
  while (length < codeUnitLength) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const character = alphabet[(seed >>> 0) % alphabet.length]!;
    characters.push(character);
    length += character.length;
  }
  return characters.join('').slice(0, codeUnitLength);
}
