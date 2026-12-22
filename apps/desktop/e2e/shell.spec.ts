import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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
  encodeDiff,
  encodeFullState,
  encodeStateVector,
  getText,
  type NoteFlags,
} from '@chernovik/core';
import { tokens } from '@chernovik/tokens/tokens';

declare global {
  var __chernovikExternalRequests: string[] | undefined;
}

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
const screenshotsDirectory = resolve(appRoot, '../../docs/stages/4/screens');
const navigationScreenshotsDirectory = resolve(
  appRoot,
  '../../docs/stages/4/screens',
);

let profileDirectories: string[] = [];
let currentApp: ElectronApplication | undefined;

test.afterEach(async () => {
  if (currentApp) {
    await currentApp.close();
    currentApp = undefined;
  }
  for (const directory of profileDirectories) {
    rmSync(directory, { recursive: true, force: true });
  }
  profileDirectories = [];
});

interface NavigationIconGeometry {
  id: string;
  level: number;
  iconX: number;
  slotWidth: number;
  hasDisclosure: boolean;
  emptySlot: boolean;
}

async function setNavigationPanelWidth(page: Page, width: number) {
  const separator = page.getByRole('separator', {
    name: 'Изменить ширину панели навигации',
  });
  const currentWidthAttribute = await separator.getAttribute('aria-valuenow');
  if (currentWidthAttribute === null) {
    throw new Error('Navigation resize separator has no current width.');
  }
  const bounds = await separator.boundingBox();
  if (!bounds) {
    throw new Error('Navigation resize separator is not visible.');
  }

  const startX = bounds.x + bounds.width / 2;
  const y = bounds.y + 24;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(startX + width - Number(currentWidthAttribute), y, {
    steps: 2,
  });
  await page.mouse.up();

  await expect(separator).toHaveAttribute('aria-valuenow', String(width));
  await expect
    .poll(() =>
      page
        .locator('.navigation-panel')
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBe(width);
}

async function expectNavigationIndentation(page: Page, width: number) {
  const rows = await page.locator('.navigation-treeitem').evaluateAll((items) =>
    items.map((item) => {
      const id = item.getAttribute('data-navigation-id');
      const icon = item.querySelector('.navigation-row-icon svg');
      const slot = item.querySelector(
        '.navigation-disclosure, .navigation-disclosure-slot',
      );
      const level = Number(item.getAttribute('aria-level'));
      if (!id || !icon || !slot || !Number.isInteger(level)) {
        throw new Error('Navigation tree row is missing geometry elements.');
      }

      return {
        id,
        level,
        iconX: icon.getBoundingClientRect().x,
        slotWidth: slot.getBoundingClientRect().width,
        hasDisclosure: slot.classList.contains('navigation-disclosure'),
        emptySlot:
          slot.classList.contains('navigation-disclosure-slot') &&
          slot.childElementCount === 0 &&
          slot.textContent?.trim() === '',
      };
    }),
  );
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const getRow = (id: string): NavigationIconGeometry => {
    const row = rowById.get(id);
    if (!row) {
      throw new Error(`Navigation tree row was not rendered: ${id}`);
    }
    return row;
  };
  const indentStep = tokens.space['space-4'];

  await expect
    .poll(() =>
      page
        .locator('.navigation-panel')
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBe(width);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.slotWidth).toBe(indentStep);
    expect(row.emptySlot).toBe(!row.hasDisclosure);
  }

  expect(getRow('notes').level).toBe(1);
  expect(getRow('fixed:archive').level).toBe(1);
  expect(getRow('fixed:trash').level).toBe(1);
  for (const id of [
    'fixed:untagged',
    'fixed:tasks',
    'fixed:today',
    'fixed:pinned',
  ]) {
    expect(getRow(id).level).toBe(2);
  }

  for (const level of [1, 2, 3, 4]) {
    const levelRows = rows.filter((row) => row.level === level);
    expect(levelRows.length).toBeGreaterThan(1);
    const firstRow = levelRows[0];
    if (!firstRow) {
      throw new Error(`No navigation tree rows at level ${level}.`);
    }
    for (const row of levelRows.slice(1)) {
      expect(Math.abs(row.iconX - firstRow.iconX)).toBeLessThanOrEqual(1);
    }
  }

  const tagRows = rows.filter((row) => row.id.startsWith('tag:'));
  expect(tagRows.some((row) => row.level === 4)).toBe(true);
  for (const row of tagRows) {
    const tagSegments = row.id.slice('tag:'.length).split('/');
    expect(row.level).toBe(tagSegments.length);
    if (tagSegments.length === 1) {
      continue;
    }

    const parentId = `tag:${tagSegments.slice(0, -1).join('/')}`;
    const parent = getRow(parentId);
    expect(parent.level).toBe(row.level - 1);
    expect(Math.abs(row.iconX - parent.iconX - indentStep)).toBeLessThanOrEqual(
      1,
    );
  }

  const topLevelIconXs = [
    getRow('notes').iconX,
    getRow('fixed:archive').iconX,
    getRow('fixed:trash').iconX,
  ];
  expect(
    Math.max(...topLevelIconXs) - Math.min(...topLevelIconXs),
  ).toBeLessThanOrEqual(1);

  const pinnedLabel = page.locator(
    '[data-navigation-id="fixed:pinned"] .navigation-row-label',
  );
  const pinnedLabelSize = await pinnedLabel.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(pinnedLabelSize.scrollWidth).toBeLessThanOrEqual(
    pinnedLabelSize.clientWidth,
  );
}

test('launches securely, switches themes, and stays offline', async () => {
  currentApp = await launchApp(createProfile());
  await installRequestAudit(currentApp);
  const page = await currentApp.firstWindow();

  await expect(page.locator('.app-toolbar')).toHaveAttribute(
    'aria-label',
    'Черновик',
  );
  await expect(
    page.getByRole('link', { name: 'Каталог компонентов' }),
  ).toHaveCount(0);
  await expect(page.locator('.app-version')).toContainText(/Electron \d/);
  expect(await page.title()).toBe('Черновик');
  await expect(
    page.getByRole('navigation', { name: 'Навигация' }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Список заметок' }),
  ).toBeVisible();
  const electronNodeVersion = await currentApp.evaluate(
    () => process.versions.node,
  );
  expect(electronNodeVersion.split('.')[0]).toBe('24');
  await expectSecurePreferences(currentApp);
  await page.keyboard.press('F12');
  await page.keyboard.press('Control+Shift+i');
  await currentApp.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) {
      throw new Error('Main window was not created.');
    }
    window.webContents.openDevTools();
  });
  expect(
    await currentApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.webContents.isDevToolsOpened(),
    ),
  ).toBe(false);

  const windowSize = await currentApp.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) {
      throw new Error('Main window was not created.');
    }
    return {
      bounds: window.getBounds(),
      minimumSize: window.getMinimumSize(),
    };
  });
  expect(windowSize.bounds).toMatchObject({ width: 1280, height: 800 });
  expect(windowSize.minimumSize).toEqual([960, 600]);

  const savedWindowState = await page.evaluate(() =>
    window.chernovik.getWindowState(),
  );
  expect(savedWindowState).toMatchObject({
    ok: true,
    data: { bounds: { width: 1280, height: 800 } },
  });

  const responseHeaders = await page.evaluate(() =>
    fetch(document.location.href).then((response) =>
      response.headers.get('content-security-policy'),
    ),
  );
  expect(responseHeaders).toContain("script-src 'self'");
  expect(responseHeaders).toContain("style-src 'self'");
  expect(responseHeaders).toContain("connect-src 'self'");

  await page.evaluate(async () => document.fonts.ready);
  expect(
    await page.evaluate(() => document.fonts.check('16px Inter', 'Черновик')),
  ).toBe(true);
  expect(
    await page.evaluate(async () => {
      const loadedFaces = await document.fonts.load(
        '14px "JetBrains Mono"',
        'текст 123!',
      );
      return (
        loadedFaces.length > 0 &&
        document.fonts.check('14px "JetBrains Mono"', 'текст 123!')
      );
    }),
  ).toBe(true);
  await setTheme(page, 'Светлая');
  await page.screenshot({
    path: join(screenshotsDirectory, 'desktop-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  expect(await getCanvasColor(page)).toBe(
    toRgb(tokens.color['bg-canvas'].light),
  );

  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, 'desktop-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  expect(await getCanvasColor(page)).toBe(
    toRgb(tokens.color['bg-canvas'].dark),
  );

  await page.getByRole('button', { name: 'Системная' }).click();
  await currentApp.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark';
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await currentApp.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'light';
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await page.getByRole('button', { name: 'Скрыть панель навигации' }).click();
  await expect(
    page.getByRole('button', { name: 'Показать панель навигации' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({
    path: join(screenshotsDirectory, 'desktop-navigation-hidden.png'),
    fullPage: true,
    animations: 'disabled',
  });

  const cspViolation = page.waitForEvent('console', {
    predicate: (message) =>
      message.type() === 'error' &&
      message.text().includes("connect-src 'self'"),
  });
  const fetchResult = await page.evaluate(async () => {
    try {
      await fetch('https://example.com');
      return 'resolved';
    } catch {
      return 'blocked';
    }
  });
  expect(fetchResult).toBe('blocked');
  await cspViolation;

  const originalUrl = page.url();
  const openedWindow = await page.evaluate(() => {
    const popup = window.open('https://example.com');
    window.location.assign('https://example.com');
    return popup;
  });
  expect(openedWindow).toBeNull();
  expect(page.url()).toBe(originalUrl);
  expect(await getExternalRequests(currentApp)).toEqual([]);
});

test('keeps one window when another process launches', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  await expect(page.getByRole('heading', { name: 'Черновик' })).toBeVisible();
  await currentApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.blur();
  });

  const secondProcess = spawn(
    electronBinary,
    [
      ...electronPlatformArguments(),
      appRoot,
      `--chernovik-user-data-dir=${profile}`,
    ],
    {
      cwd: appRoot,
      env: getElectronEnvironment(),
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
  const exit = await waitForExit(secondProcess);

  expect(exit, `Second process stderr: ${exit.stderr}`).toMatchObject({
    code: 0,
    signal: null,
  });
  expect(
    await currentApp.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
  ).toBe(1);
  await expect
    .poll(() =>
      currentApp?.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.isFocused(),
      ),
    )
    .toBe(true);
});

test('restores window bounds and backs up corrupted settings', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  await currentApp.firstWindow();

  const desiredBounds = await currentApp.evaluate(
    ({ BrowserWindow, screen }) => {
      const workArea = screen.getPrimaryDisplay().workArea;
      const window = BrowserWindow.getAllWindows()[0];
      if (!window) {
        throw new Error('Main window was not created.');
      }
      const bounds = {
        x: workArea.x + 40,
        y: workArea.y + 40,
        width: Math.min(1100, workArea.width - 80),
        height: Math.min(700, workArea.height - 80),
      };
      window.setBounds(bounds);
      return bounds;
    },
  );

  await expect
    .poll(async () => {
      const state = await currentApp?.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0];
        if (!window) {
          throw new Error('Main window was not created.');
        }
        return window.getBounds();
      });
      return state;
    })
    .toMatchObject(desiredBounds);

  await currentApp.close();
  currentApp = undefined;
  currentApp = await launchApp(profile);
  await currentApp.firstWindow();

  const restoredBounds = await currentApp.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) {
      throw new Error('Main window was not created.');
    }
    return window.getBounds();
  });
  expect(restoredBounds).toMatchObject(desiredBounds);

  await currentApp.close();
  currentApp = undefined;

  const damagedProfile = createProfile();
  writeFileSync(join(damagedProfile, 'settings.json'), '{invalid', 'utf8');
  currentApp = await launchApp(damagedProfile);
  await expect(
    (await currentApp.firstWindow()).getByRole('heading', { name: 'Черновик' }),
  ).toBeVisible();
  expect(readFileSync(join(damagedProfile, 'settings.json.bak'), 'utf8')).toBe(
    '{invalid',
  );
  expect(
    JSON.parse(readFileSync(join(damagedProfile, 'settings.json'), 'utf8')),
  ).toEqual({
    theme: 'system',
    layout: {
      navigationWidth: 236,
      listWidth: 300,
      navigationVisible: true,
      listVisible: true,
    },
    navigation: {
      selected: 'all',
      notesGroupExpanded: true,
      expandedTags: [],
    },
  });
});

test('persists panel widths and visibility after restart', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();

  const result = await page.evaluate(() =>
    window.chernovik.setLayout({
      navigationWidth: 244,
      listWidth: 312,
      navigationVisible: false,
      listVisible: true,
    }),
  );
  expect(result).toMatchObject({
    ok: true,
    data: {
      layout: {
        navigationWidth: 244,
        listWidth: 312,
        navigationVisible: false,
        listVisible: true,
      },
    },
  });

  await currentApp.close();
  currentApp = await launchApp(profile);
  const restartedPage = await currentApp.firstWindow();
  await expect(
    restartedPage.getByRole('button', { name: 'Показать панель навигации' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(
    restartedPage.getByRole('button', { name: 'Скрыть список заметок' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      restartedPage
        .locator('.workspace')
        .evaluate((element) =>
          getComputedStyle(element).getPropertyValue('--layout-list-track'),
        ),
    )
    .toBe('312px');
});

test('stores, searches, restores and reopens notes through the IPC bridge', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  const created = await page.evaluate(() => window.chernovik.createNote());
  expect(created.ok).toBe(true);
  if (!created.ok) {
    throw new Error(created.error.message);
  }

  const id = created.data.id;
  const doc = createNoteDoc(
    id,
    '# Worker persistence\n\nPersisted searchabletext #Stage4/Desktop',
  );
  const update = encodeFullState(doc);
  const appended = await page.evaluate(
    ({ noteId, update }) => window.chernovik.appendNoteUpdate(noteId, update),
    { noteId: id, update },
  );
  doc.destroy();
  expect(appended.ok).toBe(true);

  const repeated = await page.evaluate(
    ({ noteId, update }) => window.chernovik.appendNoteUpdate(noteId, update),
    { noteId: id, update },
  );
  expect(repeated.ok).toBe(true);

  const pinned = await page.evaluate(
    (noteId) => window.chernovik.setNoteFlag(noteId, 'pinned', true),
    id,
  );
  expect(pinned).toMatchObject({
    ok: true,
    data: { flags: { pinned: true, favorite: false, archived: false } },
  });

  const list = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'all', sort: 'updated', limit: 200 }),
  );
  expect(list.ok).toBe(true);
  if (!list.ok) {
    throw new Error(list.error.message);
  }
  expect(list.data.notes.map((note) => note.id)).toContain(id);

  const search = await page.evaluate(() =>
    window.chernovik.searchNotes({ query: 'Persisted', limit: 20 }),
  );
  expect(search.ok).toBe(true);
  if (!search.ok) {
    throw new Error(search.error.message);
  }
  expect(search.data.results.map((note) => note.id)).toContain(id);

  const prefixSearch = await page.evaluate(() =>
    window.chernovik.searchNotes({
      query: 'searchabl',
      prefix: true,
      limit: 20,
    }),
  );
  expect(prefixSearch.ok).toBe(true);
  if (!prefixSearch.ok) {
    throw new Error(prefixSearch.error.message);
  }
  expect(prefixSearch.data.results.map((note) => note.id)).toContain(id);

  const tree = await page.evaluate(() => window.chernovik.getTagTree());
  expect(tree).toMatchObject({
    ok: true,
    data: [
      {
        key: 'stage4',
        children: [{ key: 'stage4/desktop', count: 1 }],
      },
    ],
  });

  const activeDelete = await page.evaluate(
    (noteId) => window.chernovik.deleteNoteForever(noteId),
    id,
  );
  expect(activeDelete).toMatchObject({
    ok: false,
    error: { code: 'NOTE_NOT_TRASHED' },
  });

  const opened = await page.evaluate(
    (noteId) => window.chernovik.openNote(noteId),
    id,
  );
  expect(opened.ok).toBe(true);
  if (!opened.ok) {
    throw new Error(opened.error.message);
  }
  expect(opened.data.flags).toEqual({
    pinned: true,
    favorite: false,
    archived: false,
  } satisfies NoteFlags);
  const reopenedDoc = createNoteDoc(id, '');
  applyUpdate(reopenedDoc, opened.data.state);
  expect(getText(reopenedDoc)).toContain('Persisted searchabletext');
  reopenedDoc.destroy();

  expect(
    (await page.evaluate((noteId) => window.chernovik.trashNote(noteId), id))
      .ok,
  ).toBe(true);
  const trash = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'trash' }),
  );
  expect(trash).toMatchObject({ ok: true, data: { notes: [{ id }] } });
  expect(
    (await page.evaluate((noteId) => window.chernovik.restoreNote(noteId), id))
      .ok,
  ).toBe(true);

  await currentApp.close();
  currentApp = await launchApp(profile);
  const restartedPage = await currentApp.firstWindow();
  const persisted = await restartedPage.evaluate(
    (noteId) => window.chernovik.openNote(noteId),
    id,
  );
  expect(persisted.ok).toBe(true);
  if (!persisted.ok) {
    throw new Error(persisted.error.message);
  }
  const persistedDoc = createNoteDoc(id, '');
  applyUpdate(persistedDoc, persisted.data.state);
  expect(getText(persistedDoc)).toContain('Persisted searchabletext');
  persistedDoc.destroy();

  expect(
    (
      await restartedPage.evaluate(
        (noteId) => window.chernovik.trashNote(noteId),
        id,
      )
    ).ok,
  ).toBe(true);
  expect(
    await restartedPage.evaluate(
      (noteId) => window.chernovik.deleteNoteForever(noteId),
      id,
    ),
  ).toMatchObject({ ok: true, data: { deleted: true } });
});

test('preserves committed note updates across 50 forced process terminations', async () => {
  test.setTimeout(300_000);
  const profile = createProfile();
  currentApp = await launchApp(profile);

  for (let iteration = 0; iteration < 50; iteration += 1) {
    const page = await currentApp.firstWindow();
    const created = await page.evaluate(() => window.chernovik.createNote());
    expect(created.ok).toBe(true);
    if (!created.ok) {
      throw new Error(created.error.message);
    }

    const id = created.data.id;
    const content = `# Durability trial ${iteration}\n\nCommitted before forced termination.`;
    const doc = createNoteDoc(id, content);
    const update = encodeFullState(doc);
    doc.destroy();
    const appended = await page.evaluate(
      ({ noteId, noteUpdate }) =>
        window.chernovik.appendNoteUpdate(noteId, noteUpdate),
      { noteId: id, noteUpdate: update },
    );
    expect(appended.ok).toBe(true);

    const interruptedApp = currentApp;
    currentApp = undefined;
    await killElectronProcess(interruptedApp);
    currentApp = await launchApp(profile);

    const reopenedPage = await currentApp.firstWindow();
    const reopened = await reopenedPage.evaluate(
      (noteId) => window.chernovik.openNote(noteId),
      id,
    );
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) {
      throw new Error(
        `Durability trial ${iteration} could not reopen its note: ${reopened.error.message}`,
      );
    }
    const reopenedDoc = createNoteDoc(id, '');
    applyUpdate(reopenedDoc, reopened.data.state);
    expect(getText(reopenedDoc)).toBe(content);
    reopenedDoc.destroy();
  }
});

test('exposes navigation filters, filtered search, and counts over preload IPC', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  const noteTexts = {
    untagged: '`#not-a-real-tag`',
    tagged: 'Обычная #nav/tagged',
    task: '- [ ] nav-search-unique #nav/tasks',
    codeOnly: '`- [ ] not an open task`',
    pinned: 'Закреплённая #nav/pinned',
    archived: '- [ ] архивная #nav/archive',
    trashed: '- [ ] удалённая #nav/trash',
  } as const;
  const ids: Partial<Record<keyof typeof noteTexts, string>> = {};
  for (const [key, text] of Object.entries(noteTexts)) {
    const created = await page.evaluate(() => window.chernovik.createNote());
    if (!created.ok) {
      throw new Error(created.error.message);
    }
    const doc = createNoteDoc(created.data.id, text);
    const update = encodeFullState(doc);
    doc.destroy();
    const appended = await page.evaluate(
      ({ id, noteUpdate }) => window.chernovik.appendNoteUpdate(id, noteUpdate),
      { id: created.data.id, noteUpdate: update },
    );
    if (!appended.ok) {
      throw new Error(appended.error.message);
    }
    ids[key as keyof typeof noteTexts] = created.data.id;
  }
  const pinnedId = ids.pinned;
  const archivedId = ids.archived;
  const trashedId = ids.trashed;
  const taskId = ids.task;
  if (!pinnedId || !archivedId || !trashedId || !taskId) {
    throw new Error('Navigation fixture notes were not created.');
  }
  const pinnedResult = await page.evaluate(
    (id) => window.chernovik.setNoteFlag(id, 'pinned', true),
    pinnedId,
  );
  const archiveResult = await page.evaluate(
    (id) => window.chernovik.setNoteFlag(id, 'archived', true),
    archivedId,
  );
  const trashResult = await page.evaluate(
    (id) => window.chernovik.trashNote(id),
    trashedId,
  );
  expect(pinnedResult.ok && archiveResult.ok && trashResult.ok).toBe(true);

  const from = Date.now() - 24 * 60 * 60 * 1000;
  const to = Date.now() + 24 * 60 * 60 * 1000;
  const result = await page.evaluate(
    async ({ from, to }) => {
      const [
        all,
        untagged,
        tasks,
        today,
        pinned,
        archive,
        trash,
        search,
        counts,
      ] = await Promise.all([
        window.chernovik.listNotes({ filter: 'all', limit: 50 }),
        window.chernovik.listNotes({ filter: 'untagged', limit: 50 }),
        window.chernovik.listNotes({ filter: 'tasks', limit: 50 }),
        window.chernovik.listNotes({
          filter: { activeBetween: { from, to } },
          limit: 50,
        }),
        window.chernovik.listNotes({ filter: 'pinned', limit: 50 }),
        window.chernovik.listNotes({ filter: 'archive', limit: 50 }),
        window.chernovik.listNotes({ filter: 'trash', limit: 50 }),
        window.chernovik.searchNotes({
          query: 'nav-search-unique',
          filter: 'tasks',
        }),
        window.chernovik.getNavigationCounts({ today: { from, to } }),
      ]);
      return {
        listCounts: [
          all.ok ? all.data.notes.length : null,
          untagged.ok ? untagged.data.notes.length : null,
          tasks.ok ? tasks.data.notes.length : null,
          today.ok ? today.data.notes.length : null,
          pinned.ok ? pinned.data.notes.length : null,
          archive.ok ? archive.data.notes.length : null,
          trash.ok ? trash.data.notes.length : null,
        ],
        searchIds: search.ok
          ? search.data.results.map((note) => note.id)
          : null,
        counts: counts.ok ? counts.data : null,
        pending: tasks.ok ? tasks.data.derivedMetadataPending : null,
      };
    },
    { from, to },
  );
  expect(result.listCounts).toEqual([5, 2, 1, 5, 1, 1, 1]);
  expect(result.searchIds).toEqual([taskId]);
  expect(result.counts).toEqual({
    counts: {
      all: 5,
      untagged: 2,
      tasks: 1,
      today: 5,
      pinned: 1,
      archive: 1,
      trash: 1,
    },
    derivedMetadataPending: false,
  });
  expect(result.pending).toBe(false);

  const shiftedDay = await page.evaluate(() =>
    window.chernovik.getNavigationCounts({
      today: {
        from: Date.now() + 24 * 60 * 60 * 1000,
        to: Date.now() + 48 * 60 * 60 * 1000,
      },
    }),
  );
  expect(shiftedDay).toMatchObject({
    ok: true,
    data: { counts: { today: 0 } },
  });
});

test('renders real navigation data and persists selection and expansion', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  mkdirSync(navigationScreenshotsDirectory, { recursive: true });

  const notes = [
    { text: 'Обычная заметка без тегов', flag: undefined },
    {
      text: '# Задача\n\n- [ ] Проверить навигацию #проект/план/готово/деталь #проект/план/готово/срок #проект/план/в-работе #проект/черновик',
      flag: undefined,
    },
    { text: 'Закреплённая заметка #закреплено', flag: 'pinned' as const },
    { text: 'Архивная заметка #архив', flag: 'archived' as const },
    { text: 'Заметка в корзине #корзина', flag: 'trash' as const },
  ];

  for (const note of notes) {
    const created = await page.evaluate(() => window.chernovik.createNote());
    if (!created.ok) {
      throw new Error(created.error.message);
    }
    const doc = createNoteDoc(created.data.id, note.text);
    const update = encodeFullState(doc);
    doc.destroy();
    const appended = await page.evaluate(
      ({ id, noteUpdate }) => window.chernovik.appendNoteUpdate(id, noteUpdate),
      { id: created.data.id, noteUpdate: update },
    );
    if (!appended.ok) {
      throw new Error(appended.error.message);
    }
    if (note.flag === 'pinned' || note.flag === 'archived') {
      const flagged = await page.evaluate(
        ({ id, flag }) => window.chernovik.setNoteFlag(id, flag, true),
        { id: created.data.id, flag: note.flag },
      );
      if (!flagged.ok) {
        throw new Error(flagged.error.message);
      }
    } else if (note.flag === 'trash') {
      const trashed = await page.evaluate(
        (id) => window.chernovik.trashNote(id),
        created.data.id,
      );
      if (!trashed.ok) {
        throw new Error(trashed.error.message);
      }
    }
  }

  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const fixedItems = [
    ['Заметки, 3 заметки', 'Все заметки', '3 заметки'],
    ['Без тегов, 1 заметка', 'Без тегов', '1 заметка'],
    ['Задачи, 1 заметка', 'Задачи', '1 заметка'],
    ['Сегодня, 3 заметки', 'Сегодня', '3 заметки'],
    ['Закреплённые, 1 заметка', 'Закреплённые', '1 заметка'],
    ['Архив, 1 заметка', 'Архив', '1 заметка'],
    ['Корзина, 1 заметка', 'Корзина', '1 заметка'],
  ] as const;
  for (const [itemName, heading, count] of fixedItems) {
    const item = page.getByRole('treeitem', { name: itemName });
    await expect(item).toBeVisible();
    await item.locator('.navigation-row-label').click();
    await expect(page.locator('.navigation-selection-header h2')).toHaveText(
      heading,
    );
    await expect(page.locator('.navigation-selection-count')).toHaveText(count);
  }

  await page.getByRole('button', { name: 'Развернуть тег проект' }).click();
  await page
    .getByRole('button', { name: 'Развернуть тег проект/план' })
    .click();
  await page
    .getByRole('button', { name: 'Развернуть тег проект/план/готово' })
    .click();
  const planRow = page.locator('[data-navigation-id="tag:проект/план"]');
  await expect(planRow.locator('.navigation-row-label')).toHaveText('план');
  await expect(planRow).toHaveAttribute('aria-label', 'проект/план, 1 заметка');
  const selectedTag = page.getByRole('treeitem', {
    name: 'проект/план/готово/деталь, 1 заметка',
  });
  await expect(selectedTag.locator('.navigation-row-label')).toHaveText(
    'деталь',
  );
  await expect(selectedTag).toHaveAttribute(
    'aria-label',
    'проект/план/готово/деталь, 1 заметка',
  );
  await selectedTag.click();
  await expect(page.locator('.navigation-selection-header h2')).toHaveText(
    'проект/план/готово/деталь',
  );
  await expect(page.locator('.navigation-selection-count')).toHaveText(
    '1 заметка',
  );
  const navigationPanel = page.locator('.navigation-panel');
  const pinnedLabel = page.locator(
    '[data-navigation-id="fixed:pinned"] .navigation-row-label',
  );
  await expect
    .poll(() =>
      navigationPanel.evaluate((element) =>
        Math.round(element.getBoundingClientRect().width),
      ),
    )
    .toBe(236);
  const pinnedLabelAt236 = await pinnedLabel.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(pinnedLabelAt236.scrollWidth).toBeLessThanOrEqual(
    pinnedLabelAt236.clientWidth,
  );
  await page.getByRole('button', { name: 'Светлая' }).click();
  await page.screenshot({
    path: join(navigationScreenshotsDirectory, 'navigation-light-expanded.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Тёмная' }).click();
  await page.screenshot({
    path: join(
      navigationScreenshotsDirectory,
      'navigation-dark-expanded-236.png',
    ),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Светлая' }).click();

  await setNavigationPanelWidth(page, 250);
  await expectNavigationIndentation(page, 250);
  await setNavigationPanelWidth(page, 220);
  await expectNavigationIndentation(page, 220);

  await page.getByRole('button', { name: 'Тёмная' }).click();
  await page.screenshot({
    path: join(
      navigationScreenshotsDirectory,
      'navigation-dark-expanded-220.png',
    ),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Светлая' }).click();
  await page.screenshot({
    path: join(
      navigationScreenshotsDirectory,
      'navigation-light-expanded-220.png',
    ),
    fullPage: true,
    animations: 'disabled',
  });

  await page
    .getByRole('button', {
      name: 'Свернуть или развернуть раздел «Заметки»',
    })
    .click();
  await expect(
    page.getByRole('treeitem', { name: 'Заметки, 3 заметки' }),
  ).toHaveAttribute('aria-expanded', 'false');
  await page.screenshot({
    path: join(
      navigationScreenshotsDirectory,
      'navigation-light-collapsed-220.png',
    ),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Тёмная' }).click();
  await page.screenshot({
    path: join(
      navigationScreenshotsDirectory,
      'navigation-dark-collapsed-220.png',
    ),
    fullPage: true,
    animations: 'disabled',
  });

  await expect
    .poll(() => {
      const settings = JSON.parse(
        readFileSync(join(profile, 'settings.json'), 'utf8'),
      ) as {
        navigation?: {
          selected?: unknown;
          notesGroupExpanded?: unknown;
          expandedTags?: unknown;
        };
      };
      return settings.navigation;
    })
    .toMatchObject({
      selected: { tag: 'проект/план/готово/деталь' },
      notesGroupExpanded: false,
      expandedTags: expect.arrayContaining([
        'проект',
        'проект/план',
        'проект/план/готово',
      ]),
    });

  await currentApp.close();
  currentApp = await launchApp(profile);
  const restartedPage = await currentApp.firstWindow();
  await restartedPage.waitForLoadState('domcontentloaded');
  const earlyState = await restartedPage.evaluate(() => ({
    selectedTitle: document.querySelector('.navigation-selection-header h2')
      ?.textContent,
    notesExpanded: document
      .querySelector('[data-navigation-id="notes"]')
      ?.getAttribute('aria-expanded'),
  }));
  expect(earlyState).toEqual({
    selectedTitle: 'проект/план/готово/деталь',
    notesExpanded: 'false',
  });
  await expect(
    restartedPage.getByRole('treeitem', {
      name: 'проект/план/готово/деталь, 1 заметка, выбрано',
    }),
  ).toBeVisible();
  await expect(
    restartedPage.locator('[data-navigation-id="tag:проект/план"]'),
  ).toHaveAttribute('aria-expanded', 'true');
});

test('expands a tag branch with 2,000 tags within the interaction budget', async () => {
  test.setTimeout(120_000);
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  const created = await page.evaluate(() => window.chernovik.createNote());
  if (!created.ok) {
    throw new Error(created.error.message);
  }
  const tags = [
    '#perf',
    ...Array.from(
      { length: 1_980 },
      (_, index) => `#perf/tag-${String(index).padStart(4, '0')}`,
    ),
    ...Array.from(
      { length: 4 },
      (_, index) => `#perf/deep-${index}/level-3/level-4/level-5/leaf-${index}`,
    ),
  ];
  const doc = createNoteDoc(created.data.id, tags.join('\n'));
  const update = encodeFullState(doc);
  doc.destroy();
  const appended = await page.evaluate(
    ({ id, noteUpdate }) => window.chernovik.appendNoteUpdate(id, noteUpdate),
    { id: created.data.id, noteUpdate: update },
  );
  if (!appended.ok) {
    throw new Error(appended.error.message);
  }
  await page.evaluate(() => {
    performance.mark('navigation-render-2000-start');
    window.dispatchEvent(new Event('focus'));
  });
  await expect(
    page.getByRole('button', { name: 'Развернуть тег perf' }),
  ).toBeVisible();

  const measurements = await page.evaluate(async () => {
    const renderStarted = performance.getEntriesByName(
      'navigation-render-2000-start',
      'mark',
    )[0]?.startTime;
    if (renderStarted === undefined) {
      throw new Error('The initial navigation render was not marked.');
    }
    const initialRenderMs = performance.now() - renderStarted;
    const expansion: number[] = [];
    let maxScrollHeight = 0;
    const tree = document.querySelector<HTMLElement>('.navigation-tree');
    if (!tree) {
      throw new Error('The navigation tree is not rendered.');
    }
    for (let sample = 0; sample < 20; sample += 1) {
      const trigger = Array.from(
        document.querySelectorAll<HTMLButtonElement>('.navigation-disclosure'),
      ).find((button) =>
        button
          .closest('[role="treeitem"]')
          ?.getAttribute('data-navigation-id')
          ?.startsWith('tag:perf'),
      );
      if (!trigger) {
        throw new Error('The performance tag branch is not rendered.');
      }
      const started = performance.now();
      trigger.click();
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      expansion.push(performance.now() - started);
      maxScrollHeight = Math.max(maxScrollHeight, tree.scrollHeight);
    }
    return { initialRenderMs, expansion, maxScrollHeight };
  });
  const expansionP95Ms = percentile(measurements.expansion, 0.95);
  console.info(
    `NAVIGATION_PROFILE_FINAL=${JSON.stringify({
      initialRenderMs: measurements.initialRenderMs,
      expansionP95Ms,
      expandedTreeHeight: measurements.maxScrollHeight,
      expansionSamples: measurements.expansion.map(
        (sample) => Math.round(sample * 100) / 100,
      ),
    })}`,
  );
  expect(measurements.maxScrollHeight).toBeGreaterThanOrEqual(1_980 * 32);
  expectBenchmarkWithinTolerance(
    'navigation initial render',
    measurements.initialRenderMs,
    200,
  );
  expectBenchmarkWithinTolerance(
    'navigation expansion p95',
    expansionP95Ms,
    50,
  );

  await page
    .locator('[data-navigation-id="tag:perf"] .navigation-disclosure')
    .click();
  const treeResult = await page.evaluate(() => window.chernovik.getTagTree());
  if (!treeResult.ok) {
    throw new Error(treeResult.error.message);
  }
  const parent = treeResult.data.find((node) => node.key === 'perf');
  if (!parent) {
    throw new Error('The performance tag root was not found.');
  }
  const middleTagKey = 'perf/tag-0990';
  const position = parent.children.findIndex(
    (node) => node.key === middleTagKey,
  );
  expect(position).toBeGreaterThanOrEqual(0);
  const middleRow = page.locator(`[data-navigation-id="tag:${middleTagKey}"]`);
  await page.locator('.navigation-tree').evaluate((element) => {
    element.scrollTop = element.scrollHeight / 2;
  });
  await expect(middleRow).toBeVisible();
  await expect(middleRow).toHaveAttribute('aria-level', '2');
  await expect(middleRow).toHaveAttribute(
    'aria-setsize',
    String(parent.children.length),
  );
  await expect(middleRow).toHaveAttribute(
    'aria-posinset',
    String(position + 1),
  );
  await middleRow.locator('.navigation-row-label').click();
  await expect
    .poll(async () => {
      const result = await page.evaluate(() =>
        window.chernovik.getNavigation(),
      );
      return result.ok ? result.data.navigation.selected : null;
    })
    .toEqual({ tag: middleTagKey });

  await currentApp.close();
  currentApp = await launchApp(profile);
  const restoredPage = await currentApp.firstWindow();
  const restoredMiddleRow = restoredPage.locator(
    `[data-navigation-id="tag:${middleTagKey}"]`,
  );
  await expect(restoredMiddleRow).toHaveAttribute('aria-selected', 'true');
  const restoredViewport = await restoredMiddleRow.evaluate((element) => {
    const tree = element.closest<HTMLElement>('.navigation-tree');
    if (!tree) {
      throw new Error('The navigation tree is not rendered.');
    }
    const rowBounds = element.getBoundingClientRect();
    const treeBounds = tree.getBoundingClientRect();
    return {
      scrollTop: tree.scrollTop,
      visible:
        rowBounds.top >= treeBounds.top &&
        rowBounds.bottom <= treeBounds.bottom,
    };
  });
  expect(restoredViewport.scrollTop).toBeGreaterThan(0);
  expect(restoredViewport.visible).toBe(true);

  const lastChild = parent.children.at(-1);
  if (!lastChild) {
    throw new Error('The performance tag root has no child tags.');
  }
  const lastChildRow = restoredPage.locator(
    `[data-navigation-id="tag:${lastChild.key}"]`,
  );
  await restoredMiddleRow.focus();
  await restoredPage.keyboard.press('End');
  await expect(lastChildRow).toBeFocused();
  await restoredPage.locator('.navigation-tree').evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(lastChildRow).toBeAttached();
  await expect(lastChildRow).toBeFocused();
});

test('benchmarks storage IPC with 10,000 indexed notes', async () => {
  test.setTimeout(300_000);
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  const batchSize = 100;
  const noteCount = 10_000;
  let appendNoteId: string | undefined;
  let appendDoc: ReturnType<typeof createNoteDoc> | undefined;
  const pinnedNoteIds: string[] = [];

  for (let offset = 0; offset < noteCount; offset += batchSize) {
    const created = await page.evaluate(async (count) => {
      const results = await Promise.all(
        Array.from({ length: count }, () => window.chernovik.createNote()),
      );
      return results;
    }, batchSize);
    const entries = created.map((result, index) => {
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      const id = result.data.id;
      const noteIndex = offset + index;
      if (noteIndex % 100 === 1) {
        pinnedNoteIds.push(id);
      }
      const content = [
        `# Benchmark note ${noteIndex}`,
        `chernovik-benchmark-token entry ${noteIndex}`,
        ...(noteIndex === 2
          ? ['`#bench/group-02`']
          : [`#bench/group-${String(noteIndex % 100).padStart(2, '0')}`]),
        ...(noteIndex % 100 === 0 ? ['- [ ] benchmark task'] : []),
        ...(noteIndex % 100 === 0 ? ['rarebenchmarktoken'] : []),
        ...(noteIndex === 0 ? ['x'.repeat(50_000)] : []),
      ].join('\n\n');
      const doc = createNoteDoc(id, content);
      const update = encodeFullState(doc);
      if (noteIndex === 0) {
        appendNoteId = id;
        appendDoc = doc;
      } else {
        doc.destroy();
      }
      return { id, update };
    });
    const appended = await page.evaluate(
      async (updates) =>
        Promise.all(
          updates.map(({ id, update }) =>
            window.chernovik.appendNoteUpdate(id, update),
          ),
        ),
      entries,
    );
    for (const result of appended) {
      expect(result.ok).toBe(true);
    }
  }

  const pinResults = await page.evaluate(
    async (ids) =>
      Promise.all(
        ids.map((id) => window.chernovik.setNoteFlag(id, 'pinned', true)),
      ),
    pinnedNoteIds,
  );
  expect(pinResults.every((result) => result.ok)).toBe(true);

  const appendNote = appendNoteId;
  const longNoteDoc = appendDoc;
  if (!appendNote || !longNoteDoc) {
    throw new Error('The benchmark did not retain its 50,000-character note.');
  }
  const pageSizes = await page.evaluate(async () => {
    const [list, commonSearch, rareSearch, tagTree] = await Promise.all([
      window.chernovik.listNotes({
        filter: 'all',
        sort: 'updated',
        limit: 200,
      }),
      window.chernovik.searchNotes({
        query: 'chernovik-benchmark-token',
        limit: 200,
      }),
      window.chernovik.searchNotes({
        query: 'rarebenchmarktoken',
        limit: 200,
      }),
      window.chernovik.getTagTree(),
    ]);
    return {
      list: list.ok ? list.data.notes.length : null,
      commonSearch: commonSearch.ok ? commonSearch.data.results.length : null,
      rareSearch: rareSearch.ok ? rareSearch.data.results.length : null,
      tagRoots:
        tagTree.ok && tagTree.data[0]?.children.length === 100
          ? tagTree.data.length
          : null,
    };
  });
  expect(pageSizes).toEqual({
    list: 200,
    commonSearch: 200,
    rareSearch: 100,
    tagRoots: 1,
  });

  const todayFrom = Date.now() - 24 * 60 * 60 * 1000;
  const todayTo = Date.now() + 24 * 60 * 60 * 1000;
  const navigationFilterPageSizes = await page.evaluate(
    async ({ from, to }) => {
      const [untagged, tasks, activeBetween, pinned, filteredSearch, counts] =
        await Promise.all([
          window.chernovik.listNotes({ filter: 'untagged', limit: 200 }),
          window.chernovik.listNotes({ filter: 'tasks', limit: 200 }),
          window.chernovik.listNotes({
            filter: { activeBetween: { from, to } },
            limit: 200,
          }),
          window.chernovik.listNotes({ filter: 'pinned', limit: 200 }),
          window.chernovik.searchNotes({
            query: 'chernovik-benchmark-token',
            filter: 'tasks',
            limit: 200,
          }),
          window.chernovik.getNavigationCounts({ today: { from, to } }),
        ]);
      return {
        untagged: untagged.ok ? untagged.data.notes.length : null,
        tasks: tasks.ok ? tasks.data.notes.length : null,
        activeBetween: activeBetween.ok
          ? activeBetween.data.notes.length
          : null,
        pinned: pinned.ok ? pinned.data.notes.length : null,
        filteredSearch: filteredSearch.ok
          ? filteredSearch.data.results.length
          : null,
        counts: counts.ok ? counts.data.counts : null,
        derivedMetadataPending: tasks.ok
          ? tasks.data.derivedMetadataPending
          : null,
      };
    },
    { from: todayFrom, to: todayTo },
  );
  expect(navigationFilterPageSizes).toEqual({
    untagged: 1,
    tasks: 100,
    activeBetween: 200,
    pinned: 100,
    filteredSearch: 100,
    counts: {
      all: 10_000,
      untagged: 1,
      tasks: 100,
      today: 10_000,
      pinned: 100,
      archive: 0,
      trash: 0,
    },
    derivedMetadataPending: false,
  });

  const appendUpdates: Uint8Array[] = [];
  const longNoteText = longNoteDoc.getText('content');
  for (let sample = 0; sample < 50; sample += 1) {
    const stateVector = encodeStateVector(longNoteDoc);
    longNoteText.insert(longNoteText.length, 'x');
    appendUpdates.push(encodeDiff(longNoteDoc, stateVector));
  }
  const timings = await page.evaluate(
    async ({ appendNote, appendUpdates, todayFrom, todayTo }) => {
      const measure = async (
        operation: () => Promise<{
          ok: boolean;
          error?: { message: string };
        }>,
      ) => {
        const start = performance.now();
        const result = await operation();
        const elapsed = performance.now() - start;
        if (!result.ok) {
          throw new Error(result.error?.message ?? 'Storage operation failed.');
        }
        return elapsed;
      };
      const list: number[] = [];
      const commonSearch: number[] = [];
      const rareSearch: number[] = [];
      const tagsTree: number[] = [];
      const appendUpdate: number[] = [];
      const navigationCounts: number[] = [];
      const untaggedList: number[] = [];
      const tasksList: number[] = [];
      const activeBetweenList: number[] = [];
      const pinnedList: number[] = [];
      const filteredSearch: number[] = [];
      for (let sample = 0; sample < 50; sample += 1) {
        list.push(
          await measure(() =>
            window.chernovik.listNotes({
              filter: 'all',
              sort: 'updated',
              limit: 200,
            }),
          ),
        );
        commonSearch.push(
          await measure(() =>
            window.chernovik.searchNotes({
              query: 'chernovik-benchmark-token',
              limit: 200,
            }),
          ),
        );
        rareSearch.push(
          await measure(() =>
            window.chernovik.searchNotes({
              query: 'rarebenchmarktoken',
              limit: 200,
            }),
          ),
        );
        tagsTree.push(await measure(() => window.chernovik.getTagTree()));
        navigationCounts.push(
          await measure(() =>
            window.chernovik.getNavigationCounts({
              today: { from: todayFrom, to: todayTo },
            }),
          ),
        );
        untaggedList.push(
          await measure(() =>
            window.chernovik.listNotes({ filter: 'untagged', limit: 200 }),
          ),
        );
        tasksList.push(
          await measure(() =>
            window.chernovik.listNotes({ filter: 'tasks', limit: 200 }),
          ),
        );
        activeBetweenList.push(
          await measure(() =>
            window.chernovik.listNotes({
              filter: { activeBetween: { from: todayFrom, to: todayTo } },
              limit: 200,
            }),
          ),
        );
        pinnedList.push(
          await measure(() =>
            window.chernovik.listNotes({ filter: 'pinned', limit: 200 }),
          ),
        );
        filteredSearch.push(
          await measure(() =>
            window.chernovik.searchNotes({
              query: 'chernovik-benchmark-token',
              filter: 'tasks',
              limit: 200,
            }),
          ),
        );
        const update = appendUpdates[sample];
        if (!update) {
          throw new Error(`Missing appendUpdate sample ${sample}.`);
        }
        appendUpdate.push(
          await measure(() =>
            window.chernovik.appendNoteUpdate(appendNote, update),
          ),
        );
      }
      return {
        list,
        commonSearch,
        rareSearch,
        tagsTree,
        appendUpdate,
        navigationCounts,
        untaggedList,
        tasksList,
        activeBetweenList,
        pinnedList,
        filteredSearch,
      };
    },
    { appendNote, appendUpdates, todayFrom, todayTo },
  );
  const summary = {
    noteCount,
    rareSearchResultCount: pageSizes.rareSearch,
    longNoteCharacters: getText(longNoteDoc).length,
    sampleCount: 50,
    listMedianMs: percentile(timings.list, 0.5),
    listP95Ms: percentile(timings.list, 0.95),
    commonSearchMedianMs: percentile(timings.commonSearch, 0.5),
    commonSearchP95Ms: percentile(timings.commonSearch, 0.95),
    rareSearchMedianMs: percentile(timings.rareSearch, 0.5),
    rareSearchP95Ms: percentile(timings.rareSearch, 0.95),
    tagsTreeMedianMs: percentile(timings.tagsTree, 0.5),
    tagsTreeP95Ms: percentile(timings.tagsTree, 0.95),
    appendUpdateMedianMs: percentile(timings.appendUpdate, 0.5),
    appendUpdateP95Ms: percentile(timings.appendUpdate, 0.95),
    navigationCountsMedianMs: percentile(timings.navigationCounts, 0.5),
    navigationCountsP95Ms: percentile(timings.navigationCounts, 0.95),
    untaggedListP95Ms: percentile(timings.untaggedList, 0.95),
    tasksListP95Ms: percentile(timings.tasksList, 0.95),
    activeBetweenListP95Ms: percentile(timings.activeBetweenList, 0.95),
    pinnedListP95Ms: percentile(timings.pinnedList, 0.95),
    filteredSearchP95Ms: percentile(timings.filteredSearch, 0.95),
  };
  console.info(`STORAGE_BENCHMARK=${JSON.stringify(summary)}`);
  expect(summary.longNoteCharacters).toBeGreaterThanOrEqual(50_000);
  expectBenchmarkWithinTolerance('list p95', summary.listP95Ms, 50);
  expectBenchmarkWithinTolerance(
    'common search p95',
    summary.commonSearchP95Ms,
    100,
  );
  expectBenchmarkWithinTolerance(
    'rare search p95',
    summary.rareSearchP95Ms,
    100,
  );
  expectBenchmarkWithinTolerance('tag tree p95', summary.tagsTreeP95Ms, 100);
  expectBenchmarkWithinTolerance(
    'append update p95',
    summary.appendUpdateP95Ms,
    50,
  );
  expectBenchmarkWithinTolerance(
    'navigation counts p95',
    summary.navigationCountsP95Ms,
    50,
  );
  expectBenchmarkWithinTolerance(
    'untagged list p95',
    summary.untaggedListP95Ms,
    50,
  );
  expectBenchmarkWithinTolerance('tasks list p95', summary.tasksListP95Ms, 50);
  expectBenchmarkWithinTolerance(
    'today list p95',
    summary.activeBetweenListP95Ms,
    50,
  );
  expectBenchmarkWithinTolerance(
    'pinned list p95',
    summary.pinnedListP95Ms,
    50,
  );
  expectBenchmarkWithinTolerance(
    'filtered search p95',
    summary.filteredSearchP95Ms,
    100,
  );
  const persisted = await page.evaluate(
    (id) => window.chernovik.openNote(id),
    appendNote,
  );
  expect(persisted.ok).toBe(true);
  if (!persisted.ok) {
    throw new Error(persisted.error.message);
  }
  const persistedDoc = createNoteDoc(appendNote, '');
  applyUpdate(persistedDoc, persisted.data.state);
  expect(getText(persistedDoc)).toBe(getText(longNoteDoc));
  persistedDoc.destroy();
  longNoteDoc.destroy();

  const probeCreation = await page.evaluate(() =>
    window.chernovik.createNote(),
  );
  if (!probeCreation.ok) {
    throw new Error(probeCreation.error.message);
  }
  const probeId = probeCreation.data.id;
  const probeDoc = createNoteDoc(probeId, 'backfill append probe');
  const probeInitialUpdate = encodeFullState(probeDoc);
  const probeInitialResult = await page.evaluate(
    ({ id, update }) => window.chernovik.appendNoteUpdate(id, update),
    { id: probeId, update: probeInitialUpdate },
  );
  if (!probeInitialResult.ok) {
    throw new Error(probeInitialResult.error.message);
  }
  const probeStateVector = encodeStateVector(probeDoc);
  probeDoc
    .getText('content')
    .insert(probeDoc.getText('content').length, ' during background backfill');
  const backgroundAppendUpdate = encodeDiff(probeDoc, probeStateVector);
  probeDoc.destroy();

  await currentApp.close();
  currentApp = undefined;
  const databasePath = join(profile, 'library', 'chernovik.db');
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec('PRAGMA busy_timeout = 5000');
  legacyDatabase.prepare('UPDATE notes SET open_task_count = -1').run();
  legacyDatabase.close();

  const firstBackfillStartedAt = Date.now();
  currentApp = await launchApp(profile);
  const interruptedPage = await currentApp.firstWindow();
  const pendingState = await interruptedPage.evaluate(async () => {
    const [counts, tasks] = await Promise.all([
      window.chernovik.getNavigationCounts({
        today: { from: 0, to: Number.MAX_SAFE_INTEGER },
      }),
      window.chernovik.listNotes({ filter: 'tasks', limit: 1 }),
    ]);
    return {
      countsPending: counts.ok && counts.data.derivedMetadataPending,
      tasksPending: tasks.ok && tasks.data.derivedMetadataPending,
    };
  });
  expect(pendingState).toEqual({ countsPending: true, tasksPending: true });
  const observedBackfill = await waitForPartialMetadataBackfill(databasePath);
  const partialBackfillDurationMs = Date.now() - firstBackfillStartedAt;
  expect(observedBackfill.processed).toBeGreaterThan(0);
  expect(observedBackfill.pending).toBeGreaterThan(0);
  const interruptedApp = currentApp;
  currentApp = undefined;
  await killElectronProcess(interruptedApp);
  expect(checkSqliteIntegrity(databasePath)).toBe('ok');

  const resumedBackfillStartedAt = Date.now();
  currentApp = await launchApp(profile);
  const resumedPage = await currentApp.firstWindow();
  const backfillMeasurement = await resumedPage.evaluate(
    async ({ noteId, update }) => {
      const latencies: number[] = [];
      let pending = true;
      let appendUpdateLatency: number | null = null;
      while (pending) {
        const start = performance.now();
        const response = await window.chernovik.getNavigationCounts({
          today: { from: 0, to: Number.MAX_SAFE_INTEGER },
        });
        const elapsed = performance.now() - start;
        if (!response.ok) {
          throw new Error(response.error.message);
        }
        pending = response.data.derivedMetadataPending;
        if (pending) {
          latencies.push(elapsed);
          if (appendUpdateLatency === null) {
            const appendStarted = performance.now();
            const appendResponse = await window.chernovik.appendNoteUpdate(
              noteId,
              update,
            );
            appendUpdateLatency = performance.now() - appendStarted;
            if (!appendResponse.ok) {
              throw new Error(appendResponse.error.message);
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }
      return {
        maxIpcMs: Math.max(...latencies),
        sampleCount: latencies.length,
        appendUpdateLatency,
      };
    },
    { noteId: probeId, update: backgroundAppendUpdate },
  );
  const resumedBackfillDurationMs = Date.now() - resumedBackfillStartedAt;
  const backfillDurationMs =
    partialBackfillDurationMs + resumedBackfillDurationMs;
  expect(backfillMeasurement.sampleCount).toBeGreaterThan(0);
  expect(backfillMeasurement.appendUpdateLatency).not.toBeNull();
  console.info(
    `BACKFILL_BENCHMARK=${JSON.stringify({
      ...backfillMeasurement,
      durationMs: backfillDurationMs,
    })}`,
  );
  expectBenchmarkWithinTolerance(
    'backfill maximum navigation IPC',
    backfillMeasurement.maxIpcMs,
    100,
  );
  expectBenchmarkWithinTolerance(
    'backfill append update',
    backfillMeasurement.appendUpdateLatency ?? 0,
    100,
  );
  const completedState = await resumedPage.evaluate(async () => {
    const [counts, tasks] = await Promise.all([
      window.chernovik.getNavigationCounts({
        today: { from: 0, to: Number.MAX_SAFE_INTEGER },
      }),
      window.chernovik.listNotes({ filter: 'tasks', limit: 200 }),
    ]);
    return {
      counts: counts.ok ? counts.data : null,
      tasks: tasks.ok
        ? {
            count: tasks.data.notes.length,
            pending: tasks.data.derivedMetadataPending,
          }
        : null,
    };
  });
  expect(completedState.counts?.counts.tasks).toBe(100);
  expect(completedState.counts?.derivedMetadataPending).toBe(false);
  expect(completedState.tasks).toEqual({ count: 100, pending: false });
  const integrity = checkSqliteIntegrity(databasePath);
  expect(integrity).toBe('ok');
  console.info(
    `DERIVED_METADATA_BACKFILL=${JSON.stringify({
      noteCount,
      durationMs: backfillDurationMs,
      partialDurationMs: partialBackfillDurationMs,
      resumedDurationMs: resumedBackfillDurationMs,
      maxIpcMs: backfillMeasurement.maxIpcMs,
      appendUpdateMs: backfillMeasurement.appendUpdateLatency,
      samplesWhilePending: backfillMeasurement.sampleCount,
      interruptedAfterProcessed: observedBackfill.processed,
    })}`,
  );
});

test('fits the three panels at the minimum window size', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  await expect(page.locator('.editor-panel')).toBeVisible();

  await currentApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(960, 600);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(960);

  const geometry = await page.evaluate(() => {
    const workspace = document.querySelector('.workspace');
    const editor = document.querySelector('.editor-panel');
    if (!workspace || !editor) {
      throw new Error('Workspace panels were not rendered.');
    }
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      editorWidth: editor.getBoundingClientRect().width,
      workspaceWidth: workspace.getBoundingClientRect().width,
    };
  });
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
  expect(geometry.editorWidth).toBeGreaterThanOrEqual(400);
  expect(geometry.workspaceWidth).toBe(960);
});

test('resizes a panel with the mouse and persists the width', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  const separator = page.getByRole('separator', {
    name: 'Изменить ширину панели навигации',
  });
  const bounds = await separator.boundingBox();
  if (!bounds) {
    throw new Error('Navigation resize separator is not visible.');
  }

  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 24);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 12, bounds.y + 24);
  await page.mouse.up();

  await expect(separator).toHaveAttribute('aria-valuenow', '248');
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.chernovik.getLayout());
      return state.ok ? state.data.layout.navigationWidth : null;
    })
    .toBe(248);

  await currentApp.close();
  currentApp = await launchApp(profile);
  await expect(
    (await currentApp.firstWindow()).getByRole('separator', {
      name: 'Изменить ширину панели навигации',
    }),
  ).toHaveAttribute('aria-valuenow', '248');
});

test('Ctrl+B toggles navigation once while search has focus', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  await page.getByRole('searchbox', { name: 'Поиск' }).focus();
  await page.keyboard.press('Control+b');
  await expect(
    page.getByRole('button', { name: 'Показать панель навигации' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Alt+b');
  await expect(
    page.getByRole('button', { name: 'Показать список заметок' }),
  ).toHaveAttribute('aria-pressed', 'false');
});

test('the View menu toggles navigation and persists the setting', async () => {
  const profile = createProfile();
  const app = await launchApp(profile);
  currentApp = app;
  const page = await app.firstWindow();
  await page.bringToFront();
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.focus(),
  );
  await expect
    .poll(() =>
      app.evaluate(({ BrowserWindow }) =>
        Boolean(BrowserWindow.getFocusedWindow()),
      ),
    )
    .toBe(true);
  await expect
    .poll(() =>
      app.evaluate(({ Menu }) =>
        Boolean(Menu.getApplicationMenu()?.getMenuItemById('view-navigation')),
      ),
    )
    .toBe(true);
  await app.evaluate(({ BrowserWindow, Menu }) => {
    const window = BrowserWindow.getFocusedWindow();
    const item = Menu.getApplicationMenu()?.getMenuItemById('view-navigation');
    if (!window || !item) {
      throw new Error('The View menu item is unavailable.');
    }
    item.click();
  });
  await expect(
    page.getByRole('button', { name: 'Показать панель навигации' }),
  ).toHaveAttribute('aria-pressed', 'false');

  await app.close();
  currentApp = await launchApp(profile);
  await expect(
    (await currentApp.firstWindow()).getByRole('button', {
      name: 'Показать панель навигации',
    }),
  ).toHaveAttribute('aria-pressed', 'false');
});

async function launchApp(userDataPath: string): Promise<ElectronApplication> {
  return _electron.launch({
    executablePath: electronBinary,
    args: [
      ...electronPlatformArguments(),
      appRoot,
      `--chernovik-user-data-dir=${userDataPath}`,
    ],
    cwd: appRoot,
    env: getElectronEnvironment(),
  });
}

function electronPlatformArguments(): string[] {
  return process.platform === 'linux' ? ['--ozone-platform=x11'] : [];
}

function getElectronEnvironment(): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      environment[key] = value;
    }
  }
  environment.NODE_ENV = 'production';
  return environment;
}

function createProfile(): string {
  const directory = mkdtempSync(join(tmpdir(), 'chernovik-e2e-'));
  profileDirectories.push(directory);
  return directory;
}

async function killElectronProcess(app: ElectronApplication): Promise<void> {
  const child = app.process();
  const exited = once(child, 'exit');
  if (!child.kill('SIGKILL')) {
    throw new Error('Unable to force-terminate the Electron process.');
  }
  await exited;
}

async function waitForPartialMetadataBackfill(
  databasePath: string,
): Promise<{ processed: number; pending: number }> {
  const database = new DatabaseSync(databasePath);
  database.exec('PRAGMA busy_timeout = 5000');
  try {
    for (let attempt = 0; attempt < 600; attempt += 1) {
      const row = database
        .prepare(
          `SELECT
             count(CASE WHEN open_task_count != -1 THEN 1 END) AS processed,
             count(CASE WHEN open_task_count = -1 THEN 1 END) AS pending
           FROM notes`,
        )
        .get();
      const processed = row?.processed;
      const pending = row?.pending;
      if (
        typeof processed === 'number' &&
        typeof pending === 'number' &&
        processed > 0 &&
        pending > 0
      ) {
        return { processed, pending };
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Backfill did not reach a partially processed state.');
  } finally {
    database.close();
  }
}

function checkSqliteIntegrity(databasePath: string): string {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const result = database.prepare('PRAGMA integrity_check').get();
    const integrityCheck = result?.integrity_check;
    if (typeof integrityCheck !== 'string') {
      throw new Error('SQLite integrity_check returned no result.');
    }
    return integrityCheck;
  } finally {
    database.close();
  }
}

function percentile(samples: number[], quantile: number): number {
  const sorted = [...samples].sort((left, right) => left - right);
  const index = Math.ceil(quantile * sorted.length) - 1;
  const value = sorted[index];
  if (value === undefined) {
    throw new Error('Cannot calculate a percentile from no samples.');
  }

  return Math.round(value * 100) / 100;
}

function expectBenchmarkWithinTolerance(
  name: string,
  actualMs: number,
  targetMs: number,
): void {
  console.info(
    `BENCHMARK ${name}: ${actualMs} ms (target ${targetMs} ms; hard limit ${targetMs * 2} ms)`,
  );
  if (actualMs > targetMs) {
    console.warn(
      `BENCHMARK WARNING ${name}: ${actualMs} ms exceeds the ${targetMs} ms target.`,
    );
  }
  expect(actualMs).toBeLessThanOrEqual(targetMs * 2);
}

async function expectSecurePreferences(
  electronApp: ElectronApplication,
): Promise<void> {
  const preferences = await electronApp.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) {
      throw new Error('Main window was not created.');
    }
    const getPreferences = Reflect.get(
      window.webContents,
      'getLastWebPreferences',
    );
    if (typeof getPreferences !== 'function') {
      throw new Error(
        'Electron does not expose the active window preferences.',
      );
    }
    return getPreferences.call(window.webContents);
  });

  expect(preferences).toMatchObject({
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
  });
}

test('renders a saved hidden navigation panel before the page is ready', async () => {
  const profile = createProfile();
  writeFileSync(
    join(profile, 'settings.json'),
    JSON.stringify({
      theme: 'system',
      layout: {
        navigationWidth: 236,
        listWidth: 300,
        navigationVisible: false,
        listVisible: true,
      },
    }),
    'utf8',
  );
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  await page.waitForLoadState('domcontentloaded');

  await expect(page.getByRole('navigation', { name: 'Навигация' })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: 'Показать панель навигации' }),
  ).toHaveAttribute('aria-pressed', 'false');
});

test('catalog is accessible in both themes and supports keyboard interaction', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  await installRequestAudit(currentApp);
  const consoleErrors: string[] = [];
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });
  await page.goto(`${page.url()}?catalog=1`);
  await expect(
    page.getByRole('main', { name: 'Каталог компонентов' }),
  ).toBeVisible();

  expect(
    await page.evaluate(
      () =>
        CSS.supports('anchor-name: --kit-anchor-test') &&
        CSS.supports('position-anchor: --kit-anchor-test'),
    ),
  ).toBe(true);

  const accessibilitySnapshot = await page
    .getByTestId('component-catalog')
    .ariaSnapshot();
  expect(accessibilitySnapshot).toContain('button "Основное действие"');
  expect(accessibilitySnapshot).toContain('button "Создать заметку"');
  expect(accessibilitySnapshot).toContain('textbox "Название заметки"');
  expect(accessibilitySnapshot).toContain('button "Действия"');
  expect(accessibilitySnapshot).toContain('button "Показать подтверждение"');
  await expect(
    page.getByRole('textbox', { name: 'Название заметки' }).nth(1),
  ).toHaveAttribute('aria-invalid', 'true');
  await expect(
    page.getByRole('textbox', { name: 'Название заметки' }).nth(0),
  ).not.toHaveAttribute('aria-invalid');
  await expect(page.getByText('Название не может быть пустым.')).toBeVisible();

  const menuTrigger = page.getByRole('button', { name: 'Действия' });
  await menuTrigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', { name: 'Действия' });
  await expect(menu).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Открыть' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(
    page.getByRole('menuitemcheckbox', { name: 'Показывать в избранном' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(menuTrigger).toBeFocused();

  const tooltipTrigger = page.getByRole('button', {
    name: 'Наведите указатель или установите фокус',
  });
  await tooltipTrigger.focus();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toBeVisible();
  expect(await tooltipTrigger.getAttribute('aria-describedby')).toContain(
    await tooltip.getAttribute('id'),
  );
  await page.keyboard.press('Escape');
  await expect(tooltip).toBeHidden();

  const popoverTrigger = page.getByRole('button', {
    name: 'Открыть сведения',
  });
  await popoverTrigger.click();
  const popover = page.getByRole('dialog', { name: 'Сведения' });
  await expect(popover).toBeVisible();
  await page.getByRole('heading', { name: 'Кнопки', exact: true }).click();
  await expect(popover).toBeHidden();

  const dialogTrigger = page.getByRole('button', {
    name: 'Показать подтверждение',
  });
  await dialogTrigger.click();
  const dialog = page.getByRole('dialog', {
    name: 'Подтвердить действие?',
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(
    await dialog.evaluate((element) =>
      element.contains(document.activeElement),
    ),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(dialogTrigger).toBeFocused();

  await page.getByRole('button', { name: 'Показать светлую тему' }).click();
  await page.screenshot({
    path: join(screenshotsDirectory, 'component-catalog-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Показать тёмную тему' }).click();
  await page.screenshot({
    path: join(screenshotsDirectory, 'component-catalog-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  expect(consoleErrors).toEqual([]);
});

async function installRequestAudit(
  electronApp: ElectronApplication,
): Promise<void> {
  mkdirSync(screenshotsDirectory, { recursive: true });
  mkdirSync(navigationScreenshotsDirectory, { recursive: true });
  await electronApp.evaluate(({ session }) => {
    globalThis.__chernovikExternalRequests = [];
    session.defaultSession.webRequest.onBeforeRequest(
      (
        details: { url: string },
        callback: (response: { cancel: boolean }) => void,
      ) => {
        const isAppRequest = details.url.startsWith('app://');
        if (!isAppRequest) {
          globalThis.__chernovikExternalRequests?.push(details.url);
        }
        callback({ cancel: !isAppRequest });
      },
    );
  });
}

async function setTheme(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-theme',
    label === 'Тёмная' ? 'dark' : 'light',
  );
}

async function getCanvasColor(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

async function getExternalRequests(
  electronApp: ElectronApplication,
): Promise<string[]> {
  return electronApp.evaluate(
    () => globalThis.__chernovikExternalRequests ?? [],
  );
}

async function waitForExit(child: ChildProcess): Promise<{
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
}> {
  const stderrChunks: string[] = [];
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => stderrChunks.push(chunk));
  const exitEvent = once(child, 'exit').then(([code, signal]) => ({
    code: code as number | null,
    signal: signal as NodeJS.Signals | null,
  }));
  const timeout = new Promise<never>((_resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(
        new Error(
          'Second Electron process did not exit after acquiring the lock.',
        ),
      );
    }, 10_000);
    timer.unref();
  });
  const exit = await Promise.race([exitEvent, timeout]);
  return { ...exit, stderr: stderrChunks.join('') };
}

function toRgb(hex: string): string {
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  return `rgb(${red}, ${green}, ${blue})`;
}
