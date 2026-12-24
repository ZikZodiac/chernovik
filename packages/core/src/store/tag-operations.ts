import { extractMetadata, normalizeKey } from '../markdown/metadata.js';
import { getText } from '../note-doc.js';
import type { TextEdit } from '../text-edit.js';
import type { NoteMetadata } from '../markdown/metadata.js';
import type { NoteStore, TagTreeNode } from './note-store.js';

export type TagOperation =
  | { type: 'assign'; noteIds: readonly string[]; tag: string }
  | { type: 'rename'; from: string; to: string }
  | { type: 'move'; from: string; newParent: string | null }
  | { type: 'delete'; tag: string };

export interface SkippedTagNote {
  noteId: string;
  reason: 'NOT_ADDABLE';
}

export interface TagOperationResult {
  affectedNoteIds: string[];
  skipped: SkippedTagNote[];
}

export interface TagOperationPlan extends TagOperationResult {
  editCount: number;
}

export interface TagOperationPreview {
  affectedNoteCount: number;
  skippedCount: number;
  collision: boolean;
  collisionTarget?: { key: string; displayName: string } | undefined;
  descendantCount: number;
}

export class TagOperationError extends Error {
  constructor(readonly code: 'INVALID_TAG_NAME' | 'TAG_CYCLE') {
    super(code);
    this.name = 'TagOperationError';
  }
}

export interface NormalizedTag {
  display: string;
  key: string;
}

export type NormalizedTagOperation =
  | { type: 'assign'; noteIds: readonly string[]; tag: NormalizedTag }
  | { type: 'rename'; from: NormalizedTag; to: NormalizedTag }
  | { type: 'move'; from: NormalizedTag; to: NormalizedTag }
  | { type: 'delete'; tag: NormalizedTag };

export function normalizeTagOperation(
  operation: TagOperation,
): NormalizedTagOperation {
  switch (operation.type) {
    case 'assign':
      return {
        type: 'assign',
        noteIds: [...new Set(operation.noteIds)],
        tag: normalizeTag(operation.tag),
      };
    case 'rename': {
      const from = normalizeTag(operation.from);
      const to = normalizeTag(operation.to);
      assertNotCyclicRename(from.key, to.key);
      return { type: 'rename', from, to };
    }
    case 'move': {
      const from = normalizeTag(operation.from);
      if (operation.newParent === null) {
        const leaf = from.display.split('/').at(-1);
        if (leaf === undefined) {
          throw new TagOperationError('INVALID_TAG_NAME');
        }
        return normalizeTagOperation({
          type: 'rename',
          from: from.display,
          to: leaf,
        });
      }
      const parent = normalizeTag(operation.newParent);
      if (
        isPathPrefix(from.key, parent.key) ||
        isPathPrefix(parent.key, from.key)
      ) {
        throw new TagOperationError('TAG_CYCLE');
      }
      const sourceLeaf = from.display.split('/').at(-1);
      const sourceKeyLeaf = from.key.split('/').at(-1);
      if (sourceLeaf === undefined || sourceKeyLeaf === undefined) {
        throw new TagOperationError('INVALID_TAG_NAME');
      }
      const to = normalizeTag(`${parent.display}/${sourceLeaf}`);
      if (!to.key.endsWith(`/${sourceKeyLeaf}`)) {
        throw new TagOperationError('INVALID_TAG_NAME');
      }
      assertNotCyclicRename(from.key, to.key);
      return { type: 'move', from, to };
    }
    case 'delete':
      return { type: 'delete', tag: normalizeTag(operation.tag) };
    default:
      throw new Error(`Unknown tag operation: ${operation satisfies never}`);
  }
}

export function planTagOperation(
  store: NoteStore,
  operation: TagOperation,
): TagOperationPlan {
  const normalized = normalizeTagOperation(operation);
  const noteIds = getOperationNoteIds(store, normalized);
  const affectedNoteIds: string[] = [];
  const skipped: SkippedTagNote[] = [];
  let editCount = 0;

  for (const noteId of noteIds) {
    const doc = store.loadDoc(noteId);
    try {
      const text = getText(doc);
      const metadata = extractMetadata(text);
      const result = buildTagEdits(text, metadata, normalized);
      if (result.skipped) {
        skipped.push({ noteId, reason: 'NOT_ADDABLE' });
      } else if (result.edits.length > 0) {
        affectedNoteIds.push(noteId);
        editCount += result.edits.length;
      }
    } finally {
      doc.destroy();
    }
  }

  return { affectedNoteIds, editCount, skipped };
}

export function previewTagOperation(
  store: NoteStore,
  operation: TagOperation,
): TagOperationPreview {
  const normalized = normalizeTagOperation(operation);
  const plan = planTagOperation(store, operation);
  const nodes = flattenTagTree(store.getTagTree());
  const target =
    normalized.type === 'rename' || normalized.type === 'move'
      ? nodes.get(normalized.to.key)
      : undefined;
  const source =
    normalized.type === 'delete' ? nodes.get(normalized.tag.key) : undefined;
  const descendants = source ? countTagDescendants(source) : 0;
  const collision =
    (normalized.type === 'rename' || normalized.type === 'move') &&
    target !== undefined &&
    normalized.from.key !== normalized.to.key;

  return {
    affectedNoteCount: plan.affectedNoteIds.length,
    skippedCount: plan.skipped.length,
    collision,
    ...(target === undefined
      ? {}
      : {
          collisionTarget: {
            key: target.key,
            displayName: target.displayName,
          },
        }),
    descendantCount: descendants,
  };
}

function flattenTagTree(
  nodes: readonly TagTreeNode[],
): Map<string, TagTreeNode> {
  const flattened = new Map<string, TagTreeNode>();
  const visit = (node: TagTreeNode): void => {
    flattened.set(node.key, node);
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return flattened;
}

function countTagDescendants(node: TagTreeNode): number {
  return node.children.reduce(
    (count, child) => count + 1 + countTagDescendants(child),
    0,
  );
}

export function buildTagEdits(
  text: string,
  metadata: NoteMetadata,
  operation: NormalizedTagOperation,
): { edits: TextEdit[]; skipped: boolean } {
  switch (operation.type) {
    case 'assign':
      return buildAssignTagEdits(text, metadata, operation.tag);
    case 'rename':
    case 'move':
      return {
        edits: buildRenameTagEdits(metadata, operation.from, operation.to),
        skipped: false,
      };
    case 'delete':
      return {
        edits: buildDeleteTagEdits(
          text,
          metadata.tags.filter((tag) =>
            isPathPrefix(operation.tag.key, tag.key),
          ),
        ),
        skipped: false,
      };
    default:
      throw new Error(`Unknown tag operation: ${operation satisfies never}`);
  }
}

export function getOperationNoteIds(
  store: NoteStore,
  operation: NormalizedTagOperation,
): string[] {
  switch (operation.type) {
    case 'assign':
      return [...operation.noteIds];
    case 'rename':
    case 'move':
      return store.findNoteIdsByTag(operation.from.key, {
        includeDescendants: true,
      });
    case 'delete':
      return store.findNoteIdsByTag(operation.tag.key, {
        includeDescendants: true,
      });
    default:
      throw new Error(`Unknown tag operation: ${operation satisfies never}`);
  }
}

export function getTagOperationSource(
  operation: NormalizedTagOperation,
): NormalizedTag | undefined {
  switch (operation.type) {
    case 'rename':
    case 'move':
      return operation.from;
    case 'assign':
    case 'delete':
      return undefined;
    default:
      throw new Error(`Unknown tag operation: ${operation satisfies never}`);
  }
}

export function normalizeTag(value: string): NormalizedTag {
  const display = value.startsWith('#') ? value.slice(1) : value;
  const segments = display.split('/');
  if (
    display.length === 0 ||
    [...display].length > 128 ||
    /\p{White_Space}/u.test(display) ||
    segments.some((segment) => segment.length === 0) ||
    display.endsWith('-') ||
    !/^[\p{L}\p{N}\p{M}_/-]+$/u.test(display) ||
    !/\p{L}/u.test(display)
  ) {
    throw new TagOperationError('INVALID_TAG_NAME');
  }

  return { display, key: normalizeKey(display) };
}

function buildAssignTagEdits(
  text: string,
  metadata: NoteMetadata,
  tag: NormalizedTag,
): { edits: TextEdit[]; skipped: boolean } {
  if (metadata.tagKeys.includes(tag.key)) {
    return { edits: [], skipped: false };
  }

  const edit = createAssignTagEdit(text, metadata, tag);
  if (edit === undefined) {
    return { edits: [], skipped: false };
  }

  const nextText = applyEdits(text, [edit]);
  if (!extractMetadata(nextText).tagKeys.includes(tag.key)) {
    return { edits: [], skipped: true };
  }
  return { edits: [edit], skipped: false };
}

function createAssignTagEdit(
  text: string,
  metadata: NoteMetadata,
  tag: NormalizedTag,
): TextEdit | undefined {
  if (text.length === 0) {
    return { from: 0, to: 0, insert: `#${tag.display}` };
  }

  const lines = getLineRanges(text);
  const hasTerminalLineBreak = isLineBreakAt(text, text.length - 1);
  const lastLine = hasTerminalLineBreak ? lines.at(-2) : lines.at(-1);
  if (lastLine !== undefined) {
    const lineTags = metadata.tags.filter(
      (item) => item.from >= lastLine.start && item.to <= lastLine.contentEnd,
    );
    if (isTagOnlyLine(text, lastLine, lineTags)) {
      const lastTag = lineTags.at(-1);
      if (lastTag !== undefined) {
        return {
          from: lastTag.to,
          to: lastTag.to,
          insert: ` #${tag.display}`,
        };
      }
    }
  }

  const lineBreak = getLastLineBreak(text);
  const trailingBreaks = countTrailingLineBreaks(text);
  const separator =
    trailingBreaks === 0
      ? `${lineBreak}${lineBreak}`
      : trailingBreaks === 1
        ? lineBreak
        : '';
  return {
    from: text.length,
    to: text.length,
    insert: `${separator}#${tag.display}`,
  };
}

function isTagOnlyLine(
  text: string,
  line: LineRange,
  tags: NoteMetadata['tags'],
): boolean {
  if (tags.length === 0) {
    return false;
  }
  let position = line.start;
  for (const tag of tags) {
    if (
      tag.from < position ||
      !isHorizontalWhitespace(text.slice(position, tag.from))
    ) {
      return false;
    }
    position = tag.to;
  }
  return isHorizontalWhitespace(text.slice(position, line.contentEnd));
}

function buildRenameTagEdits(
  metadata: NoteMetadata,
  from: NormalizedTag,
  to: NormalizedTag,
): TextEdit[] {
  if (from.key === to.key) {
    return [];
  }
  const sourceSegmentCount = from.key.split('/').length;
  const edits: TextEdit[] = [];
  for (const tag of metadata.tags) {
    if (!isPathPrefix(from.key, tag.key)) {
      continue;
    }
    const suffix = tag.display.split('/').slice(sourceSegmentCount);
    const replacement = [to.display, ...suffix].join('/');
    if (replacement !== tag.display) {
      edits.push({
        from: tag.from,
        to: tag.to,
        insert: `#${replacement}`,
      });
    }
  }
  return edits;
}

function buildDeleteTagEdits(
  text: string,
  tags: NoteMetadata['tags'],
): TextEdit[] {
  if (tags.length === 0) {
    return [];
  }

  const lines = getLineRanges(text);
  const deletions: LineDeletion[] = [];
  const edits: TextEdit[] = [];

  for (const [lineIndex, line] of lines.entries()) {
    const lineTags = tags.filter(
      (tag) => tag.from >= line.start && tag.to <= line.contentEnd,
    );
    if (lineTags.length === 0) {
      continue;
    }

    const spans = getRemovalSpans(text, line, lineTags);
    const nextLine = applySpans(text, line.start, line.contentEnd, spans);
    if (nextLine.length === 0 || isMarkdownMarkerOnly(nextLine)) {
      deletions.push({ lineIndex, line });
      continue;
    }

    for (const span of spans) {
      edits.push({
        from: span.from,
        to: span.to,
        insert: span.insert,
      });
    }
  }

  const deletedLineIndexes = new Set(
    deletions.map((deletion) => deletion.lineIndex),
  );
  for (const { lineIndex, line } of deletions) {
    if (line.end > line.contentEnd) {
      edits.push({ from: line.start, to: line.end, insert: '' });
    } else if (lineIndex > 0 && deletedLineIndexes.has(lineIndex - 1)) {
      edits.push({ from: line.start, to: line.contentEnd, insert: '' });
    } else if (line.start > 0) {
      const previousLineBreakStart = getPreviousLineBreakStart(
        text,
        line.start,
      );
      edits.push({
        from: previousLineBreakStart,
        to: line.contentEnd,
        insert: '',
      });
    } else {
      edits.push({ from: line.start, to: line.contentEnd, insert: '' });
    }
  }

  return edits.sort((left, right) => left.from - right.from);
}

function getRemovalSpans(
  text: string,
  line: LineRange,
  tags: NoteMetadata['tags'],
): RemovalSpan[] {
  const spans: RemovalSpan[] = [];
  for (const tag of tags) {
    let from = tag.from;
    let to = tag.to;
    while (from > line.start && isHorizontalSpace(text[from - 1] ?? '')) {
      from -= 1;
    }
    while (to < line.contentEnd && isHorizontalSpace(text[to] ?? '')) {
      to += 1;
    }

    const previous = spans.at(-1);
    if (previous !== undefined && from <= previous.to) {
      previous.to = Math.max(previous.to, to);
      previous.insert = chooseSeparator(text, previous.from, previous.to, line);
    } else {
      spans.push({
        from,
        to,
        insert: chooseSeparator(text, from, to, line),
      });
    }
  }
  return spans;
}

function chooseSeparator(
  text: string,
  from: number,
  to: number,
  line: LineRange,
): string {
  const hasTextBefore = from > line.start;
  const hasTextAfter = to < line.contentEnd;
  if (!hasTextBefore || !hasTextAfter) {
    return '';
  }
  for (let index = from; index < to; index += 1) {
    if (isHorizontalSpace(text[index] ?? '')) {
      return ' ';
    }
  }
  return '';
}

function applySpans(
  text: string,
  start: number,
  end: number,
  spans: readonly RemovalSpan[],
): string {
  let value = text.slice(start, end);
  for (const span of [...spans].reverse()) {
    value =
      value.slice(0, span.from - start) +
      span.insert +
      value.slice(span.to - start);
  }
  return value;
}

function applyEdits(text: string, edits: readonly TextEdit[]): string {
  let result = text;
  for (const edit of [...edits].sort((left, right) => right.from - left.from)) {
    result = result.slice(0, edit.from) + edit.insert + result.slice(edit.to);
  }
  return result;
}

function isMarkdownMarkerOnly(line: string): boolean {
  const content = trimHorizontalSpace(line);
  if (content === '>' || content.length === 0) {
    return content === '>';
  }

  let markerEnd = 0;
  const firstCharacter = content[0];
  if (
    firstCharacter === '-' ||
    firstCharacter === '*' ||
    firstCharacter === '+'
  ) {
    markerEnd = 1;
  } else {
    while (
      markerEnd < content.length &&
      isAsciiDigit(content[markerEnd] ?? '')
    ) {
      markerEnd += 1;
    }
    if (markerEnd === 0 || content[markerEnd] !== '.') {
      return false;
    }
    markerEnd += 1;
  }

  const remainder = trimHorizontalSpace(content.slice(markerEnd));
  if (remainder.length === 0) {
    return true;
  }
  return (
    remainder.length === 3 &&
    remainder[0] === '[' &&
    (remainder[1] === ' ' || remainder[1] === 'x' || remainder[1] === 'X') &&
    remainder[2] === ']'
  );
}

function trimHorizontalSpace(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isHorizontalSpace(value[start] ?? '')) {
    start += 1;
  }
  while (end > start && isHorizontalSpace(value[end - 1] ?? '')) {
    end -= 1;
  }
  return value.slice(start, end);
}

function isAsciiDigit(character: string): boolean {
  return character >= '0' && character <= '9';
}

function getLineRanges(text: string): LineRange[] {
  const lines: LineRange[] = [];
  let start = 0;
  let index = 0;

  while (index < text.length) {
    const character = text[index];
    if (character !== '\r' && character !== '\n') {
      index += 1;
      continue;
    }
    const contentEnd = index;
    if (character === '\r' && text[index + 1] === '\n') {
      index += 2;
    } else {
      index += 1;
    }
    lines.push({ start, contentEnd, end: index });
    start = index;
  }

  lines.push({ start, contentEnd: text.length, end: text.length });
  return lines;
}

function getPreviousLineBreakStart(text: string, lineStart: number): number {
  if (text[lineStart - 1] === '\n' && text[lineStart - 2] === '\r') {
    return lineStart - 2;
  }
  return lineStart - 1;
}

function getLastLineBreak(text: string): string {
  let lastLineBreak = '\n';
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '\r' && text[index + 1] === '\n') {
      lastLineBreak = '\r\n';
      index += 1;
    } else if (character === '\r' || character === '\n') {
      lastLineBreak = character;
    }
  }
  return lastLineBreak;
}

function countTrailingLineBreaks(text: string): number {
  let index = text.length;
  let count = 0;
  while (index > 0) {
    if (text[index - 1] === '\n') {
      index -= 1;
      if (index > 0 && text[index - 1] === '\r') {
        index -= 1;
      }
      count += 1;
    } else if (text[index - 1] === '\r') {
      index -= 1;
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

function isLineBreakAt(text: string, index: number): boolean {
  return text[index] === '\r' || text[index] === '\n';
}

function isHorizontalWhitespace(value: string): boolean {
  for (const character of value) {
    if (!isHorizontalSpace(character)) {
      return false;
    }
  }
  return true;
}

function isHorizontalSpace(character: string): boolean {
  return character === ' ' || character === '\t';
}

function isPathPrefix(prefix: string, value: string): boolean {
  return value === prefix || value.startsWith(`${prefix}/`);
}

function assertNotCyclicRename(from: string, to: string): void {
  if (from !== to && (isPathPrefix(from, to) || isPathPrefix(to, from))) {
    throw new TagOperationError('TAG_CYCLE');
  }
}

interface LineRange {
  start: number;
  contentEnd: number;
  end: number;
}

interface RemovalSpan {
  from: number;
  to: number;
  insert: string;
}

interface LineDeletion {
  lineIndex: number;
  line: LineRange;
}
