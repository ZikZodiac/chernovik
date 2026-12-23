import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  parseSearchSnippet,
  renderSearchSnippet,
  renderSearchTitle,
} from '../src/renderer/ui/search-render.js';

describe('search result rendering', () => {
  it('parses plain and highlighted snippet segments', () => {
    expect(parseSearchSnippet('До \u0002совпадение\u0003 после')).toEqual([
      { text: 'До ', highlighted: false },
      { text: 'совпадение', highlighted: true },
      { text: ' после', highlighted: false },
    ]);
  });

  it('preserves unmatched and embedded control characters as React text', () => {
    const snippet = 'до \u0002без закрытия';
    expect(parseSearchSnippet(snippet)).toEqual([
      { text: snippet, highlighted: false },
    ]);
    expect(parseSearchSnippet('\u0003 отдельно')).toEqual([
      { text: '\u0003 отдельно', highlighted: false },
    ]);
    expect(renderSearchSnippet(snippet, [])).toBeTruthy();
    expect(parseSearchSnippet('')).toEqual([]);
    expect(() =>
      renderSearchSnippet('literal \u0002 marker \u0003 in note text', []),
    ).not.toThrow();
  });

  it('renders title matches with shared Unicode normalization and without HTML', () => {
    const rendered = renderSearchTitle('CAFÉ и Ёлка', ['cafe', 'ел']);

    expect(rendered).toHaveLength(4);
    expect(rendered[0]).toMatchObject({ props: { children: 'CAFÉ' } });
    expect(rendered[1]).toBe(' и ');
    expect(rendered[2]).toMatchObject({ props: { children: 'Ёл' } });
    expect(rendered[3]).toBe('ка');
  });

  it('renders only the typed prefix in a matching title and snippet', () => {
    expect(
      renderToStaticMarkup(<>{renderSearchTitle('Магазин', ['мага'])}</>),
    ).toBe('<mark>Мага</mark>зин');
    expect(
      renderToStaticMarkup(
        <>{renderSearchSnippet('\u0002Магазин\u0003', ['мага'])}</>,
      ),
    ).toBe('<span><mark>Мага</mark>зин</span>');
  });
});
