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
