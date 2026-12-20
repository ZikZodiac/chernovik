import type { SyntaxNode } from '@lezer/common';
import {
  GFM,
  parser as commonMarkParser,
  type InlineContext,
  type InlineParser,
  type MarkdownConfig,
} from '@lezer/markdown';

export const TAG_NODE_NAME = 'Tag';
export const TAG_MARK_NODE_NAME = 'TagMark';
export const WIKI_LINK_NODE_NAME = 'WikiLink';
export const WIKI_LINK_MARK_NODE_NAME = 'WikiLinkMark';
export const WIKI_LINK_TARGET_NODE_NAME = 'WikiLinkTarget';
/**
 * Marks only the opening `[[` of malformed input so the remainder can be
 * parsed normally. Metadata extraction and editors must ignore it as a link
 * while preserving its text as visible content.
 */
export const INVALID_WIKI_LINK_NODE_NAME = 'InvalidWikiLink';

const TAG_CHARACTER = /^[\p{L}\p{N}\p{M}_/-]$/u;
const TAG_LETTER = /\p{L}/u;
const TRIM_WHITESPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;
const MAX_WIKI_TARGET_CODE_POINTS = 512;
const PROTECTED_NODE_NAMES = new Set([
  'CodeBlock',
  'FencedCode',
  'InlineCode',
  'HTMLBlock',
  'HTMLTag',
  'Image',
  'Link',
  'LinkReference',
  'Autolink',
  'URL',
  'CommentBlock',
  'ProcessingInstructionBlock',
  'Comment',
  'ProcessingInstruction',
]);

const tagParser: InlineParser = {
  name: 'ChernovikTag',
  parse(context, next, position) {
    if (next !== 35 || !hasTagBoundary(context, position)) {
      return -1;
    }

    const token = readTag(context, position + 1);
    if (
      token === null ||
      token.value.endsWith('-') ||
      token.value.endsWith('/') ||
      token.value.split('/').some((segment) => segment.length === 0) ||
      !TAG_LETTER.test(token.value)
    ) {
      return -1;
    }

    const marker = context.elt(TAG_MARK_NODE_NAME, position, position + 1);
    return context.addElement(
      context.elt(TAG_NODE_NAME, position, token.to, [marker]),
    );
  },
};

const wikiLinkParser: InlineParser = {
  name: 'ChernovikWikiLink',
  before: 'Link',
  parse(context, next, position) {
    if (next !== 91 || context.char(position + 1) !== 91) {
      return -1;
    }

    const scan = scanWikiLink(context, position + 2);
    if (!scan.valid) {
      return context.addElement(
        context.elt(INVALID_WIKI_LINK_NODE_NAME, position, scan.to),
      );
    }

    return context.addElement(
      context.elt(WIKI_LINK_NODE_NAME, position, scan.to, [
        context.elt(WIKI_LINK_MARK_NODE_NAME, position, position + 2),
        context.elt(WIKI_LINK_TARGET_NODE_NAME, position + 2, scan.close),
        context.elt(WIKI_LINK_MARK_NODE_NAME, scan.close, scan.to),
      ]),
    );
  },
};

export const tagExtension: MarkdownConfig = {
  defineNodes: [TAG_NODE_NAME, TAG_MARK_NODE_NAME],
  parseInline: [tagParser],
};

export const wikiLinkExtension: MarkdownConfig = {
  defineNodes: [
    WIKI_LINK_NODE_NAME,
    WIKI_LINK_MARK_NODE_NAME,
    WIKI_LINK_TARGET_NODE_NAME,
    INVALID_WIKI_LINK_NODE_NAME,
  ],
  parseInline: [wikiLinkParser],
};

export const markdownParser = commonMarkParser.configure([
  GFM,
  tagExtension,
  wikiLinkExtension,
]);

export function isValidWikiTarget(target: string): boolean {
  let length = 0;
  for (const character of target) {
    if (
      !isValidWikiTargetCharacter(character) ||
      ++length > MAX_WIKI_TARGET_CODE_POINTS
    ) {
      return false;
    }
  }
  return target.replace(TRIM_WHITESPACE, '').length > 0;
}

export function isProtected(node: SyntaxNode): boolean {
  for (let current: SyntaxNode | null = node; current !== null;) {
    if (PROTECTED_NODE_NAMES.has(current.name)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

function hasTagBoundary(context: InlineContext, position: number): boolean {
  if (position === 0) {
    return true;
  }

  const previous = context.char(position - 1);
  if (position === 1 && previous === 0xfeff) {
    // Ignore only a single BOM at source offset 0 for the line-start boundary.
    return true;
  }
  if (!Number.isFinite(previous) || previous < 0) {
    return true;
  }
  if (previous === 92) {
    return false;
  }

  return (
    isUnicodeWhitespace(previous) ||
    previous === 40 ||
    previous === 171 ||
    previous === 34 ||
    previous === 8220 ||
    previous === 42 ||
    previous === 126
  );
}

function isUnicodeWhitespace(codePoint: number): boolean {
  return (
    (codePoint >= 0x0009 && codePoint <= 0x000d) ||
    codePoint === 0x0020 ||
    codePoint === 0x0085 ||
    codePoint === 0x00a0 ||
    codePoint === 0x1680 ||
    (codePoint >= 0x2000 && codePoint <= 0x200a) ||
    codePoint === 0x2028 ||
    codePoint === 0x2029 ||
    codePoint === 0x202f ||
    codePoint === 0x205f ||
    codePoint === 0x3000
  );
}

function readTag(
  context: InlineContext,
  from: number,
): { value: string; to: number; length: number } | null {
  let position = from;
  let value = '';
  // `length` counts Unicode code points in the path, excluding the leading `#`.
  let length = 0;

  while (position < context.end) {
    const localPosition = position - context.offset;
    const codePoint = context.text.codePointAt(localPosition);
    if (codePoint === undefined) {
      break;
    }

    const character = String.fromCodePoint(codePoint);
    if (!TAG_CHARACTER.test(character)) {
      break;
    }

    value += character;
    length += 1;
    if (length > 128) {
      return null;
    }
    position += character.length;
  }

  return length === 0 ? null : { value, to: position, length };
}

function scanWikiLink(
  context: InlineContext,
  from: number,
): { close: number; to: number; valid: true } | { to: number; valid: false } {
  let length = 0;
  for (let position = from; position < context.end;) {
    const codePoint = context.char(position);
    if (codePoint === 93) {
      if (context.char(position + 1) === 93) {
        const target = context.slice(from, position);
        return isValidWikiTarget(target)
          ? { close: position, to: position + 2, valid: true }
          : { to: from, valid: false };
      }
    }
    if (length === MAX_WIKI_TARGET_CODE_POINTS) {
      return { to: from, valid: false };
    }
    const character = String.fromCodePoint(codePoint);
    if (!isValidWikiTargetCharacter(character)) {
      return { to: from, valid: false };
    }
    length += 1;
    const nextCodeUnit = context.char(position + 1);
    position +=
      codePoint >= 0xd800 &&
      codePoint <= 0xdbff &&
      nextCodeUnit >= 0xdc00 &&
      nextCodeUnit <= 0xdfff
        ? 2
        : 1;
  }
  return { to: from, valid: false };
}

function isValidWikiTargetCharacter(character: string): boolean {
  return (
    character !== '[' &&
    character !== ']' &&
    character !== '\n' &&
    character !== '\r'
  );
}
