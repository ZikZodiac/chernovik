import { describe, expect, it } from 'vitest';
import {
  applyUpdate,
  createNoteDoc,
  docFromUpdates,
  encodeDiff,
  encodeFullState,
  encodeStateVector,
  getText,
  mergeUpdates,
  NOTE_CONTENT_TYPE,
} from '../src/note-doc.js';

const noteId = '018bcfe5-6800-7000-8000-000000000001';

describe('Yjs note documents', () => {
  it('uses the note ID as the guid and initializes one shared content type', () => {
    const doc = createNoteDoc(noteId, 'Текст 🧭');

    expect(doc.guid).toBe(noteId);
    expect(getText(doc)).toBe('Текст 🧭');
    expect(doc.share.size).toBe(1);
    expect(doc.share.has(NOTE_CONTENT_TYPE)).toBe(true);
  });

  it('initializes the content type for an empty note', () => {
    const doc = createNoteDoc(noteId);

    expect(doc.share.size).toBe(1);
    expect(doc.share.has(NOTE_CONTENT_TYPE)).toBe(true);
    expect(getText(doc)).toBe('');
  });

  it('merges offline edits including Cyrillic and non-BMP characters', () => {
    const initial = createNoteDoc(noteId, 'Основа');
    const initialUpdate = encodeFullState(initial);
    const left = createNoteDoc(noteId);
    const right = createNoteDoc(noteId);
    applyUpdate(left, initialUpdate);
    applyUpdate(right, initialUpdate);

    left.getText(NOTE_CONTENT_TYPE).insert(6, ' — заметка');
    right.getText(NOTE_CONTENT_TYPE).insert(6, ' 🐈');
    const leftVector = encodeStateVector(initial);
    const leftUpdate = encodeDiff(left, leftVector);
    const rightUpdate = encodeDiff(right, leftVector);
    applyUpdate(left, rightUpdate);
    applyUpdate(right, leftUpdate);

    expect(getText(left)).toBe(getText(right));
    expect(getText(left)).toContain('Основа');
    expect(getText(left)).toContain('🐈');
    expect(getText(left)).toContain('заметка');
  });

  it('merges encoded updates to the same state as applying them sequentially', () => {
    const first = createNoteDoc(noteId, 'начало');
    const second = createNoteDoc(noteId);
    const firstUpdate = encodeFullState(first);
    applyUpdate(second, firstUpdate);
    first.getText(NOTE_CONTENT_TYPE).insert(6, ' слева');
    second.getText(NOTE_CONTENT_TYPE).insert(6, ' справа');

    const updates = [encodeFullState(first), encodeFullState(second)];
    const merged = docFromUpdates(noteId, [mergeUpdates(updates)]);
    const sequential = docFromUpdates(noteId, updates);

    expect(getText(merged)).toBe(getText(sequential));
    expect(encodeStateVector(merged)).toEqual(encodeStateVector(sequential));
  });

  it('makes repeated application of the same update idempotent', () => {
    const source = createNoteDoc(noteId, 'повтор');
    const update = encodeFullState(source);
    const target = createNoteDoc(noteId);

    applyUpdate(target, update);
    const stateVector = encodeStateVector(target);
    applyUpdate(target, update);

    expect(getText(target)).toBe('повтор');
    expect(encodeStateVector(target)).toEqual(stateVector);
  });

  it('encodes an empty diff when the state vector is current', () => {
    const doc = createNoteDoc(noteId, 'текст');

    expect(encodeDiff(doc, encodeStateVector(doc))).toEqual(
      new Uint8Array([0, 0]),
    );
  });
});
