import * as Y from 'yjs';

export const NOTE_CONTENT_TYPE = 'content';

export function createNoteDoc(id: string, initialText = ''): Y.Doc {
  const doc = new Y.Doc({ guid: id, gc: true });
  const content = doc.getText(NOTE_CONTENT_TYPE);
  if (initialText.length > 0) {
    content.insert(0, initialText);
  }
  return doc;
}

export function getText(doc: Y.Doc): string {
  return doc.getText(NOTE_CONTENT_TYPE).toString();
}

export function applyUpdate(
  doc: Y.Doc,
  update: Uint8Array,
  origin?: unknown,
): void {
  Y.applyUpdate(doc, update, origin);
}

export function encodeFullState(doc: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(doc);
}

export function encodeStateVector(doc: Y.Doc): Uint8Array {
  return Y.encodeStateVector(doc);
}

export function encodeDiff(doc: Y.Doc, stateVector: Uint8Array): Uint8Array {
  return Y.encodeStateAsUpdate(doc, stateVector);
}

export function mergeUpdates(updates: readonly Uint8Array[]): Uint8Array {
  return Y.mergeUpdates([...updates]);
}

export function docFromUpdates(
  id: string,
  updates: readonly Uint8Array[],
): Y.Doc {
  const doc = createNoteDoc(id);
  for (const update of updates) {
    applyUpdate(doc, update);
  }
  return doc;
}
