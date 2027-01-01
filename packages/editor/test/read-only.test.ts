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

  it('adds and clears search marks without changing Yjs text or undo state', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    doc = new Y.Doc();
    const ytext = doc.getText('content');
    ytext.insert(0, '#работа [[работа]]');
    const before = ytext.toString();
    editor = createEditor(parent, { ytext, theme: 'light' });

    editor.setSearchHighlights(['работа']);
    expect(
      parent.querySelectorAll('.cm-chernovik-search-highlight'),
    ).toHaveLength(2);
    expect(ytext.toString()).toBe(before);
    editor.execCommand('undo');
    expect(ytext.toString()).toBe(before);

    editor.setSearchHighlights(null);
    expect(
      parent.querySelectorAll('.cm-chernovik-search-highlight'),
    ).toHaveLength(0);
    parent.remove();
  });

  it('keeps tag chips as selectable source text on the cursor line', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    doc = new Y.Doc();
    const ytext = doc.getText('content');
    ytext.insert(0, '#тег');
    editor = createEditor(parent, { ytext, theme: 'light' });

    expect(parent.querySelector('.cm-chernovik-tag')?.textContent).toBe('#тег');
    editor.setSelection(0, ytext.length);
    expect(parent.querySelector('.cm-chernovik-tag-selected')).not.toBeNull();
    expect(ytext.toString()).toBe('#тег');
    parent.remove();
  });
});
