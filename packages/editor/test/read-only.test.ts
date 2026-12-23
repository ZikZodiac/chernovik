// @vitest-environment jsdom

import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';

import { createEditor } from '../src/index.js';

describe('editor read-only state', () => {
  let editor: ReturnType<typeof createEditor> | undefined;
  let doc: Y.Doc | undefined;

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    doc?.destroy();
    doc = undefined;
  });

  it('can switch a live editor between read-only and editable states', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    doc = new Y.Doc();
    const ytext = doc.getText('content');
    editor = createEditor(parent, {
      ytext,
      theme: 'light',
    });
    const content = parent.querySelector<HTMLElement>('.cm-content');
    if (!content) {
      throw new Error('The editor content element was not created.');
    }

    expect(content.getAttribute('contenteditable')).toBe('true');
    editor.setReadOnly(true);
    expect(content.getAttribute('contenteditable')).toBe('false');
    expect(editor.execCommand('bold')).toBe(false);

    editor.setReadOnly(false);
    expect(content.getAttribute('contenteditable')).toBe('true');
    parent.remove();
  });
});
