import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  extractMetadata,
  foldForSearch,
  normalizeKey,
} from '../src/markdown/metadata.js';

describe('Markdown metadata', () => {
  it('normalizes keys without folding ё and folds only for search', () => {
    expect(normalizeKey('  Cafe\u0301\tЁЖ\nРабота  ')).toBe('café ёж работа');
    expect(normalizeKey('a\u0085b\u00a0c')).toBe('a b c');
    expect(normalizeKey('Ёж')).not.toBe(normalizeKey('Еж'));
    expect(foldForSearch('Ёлка и ёж')).toBe('Елка и еж');
  });

  it('extracts the first H1, leaves preceding text in the excerpt, and folds FTS text', () => {
    const metadata = extractMetadata(
      'До заголовка\n\n# **Ёж**\nПосле заголовка #Метка',
    );

    expect(metadata).toMatchObject({
      title: 'Ёж',
      titleKey: 'ёж',
      excerpt: 'До заголовка После заголовка #Метка',
      plainText: 'До заголовка Ёж После заголовка #Метка',
      searchTitle: 'Еж',
      searchText: 'До заголовка Еж После заголовка #Метка',
      searchTags: 'Метка',
    });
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

  it('limits fallback titles and excerpts by Unicode code points, not UTF-16 units', () => {
    const text = `${'ж'.repeat(239)}🐈${'ё'.repeat(20)}`;
    const metadata = extractMetadata(text);

    expect([...metadata.title]).toHaveLength(200);
    expect([...metadata.excerpt]).toHaveLength(240);
    expect(metadata.excerpt.endsWith('🐈')).toBe(true);

    const longHeading = extractMetadata(`# ${'т'.repeat(250)}`);
    expect([...longHeading.title]).toHaveLength(250);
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
      { source: '[[[a]]]', visible: '[[[a]]]' },
    ]) {
      const metadata = extractMetadata(source);

      expect(metadata.links).toEqual([]);
      expect(metadata.plainText).toBe(visible);
    }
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

  it('does not throw on empty, incomplete, or fixed-seed 1 MiB input', () => {
    expect(() => extractMetadata('')).not.toThrow();
    expect(() => extractMetadata('[[ #tag ` ```\n#code')).not.toThrow();

    const alphabet = ['a', 'б', '0', ' ', '#', '[', ']', '`', '\\', '\n', '🐈'];
    const characters: string[] = [];
    let seed = 0x5eed1234;
    let length = 0;
    while (length < 1_048_576) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const character = alphabet[(seed >>> 0) % alphabet.length]!;
      characters.push(character);
      length += character.length;
    }
    const randomText = characters.join('').slice(0, 1_048_576);

    expect(() => extractMetadata(randomText)).not.toThrow();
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
