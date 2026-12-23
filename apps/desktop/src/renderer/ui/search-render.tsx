import type { ReactNode } from 'react';
import { findSearchMatchRanges } from '@chernovik/core/markdown';

export interface SearchSnippetSegment {
  text: string;
  highlighted: boolean;
}

export function parseSearchSnippet(snippet: string): SearchSnippetSegment[] {
  const segments: SearchSnippetSegment[] = [];
  let cursor = 0;

  while (cursor < snippet.length) {
    const start = snippet.indexOf('\u0002', cursor);
    if (start < 0) {
      appendSegment(segments, snippet.slice(cursor), false);
      break;
    }
    const end = snippet.indexOf('\u0003', start + 1);
    if (end < 0) {
      appendSegment(segments, snippet.slice(cursor), false);
      break;
    }
    appendSegment(segments, snippet.slice(cursor, start), false);
    appendSegment(segments, snippet.slice(start + 1, end), true);
    cursor = end + 1;
  }

  return segments;
}

export function renderSearchSnippet(
  snippet: string,
  terms: readonly string[],
): ReactNode {
  return parseSearchSnippet(snippet).map((segment, index) => (
    <span key={index}>
      {segment.highlighted
        ? renderHighlightedText(segment.text, terms)
        : segment.text}
    </span>
  ));
}

export function renderSearchTitle(
  title: string,
  terms: readonly string[],
): ReactNode {
  return renderHighlightedText(title, terms);
}

function renderHighlightedText(
  text: string,
  terms: readonly string[],
): ReactNode {
  const ranges = findSearchMatchRanges(text, terms);
  if (ranges.length === 0) {
    return text;
  }

  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const [index, range] of ranges.entries()) {
    if (range.from > cursor) {
      nodes.push(text.slice(cursor, range.from));
    }
    nodes.push(
      <mark key={`${range.from}-${index}`}>
        {text.slice(range.from, range.to)}
      </mark>,
    );
    cursor = range.to;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

function appendSegment(
  segments: SearchSnippetSegment[],
  text: string,
  highlighted: boolean,
): void {
  if (text.length > 0) {
    segments.push({ text, highlighted });
  }
}
