import { describe, expect, it } from 'vitest';
import { createNoteDoc, getText } from '../src/note-doc.js';
import { replaceRanges } from '../src/text-edit.js';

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

  it('rejects edits that split an emoji surrogate pair without changing text', () => {
    const doc = createNoteDoc(noteId, 'A🐈B');

    expect(() => replaceRanges(doc, [{ from: 2, to: 3, insert: 'x' }])).toThrow(
      /surrogate pair/u,
    );
    expect(getText(doc)).toBe('A🐈B');
  });

  it('rejects overlapping or out-of-bounds ranges without changing text', () => {
    const doc = createNoteDoc(noteId, 'abcdef');

    expect(() =>
      replaceRanges(doc, [
        { from: 1, to: 4, insert: '' },
        { from: 3, to: 5, insert: '' },
      ]),
    ).toThrow(/overlap/u);
    expect(() => replaceRanges(doc, [{ from: 0, to: 7, insert: '' }])).toThrow(
      /outside/u,
    );
    expect(getText(doc)).toBe('abcdef');
  });
});
