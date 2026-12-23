import { foldForSearch } from './metadata.js';

export interface SearchMatchRange {
  from: number;
  to: number;
}

const searchTokenPattern = /[\p{L}\p{N}]+/gu;
const combiningMarkPattern = /\p{M}/u;

export function normalizeSearchText(text: string): string {
  return foldForSearch(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC');
}

export function tokenizeSearchQuery(query: string): string[] {
  return normalizeSearchText(query).match(searchTokenPattern) ?? [];
}

export function findSearchMatchRanges(
  text: string,
  terms: readonly string[],
  prefix = true,
): SearchMatchRange[] {
  const normalizedTerms = terms.flatMap((term) => tokenizeSearchQuery(term));
  if (normalizedTerms.length === 0) {
    return [];
  }

  const ranges: SearchMatchRange[] = [];
  for (const match of iterateSearchWords(text)) {
    const matchingTermLength = normalizedTerms.reduce((longest, term) => {
      const matches = prefix
        ? match.word.startsWith(term)
        : match.word === term;
      return matches
        ? Math.max(longest, prefix ? term.length : match.word.length)
        : longest;
    }, 0);
    if (matchingTermLength > 0) {
      ranges.push({
        from: match.from,
        to: prefix
          ? findSourcePrefixEnd(text, match.from, match.to, matchingTermLength)
          : match.to,
      });
    }
  }

  return mergeSearchRanges(ranges);
}

export function findFirstSearchMatchRange(
  text: string,
  terms: readonly string[],
  prefix = true,
): SearchMatchRange | undefined {
  const normalizedTerms = terms.flatMap((term) => tokenizeSearchQuery(term));
  if (normalizedTerms.length === 0) {
    return undefined;
  }

  for (const match of iterateSearchWords(text)) {
    if (
      normalizedTerms.some((term) =>
        prefix ? match.word.startsWith(term) : match.word === term,
      )
    ) {
      return { from: match.from, to: match.to };
    }
  }
  return undefined;
}

function* iterateSearchWords(
  text: string,
): Generator<{ word: string; from: number; to: number }> {
  for (const match of text.matchAll(searchTokenPattern)) {
    const from = match.index;
    let to = from + match[0].length;
    if (latinScriptPattern.test(match[0])) {
      while (to < text.length) {
        const codePoint = text.codePointAt(to);
        if (codePoint === undefined) {
          break;
        }
        const character = String.fromCodePoint(codePoint);
        if (!combiningMarkPattern.test(character)) {
          break;
        }
        to += character.length;
      }
    }
    const normalizedWords =
      normalizeSearchText(text.slice(from, to)).match(searchTokenPattern) ?? [];
    for (const word of normalizedWords) {
      yield { word, from, to };
    }
  }
}

function findSourcePrefixEnd(
  text: string,
  from: number,
  to: number,
  normalizedLength: number,
): number {
  let cursor = from;
  let matchedLength = 0;
  while (cursor < to && matchedLength < normalizedLength) {
    const clusterStart = cursor;
    const codePoint = text.codePointAt(cursor);
    if (codePoint === undefined) {
      break;
    }
    cursor += codePoint > 0xffff ? 2 : 1;
    while (cursor < to) {
      const nextCodePoint = text.codePointAt(cursor);
      if (
        nextCodePoint === undefined ||
        !combiningMarkPattern.test(String.fromCodePoint(nextCodePoint))
      ) {
        break;
      }
      cursor += nextCodePoint > 0xffff ? 2 : 1;
    }
    matchedLength += normalizeSearchText(
      text.slice(clusterStart, cursor),
    ).length;
  }
  return cursor;
}

function mergeSearchRanges(
  ranges: readonly SearchMatchRange[],
): SearchMatchRange[] {
  const merged: SearchMatchRange[] = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

const latinScriptPattern = /\p{Script=Latin}/u;
