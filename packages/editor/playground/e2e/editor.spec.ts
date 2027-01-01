import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { CommandName } from '../../src/types.js';

const commandCases: readonly {
  name: Exclude<CommandName, 'undo' | 'redo'>;
  text: string;
  selected: string;
  result: string;
}[] = [
  { name: 'bold', text: 'слово', selected: 'слово', result: '**слово**' },
  { name: 'italic', text: 'слово', selected: 'слово', result: '*слово*' },
  {
    name: 'strikethrough',
    text: 'слово',
    selected: 'слово',
    result: '~~слово~~',
  },
  {
    name: 'inlineCode',
    text: 'слово',
    selected: 'слово',
    result: '`слово`',
  },
  {
    name: 'heading1',
    text: 'Раздел',
    selected: 'Раздел',
    result: '# Раздел',
  },
  {
    name: 'heading2',
    text: 'Раздел',
    selected: 'Раздел',
    result: '## Раздел',
  },
  {
    name: 'heading3',
    text: 'Раздел',
    selected: 'Раздел',
    result: '### Раздел',
  },
  {
    name: 'bulletList',
    text: 'задача',
    selected: 'задача',
    result: '- задача',
  },
  {
    name: 'orderedList',
    text: 'задача',
    selected: 'задача',
    result: '1. задача',
  },
  {
    name: 'checklist',
    text: 'задача',
    selected: 'задача',
    result: '- [ ] задача',
  },
  {
    name: 'toggleTask',
    text: '- [ ] задача',
    selected: 'задача',
    result: '- [x] задача',
  },
  { name: 'quote', text: 'строка', selected: 'строка', result: '> строка' },
  {
    name: 'codeBlock',
    text: 'код',
    selected: 'код',
    result: '```\nкод\n```',
  },
  {
    name: 'link',
    text: 'Черновик',
    selected: 'Черновик',
    result: '[Черновик](url)',
  },
  {
    name: 'indent',
    text: 'строка',
    selected: 'строка',
    result: '  строка',
  },
  {
    name: 'outdent',
    text: '  строка',
    selected: '  строка',
    result: 'строка',
  },
];

const emptyLineCases: readonly {
  name: CommandName;
  result: string;
}[] = [
  { name: 'bold', result: '****' },
  { name: 'italic', result: '**' },
  { name: 'strikethrough', result: '~~~~' },
  { name: 'inlineCode', result: '``' },
  { name: 'heading1', result: '# ' },
  { name: 'heading2', result: '## ' },
  { name: 'heading3', result: '### ' },
  { name: 'bulletList', result: '- ' },
  { name: 'orderedList', result: '1. ' },
  { name: 'checklist', result: '- [ ] ' },
  { name: 'toggleTask', result: '' },
  { name: 'quote', result: '> ' },
  { name: 'codeBlock', result: '```\n\n```' },
  { name: 'link', result: '[текст](url)' },
  { name: 'undo', result: '' },
  { name: 'redo', result: '' },
  { name: 'indent', result: '  ' },
  { name: 'outdent', result: '' },
];

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#editor .cm-editor')).toBeVisible();
});

test('writes Cyrillic and emoji using keyboard events and insertText', async ({
  page,
}) => {
  await setNote(page, '');
  const content = page.locator('#editor .cm-content');
  await content.click();
  await page.keyboard.type('Привет 😀');
  await page.keyboard.insertText(' мир 📝');

  await expect.poll(() => getText(page)).toBe('Привет 😀 мир 📝');
});

test('formats the first projected line as title and preserves normal editing', async ({
  page,
}) => {
  await setNote(page, '');
  await expect(page.locator('.cm-placeholder')).toHaveText('Название заметки');
  await page.locator('#editor .cm-content').click();
  await page.keyboard.type('Название');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Текст');
  await expect.poll(() => getText(page)).toBe('Название\nТекст');
  await expect(page.locator('.cm-line.cm-chernovik-title-line')).toHaveText(
    'Название',
  );

  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection('Название'.length + 1);
  });
  await page.keyboard.press('Backspace');
  await expect.poll(() => getText(page)).toBe('НазваниеТекст');

  await setNote(page, '---\n\nПлоский заголовок\n# Поздний H1');
  await expect(page.locator('.cm-line.cm-chernovik-title-line')).toHaveText(
    'Плоский заголовок',
  );
});

test('commits IME composition without losing or duplicating text', async ({
  page,
}) => {
  await setNote(page, '');
  await page.locator('#editor .cm-content').click();
  const client = await page.context().newCDPSession(page);

  await client.send('Input.imeSetComposition', {
    text: 'пр',
    selectionStart: 2,
    selectionEnd: 2,
  });
  await client.send('Input.imeSetComposition', {
    text: 'привет',
    selectionStart: 6,
    selectionEnd: 6,
  });
  await client.send('Input.insertText', { text: 'привет' });

  await expect.poll(() => getText(page)).toBe('привет');
  await client.detach();
});

test('edits nested, ordered, quoted, and task lists with keyboard and mouse', async ({
  page,
}) => {
  await setNote(
    page,
    '- parent\n  - child\n1. ordered\n> - quoted\n- [ ] task',
    0,
  );
  await page.evaluate(() => {
    const text = window.editorPlayground.getText();
    window.editorPlayground.editor.setSelection(text.length);
  });
  await expect(page.locator('.cm-chernovik-list-bullet-widget')).toHaveCount(3);
  await expect(page.locator('.cm-chernovik-list-level-2')).toHaveCount(1);
  await expect(page.locator('.cm-chernovik-list-ordered-widget')).toHaveText(
    '1.',
  );

  await setNote(page, '- item');
  await page.locator('#editor .cm-content').press('End');
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('- item\n- ');
  await page.keyboard.press('Control+z');
  await expect.poll(() => getText(page)).toBe('- item');
  await page.keyboard.press('Control+y');
  await expect.poll(() => getText(page)).toBe('- item\n- ');
  await page.keyboard.type('next');
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('- item\n- next\n- ');

  await setNote(page, '2) item');
  await page.locator('#editor .cm-content').press('End');
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('2) item\n3) ');

  await setNote(page, '- [ ] todo');
  await page.locator('#editor .cm-content').press('End');
  await page.keyboard.press('Control+Enter');
  await expect.poll(() => getText(page)).toBe('- [x] todo');
  await page.keyboard.press('Control+z');
  await expect.poll(() => getText(page)).toBe('- [ ] todo');
  await page.keyboard.press('Control+y');
  await expect.poll(() => getText(page)).toBe('- [x] todo');

  await setNote(page, '- [ ] task\nnext', 14);
  const checkbox = page.getByRole('checkbox', { name: 'task' });
  await expect(checkbox).toBeVisible();
  const checkboxHeight = await checkbox.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  const lineHeight = await checkbox.evaluate((element) =>
    Number.parseFloat(
      getComputedStyle(element.closest('.cm-line') ?? element).lineHeight,
    ),
  );
  expect(checkboxHeight).toBeLessThan(lineHeight);
  await checkbox.click();
  await expect.poll(() => getText(page)).toBe('- [x] task\nnext');
  await expect(checkbox).toBeChecked();

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(
      0,
      window.editorPlayground.getText().length,
    );
  });
  await page.locator('#editor .cm-content').focus();
  await page.keyboard.press('Control+c');
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('- [x] task\nnext');

  await setNote(page, '- item\n- ');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(
      window.editorPlayground.getText().length,
    );
  });
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('- item\n');

  await setNote(page, '- item');
  await page.locator('#editor .cm-content').press('End');
  await page.keyboard.press('Shift+Enter');
  await expect.poll(() => getText(page)).toBe('- item\n  ');

  await setNote(page, '- item\n  - ');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(
      window.editorPlayground.getText().length,
    );
  });
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('- item\n- ');

  await setNote(page, '- item');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(2);
  });
  await page.keyboard.press('Backspace');
  await expect.poll(() => getText(page)).toBe('item');

  await setNote(page, '- parent\n- child');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(12);
  });
  await page.keyboard.press('Tab');
  await expect.poll(() => getText(page)).toBe('- parent\n  - child');
  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => getText(page)).toBe('- parent\n- child');

  await setNote(page, '  - one\n  - two', 0);
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(
      0,
      window.editorPlayground.getText().length,
    );
  });
  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => getText(page)).toBe('- one\n- two');

  await setNote(page, '- parent\n  - child');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(13);
  });
  await page.keyboard.press('Backspace');
  await expect.poll(() => getText(page)).toBe('- parent\n- child');

  await setNote(page, '> - quoted');
  await page.locator('#editor .cm-content').press('End');
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('> - quoted\n> - ');

  await setNote(page, '```md\n- code\n```');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(12);
  });
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('```md\n- code\n\n```');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(9);
  });
  await page.keyboard.press('Tab');
  await expect.poll(() => getText(page)).toBe('```md\n  - code\n\n```');

  await setNote(page, 'plain text');
  await page.locator('#editor .cm-content').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#editor .cm-content')).not.toBeFocused();
});

test('steps empty quoted list items up one level per Enter and undo', async ({
  page,
}) => {
  const cases = [
    {
      input: '> - first\n>   - second\n>     - ',
      afterEachEnter: [
        '> - first\n>   - second\n>   - ',
        '> - first\n>   - second\n> - ',
        '> - first\n>   - second\n> ',
      ],
    },
    {
      input: '> 7. first\n>   9. second\n>     3. ',
      afterEachEnter: [
        '> 7. first\n>   9. second\n>   9. ',
        '> 7. first\n>   9. second\n> 7. ',
        '> 7. first\n>   9. second\n> ',
      ],
    },
    {
      input: '> - [ ] first\n>   - [ ] second\n>     - [ ] ',
      afterEachEnter: [
        '> - [ ] first\n>   - [ ] second\n>   - [ ] ',
        '> - [ ] first\n>   - [ ] second\n> - [ ] ',
        '> - [ ] first\n>   - [ ] second\n> ',
      ],
    },
  ] as const;

  for (const { input, afterEachEnter } of cases) {
    await setNote(page, input, input.length);
    await page.locator('#editor .cm-content').focus();
    for (const expected of afterEachEnter) {
      await page.keyboard.press('Enter');
      await expect.poll(() => getText(page)).toBe(expected);
    }
    for (const expected of [...afterEachEnter]
      .reverse()
      .slice(1)
      .concat(input)) {
      await page.keyboard.press('Control+z');
      await expect.poll(() => getText(page)).toBe(expected);
    }
  }
});

test('handles Backspace after list and task markers without changing other edits', async ({
  page,
}) => {
  const cases = [
    {
      text: '> - parent\n>   - child',
      prefix: '>   - ',
      result: '> - parent\n> - child',
    },
    {
      text: '> 1. parent\n>   2. child',
      prefix: '>   2. ',
      result: '> 1. parent\n> 2. child',
    },
    {
      text: '> - text',
      prefix: '> - ',
      result: '> text',
    },
    {
      text: '> 10. text',
      prefix: '> 10. ',
      result: '> text',
    },
  ] as const;

  for (const { text, prefix, result } of cases) {
    const cursor = text.lastIndexOf('\n') + 1 + prefix.length;
    await setNote(page, text, cursor);
    await page.locator('#editor .cm-content').focus();
    await page.keyboard.press('Backspace');
    await expect.poll(() => getText(page)).toBe(result);
  }

  const task = '> - parent\n>   - [ ] child';
  const taskPrefix = '>   - [ ] ';
  await setNote(page, task, task.lastIndexOf('\n') + 1 + taskPrefix.length);
  await page.locator('#editor .cm-content').focus();
  await page.keyboard.press('Backspace');
  await expect.poll(() => getText(page)).toBe('> - parent\n>   - child');
  await page.keyboard.press('Backspace');
  await expect.poll(() => getText(page)).toBe('> - parent\n> - child');
  await page.keyboard.press('Backspace');
  await expect.poll(() => getText(page)).toBe('> - parent\n> child');

  await setNote(page, '> - text', '> - te'.length);
  await page.locator('#editor .cm-content').focus();
  await page.keyboard.press('Backspace');
  await expect.poll(() => getText(page)).toBe('> - txt');
});

test('keeps list marker gaps aligned across nesting levels and inside quotes', async ({
  page,
}) => {
  const text =
    [
      '- bullet-1',
      '  - bullet-2',
      '    - bullet-3',
      '      - bullet-4',
      '1. ordered-1',
      '10. ordered-10',
      '   2. ordered-2',
      '      3. ordered-3',
      '         4. ordered-4',
      '> - quoted-1',
      '>   - quoted-2',
      '- [ ] open task',
    ].join('\n') + '\n';
  await setNote(page, text, text.length);

  const geometry = await page.evaluate(() => {
    const gapFor = (label: string, selector: string) => {
      const line = [...document.querySelectorAll('.cm-line')].find((element) =>
        element.textContent?.includes(label),
      );
      const marker = line?.querySelector<HTMLElement>(selector);
      const walker = line
        ? document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
        : undefined;
      let textNode: Text | undefined;
      while (walker?.nextNode()) {
        if (
          walker.currentNode instanceof Text &&
          walker.currentNode.textContent?.includes(label)
        ) {
          textNode = walker.currentNode;
          break;
        }
      }
      if (line === undefined || marker === null || textNode === undefined) {
        throw new Error(`Could not measure list marker for ${label}.`);
      }
      const range = document.createRange();
      range.selectNodeContents(textNode);
      const markerRect = marker.getBoundingClientRect();
      const textRect = range.getBoundingClientRect();
      const styles = getComputedStyle(line);
      const quoteMarker = getComputedStyle(line, '::before');
      return {
        gap: textRect.left - markerRect.right,
        markerRight: markerRect.right,
        markerLeft: markerRect.left,
        textLeft: textRect.left,
        lineLeft: line.getBoundingClientRect().left,
        quoteBorderLeft:
          line.getBoundingClientRect().left +
          Number.parseFloat(quoteMarker.left),
        quoteBorder: Number.parseFloat(styles.borderInlineStartWidth),
        textCenter: textRect.top + textRect.height / 2,
      };
    };
    const taskLine = [...document.querySelectorAll('.cm-line')].find(
      (element) => element.textContent?.includes('open task'),
    );
    const checkbox = taskLine?.querySelector<HTMLInputElement>(
      '.cm-chernovik-task-checkbox',
    );
    const taskText = taskLine
      ? [...taskLine.childNodes]
          .map((child) => {
            const walker = document.createTreeWalker(
              child,
              NodeFilter.SHOW_TEXT,
            );
            while (walker.nextNode()) {
              if (
                walker.currentNode instanceof Text &&
                walker.currentNode.textContent?.includes('open task')
              ) {
                return walker.currentNode;
              }
            }
            return undefined;
          })
          .find((node): node is Text => node instanceof Text)
      : undefined;
    if (taskLine === undefined || checkbox === null || taskText === undefined) {
      throw new Error('Could not measure task checkbox alignment.');
    }
    const taskRange = document.createRange();
    taskRange.selectNodeContents(taskText);
    const checkboxRect = checkbox.getBoundingClientRect();
    const taskTextRect = taskRange.getBoundingClientRect();
    return {
      bullets: [1, 2, 3, 4].map((level) =>
        gapFor(`bullet-${level}`, '.cm-chernovik-list-bullet-widget'),
      ),
      ordered: [
        'ordered-1',
        'ordered-10',
        'ordered-2',
        'ordered-3',
        'ordered-4',
      ].map((label) => gapFor(label, '.cm-chernovik-list-ordered-widget')),
      quotes: [1, 2].map((level) =>
        gapFor(`quoted-${level}`, '.cm-chernovik-list-bullet-widget'),
      ),
      task: {
        checkboxLeft: checkboxRect.left,
        markerLeft: gapFor('bullet-1', '.cm-chernovik-list-bullet-widget')
          .markerLeft,
        checkboxCenter: checkboxRect.top + checkboxRect.height / 2,
        textCenter: taskTextRect.top + taskTextRect.height / 2,
      },
    };
  });

  for (const gaps of [geometry.bullets, geometry.ordered]) {
    const values = gaps.map(({ gap }) => gap);
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
  }
  expect(
    Math.abs(
      geometry.ordered[0]!.markerRight - geometry.ordered[1]!.markerRight,
    ),
  ).toBeLessThanOrEqual(1);
  for (const {
    gap,
    markerLeft,
    textLeft,
    quoteBorderLeft,
    quoteBorder,
  } of geometry.quotes) {
    expect(gap).toBeGreaterThan(0);
    expect(quoteBorder).toBe(0);
    expect(quoteBorderLeft).toBeLessThan(markerLeft);
    expect(markerLeft).toBeLessThan(textLeft);
  }
  expect(
    Math.abs(geometry.task.checkboxLeft - geometry.task.markerLeft),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(geometry.task.checkboxCenter - geometry.task.textCenter),
  ).toBeLessThanOrEqual(1);
});

test('aligns heading, paragraph, quote, and list text on one left edge', async ({
  page,
}) => {
  const text = [
    '# Heading one',
    '## Heading two',
    'Paragraph text',
    '> Quoted text',
    '- Listed text',
  ].join('\n');
  await setNote(page, text, text.length);

  const leftEdges = await page.evaluate(() => {
    const labels = [
      'Heading one',
      'Heading two',
      'Paragraph text',
      'Quoted text',
      'Listed text',
    ];
    return labels.map((label) => {
      const line = [...document.querySelectorAll('.cm-line')].find((element) =>
        element.textContent?.includes(label),
      );
      if (!line) {
        throw new Error(`Could not find editor line for ${label}.`);
      }
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node instanceof Text && node.textContent?.includes(label)) {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect().left;
        }
      }
      throw new Error(`Could not measure editor text for ${label}.`);
    });
  });
  expect(Math.max(...leftEdges) - Math.min(...leftEdges)).toBeLessThanOrEqual(
    1,
  );
});

test('keeps list markers inside the panel and aligns list text at every width', async ({
  page,
}) => {
  const text = [
    'Paragraph reference',
    '- Bullet marker',
    '  - Nested bullet marker',
    '1. Ordered one marker',
    '10. Ordered ten marker',
    '100. Ordered hundred marker',
    '- [ ] Unchecked task marker',
    '- [x] Checked task marker',
    '> Quote with list:',
    '> - Quoted bullet marker',
    'Trailing paragraph',
  ].join('\n');
  await setNote(page, text, text.length);

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Тема: светлая' }).click();
    }

    for (const width of [960, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((position) => {
        window.editorPlayground.editor.setSelection(position);
      }, text.length);

      const geometry = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>('#editor');
        if (!panel) {
          throw new Error('Editor panel is missing.');
        }
        const panelBounds = panel.getBoundingClientRect();
        const markerSpecs = [
          ['Bullet marker', '.cm-chernovik-list-bullet-widget'],
          ['Nested bullet marker', '.cm-chernovik-list-bullet-widget'],
          ['Ordered one marker', '.cm-chernovik-list-ordered-widget'],
          ['Ordered ten marker', '.cm-chernovik-list-ordered-widget'],
          ['Ordered hundred marker', '.cm-chernovik-list-ordered-widget'],
          ['Unchecked task marker', '.cm-chernovik-task-checkbox'],
          ['Checked task marker', '.cm-chernovik-task-checkbox'],
          ['Quoted bullet marker', '.cm-chernovik-list-bullet-widget'],
        ] as const;
        const findLine = (label: string): HTMLElement => {
          const line = [
            ...document.querySelectorAll<HTMLElement>('.cm-line'),
          ].find((element) => element.textContent?.includes(label));
          if (!line) {
            throw new Error(`Could not find editor line for ${label}.`);
          }
          return line;
        };
        const markerBounds = markerSpecs.map(([label, selector]) => {
          const marker = findLine(label).querySelector<HTMLElement>(selector);
          if (!marker) {
            throw new Error(`Could not find marker for ${label}.`);
          }
          const bounds = marker.getBoundingClientRect();
          return {
            label,
            left: bounds.left,
            right: bounds.right,
            top: bounds.top,
            bottom: bounds.bottom,
          };
        });
        const textLeft = (label: string): number => {
          const line = findLine(label);
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (node instanceof Text && node.textContent?.includes(label)) {
              const range = document.createRange();
              range.selectNodeContents(node);
              return range.getBoundingClientRect().left;
            }
          }
          throw new Error(`Could not measure editor text for ${label}.`);
        };
        return {
          panelLeft: panelBounds.left,
          panelRight: panelBounds.right,
          panelTop: panelBounds.top,
          panelBottom: panelBounds.bottom,
          markers: markerBounds,
          textLefts: [
            'Paragraph reference',
            'Bullet marker',
            'Nested bullet marker',
            'Ordered one marker',
            'Ordered ten marker',
            'Ordered hundred marker',
            'Unchecked task marker',
            'Checked task marker',
            'Quoted bullet marker',
          ].map(textLeft),
        };
      });

      for (const marker of geometry.markers) {
        expect(
          marker.left,
          `${theme} ${width}px ${marker.label} left edge`,
        ).toBeGreaterThanOrEqual(geometry.panelLeft);
        expect(
          marker.right,
          `${theme} ${width}px ${marker.label} right edge`,
        ).toBeLessThanOrEqual(geometry.panelRight);
        expect(
          marker.top,
          `${theme} ${width}px ${marker.label} top edge`,
        ).toBeGreaterThanOrEqual(geometry.panelTop);
        expect(
          marker.bottom,
          `${theme} ${width}px ${marker.label} bottom edge`,
        ).toBeLessThanOrEqual(geometry.panelBottom);
      }
      expect(
        Math.max(...geometry.textLefts) - Math.min(...geometry.textLefts),
        `${theme} ${width}px list text alignment`,
      ).toBeLessThanOrEqual(1);

      const hundredMarkerPosition = text.indexOf('Ordered hundred marker');
      await page.evaluate((position) => {
        window.editorPlayground.editor.setSelection(position);
      }, hundredMarkerPosition);
      const activeMarker = page
        .locator('.cm-line')
        .filter({ hasText: 'Ordered hundred marker' })
        .locator('.cm-chernovik-list-ordered-marker');
      await expect(activeMarker).toHaveCount(1);
      const activeGeometry = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>('#editor');
        const line = [
          ...document.querySelectorAll<HTMLElement>('.cm-line'),
        ].find((element) =>
          element.textContent?.includes('Ordered hundred marker'),
        );
        const marker = line?.querySelector<HTMLElement>(
          '.cm-chernovik-list-ordered-marker',
        );
        if (!panel || !line || !marker) {
          throw new Error('Active ordered marker geometry is unavailable.');
        }
        const panelBounds = panel.getBoundingClientRect();
        const markerBounds = marker.getBoundingClientRect();
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (
            node instanceof Text &&
            node.textContent?.includes('Ordered hundred marker')
          ) {
            const range = document.createRange();
            range.selectNodeContents(node);
            return {
              panelLeft: panelBounds.left,
              panelRight: panelBounds.right,
              panelTop: panelBounds.top,
              panelBottom: panelBounds.bottom,
              markerLeft: markerBounds.left,
              markerRight: markerBounds.right,
              markerTop: markerBounds.top,
              markerBottom: markerBounds.bottom,
              textLeft: range.getBoundingClientRect().left,
            };
          }
        }
        throw new Error('Could not measure active ordered text.');
      });
      expect(activeGeometry.markerLeft).toBeGreaterThanOrEqual(
        activeGeometry.panelLeft,
      );
      expect(activeGeometry.markerRight).toBeLessThanOrEqual(
        activeGeometry.panelRight,
      );
      expect(activeGeometry.markerTop).toBeGreaterThanOrEqual(
        activeGeometry.panelTop,
      );
      expect(activeGeometry.markerBottom).toBeLessThanOrEqual(
        activeGeometry.panelBottom,
      );
      expect(
        Math.abs(activeGeometry.textLeft - geometry.textLefts[0]!),
        `${theme} ${width}px active ordered text alignment`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test('keeps the quote stripe continuous through lists and blank quoted lines', async ({
  page,
}) => {
  const text = [
    '> Цитата',
    '> - Пункт списка',
    '>   - Вложенный пункт',
    '>',
    '> - После пустой строки',
    '> > Вложенная цитата',
    '> > - Список во вложенной цитате',
    '> >',
    '> > > Глубокая цитата',
  ].join('\n');
  await setNote(page, text, text.length);

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await page.getByRole('button', { name: 'Тема: светлая' }).click();
    }

    const stripes = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.cm-line')]
        .filter((line) =>
          [...line.classList].some((name) =>
            name.startsWith('cm-chernovik-quote-line-'),
          ),
        )
        .map((line) => {
          const lineBounds = line.getBoundingClientRect();
          const stripe = getComputedStyle(line, '::before');
          const inlineStart = Number.parseFloat(stripe.insetInlineStart);
          const blockStart = Number.parseFloat(stripe.insetBlockStart);
          const blockEnd = Number.parseFloat(stripe.insetBlockEnd);
          return {
            left: lineBounds.left + inlineStart,
            top: lineBounds.top + blockStart,
            bottom: lineBounds.bottom - blockEnd,
            borderWidth: Number.parseFloat(stripe.borderInlineStartWidth),
            content: stripe.content,
          };
        }),
    );

    expect(stripes).toHaveLength(text.split('\n').length);
    for (const stripe of stripes) {
      expect(stripe.content).not.toBe('none');
      expect(stripe.borderWidth).toBeGreaterThan(0);
    }
    expect(
      Math.max(...stripes.map((stripe) => stripe.left)) -
        Math.min(...stripes.map((stripe) => stripe.left)),
    ).toBeLessThanOrEqual(1);
    for (let index = 1; index < stripes.length; index += 1) {
      const previous = stripes[index - 1];
      const current = stripes[index];
      if (!previous || !current) {
        throw new Error('Quote stripe geometry is incomplete.');
      }
      expect(
        current.top - previous.bottom,
        `${theme} line ${index} gap`,
      ).toBeLessThanOrEqual(1);
    }
  }
});

test('keeps H1-H6 text fixed when heading markers enter the active line', async ({
  page,
}) => {
  const headings = [
    '# Heading level 1',
    '## Heading level 2',
    '### Heading level 3',
    '#### Heading level 4',
    '##### Heading level 5',
    '###### Heading level 6',
  ];
  const text = [...headings, 'Trailing paragraph'].join('\n');
  await setNote(page, text, text.length);
  await expect(page.locator('.cm-chernovik-heading-marker')).toHaveCount(0);

  const hiddenPositions = await page.evaluate(
    (labels) => {
      const textLeft = (label: string): number => {
        const line = [...document.querySelectorAll('.cm-line')].find(
          (element) => element.textContent?.includes(label),
        );
        if (!line) {
          throw new Error(`Could not find editor heading ${label}.`);
        }
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (node instanceof Text && node.textContent?.includes(label)) {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getBoundingClientRect().left;
          }
        }
        throw new Error(`Could not measure editor heading ${label}.`);
      };
      return labels.map(textLeft);
    },
    headings.map((heading) => heading.replace(/^#+ /u, '')),
  );

  for (const heading of headings) {
    const label = heading.replace(/^#+ /u, '');
    const anchor = text.indexOf(label);
    await page.evaluate((position) => {
      window.editorPlayground.editor.setSelection(position);
    }, anchor);
    const headingMarker = page.locator('.cm-chernovik-heading-marker');
    await expect(headingMarker).toHaveCount(1);
    const activeLeft = await page.evaluate((activeLabel) => {
      const line = [...document.querySelectorAll('.cm-line')].find((element) =>
        element.textContent?.includes(activeLabel),
      );
      const headingText = line?.querySelector(
        '.cm-chernovik-heading-marker-text',
      );
      const walker = line
        ? document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
        : undefined;
      while (walker?.nextNode()) {
        const node = walker.currentNode;
        if (node instanceof Text && node.textContent?.includes(activeLabel)) {
          const range = document.createRange();
          range.selectNodeContents(node);
          const markerBounds = headingText?.getBoundingClientRect();
          if (
            !markerBounds ||
            markerBounds.right > range.getBoundingClientRect().left
          ) {
            throw new Error(
              `Heading marker for ${activeLabel} is not in the left margin.`,
            );
          }
          return range.getBoundingClientRect().left;
        }
      }
      throw new Error(`Could not measure active heading ${activeLabel}.`);
    }, label);
    const index = headings.indexOf(heading);
    expect(Math.abs(activeLeft - hiddenPositions[index]!)).toBeLessThanOrEqual(
      1,
    );
  }
});

test('supports mouse drag, double-click, Shift+Arrow, and Ctrl+A selection', async ({
  page,
}) => {
  await setNote(page, 'альфа бета');
  const content = page.locator('#editor .cm-content');
  await content.selectText();
  expect(await selectionLength(page)).toBe('альфа бета'.length);

  const line = page.locator('#editor .cm-line').first();
  const box = await line.boundingBox();
  expect(box).not.toBeNull();
  if (box === null) {
    throw new Error('Не удалось получить координаты строки редактора.');
  }
  await page.mouse.dblclick(box.x + 30, box.y + box.height / 2);
  expect(await selectionLength(page)).toBeGreaterThan(0);
  expect(await selectionLength(page)).toBeLessThan('альфа бета'.length);

  await content.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await selectionLength(page)).toBe(1);
  await page.keyboard.press('Control+A');
  expect(await selectionLength(page)).toBe('альфа бета'.length);
});

test('live previews Markdown without changing copied or undoable source text', async ({
  page,
}) => {
  const text = [
    '# Заголовок',
    '**Жирный**',
    '[Ссылка](https://example.test)',
    '> Цитата',
    '---',
    '```ts',
    '**Буквальный текст**',
    '```',
  ].join('\n');
  await setNote(page, text);

  const lines = page.locator('#editor .cm-line');
  await expect(lines.nth(0)).toContainText('# Заголовок');
  await expect(lines.nth(1)).not.toContainText('**');
  await expect(lines.nth(2)).not.toContainText('https://example.test');
  await expect(lines.nth(3)).not.toContainText('> Цитата');
  await expect(lines.nth(4)).not.toContainText('---');
  await expect(lines.nth(5)).toHaveClass(/cm-chernovik-code-fence-line/);
  await expect(lines.nth(6)).toContainText('**Буквальный текст**');

  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(12);
  });
  await expect(lines.nth(0)).not.toContainText('# Заголовок');
  await expect(lines.nth(1)).toContainText('**Жирный**');
  await expect(lines.nth(2)).not.toContainText('https://example.test');

  await page.evaluate(() => {
    window.editorPlayground.editor.setLivePreview(false);
  });
  await expect(lines.nth(0)).toContainText('# Заголовок');
  await expect(lines.nth(1)).toContainText('**Жирный**');
  await page.evaluate(() => {
    window.editorPlayground.editor.setLivePreview(true);
  });
  const boldMarkup = '**Жирный**';
  const boldFrom = text.indexOf(boldMarkup);
  await page.evaluate(
    ({ from, to }) => {
      window.editorPlayground.editor.setSelection(from, to);
    },
    { from: boldFrom, to: boldFrom + boldMarkup.length },
  );
  await expect(lines.nth(1)).toContainText(boldMarkup);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('#editor .cm-content').focus();
  await page.keyboard.press('Control+C');
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(boldMarkup);
  await expect.poll(() => getText(page)).toBe(text);

  await page.evaluate(() => {
    window.editorPlayground.setText('слово', 0, 5);
    window.editorPlayground.editor.execCommand('bold');
  });
  await expect.poll(() => getText(page)).toBe('**слово**');
  await page.evaluate(() => {
    window.editorPlayground.editor.execCommand('undo');
  });
  await expect.poll(() => getText(page)).toBe('слово');
  await page.evaluate(() => {
    window.editorPlayground.editor.execCommand('redo');
  });
  await expect.poll(() => getText(page)).toBe('**слово**');
});

const captureLivePreviewScreens =
  process.env.CAPTURE_LIVE_PREVIEW === '1' ? test : test.skip;
const captureListScreens = process.env.CAPTURE_LISTS === '1' ? test : test.skip;

captureLivePreviewScreens(
  'captures Live Preview in both themes',
  async ({ page }) => {
    const text = [
      '# Заголовок H1',
      '## Заголовок H2',
      '### Заголовок H3',
      '#### Заголовок H4',
      '',
      '**Жирный**, *курсив*, ~~зачёркнутый~~ и `код`.',
      '> Цитата',
      '> > Вложенная цитата',
      '[Ссылка](https://example.test) и https://plain.example.test',
      '',
      '---',
      '',
      '```ts',
      'const example = "**не разметка**";',
      '```',
    ].join('\n');
    const screenshotsDirectory = fileURLToPath(
      new URL('../../../../docs/stages/5/screens/', import.meta.url),
    );
    mkdirSync(screenshotsDirectory, { recursive: true });
    await setNote(page, text);

    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') {
        await page.getByRole('button', { name: 'Тема: светлая' }).click();
      }
      await page.screenshot({
        path: `${screenshotsDirectory}/5.1-${theme}-heading.png`,
        fullPage: true,
      });
      await page.evaluate(
        (position) => {
          window.editorPlayground.editor.setSelection(position);
        },
        text.indexOf('Жирный') + 2,
      );
      await page.screenshot({
        path: `${screenshotsDirectory}/5.1-${theme}-inline-format.png`,
        fullPage: true,
      });
      await page.evaluate(() => {
        window.editorPlayground.editor.setSelection(0);
      });
    }
  },
);

captureListScreens(
  'captures nested lists and tasks in both themes',
  async ({ page }) => {
    const text = [
      '# Вложенные списки',
      '- Первый уровень',
      '  - Второй уровень',
      '    - Третий уровень',
      '      - Четвёртый уровень',
      '1. Нумерованный пункт',
      '2) Второй номер',
      '- [ ] Непроверенная задача',
      '- [x] Выполненная задача',
      '> - Список в цитате',
      '>   - Вложенный пункт цитаты',
      `- Длинный пункт ${'перенос текста '.repeat(20)}`,
    ].join('\n');
    await setNote(page, `${text}\n`, text.length + 1);
    const wrappedLine = page
      .locator('.cm-line')
      .filter({ hasText: 'Длинный пункт' });
    const wrappedLineHeight = await wrappedLine.evaluate(
      (line) =>
        line.getBoundingClientRect().height /
        Number.parseFloat(getComputedStyle(line).lineHeight),
    );
    expect(wrappedLineHeight).toBeGreaterThan(1);
    const wrappedTextLines = await wrappedLine.evaluate((line) => {
      const content = [...line.querySelectorAll('.cm-chernovik-list')].find(
        (element) => element.textContent?.includes('Длинный пункт'),
      );
      if (content === undefined) {
        throw new Error('List item text decoration is missing.');
      }
      const range = document.createRange();
      range.selectNodeContents(content);
      return [...range.getClientRects()]
        .map(({ left, top }) => ({ left, top }))
        .filter(
          (rect, index, rectangles) =>
            rectangles.findIndex((candidate) => candidate.top === rect.top) ===
            index,
        );
    });
    const [firstWrappedLine, secondWrappedLine] = wrappedTextLines;
    if (firstWrappedLine === undefined || secondWrappedLine === undefined) {
      throw new Error('Long list item did not wrap to a second visual line.');
    }
    expect(secondWrappedLine.left).toBeCloseTo(firstWrappedLine.left, 0);

    for (const theme of ['light', 'dark'] as const) {
      if (theme === 'dark') {
        await page.getByRole('button', { name: 'Тема: светлая' }).click();
      }
      await page.screenshot({
        path: fileURLToPath(
          new URL(
            `../../../../docs/stages/5/screens/5.2-${theme}-lists.png`,
            import.meta.url,
          ),
        ),
        fullPage: true,
      });
    }
  },
);

test('runs every formatting command on a selection and an empty line', async ({
  page,
}) => {
  const buttons = page.locator('#command-toolbar [data-command]');
  const buttonNames = await buttons.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-command')),
  );
  expect(buttonNames).toEqual([
    'bold',
    'italic',
    'strikethrough',
    'inlineCode',
    'heading1',
    'heading2',
    'heading3',
    'bulletList',
    'orderedList',
    'checklist',
    'toggleTask',
    'quote',
    'codeBlock',
    'link',
    'undo',
    'redo',
    'indent',
    'outdent',
  ]);

  for (const { name, text, selected, result } of commandCases) {
    const from = text.indexOf(selected);
    await setNote(page, text, from, from + selected.length);
    await page.getByTestId(`command-${name}`).click();
    await expect.poll(() => getText(page)).toBe(result);
  }

  await page.reload();
  await expect(page.locator('#editor .cm-editor')).toBeVisible();
  await setNote(page, 'до');
  await page.locator('#editor .cm-content').press('End');
  await page.keyboard.type(' после');
  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(0, 2);
  });
  await page.getByTestId('command-undo').click();
  await expect.poll(() => getText(page)).toBe('до');
  await page.getByTestId('command-redo').click();
  await expect.poll(() => getText(page)).toBe('до после');

  for (const { name, result } of emptyLineCases) {
    await page.reload();
    await expect(page.locator('#editor .cm-editor')).toBeVisible();
    await setNote(page, '');
    await page.getByTestId(`command-${name}`).click();
    await expect.poll(() => getText(page)).toBe(result);
  }
});

test('keeps remote Y.Doc changes when local edits are undone', async ({
  page,
}) => {
  await setNote(page, '');
  const content = page.locator('#editor .cm-content');
  await content.click();
  await page.keyboard.type('локально');
  await page.evaluate(() => {
    window.editorPlayground.appendRemoteText(' удалённо');
  });
  await expect.poll(() => getText(page)).toBe('локально удалённо');

  await page.evaluate(() => {
    window.editorPlayground.editor.execCommand('undo');
  });
  await expect.poll(() => getText(page)).toBe(' удалённо');
  await page.evaluate(() => {
    window.editorPlayground.editor.execCommand('redo');
  });
  await expect.poll(() => getText(page)).toBe('локально удалённо');
});

test('decorates tags and wiki links but not code or URL text', async ({
  page,
}) => {
  const tags = page.locator('#editor .cm-chernovik-tag');
  const links = page.locator('#editor .cm-chernovik-wiki-link');
  await expect(tags).toHaveCount(1);
  await expect(links).toHaveCount(1);
  await expect(tags.first()).toHaveText('#пример');
  await expect(links.first()).toContainText('[[цель заметки]]');
  expect(await tags.allTextContents()).not.toContain('#скрытый-тег');
  expect(await tags.allTextContents()).not.toContain('#часть');
  expect(await links.allTextContents()).not.toContain('[[скрытая цель]]');
  await expect(page.locator('#tag-count')).toHaveText('1');
  await expect(page.locator('#wiki-link-count')).toHaveText('1');
});

test('benchmarks typing in a 20,000-character document', async ({
  page,
}, testInfo) => {
  await page.locator('#insert-length').fill('20000');
  await page.locator('#insert-length-button').click();
  await expect.poll(async () => (await getText(page)).length).toBe(20_000);

  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(20_000);
  });
  const samples: number[] = [];
  for (let index = 0; index < 200; index += 1) {
    const start = performance.now();
    await page.keyboard.type('x');
    samples.push(performance.now() - start);
  }
  const sorted = [...samples].sort((left, right) => left - right);
  const median = (sorted[99]! + sorted[100]!) / 2;
  const metrics = {
    characters: samples.length,
    medianMs: median,
    maxMs: Math.max(...samples),
  };
  console.log(`Typing metrics: ${JSON.stringify(metrics)}`);
  await testInfo.attach('typing-metrics.json', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });

  if (median > 50) {
    console.warn(
      `BENCHMARK WARNING typing median: ${median} ms exceeds the 50 ms target.`,
    );
  }
  expect(median).toBeLessThanOrEqual(100);
  await expect.poll(async () => (await getText(page)).length).toBe(20_200);
  await page.evaluate(() => {
    window.editorPlayground.editor.scrollToPosition(20_200);
    window.editorPlayground.editor.scrollToPosition(0);
  });
});

test('benchmarks tag completion with 200 tags in 130k text and 5k suggestions', async ({
  page,
}, testInfo) => {
  const rows = Array.from({ length: 1_287 }, (_, index) => {
    const tag =
      index >= 500 && index < 700 ? `#tag${index - 500} ` : `item ${index} `;
    return tag.padEnd(index === 1_286 ? 114 : 100, 'x');
  });
  rows[1_286] = rows[1_286]!.slice(0, -1) + ' ';
  const text = rows.join('\n');
  await setNote(page, text, text.length);
  await expect.poll(() => getText(page)).toHaveLength(130_000);
  expect(text.match(/#tag\d+/gu)).toHaveLength(200);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  const visibleTagCount = await page.locator('.cm-chernovik-tag').count();
  await page.locator('#editor .cm-content').focus();

  const typingSamples: number[] = [];
  for (let index = 0; index < 100; index += 1) {
    const start = performance.now();
    await page.keyboard.insertText('x');
    typingSamples.push(performance.now() - start);
  }

  await page.evaluate(() =>
    window.editorPlayground.setTagSuggestions(
      Array.from({ length: 5_000 }, (_, index) => ({
        name: `performance-tag-${String(index).padStart(4, '0')}`,
        count: 5_000 - index,
      })),
    ),
  );
  await setNote(page, text, text.length);
  const popup = page.getByRole('listbox');
  const completionSamples: number[] = [];
  const suggestionUpdateSamples: number[] = [];
  for (let index = 0; index < 20; index += 1) {
    await page.evaluate(() =>
      window.editorPlayground.editor.setSelection(
        window.editorPlayground.text.length,
      ),
    );
    await page.locator('#editor .cm-content').focus();
    await page.evaluate(() => {
      performance.clearMarks('tag-completion-start');
      performance.clearMarks('tag-completion-ready');
      performance.clearMeasures('tag-completion');
      const content = document.querySelector('#editor .cm-content');
      if (!content) {
        throw new Error('Editor content is missing.');
      }
      content.addEventListener(
        'beforeinput',
        (event) => {
          if (event.data?.includes('#')) {
            performance.mark('tag-completion-start');
          }
        },
        { once: true },
      );
      const observer = new MutationObserver(() => {
        if (document.querySelector('.cm-tooltip-autocomplete li')) {
          performance.mark('tag-completion-ready');
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    await page.keyboard.insertText('#perf');
    await expect(popup).toBeVisible();
    completionSamples.push(
      await page.evaluate(() => {
        performance.measure(
          'tag-completion',
          'tag-completion-start',
          'tag-completion-ready',
        );
        return (
          performance.getEntriesByName('tag-completion').at(-1)?.duration ?? 0
        );
      }),
    );
    await expect(popup.locator('li')).toHaveCount(8);

    await page.evaluate((version) => {
      const suggestions = Array.from({ length: 5_000 }, (_, item) => ({
        name: `performance-tag-${String(item).padStart(4, '0')}`,
        count: 6_000 + version * 5_000 - item,
      }));
      const currentDetail = document.querySelector(
        '.cm-tooltip-autocomplete .cm-completionDetail',
      );
      if (!currentDetail) {
        throw new Error('Tag completion details are missing.');
      }
      const previousText = currentDetail.textContent;
      performance.clearMarks('tag-update-start');
      performance.clearMarks('tag-update-ready');
      performance.clearMeasures('tag-suggestion-update');
      performance.mark('tag-update-start');
      const observer = new MutationObserver(() => {
        const detail = document.querySelector(
          '.cm-tooltip-autocomplete .cm-completionDetail',
        );
        if (detail && detail.textContent !== previousText) {
          performance.mark('tag-update-ready');
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      window.editorPlayground.setTagSuggestions(suggestions);
    }, index);
    await expect(popup.locator('.cm-completionDetail').first()).toHaveText(
      String(6_000 + index * 5_000),
    );
    suggestionUpdateSamples.push(
      await page.evaluate(() => {
        performance.measure(
          'tag-suggestion-update',
          'tag-update-start',
          'tag-update-ready',
        );
        return (
          performance.getEntriesByName('tag-suggestion-update').at(-1)
            ?.duration ?? 0
        );
      }),
    );
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const { editor, text } = window.editorPlayground;
      const from = text.length - '#perf'.length;
      text.delete(from, '#perf'.length);
      editor.setSelection(from);
    });
  }

  const metrics = {
    characters: 130_000,
    documentTagCount: 200,
    visibleTagCount,
    suggestionCount: 5_000,
    iterations: completionSamples.length,
    inputP95Ms: percentile95(typingSamples),
    completionOpenP95Ms: percentile95(completionSamples),
    completionUpdateP95Ms: percentile95(suggestionUpdateSamples),
  };
  console.log(`Tag completion metrics: ${JSON.stringify(metrics)}`);
  await testInfo.attach('tag-completion-benchmark.json', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });
  if (metrics.inputP95Ms > 20) {
    console.warn(`Typing P95 exceeds the 20 ms target: ${metrics.inputP95Ms}`);
  }
  if (metrics.completionOpenP95Ms > 50) {
    console.warn(
      `Completion-open P95 exceeds the 50 ms target: ${metrics.completionOpenP95Ms}`,
    );
  }
  if (metrics.completionUpdateP95Ms > 50) {
    console.warn(
      `Suggestion-update P95 exceeds the 50 ms target: ${metrics.completionUpdateP95Ms}`,
    );
  }
  expect(metrics.inputP95Ms).toBeLessThanOrEqual(40);
  expect(metrics.completionOpenP95Ms).toBeLessThanOrEqual(100);
  expect(metrics.completionUpdateP95Ms).toBeLessThanOrEqual(100);
  await page.evaluate(() =>
    window.editorPlayground.editor.scrollToPosition(50_000),
  );
  await expect(page.locator('.cm-chernovik-tag').first()).toBeVisible();
});

test('benchmarks list editing on a 130,000-character document', async ({
  page,
}, testInfo) => {
  const rows = Array.from({ length: 1_300 }, (_, index) => {
    const marker =
      index % 4 === 0
        ? '- [ ] '
        : index % 4 === 1
          ? '- '
          : index % 4 === 2
            ? `${(index % 20) + 1}. `
            : '+ ';
    return `${marker}item ${index} ${'x'.repeat(88)}`;
  });
  const text = rows.join('\n').slice(0, 130_000);
  await setNote(page, text, text.length);
  await expect.poll(() => getText(page)).toHaveLength(130_000);

  const typingSamples: number[] = [];
  for (let index = 0; index < 100; index += 1) {
    const start = performance.now();
    await page.keyboard.insertText('x');
    typingSamples.push(performance.now() - start);
  }

  await page.evaluate(() => {
    window.editorPlayground.editor.setSelection(
      window.editorPlayground.getText().length,
    );
    window.__listInteractionMetrics = { enter: [], click: [] };
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Enter') {
          const started = performance.now();
          requestAnimationFrame(() => {
            window.__listInteractionMetrics?.enter.push(
              performance.now() - started,
            );
          });
        }
      },
      true,
    );
    document.addEventListener(
      'click',
      (event) => {
        if (
          event.target instanceof Element &&
          event.target.matches('.cm-chernovik-task-checkbox')
        ) {
          const started = performance.now();
          requestAnimationFrame(() => {
            window.__listInteractionMetrics?.click.push(
              performance.now() - started,
            );
          });
        }
      },
      true,
    );
  });

  await page.locator('#editor .cm-content').focus();
  const enterSamples: number[] = [];
  for (let index = 0; index < 100; index += 1) {
    await page.keyboard.insertText('x');
    await page.keyboard.press('Enter');
  }
  await expect
    .poll(() =>
      page.evaluate(() => window.__listInteractionMetrics?.enter.length ?? 0),
    )
    .toBe(100);
  enterSamples.push(
    ...(await page.evaluate(
      () => window.__listInteractionMetrics?.enter ?? [],
    )),
  );

  const firstTask = text.indexOf('- [ ]');
  await page.evaluate((position) => {
    window.editorPlayground.editor.setSelection(
      window.editorPlayground.getText().length,
    );
    window.editorPlayground.editor.scrollToPosition(position);
  }, firstTask);
  const taskCheckbox = page.locator('.cm-chernovik-task-checkbox').first();
  const clickSamples: number[] = [];
  for (let index = 0; index < 20; index += 1) {
    await taskCheckbox.click();
  }
  await expect
    .poll(() =>
      page.evaluate(() => window.__listInteractionMetrics?.click.length ?? 0),
    )
    .toBe(20);
  clickSamples.push(
    ...(await page.evaluate(
      () => window.__listInteractionMetrics?.click ?? [],
    )),
  );

  const metrics = {
    characters: text.length,
    inputP95Ms: percentile95(typingSamples),
    enterFrameP95Ms: percentile95(enterSamples),
    checkboxFrameP95Ms: percentile95(clickSamples),
  };
  console.log(`List metrics: ${JSON.stringify(metrics)}`);
  await testInfo.attach('list-benchmark.json', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });
  expect(metrics.inputP95Ms).toBeLessThanOrEqual(20);
  expect(metrics.enterFrameP95Ms).toBeLessThanOrEqual(30);
  expect(metrics.checkboxFrameP95Ms).toBeLessThanOrEqual(50);
});

test('switches token themes and runs with nonce CSP without external requests', async ({
  page,
}) => {
  const requests: string[] = [];
  const externalRequests: string[] = [];
  const origin = new URL(page.url()).origin;
  page.on('request', (request) => {
    requests.push(request.url());
    if (new URL(request.url()).origin !== origin) {
      externalRequests.push(request.url());
    }
  });
  await page.reload();

  const readColors = () =>
    page.locator('#editor .cm-editor').evaluate((element) => {
      const style = getComputedStyle(element);
      const probe = document.createElement('span');
      probe.style.color = style
        .getPropertyValue('--chernovik-text-primary')
        .trim();
      probe.style.backgroundColor = style
        .getPropertyValue('--chernovik-bg-editor')
        .trim();
      document.body.append(probe);
      const expected = getComputedStyle(probe);
      const colors = {
        actualText: style.color,
        expectedText: expected.color,
        actualBackground: style.backgroundColor,
        expectedBackground: expected.backgroundColor,
      };
      probe.remove();
      return colors;
    });

  const lightColors = await readColors();
  expect(lightColors.actualText).toBe(lightColors.expectedText);
  expect(lightColors.actualBackground).toBe(lightColors.expectedBackground);
  await page.getByRole('button', { name: 'Тема: светлая' }).click();
  await expect(page.locator('#editor .cm-editor')).toHaveAttribute(
    'data-chernovik-theme',
    'dark',
  );
  const darkColors = await readColors();
  expect(darkColors.actualText).toBe(darkColors.expectedText);
  expect(darkColors.actualBackground).toBe(darkColors.expectedBackground);
  expect(darkColors.actualText).not.toBe(lightColors.actualText);
  expect(darkColors.actualBackground).not.toBe(lightColors.actualBackground);

  const response = await page.reload();
  const csp = response?.headers()['content-security-policy'];
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self' 'nonce-chernovik-e2e-nonce'");
  expect(csp).toContain("style-src-attr 'unsafe-inline'");
  const noncedStyles = await page
    .locator('style')
    .evaluateAll((styles) => styles.map((style) => style.nonce));
  expect(noncedStyles.length).toBeGreaterThan(0);
  expect(noncedStyles.every((nonce) => nonce === 'chernovik-e2e-nonce')).toBe(
    true,
  );
  expect(externalRequests).toEqual([]);
  expect(requests.length).toBeGreaterThan(0);
});

test('completes tags from typing and paste, supports keyboard acceptance and undo', async ({
  page,
}) => {
  await setNote(page, '');
  await page.evaluate(() =>
    window.editorPlayground.setTagSuggestions([
      { name: 'Проекты', count: 4 },
      { name: 'работа/проекты', count: 12 },
      { name: 'профиль', count: 2 },
    ]),
  );
  await page.locator('#editor .cm-content').click();
  await page.keyboard.insertText('#пр');

  const popup = page.getByRole('listbox');
  await expect(popup).toBeVisible();
  await expect(popup.locator('li')).toHaveCount(3);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('#Проекты');
  await page.keyboard.press('Control+z');
  await expect.poll(() => getText(page)).toBe('#пр');

  await setNote(page, '');
  await page.locator('#editor .cm-content').click();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText('#про'));
  await page.keyboard.press('Control+v');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.locator('.cm-tooltip-autocomplete li').first().click();
  await expect.poll(() => getText(page)).toBe('#работа/проекты');
});

test('preserves tag Markdown in clipboard and places the caret after completion', async ({
  page,
}) => {
  await setNote(page, '#ta', 3);
  await page.evaluate(() =>
    window.editorPlayground.setTagSuggestions([{ name: 'tag', count: 1 }]),
  );
  await page.locator('#editor .cm-content').focus();
  await page.keyboard.insertText('g');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('#tag');
  await expect
    .poll(() =>
      page.evaluate(() => window.editorPlayground.editor.getSelection()),
    )
    .toEqual({ anchor: 4, head: 4 });

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => window.editorPlayground.editor.setSelection(0, 4));
  await page.locator('#editor .cm-content').focus();
  await page.keyboard.press('Control+c');
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('#tag');
});

test('replaces stale suggestions and supports Tab, Escape, and closed-popup Enter', async ({
  page,
}) => {
  await page.evaluate(() =>
    window.editorPlayground.setTagSuggestions([
      { name: 'tag-old', count: 2 },
      { name: 'tag-old-child', count: 1 },
    ]),
  );
  await page.locator('#editor .cm-content').click();
  await page.keyboard.insertText('#tag');
  const popup = page.getByRole('listbox');
  await expect(popup).toBeVisible();
  await expect(popup.locator('li')).toContainText(['tag-old', 'tag-old-child']);

  await page.evaluate(() =>
    window.editorPlayground.setTagSuggestions([{ name: 'tag-new', count: 3 }]),
  );
  await expect(popup.locator('.cm-completionLabel')).toHaveText(['tag-new']);
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);

  await page.keyboard.insertText('-');
  await expect(popup).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.insertText('n');
  await expect(popup).toBeVisible();
  await setNote(page, '');
  await page.keyboard.insertText('#ta');
  await expect(popup).toBeVisible();
  await page.keyboard.press('Tab');
  await expect.poll(() => getText(page)).toBe('#tag-new');
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('#tag-new\n');
});

test('completes parent tags into their child suggestions and closes on outside click', async ({
  page,
}) => {
  await setNote(page, '');
  await page.evaluate(() =>
    window.editorPlayground.setTagSuggestions([
      { name: 'parent', count: 2 },
      { name: 'parent/child', count: 1 },
    ]),
  );
  await page.locator('#editor .cm-content').click();
  await page.keyboard.insertText('#par');
  const popup = page.getByRole('listbox');
  await expect(popup).toBeVisible();
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('#parent/');
  await expect(popup.locator('li')).toHaveText(['parent/child1']);
  await page.keyboard.press('Enter');
  await expect.poll(() => getText(page)).toBe('#parent/child');

  await setNote(page, '');
  await page.keyboard.insertText('#par');
  await expect(popup).toBeVisible();
  await page.locator('#theme-toggle').click();
  await expect(popup).toHaveCount(0);
});

test('does not open tag completion in headings, code, URLs, read-only, or IME', async ({
  page,
}) => {
  await page.evaluate(() =>
    window.editorPlayground.setTagSuggestions([{ name: 'тег', count: 1 }]),
  );
  for (const text of ['# Заголовок #те', '`#те`', 'https://example.test/#те']) {
    await setNote(page, text, text.length);
    await expect(page.getByRole('listbox')).toHaveCount(0);
  }

  await setNote(page, '');
  await page.evaluate(() => window.editorPlayground.editor.setReadOnly(true));
  await page.locator('#editor .cm-content').click();
  await page.keyboard.insertText('#т');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.evaluate(() => window.editorPlayground.editor.setReadOnly(false));

  await setNote(page, '');
  await page.locator('#editor .cm-content').click();
  const client = await page.context().newCDPSession(page);
  await client.send('Input.imeSetComposition', {
    text: '#т',
    selectionStart: 2,
    selectionEnd: 2,
  });
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await client.send('Input.insertText', { text: '#т' });
  await expect(page.getByRole('listbox')).toBeVisible();
  await client.detach();
});

test('activates a tag only on modifier-click and keeps ordinary click editable', async ({
  page,
}) => {
  await setNote(page, '#работа/проекты');
  const chip = page.locator('.cm-chernovik-tag');
  await expect(chip).toBeVisible();
  await chip.click();
  await expect
    .poll(() => page.evaluate(() => window.editorPlayground.getActivatedTag()))
    .toBeNull();
  await chip.click({ modifiers: ['Control'] });
  await expect
    .poll(() => page.evaluate(() => window.editorPlayground.getActivatedTag()))
    .toBe('работа/проекты');
});

async function setNote(
  page: Page,
  text: string,
  anchor = 0,
  head = anchor,
): Promise<void> {
  await page.evaluate(
    ({ value, selectionAnchor, selectionHead }) => {
      window.editorPlayground.setText(value, selectionAnchor, selectionHead);
    },
    { value: text, selectionAnchor: anchor, selectionHead: head },
  );
}

async function getText(page: Page): Promise<string> {
  return page.evaluate(() => window.editorPlayground.getText());
}

async function selectionLength(page: Page): Promise<number> {
  return page.evaluate(() => {
    const selection = window.editorPlayground.editor.getSelection();
    return Math.abs(selection.head - selection.anchor);
  });
}

function percentile95(samples: readonly number[]): number {
  const sorted = [...samples].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}
