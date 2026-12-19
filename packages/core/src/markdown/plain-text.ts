import type { SyntaxNode, Tree } from '@lezer/common';

export type PlainTextMode = 'plain' | 'excerpt' | 'search';

export interface PlainTextOptions {
  mode?: PlainTextMode;
  excludeNode?: SyntaxNode;
  rootNode?: SyntaxNode;
}

const MARKER_NODE_NAMES = new Set([
  'CodeInfo',
  'HardBreak',
  'HorizontalRule',
  'LinkLabel',
  'LinkTitle',
  'TableDelimiter',
  'TaskMarker',
]);

export function toPlainText(
  text: string,
  tree: Tree,
  options: PlainTextOptions = {},
): string {
  const mode = options.mode ?? 'plain';
  return renderNode(
    text,
    options.rootNode ?? tree.topNode,
    mode,
    options.excludeNode,
  );
}

function renderNode(
  text: string,
  node: SyntaxNode,
  mode: PlainTextMode,
  excludeNode: SyntaxNode | undefined,
): string {
  if (
    excludeNode !== undefined &&
    node.name === excludeNode.name &&
    node.from === excludeNode.from &&
    node.to === excludeNode.to
  ) {
    return '';
  }
  if (MARKER_NODE_NAMES.has(node.name)) {
    return node.name === 'HardBreak' ? ' ' : '';
  }
  if (node.name === 'HTMLTag') {
    return '';
  }
  if (node.name === 'HTMLBlock') {
    return stripHtmlMarkup(text.slice(node.from, node.to));
  }
  if (node.name === 'Escape') {
    return text.slice(node.from + 1, node.to);
  }
  if (node.name === 'LinkReference') {
    if (mode !== 'search') {
      return '';
    }
    const destinations = descendantText(text, node, 'URL');
    return destinations.length === 0 ? '' : ` ${destinations}`;
  }
  if (node.name === 'URL') {
    if (hasAncestor(node, 'Image')) {
      return '';
    }
    if (mode !== 'search' && hasAncestor(node, 'Link')) {
      return '';
    }
    const value = text.slice(node.from, node.to);
    return mode === 'search' && hasAncestor(node, 'Link') ? ` ${value}` : value;
  }
  if (
    node.name.endsWith('Mark') &&
    node.name !== 'TagMark' &&
    !(mode === 'excerpt' && node.name === 'WikiLinkMark')
  ) {
    return '';
  }
  if (
    node.name === 'WikiLink' &&
    (mode === 'excerpt' ||
      hasAncestor(node, 'Link') ||
      hasAncestor(node, 'Image'))
  ) {
    return text.slice(node.from, node.to);
  }

  const chunks: string[] = [];
  let position = node.from;
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    chunks.push(renderGap(text, position, child.from, node));
    chunks.push(renderNode(text, child, mode, excludeNode));
    position = child.to;
  }
  chunks.push(renderGap(text, position, node.to, node));
  return chunks.join('');
}

function renderGap(
  text: string,
  from: number,
  to: number,
  parent: SyntaxNode,
): string {
  const gap = text.slice(from, to);
  return parent.name === 'SetextHeading1' && hasAncestor(parent, 'Blockquote')
    ? stripSetextQuoteMarker(gap)
    : gap;
}

function stripSetextQuoteMarker(text: string): string {
  const chunks: string[] = [];
  let position = 0;

  while (position < text.length) {
    const current = text[position];
    if (current === undefined) {
      break;
    }
    if (current !== '\n' && current !== '\r') {
      chunks.push(current);
      position += 1;
      continue;
    }

    chunks.push(current);
    position += 1;
    if (current === '\r' && text[position] === '\n') {
      chunks.push('\n');
      position += 1;
    }

    while (text[position] === ' ' || text[position] === '\t') {
      position += 1;
    }
    if (text[position] === '>') {
      position += 1;
      while (text[position] === ' ' || text[position] === '\t') {
        position += 1;
      }
    }
  }

  return chunks.join('');
}

function descendantText(text: string, node: SyntaxNode, name: string): string {
  const urls: string[] = [];
  const visit = (current: SyntaxNode) => {
    if (current.name === name) {
      urls.push(text.slice(current.from, current.to));
      return;
    }
    for (
      let child = current.firstChild;
      child !== null;
      child = child.nextSibling
    ) {
      visit(child);
    }
  };
  visit(node);
  return urls.join(' ');
}

function hasAncestor(node: SyntaxNode, name: string): boolean {
  for (let current = node.parent; current !== null; current = current.parent) {
    if (current.name === name) {
      return true;
    }
  }
  return false;
}

function stripHtmlMarkup(source: string): string {
  const chunks: string[] = [];
  let position = 0;
  let textStart = 0;

  while (position < source.length) {
    if (source[position] !== '<') {
      position += 1;
      continue;
    }

    if (source.startsWith('<!--', position)) {
      const commentEnd = source.indexOf('-->', position + 4);
      if (commentEnd === -1) {
        chunks.push(source.slice(textStart, position));
        textStart = source.length;
        break;
      }
      chunks.push(source.slice(textStart, position));
      position = commentEnd + 3;
      textStart = position;
      continue;
    }

    if (!isHtmlTagStart(source, position)) {
      position += 1;
      continue;
    }

    const tagEnd = findHtmlTagEnd(source, position + 1);
    if (tagEnd === -1) {
      position += 1;
      continue;
    }

    chunks.push(source.slice(textStart, position));
    position = tagEnd;
    textStart = position;
  }

  chunks.push(source.slice(textStart));
  return chunks.join('');
}

function isHtmlTagStart(source: string, position: number): boolean {
  const next = source.charCodeAt(position + 1);
  return (
    (next >= 65 && next <= 90) ||
    (next >= 97 && next <= 122) ||
    next === 33 ||
    next === 47 ||
    next === 63
  );
}

function findHtmlTagEnd(source: string, from: number): number {
  let quote = 0;
  for (let position = from; position < source.length; position += 1) {
    const current = source.charCodeAt(position);
    if (quote !== 0) {
      if (current === quote) {
        quote = 0;
      }
    } else if (current === 34 || current === 39) {
      quote = current;
    } else if (current === 62) {
      return position + 1;
    }
  }
  return -1;
}
