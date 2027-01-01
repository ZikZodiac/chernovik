// @vitest-environment jsdom

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { EditorView } from '@codemirror/view';
import { createEditor } from '../src/index.js';
import {
  collectLivePreviewRanges,
  livePreviewPlugin,
} from '../src/live-preview.js';
import { collectListDecorationRanges } from '../src/list-decorations.js';

const corpusDirectory = join(process.cwd(), '../core/test/corpus');
const markdownFiles = readdirSync(corpusDirectory)
  .filter((name) => name.endsWith('.md') && name !== 'README.md')
  .sort();

describe('live preview editor API', () => {
  it('styles the first projected line and restores the title placeholder when emptied', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Y.Doc();
    const ytext = doc.getText('content');
    const editor = createEditor(host, {
      ytext,
      theme: 'light',
      titlePlaceholder: 'Название заметки',
    });

    try {
      expect(host.querySelector('.cm-placeholder')?.textContent).toBe(
        'Название заметки',
      );
      const cmEditor = host.querySelector('.cm-editor');
      if (cmEditor === null) {
        throw new Error('CodeMirror editor was not mounted.');
      }
      const view = EditorView.findFromDOM(cmEditor);
      if (view === null) {
        throw new Error('CodeMirror view was not found.');
      }

      view.dispatch({ changes: { from: 0, insert: 'Первое название' } });
      expect(ytext.toString()).toBe('Первое название');
      expect(host.querySelector('.cm-placeholder')).toBeNull();
      expect(
        host.querySelector('.cm-line.cm-chernovik-title-line'),
      ).not.toBeNull();

      view.dispatch({
        changes: { from: ytext.length, insert: '\nТекст заметки' },
      });
      expect(ytext.toString()).toBe('Первое название\nТекст заметки');
      view.dispatch({
        changes: { from: 0, to: 'Первое название'.length, insert: '' },
      });
      expect(ytext.toString()).toBe('\nТекст заметки');
      expect(
        host.querySelector('.cm-line.cm-chernovik-title-line')?.textContent,
      ).toBe('Текст заметки');
    } finally {
      editor.destroy();
      doc.destroy();
      host.remove();
    }
  });

  it('opens every Markdown corpus file without changing its source or rendered text', () => {
    expect(markdownFiles.length).toBeGreaterThan(0);
    for (const fileName of markdownFiles) {
      const text = readFileSync(join(corpusDirectory, fileName), 'utf8');
      const host = document.createElement('div');
      document.body.append(host);
      const doc = new Y.Doc();
      const ytext = doc.getText('content');
      ytext.insert(0, text);
      const editor = createEditor(host, { ytext, theme: 'light' });

      try {
        const expected = removeHiddenMarkers(text).replace(/\r\n?/g, '\n');
        const rendered = [...host.querySelectorAll('.cm-line')]
          .map((line) => line.textContent ?? '')
          .join('\n');
        expect(ytext.toString(), fileName).toBe(text);
        if (rendered.length < expected.length) {
          // CodeMirror virtualizes very long lines in the DOM.
          expect(expected.startsWith(rendered), fileName).toBe(true);
        } else {
          expect(rendered, fileName).toBe(expected);
        }
      } finally {
        editor.destroy();
        doc.destroy();
        host.remove();
      }
    }
  });

  it('toggles markup without changing Yjs text or selection and freezes during IME', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Y.Doc();
    const ytext = doc.getText('content');
    ytext.insert(0, '**first**\n**second**');
    let selectionChanges = 0;
    const editor = createEditor(host, {
      ytext,
      theme: 'light',
      onSelectionChange: () => {
        selectionChanges += 1;
      },
    });

    try {
      expect(host.textContent).toContain('**first**');
      editor.setSelection(10);
      expect(host.textContent).not.toContain('**first**');
      expect(host.textContent).toContain('**second**');

      const selectionBeforeToggle = editor.getSelection();
      const sourceBeforeToggle = ytext.toString();
      selectionChanges = 0;
      editor.setLivePreview(false);
      expect(host.textContent).toContain('**first**');
      expect(editor.getSelection()).toEqual(selectionBeforeToggle);
      expect(selectionChanges).toBe(0);
      editor.setLivePreview(true);
      expect(host.textContent).not.toContain('**first**');
      expect(ytext.toString()).toBe(sourceBeforeToggle);

      const cmEditor = host.querySelector('.cm-editor');
      if (cmEditor === null) {
        throw new Error('CodeMirror editor was not mounted.');
      }
      const view = EditorView.findFromDOM(cmEditor);
      if (view === null) {
        throw new Error('CodeMirror view was not found.');
      }
      const content = cmEditor.querySelector('.cm-content');
      if (content === null) {
        throw new Error('CodeMirror content element was not found.');
      }
      content.dispatchEvent(
        new CompositionEvent('compositionstart', { bubbles: true }),
      );
      expect(view.plugin(livePreviewPlugin)?.composing).toBe(true);
      editor.setSelection(0);
      expect(host.textContent).not.toContain('**first**');
      expect(host.textContent).toContain('**second**');
      content.dispatchEvent(
        new CompositionEvent('compositionend', { bubbles: true }),
      );
      await Promise.resolve();
      expect(host.textContent).toContain('**first**');
      expect(host.textContent).not.toContain('**second**');
      expect(ytext.toString()).toBe(sourceBeforeToggle);
      expect(selectionChanges).toBe(1);
    } finally {
      editor.destroy();
      doc.destroy();
      host.remove();
    }
  });

  it('reveals selection but not the caret line when read-only', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Y.Doc();
    const ytext = doc.getText('content');
    ytext.insert(0, '**first**\n**second**');
    const editor = createEditor(host, {
      ytext,
      theme: 'light',
      readOnly: true,
    });

    try {
      expect(host.textContent).not.toContain('**first**');
      editor.setSelection(0, 8);
      expect(host.textContent).toContain('**first**');
      expect(host.textContent).not.toContain('**second**');
    } finally {
      editor.destroy();
      doc.destroy();
      host.remove();
    }
  });

  it('toggles a task checkbox as one undoable edit without moving the selection', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Y.Doc();
    const ytext = doc.getText('content');
    ytext.insert(0, '- [ ] task\nnext');
    const editor = createEditor(host, { ytext, theme: 'light' });

    try {
      editor.setSelection(ytext.length);
      const checkbox = host.querySelector<HTMLInputElement>(
        '.cm-chernovik-task-checkbox',
      );
      if (checkbox === null) {
        throw new Error('Task checkbox widget was not mounted.');
      }
      const selectionBeforeToggle = editor.getSelection();
      checkbox.click();
      expect(ytext.toString()).toBe('- [x] task\nnext');
      expect(editor.getSelection()).toEqual(selectionBeforeToggle);

      editor.execCommand('undo');
      await Promise.resolve();
      expect(ytext.toString()).toBe('- [ ] task\nnext');
      editor.execCommand('redo');
      await Promise.resolve();
      expect(ytext.toString()).toBe('- [x] task\nnext');
    } finally {
      editor.destroy();
      doc.destroy();
      host.remove();
    }
  });

  it('renders task checkboxes disabled in read-only mode', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Y.Doc();
    const ytext = doc.getText('content');
    ytext.insert(0, '- [ ] task');
    const editor = createEditor(host, {
      ytext,
      theme: 'light',
      readOnly: true,
    });

    try {
      const checkbox = host.querySelector<HTMLInputElement>(
        '.cm-chernovik-task-checkbox',
      );
      expect(checkbox?.disabled).toBe(true);
      checkbox?.click();
      expect(ytext.toString()).toBe('- [ ] task');
    } finally {
      editor.destroy();
      doc.destroy();
      host.remove();
    }
  });
});

function removeHiddenMarkers(text: string): string {
  const selection = [{ from: 0, to: 0, empty: true }];
  const ranges = [
    ...collectLivePreviewRanges(text, [{ from: 0, to: text.length }], selection)
      .filter((range) => range.kind === 'replace')
      .map((range) => ({
        ...range,
        replacement:
          range.className === 'cm-chernovik-heading-marker'
            ? text.slice(range.from, range.to)
            : '',
      })),
    ...collectListDecorationRanges(
      text,
      [{ from: 0, to: text.length }],
      selection,
    )
      .filter((range) => range.kind === 'replace')
      .map((range) => ({ ...range, replacement: range.value ?? '' })),
  ].sort((left, right) => left.from - right.from || left.to - right.to);
  let rendered = '';
  let position = 0;
  for (const range of ranges) {
    rendered += text.slice(position, range.from);
    rendered += range.replacement;
    position = range.to;
  }
  return rendered + text.slice(position);
}
