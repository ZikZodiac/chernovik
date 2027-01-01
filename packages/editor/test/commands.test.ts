import { describe, expect, it } from 'vitest';
import { buildCommandEdit } from '../src/commands.js';

function applyEdit(
  text: string,
  command: Parameters<typeof buildCommandEdit>[2],
  anchor: number,
  head = anchor,
): string {
  const { changes } = buildCommandEdit(text, { anchor, head }, command);
  let result = text;
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    result =
      result.slice(0, change.from) + change.insert + result.slice(change.to);
  }
  return result;
}

describe('Markdown editor commands', () => {
  it('toggles inline formatting without changing the selected text', () => {
    expect(applyEdit('слово', 'bold', 0, 5)).toBe('**слово**');
    expect(applyEdit('**слово**', 'bold', 0, 9)).toBe('слово');
    expect(applyEdit('**слово**', 'bold', 2, 7)).toBe('слово');
    expect(applyEdit('слово', 'italic', 0, 5)).toBe('*слово*');
    expect(applyEdit('слово', 'strikethrough', 0, 5)).toBe('~~слово~~');
    expect(applyEdit('слово', 'inlineCode', 0, 5)).toBe('`слово`');
  });

  it('formats the current line and toggles matching list markers off', () => {
    expect(applyEdit('Заголовок', 'heading2', 4)).toBe('## Заголовок');
    expect(applyEdit('## Заголовок', 'heading2', 4)).toBe('Заголовок');
    expect(applyEdit('Заголовок', 'heading1', 4)).toBe('# Заголовок');
    expect(applyEdit('Заголовок', 'heading3', 4)).toBe('### Заголовок');
    expect(applyEdit('Заголовок\n===', 'heading2', 4)).toBe('## Заголовок');
    expect(applyEdit('Заголовок\n===', 'heading1', 4)).toBe('Заголовок');
    expect(applyEdit('Заголовок\n===', 'bulletList', 4)).toBe(
      '- Заголовок\n===',
    );
    expect(applyEdit('первый\nвторой', 'bulletList', 0, 12)).toBe(
      '- первый\n- второй',
    );
    expect(applyEdit('- первый\n- второй', 'bulletList', 0, 19)).toBe(
      'первый\nвторой',
    );
    expect(applyEdit('строка', 'checklist', 0)).toBe('- [ ] строка');
    expect(applyEdit('- [ ] строка', 'checklist', 0, 12)).toBe('строка');
    expect(applyEdit('строка', 'orderedList', 0)).toBe('1. строка');
    expect(applyEdit('строка', 'quote', 0)).toBe('> строка');
    expect(applyEdit('- [ ] задача', 'toggleTask', 8)).toBe('- [x] задача');
    expect(applyEdit('- [X] задача', 'toggleTask', 8)).toBe('- [ ] задача');
  });

  it('builds and removes links and fenced code blocks', () => {
    expect(applyEdit('тема', 'link', 0, 4)).toBe('[тема](url)');
    expect(applyEdit('[тема](url)', 'link', 0, 11)).toBe('тема');
    expect(applyEdit('[тема](url)', 'link', 1, 5)).toBe('тема');
    expect(applyEdit('код', 'codeBlock', 0, 3)).toBe('```\nкод\n```');
    expect(applyEdit('```\nкод\n```', 'codeBlock', 4, 7)).toBe('код');
  });

  it('indents and outdents every selected line', () => {
    expect(applyEdit('- один\n- два', 'indent', 0, 12)).toBe(
      '  - один\n  - два',
    );
    expect(applyEdit('  - один\n  - два', 'outdent', 0, 16)).toBe(
      '- один\n- два',
    );
    expect(applyEdit('- один\n- два', 'indent', 0, 13)).toBe(
      '  - один\n  - два',
    );
    expect(applyEdit('  - один\n  - два', 'outdent', 0, 17)).toBe(
      '- один\n- два',
    );
    expect(applyEdit('1. родитель\n   - вложенный', 'indent', 17)).toBe(
      '1. родитель\n      - вложенный',
    );
    expect(applyEdit('1. родитель\n   - вложенный', 'outdent', 17)).toBe(
      '1. родитель\n- вложенный',
    );
  });

  it('uses UTF-16 offsets when wrapping text after an emoji', () => {
    const text = '😀 слово';
    const edit = buildCommandEdit(text, { anchor: 3, head: 8 }, 'bold');

    expect(edit.changes).toEqual([{ from: 3, to: 8, insert: '**слово**' }]);
    expect(edit.selection).toEqual({ anchor: 5, head: 10 });
  });
});
