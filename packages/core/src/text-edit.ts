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

export function replaceRanges(
  doc: Y.Doc,
  edits: readonly TextEdit[],
): Uint8Array {
  const text = doc.getText(NOTE_CONTENT_TYPE);
  const original = text.toString();
  const sortedEdits = [...edits].sort(
    (left, right) => right.from - left.from || right.to - left.to,
  );

  validateEdits(original, sortedEdits);
  const stateVector = encodeStateVector(doc);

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

function validateEdits(original: string, sortedEdits: readonly TextEdit[]) {
  let previous: TextEdit | undefined;

  for (const edit of sortedEdits) {
    if (
      !Number.isInteger(edit.from) ||
      !Number.isInteger(edit.to) ||
      edit.from < 0 ||
      edit.to < edit.from ||
      edit.to > original.length
    ) {
      throw new RangeError('Text edit range is outside the original text.');
    }

    if (
      previous !== undefined &&
      (edit.to > previous.from || edit.from === previous.from)
    ) {
      throw new RangeError('Text edit ranges must not overlap.');
    }

    if (
      isInsideSurrogatePair(original, edit.from) ||
      isInsideSurrogatePair(original, edit.to)
    ) {
      throw new RangeError('Text edit range must not split a surrogate pair.');
    }

    previous = edit;
  }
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
