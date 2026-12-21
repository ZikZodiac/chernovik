import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import * as exposedY from '../src/yjs.js';

describe('editor host Yjs exports', () => {
  it('supports y-codemirror relative selection positions', () => {
    const doc = new Y.Doc();
    const text = doc.getText('content');
    text.insert(0, 'benchmark');

    const relative = exposedY.createRelativePositionFromTypeIndex(text, 3);
    const resolved = exposedY.createAbsolutePositionFromRelativePosition(
      relative,
      doc,
    );
    const fromJson = exposedY.createRelativePositionFromJSON(
      exposedY.relativePositionToJSON(relative),
    );

    expect(resolved?.index).toBe(3);
    expect(exposedY.compareRelativePositions(relative, fromJson)).toBe(true);
    doc.destroy();
  });
});
