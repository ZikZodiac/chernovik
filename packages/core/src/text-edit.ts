import * as Y from 'yjs';
import {
  encodeDiff,
  encodeStateVector,
  NOTE_CONTENT_TYPE,
} from './note-doc.js';

export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

export type TextEditErrorCode =
  'OUT_OF_RANGE' | 'OVERLAP' | 'SURROGATE_SPLIT' | 'INVALID_RANGE';

const ERROR_MESSAGES: Record<TextEditErrorCode, string> = {
  OUT_OF_RANGE: 'Text edit range is outside the original text.',
  OVERLAP: 'Text edit ranges must not overlap.',
  SURROGATE_SPLIT: 'Text edit range must not split a surrogate pair.',
  INVALID_RANGE: 'Text edit range must use integer offsets with from <= to.',
};

export class TextEditError extends Error {
  constructor(readonly code: TextEditErrorCode) {
    super(ERROR_MESSAGES[code]);
    this.name = 'TextEditError';
  }
}

export function replaceRanges(
  doc: Y.Doc,
  edits: readonly TextEdit[],
): Uint8Array {
  const text = doc.getText(NOTE_CONTENT_TYPE);
  const original = text.toString();
  const sortedEdits = edits
    .map((edit, index) => ({ edit, index }))
    .sort(
      (left, right) =>
        right.edit.from - left.edit.from ||
        right.edit.to - left.edit.to ||
        left.index - right.index,
    )
    .map(({ edit }) => edit);

  validateEdits(original, sortedEdits);
  const stateVector = encodeStateVector(doc);
  if (sortedEdits.length === 0) {
    return encodeDiff(doc, stateVector);
  }

  Y.transact(doc, () => {
    for (const edit of sortedEdits) {
      if (edit.to > edit.from) {
        text.delete(edit.from, edit.to - edit.from);
      }
      if (edit.insert.length > 0) {
        text.insert(edit.from, edit.insert);
      }
    }
  });

  return encodeDiff(doc, stateVector);
}

function validateEdits(
  original: string,
  sortedEdits: readonly TextEdit[],
): void {
  let previous: TextEdit | undefined;

  for (const edit of sortedEdits) {
    if (!Number.isInteger(edit.from) || !Number.isInteger(edit.to)) {
      throw new TextEditError('INVALID_RANGE');
    }
    if (edit.from > edit.to) {
      throw new TextEditError('INVALID_RANGE');
    }
    if (edit.from < 0 || edit.to > original.length) {
      throw new TextEditError('OUT_OF_RANGE');
    }

    if (
      isInsideSurrogatePair(original, edit.from) ||
      isInsideSurrogatePair(original, edit.to)
    ) {
      throw new TextEditError('SURROGATE_SPLIT');
    }

    if (previous !== undefined && rangesOverlap(edit, previous)) {
      throw new TextEditError('OVERLAP');
    }

    previous = edit;
  }
}

function rangesOverlap(left: TextEdit, right: TextEdit): boolean {
  const leftIsInsertion = left.from === left.to;
  const rightIsInsertion = right.from === right.to;
  if (leftIsInsertion && rightIsInsertion) {
    return false;
  }
  if (leftIsInsertion) {
    return left.from > right.from && left.from < right.to;
  }
  if (rightIsInsertion) {
    return right.from > left.from && right.from < left.to;
  }
  return left.from < right.to && right.from < left.to;
}

function isInsideSurrogatePair(text: string, index: number): boolean {
  const previous = text.charCodeAt(index - 1);
  const current = text.charCodeAt(index);
  return (
    previous >= 0xd800 &&
    previous <= 0xdbff &&
    current >= 0xdc00 &&
    current <= 0xdfff
  );
}
