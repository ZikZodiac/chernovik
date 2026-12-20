import { markdownParser } from '../markdown/parser.js';
import type { NoteMetadata } from '../markdown/metadata.js';
import { toPlainText } from '../markdown/plain-text.js';
import type { TextEdit } from '../text-edit.js';

export interface LinkResolution {
  targetKey: string;
  status: 'resolved' | 'unresolved';
  noteId?: string;
  ambiguous: boolean;
}

export interface ResolvedNoteLink extends LinkResolution {
  target: string;
  from: number;
  to: number;
}

export interface BacklinkRecord {
  id: string;
  title: string;
  titleKey: string;
  excerpt: string;
  createdAt: number;
  updatedAt: number;
  isPinned: boolean;
  isFavorite: boolean;
  isArchived: boolean;
  trashedAt: number | null;
  target: string;
  targetKey: string;
  from: number;
  to: number;
  context: string;
}

export interface UnresolvedLink {
  noteId: string;
  targetKey: string;
}

export interface PropagateTitleChangeInput {
  noteId: string;
  oldTitle: string;
  newTitle: string;
}

export interface PropagateTitleChangePlan {
  affectedNoteCount: number;
  affectedLinkCount: number;
  warning?: 'ambiguous' | 'invalid_target';
}

export interface PropagateTitleChangeResult {
  affectedNoteIds: string[];
  warning?: 'ambiguous' | 'invalid_target';
}

export function buildTitleChangeEdits(
  text: string,
  metadata: NoteMetadata,
  oldKey: string,
  newTitle: string,
): TextEdit[] {
  const edits: TextEdit[] = [];
  for (const link of metadata.links) {
    if (link.targetKey !== oldKey) {
      continue;
    }

    const contentStart = link.from + 2;
    const contentEnd = link.to - 2;
    const content = text.slice(contentStart, contentEnd);
    const leadingLength = getLeadingWhitespaceLength(content);
    const trailingLength = getTrailingWhitespaceLength(content);
    const from = contentStart + leadingLength;
    const to = contentEnd - trailingLength;
    if (from <= to) {
      edits.push({ from, to, insert: newTitle });
    }
  }
  return edits;
}

export function getBacklinkContext(
  text: string,
  from: number,
  to: number,
): string {
  let contextStart = from;
  for (let count = 0; count < 80 && contextStart > 0; count += 1) {
    contextStart = previousCodePointStart(text, contextStart);
  }

  let contextEnd = to;
  for (let count = 0; count < 80 && contextEnd < text.length; count += 1) {
    contextEnd = nextCodePointEnd(text, contextEnd);
  }

  const contextText = text.slice(contextStart, contextEnd);
  const tree = markdownParser.parse(contextText);
  return toPlainText(contextText, tree)
    .replace(/\p{White_Space}+/gu, ' ')
    .trim();
}

function getLeadingWhitespaceLength(value: string): number {
  let length = 0;
  for (const character of value) {
    if (!isUnicodeWhitespace(character)) {
      break;
    }
    length += character.length;
  }
  return length;
}

function getTrailingWhitespaceLength(value: string): number {
  let length = 0;
  for (const character of [...value].reverse()) {
    if (!isUnicodeWhitespace(character)) {
      break;
    }
    length += character.length;
  }
  return length;
}

function isUnicodeWhitespace(character: string): boolean {
  return /^\p{White_Space}$/u.test(character);
}

function previousCodePointStart(text: string, boundary: number): number {
  const last = text.charCodeAt(boundary - 1);
  const previous = text.charCodeAt(boundary - 2);
  return last >= 0xdc00 &&
    last <= 0xdfff &&
    previous >= 0xd800 &&
    previous <= 0xdbff
    ? boundary - 2
    : boundary - 1;
}

function nextCodePointEnd(text: string, boundary: number): number {
  const first = text.charCodeAt(boundary);
  const next = text.charCodeAt(boundary + 1);
  return first >= 0xd800 && first <= 0xdbff && next >= 0xdc00 && next <= 0xdfff
    ? boundary + 2
    : boundary + 1;
}
