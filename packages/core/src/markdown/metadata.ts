import type { SyntaxNode, Tree } from '@lezer/common';
import {
  isProtected,
  markdownParser,
  TAG_NODE_NAME,
  WIKI_LINK_NODE_NAME,
} from './parser.js';
import { toPlainText } from './plain-text.js';

export interface NoteMetadata {
  title: string;
  titleKey: string;
  excerpt: string;
  plainText: string;
  searchTitle: string;
  searchText: string;
  searchTags: string;
  tags: { key: string; display: string; from: number; to: number }[];
  tagKeys: string[];
  links: { target: string; targetKey: string; from: number; to: number }[];
  wordCount: number;
  charCount: number;
  openTaskCount: number;
}

const HEADING_NODE_NAMES = new Set(['ATXHeading1', 'SetextHeading1']);
const WORD_PATTERN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const WHITESPACE_PATTERN = /\p{White_Space}+/gu;
const TRIM_WHITESPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;

export function normalizeKey(value: string): string {
  return value
    .normalize('NFC')
    .replace(WHITESPACE_PATTERN, ' ')
    .trim()
    .toLowerCase();
}

export function foldForSearch(text: string): string {
  return text.replace(/[Ёё]/gu, (character) => (character === 'Ё' ? 'Е' : 'е'));
}

export function extractMetadata(text: string): NoteMetadata {
  const tree = markdownParser.parse(text);
  const headings: SyntaxNode[] = [];
  const tags: NoteMetadata['tags'] = [];
  const links: NoteMetadata['links'] = [];
  let openTaskCount = 0;

  visit(tree, (node) => {
    if (
      node.name === 'TaskMarker' &&
      !isProtected(node) &&
      text.slice(node.from, node.to) === '[ ]'
    ) {
      openTaskCount += 1;
    }
    if (HEADING_NODE_NAMES.has(node.name)) {
      headings.push(node);
    }
    if (node.name !== TAG_NODE_NAME && node.name !== WIKI_LINK_NODE_NAME) {
      return;
    }
    if (isProtected(node)) {
      return;
    }
    if (node.name === TAG_NODE_NAME) {
      const token = text.slice(node.from, node.to);
      const display = token.slice(1);
      tags.push({
        key: normalizeKey(display),
        display,
        from: node.from,
        to: node.to,
      });
    } else if (node.name === WIKI_LINK_NODE_NAME) {
      const target = text
        .slice(node.from + 2, node.to - 2)
        .replace(TRIM_WHITESPACE, '');
      links.push({
        target,
        targetKey: normalizeKey(target),
        from: node.from,
        to: node.to,
      });
    }
  });

  let title = '';
  let selectedHeading: SyntaxNode | undefined;
  for (const heading of headings) {
    const candidate = collapseWhitespace(
      toPlainText(text, tree, { rootNode: heading }),
    );
    if (candidate.length > 0) {
      title = candidate;
      selectedHeading = heading;
      break;
    }
  }

  const plainProjection = toPlainText(text, tree);
  if (selectedHeading === undefined) {
    title = firstNonEmptyLine(plainProjection);
    title = truncateCodePoints(title, 200);
  }

  const plainText = collapseWhitespace(
    toPlainText(text, tree, { mode: 'search' }),
  );
  const uniqueTags = new Map<string, string>();
  for (const tag of tags) {
    if (!uniqueTags.has(tag.key)) {
      uniqueTags.set(tag.key, tag.display);
    }
  }
  const words = plainText.match(WORD_PATTERN);

  return {
    title,
    titleKey: normalizeKey(title),
    excerpt: truncateCodePoints(
      collapseWhitespace(
        toPlainText(text, tree, {
          mode: 'excerpt',
          ...(selectedHeading === undefined
            ? {}
            : { excludeNode: selectedHeading }),
        }),
      ),
      240,
    ),
    plainText,
    searchTitle: foldForSearch(title),
    searchText: foldForSearch(plainText),
    searchTags: foldForSearch([...uniqueTags.values()].join(' ')),
    tags,
    tagKeys: [...uniqueTags.keys()],
    links,
    wordCount: words?.length ?? 0,
    charCount: [...plainText].length,
    openTaskCount,
  };
}

function visit(tree: Tree, callback: (node: SyntaxNode) => void): void {
  const cursor = tree.cursor();
  do {
    callback(cursor.node);
  } while (cursor.next());
}

function collapseWhitespace(value: string): string {
  return value.replace(WHITESPACE_PATTERN, ' ').trim();
}

function firstNonEmptyLine(value: string): string {
  for (const line of value.split(/\r\n|\r|\n/u)) {
    const candidate = collapseWhitespace(line);
    if (candidate.length > 0) {
      return candidate;
    }
  }
  return '';
}

function truncateCodePoints(value: string, limit: number): string {
  return [...value].slice(0, limit).join('');
}
