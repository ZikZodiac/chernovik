import { extractMetadata } from '../markdown/metadata.js';
import { getText } from '../note-doc.js';
import { replaceRanges } from '../text-edit.js';
import type { TextEdit } from '../text-edit.js';
import type { NoteStore } from './note-store.js';

export interface EditNoteTextOptions {
  touch: boolean;
  deferOrphanCleanup?: boolean;
  measure?: EditNoteTextMeasure | undefined;
}

export type EditNoteTextPhase =
  'yjs-load' | 'parse-and-plan' | 'apply-edits' | 'persist';

export type EditNoteTextMeasure = <T>(
  phase: EditNoteTextPhase,
  operation: () => T,
) => T;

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
  { touch, deferOrphanCleanup, measure }: EditNoteTextOptions,
): EditNoteTextResult {
  const run = measure ?? ((_phase, operation) => operation());
  const doc = run('yjs-load', () => store.loadDoc(noteId));
  const { edits } = run('parse-and-plan', () => {
    const text = getText(doc);
    return { text, edits: buildEdits(text, extractMetadata(text)) };
  });

  if (edits.length === 0) {
    return { changed: false, update: new Uint8Array([0, 0]) };
  }

  const update = run('apply-edits', () => replaceRanges(doc, edits));
  const result = run('persist', () =>
    store.appendUpdate(noteId, update, {
      touch,
      ...(deferOrphanCleanup === true ? { deferOrphanCleanup: true } : {}),
    }),
  );
  return { changed: result.changed, update };
}
