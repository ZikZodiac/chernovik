import {
  _electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import {
  applyUpdate,
  createNoteDoc,
  encodeFullState,
  getText,
} from '@chernovik/core';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const appRoot = resolve(import.meta.dirname, '..');
const electronBinary = resolve(
  appRoot,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32'
    ? 'electron.exe'
    : process.platform === 'darwin'
      ? 'Electron.app/Contents/MacOS/Electron'
      : 'electron',
);
const screenshotDirectory = resolve(appRoot, '../../docs/stages/4/screens');
const editorScreenshotDirectory = resolve(
  appRoot,
  '../../docs/stages/5/screens',
);

let app: ElectronApplication | undefined;
let profile: string | undefined;

test.afterEach(async () => {
  if (app) {
    await app.close();
    app = undefined;
  }
  if (profile) {
    rmSync(profile, { recursive: true, force: true });
    profile = undefined;
  }
});

test('renames a tag and updates the open note without restarting', async () => {
  const page = await launch();
  const noteId = await seedNote(page, '# Rename live\n\n#before');
  await openNote(page, noteId);

  await openTagAction(page, 'before', 'Переименовать…');
  await page.getByLabel('Имя тега').fill('after');
  await page.getByRole('button', { name: 'Подтвердить' }).click();

  await expect(page.locator('.cm-content')).toContainText('#after');
  await expect(page.locator('.cm-content')).not.toContainText('#before');
  await expect(tagRow(page, 'after')).toBeVisible();
  expect(await readNoteText(page, noteId)).toContain('#after');
});

test('previews a merge and keeps one tag binding per note', async () => {
  const page = await launch();
  const first = await seedNote(page, '# Source\n\n#source');
  const second = await seedNote(page, '# Target\n\n#target');
  await refresh(page);

  await openTagAction(page, 'source', 'Переименовать…');
  await page.getByLabel('Имя тега').fill('target');
  await page.getByRole('button', { name: 'Подтвердить' }).click();

  const merge = page.getByRole('dialog', { name: 'Объединить теги?' });
  await expect(merge).toBeVisible();
  await expect(merge.getByRole('button', { name: 'Отмена' })).toBeFocused();
  await expect(merge).toContainText('target');
  await merge.getByRole('button', { name: 'Объединить' }).click();

  const notes = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: { tag: 'target' }, limit: 20 }),
  );
  if (!notes.ok) {
    throw new Error(notes.error.message);
  }
  expect(notes.data.notes.map((note) => note.id).sort()).toEqual(
    [first, second].sort(),
  );
  expect(new Set(notes.data.notes.map((note) => note.id)).size).toBe(2);
  expect(await readNoteText(page, first)).toContain('#target');
  expect(await readNoteText(page, second)).toContain('#target');
  expect(
    await page.evaluate(() => window.chernovik.getTagTree()),
  ).toMatchObject({
    ok: true,
    data: [{ key: 'target' }],
  });
});

test('deletes a tag without deleting its note or leaving its marker', async () => {
  const page = await launch();
  const noteId = await seedNote(page, '# Keep note\n\nBody #remove');
  await refresh(page);

  await openTagAction(page, 'remove', 'Удалить…');
  const dialog = page.getByRole('dialog', { name: 'Удалить тег?' });
  await expect(dialog.getByRole('button', { name: 'Отмена' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Удалить…' }).click();

  expect(await readNoteText(page, noteId)).not.toContain('#remove');
  const notes = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'all', limit: 20 }),
  );
  expect(notes).toMatchObject({ ok: true, data: { notes: [{ id: noteId }] } });
});

test('completes, saves, activates, and removes a tag using the loaded navigation tree', async () => {
  const page = await launch();
  await seedNote(page, '# Tag seed\n\n#новое');
  const noteId = await seedNote(page, '');
  await refresh(page);
  await openNote(page, noteId);

  await page.locator('.cm-content').click();
  await page.keyboard.insertText('#нов');
  const popup = page.getByRole('listbox', { name: 'Completions' });
  await expect(popup).toBeVisible();
  await expect(popup.locator('li')).toContainText(['новое']);
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.locator('.cm-content').innerText())
    .toContain('#новое');
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const response = await window.chernovik.getTagTree();
        return response.ok
          ? (response.data.find((node) => node.key === 'новое')?.count ?? 0)
          : null;
      }),
    )
    .toBe(2);
  await expect(tagRow(page, 'новое').locator('.navigation-count')).toHaveText(
    '2',
  );

  await page.locator('.cm-chernovik-tag').click({ modifiers: ['Control'] });
  await expect(tagRow(page, 'новое')).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.locator(`.note-list-option[data-note-id="${noteId}"]`),
  ).toBeVisible();

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const response = await window.chernovik.getTagTree();
        return response.ok
          ? (response.data.find((node) => node.key === 'новое')?.count ?? 0)
          : null;
      }),
    )
    .toBe(1);
});

test('captures tag chips, suggestions, modifier hover, and selection in light theme', async () => {
  await captureTagEditorScreenshots('light', 'Светлая');
});

test('captures tag chips, suggestions, modifier hover, and selection in dark theme', async () => {
  await captureTagEditorScreenshots('dark', 'Тёмная');
});

async function captureTagEditorScreenshots(
  theme: 'light' | 'dark',
  label: 'Светлая' | 'Тёмная',
): Promise<void> {
  const page = await launch();
  const markdown = '# Tags in the editor\n\n#latin #кириллица #parent/child';
  const noteId = await seedNote(page, markdown);
  await seedNote(page, '# Tag source\n\n#проекты/дизайн #parent/child');
  await refresh(page);
  await openNote(page, noteId);
  mkdirSync(editorScreenshotDirectory, { recursive: true });

  await setTheme(page, label);
  await page.locator('.cm-content').click();
  await page.screenshot({
    path: join(editorScreenshotDirectory, `5.3-tags-${theme}.png`),
    fullPage: true,
    animations: 'disabled',
  });

  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('#про');
  await expect(
    page.getByRole('listbox', { name: 'Completions' }),
  ).toBeVisible();
  await page.screenshot({
    path: join(editorScreenshotDirectory, `5.3-popup-${theme}.png`),
    fullPage: true,
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');

  const chip = page.locator('.cm-chernovik-tag').first();
  const bounds = await chip.boundingBox();
  if (!bounds) {
    throw new Error('The tag chip has no visible bounds.');
  }
  await page.keyboard.down('Control');
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await expect(chip).toHaveClass(/cm-chernovik-tag-hover/u);
  await page.screenshot({
    path: join(editorScreenshotDirectory, `5.3-hover-control-${theme}.png`),
    fullPage: true,
    animations: 'disabled',
  });
  await page.keyboard.up('Control');

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+a');
  await expect(
    page.locator('.cm-chernovik-tag-selected').first(),
  ).toBeVisible();
  await page.screenshot({
    path: join(editorScreenshotDirectory, `5.3-selected-${theme}.png`),
    fullPage: true,
    animations: 'disabled',
  });
}

test('moves a tag with descendants by drag and by the move dialog', async () => {
  const page = await launch();
  await seedNote(
    page,
    '# Nested\n\n#branch/leaf #destination #source/child #elsewhere',
  );
  await refresh(page);
  await expandTag(page, 'branch');
  await dragTagInto(page, 'branch', 'destination');
  await expect(
    tagRow(page, 'destination').locator('.navigation-disclosure'),
  ).toBeVisible();
  await expandTag(page, 'destination');
  await expandTag(page, 'destination/branch');
  await expect(tagRow(page, 'destination/branch/leaf')).toBeVisible();
  expect(
    await readNoteText(page, await noteIdForTitle(page, 'Nested')),
  ).toContain('#destination/branch/leaf');

  await openTagAction(page, 'source', 'Переместить в…');
  await page.getByLabel('Новый родитель').selectOption('elsewhere');
  await page.getByRole('button', { name: 'Подтвердить' }).click();
  await expandTag(page, 'elsewhere');
  await expect(tagRow(page, 'elsewhere/source')).toBeVisible();
  await expandTag(page, 'elsewhere/source');
  await expect(tagRow(page, 'elsewhere/source/child')).toBeVisible();
});

test('drops a nested tag on the Tags heading to move it to root', async () => {
  const page = await launch();
  const noteId = await seedNote(page, '# Root drop\n\n#parent/leaf/child');
  await refresh(page);
  await expandTag(page, 'parent');
  await expandTag(page, 'parent/leaf');

  await tagRow(page, 'parent/leaf').dragTo(
    page.locator('.navigation-section-title', { hasText: 'Теги' }),
  );

  await expect(tagRow(page, 'leaf')).toBeVisible();
  await expect(tagRow(page, 'leaf/child')).toBeVisible();
  expect(await readNoteText(page, noteId)).toContain('#leaf/child');
});

test('assigns a tag when a note card is dropped on a tag row', async () => {
  const page = await launch();
  const noteId = await seedNote(page, '# Drag note\n\nExisting text');
  await seedNote(page, '# Tag seed\n\n#destination');
  await refresh(page);
  const card = page.locator(`.note-list-option[data-note-id="${noteId}"]`);
  const target = tagRow(page, 'destination');
  const sourceBounds = await card.boundingBox();
  const targetBounds = await target.boundingBox();
  if (!sourceBounds || !targetBounds) {
    throw new Error('The note card or destination tag has no visible bounds.');
  }
  const source = {
    x: sourceBounds.x + sourceBounds.width / 2,
    y: sourceBounds.y + sourceBounds.height / 2,
  };
  const destination = {
    x: targetBounds.x + targetBounds.width / 2,
    y: targetBounds.y + targetBounds.height / 2,
  };
  await page.mouse.move(source.x, source.y);
  await page.mouse.down();
  try {
    await page.mouse.move(source.x + 12, source.y, { steps: 3 });
    await page.mouse.move(destination.x, destination.y, { steps: 12 });
    await expect(target).toHaveClass(/is-drop-target/u);
  } finally {
    await page.mouse.up();
  }
  await expect(page.getByText(/Тег добавлен/u)).toBeVisible();

  await expect
    .poll(() => readNoteText(page, noteId))
    .toContain('Existing text\n\n#destination');
});

test('does not make trashed note cards draggable', async () => {
  const page = await launch();
  await seedNote(page, '# Trashed card\n\n#trash-source', { trashed: true });
  await refresh(page);
  await page
    .getByRole('treeitem', { name: /Корзина/u })
    .locator('.navigation-row-label')
    .click();
  const card = page.locator('.note-list-option').first();
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('draggable', 'false');
});

test('flushes unsaved editor changes before renaming a tag', async () => {
  const page = await launch();
  const noteId = await seedNote(page, '# Flush\n\n#flush-source');
  await openNote(page, noteId);
  const editor = page.locator('.cm-content');
  await editor.fill('# Flush\n\n#flush-source\n\nUnsaved marker');

  await openTagAction(page, 'flush-source', 'Переименовать…');
  await page.getByLabel('Имя тега').fill('flush-target');
  await page.getByRole('button', { name: 'Подтвердить' }).click();

  await expect(editor).toContainText('Unsaved marker');
  await expect(editor).toContainText('#flush-target');
  expect(await readNoteText(page, noteId)).toContain('Unsaved marker');
});

test('returns to All notes after deleting the selected tag', async () => {
  const page = await launch();
  await seedNote(page, '# Selected tag\n\n#selected-delete');
  await refresh(page);
  await tagRow(page, 'selected-delete')
    .locator('.navigation-row-label')
    .click();
  await expect(page.locator('.note-list-heading h2')).toHaveText(
    'selected-delete',
  );

  await openTagAction(page, 'selected-delete', 'Удалить…');
  await page.getByRole('button', { name: 'Удалить…' }).click();

  await expect(page.locator('.note-list-heading h2')).toHaveText('Все заметки');
});

test('updates archived and trashed notes during a rename', async () => {
  const page = await launch();
  const archived = await seedNote(page, '# Archived tag\n\n#all-statuses', {
    archived: true,
  });
  const trashed = await seedNote(page, '# Trashed tag\n\n#all-statuses', {
    trashed: true,
  });
  await refresh(page);

  await openTagAction(page, 'all-statuses', 'Переименовать…');
  await page.getByLabel('Имя тега').fill('updated-statuses');
  await page.getByRole('button', { name: 'Подтвердить' }).click();

  await expect
    .poll(() => readNoteText(page, archived))
    .toContain('#updated-statuses');
  await expect
    .poll(() => readNoteText(page, trashed))
    .toContain('#updated-statuses');
});

test('persists tag color after restarting the app', async () => {
  const page = await launch();
  await seedNote(page, '# Color persistence\n\n#persist-color');
  await refresh(page);
  await openTagAction(page, 'persist-color', 'Цвет');
  await page.getByRole('button', { name: 'Красный' }).click();
  await expect(
    tagRow(page, 'persist-color').locator('.navigation-tag-color-dot'),
  ).toHaveAttribute('style', /--chernovik-tag-red/u);

  if (!app || !profile) {
    throw new Error('Electron app/profile was not initialized.');
  }
  await app.close();
  app = await launchProfile(profile);
  const restartedPage = await app.firstWindow();
  await expect(
    tagRow(restartedPage, 'persist-color').locator('.navigation-tag-color-dot'),
  ).toHaveAttribute('style', /--chernovik-tag-red/u);
});

test('opens tag menus from keyboard and restores focus', async () => {
  const page = await launch();
  await seedNote(page, '# Keyboard menu\n\n#keyboard-menu');
  await refresh(page);
  const row = tagRow(page, 'keyboard-menu');

  await row.focus();
  await page.keyboard.press('Shift+F10');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('menuitem', { name: 'Переместить в…' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();

  await row.dispatchEvent('keydown', { key: 'Menu', bubbles: true });
  await expect(menu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('dialog', { name: /Переместить/u }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('does not highlight cyclic drop targets and expands a valid hover after 600 ms', async () => {
  const page = await launch();
  await seedNote(page, '# Delayed expansion\n\n#drag-source #parent/child');
  await refresh(page);
  await expect(tagRow(page, 'drag-source')).toBeVisible();
  await expect(tagRow(page, 'parent')).toBeVisible();
  const elapsed = await page.evaluate(
    ({ sourceSelector, targetSelector }) =>
      new Promise<number>((resolve, reject) => {
        const source = document.querySelector<HTMLElement>(sourceSelector);
        const target = document.querySelector<HTMLElement>(targetSelector);
        if (!source || !target) {
          reject(new Error('Drag expand source/target missing.'));
          return;
        }
        const transfer = new DataTransfer();
        transfer.setData('application/x-chernovik-tag', 'drag-source');
        const startedAt = performance.now();
        const observer = new MutationObserver(() => {
          if (target.getAttribute('aria-expanded') === 'true') {
            observer.disconnect();
            resolve(performance.now() - startedAt);
          }
        });
        observer.observe(target, {
          attributes: true,
          attributeFilter: ['aria-expanded'],
        });
        source.dispatchEvent(
          new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }),
        );
        target.dispatchEvent(
          new DragEvent('dragenter', { bubbles: true, dataTransfer: transfer }),
        );
        window.setTimeout(
          () => reject(new Error('Drag hover did not expand the tag.')),
          1500,
        );
      }),
    {
      sourceSelector: '[data-navigation-id="tag:drag-source"]',
      targetSelector: '[data-navigation-id="tag:parent"]',
    },
  );
  expect(elapsed).toBeGreaterThanOrEqual(550);
  expect(elapsed).toBeLessThan(1500);

  const parent = tagRow(page, 'parent');
  const child = tagRow(page, 'parent/child');
  await child.evaluate((element) => {
    const source = document.querySelector<HTMLElement>(
      '[data-navigation-id="tag:parent"]',
    );
    if (!source) {
      throw new Error('Invalid drag source missing.');
    }
    const transfer = new DataTransfer();
    transfer.setData('application/x-chernovik-tag', 'parent');
    source.dispatchEvent(
      new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }),
    );
    element.dispatchEvent(
      new DragEvent('dragenter', { bubbles: true, dataTransfer: transfer }),
    );
    element.dispatchEvent(
      new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
      }),
    );
    window.dispatchEvent(new Event('dragend'));
  });
  await expect(child).not.toHaveClass(/is-drop-target/u);
  await expect(parent).toHaveAttribute('aria-expanded', 'true');
});

test('auto-scrolls the virtualized tree while dragging at its lower edge', async () => {
  const page = await launch();
  const labels = Array.from(
    { length: 100 },
    (_, index) => `#scroll-tag-${index}`,
  );
  await seedNote(page, `# Scroll\n\n${labels.join(' ')}`);
  await refresh(page);
  const tree = page.locator('.navigation-tree');
  await expect
    .poll(() =>
      tree.evaluate((element) => element.scrollHeight > element.clientHeight),
    )
    .toBe(true);

  await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.navigation-tree');
    if (!element) {
      throw new Error('Navigation tree missing.');
    }
    const bounds = element.getBoundingClientRect();
    const transfer = new DataTransfer();
    transfer.setData('application/x-chernovik-note-id', 'e2e-drag-note');
    element.dispatchEvent(
      new DragEvent('dragover', {
        bubbles: true,
        dataTransfer: transfer,
        clientY: bounds.bottom - 1,
      }),
    );
  });
  await expect
    .poll(() => tree.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.navigation-tree');
    element?.dispatchEvent(
      new DragEvent('dragleave', {
        bubbles: true,
        relatedTarget: document.body,
      }),
    );
  });
});

test('captures tag UI states in light and dark themes', async () => {
  const page = await launch();
  await seedNote(
    page,
    '# Screenshot tags\n\n#screen-color #screen-merge #screen-source #screen-delete #screen-parent/leaf',
  );
  await seedNote(page, '# Screenshot merge target\n\n#screen-merge-target');
  await refresh(page);
  mkdirSync(screenshotDirectory, { recursive: true });
  const capture = async (name: string): Promise<void> => {
    await page.screenshot({
      path: join(screenshotDirectory, `4.5-${name}.png`),
      fullPage: true,
      animations: 'disabled',
    });
  };
  const captureBothThemes = async (
    name: string,
    action: () => Promise<void>,
    close = async (): Promise<void> => {
      await page.keyboard.press('Escape');
    },
  ): Promise<void> => {
    for (const [label, fileTheme] of [
      ['Светлая', 'light'],
      ['Тёмная', 'dark'],
    ] as const) {
      await setTheme(page, label);
      await action();
      await capture(`${name}-${fileTheme}`);
      await close();
    }
  };

  await openTagAction(page, 'screen-color', 'Цвет');
  await page.getByRole('button', { name: 'Красный' }).click();
  await captureBothThemes('tree-colors', async () => {
    await expect(tagRow(page, 'screen-color')).toBeVisible();
  });
  await captureBothThemes(
    'context-menu',
    async () => {
      await tagRow(page, 'screen-color').click({ button: 'right' });
      await expect(page.getByRole('menu')).toBeVisible();
    },
    async () => page.keyboard.press('Escape'),
  );
  await captureBothThemes('rename-dialog', async () =>
    openTagAction(page, 'screen-source', 'Переименовать…'),
  );
  await captureBothThemes('merge-dialog', async () => {
    await openTagAction(page, 'screen-source', 'Переименовать…');
    await page.getByLabel('Имя тега').fill('screen-merge-target');
    await page.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Объединить теги?' }),
    ).toBeVisible();
  });
  await captureBothThemes('delete-dialog', async () =>
    openTagAction(page, 'screen-delete', 'Удалить…'),
  );
  await captureBothThemes('palette', async () =>
    openTagAction(page, 'screen-color', 'Цвет'),
  );
  await page.keyboard.press('Escape');

  await expandTag(page, 'screen-parent');
  for (const [label, fileTheme] of [
    ['Светлая', 'light'],
    ['Тёмная', 'dark'],
  ] as const) {
    await setTheme(page, label);
    await page.evaluate(() => {
      const sourceElement = document.querySelector<HTMLElement>(
        '[data-navigation-id="tag:screen-parent/leaf"]',
      );
      const targetElement = document.querySelector<HTMLElement>(
        '[data-navigation-id="tag:screen-color"]',
      );
      if (!sourceElement || !targetElement) {
        throw new Error('Drag screenshot rows were not rendered.');
      }
      const transfer = new DataTransfer();
      transfer.setData('application/x-chernovik-tag', 'screen-parent/leaf');
      sourceElement.dispatchEvent(
        new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }),
      );
      targetElement.dispatchEvent(
        new DragEvent('dragenter', { bubbles: true, dataTransfer: transfer }),
      );
      targetElement.dispatchEvent(
        new DragEvent('dragover', {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    });
    await expect(tagRow(page, 'screen-color')).toHaveClass(/is-drop-target/u);
    await capture(`drop-target-${fileTheme}`);
    await page.evaluate(() => window.dispatchEvent(new Event('dragend')));
  }
});

async function launch(): Promise<Page> {
  profile = mkdtempSync(join(tmpdir(), 'chernovik-tag-e2e-'));
  app = await launchProfile(profile);
  return app.firstWindow();
}

async function launchProfile(
  userDataPath: string,
): Promise<ElectronApplication> {
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  environment.NODE_ENV = 'production';
  return _electron.launch({
    executablePath: electronBinary,
    args: [
      ...(process.platform === 'linux' ? ['--ozone-platform=x11'] : []),
      appRoot,
      `--chernovik-user-data-dir=${userDataPath}`,
    ],
    cwd: appRoot,
    env: environment,
  });
}

async function seedNote(
  page: Page,
  markdown: string,
  flags: { archived?: boolean; trashed?: boolean } = {},
): Promise<string> {
  const created = await page.evaluate(() => window.chernovik.createNote());
  if (!created.ok) {
    throw new Error(created.error.message);
  }
  const doc = createNoteDoc(created.data.id, markdown);
  const update = encodeFullState(doc);
  doc.destroy();
  const appended = await page.evaluate(
    ({ id, noteUpdate }) => window.chernovik.appendNoteUpdate(id, noteUpdate),
    { id: created.data.id, noteUpdate: update },
  );
  if (!appended.ok) {
    throw new Error(appended.error.message);
  }
  if (flags.archived) {
    const archived = await page.evaluate(
      (id) => window.chernovik.setNoteFlag(id, 'archived', true),
      created.data.id,
    );
    if (!archived.ok) {
      throw new Error(archived.error.message);
    }
  }
  if (flags.trashed) {
    const trashed = await page.evaluate(
      (id) => window.chernovik.trashNote(id),
      created.data.id,
    );
    if (!trashed.ok) {
      throw new Error(trashed.error.message);
    }
  }
  return created.data.id;
}

async function refresh(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

async function openNote(page: Page, id: string): Promise<void> {
  const row = page.locator(`.note-list-option[data-note-id="${id}"]`);
  await expect(row).toBeVisible();
  await row.dblclick();
  await expect(page.locator('.cm-content')).toBeVisible();
}

async function openTagAction(
  page: Page,
  key: string,
  action: string,
): Promise<void> {
  const row = tagRow(page, key);
  await expect(row).toBeVisible();
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: action }).click();
}

function tagRow(page: Page, key: string) {
  return page.locator(`[data-navigation-id="tag:${key}"]`);
}

async function dragTagInto(
  page: Page,
  sourceKey: string,
  targetKey: string,
): Promise<void> {
  const source = tagRow(page, sourceKey);
  const target = tagRow(page, targetKey);
  const sourceBounds = await source.boundingBox();
  const targetBounds = await target.boundingBox();
  if (!sourceBounds || !targetBounds) {
    throw new Error('The source or destination tag has no visible bounds.');
  }

  await page.mouse.move(
    sourceBounds.x + sourceBounds.width / 2,
    sourceBounds.y + sourceBounds.height / 2,
  );
  await page.mouse.down();
  try {
    await page.mouse.move(
      targetBounds.x + targetBounds.width / 2,
      targetBounds.y + targetBounds.height / 2,
      { steps: 8 },
    );
    await expect(target).toHaveClass(/is-drop-target/u);
  } finally {
    await page.mouse.up();
  }
}

async function expandTag(page: Page, key: string): Promise<void> {
  const row = tagRow(page, key);
  if ((await row.getAttribute('aria-expanded')) !== 'true') {
    await row.locator('.navigation-disclosure').click();
  }
}

async function readNoteText(page: Page, id: string): Promise<string> {
  const opened = await page.evaluate(
    (noteId) => window.chernovik.openNote(noteId),
    id,
  );
  if (!opened.ok) {
    throw new Error(opened.error.message);
  }
  const doc = createNoteDoc(id, '');
  applyUpdate(doc, opened.data.state);
  const text = getText(doc);
  doc.destroy();
  return text;
}

async function noteIdForTitle(page: Page, title: string): Promise<string> {
  const pageOfNotes = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'all', limit: 100 }),
  );
  if (!pageOfNotes.ok) {
    throw new Error(pageOfNotes.error.message);
  }
  const note = pageOfNotes.data.notes.find(
    (candidate) => candidate.title === title,
  );
  if (!note) {
    throw new Error(`Could not find note titled ${title}.`);
  }
  return note.id;
}

async function setTheme(
  page: Page,
  theme: 'Светлая' | 'Тёмная',
): Promise<void> {
  const button = page.getByRole('button', { name: theme, exact: true });
  if (await button.isVisible()) {
    await button.click();
  }
}
