import { EditorState } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { expect, it } from 'vitest';
import { markdownLanguage } from '../src/language.js';

it('uses the core parser with CodeMirror language support', () => {
  const state = EditorState.create({
    doc: '# Заголовок\n\n#тег [[цель]]',
    extensions: [markdownLanguage.extension],
  });

  expect(syntaxTree(state).toString()).toContain('ATXHeading1');
  expect(syntaxTree(state).toString()).toContain('Tag');
  expect(syntaxTree(state).toString()).toContain('WikiLink');
});
