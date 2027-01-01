import type { SyntaxNode, Tree, TreeCursor } from '@lezer/common';

export type PlainTextMode = 'plain' | 'excerpt' | 'search';

export interface TextRange {
  from: number;
  to: number;
}

export interface PlainTextOptions {
  mode?: PlainTextMode;
  excludeNode?: SyntaxNode;
  excludeRange?: TextRange;
  range?: TextRange;
  rootNode?: SyntaxNode;
}

const MARKER_NODE_NAMES = new Set([
  'CodeInfo',
  'HardBreak',
  'HorizontalRule',
  'LinkLabel',
  'LinkTitle',
  'TaskMarker',
]);
const COMMENT_NODE_NAMES = new Set([
  'CommentBlock',
  'ProcessingInstructionBlock',
  'Comment',
  'ProcessingInstruction',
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
    options.range,
    options.excludeRange,
  );
}

function renderNode(
  text: string,
  node: SyntaxNode,
  mode: PlainTextMode,
  excludeNode: SyntaxNode | undefined,
  range: TextRange | undefined,
  excludeRange: TextRange | undefined,
): string {
  interface Frame {
    cursor: TreeCursor | null;
    node: SyntaxNode;
    from: number;
    to: number;
    position: number;
    stage: 'enter' | 'children';
  }

  const rootFrom = Math.max(node.from, range?.from ?? node.from);
  const rootTo = Math.min(node.to, range?.to ?? node.to);
  const frames: Frame[] = [
    {
      cursor: null,
      node,
      from: rootFrom,
      to: rootTo,
      position: rootFrom,
      stage: 'enter',
    },
  ];
  const chunks: string[] = [];
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    if (frame === undefined) {
      break;
    }

    if (frame.from >= frame.to) {
      frames.pop();
      continue;
    }

    if (frame.stage === 'enter') {
      const special = renderSpecialNode(
        text,
        frame.node,
        mode,
        excludeNode,
        frame.from,
        frame.to,
        excludeRange,
      );
      if (special !== undefined) {
        chunks.push(special);
        frames.pop();
        continue;
      }

      const cursor = frame.node.cursor();
      let hasChild = cursor.firstChild();
      while (hasChild && cursor.to <= frame.from) {
        hasChild = cursor.nextSibling();
      }
      if (!hasChild || cursor.from >= frame.to) {
        chunks.push(
          renderGap(text, frame.from, frame.to, frame.node, excludeRange),
        );
        frames.pop();
        continue;
      }

      frame.cursor = cursor;
      frame.stage = 'children';
      const child = cursor.node;
      const childFrom = Math.max(frame.from, child.from);
      const childTo = Math.min(frame.to, child.to);
      chunks.push(
        renderGap(text, frame.from, childFrom, frame.node, excludeRange),
      );
      frame.position = childTo;
      frames.push({
        cursor: null,
        node: child,
        from: childFrom,
        to: childTo,
        position: childFrom,
        stage: 'enter',
      });
      continue;
    }

    const cursor = frame.cursor;
    if (cursor === null) {
      chunks.push(
        renderGap(text, frame.position, frame.to, frame.node, excludeRange),
      );
      frames.pop();
      continue;
    }

    let hasSibling = cursor.nextSibling();
    while (hasSibling && cursor.to <= frame.position) {
      hasSibling = cursor.nextSibling();
    }
    if (hasSibling && cursor.from < frame.to) {
      const child = cursor.node;
      const childFrom = Math.max(frame.position, child.from);
      const childTo = Math.min(frame.to, child.to);
      chunks.push(
        renderGap(text, frame.position, childFrom, frame.node, excludeRange),
      );
      frame.position = childTo;
      frames.push({
        cursor: null,
        node: child,
        from: childFrom,
        to: childTo,
        position: childFrom,
        stage: 'enter',
      });
      continue;
    }

    chunks.push(
      renderGap(text, frame.position, frame.to, frame.node, excludeRange),
    );
    frames.pop();
  }
  return chunks.join('');
}

function renderSpecialNode(
  text: string,
  node: SyntaxNode,
  mode: PlainTextMode,
  excludeNode: SyntaxNode | undefined,
  from: number,
  to: number,
  excludeRange: TextRange | undefined,
): string | undefined {
  if (
    excludeRange !== undefined &&
    excludeRange.from <= from &&
    excludeRange.to >= to
  ) {
    return '';
  }
  if (
    excludeNode !== undefined &&
    node.name === excludeNode.name &&
    node.from === excludeNode.from &&
    node.to === excludeNode.to
  ) {
    return '';
  }
  if (node.name === 'TableDelimiter') {
    return ' ';
  }
  if (MARKER_NODE_NAMES.has(node.name)) {
    return node.name === 'HardBreak' ? ' ' : '';
  }
  if (node.name === 'HTMLTag') {
    return '';
  }
  if (node.name === 'HTMLBlock') {
    return stripHtmlMarkup(
      sliceExcludingRange(text, from, to, excludeRange),
      mode,
    );
  }
  if (COMMENT_NODE_NAMES.has(node.name)) {
    if (mode !== 'search') {
      return '';
    }
    return stripDelimitedContent(
      text.slice(node.from, node.to),
      node.name.includes('ProcessingInstruction') ? '<?' : '<!--',
      node.name.includes('ProcessingInstruction') ? '?>' : '-->',
    );
  }
  if (node.name === 'Escape') {
    return sliceExcludingRange(
      text,
      Math.max(from, node.from + 1),
      to,
      excludeRange,
    );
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
    const value = sliceExcludingRange(text, from, to, excludeRange);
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
    return sliceExcludingRange(text, from, to, excludeRange);
  }
  return undefined;
}

function renderGap(
  text: string,
  from: number,
  to: number,
  parent: SyntaxNode,
  excludeRange: TextRange | undefined,
): string {
  const gap = sliceExcludingRange(text, from, to, excludeRange);
  return parent.name === 'SetextHeading1' && hasAncestor(parent, 'Blockquote')
    ? stripSetextQuoteMarker(gap)
    : gap;
}

function sliceExcludingRange(
  text: string,
  from: number,
  to: number,
  excludeRange: TextRange | undefined,
): string {
  if (
    excludeRange === undefined ||
    excludeRange.to <= from ||
    excludeRange.from >= to
  ) {
    return text.slice(from, to);
  }
  return (
    text.slice(from, Math.max(from, excludeRange.from)) +
    text.slice(Math.min(to, excludeRange.to), to)
  );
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
  const cursor = node.cursor();
  while (true) {
    if (cursor.name === name) {
      urls.push(text.slice(cursor.from, cursor.to));
    }
    if (!cursor.next(cursor.name !== name)) {
      break;
    }
  }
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

function stripHtmlMarkup(source: string, mode: PlainTextMode): string {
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
      chunks.push(source.slice(textStart, position));
      if (mode === 'search') {
        chunks.push(
          source.slice(
            position + 4,
            commentEnd === -1 ? source.length : commentEnd,
          ),
        );
      }
      if (commentEnd === -1) {
        textStart = source.length;
        break;
      }
      position = commentEnd + 3;
      textStart = position;
      continue;
    }

    if (source.startsWith('<?', position)) {
      const instructionEnd = source.indexOf('?>', position + 2);
      chunks.push(source.slice(textStart, position));
      if (mode === 'search') {
        chunks.push(
          source.slice(
            position + 2,
            instructionEnd === -1 ? source.length : instructionEnd,
          ),
        );
      }
      if (instructionEnd === -1) {
        textStart = source.length;
        break;
      }
      position = instructionEnd + 2;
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

function stripDelimitedContent(
  source: string,
  opening: string,
  closing: string,
): string {
  const from = source.startsWith(opening) ? opening.length : 0;
  const to = source.endsWith(closing)
    ? source.length - closing.length
    : source.length;
  return source.slice(from, Math.max(from, to));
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
