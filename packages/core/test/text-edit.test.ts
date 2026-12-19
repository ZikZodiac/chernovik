import { describe, expect, it } from 'vitest';
import { createNoteDoc, encodeStateVector, getText } from '../src/note-doc.js';
import {
  replaceRanges,
  TextEditError,
  type TextEdit,
  type TextEditErrorCode,
} from '../src/text-edit.js';

const noteId = '018bcfe5-6800-7000-8000-000000000001';

describe('replaceRanges', () => {
  it('applies multiple ranges in original-text coordinates in one update', () => {
    const doc = createNoteDoc(noteId, 'один два три четыре');
    let transactionCount = 0;
    doc.on('afterTransaction', () => {
      transactionCount += 1;
    });

    const update = replaceRanges(doc, [
      { from: 0, to: 4, insert: '1' },
      { from: 9, to: 12, insert: '3' },
      { from: 13, to: 19, insert: '4' },
    ]);

    expect(getText(doc)).toBe('1 два 3 4');
    expect(update.length).toBeGreaterThan(0);
    expect(transactionCount).toBe(1);
  });

  it('replaces an emoji without splitting its surrogate pair', () => {
    const doc = createNoteDoc(noteId, 'A🐈B🙂C');

    replaceRanges(doc, [
      { from: 1, to: 3, insert: '🦊' },
      { from: 4, to: 6, insert: '🌙' },
    ]);

    expect(getText(doc)).toBe('A🦊B🌙C');
  });

  it('accepts same-position insertions and executes them in list order', () => {
    const doc = createNoteDoc(noteId, 'ab');

    replaceRanges(doc, [
      { from: 1, to: 1, insert: 'A' },
      { from: 1, to: 1, insert: 'B' },
    ]);

    expect(getText(doc)).toBe('aABb');
  });

  it('returns an empty update without opening a transaction for no edits', () => {
    const doc = createNoteDoc(noteId, 'unchanged');
    let transactionCount = 0;
    doc.on('afterTransaction', () => {
      transactionCount += 1;
    });
    const stateVector = encodeStateVector(doc);

    const update = replaceRanges(doc, []);

    expect(update).toEqual(new Uint8Array([0, 0]));
    expect(getText(doc)).toBe('unchanged');
    expect(encodeStateVector(doc)).toEqual(stateVector);
    expect(transactionCount).toBe(0);
  });

  it('inserts at the end and deletes the complete original text', () => {
    const appended = createNoteDoc(noteId, 'abc');
    replaceRanges(appended, [{ from: 3, to: 3, insert: '!' }]);
    expect(getText(appended)).toBe('abc!');

    const deleted = createNoteDoc(noteId, 'abc');
    replaceRanges(deleted, [{ from: 0, to: 3, insert: '' }]);
    expect(getText(deleted)).toBe('');
  });

  it('rejects edits that split an emoji surrogate pair without changing state', () => {
    const doc = createNoteDoc(noteId, 'A🐈B');

    expectRejectedWithoutMutation(
      doc,
      [{ from: 2, to: 3, insert: 'x' }],
      'SURROGATE_SPLIT',
    );
  });

  it('rejects invalid and out-of-bounds ranges before changing document state', () => {
    const doc = createNoteDoc(noteId, 'abcdef');

    expectRejectedWithoutMutation(
      doc,
      [
        { from: 4, to: 4, insert: 'valid first in descending order' },
        { from: 0, to: 7, insert: '' },
      ],
      'OUT_OF_RANGE',
    );
    expectRejectedWithoutMutation(
      doc,
      [{ from: 4, to: 3, insert: '' }],
      'INVALID_RANGE',
    );
    expectRejectedWithoutMutation(
      doc,
      [{ from: -1, to: 0, insert: '' }],
      'OUT_OF_RANGE',
    );
    expectRejectedWithoutMutation(
      doc,
      [{ from: 1.5, to: 2, insert: '' }],
      'INVALID_RANGE',
    );
    expectRejectedWithoutMutation(
      doc,
      [
        { from: 1, to: 4, insert: '' },
        { from: 3, to: 5, insert: '' },
      ],
      'OVERLAP',
    );
  });
});

function expectRejectedWithoutMutation(
  doc: ReturnType<typeof createNoteDoc>,
  edits: readonly TextEdit[],
  code: TextEditErrorCode,
): void {
  const originalText = getText(doc);
  const originalStateVector = encodeStateVector(doc);
  let transactionCount = 0;
  doc.on('afterTransaction', () => {
    transactionCount += 1;
  });
  let error: unknown;

  try {
    replaceRanges(doc, edits);
  } catch (caught) {
    error = caught;
  }

  expect(error).toBeInstanceOf(TextEditError);
  expect(error).toMatchObject({ code });
  expect(getText(doc)).toBe(originalText);
  expect(encodeStateVector(doc)).toEqual(originalStateVector);
  expect(transactionCount).toBe(0);
}
