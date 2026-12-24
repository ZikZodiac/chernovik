import { extractMetadata } from '../markdown/metadata.js';
import { getText } from '../note-doc.js';
import { replaceRanges } from '../text-edit.js';
import type { TextEdit } from '../text-edit.js';
import type { NoteStore } from './note-store.js';

export interface EditNoteTextOptions {
  touch: boolean;
  deferOrphanCleanup?: boolean;
}

export interface EditNoteTextResult {
  changed: boolean;
  update: Uint8Array;
}

export function editNoteText(
  store: NoteStore,
  noteId: string,
  buildEdits: (
    text: string,
    metadata: ReturnType<typeof extractMetadata>,
  ) => TextEdit[],
  { touch, deferOrphanCleanup }: EditNoteTextOptions,
): EditNoteTextResult {
  const doc = store.loadDoc(noteId);
  const text = getText(doc);
  const edits = buildEdits(text, extractMetadata(text));

  if (edits.length === 0) {
    return { changed: false, update: new Uint8Array([0, 0]) };
  }

  const update = replaceRanges(doc, edits);
  const result = store.appendUpdate(noteId, update, {
    touch,
    ...(deferOrphanCleanup === true ? { deferOrphanCleanup: true } : {}),
  });
  return { changed: result.changed, update };
}
