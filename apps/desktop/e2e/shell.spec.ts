import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  _electron,
  expect,
  test,
  type CDPSession,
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
import type { DesktopNoteCursor } from '../src/shared/ipc.js';
import { layoutLimits } from '../src/shared/layout.js';
import { noteListRowHeight } from '../src/renderer/ui/note-list-layout.js';
import {
  createLargeNote,
  largeNoteCharacterCount,
  largeNoteSeed,
} from './performance-fixtures.js';

declare global {
  var __chernovikAppShellRenderCount: number | undefined;
  var __chernovikCloseDialogResponses: number[] | undefined;
  var __chernovikExternalRequests: string[] | undefined;
  var __chernovikCspViolations: string[] | undefined;
  var __chernovikSearchInputLatencies: number[] | undefined;
  var __chernovikSearchResponseLatencies: number[] | undefined;
  var __chernovikEditorOpenTimings: number[] | undefined;
  var __chernovikEditorOpenObservers: MutationObserver[] | undefined;
  var __chernovikEditorOpenClickListener:
    ((event: MouseEvent) => void) | undefined;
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
const listScreenshotsDirectory = resolve(
  appRoot,
  '../../docs/stages/5/screens',
);

let profileDirectories: string[] = [];
let currentApp: ElectronApplication | undefined;

type PanelVisibilityKey = 'navigationVisible' | 'listVisible';

interface PanelVisibility {
  navigationVisible: boolean;
  listVisible: boolean;
}

const panelVisibilityCases = [
  {
    name: 'both panels visible',
    navigationVisible: true,
    listVisible: true,
  },
  {
    name: 'navigation hidden',
    navigationVisible: false,
    listVisible: true,
  },
  {
    name: 'list hidden',
    navigationVisible: true,
    listVisible: false,
  },
  {
    name: 'both panels hidden',
    navigationVisible: false,
    listVisible: false,
  },
] as const;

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

function getPanelControl(
  page: Page,
  panel: PanelVisibilityKey,
  visible: boolean,
) {
  const label =
    panel === 'navigationVisible'
      ? visible
        ? 'Скрыть панель навигации'
        : 'Показать панель навигации'
      : visible
        ? 'Скрыть список заметок'
        : 'Показать список заметок';
  return page.getByRole('button', { name: label, exact: true });
}

async function expectPanelControls(
  page: Page,
  visibility: PanelVisibility,
  widths?: { navigationWidth: number; listWidth: number },
): Promise<void> {
  const editor = page.locator('.editor-panel');
  await expect(editor).toBeVisible();
  const editorBounds = await editor.boundingBox();
  if (!editorBounds) {
    throw new Error('Editor panel has no visible bounds.');
  }
  expect(editorBounds.width).toBeGreaterThanOrEqual(layoutLimits.editorMin);

  if (widths) {
    const tracks = await page.locator('.workspace').evaluate((workspace) => {
      const style = getComputedStyle(workspace);
      return {
        navigation: style.getPropertyValue('--layout-navigation-track').trim(),
        list: style.getPropertyValue('--layout-list-track').trim(),
      };
    });
    expect(tracks).toEqual({
      navigation: visibility.navigationVisible
        ? `${widths.navigationWidth}px`
        : '0px',
      list: visibility.listVisible ? `${widths.listWidth}px` : '0px',
    });
  }

  for (const panel of [
    'navigationVisible',
    'listVisible',
  ] as const satisfies readonly PanelVisibilityKey[]) {
    const control = getPanelControl(page, panel, visibility[panel]);
    await expect(control).toBeVisible();
    await expect(control).toBeEnabled();
    await expect(control).toHaveAttribute(
      'aria-pressed',
      String(visibility[panel]),
    );
  }
}

async function expectSavedPanelLayout(
  page: Page,
  expected: PanelVisibility & {
    navigationWidth: number;
    listWidth: number;
  },
): Promise<void> {
  await expect
    .poll(async () => {
      const response = await page.evaluate(() => window.chernovik.getLayout());
      if (!response.ok) {
        throw new Error(response.error.message);
      }
      return response.data.layout;
    })
    .toMatchObject({
      navigationWidth: expected.navigationWidth,
      listWidth: expected.listWidth,
      navigationVisible: expected.navigationVisible,
      listVisible: expected.listVisible,
    });
}

function setPanelVisibility(
  visibility: PanelVisibility,
  panel: PanelVisibilityKey,
  visible: boolean,
): PanelVisibility {
  return { ...visibility, [panel]: visible };
}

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
  expect(bounds.width).toBe(8);
  expect(
    await separator.evaluate(
      (element) => getComputedStyle(element, '::after').width,
    ),
  ).toBe('1px');
  expect(
    await separator.evaluate(
      (element) => getComputedStyle(element, '::after').height,
    ),
  ).toBe(`${await separator.evaluate((element) => element.clientHeight)}px`);
  await expect(separator).toHaveAttribute('aria-valuemin', '200');
  await expect(separator).toHaveAttribute('aria-valuemax', '360');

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

async function measureListViewSwitch(
  page: Page,
  selector: string,
  targetCount: number,
): Promise<number> {
  return page.evaluate(
    ({ targetSelector, expectedCount }) =>
      new Promise<number>((resolve, reject) => {
        const listbox = document.querySelector('.note-listbox');
        const trigger = document.querySelector<HTMLElement>(targetSelector);
        if (!listbox || !trigger) {
          reject(new Error('The list or navigation target was not rendered.'));
          return;
        }
        const startedAt = performance.now();
        const observer = new MutationObserver(() => {
          const firstOption =
            listbox.querySelector<HTMLElement>('.note-list-option');
          if (
            firstOption?.getAttribute('aria-setsize') === String(expectedCount)
          ) {
            observer.disconnect();
            resolve(performance.now() - startedAt);
          }
        });
        observer.observe(listbox, {
          attributes: true,
          childList: true,
          subtree: true,
        });
        trigger.click();
      }),
    { targetSelector: selector, expectedCount: targetCount },
  );
}

async function loadAllNoteListPages(
  page: Page,
  totalCount: number,
  pageSize: number,
): Promise<void> {
  const listbox = page.locator('.note-listbox');
  const rowHeight = noteListRowHeight;
  await expect(listbox).toHaveAttribute('aria-busy', 'false');
  for (
    let loadedCount = pageSize;
    loadedCount < totalCount;
    loadedCount += pageSize
  ) {
    await expect(listbox).toHaveAttribute('aria-busy', 'false');
    const bounds = await listbox.boundingBox();
    if (!bounds) {
      throw new Error('The note list viewport is not visible.');
    }
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    await page.mouse.wheel(0, 100_000);
    try {
      await page.waitForFunction(
        ({ previousCount, pageSize: nextPageSize, itemHeight }) => {
          const element = document.querySelector<HTMLElement>('.note-listbox');
          if (!element) {
            return false;
          }
          const loadingRow = element.querySelector<HTMLElement>(
            '.note-list-loading-more',
          );
          const loadedHeight =
            element.scrollHeight -
            (loadingRow?.getBoundingClientRect().height ?? 0);
          const currentCount = Math.round(loadedHeight / itemHeight);
          return currentCount >= previousCount + nextPageSize;
        },
        {
          previousCount: loadedCount,
          pageSize,
          itemHeight: rowHeight,
        },
        { timeout: 15_000 },
      );
    } catch (error) {
      const state = await listbox.evaluate((element) => ({
        scrollTop: element.scrollTop,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        busy: element.getAttribute('aria-busy'),
        loading: element.querySelector('.note-list-loading-more') !== null,
        lastPosition: element
          .querySelector('.note-list-option:last-of-type')
          ?.getAttribute('aria-posinset'),
      }));
      throw new Error(
        `List page ${loadedCount} did not complete: ${JSON.stringify(state)}`,
        { cause: error },
      );
    }
    await expect(listbox).toHaveAttribute('aria-busy', 'false');
    expect(await page.locator('.note-list-option').count()).toBeLessThanOrEqual(
      60,
    );
  }
  await expect(listbox).toHaveAttribute('aria-busy', 'false');
  const bounds = await listbox.boundingBox();
  if (!bounds) {
    throw new Error('The note list viewport is not visible.');
  }
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.wheel(0, 100_000);
  await expect
    .poll(async () => {
      const positions = await page
        .locator('.note-list-option')
        .evaluateAll((elements) =>
          elements.map((element) =>
            Number(element.getAttribute('aria-posinset')),
          ),
        );
      return Math.max(...positions);
    })
    .toBe(totalCount);
  expect(await page.locator('.note-list-option').count()).toBeLessThanOrEqual(
    60,
  );
}

async function expectHeaderAlignment(
  page: Page,
  expectedControlCount = 4,
): Promise<void> {
  const geometry = await page.evaluate(() => {
    const headerSelectors = [
      '.navigation-header',
      '.note-list-header',
      '.editor-header',
    ];
    const headers = headerSelectors.map((selector) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) {
        throw new Error(`Missing header: ${selector}`);
      }
      const rect = element.getBoundingClientRect();
      return {
        height: rect.height,
        centerY: rect.y + rect.height / 2,
        paddingTop: getComputedStyle(element).paddingTop,
      };
    });
    const contentSelectors = [
      '.navigation-header h2',
      '.note-list-heading h2',
      '.note-list-heading > .icon',
      '.note-list-header-actions button',
      '.editor-panel-controls .panel-icon-button',
    ];
    const contentCenters = contentSelectors.flatMap((selector) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).flatMap(
        (element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0
            ? [rect.y + rect.height / 2]
            : [];
        },
      ),
    );
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.note-list-header-actions button, .editor-panel-controls button',
      ),
    )
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      })
      .filter((rect) => rect.width > 0 && rect.height > 0);
    const glyphs = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.note-list-heading > .icon, .note-list-header-actions .icon, .editor-panel-controls .icon',
      ),
    )
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      })
      .filter((rect) => rect.width > 0 && rect.height > 0);
    const navigationRow = document.querySelector<HTMLElement>(
      '.navigation-treeitem',
    );
    const navigationHeading = document.querySelector<HTMLElement>(
      '.navigation-header h2',
    );
    if (!navigationRow || !navigationHeading) {
      throw new Error('Navigation header or first navigation item is missing.');
    }
    return {
      headers,
      contentCenters,
      controls,
      glyphs,
      navigationRowX: navigationRow.getBoundingClientRect().x,
      navigationHeadingX: navigationHeading.getBoundingClientRect().x,
    };
  });
  const headerHeight = tokens.space['header-height'];
  const headerPaddingTop = `${tokens.space['header-padding-top']}px`;
  const headerControlSize = tokens.space['header-control-size'];

  expect(geometry.headers.map((header) => header.height)).toEqual([
    headerHeight,
    headerHeight,
    headerHeight,
  ]);
  expect(geometry.headers.map((header) => header.paddingTop)).toEqual([
    headerPaddingTop,
    headerPaddingTop,
    headerPaddingTop,
  ]);
  const headerCenters = geometry.headers.map((header) => header.centerY);
  expect(
    Math.max(...headerCenters) - Math.min(...headerCenters),
  ).toBeLessThanOrEqual(0.5);
  const contentCenterSpread =
    Math.max(...geometry.contentCenters) - Math.min(...geometry.contentCenters);
  expect(
    contentCenterSpread,
    JSON.stringify({
      headers: geometry.headers,
      contentCenters: geometry.contentCenters,
    }),
  ).toBeLessThanOrEqual(0.5);
  expect(
    Math.abs(geometry.navigationRowX - geometry.navigationHeadingX),
  ).toBeLessThanOrEqual(0.5);
  await expect(
    page.getByRole('button', { name: 'Новая заметка', exact: true }),
  ).toHaveCount(1);
  expect(geometry.controls).toHaveLength(expectedControlCount);
  for (const control of geometry.controls) {
    expect(control).toEqual({
      width: headerControlSize,
      height: headerControlSize,
    });
  }
  for (const glyph of geometry.glyphs) {
    expect(glyph).toEqual({
      width: tokens.icon.base,
      height: tokens.icon.base,
    });
  }
}

async function captureSearchOpeningFrames(
  page: Page,
  theme: 'light' | 'dark',
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const playbackRate = 0.25;
  const frameDelay = tokens.motion['search-close'] / 6;
  const scales: number[] = [];
  const layoutSnapshots: Array<
    Array<{ x: number; y: number; width: number; height: number }>
  > = [];
  const readLayout = (): Promise<
    Array<{ x: number; y: number; width: number; height: number }>
  > =>
    page.evaluate(() =>
      [
        '.navigation-header',
        '.note-list-header',
        '.editor-header',
        '.note-listbox',
        '.editor-content-column',
      ].map((selector) => {
        const element = document.querySelector(selector);
        if (!element) {
          throw new Error(`Missing layout element: ${selector}`);
        }
        const rect = element.getBoundingClientRect();
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        };
      }),
    );

  try {
    await session.send('Animation.enable');
    await session.send('Animation.setPlaybackRate', { playbackRate });
    const initialLayout = await readLayout();
    await page.getByRole('button', { name: 'Поиск', exact: true }).click();
    await expect(page.getByRole('searchbox', { name: 'Поиск' })).toBeFocused();
    for (const frame of [1, 2, 3]) {
      await page.waitForTimeout(frameDelay);
      scales.push(
        await page
          .locator('.note-list-search-surface')
          .evaluate(
            (element) => new DOMMatrix(getComputedStyle(element).transform).a,
          ),
      );
      layoutSnapshots.push(await readLayout());
      await page.screenshot({
        path: join(
          screenshotsDirectory,
          `4.3e-search-opening-${theme}-${frame}.png`,
        ),
      });
    }
    await expect(page.locator('.note-list-header-content')).toHaveAttribute(
      'inert',
      '',
    );
    expect(scales[0]).toBeGreaterThan(0);
    expect(scales[2]).toBeLessThan(1);
    expect(scales[0]).toBeLessThan(scales[1]!);
    expect(scales[1]).toBeLessThan(scales[2]!);
    for (const layout of layoutSnapshots) {
      expect(layout).toHaveLength(initialLayout.length);
      for (const [index, bounds] of layout.entries()) {
        const initialBounds = initialLayout[index];
        if (!initialBounds) {
          throw new Error('Missing initial layout measurement.');
        }
        expect(Math.abs(bounds.x - initialBounds.x)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(bounds.y - initialBounds.y)).toBeLessThanOrEqual(0.5);
        expect(
          Math.abs(bounds.width - initialBounds.width),
        ).toBeLessThanOrEqual(0.5);
        expect(
          Math.abs(bounds.height - initialBounds.height),
        ).toBeLessThanOrEqual(0.5);
      }
    }
  } finally {
    await session.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await session.detach();
  }
}

async function expectSearchFieldState(
  page: Page,
  theme: 'light' | 'dark',
): Promise<void> {
  const styles = await page.locator('.note-list-search').evaluate((form) => {
    const input = form.querySelector('input');
    const surface = form.querySelector('.note-list-search-surface');
    const content = form.querySelector('.note-list-search-content');
    const searchIcon = content?.querySelector('.icon');
    const closeButton = content?.querySelector('button');
    const header = form.closest('.note-list-header');
    const headerContent = header?.querySelector('.note-list-header-content');
    if (
      !input ||
      !surface ||
      !content ||
      !searchIcon ||
      !closeButton ||
      !header ||
      !headerContent
    ) {
      throw new Error('Search field is missing its header elements.');
    }
    const rect = form.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const centerY = rect.y + rect.height / 2;
    const centerDifference = Math.abs(
      centerY - (headerRect.y + headerRect.height / 2),
    );
    const contentCenterDifferences = [input, searchIcon, closeButton].map(
      (element) => {
        const elementRect = element.getBoundingClientRect();
        return Math.abs(elementRect.y + elementRect.height / 2 - centerY);
      },
    );
    const inputStyle = getComputedStyle(input);
    const formStyle = getComputedStyle(form);
    const surfaceStyle = getComputedStyle(surface);
    return {
      form: {
        outlineStyle: formStyle.outlineStyle,
        borderWidth: formStyle.borderWidth,
        boxShadow: formStyle.boxShadow,
        height: rect.height,
        centerDifference,
      },
      contentCenterDifferences,
      surface: {
        outlineStyle: surfaceStyle.outlineStyle,
        borderWidth: surfaceStyle.borderWidth,
        boxShadow: surfaceStyle.boxShadow,
      },
      input: {
        outlineStyle: inputStyle.outlineStyle,
        borderWidth: inputStyle.borderWidth,
        boxShadow: inputStyle.boxShadow,
        appearance: inputStyle.appearance,
        caretColor: inputStyle.caretColor,
        cancelButtonAppearance: getComputedStyle(
          input,
          '::-webkit-search-cancel-button',
        ).appearance,
      },
      surfaceColor: getComputedStyle(surface).backgroundColor,
      transitionProperties: [
        getComputedStyle(surface).transitionProperty,
        getComputedStyle(content).transitionProperty,
        getComputedStyle(headerContent).transitionProperty,
      ].flatMap((value) => value.split(',').map((property) => property.trim())),
    };
  });

  expect(styles.form).toMatchObject({
    outlineStyle: 'none',
    borderWidth: '0px',
    boxShadow: 'none',
    height: tokens.space['header-control-size'],
  });
  expect(styles.form.centerDifference).toBeLessThanOrEqual(0.5);
  expect(Math.max(...styles.contentCenterDifferences)).toBeLessThanOrEqual(0.5);
  expect(styles.surface).toEqual({
    outlineStyle: 'none',
    borderWidth: '0px',
    boxShadow: 'none',
  });
  expect(styles.input).toMatchObject({
    outlineStyle: 'none',
    borderWidth: '0px',
    boxShadow: 'none',
    appearance: 'none',
    caretColor: toRgb(tokens.color['accent-primary'][theme]),
    cancelButtonAppearance: 'none',
  });
  expect(styles.surfaceColor).toBe(toRgb(tokens.color['bg-subtle'][theme]));
  expect(
    styles.transitionProperties.every((property) =>
      ['transform', 'opacity'].includes(property),
    ),
  ).toBe(true);
}

test('launches securely, switches themes, and stays offline', async () => {
  currentApp = await launchApp(createProfile());
  await installRequestAudit(currentApp);
  const page = await currentApp.firstWindow();

  await expect(page.locator('.app-toolbar')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Каталог компонентов' }),
  ).toHaveCount(0);
  await expect(page.locator('.app-version')).toHaveCount(0);
  await expect(page.locator('.editor-header')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Настройки' })).toBeVisible();
  expect(await page.title()).toBe('Черновик');
  await expect(
    page.getByRole('navigation', { name: 'Навигация' }),
  ).toBeVisible();
  const brandHeading = page.locator('.navigation-header h2');
  const categoryHeading = page.locator('.note-list-heading h2');
  const brandFontSize = await brandHeading.evaluate(
    (heading) => getComputedStyle(heading).fontSize,
  );
  const brandLineHeight = await brandHeading.evaluate(
    (heading) => getComputedStyle(heading).lineHeight,
  );
  await expect(brandHeading).toHaveText('Черновик');
  await expect(categoryHeading).toHaveCSS('font-size', brandFontSize);
  await expect(categoryHeading).toHaveCSS('line-height', brandLineHeight);
  await expectHeaderAlignment(page);
  const [brandBounds, categoryBounds] = await Promise.all([
    brandHeading.boundingBox(),
    categoryHeading.boundingBox(),
  ]);
  if (!brandBounds || !categoryBounds) {
    throw new Error('Both panel headings must be visible.');
  }
  expect(
    Math.abs(
      brandBounds.y +
        brandBounds.height / 2 -
        categoryBounds.y -
        categoryBounds.height / 2,
    ),
  ).toBeLessThanOrEqual(0.5);
  await expect(
    page.locator('.note-list-header-actions .kit-menu-icon-trigger'),
  ).toHaveCSS('border-top-width', '0px');
  const listHeaderIcons = await page
    .locator('.note-list-header-content .icon:visible')
    .evaluateAll((icons) =>
      icons.map((icon) => {
        const bounds = icon.getBoundingClientRect();
        return {
          x: bounds.x,
          width: bounds.width,
          height: bounds.height,
          centerY: bounds.y + bounds.height / 2,
        };
      }),
    );
  const editorHeaderIcon = await page
    .locator('.editor-panel-controls .icon')
    .first()
    .boundingBox();
  const categoryIcon = await page
    .locator('.note-list-heading > .icon')
    .boundingBox();
  const listEditorSeparator = await page
    .locator('.resize-separator')
    .nth(1)
    .boundingBox();
  const lastListHeaderIcon = listHeaderIcons[listHeaderIcons.length - 1];
  if (
    !editorHeaderIcon ||
    !categoryIcon ||
    !listEditorSeparator ||
    !lastListHeaderIcon
  ) {
    throw new Error('The list/editor icons and separator must be visible.');
  }
  const brandCenterY = brandBounds.y + brandBounds.height / 2;
  const categoryCenterY = categoryBounds.y + categoryBounds.height / 2;
  expect(
    Math.abs(brandCenterY - (editorHeaderIcon.y + editorHeaderIcon.height / 2)),
  ).toBeLessThanOrEqual(0.5);
  expect(
    Math.abs(categoryCenterY - (categoryIcon.y + categoryIcon.height / 2)),
  ).toBeLessThanOrEqual(0.5);
  const separatorCenterX =
    listEditorSeparator.x + listEditorSeparator.width / 2;
  const distanceFromSeparatorToListIcon =
    separatorCenterX - lastListHeaderIcon.x - lastListHeaderIcon.width;
  const distanceFromSeparatorToEditorIcon =
    editorHeaderIcon.x - separatorCenterX;
  const iconGapDifference = Math.abs(
    distanceFromSeparatorToListIcon - distanceFromSeparatorToEditorIcon,
  );
  expect(
    iconGapDifference,
    `Header icon gaps should be symmetric: ${JSON.stringify({
      separatorCenterX,
      listIcon: lastListHeaderIcon,
      editorIcon: editorHeaderIcon,
      distanceFromSeparatorToListIcon,
      distanceFromSeparatorToEditorIcon,
    })}`,
  ).toBeLessThanOrEqual(0.5);
  for (const icon of listHeaderIcons) {
    expect(icon.width).toBe(editorHeaderIcon.width);
    expect(icon.height).toBe(editorHeaderIcon.height);
    expect(
      Math.abs(
        icon.centerY - (editorHeaderIcon.y + editorHeaderIcon.height / 2),
      ),
    ).toBeLessThanOrEqual(1);
  }
  const menuBarVisible = await currentApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.isMenuBarVisible(),
  );
  if (process.platform !== 'darwin') {
    expect(menuBarVisible).toBe(false);
  }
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
  await expectHeaderAlignment(page);
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3e-headers-light.png'),
    animations: 'disabled',
  });
  const lightPanelColors = await getPanelColors(page);
  expect(lightPanelColors.navigation).toBe(
    toRgb(tokens.color['bg-navigation'].light),
  );
  expect(lightPanelColors.list).toBe(toRgb(tokens.color['bg-list'].light));
  expect(lightPanelColors.editor).toBe(toRgb(tokens.color['bg-editor'].light));
  await page.screenshot({
    path: join(screenshotsDirectory, 'desktop-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3c-overview-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  expect(await getCanvasColor(page)).toBe(
    toRgb(tokens.color['bg-editor'].light),
  );

  await setTheme(page, 'Тёмная');
  await expectHeaderAlignment(page);
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3e-headers-dark.png'),
    animations: 'disabled',
  });
  const darkPanelColors = await getPanelColors(page);
  expect(darkPanelColors.navigation).toBe(
    toRgb(tokens.color['bg-navigation'].dark),
  );
  expect(darkPanelColors.list).toBe(toRgb(tokens.color['bg-list'].dark));
  expect(darkPanelColors.editor).toBe(toRgb(tokens.color['bg-editor'].dark));
  await page.screenshot({
    path: join(screenshotsDirectory, 'desktop-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3c-overview-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  expect(await getCanvasColor(page)).toBe(
    toRgb(tokens.color['bg-editor'].dark),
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
  await expect(page.locator('.navigation-header h2')).toBeVisible();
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
    (await currentApp.firstWindow()).locator('.navigation-header h2'),
  ).toBeVisible();
  expect(readFileSync(join(damagedProfile, 'settings.json.bak'), 'utf8')).toBe(
    '{invalid',
  );
  expect(
    JSON.parse(readFileSync(join(damagedProfile, 'settings.json'), 'utf8')),
  ).toEqual({
    theme: 'system',
    layout: {
      navigationWidth: 240,
      listWidth: 340,
      navigationVisible: true,
      listVisible: true,
    },
    listView: { sort: 'updated' },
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

for (const initialVisibility of panelVisibilityCases) {
  test(`keeps editor controls and panel widths with ${initialVisibility.name}`, async () => {
    const profile = createProfile();
    const widths = { navigationWidth: 244, listWidth: 312 };
    const savedVisibility: PanelVisibility = {
      navigationVisible: initialVisibility.navigationVisible,
      listVisible: initialVisibility.listVisible,
    };
    const desiredLayout = { ...widths, ...savedVisibility };
    currentApp = await launchApp(profile);
    const initialPage = await currentApp.firstWindow();
    const saved = await initialPage.evaluate(
      (layout) => window.chernovik.setLayout(layout),
      desiredLayout,
    );
    if (!saved.ok) {
      throw new Error(saved.error.message);
    }
    expect(saved.data.layout).toMatchObject(desiredLayout);

    await currentApp.close();
    currentApp = await launchApp(profile);
    const page = await currentApp.firstWindow();
    let visibility: PanelVisibility = { ...savedVisibility };
    await expectPanelControls(page, visibility, widths);
    await expectSavedPanelLayout(page, { ...widths, ...visibility });

    for (const panel of [
      'navigationVisible',
      'listVisible',
    ] as const satisfies readonly PanelVisibilityKey[]) {
      if (!visibility[panel]) {
        await getPanelControl(page, panel, false).click();
        visibility = setPanelVisibility(visibility, panel, true);
        await expectPanelControls(page, visibility, widths);
        await expectSavedPanelLayout(page, { ...widths, ...visibility });
      }

      await getPanelControl(page, panel, true).click();
      visibility = setPanelVisibility(visibility, panel, false);
      await expectPanelControls(page, visibility, widths);
      await expectSavedPanelLayout(page, { ...widths, ...visibility });

      await getPanelControl(page, panel, false).click();
      visibility = setPanelVisibility(visibility, panel, true);
      await expectPanelControls(page, visibility, widths);
      await expectSavedPanelLayout(page, { ...widths, ...visibility });

      if (!savedVisibility[panel]) {
        await getPanelControl(page, panel, true).click();
        visibility = setPanelVisibility(visibility, panel, false);
        await expectPanelControls(page, visibility, widths);
        await expectSavedPanelLayout(page, { ...widths, ...visibility });
      }
    }

    for (const panel of [
      'navigationVisible',
      'listVisible',
    ] as const satisfies readonly PanelVisibilityKey[]) {
      const shortcut =
        panel === 'navigationVisible' ? 'Control+b' : 'Control+Alt+b';
      if (!visibility[panel]) {
        await page.keyboard.press(shortcut);
        visibility = setPanelVisibility(visibility, panel, true);
        await expectPanelControls(page, visibility, widths);
        await expectSavedPanelLayout(page, { ...widths, ...visibility });
      }

      await page.keyboard.press(shortcut);
      visibility = setPanelVisibility(visibility, panel, false);
      await expectPanelControls(page, visibility, widths);
      await expectSavedPanelLayout(page, { ...widths, ...visibility });

      await page.keyboard.press(shortcut);
      visibility = setPanelVisibility(visibility, panel, true);
      await expectPanelControls(page, visibility, widths);
      await expectSavedPanelLayout(page, { ...widths, ...visibility });

      if (!savedVisibility[panel]) {
        await page.keyboard.press(shortcut);
        visibility = setPanelVisibility(visibility, panel, false);
        await expectPanelControls(page, visibility, widths);
        await expectSavedPanelLayout(page, { ...widths, ...visibility });
      }
    }

    expect(visibility).toEqual(savedVisibility);
    await expectPanelControls(page, savedVisibility, widths);
    await expectSavedPanelLayout(page, { ...widths, ...savedVisibility });
  });
}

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

test('opens, edits, saves, and restores notes through the integrated editor', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  await installRequestAudit(currentApp);
  const page = await currentApp.firstWindow();
  mkdirSync(screenshotsDirectory, { recursive: true });
  const cspConsoleErrors: string[] = [];
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      message.text().includes('Content Security Policy')
    ) {
      cspConsoleErrors.push(message.text());
    }
  });
  await page.evaluate(() => {
    globalThis.__chernovikCspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      globalThis.__chernovikCspViolations?.push(
        `${event.violatedDirective}: ${event.blockedURI} (${event.sourceFile}:${event.lineNumber})`,
      );
    });
  });

  await expect(
    page.getByText('Выберите заметку или создайте новую'),
  ).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-empty-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-empty-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');

  await page.keyboard.press('Control+n');
  const editor = page.locator('.cm-content');
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-new-empty-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await expect(page.locator('.chernovik-editor')).toHaveAttribute(
    'data-chernovik-theme',
    'dark',
  );
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-new-empty-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');

  await editor.fill(
    '# Интеграция редактора\n\n#тег\n- [ ] проверить сохранение\n[[Связь]]',
  );
  const noteRow = page.getByRole('option', {
    name: /Интеграция редактора/u,
  });
  await expect(noteRow).toBeVisible();
  await expect(page.locator('[data-navigation-id="tag:тег"]')).toContainText(
    '1',
  );
  await expect(
    page.getByRole('treeitem', { name: /Задачи, 1 заметка/u }),
  ).toBeVisible();
  await expect(
    page.getByRole('treeitem', { name: 'Без тегов', exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-note-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await expect(page.locator('.chernovik-editor')).toHaveAttribute(
    'data-chernovik-theme',
    'dark',
  );
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-note-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');

  const taskCheckbox = page.getByRole('checkbox', {
    name: 'проверить сохранение',
  });
  await expect(taskCheckbox).toBeVisible();
  await taskCheckbox.click();
  await expect(taskCheckbox).toBeChecked();
  await expect(
    page.getByRole('treeitem', { name: 'Задачи', exact: true }),
  ).toBeVisible();
  await page
    .locator('[data-navigation-id="fixed:tasks"] .navigation-row-label')
    .click();
  await expect(
    page.getByText('Нет открытых задач. Добавьте в заметку'),
  ).toBeVisible();
  await page
    .locator('[data-navigation-id="notes"] .navigation-row-label')
    .click();
  await noteRow.click();
  await expect(
    page.getByRole('checkbox', { name: 'проверить сохранение' }),
  ).toBeChecked();

  await page
    .locator('[data-navigation-id="tag:тег"] .navigation-row-label')
    .click();
  await expect(
    page.getByRole('option', { name: /Интеграция редактора/u }),
  ).toBeVisible();
  await page.keyboard.press('Control+n');
  await expect(editor).toBeFocused();
  await expect(page.locator('[data-navigation-id="notes"]')).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await editor.fill('# Вторая заметка\n\nдругой текст');
  await expect(
    page.getByRole('option', { name: /Вторая заметка/u }),
  ).toBeVisible();
  await noteRow.click();
  await expect(editor).toContainText('проверить сохранение');
  await noteRow.focus();
  await expect(noteRow).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(noteRow).toBeFocused();
  await page.getByRole('option', { name: /Интеграция редактора/u }).click({
    button: 'right',
  });
  await page.getByRole('menuitem', { name: 'В корзину' }).click();
  await expect(
    page.getByText('Выберите заметку или создайте новую'),
  ).toBeVisible();
  await page
    .locator('[data-navigation-id="fixed:trash"] .navigation-row-label')
    .click();
  await page.getByRole('option', { name: /Интеграция редактора/u }).click();
  await expect(
    page.locator('.editor-info-banner').getByText('Заметка в корзине'),
  ).toBeVisible();
  await expect(editor).toHaveAttribute('contenteditable', 'false');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-trash-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3b-trash-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Восстановить' }).click();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await expect(page.locator('.editor-info-banner')).toHaveCount(0);
  await expect(editor).toContainText('проверить сохранение');

  expect(cspConsoleErrors).toEqual([]);
  expect(
    await page.evaluate(() => globalThis.__chernovikCspViolations ?? []),
  ).toEqual([]);
  expect(await getExternalRequests(currentApp)).toEqual([]);

  await currentApp.close();
  currentApp = await launchApp(profile);
  const restartedPage = await currentApp.firstWindow();
  await restartedPage
    .locator('[data-navigation-id="notes"] .navigation-row-label')
    .click();
  const restartedRow = restartedPage.getByRole('option', {
    name: /Интеграция редактора/u,
  });
  await restartedRow.click();
  await expect(restartedPage.locator('.cm-content')).toContainText(
    'проверить сохранение',
  );
  await expect(restartedPage.locator('.cm-content')).toContainText('Связь');
  await expect(
    restartedPage.getByRole('checkbox', { name: 'проверить сохранение' }),
  ).toBeChecked();
});

test('keeps list markers inside the Desktop editor and aligns list text at every width', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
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

  await page
    .getByRole('button', { name: 'Новая заметка', exact: true })
    .last()
    .click();
  const editor = page.locator('.editor-panel .cm-content');
  await expect(editor).toBeVisible();
  await editor.fill(text);
  await expect(editor).toContainText('Ordered hundred marker');
  await expect(editor.locator('.cm-line.cm-chernovik-title-line')).toHaveText(
    'Paragraph reference',
  );

  for (const [label, theme] of [
    ['Светлая', 'light'],
    ['Тёмная', 'dark'],
  ] as const) {
    await setTheme(page, label);

    for (const width of [960, 1280, 1920]) {
      await currentApp.evaluate(({ BrowserWindow }, targetWidth) => {
        BrowserWindow.getAllWindows()[0]?.setSize(targetWidth, 900);
      }, width);
      await expect
        .poll(() => page.evaluate(() => window.innerWidth))
        .toBe(width);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const panel = document.querySelector<HTMLElement>('.editor-panel');
            return (
              panel?.getBoundingClientRect().right ===
              document.documentElement.clientWidth
            );
          }),
        )
        .toBe(true);
      await editor.press('Control+End');

      const geometry = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>('.editor-panel');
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
        const markers = markerSpecs.map(([label, selector]) => {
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
          markers,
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
    }
  }
});

test('renders the first projected note line as its title in both themes', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  await page
    .getByRole('button', { name: 'Новая заметка', exact: true })
    .last()
    .click();
  const editor = page.locator('.editor-panel .cm-content');
  await expect(editor.locator('.cm-placeholder')).toHaveText('Заголовок');
  await editor.fill(
    'Название без маркера\n\n# Поздний H1\nТекст остаётся в заметке.',
  );
  await expect(editor.locator('.cm-line.cm-chernovik-title-line')).toHaveText(
    'Название без маркера',
  );
  await expect(
    page.getByRole('option', { name: /Название без маркера/u }),
  ).toBeVisible();

  for (const [label, fileName] of [
    ['Светлая', '5.5-note-title-light.png'],
    ['Тёмная', '5.5-note-title-dark.png'],
  ] as const) {
    await setTheme(page, label);
    await page.screenshot({
      path: join(listScreenshotsDirectory, fileName),
      fullPage: true,
      animations: 'disabled',
    });
  }
});

test('captures 5.5 title and quote states in the real Desktop window', async () => {
  mkdirSync(listScreenshotsDirectory, { recursive: true });
  currentApp = await launchApp(createProfile(), { CHERNOVIK_E2E: '1' });
  const page = await currentApp.firstWindow();
  const editor = page.locator('.editor-panel .cm-content');
  const captureBothThemes = async (name: string) => {
    for (const [label, theme] of [
      ['Светлая', 'light'],
      ['Тёмная', 'dark'],
    ] as const) {
      await setTheme(page, label);
      await page.screenshot({
        path: join(listScreenshotsDirectory, `5.5-fix-${name}-${theme}.png`),
        fullPage: true,
        animations: 'disabled',
      });
    }
  };
  const createNote = async () => {
    await page
      .getByRole('button', { name: 'Новая заметка', exact: true })
      .last()
      .click();
    await expect(editor).toBeVisible();
    await expect(editor.locator('.cm-placeholder')).toHaveText('Заголовок');
  };

  await createNote();
  await expect(editor.locator('.cm-placeholder')).toHaveText('Заголовок');
  await captureBothThemes('empty-note');

  await editor.fill('# Заголовок\nТекст под заголовком.');
  await expect(editor.locator('.cm-line.cm-chernovik-title-line')).toHaveText(
    'Заголовок',
  );
  await expect(page.locator('.save-status--saved')).toBeVisible();
  await captureBothThemes('title-h1');

  await createNote();
  await editor.fill('Заголовок\nТекст под заголовком без решётки.');
  await expect(editor.locator('.cm-line.cm-chernovik-title-line')).toHaveText(
    'Заголовок',
  );
  await expect(page.locator('.save-status--saved')).toBeVisible();
  await captureBothThemes('title-plain');

  const noteCard = page.getByRole('option', { name: /Заголовок/u }).first();
  await expect(noteCard).toBeVisible();
  await noteCard.click();
  await captureBothThemes('note-card');

  await createNote();
  await editor.fill(
    [
      '> Цитата',
      '> - Пункт списка',
      '>   - Вложенный пункт',
      '>',
      '> - После пустой строки',
      '> > Вложенная цитата',
      '> > - Список во вложенной цитате',
    ].join('\n'),
  );
  await expect(editor).toContainText('Список во вложенной цитате');
  await expect(page.locator('.save-status--saved')).toBeVisible();
  await captureBothThemes('quote-list');
});

test('captures title reindex status using an isolated legacy database', async () => {
  const profile = createProfile();
  const libraryDirectory = join(profile, 'library');
  const databasePath = join(libraryDirectory, 'chernovik.db');
  const legacyNoteId = '018f0000-0000-7000-8000-000000000002';
  const legacyText = '# Заголовок\nСтарый индекс';
  mkdirSync(libraryDirectory, { recursive: true });
  const database = new DatabaseSync(databasePath);
  database.exec(
    readFileSync(resolve(appRoot, '../../packages/core/schema.sql'), 'utf8'),
  );
  database
    .prepare(
      'INSERT INTO notes (id, title, title_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(legacyNoteId, 'Устаревший заголовок', 'устаревший заголовок', 10, 20);
  const legacyDoc = createNoteDoc(legacyNoteId, legacyText);
  database
    .prepare(
      `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
       VALUES (?, ?, ?, ?)`,
    )
    .run(legacyNoteId, 1, encodeFullState(legacyDoc), 20);
  legacyDoc.destroy();
  database.close();

  currentApp = await launchApp(profile, {
    CHERNOVIK_E2E: '1',
    CHERNOVIK_E2E_PAUSE_TITLE_REINDEX: '1',
  });
  const page = await currentApp.firstWindow();
  await expect(page.getByText('Обновляем индекс заметок…')).toBeVisible();
  for (const [label, theme] of [
    ['Светлая', 'light'],
    ['Тёмная', 'dark'],
  ] as const) {
    await setTheme(page, label);
    await page.screenshot({
      path: join(
        listScreenshotsDirectory,
        `5.5-fix-index-updating-${theme}.png`,
      ),
      fullPage: true,
      animations: 'disabled',
    });
  }
});

test('debounces editor writes, exposes save states, and retries without losing text', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile, { CHERNOVIK_E2E: '1' });
  const page = await currentApp.firstWindow();
  mkdirSync(screenshotsDirectory, { recursive: true });

  const hookAvailable = await page.evaluate(
    () => typeof window.chernovik.testConfigureWrites === 'function',
  );
  expect(hookAvailable).toBe(true);
  const configureWrites = async (
    fail: boolean,
    delayMs: number,
    permanentFailure = false,
  ) => {
    const configured = await page.evaluate(
      ({ fail, delayMs, permanentFailure }) =>
        window.chernovik.testConfigureWrites?.({
          fail,
          delayMs,
          permanentFailure,
        }) ?? false,
      { fail, delayMs, permanentFailure },
    );
    expect(configured).toBe(true);
  };
  await configureWrites(false, 3_000);

  await expect(
    page.getByText('Выберите заметку или создайте новую'),
  ).toBeVisible();
  await page.keyboard.press('Control+n');
  const editor = page.locator('.cm-content');
  await expect(editor).toBeFocused();
  await expect(editor.locator('.cm-placeholder')).toHaveText('Заголовок');
  const shellRendersBeforeTyping = await page.evaluate(
    () => globalThis.__chernovikAppShellRenderCount ?? -1,
  );
  await editor.fill('# Save status\n\nDraft text');
  const shellRendersAfterTyping = await page.evaluate(
    () => globalThis.__chernovikAppShellRenderCount ?? -1,
  );
  expect(shellRendersAfterTyping).toBe(shellRendersBeforeTyping);

  const saving = page.locator('.save-status--saving');
  await expect(saving).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-saving-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await expect(saving).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-saving-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await expect(page.locator('.save-status--saved')).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-saved-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await configureWrites(false, 0);

  await currentApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(960, 720);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(960);
  await expectPanelControls(page, {
    navigationVisible: true,
    listVisible: true,
  });
  await expect
    .poll(() =>
      page
        .locator('.workspace')
        .evaluate((workspace) =>
          workspace
            .getAnimations()
            .every((animation) => animation.playState === 'finished'),
        ),
    )
    .toBe(true);
  const panelControlsBeforeError = await page
    .locator('.editor-panel-controls')
    .boundingBox();
  if (!panelControlsBeforeError) {
    throw new Error('Editor panel controls have no visible bounds.');
  }

  await configureWrites(true, 0, true);
  await editor.fill('# Save status\n\nText retained during failure');
  const errorStatus = page.locator('.save-status--error');
  await expect(errorStatus).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(1);
  await expect(page.getByRole('alert')).toContainText('Ошибка сохранения');
  await expect(
    page.getByText(
      'Не удалось сохранить заметку. Изменения останутся в памяти до успешной записи.',
    ),
  ).toHaveCount(0);
  await errorStatus.hover();
  await expect(page.getByRole('tooltip')).toHaveText(
    'Изменения хранятся в памяти и будут сохранены, как только это получится. Не закрывайте приложение. Требуется действие.',
  );
  const saveErrorGeometry = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('.editor-header');
    const status = document.querySelector<HTMLElement>('.save-status--error');
    const compactLabel = status?.querySelector<HTMLElement>(
      '.save-status-error-label',
    );
    if (!header || !status || !compactLabel) {
      throw new Error('The editor header or save error indicator is missing.');
    }
    const headerBounds = header.getBoundingClientRect();
    const statusBounds = status.getBoundingClientRect();
    return {
      header: {
        left: headerBounds.left,
        right: headerBounds.right,
        top: headerBounds.top,
        bottom: headerBounds.bottom,
        clientHeight: header.clientHeight,
        scrollHeight: header.scrollHeight,
      },
      status: {
        left: statusBounds.left,
        right: statusBounds.right,
        top: statusBounds.top,
        bottom: statusBounds.bottom,
      },
      compactLabelDisplay: getComputedStyle(compactLabel).display,
    };
  });
  expect(saveErrorGeometry.status.left).toBeGreaterThanOrEqual(
    saveErrorGeometry.header.left,
  );
  expect(saveErrorGeometry.status.right).toBeLessThanOrEqual(
    saveErrorGeometry.header.right,
  );
  expect(saveErrorGeometry.status.top).toBeGreaterThanOrEqual(
    saveErrorGeometry.header.top,
  );
  expect(saveErrorGeometry.status.bottom).toBeLessThanOrEqual(
    saveErrorGeometry.header.bottom,
  );
  expect(saveErrorGeometry.header.scrollHeight).toBeLessThanOrEqual(
    saveErrorGeometry.header.clientHeight,
  );
  expect(saveErrorGeometry.compactLabelDisplay).toBe('none');
  const tooltipBounds = await page.getByRole('tooltip').boundingBox();
  if (!tooltipBounds) {
    throw new Error('The save error tooltip has no visible bounds.');
  }
  expect(tooltipBounds.x).toBeGreaterThanOrEqual(0);
  expect(tooltipBounds.x + tooltipBounds.width).toBeLessThanOrEqual(960);
  expect(tooltipBounds.y).toBeGreaterThanOrEqual(0);
  expect(tooltipBounds.y + tooltipBounds.height).toBeLessThanOrEqual(720);
  const panelControlsAfterError = await page
    .locator('.editor-panel-controls')
    .boundingBox();
  expect(panelControlsAfterError?.x).toBe(panelControlsBeforeError.x);
  expect(panelControlsAfterError?.y).toBe(panelControlsBeforeError.y);
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-save-error-narrow-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');
  await errorStatus.hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-save-error-narrow-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await currentApp.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(1280, 800);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1280);
  await expect
    .poll(() =>
      page
        .locator('.workspace')
        .evaluate((workspace) =>
          workspace
            .getAnimations()
            .every((animation) => animation.playState === 'finished'),
        ),
    )
    .toBe(true);
  await expect(errorStatus.locator('.save-status-error-label')).toBeVisible();
  await errorStatus.hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-error-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');
  await errorStatus.hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-error-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');

  await configureWrites(false, 0);
  await errorStatus.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.locator('.save-status--saved')).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-saved-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await expect(editor).toContainText('Text retained during failure');

  await setTheme(page, 'Тёмная');
  await configureWrites(true, 0, true);
  await editor.fill('# Save status\n\nPermanent failure remains in memory');
  await expect(errorStatus).toBeVisible();
  await page.keyboard.press('Control+n');
  const switchDialog = page.getByRole('dialog', {
    name: 'Не сохранённые изменения будут потеряны. Перейти?',
  });
  await expect(switchDialog).toBeVisible();
  await expect(
    switchDialog.getByRole('button', { name: 'Остаться' }),
  ).toBeFocused();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-switch-error-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  const lightTheme = await page.evaluate(() =>
    window.chernovik.setTheme('light'),
  );
  expect(lightTheme.ok).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.6-switch-error-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await switchDialog.getByRole('button', { name: 'Остаться' }).click();
  await expect(switchDialog).toBeHidden();
  await expect(editor).toContainText('Permanent failure remains in memory');

  await page.keyboard.press('Control+n');
  await expect(switchDialog).toBeVisible();
  await switchDialog
    .getByRole('button', { name: 'Перейти без сохранения' })
    .click();
  await expect(switchDialog).toBeHidden();
  await expect(page.locator('.save-status--error')).toHaveCount(0);
});

const captureDesktopLists =
  process.env.CAPTURE_DESKTOP_LISTS === '1' ? test : test.skip;
const captureEditorPolish =
  process.env.CAPTURE_EDITOR_POLISH === '1' ? test : test.skip;

captureDesktopLists(
  'captures nested lists in the real Desktop window',
  async () => {
    currentApp = await launchApp(createProfile());
    const page = await currentApp.firstWindow();
    const content = [
      '# Списки в Desktop',
      '- Уровень 1',
      '  - Уровень 2',
      '    - Уровень 3',
      '      - Уровень 4',
      '        - Уровень 5',
      '          - Уровень 6',
      '            - Уровень 7',
      '              - Уровень 8',
      '1. Номер 1',
      '10. Номер 10',
      '- [ ] Невыполненная задача',
      '- [x] Выполненная задача',
      '> Цитата со списком:',
      '> - Пункт цитаты 1',
      '>   - Вложенный пункт цитаты 2',
      `- Длинный пункт списка ${'с переносом текста '.repeat(24)}`,
      '',
    ].join('\n');

    await page
      .getByRole('button', { name: 'Новая заметка', exact: true })
      .last()
      .click();
    const editor = page.locator('.editor-panel .cm-content');
    await expect(editor).toBeVisible();
    await editor.fill(content);
    await expect(editor).toContainText('Уровень 8');
    await expect
      .poll(() => editor.locator('.cm-chernovik-list-bullet-widget').count())
      .toBeGreaterThan(0);
    mkdirSync(listScreenshotsDirectory, { recursive: true });

    for (const [label, theme] of [
      ['Светлая', 'light'],
      ['Тёмная', 'dark'],
    ] as const) {
      await setTheme(page, label);
      await page.screenshot({
        path: join(listScreenshotsDirectory, `5.2-fix-${theme}.png`),
        fullPage: true,
        animations: 'disabled',
      });
    }
  },
);

captureEditorPolish(
  'captures polished Markdown typography in the real Desktop window',
  async () => {
    currentApp = await launchApp(createProfile());
    const page = await currentApp.firstWindow();
    const content = [
      '# Заголовок заметки',
      'Абзац основного текста с **выделением** и обычной строкой.',
      '',
      '## Раздел',
      '### Подраздел',
      '#### Небольшой заголовок',
      '> Цитата с выровненным текстом.',
      '> - Пункт списка в цитате.',
      '>   - Вложенный пункт цитаты.',
      '',
      '```ts',
      'const answer = 42;',
      '```',
      '',
      '- Маркированный пункт',
      '  - Вложенный маркированный пункт',
      '1. Нумерованный пункт 1',
      '10. Нумерованный пункт 10',
      '100. Нумерованный пункт 100',
      '- [ ] Незавершённая задача',
      '- [x] Выполненная задача',
      '',
      'Завершающий абзац.',
    ].join('\n');

    await page
      .getByRole('button', { name: 'Новая заметка', exact: true })
      .last()
      .click();
    const editor = page.locator('.editor-panel .cm-content');
    await expect(editor).toBeVisible();
    await editor.fill(content);
    await expect(editor).toContainText('Нумерованный пункт 100');
    await expect
      .poll(() => page.locator('.save-status--saved').count())
      .toBeGreaterThan(0);
    mkdirSync(listScreenshotsDirectory, { recursive: true });

    for (const width of [1280, 1920, layoutLimits.window.minimum.width]) {
      await currentApp.evaluate(({ BrowserWindow }, targetWidth) => {
        BrowserWindow.getAllWindows()[0]?.setSize(targetWidth, 900);
      }, width);
      await expect
        .poll(() => page.evaluate(() => window.innerWidth))
        .toBe(width);
      await expect
        .poll(() =>
          page.evaluate(() => {
            const panel = document.querySelector<HTMLElement>('.editor-panel');
            return (
              panel?.getBoundingClientRect().right ===
              document.documentElement.clientWidth
            );
          }),
        )
        .toBe(true);
      const geometry = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>('.editor-panel');
        const scroller = document.querySelector<HTMLElement>('.cm-scroller');
        const contentColumn =
          document.querySelector<HTMLElement>('.cm-content');
        if (!panel || !scroller || !contentColumn) {
          throw new Error('The editor column geometry is unavailable.');
        }
        const panelBounds = panel.getBoundingClientRect();
        const scrollerBounds = scroller.getBoundingClientRect();
        const contentBounds = contentColumn.getBoundingClientRect();
        return {
          viewportClientWidth: document.documentElement.clientWidth,
          panelRight: panelBounds.right,
          scrollerRight: scrollerBounds.right,
          scrollerWidth: scrollerBounds.width,
          scrollerClientWidth: scroller.clientWidth,
          contentWidth: contentBounds.width,
          contentCenter: (contentBounds.left + contentBounds.right) / 2,
          scrollerCenter:
            scrollerBounds.left +
            scroller.clientLeft +
            scroller.clientWidth / 2,
        };
      });
      expect(
        Math.abs(geometry.panelRight - geometry.scrollerRight),
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs(geometry.contentCenter - geometry.scrollerCenter),
      ).toBeLessThanOrEqual(1);
      expect(geometry.panelRight).toBe(geometry.viewportClientWidth);
      if (
        geometry.scrollerClientWidth < tokens.space['editor-content-max-width']
      ) {
        expect(
          Math.abs(geometry.contentWidth - geometry.scrollerClientWidth),
        ).toBeLessThanOrEqual(1);
      } else {
        expect(geometry.contentWidth).toBeLessThanOrEqual(
          tokens.space['editor-content-max-width'],
        );
      }

      for (const [label, theme] of [
        ['Светлая', 'light'],
        ['Тёмная', 'dark'],
      ] as const) {
        await setTheme(page, label);
        await page.screenshot({
          path: join(
            listScreenshotsDirectory,
            `5.2b-editor-${theme}-${width}.png`,
          ),
          animations: 'disabled',
        });
      }
    }

    await currentApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1280, 900);
    });
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1280);
    const editorContent = page.locator('.editor-panel .cm-content');
    await editorContent.press('Control+Home');
    await expect(page.locator('.cm-chernovik-heading-marker')).toHaveCount(1);
    for (const [label, theme] of [
      ['Светлая', 'light'],
      ['Тёмная', 'dark'],
    ] as const) {
      await setTheme(page, label);
      await page.screenshot({
        path: join(
          listScreenshotsDirectory,
          `5.2b-editor-cursor-heading-${theme}.png`,
        ),
        fullPage: true,
        animations: 'disabled',
      });
    }
  },
);

test('shows and creates notes from empty states in all sections', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  mkdirSync(screenshotsDirectory, { recursive: true });

  await expect(page.getByText('Здесь пока нет заметок')).toBeVisible();
  await expect(
    page.getByText('Выберите заметку или создайте новую'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Новая заметка', exact: true }),
  ).toHaveCount(1);

  await setTheme(page, 'Светлая');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-library-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-library-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');

  const resizeNavigation = async (width: number): Promise<void> => {
    const separator = page.getByRole('separator', {
      name: 'Изменить ширину панели навигации',
    });
    const currentWidth = Number(await separator.getAttribute('aria-valuenow'));
    const bounds = await separator.boundingBox();
    if (!bounds || !Number.isFinite(currentWidth)) {
      throw new Error('Navigation resize separator is unavailable.');
    }
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + 24);
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width / 2 + width - currentWidth,
      bounds.y + 24,
    );
    await page.mouse.up();
    await expect(separator).toHaveAttribute('aria-valuenow', String(width));
  };
  const assertEmptyTagWraps = async (): Promise<void> => {
    const emptyTags = page.locator('.navigation-empty-tags');
    await expect(emptyTags).toBeVisible();
    const geometry = await emptyTags.evaluate((element) => {
      const style = getComputedStyle(element);
      const bounds = element.getBoundingClientRect();
      return {
        height: bounds.height,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
        lineHeight: Number.parseFloat(style.lineHeight),
        whiteSpace: style.whiteSpace,
        textOverflow: style.textOverflow,
        paddingInlineStart: Number.parseFloat(style.paddingInlineStart),
      };
    });
    expect(geometry.whiteSpace).toBe('normal');
    expect(geometry.textOverflow).toBe('clip');
    expect(geometry.paddingInlineStart).toBeGreaterThan(0);
    expect(geometry.height).toBeGreaterThan(geometry.lineHeight);
    expect(geometry.scrollHeight).toBeLessThanOrEqual(geometry.clientHeight);
  };

  await resizeNavigation(200);
  await assertEmptyTagWraps();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-tags-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await assertEmptyTagWraps();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-tags-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await resizeNavigation(360);
  await assertEmptyTagWraps();
  await setTheme(page, 'Светлая');

  await page
    .getByRole('button', { name: 'Новая заметка', exact: true })
    .click();
  const editor = page.locator('.cm-content');
  await expect(editor).toBeFocused();
  const blankNote = page.getByRole('option', {
    name: /Новая заметка/u,
  });
  await expect(blankNote).toBeVisible();
  await expect(blankNote).toContainText('Нет фрагмента');
  await expect(blankNote.locator('.note-list-metadata time')).toBeVisible();
  await expect(blankNote.locator('.note-list-title.is-untitled')).toHaveText(
    'Новая заметка',
  );

  await page
    .locator('[data-navigation-id="fixed:tasks"] .navigation-row-label')
    .click();
  await expect(
    page.getByText('Нет открытых задач. Добавьте в заметку'),
  ).toBeVisible();
  await expect(page.locator('.note-list-empty code')).toHaveText('- [ ]');
  await setTheme(page, 'Светлая');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-tasks-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-tasks-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');

  await page
    .locator('[data-navigation-id="fixed:trash"] .navigation-row-label')
    .click();
  await expect(page.getByText('Корзина пуста')).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-trash-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-empty-trash-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Светлая');

  await page
    .locator('[data-navigation-id="fixed:tasks"] .navigation-row-label')
    .click();
  await page.evaluate(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        code: 'KeyF',
        ctrlKey: true,
        key: 'f',
      }),
    );
  });
  const search = page.getByRole('searchbox', { name: 'Поиск' });
  await search.fill('empty-state-no-match');
  await expect(
    page.getByText('Ничего не найдено по запросу «empty-state-no-match»'),
  ).toBeVisible();
  await expect(
    page.getByText('Искать по всей библиотеке — Ctrl+Shift+F'),
  ).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-no-results-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.7-no-results-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await search.press('Control+Shift+F');
  await expect(search).toHaveAttribute(
    'placeholder',
    'Поиск по всей библиотеке',
  );
  await expect(
    page.getByText('Искать по всей библиотеке — Ctrl+Shift+F'),
  ).toHaveCount(0);
});

test('batches one thousand edits into fewer durable updates than immediate writes', async () => {
  test.setTimeout(120_000);
  const profile = createProfile();
  currentApp = await launchApp(profile, { CHERNOVIK_E2E: '1' });
  const page = await currentApp.firstWindow();
  await expect(
    page.getByText('Выберите заметку или создайте новую'),
  ).toBeVisible();
  await page.keyboard.press('Control+n');
  await expect(page.locator('.cm-content')).toBeFocused();
  const initialNotes = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'all' }),
  );
  expect(initialNotes.ok).toBe(true);
  if (!initialNotes.ok) {
    throw new Error(initialNotes.error.message);
  }
  const baselineNote = initialNotes.data.notes[0];
  if (!baselineNote) {
    throw new Error('The immediate-write baseline note was not created.');
  }

  const baselineDoc = createNoteDoc(baselineNote.id, '');
  const baselineUpdates: Uint8Array[] = [];
  for (let index = 0; index < 1_000; index += 1) {
    const stateVector = encodeStateVector(baselineDoc);
    baselineDoc.getText('content').insert(index, 'x');
    baselineUpdates.push(encodeDiff(baselineDoc, stateVector));
  }
  const writeCountBeforeBaseline = await page.evaluate(
    () => window.chernovik.testGetWriteCount?.() ?? -1,
  );
  expect(writeCountBeforeBaseline).toBe(0);
  const baselineResult = await page.evaluate(
    async ({ noteId, updates }) => {
      for (const update of updates) {
        const result = await window.chernovik.appendNoteUpdate(noteId, update);
        if (!result.ok) {
          throw new Error(result.error.message);
        }
      }
      return true;
    },
    { noteId: baselineNote.id, updates: baselineUpdates },
  );
  expect(baselineResult).toBe(true);
  baselineDoc.destroy();
  const writeCountAfterBaseline = await page.evaluate(
    () => window.chernovik.testGetWriteCount?.() ?? -1,
  );
  const immediateWriteCount =
    writeCountAfterBaseline - writeCountBeforeBaseline;
  expect(immediateWriteCount).toBe(1_000);

  await page.keyboard.press('Control+n');
  const currentNotes = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'all' }),
  );
  expect(currentNotes.ok).toBe(true);
  if (!currentNotes.ok) {
    throw new Error(currentNotes.error.message);
  }
  const autosavedNote = currentNotes.data.notes.find(
    (note) => note.id !== baselineNote.id,
  );
  if (!autosavedNote) {
    throw new Error('The autosave comparison note was not created.');
  }
  const writeCountBeforeTyping = await page.evaluate(
    () => window.chernovik.testGetWriteCount?.() ?? -1,
  );
  expect(writeCountBeforeTyping).toBe(1_000);
  await page.keyboard.type('x'.repeat(1_000), { delay: 1 });
  await expect(page.locator('.save-status--saved')).toBeVisible();
  const writeCountAfterTyping = await page.evaluate(
    () => window.chernovik.testGetWriteCount?.() ?? -1,
  );
  const autosavedWriteCount = writeCountAfterTyping - writeCountBeforeTyping;
  console.info(
    `AUTOSAVE_UPDATE_COUNT=${JSON.stringify({
      characters: 1_000,
      simulatedImmediateWriteCount: immediateWriteCount,
      debouncedWriteCount: autosavedWriteCount,
    })}`,
  );
  expect(autosavedWriteCount).toBeLessThan(immediateWriteCount);
});

test('confirms failed saves on close and permits explicit discard', async () => {
  const profile = createProfile();
  currentApp = await launchApp(profile, { CHERNOVIK_E2E: '1' });
  const page = await currentApp.firstWindow();
  await expect(
    page.getByText('Выберите заметку или создайте новую'),
  ).toBeVisible();
  await page.keyboard.press('Control+n');
  const editor = page.locator('.cm-content');
  await expect(editor).toBeFocused();
  await editor.fill('# Close flow\n\nOriginal durable text');
  await expect(page.locator('.save-status--saved')).toBeVisible();

  const notes = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'all' }),
  );
  expect(notes.ok).toBe(true);
  if (!notes.ok) {
    throw new Error(notes.error.message);
  }
  const note = notes.data.notes.find((record) => record.title === 'Close flow');
  if (!note) {
    throw new Error('The saved note was not returned by the notes list.');
  }

  const configureWrites = async (fail: boolean, permanentFailure = false) => {
    const configured = await page.evaluate(
      ({ fail, permanentFailure }) =>
        window.chernovik.testConfigureWrites?.({
          fail,
          delayMs: 0,
          permanentFailure,
        }) ?? false,
      { fail, permanentFailure },
    );
    expect(configured).toBe(true);
  };
  await configureWrites(true, true);
  await editor.fill('# Close flow\n\nSaved before the next close attempt');
  const errorStatus = page.locator('.save-status--error');
  await expect(errorStatus).toBeVisible();

  await currentApp.evaluate(({ dialog }) => {
    globalThis.__chernovikCloseDialogResponses = [0];
    dialog.showMessageBox = async () => ({
      response: globalThis.__chernovikCloseDialogResponses?.shift() ?? 0,
      checkboxChecked: false,
    });
  });
  await currentApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.close(),
  );
  await expect
    .poll(() =>
      currentApp?.evaluate(
        () => globalThis.__chernovikCloseDialogResponses?.length ?? -1,
      ),
    )
    .toBe(0);
  expect(
    await currentApp.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
    ),
  ).toBe(1);
  await expect(editor).toContainText('Saved before the next close attempt');

  await configureWrites(false);
  await errorStatus.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.locator('.save-status--saved')).toBeVisible();
  await configureWrites(true, true);
  await editor.fill('# Close flow\n\nExplicitly discarded text');
  await expect(errorStatus).toBeVisible();

  await currentApp.evaluate(() => {
    globalThis.__chernovikCloseDialogResponses?.push(1);
  });
  const electronProcess = currentApp.process();
  const exit = once(electronProcess, 'exit');
  await currentApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.close(),
  );
  await exit;
  currentApp = undefined;

  currentApp = await launchApp(profile);
  const restartedPage = await currentApp.firstWindow();
  const reopened = await restartedPage.evaluate(
    (id) => window.chernovik.openNote(id),
    note.id,
  );
  expect(reopened.ok).toBe(true);
  if (!reopened.ok) {
    throw new Error(reopened.error.message);
  }
  const restored = createNoteDoc(note.id, '');
  applyUpdate(restored, reopened.data.state);
  expect(getText(restored)).toContain('Saved before the next close attempt');
  expect(getText(restored)).not.toContain('Explicitly discarded text');
  restored.destroy();
});

test('closes promptly when the renderer process has crashed', async () => {
  currentApp = await launchApp(createProfile());
  await currentApp.firstWindow();
  await currentApp.evaluate(({ dialog }) => {
    dialog.showMessageBox = async (
      _windowOrOptions: Electron.BaseWindow | Electron.MessageBoxOptions,
      options?: Electron.MessageBoxOptions,
    ) => {
      const buttons =
        options?.buttons ??
        ('buttons' in _windowOrOptions ? _windowOrOptions.buttons : []);
      return {
        response: Math.max(0, buttons.length - 1),
        checkboxChecked: false,
      };
    };
  });
  const electronProcess = currentApp.process();
  const exit = once(electronProcess, 'exit');
  await currentApp.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) {
      throw new Error('Main window was not created.');
    }
    window.webContents.forcefullyCrashRenderer();
    window.close();
  });
  await exit;
  currentApp = undefined;
});

test('opens and backs up a schema-v1 database during migration', async () => {
  const profile = createProfile();
  const libraryDirectory = join(profile, 'library');
  const databasePath = join(libraryDirectory, 'chernovik.db');
  const legacyNoteId = '018f0000-0000-7000-8000-000000000001';
  const legacyText = 'Первая строка\n# Поздний H1\nТело заметки';
  mkdirSync(libraryDirectory, { recursive: true });
  const legacyDatabase = new DatabaseSync(databasePath);
  legacyDatabase.exec(
    readFileSync(resolve(appRoot, '../../packages/core/schema.sql'), 'utf8'),
  );
  legacyDatabase
    .prepare(
      'INSERT INTO notes (id, title, title_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(legacyNoteId, 'Поздний H1', 'поздний h1', 10, 20);
  const legacyDoc = createNoteDoc(legacyNoteId, legacyText);
  legacyDatabase
    .prepare(
      `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
       VALUES (?, ?, ?, ?)`,
    )
    .run(legacyNoteId, 1, encodeFullState(legacyDoc), 20);
  legacyDoc.destroy();
  legacyDatabase.close();

  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  await expect
    .poll(() =>
      page.evaluate(async (noteId) => {
        const result = await window.chernovik.listNotes({
          filter: 'all',
          limit: 10,
        });
        if (!result.ok) {
          return `ERROR:${result.error.message}`;
        }
        return (
          result.data.notes.find((note) => note.id === noteId)?.title ?? null
        );
      }, legacyNoteId),
    )
    .toBe('Первая строка');
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const result = await window.chernovik.getNavigationCounts({
          today: { from: 0, to: Number.MAX_SAFE_INTEGER },
        });
        return result.ok ? result.data.titleMetadataPending : null;
      }),
    )
    .toBe(false);
  await expect(page.getByText('Обновляем индекс заметок…')).toHaveCount(0);

  const backups = readdirSync(libraryDirectory).filter((name) =>
    name.startsWith('chernovik.db.bak-1-'),
  );
  expect(backups).toHaveLength(1);
  const backup = new DatabaseSync(join(libraryDirectory, backups[0] ?? ''), {
    readOnly: true,
  });
  try {
    expect(backup.prepare('PRAGMA user_version').get()?.user_version).toBe(1);
    expect(
      backup.prepare('SELECT id FROM notes WHERE id = ?').get(legacyNoteId),
    ).toEqual({ id: legacyNoteId });
  } finally {
    backup.close();
  }
  expect(checkSqliteIntegrity(databasePath)).toBe('ok');

  const opened = await page.evaluate(
    (noteId) => window.chernovik.openNote(noteId),
    legacyNoteId,
  );
  expect(opened.ok).toBe(true);
});

test('flushes pending edits on window blur and hidden document state', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  await expect(
    page.getByText('Выберите заметку или создайте новую'),
  ).toBeVisible();
  await page.keyboard.press('Control+n');
  const editor = page.locator('.cm-content');
  await expect(editor).toBeFocused();

  const notes = await page.evaluate(() =>
    window.chernovik.listNotes({ filter: 'all' }),
  );
  expect(notes.ok).toBe(true);
  if (!notes.ok) {
    throw new Error(notes.error.message);
  }
  const note = notes.data.notes[0];
  if (!note) {
    throw new Error('The active note was not returned by the notes list.');
  }
  await editor.fill('# Lifecycle flush\n\nSaved on blur');
  await currentApp.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.blur(),
  );

  const readPersistedText = async (): Promise<string> => {
    const opened = await page.evaluate(
      (id) => window.chernovik.openNote(id),
      note.id,
    );
    if (!opened.ok) {
      return '';
    }
    const doc = createNoteDoc(note.id, '');
    applyUpdate(doc, opened.data.state);
    const text = getText(doc);
    doc.destroy();
    return text;
  };
  await expect.poll(readPersistedText).toContain('Saved on blur');

  await editor.fill('# Lifecycle flush\n\nSaved when hidden');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(readPersistedText).toContain('Saved when hidden');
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
    expect(checkSqliteIntegrity(join(profile, 'library', 'chernovik.db'))).toBe(
      'ok',
    );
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
    titleMetadataPending: false,
    titleMetadataFailed: false,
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

test('searches sections and the library, highlights matches, and keeps queries private', async () => {
  test.setTimeout(120_000);
  const profile = createProfile();
  currentApp = await launchApp(profile);
  await installRequestAudit(currentApp);
  const page = await currentApp.firstWindow();
  mkdirSync(screenshotsDirectory, { recursive: true });
  const rendererLogs: string[] = [];
  const mainLogs: string[] = [];
  const mainStderr = currentApp.process().stderr;
  mainStderr?.setEncoding('utf8');
  mainStderr?.on('data', (chunk: string) => mainLogs.push(chunk));
  page.on('console', (message) => rendererLogs.push(message.text()));
  await page.evaluate(() => {
    globalThis.__chernovikCspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      globalThis.__chernovikCspViolations?.push(
        `${event.violatedDirective}: ${event.blockedURI} (${event.sourceFile}:${event.lineNumber})`,
      );
    });
  });

  const createNote = async (text: string): Promise<string> => {
    const created = await page.evaluate(() => window.chernovik.createNote());
    if (!created.ok) {
      throw new Error(created.error.message);
    }
    const doc = createNoteDoc(created.data.id, text);
    const update = encodeFullState(doc);
    doc.destroy();
    const appended = await page.evaluate(
      ({ id, encoded }) => window.chernovik.appendNoteUpdate(id, encoded),
      { id: created.data.id, encoded: update },
    );
    if (!appended.ok) {
      throw new Error(appended.error.message);
    }
    return created.data.id;
  };
  const titleMatchId = await createNote(
    '# Ёж Café\n\nЁж пьёт Café. Ещё ёж, ещё café.',
  );
  await createNote('# Другое место\n\nёж café один раз.');
  await createNote('# Магазин\n\nМагазин рядом.');
  const archivedId = await createNote(
    '# Архивный Ёж Café\n\nСовпадение в архиве.',
  );
  const archived = await page.evaluate(
    (id) => window.chernovik.setNoteFlag(id, 'archived', true),
    archivedId,
  );
  expect(archived.ok).toBe(true);
  const trashId = await createNote(
    '# Корзина Ёж Café\n\nСовпадение в корзине.',
  );
  const trashed = await page.evaluate(
    (id) => window.chernovik.trashNote(id),
    trashId,
  );
  expect(trashed.ok).toBe(true);

  const directResults = await page.evaluate(() =>
    window.chernovik.searchNotes({
      query: 'ёж cafe',
      filter: 'all',
      limit: 200,
      prefix: true,
    }),
  );
  expect(directResults.ok).toBe(true);
  if (!directResults.ok) {
    throw new Error(directResults.error.message);
  }
  expect(directResults.data.results.map((result) => result.id)).toContain(
    titleMatchId,
  );
  expect(directResults.data.results.map((result) => result.id)).not.toContain(
    archivedId,
  );
  expect(directResults.data.results.map((result) => result.id)).not.toContain(
    trashId,
  );

  const pressRussianFindShortcut = async (shiftKey = false): Promise<void> => {
    await page.evaluate((shift) => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          code: 'KeyF',
          ctrlKey: true,
          key: 'а',
          shiftKey: shift,
        }),
      );
    }, shiftKey);
  };

  await setTheme(page, 'Светлая');
  await pressRussianFindShortcut();
  const search = page.getByRole('searchbox', { name: 'Поиск' });
  await expect(search).toHaveAttribute('placeholder', 'Поиск в «Все заметки»');
  await search.fill('ёж cafe');
  await expect(page.getByText('Найдено: 2')).toBeVisible();
  const resultRows = page.locator('.note-list-option');
  await expect(resultRows).toHaveCount(2);
  await expect
    .poll(() =>
      resultRows.evaluateAll((rows) =>
        rows.map((row) => row.getAttribute('data-note-id')),
      ),
    )
    .toEqual(directResults.data.results.map((result) => result.id));
  await expect(
    resultRows.filter({ hasText: 'Ёж Café' }).first().locator('mark'),
  ).not.toHaveCount(0);
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-search-results-light.png'),
    animations: 'disabled',
  });

  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-search-results-dark.png'),
    animations: 'disabled',
  });

  const matchingRow = resultRows.filter({ hasText: 'Ёж Café' }).first();
  await matchingRow.click();
  await expect(page.locator('.editor-content-column')).toHaveAttribute(
    'data-active',
    'true',
  );
  const editorHighlights = page.locator('.cm-chernovik-search-highlight');
  await expect(editorHighlights.first()).toBeVisible();
  expect(
    await editorHighlights.evaluateAll((marks) =>
      marks.map((mark) => mark.textContent),
    ),
  ).toContain('Ёж');
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('.note-list-option')),
    ),
  ).toBe(true);
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-editor-highlight-dark.png'),
    animations: 'disabled',
  });

  await setTheme(page, 'Светлая');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-editor-highlight-light.png'),
    animations: 'disabled',
  });
  await search.fill('мага');
  await expect(page.getByText('Найдено: 1')).toBeVisible();
  const partialMatchRow = resultRows.filter({ hasText: 'Магазин' });
  await expect(partialMatchRow.locator('.note-list-title mark')).toHaveText(
    'Мага',
  );
  await expect(partialMatchRow.locator('.note-list-excerpt mark')).toHaveText([
    'Мага',
    'Мага',
  ]);
  await partialMatchRow.click();
  await expect
    .poll(() =>
      editorHighlights.evaluateAll((marks) =>
        marks.map((mark) => mark.textContent),
      ),
    )
    .toContain('Мага');
  expect(
    await editorHighlights.evaluateAll((marks) =>
      marks.map((mark) => mark.textContent),
    ),
  ).not.toContain('Магазин');
  await search.fill('ёж cafe');
  await expect(page.getByText('Найдено: 2')).toBeVisible();
  await matchingRow.click();
  await search.focus();
  await expect(search).toBeFocused();
  await search.press('Enter');
  const editor = page.locator('.cm-content');
  await expect(editor).toBeFocused();
  await editor.fill('# Обновлённая заметка\n\nТекст больше не совпадает.');
  await expect(editor).toBeFocused();
  await expect(search).toHaveValue('ёж cafe');
  await expect(page.getByText('Найдено: 1')).toBeVisible();
  await expect(resultRows).toHaveCount(1);
  await expect(resultRows.filter({ hasText: 'Ёж Café' })).toHaveCount(0);
  await expect(editor).toContainText('Обновлённая заметка');
  await expect(editor).toBeFocused();
  await search.fill('no-match-4-4-private');
  await expect(
    page.getByText('Ничего не найдено по запросу «no-match-4-4-private»'),
  ).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-no-results-light.png'),
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-no-results-dark.png'),
    animations: 'disabled',
  });
  await search.press('Escape');
  await search.press('Escape');
  await expect(search).toBeHidden();
  await expect(page.getByRole('button', { name: 'Поиск' })).toBeFocused();
  await expect(
    page
      .locator('.note-list-option.is-selected')
      .filter({ hasText: 'Обновлённая заметка' }),
  ).toBeVisible();

  await page.getByRole('treeitem', { name: /Архив/u }).click();
  await pressRussianFindShortcut();
  const archiveSearch = page.getByRole('searchbox', { name: 'Поиск' });
  await expect(archiveSearch).toHaveAttribute('placeholder', 'Поиск в «Архив»');
  await archiveSearch.fill('ёж cafe');
  await expect(page.getByText('Найдено: 1')).toBeVisible();
  await expect(page.locator('.note-list-option')).toHaveCount(1);
  await expect(page.locator('.note-list-option').first()).toContainText(
    'Архивный Ёж Café',
  );
  await pressRussianFindShortcut(true);
  await expect(archiveSearch).toHaveAttribute(
    'placeholder',
    'Поиск по всей библиотеке',
  );
  await expect(page.getByText('Найдено: 1')).toBeVisible();
  await expect(page.locator('.note-list-option')).toHaveCount(1);
  await expect(
    page.locator('.note-list-option').filter({ hasText: 'Архивный Ёж Café' }),
  ).toHaveCount(0);
  await setTheme(page, 'Светлая');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-library-search-light.png'),
    animations: 'disabled',
  });
  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.4-library-search-dark.png'),
    animations: 'disabled',
  });

  await archiveSearch.press('ArrowDown');
  await expect(page.locator('.note-list-option').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(archiveSearch).toBeFocused();
  await archiveSearch.press('Enter');
  await expect(page.locator('.cm-content')).toBeFocused();

  const privateQuery = 'private-query-4-4-never-log';
  await archiveSearch.fill(privateQuery);
  await expect(
    page.getByText(`Ничего не найдено по запросу «${privateQuery}»`),
  ).toBeVisible();
  const injectionQueries = [
    '"',
    '*',
    '-',
    'NEAR(',
    ':',
    'OR',
    'title:ёж',
    '" OR * NEAR(ёж)',
    '🐈',
  ];
  const injectionResults = await page.evaluate(
    (queries) =>
      Promise.all(
        queries.map((query) =>
          window.chernovik.searchNotes({
            query,
            filter: 'all',
            limit: 200,
            prefix: true,
          }),
        ),
      ),
    injectionQueries,
  );
  expect(injectionResults.every((result) => result.ok)).toBe(true);
  const boundaryResults = await page.evaluate(
    (query) =>
      Promise.all([
        window.chernovik.searchNotes({
          query,
          filter: 'all',
          limit: 200,
          prefix: true,
        }),
        window.chernovik.searchNotes({
          query: `${query}x`,
          filter: 'all',
          limit: 200,
          prefix: true,
        }),
      ]),
    'x'.repeat(512),
  );
  expect(boundaryResults[0]?.ok).toBe(true);
  expect(boundaryResults[1]?.ok).toBe(false);

  const privateSearch = await page.evaluate(
    (query) =>
      window.chernovik.searchNotes({
        query,
        filter: 'all',
        limit: 200,
        prefix: true,
      }),
    privateQuery,
  );
  expect(privateSearch.ok).toBe(true);
  await page.waitForTimeout(20);
  expect(rendererLogs.join('\n')).not.toContain(privateQuery);
  expect(mainLogs.join('\n')).not.toContain(privateQuery);
  expect(readFileSync(join(profile, 'settings.json'), 'utf8')).not.toContain(
    privateQuery,
  );
  const securityAudit = await currentApp.evaluate(() => ({
    externalRequests: globalThis.__chernovikExternalRequests ?? [],
    cspViolations: globalThis.__chernovikCspViolations ?? [],
  }));
  expect(securityAudit.externalRequests).toEqual([]);
  expect(securityAudit.cspViolations).toEqual([]);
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
    ['Заметки, 3 заметки', 'Все заметки'],
    ['Без тегов, 1 заметка', 'Без тегов'],
    ['Задачи, 1 заметка', 'Задачи'],
    ['Сегодня, 3 заметки', 'Сегодня'],
    ['Закреплённые, 1 заметка', 'Закреплённые'],
    ['Архив, 1 заметка', 'Архив'],
    ['Корзина, 1 заметка', 'Корзина'],
  ] as const;
  for (const [itemName, heading] of fixedItems) {
    const item = page.getByRole('treeitem', { name: itemName });
    await expect(item).toBeVisible();
    await item.locator('.navigation-row-label').click();
    await expect(page.locator('.note-list-heading h2')).toHaveText(heading);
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
  await expect(page.locator('.note-list-heading h2')).toHaveText(
    'проект/план/готово/деталь',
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
    .toBe(240);
  const pinnedLabelAt240 = await pinnedLabel.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(pinnedLabelAt240.scrollWidth).toBeLessThanOrEqual(
    pinnedLabelAt240.clientWidth,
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
      'navigation-dark-expanded-240.png',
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
    selectedTitle: document.querySelector('.note-list-heading h2')?.textContent,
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

test('renders, sorts, acts on, and persists the virtualized note list', async () => {
  test.setTimeout(120_000);
  const profile = createProfile();
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  mkdirSync(screenshotsDirectory, { recursive: true });

  const notes = [
    {
      key: 'beta',
      text: `# Бета\n\n${'Длинное превью полностью помещается в две строки карточки заметки. '.repeat(8)}`,
    },
    {
      key: 'alpha',
      text: '# Альфа\n\n- [ ] Проверить список #проект/план',
    },
    { key: 'gamma', text: '# Гамма\n\nЗакреплённая и избранная #метка' },
    { key: 'archive', text: '# Архивная\n\nАрхивная заметка #архив' },
    { key: 'trash', text: '# Удалённая\n\nЗаметка в корзине #корзина' },
  ] as const;
  const ids = new Map<(typeof notes)[number]['key'], string>();

  for (const note of notes) {
    const created = await page.evaluate(() => window.chernovik.createNote());
    if (!created.ok) {
      throw new Error(created.error.message);
    }
    ids.set(note.key, created.data.id);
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
    if (note.key === 'gamma') {
      for (const [flag, value] of [
        ['pinned', true],
        ['favorite', true],
      ] as const) {
        const flagged = await page.evaluate(
          ({ id, name, enabled }) =>
            window.chernovik.setNoteFlag(id, name, enabled),
          { id: created.data.id, name: flag, enabled: value },
        );
        if (!flagged.ok) {
          throw new Error(flagged.error.message);
        }
      }
    } else if (note.key === 'archive') {
      const archived = await page.evaluate(
        (id) => window.chernovik.setNoteFlag(id, 'archived', true),
        created.data.id,
      );
      if (!archived.ok) {
        throw new Error(archived.error.message);
      }
    } else if (note.key === 'trash') {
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
  const betaId = ids.get('beta');
  const alphaId = ids.get('alpha');
  const gammaId = ids.get('gamma');
  const archiveId = ids.get('archive');
  const trashId = ids.get('trash');
  if (!betaId || !alphaId || !gammaId || !archiveId || !trashId) {
    throw new Error('The list test did not create every note.');
  }

  await expect(
    page.getByRole('treeitem', { name: 'Заметки, 3 заметки' }),
  ).toBeVisible();
  const categoryHeading = page.locator('.note-list-heading h2');
  await expect(categoryHeading).toHaveText('Все заметки');
  await expect(
    page.locator('.note-list-heading .navigation-selection-count'),
  ).toHaveCount(0);
  const brandFontSize = await page
    .locator('.navigation-header h2')
    .evaluate((heading) => getComputedStyle(heading).fontSize);
  await expect(categoryHeading).toHaveCSS('font-size', brandFontSize);
  await expect(page.getByRole('option', { name: /Бета/u })).toBeVisible();
  await expect(page.getByRole('option', { name: /Альфа/u })).toBeVisible();
  await expect(page.getByRole('option', { name: /Гамма/u })).toBeVisible();
  const navigationNotesLabel = await page
    .locator('[data-navigation-id="notes"] .navigation-row-label')
    .boundingBox();
  const firstNoteTitle = await page
    .locator('.note-list-option .note-list-title')
    .first()
    .boundingBox();
  if (!navigationNotesLabel || !firstNoteTitle) {
    throw new Error('The navigation and first note titles must be visible.');
  }
  expect(
    Math.abs(
      navigationNotesLabel.y +
        navigationNotesLabel.height / 2 -
        firstNoteTitle.y -
        firstNoteTitle.height / 2,
    ),
  ).toBeLessThanOrEqual(2);
  const betaExcerpt = page.locator(
    `[data-note-id="${ids.get('beta')}"] .note-list-excerpt`,
  );
  const betaExcerptGeometry = await betaExcerpt.evaluate((element) => {
    const row = element.closest<HTMLElement>('.note-list-option');
    if (!row) {
      throw new Error('The long excerpt has no note-card container.');
    }
    return {
      excerptClientHeight: element.clientHeight,
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
      lineClamp: getComputedStyle(element).webkitLineClamp,
      cardClientHeight: row.clientHeight,
      cardScrollHeight: row.scrollHeight,
    };
  });
  expect(betaExcerptGeometry.lineClamp).toBe('2');
  expect(betaExcerptGeometry.excerptClientHeight).toBeGreaterThanOrEqual(
    betaExcerptGeometry.lineHeight * 2,
  );
  expect(betaExcerptGeometry.excerptClientHeight).toBeLessThanOrEqual(
    betaExcerptGeometry.lineHeight * 2 + 1,
  );
  expect(betaExcerptGeometry.cardScrollHeight).toBeLessThanOrEqual(
    betaExcerptGeometry.cardClientHeight,
  );

  await page
    .getByRole('treeitem', { name: 'Задачи, 1 заметка' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.locator('.note-list-heading h2')).toHaveText('Задачи');
  await expect(page.getByRole('option', { name: /Альфа/u })).toBeVisible();
  await expect(page.getByRole('option', { name: /Бета/u })).toHaveCount(0);

  await page
    .getByRole('treeitem', { name: 'проект, 1 заметка' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.locator('.note-list-heading h2')).toHaveText('проект');
  await expect(page.getByRole('option', { name: /Альфа/u })).toBeVisible();

  await page
    .getByRole('treeitem', { name: 'Архив, 1 заметка' })
    .locator('.navigation-row-label')
    .click();
  const archivedRow = page.getByRole('option', { name: /Архивная/u });
  await expect(archivedRow).toBeVisible();
  await archivedRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Вернуть из архива' }).click();
  await expect(page.getByRole('option', { name: /Архивная/u })).toHaveCount(0);
  await page
    .getByRole('treeitem', { name: 'Заметки, 4 заметки' })
    .locator('.navigation-row-label')
    .click();
  const activeArchivedRow = page.getByRole('option', { name: /Архивная/u });
  await expect(activeArchivedRow).toBeVisible();
  await activeArchivedRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'В архив' }).click();
  await expect(page.getByRole('option', { name: /Архивная/u })).toHaveCount(0);
  await expect(
    page.getByRole('treeitem', { name: 'Заметки, 3 заметки' }),
  ).toBeVisible();

  await page
    .getByRole('treeitem', { name: 'Архив, 1 заметка' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.getByRole('option', { name: /Архивная/u })).toBeVisible();
  await page
    .getByRole('treeitem', { name: 'Корзина, 1 заметка' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.getByRole('option', { name: /Удалённая/u })).toBeVisible();

  await page
    .getByRole('treeitem', { name: 'Заметки, 3 заметки' })
    .locator('.navigation-row-label')
    .click();
  await setTheme(page, 'Светлая');
  await expectHeaderAlignment(page, 5);
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3e-search-closed-light.png'),
    animations: 'disabled',
  });
  await captureSearchOpeningFrames(page, 'light');
  const searchBox = page.getByRole('searchbox', { name: 'Поиск' });
  await expect(searchBox).toBeFocused();
  await searchBox.fill('проба');
  await expectSearchFieldState(page, 'light');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3e-search-open-light.png'),
    animations: 'disabled',
  });
  await expect(page.locator('.note-list-header-content')).toHaveAttribute(
    'inert',
    '',
  );
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3c-list-header-search-light.png'),
    animations: 'disabled',
  });
  await searchBox.fill('запрос');
  await searchBox.press('Escape');
  await expect(searchBox).toHaveValue('');
  await expect(searchBox).toBeFocused();
  await searchBox.press('Escape');
  await expect(page.locator('.note-list-search')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(
    page.getByRole('button', { name: 'Поиск', exact: true }),
  ).toBeFocused();

  await page.screenshot({
    path: join(screenshotsDirectory, '4.3e-search-closed-light.png'),
    animations: 'disabled',
  });
  const searchButton = page.getByRole('button', {
    name: 'Поиск',
    exact: true,
  });
  await searchButton.click();
  await searchBox.press('Escape');
  await searchButton.click();
  await expect(searchBox).toBeFocused();
  await expect(page.locator('.note-list-header-content')).toHaveAttribute(
    'inert',
    '',
  );
  await searchBox.press('Escape');
  await expect(page.locator('.note-list-search')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(searchButton).toBeFocused();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await searchButton.click();
  await expect(searchBox).toBeFocused();
  const reducedMotionDuration = await page
    .locator('.note-list-search-surface')
    .evaluate((surface) => getComputedStyle(surface).transitionDuration);
  expect(
    reducedMotionDuration.split(',').every((duration) => duration === '0s'),
  ).toBe(true);
  await expect(page.locator('.note-list-header-content')).toHaveAttribute(
    'inert',
    '',
  );
  await searchBox.press('Escape');
  await expect(page.locator('.note-list-search')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(searchButton).toBeFocused();
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  await searchButton.click();
  await searchBox.fill('сброс при смене раздела');
  await page
    .getByRole('treeitem', { name: 'Задачи, 1 заметка' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.locator('.note-list-search')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(page.locator('.note-list-search input')).toHaveValue('');
  await page
    .getByRole('treeitem', { name: 'Заметки, 3 заметки' })
    .locator('.navigation-row-label')
    .click();

  await page.getByRole('button', { name: 'Сортировка' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Название' }).click();
  await expect(page.locator('.note-list-option').first()).toHaveAttribute(
    'data-note-id',
    gammaId,
  );
  await expect(page.locator('.note-list-option').first()).toHaveAttribute(
    'aria-setsize',
    '3',
  );
  await expect(
    page.locator(`[data-note-id="${gammaId}"] .note-list-favorite`),
  ).toHaveCount(0);
  await page.getByRole('option', { name: /Гамма/u }).click();
  await expect(page.getByRole('option', { name: /Гамма/u })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('button', { name: 'Светлая' }).click();
  await waitForSelectedTitleTransition(page);
  const lightTitleContrast = await getSelectedTitleContrast(page);
  expect(
    lightTitleContrast.ratio,
    JSON.stringify(lightTitleContrast),
  ).toBeGreaterThanOrEqual(4.5);
  expect(lightTitleContrast.fontWeight).toBe('600');
  await page.locator('.note-list-header').screenshot({
    path: join(screenshotsDirectory, '4.3c-list-header-light.png'),
    animations: 'disabled',
  });
  await page.locator('.note-list-option.is-selected').screenshot({
    path: join(screenshotsDirectory, '4.3c-selected-card-light.png'),
    animations: 'disabled',
  });
  await page.locator('.navigation-footer').screenshot({
    path: join(screenshotsDirectory, '4.3c-navigation-footer-light.png'),
    animations: 'disabled',
  });
  await page.screenshot({
    path: join(screenshotsDirectory, 'note-list-light.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Тёмная' }).click();
  await waitForSelectedTitleTransition(page);
  const darkTitleContrast = await getSelectedTitleContrast(page);
  expect(
    darkTitleContrast.ratio,
    JSON.stringify(darkTitleContrast),
  ).toBeGreaterThanOrEqual(4.5);
  expect(darkTitleContrast.fontWeight).toBe('600');
  await page.locator('.note-list-header').screenshot({
    path: join(screenshotsDirectory, '4.3c-list-header-dark.png'),
    animations: 'disabled',
  });
  await page.locator('.note-list-option.is-selected').screenshot({
    path: join(screenshotsDirectory, '4.3c-selected-card-dark.png'),
    animations: 'disabled',
  });
  await page.locator('.navigation-footer').screenshot({
    path: join(screenshotsDirectory, '4.3c-navigation-footer-dark.png'),
    animations: 'disabled',
  });
  await expectHeaderAlignment(page, 5);
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3e-search-closed-dark.png'),
    animations: 'disabled',
  });
  await captureSearchOpeningFrames(page, 'dark');
  await expect(searchBox).toBeFocused();
  await searchBox.fill('проба');
  await expectSearchFieldState(page, 'dark');
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3e-search-open-dark.png'),
    animations: 'disabled',
  });
  await page.screenshot({
    path: join(screenshotsDirectory, '4.3c-list-header-search-dark.png'),
    animations: 'disabled',
  });
  await searchBox.press('Escape');
  await searchBox.press('Escape');
  await expect(page.locator('.note-list-search')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  await expect(
    page.getByRole('button', { name: 'Поиск', exact: true }),
  ).toBeFocused();
  await page.screenshot({
    path: join(screenshotsDirectory, 'note-list-dark.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Светлая' }).click();

  const betaRow = page.getByRole('option', { name: /Бета/u });
  await betaRow.click({ button: 'right' });
  await page.screenshot({
    path: join(screenshotsDirectory, 'note-list-menu.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await betaRow.focus();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('option', { name: /Бета/u })).toHaveCount(0);
  await expect(page.locator(`[data-note-id="${alphaId}"]`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const undoToast = page.getByRole('status');
  await expect(
    undoToast.getByRole('button', { name: 'Отменить' }),
  ).toBeVisible();
  await undoToast.getByRole('button', { name: 'Отменить' }).click();
  await expect(page.getByRole('option', { name: /Бета/u })).toBeVisible();

  await page.getByRole('option', { name: /Альфа/u }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Закрепить' }).click();
  await expect(page.locator('.note-list-option').first()).toHaveAttribute(
    'data-note-id',
    alphaId,
  );
  const alphaRow = page.getByRole('option', { name: /Альфа/u });
  await alphaRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'В избранное' }).click();
  await expect(
    page.locator(`[data-note-id="${alphaId}"] .note-list-favorite`),
  ).toHaveCount(0);

  await betaRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'В корзину' }).click();
  await page
    .getByRole('treeitem', { name: 'Корзина, 2 заметки' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.getByRole('button', { name: 'Сортировка' })).toBeDisabled();
  const betaTrashRow = page.getByRole('option', { name: /Бета/u });
  await betaTrashRow.focus();
  await page.keyboard.press('Delete');
  await expect(betaTrashRow).toBeVisible();
  await betaTrashRow.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Восстановить' }).click();
  await expect(page.getByRole('option', { name: /Бета/u })).toHaveCount(0);
  await page
    .getByRole('treeitem', { name: 'Заметки, 3 заметки' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.getByRole('option', { name: /Бета/u })).toBeVisible();

  await page
    .getByRole('treeitem', { name: 'Корзина, 1 заметка' })
    .locator('.navigation-row-label')
    .click();
  await page
    .getByRole('option', { name: /Удалённая/u })
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Удалить навсегда' }).click();
  const deleteDialog = page.getByRole('dialog', {
    name: 'Удалить заметку навсегда?',
  });
  await expect(deleteDialog).toContainText('Это действие необратимо.');
  await expect(deleteDialog).not.toContainText('Удалённая');
  await page.screenshot({
    path: join(screenshotsDirectory, 'note-list-delete-dialog.png'),
    fullPage: true,
    animations: 'disabled',
  });
  await deleteDialog.getByRole('button', { name: 'Удалить навсегда' }).click();
  await expect(page.getByText('Корзина пуста')).toBeVisible();
  await page.screenshot({
    path: join(screenshotsDirectory, 'note-list-empty.png'),
    fullPage: true,
    animations: 'disabled',
  });
  expect(
    await page.evaluate((id) => window.chernovik.openNote(id), trashId),
  ).toMatchObject({ ok: false, error: { code: 'NOTE_NOT_FOUND' } });

  await page
    .getByRole('treeitem', { name: 'Заметки, 3 заметки' })
    .locator('.navigation-row-label')
    .click();
  await expect(page.getByRole('option', { name: /Бета/u })).toBeVisible();
  await expect
    .poll(() => {
      const settings = JSON.parse(
        readFileSync(join(profile, 'settings.json'), 'utf8'),
      ) as { navigation?: { selected?: unknown } };
      return settings.navigation?.selected;
    })
    .toBe('all');
  await currentApp.close();
  currentApp = undefined;
  currentApp = await launchApp(profile);
  const restartedPage = await currentApp.firstWindow();
  await expect(
    restartedPage.getByRole('option', { name: /Бета/u }),
  ).toBeVisible();
  await expect(
    restartedPage.locator('.note-list-option').first(),
  ).toHaveAttribute('data-note-id', alphaId);
  const startupListView = await restartedPage.evaluate(
    () => window.chernovik.initialListView,
  );
  expect(startupListView).toEqual({ sort: 'title' });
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
  const databasePath = join(profile, 'library', 'chernovik.db');
  currentApp = await launchApp(profile);
  const page = await currentApp.firstWindow();
  const batchSize = 100;
  const noteCount = 10_000;
  let appendNoteId: string | undefined;
  let appendDoc: ReturnType<typeof createNoteDoc> | undefined;
  const pinnedNoteIds: string[] = [];
  const editorBenchmarkNoteIds: string[] = [];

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
      if (noteIndex < 3) {
        editorBenchmarkNoteIds.push(id);
      }
      const content = [
        `# Benchmark note ${noteIndex}`,
        `chernovik-benchmark-token entry ${noteIndex}`,
        ...(noteIndex < 3 ? ['editorbenchmarkneedle'] : []),
        ...(noteIndex === 2
          ? ['`#bench/group-02`']
          : [`#bench/group-${String(noteIndex % 100).padStart(2, '0')}`]),
        ...(noteIndex % 100 === 0 ? ['- [ ] benchmark task'] : []),
        ...(noteIndex % 100 === 0 ? ['rarebenchmarktoken'] : []),
        ...(noteIndex === 0 ? ['x'.repeat(130_000)] : []),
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
    throw new Error('The benchmark did not retain its 130,000-character note.');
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
  const searchQueryPlan = explainSearchQueryPlan(databasePath);
  expect(
    searchQueryPlan.some((detail) => detail.includes('VIRTUAL TABLE')),
  ).toBe(true);
  console.info(`SEARCH_QUERY_PLAN=${JSON.stringify(searchQueryPlan)}`);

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

  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.note-list-option').first()).toHaveAttribute(
    'aria-setsize',
    String(noteCount),
  );

  await page.keyboard.press('Control+f');
  const benchmarkSearch = page.getByRole('searchbox', { name: 'Поиск' });
  await page.evaluate(() => {
    if (!document.querySelector<HTMLInputElement>('[aria-label="Поиск"]')) {
      throw new Error('The search field is missing.');
    }
    globalThis.__chernovikSearchInputLatencies = [];
    globalThis.__chernovikSearchResponseLatencies = [];
    window.__chernovikSearchResponseReceived = () => {
      const responseAt = performance.now();
      const waitForRender = (): void => {
        const list = document.querySelector('.note-listbox');
        if (list?.getAttribute('aria-busy') === 'false') {
          globalThis.__chernovikSearchResponseLatencies?.push(
            performance.now() - responseAt,
          );
        } else {
          requestAnimationFrame(waitForRender);
        }
      };
      requestAnimationFrame(waitForRender);
    };
    document.addEventListener(
      'input',
      (event) => {
        if (
          !(event.target instanceof HTMLInputElement) ||
          event.target.getAttribute('aria-label') !== 'Поиск'
        ) {
          return;
        }
        const started = performance.now();
        queueMicrotask(() => {
          globalThis.__chernovikSearchInputLatencies?.push(
            performance.now() - started,
          );
        });
      },
      { capture: true },
    );
  });
  const waitForSearchCycle = async (): Promise<void> => {
    const previousCount = await page.evaluate(
      () => globalThis.__chernovikSearchResponseLatencies?.length ?? 0,
    );
    await page.waitForFunction(
      (count) =>
        (globalThis.__chernovikSearchResponseLatencies?.length ?? 0) > count,
      previousCount,
    );
  };
  await benchmarkSearch.fill('editorbenchmarkneedle');
  await waitForSearchCycle();
  await expect(page.getByText('Найдено: 3')).toBeVisible();
  const largeNoteId = editorBenchmarkNoteIds[0];
  if (!largeNoteId) {
    throw new Error('The 130,000-character note was not indexed.');
  }
  await page.evaluate((targetId) => {
    globalThis.__chernovikEditorOpenTimings = [];
    globalThis.__chernovikEditorOpenObservers = [];
    globalThis.__chernovikEditorOpenClickListener = (event) => {
      if (!(event.target instanceof Element)) {
        return;
      }
      const row = event.target.closest<HTMLElement>('.note-list-option');
      const noteTitle = row
        ?.querySelector('.note-list-title')
        ?.textContent?.trim();
      const editorPanel = document.querySelector('.editor-panel');
      if (!noteTitle || row?.dataset.noteId !== targetId || !editorPanel) {
        return;
      }
      const started = performance.now();
      const observer = new MutationObserver(() => {
        const editor = editorPanel.querySelector('.cm-content');
        if (
          editor?.textContent?.includes(noteTitle) &&
          editor.querySelector('.cm-chernovik-search-highlight')
        ) {
          globalThis.__chernovikEditorOpenTimings?.push(
            performance.now() - started,
          );
          observer.disconnect();
        }
      });
      globalThis.__chernovikEditorOpenObservers?.push(observer);
      observer.observe(editorPanel, {
        attributes: true,
        attributeFilter: ['class'],
        childList: true,
        subtree: true,
      });
    };
    document.addEventListener(
      'click',
      globalThis.__chernovikEditorOpenClickListener,
      true,
    );
  }, largeNoteId);
  for (let sample = 0; sample < 3; sample += 1) {
    await page.locator(`[data-note-id="${largeNoteId}"]`).click();
    await expect(page.locator('.cm-content')).toContainText('Benchmark note 0');
    await expect(
      page.locator('.cm-chernovik-search-highlight').first(),
    ).toBeVisible();
    const otherNoteId = editorBenchmarkNoteIds[sample + 1];
    if (otherNoteId) {
      await page.locator(`[data-note-id="${otherNoteId}"]`).click();
      await expect(page.locator('.cm-content')).toContainText(
        `Benchmark note ${sample + 1}`,
      );
    }
  }
  const editorOpenTimings = await page.evaluate(() => {
    if (globalThis.__chernovikEditorOpenClickListener) {
      document.removeEventListener(
        'click',
        globalThis.__chernovikEditorOpenClickListener,
        true,
      );
    }
    globalThis.__chernovikEditorOpenObservers?.forEach((observer) =>
      observer.disconnect(),
    );
    return globalThis.__chernovikEditorOpenTimings ?? [];
  });
  expect(editorOpenTimings).toHaveLength(3);
  const editorSearchP95Ms = percentile(editorOpenTimings, 0.95);
  console.info(
    `EDITOR_SEARCH_OPEN_BENCHMARK=${JSON.stringify({
      noteCharacters: getText(longNoteDoc).length,
      samples: editorOpenTimings.length,
      p95Ms: editorSearchP95Ms,
    })}`,
  );
  if (editorSearchP95Ms > 200) {
    console.warn(
      `Editor search-open P95 exceeded 200 ms: ${editorSearchP95Ms}`,
    );
  }

  const lastCharacterToResults: number[] = [];
  const inputHandlerTimings: number[] = [];
  const responseRenderTimings: number[] = [];
  for (let sample = 0; sample < 3; sample += 1) {
    await benchmarkSearch.fill('rarebenchmarktoke');
    await waitForSearchCycle();
    await expect(page.getByText('Найдено: 100')).toBeVisible();
    const startedAt = await page.evaluate(() => performance.now());
    await benchmarkSearch.press('n');
    await waitForSearchCycle();
    await expect(page.getByText('Найдено: 100')).toBeVisible();
    lastCharacterToResults.push(
      await page.evaluate((started) => performance.now() - started, startedAt),
    );
    const latencySamples = await page.evaluate(() => ({
      input: globalThis.__chernovikSearchInputLatencies ?? [],
      response: globalThis.__chernovikSearchResponseLatencies ?? [],
    }));
    const inputLatency = latencySamples.input.at(-1);
    const responseLatency = latencySamples.response.at(-1);
    if (inputLatency === undefined || responseLatency === undefined) {
      throw new Error(
        `Search timing instrumentation missed a sample (input: ${latencySamples.input.length}, response: ${latencySamples.response.length}).`,
      );
    }
    inputHandlerTimings.push(inputLatency);
    responseRenderTimings.push(responseLatency);
  }
  const uiSearchBenchmark = {
    noteCount,
    sampleCount: lastCharacterToResults.length,
    lastCharacterToResultsP95Ms: percentile(lastCharacterToResults, 0.95),
    responseRenderP95Ms: percentile(responseRenderTimings, 0.95),
    inputHandlerP95Ms: percentile(inputHandlerTimings, 0.95),
  };
  console.info(
    `DESKTOP_SEARCH_UI_BENCHMARK=${JSON.stringify(uiSearchBenchmark)}`,
  );
  if (uiSearchBenchmark.lastCharacterToResultsP95Ms > 250) {
    console.warn(
      `Last-character search P95 exceeded 250 ms: ${uiSearchBenchmark.lastCharacterToResultsP95Ms}`,
    );
  }
  if (uiSearchBenchmark.responseRenderP95Ms > 50) {
    console.warn(
      `Search response/render P95 exceeded 50 ms: ${uiSearchBenchmark.responseRenderP95Ms}`,
    );
  }
  if (uiSearchBenchmark.inputHandlerP95Ms > 16) {
    console.warn(
      `Search input-handler P95 exceeded 16 ms: ${uiSearchBenchmark.inputHandlerP95Ms}`,
    );
  }
  await benchmarkSearch.press('Escape');
  await benchmarkSearch.press('Escape');

  const listSwitches: number[] = [];
  for (let sample = 0; sample < 50; sample += 1) {
    const toPinned = sample % 2 === 0;
    listSwitches.push(
      await measureListViewSwitch(
        page,
        toPinned
          ? '[data-navigation-id="fixed:pinned"] .navigation-row-label'
          : '[data-navigation-id="notes"] .navigation-row-label',
        toPinned ? 100 : noteCount,
      ),
    );
    expect(await page.locator('.note-list-option').count()).toBeLessThanOrEqual(
      60,
    );
  }
  const listSwitchP95Ms = percentile(listSwitches, 0.95);
  console.info(
    `NOTE_LIST_RENDER_BENCHMARK=${JSON.stringify({
      noteCount,
      sampleCount: listSwitches.length,
      firstPageP95Ms: listSwitchP95Ms,
    })}`,
  );

  await loadAllNoteListPages(page, noteCount, 100);
  await page.locator('.note-listbox').evaluate((element) => {
    element.scrollTop = 0;
    element.dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  const firstPinnedPage = await page.evaluate(() =>
    window.chernovik.listNotes({
      filter: 'all',
      sort: 'updated',
      limit: 100,
    }),
  );
  if (!firstPinnedPage.ok) {
    throw new Error(firstPinnedPage.error.message);
  }
  const pinBenchmarkId = firstPinnedPage.data.notes.find(
    (note) => note.isPinned,
  )?.id;
  if (!pinBenchmarkId) {
    throw new Error('No pinned note was available for the list benchmark.');
  }
  const pinTimings = await page.evaluate(async (id) => {
    const row = document.querySelector<HTMLElement>(`[data-note-id="${id}"]`);
    if (!row) {
      throw new Error('The benchmark note is not in the rendered window.');
    }
    const timings: number[] = [];
    for (let sample = 0; sample < 50; sample += 1) {
      const previousPosition = row.getAttribute('aria-posinset');
      if (previousPosition === null) {
        throw new Error('The benchmark note has no ARIA position.');
      }
      const pinned = row.querySelector('.note-list-pinned') !== null;
      const actionLabel = pinned ? 'Открепить' : 'Закрепить';
      const menuAnchor =
        row.parentElement?.querySelector<HTMLElement>('.note-context-menu');
      const menuTrigger = menuAnchor?.querySelector<HTMLButtonElement>(
        'button[aria-haspopup="menu"]',
      );
      const menu = menuAnchor?.querySelector<HTMLElement>('[role="menu"]');
      if (!menuTrigger || !menu) {
        throw new Error('The benchmark note action menu was not found.');
      }
      const startedAt = performance.now();
      const positionChanged = new Promise<void>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (row.getAttribute('aria-posinset') !== previousPosition) {
            observer.disconnect();
            window.clearTimeout(timeout);
            resolve();
          }
        });
        const timeout = window.setTimeout(() => {
          observer.disconnect();
          reject(new Error('Pin action did not reorder the list row.'));
        }, 10_000);
        observer.observe(row, {
          attributes: true,
          attributeFilter: ['aria-posinset'],
        });
      });
      menuTrigger.click();
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      });
      if (menuTrigger.getAttribute('aria-expanded') !== 'true') {
        throw new Error('The benchmark note action menu did not open.');
      }
      const action = Array.from(
        menu.querySelectorAll<HTMLElement>('[role="menuitem"]'),
      ).find((item) => item.textContent?.trim() === actionLabel);
      if (!action) {
        throw new Error(`The list action was not found: ${actionLabel}`);
      }
      action.click();
      await positionChanged;
      timings.push(performance.now() - startedAt);
      if (document.querySelectorAll('.note-list-option').length > 60) {
        throw new Error('The virtualized list rendered more than 60 rows.');
      }
    }
    return timings;
  }, pinBenchmarkId);
  const pinActionP95Ms = percentile(pinTimings, 0.95);
  console.info(
    `NOTE_LIST_ACTION_BENCHMARK=${JSON.stringify({
      noteCount,
      sampleCount: pinTimings.length,
      pinActionP95Ms,
    })}`,
  );

  const appendUpdates: Uint8Array[] = [];
  const longNoteText = longNoteDoc.getText('content');
  for (let sample = 0; sample < 100; sample += 1) {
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
      for (let sample = 0; sample < 100; sample += 1) {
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
    sampleCount: 100,
    listMedianMs: percentile(timings.list, 0.5),
    listP95Ms: percentile(timings.list, 0.95),
    commonSearchMedianMs: percentile(timings.commonSearch, 0.5),
    commonSearchP95Ms: percentile(timings.commonSearch, 0.95),
    commonSearchP99Ms: percentile(timings.commonSearch, 0.99),
    rareSearchMedianMs: percentile(timings.rareSearch, 0.5),
    rareSearchP95Ms: percentile(timings.rareSearch, 0.95),
    rareSearchP99Ms: percentile(timings.rareSearch, 0.99),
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
  expect(summary.longNoteCharacters).toBeGreaterThanOrEqual(130_000);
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
  const probeTrashed = await resumedPage.evaluate(
    (id) => window.chernovik.trashNote(id),
    probeId,
  );
  if (!probeTrashed.ok) {
    throw new Error(probeTrashed.error.message);
  }
  const probeDeleted = await resumedPage.evaluate(
    (id) => window.chernovik.deleteNoteForever(id),
    probeId,
  );
  if (!probeDeleted.ok || !probeDeleted.data.deleted) {
    throw new Error(
      probeDeleted.ok
        ? 'The backfill probe note was not deleted.'
        : probeDeleted.error.message,
    );
  }

  const largeNoteState = await resumedPage.evaluate(
    (id) => window.chernovik.openNote(id),
    appendNote,
  );
  if (!largeNoteState.ok) {
    throw new Error(largeNoteState.error.message);
  }
  const largeNoteDoc = createNoteDoc(appendNote, '');
  applyUpdate(largeNoteDoc, largeNoteState.data.state);
  const largeNoteText = largeNoteDoc.getText('content');
  const largeNoteStateVector = encodeStateVector(largeNoteDoc);
  const benchmarkContent = createLargeNote(largeNoteSeed);
  expect(benchmarkContent.length).toBe(largeNoteCharacterCount);
  largeNoteText.delete(0, largeNoteText.length);
  largeNoteText.insert(0, benchmarkContent);
  const largeNoteUpdate = encodeDiff(largeNoteDoc, largeNoteStateVector);
  largeNoteDoc.destroy();
  const largeNoteAppendResult = await resumedPage.evaluate(
    ({ id, update }) => window.chernovik.appendNoteUpdate(id, update),
    { id: appendNote, update: largeNoteUpdate },
  );
  if (!largeNoteAppendResult.ok) {
    throw new Error(largeNoteAppendResult.error.message);
  }

  await resumedPage.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    resumedPage.locator('.note-list-option').first(),
  ).toHaveAttribute('aria-setsize', String(noteCount));
  const editorTargets = await resumedPage.evaluate(async (largeId) => {
    let cursor: DesktopNoteCursor | undefined;
    let offset = 0;
    while (true) {
      const result = await window.chernovik.listNotes({
        filter: 'all',
        sort: 'updated',
        limit: 200,
        ...(cursor ? { cursor } : {}),
      });
      if (!result.ok) {
        throw new Error(result.error.message);
      }
      const targetIndex = result.data.notes.findIndex(
        (note) => note.id === largeId,
      );
      if (targetIndex >= 0) {
        const other =
          result.data.notes[targetIndex + 1] ??
          result.data.notes[targetIndex - 1];
        if (!other) {
          throw new Error(
            'The 10,000-note editor benchmark has no neighboring note.',
          );
        }
        return { position: offset + targetIndex, other };
      }
      if (!result.data.nextCursor) {
        break;
      }
      offset += result.data.notes.length;
      cursor = result.data.nextCursor;
    }
    throw new Error('The large editor benchmark note was not in the list.');
  }, appendNote);
  const otherEditorTarget = editorTargets.other;
  await loadAllNoteListPages(resumedPage, noteCount, 100);
  await resumedPage.locator('.note-listbox').evaluate(
    (element, { position, rowHeight }) => {
      element.scrollTop = position * rowHeight;
      element.dispatchEvent(new Event('scroll', { bubbles: true }));
    },
    { position: editorTargets.position, rowHeight: noteListRowHeight },
  );
  const largeNoteRow = resumedPage.locator(`[data-note-id="${appendNote}"]`);
  const otherNoteRow = resumedPage.locator(
    `[data-note-id="${otherEditorTarget.id}"]`,
  );
  await expect(largeNoteRow).toBeVisible();
  await expect(otherNoteRow).toBeVisible();

  const editor = resumedPage.locator('.cm-content');
  const largeNoteTitle = `Benchmark ${largeNoteSeed}`;
  const otherNoteTitle = otherEditorTarget.title ?? 'Benchmark note';
  const warmupOpenCount = 3;
  for (let sample = 0; sample < warmupOpenCount; sample += 1) {
    await measureEditorOpen(
      resumedPage,
      `[data-note-id="${otherEditorTarget.id}"]`,
      otherNoteTitle,
    );
    await measureEditorOpen(
      resumedPage,
      `[data-note-id="${appendNote}"]`,
      largeNoteTitle,
    );
  }

  await measureEditorOpen(
    resumedPage,
    `[data-note-id="${otherEditorTarget.id}"]`,
    otherNoteTitle,
  );
  const openCpuProfile = await profileRendererActivity(resumedPage, () =>
    measureEditorOpen(
      resumedPage,
      `[data-note-id="${appendNote}"]`,
      largeNoteTitle,
    ),
  );
  const openSamples: number[] = [];
  for (let sample = 0; sample < 30; sample += 1) {
    await measureEditorOpen(
      resumedPage,
      `[data-note-id="${otherEditorTarget.id}"]`,
      otherNoteTitle,
    );
    openSamples.push(
      await measureEditorOpen(
        resumedPage,
        `[data-note-id="${appendNote}"]`,
        largeNoteTitle,
      ),
    );
  }
  const largeNoteOpenSummary = summarizeSamples(openSamples);

  await editor.focus();
  await resumedPage.keyboard.press('Control+End');
  const inputCpuProfile = await profileRendererActivity(
    resumedPage,
    async (client) => {
      for (let sample = 0; sample < 25; sample += 1) {
        await client.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'x',
          code: 'KeyX',
          text: 'x',
          unmodifiedText: 'x',
        });
        await client.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'x',
          code: 'KeyX',
        });
      }
      for (let sample = 0; sample < 25; sample += 1) {
        await client.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Backspace',
          code: 'Backspace',
        });
        await client.send('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Backspace',
          code: 'Backspace',
        });
      }
      await waitForNextFrame(resumedPage);
    },
  );
  const warmupInputCount = 5;
  for (let sample = 0; sample < warmupInputCount; sample += 1) {
    await resumedPage.keyboard.press('x');
  }
  for (let sample = 0; sample < warmupInputCount; sample += 1) {
    await resumedPage.keyboard.press('Backspace');
  }
  await waitForNextFrame(resumedPage);
  await resumedPage.evaluate(() => {
    const browserWindow = window as Window & {
      __chernovikAppShellRenderCount?: number;
    };
    browserWindow.__chernovikAppShellRenderCount = 0;
  });
  await installInputFrameRecorder(resumedPage);
  const inputGroupCount = 20;
  await measureInputGroup(
    resumedPage,
    'document-start',
    async () => {
      await editor.focus();
      await resumedPage.keyboard.press('Control+Home');
    },
    inputGroupCount,
  );
  await measureInputGroup(
    resumedPage,
    'document-middle',
    async () => {
      const scroller = resumedPage.locator('.cm-scroller');
      await scroller.evaluate((element) => {
        element.scrollTop = Math.floor(
          (element.scrollHeight - element.clientHeight) / 2,
        );
      });
      const lines = resumedPage.locator('.cm-line');
      const lineCount = await lines.count();
      await lines
        .nth(Math.floor(lineCount / 2))
        .click({ position: { x: 100, y: 10 } });
    },
    inputGroupCount,
  );
  await measureInputGroup(
    resumedPage,
    'document-end',
    async () => {
      await editor.focus();
      await resumedPage.keyboard.press('Control+End');
    },
    inputGroupCount,
  );
  await measureInputGroup(
    resumedPage,
    'heading-highlight',
    async () => {
      await editor.focus();
      await resumedPage.keyboard.press('Control+Home');
      await resumedPage.keyboard.press('ArrowRight');
      await resumedPage.keyboard.press('ArrowRight');
    },
    inputGroupCount,
  );
  await measureInputGroup(
    resumedPage,
    'wiki-link-highlight',
    async () => {
      await editor.focus();
      await resumedPage.keyboard.press('Control+Home');
      await resumedPage.keyboard.press('ArrowDown');
      await resumedPage.keyboard.press('ArrowDown');
      await resumedPage.keyboard.press('End');
      await resumedPage.keyboard.press('ArrowLeft');
      await resumedPage.keyboard.press('ArrowLeft');
    },
    inputGroupCount,
  );
  await measureInputGroup(
    resumedPage,
    'list-highlight',
    async () => {
      await editor.focus();
      await resumedPage.keyboard.press('Control+Home');
      for (let line = 0; line < 4; line += 1) {
        await resumedPage.keyboard.press('ArrowDown');
      }
      await resumedPage.keyboard.press('End');
    },
    inputGroupCount,
  );
  const inputSamples = await readInputFrameSamples(resumedPage);
  const appShellRenderCount = await resumedPage.evaluate(() => {
    const browserWindow = window as Window & {
      __chernovikAppShellRenderCount?: number;
    };
    return browserWindow.__chernovikAppShellRenderCount ?? null;
  });
  if (appShellRenderCount === null) {
    throw new Error('The AppShell render profiler was not installed.');
  }
  expect(appShellRenderCount).toBeLessThanOrEqual(inputGroupCount);
  const inputSummary = summarizeSamples(
    inputSamples.map((sample) => sample.durationMs),
  );
  const inputGroupSummaries = Object.fromEntries(
    [...new Set(inputSamples.map((sample) => sample.group))].map((group) => [
      group,
      summarizeSamples(
        inputSamples
          .filter((sample) => sample.group === group)
          .map((sample) => sample.durationMs),
      ),
    ]),
  );
  expect(inputSamples).toHaveLength(inputGroupCount * 6);
  await editor.focus();
  await resumedPage.keyboard.press('Control+Home');
  const cursorMove = await measureCursorMovement(resumedPage, inputGroupCount);
  const scrollFrames = await measureEditorScrollFrames(resumedPage);
  console.info(
    `DESKTOP_EDITOR_BENCHMARK=${JSON.stringify({
      noteCount,
      documentCharacters: benchmarkContent.length,
      openWarmupCount: warmupOpenCount,
      openSampleCount: openSamples.length,
      open: largeNoteOpenSummary,
      inputWarmupCount: warmupInputCount,
      inputSampleCount: inputSamples.length,
      input: inputSummary,
      inputGroups: inputGroupSummaries,
      cursorMove,
      appShellRenderCount,
      scrollFrames,
      cpuProfiles: { open: openCpuProfile, input: inputCpuProfile },
    })}`,
  );

  const inputFlushStartedAt = performance.now();
  await measureEditorOpen(
    resumedPage,
    `[data-note-id="${otherEditorTarget.id}"]`,
    otherNoteTitle,
  );
  const inputFlushDurationMs = performance.now() - inputFlushStartedAt;
  const savedLargeNoteState = await resumedPage.evaluate(
    (id) => window.chernovik.openNote(id),
    appendNote,
  );
  if (!savedLargeNoteState.ok) {
    throw new Error(savedLargeNoteState.error.message);
  }
  const savedLargeNoteDoc = createNoteDoc(appendNote, '');
  applyUpdate(savedLargeNoteDoc, savedLargeNoteState.data.state);
  expect(getText(savedLargeNoteDoc)).toHaveLength(
    benchmarkContent.length + inputSamples.length,
  );
  savedLargeNoteDoc.destroy();
  console.info(
    `EDITOR_INPUT_FLUSH={"sampleCount":${inputSamples.length},"durationMs":${inputFlushDurationMs.toFixed(1)}}`,
  );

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

  expectBenchmarkWithinTolerance(
    'last-character search to results p95',
    uiSearchBenchmark.lastCharacterToResultsP95Ms,
    250,
  );
  expectBenchmarkWithinTolerance(
    'search response and render p95',
    uiSearchBenchmark.responseRenderP95Ms,
    50,
  );
  expectBenchmarkWithinTolerance(
    'search input handler p95',
    uiSearchBenchmark.inputHandlerP95Ms,
    16,
  );
  expectBenchmarkWithinTolerance(
    'note list first-page render p95',
    listSwitchP95Ms,
    150,
  );
  expectBenchmarkWithinTolerance(
    'pin action with 10,000 loaded rows p95',
    pinActionP95Ms,
    200,
  );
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
  expectBenchmarkWithinTolerance('editor search-open', editorSearchP95Ms, 200);
  expectBenchmarkWithinTolerance(
    'open 130,000-character note in 10,000-note library p95',
    largeNoteOpenSummary.p95,
    200,
  );
  expectBenchmarkWithinTolerance(
    'input on 130,000-character note p50',
    inputSummary.p50,
    16,
  );
  expectBenchmarkWithinTolerance(
    'input on 130,000-character note p95',
    inputSummary.p95,
    20,
  );
  expectBenchmarkWithinTolerance(
    'cursor movement on 130,000-character note p95',
    cursorMove.p95,
    16,
  );
  expect(scrollFrames.framesOver33Ms).toBe(0);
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

test('keeps editor controls usable when navigation auto-hides at a narrow viewport', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  const initialLayout = await page.evaluate(() => window.chernovik.getLayout());
  if (!initialLayout.ok) {
    throw new Error(initialLayout.error.message);
  }

  await page.setViewportSize({ width: 800, height: 600 });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(800);
  const autoHiddenVisibility = {
    navigationVisible: false,
    listVisible: true,
  };
  await expectPanelControls(page, autoHiddenVisibility);
  await expectSavedPanelLayout(page, {
    ...initialLayout.data.layout,
    navigationVisible: true,
    listVisible: true,
  });

  await getPanelControl(page, 'navigationVisible', false).click();
  await expectPanelControls(page, autoHiddenVisibility);
  await expectSavedPanelLayout(page, {
    ...initialLayout.data.layout,
    navigationVisible: false,
    listVisible: true,
  });
  await getPanelControl(page, 'navigationVisible', false).click();
  await expectPanelControls(page, autoHiddenVisibility);
  await expectSavedPanelLayout(page, {
    ...initialLayout.data.layout,
    navigationVisible: true,
    listVisible: true,
  });

  await getPanelControl(page, 'listVisible', true).click();
  await expectPanelControls(page, {
    navigationVisible: true,
    listVisible: false,
  });
  await getPanelControl(page, 'listVisible', false).click();
  await expectPanelControls(page, autoHiddenVisibility);
  await page.keyboard.press('Control+Alt+b');
  await expectPanelControls(page, {
    navigationVisible: true,
    listVisible: false,
  });
  await page.keyboard.press('Control+Alt+b');
  await expectPanelControls(page, autoHiddenVisibility);
  await expectSavedPanelLayout(page, {
    ...initialLayout.data.layout,
    navigationVisible: true,
    listVisible: true,
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1280);
  await expectPanelControls(page, {
    navigationVisible: true,
    listVisible: true,
  });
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

  await expect(separator).toHaveAttribute('aria-valuenow', '252');
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.chernovik.getLayout());
      return state.ok ? state.data.layout.navigationWidth : null;
    })
    .toBe(252);

  await currentApp.close();
  currentApp = await launchApp(profile);
  await expect(
    (await currentApp.firstWindow()).getByRole('separator', {
      name: 'Изменить ширину панели навигации',
    }),
  ).toHaveAttribute('aria-valuenow', '252');
});

test('Ctrl+B toggles navigation once while search has focus', async () => {
  currentApp = await launchApp(createProfile());
  const page = await currentApp.firstWindow();
  await page.getByRole('button', { name: 'Поиск', exact: true }).click();
  await expect(page.getByRole('searchbox', { name: 'Поиск' })).toBeFocused();
  await page.keyboard.press('Control+b');
  await expect(
    page.getByRole('button', { name: 'Показать панель навигации' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+Alt+b');
  await expect(
    page.getByRole('button', { name: 'Показать список заметок' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+k');
  await expect(
    page.getByRole('region', { name: 'Список заметок' }),
  ).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Поиск' })).toBeFocused();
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

async function launchApp(
  userDataPath: string,
  environment: Record<string, string> = {},
): Promise<ElectronApplication> {
  return _electron.launch({
    executablePath: electronBinary,
    args: [
      ...electronPlatformArguments(),
      appRoot,
      `--chernovik-user-data-dir=${userDataPath}`,
    ],
    cwd: appRoot,
    env: { ...getElectronEnvironment(), ...environment },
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

async function getSelectedTitleContrast(page: Page): Promise<{
  backgroundColor: string;
  rowClassName: string;
  titleText: string;
  fontWeight: string;
  foregroundColor: string;
  ratio: number;
}> {
  return page
    .locator('.note-list-option.is-selected .note-list-title')
    .evaluate((title) => {
      const row = title.closest<HTMLElement>('.note-list-option');
      if (!row) {
        throw new Error('The selected note title has no list row.');
      }

      const parseColor = (value: string): [number, number, number] => {
        const values = value.match(/[\d.]+/gu)?.map(Number);
        if (!values || values.length < 3) {
          throw new Error(`Unsupported computed color: ${value}`);
        }
        return [values[0]!, values[1]!, values[2]!];
      };
      const luminance = (color: [number, number, number]): number => {
        const channels = color.map((value) => value / 255);
        const linear = channels.map((value) =>
          value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
      };
      const foreground = luminance(parseColor(getComputedStyle(title).color));
      const background = luminance(
        parseColor(getComputedStyle(row).backgroundColor),
      );
      const ratio =
        (Math.max(foreground, background) + 0.05) /
        (Math.min(foreground, background) + 0.05);
      return {
        backgroundColor: getComputedStyle(row).backgroundColor,
        rowClassName: row.className,
        titleText: title.textContent ?? '',
        fontWeight: getComputedStyle(title).fontWeight,
        foregroundColor: getComputedStyle(title).color,
        ratio,
      };
    });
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

function summarizeSamples(samples: number[]): {
  p50: number;
  p95: number;
  p99: number;
} {
  return {
    p50: percentile(samples, 0.5),
    p95: percentile(samples, 0.95),
    p99: percentile(samples, 0.99),
  };
}

async function measureEditorOpen(
  page: Page,
  rowSelector: string,
  expectedText: string,
): Promise<number> {
  return page.evaluate(
    ({ selector, text }) =>
      new Promise<number>((resolve, reject) => {
        const row = document.querySelector<HTMLElement>(selector);
        const editor = document.querySelector<HTMLElement>('.editor-document');
        if (!row || !editor) {
          reject(new Error('The note row or editor was not rendered.'));
          return;
        }

        const startedAt = performance.now();
        let finished = false;
        const finish = (): void => {
          if (finished) {
            return;
          }
          const content = editor.querySelector<HTMLElement>('.cm-content');
          if (
            !content ||
            content.getAttribute('contenteditable') !== 'true' ||
            !content.textContent?.includes(text)
          ) {
            return;
          }
          finished = true;
          observer.disconnect();
          window.clearTimeout(timeout);
          requestAnimationFrame(() => resolve(performance.now() - startedAt));
        };
        const observer = new MutationObserver(finish);
        observer.observe(editor, {
          attributes: true,
          characterData: true,
          childList: true,
          subtree: true,
        });
        const timeout = window.setTimeout(() => {
          observer.disconnect();
          reject(new Error(`The editor did not open note "${text}".`));
        }, 10_000);
        row.click();
        finish();
      }),
    { selector: rowSelector, text: expectedText },
  );
}

interface CpuProfileNode {
  id: number;
  callFrame: {
    functionName: string;
    url: string;
  };
}

interface CpuProfile {
  nodes: CpuProfileNode[];
  samples: number[];
  timeDeltas: number[];
}

interface CpuProfileSummary {
  sampledMs: number;
  sampleCount: number;
  idlePercent: number;
  topFunctions: Array<{
    functionName: string;
    source: string;
    sharePercent: number;
  }>;
  areas: Array<{ name: string; sharePercent: number }>;
}

async function profileRendererActivity(
  page: Page,
  activity: (client: CDPSession) => Promise<unknown>,
): Promise<CpuProfileSummary> {
  const client: CDPSession = await page.context().newCDPSession(page);
  let profile: CpuProfile | undefined;
  try {
    await client.send('Profiler.enable');
    await client.send('Profiler.setSamplingInterval', { interval: 1_000 });
    await client.send('Profiler.start');
    await activity(client);
    const result = (await client.send('Profiler.stop')) as {
      profile: CpuProfile;
    };
    profile = result.profile;
  } finally {
    await client.send('Profiler.disable');
    await client.detach();
  }
  if (!profile) {
    throw new Error('The renderer CPU profile was not captured.');
  }
  return summarizeCpuProfile(profile);
}

function summarizeCpuProfile(profile: CpuProfile): CpuProfileSummary {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const functionTimes = new Map<
    string,
    { functionName: string; source: string; durationMs: number }
  >();
  const areaTimes = new Map<string, number>();
  let sampledMs = 0;
  let idleMs = 0;

  profile.samples.forEach((nodeId, index) => {
    const node = nodes.get(nodeId);
    const durationMs = (profile.timeDeltas[index] ?? 0) / 1_000;
    if (!node || durationMs <= 0) {
      return;
    }
    sampledMs += durationMs;
    const functionName = node.callFrame.functionName || '(anonymous)';
    if (functionName === '(idle)') {
      idleMs += durationMs;
      return;
    }
    const source = node.callFrame.url.split('/').slice(-2).join('/');
    const key = `${source}:${functionName}`;
    const existing = functionTimes.get(key);
    functionTimes.set(key, {
      functionName,
      source,
      durationMs: (existing?.durationMs ?? 0) + durationMs,
    });
    const area = categorizeCpuProfileNode(node);
    areaTimes.set(area, (areaTimes.get(area) ?? 0) + durationMs);
  });

  const activeMs = sampledMs - idleMs;
  const sharePercent = (durationMs: number): number =>
    activeMs === 0 ? 0 : Math.round((durationMs / activeMs) * 1_000) / 10;
  return {
    sampledMs: Math.round(sampledMs * 100) / 100,
    sampleCount: profile.samples.length,
    idlePercent:
      sampledMs === 0 ? 0 : Math.round((idleMs / sampledMs) * 1_000) / 10,
    topFunctions: [...functionTimes.values()]
      .filter(
        ({ functionName }) =>
          functionName !== '(program)' &&
          functionName !== '(garbage collector)',
      )
      .sort((left, right) => right.durationMs - left.durationMs)
      .slice(0, 5)
      .map(({ functionName, source, durationMs }) => ({
        functionName,
        source,
        sharePercent: sharePercent(durationMs),
      })),
    areas: [...areaTimes.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 5)
      .map(([name, durationMs]) => ({
        name,
        sharePercent: sharePercent(durationMs),
      })),
  };
}

function categorizeCpuProfileNode(node: CpuProfileNode): string {
  const functionName = node.callFrame.functionName.toLowerCase();
  const url = node.callFrame.url.toLowerCase();
  const source = `${url} ${functionName}`;
  if (functionName === '(program)') {
    return 'V8 runtime/unattributed';
  }
  if (functionName === '(garbage collector)') {
    return 'Garbage collection';
  }
  if (source.includes('decoration') || source.includes('semantic')) {
    return 'semanticDecorationPlugin';
  }
  if (
    source.includes('lezer') ||
    source.includes('parsecontext') ||
    functionName.includes('parse') ||
    functionName.includes('nextchild') ||
    functionName.includes('finishleaf')
  ) {
    return 'Lezer parsing';
  }
  if (
    source.includes('y-codemirror') ||
    functionName.includes('ysync') ||
    functionName.includes('relativeposition')
  ) {
    return 'y-codemirror.next';
  }
  if (source.includes('undomanager')) {
    return 'Y.UndoManager';
  }
  if (source.includes('@codemirror/view') || functionName.includes('measure')) {
    return 'CodeMirror measurement/layout';
  }
  if (
    source.includes('react-dom') ||
    functionName.includes('app') ||
    functionName.includes('panel')
  ) {
    return 'React App/panels';
  }
  if (
    functionName.includes('notes:appendupdate') ||
    functionName.includes('appendnoteupdate')
  ) {
    return 'IPC appendUpdate';
  }
  return 'Other';
}

async function installInputFrameRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Sample = { group: string; durationMs: number };
    type Recorder = {
      group: string;
      samples: Sample[];
      listener: (event: KeyboardEvent) => void;
    };
    const browserWindow = window as Window & {
      __chernovikInputRecorder?: Recorder;
    };
    const recorder: Recorder = {
      group: '',
      samples: [],
      listener: () => undefined,
    };
    recorder.listener = (event) => {
      const target = event.target;
      if (
        event.key !== 'x' ||
        !(target instanceof HTMLElement) ||
        !target.closest('.cm-content')
      ) {
        return;
      }
      const startedAt = performance.now();
      const group = recorder.group;
      requestAnimationFrame(() => {
        recorder.samples.push({
          group,
          durationMs: performance.now() - startedAt,
        });
      });
    };
    browserWindow.__chernovikInputRecorder = recorder;
    document.addEventListener('keydown', recorder.listener, true);
  });
}

async function measureInputGroup(
  page: Page,
  group: string,
  prepare: () => Promise<void>,
  sampleCount: number,
): Promise<void> {
  await prepare();
  await page.evaluate((nextGroup) => {
    const browserWindow = window as Window & {
      __chernovikInputRecorder?: { group: string };
    };
    const recorder = browserWindow.__chernovikInputRecorder;
    if (!recorder) {
      throw new Error('The input frame recorder is not installed.');
    }
    recorder.group = nextGroup;
  }, group);
  for (let sample = 0; sample < sampleCount; sample += 1) {
    await page.keyboard.press('x');
    await waitForNextFrame(page);
  }
}

async function readInputFrameSamples(
  page: Page,
): Promise<Array<{ group: string; durationMs: number }>> {
  return page.evaluate(() => {
    type Recorder = {
      samples: Array<{ group: string; durationMs: number }>;
      listener: (event: KeyboardEvent) => void;
    };
    const browserWindow = window as Window & {
      __chernovikInputRecorder?: Recorder;
    };
    const recorder = browserWindow.__chernovikInputRecorder;
    if (!recorder) {
      throw new Error('The input frame recorder was not found.');
    }
    document.removeEventListener('keydown', recorder.listener, true);
    delete browserWindow.__chernovikInputRecorder;
    return recorder.samples;
  });
}

async function measureCursorMovement(
  page: Page,
  sampleCount: number,
): Promise<{ p50: number; p95: number; p99: number }> {
  await page.evaluate(() => {
    type CursorRecorder = {
      samples: number[];
      listener: (event: KeyboardEvent) => void;
    };
    const browserWindow = window as Window & {
      __chernovikCursorRecorder?: CursorRecorder;
    };
    const recorder: CursorRecorder = { samples: [], listener: () => undefined };
    recorder.listener = (event) => {
      if (
        event.key !== 'ArrowDown' ||
        !(event.target instanceof HTMLElement) ||
        !event.target.closest('.cm-content')
      ) {
        return;
      }
      const startedAt = performance.now();
      requestAnimationFrame(() => {
        recorder.samples.push(performance.now() - startedAt);
      });
    };
    browserWindow.__chernovikCursorRecorder = recorder;
    document.addEventListener('keydown', recorder.listener, true);
  });
  for (let sample = 0; sample < sampleCount; sample += 1) {
    await page.keyboard.press('ArrowDown');
    await waitForNextFrame(page);
  }
  const samples = await page.evaluate(() => {
    type CursorRecorder = {
      samples: number[];
      listener: (event: KeyboardEvent) => void;
    };
    const browserWindow = window as Window & {
      __chernovikCursorRecorder?: CursorRecorder;
    };
    const recorder = browserWindow.__chernovikCursorRecorder;
    if (!recorder) {
      throw new Error('The cursor-movement recorder was not installed.');
    }
    document.removeEventListener('keydown', recorder.listener, true);
    delete browserWindow.__chernovikCursorRecorder;
    return recorder.samples;
  });
  expect(samples).toHaveLength(sampleCount);
  return summarizeSamples(samples);
}

async function waitForNextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
}

async function measureEditorScrollFrames(page: Page): Promise<{
  frameCount: number;
  framesOver16Ms: number;
  framesOver33Ms: number;
  p95Ms: number;
}> {
  const frames = await page.evaluate(async () => {
    const scroller = document.querySelector<HTMLElement>('.cm-scroller');
    if (!scroller) {
      throw new Error('The editor scroller was not rendered.');
    }
    const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const durations: number[] = [];
    let previous = performance.now();
    for (let frame = 0; frame < 60; frame += 1) {
      scroller.scrollTop = frame % 2 === 0 ? maximum : 0;
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      const now = performance.now();
      durations.push(now - previous);
      previous = now;
    }
    return durations;
  });
  return {
    frameCount: frames.length,
    framesOver16Ms: frames.filter((duration) => duration > 16).length,
    framesOver33Ms: frames.filter((duration) => duration > 33).length,
    p95Ms: percentile(frames, 0.95),
  };
}

function explainSearchQueryPlan(databasePath: string): string[] {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  database.exec('PRAGMA busy_timeout = 5000');
  try {
    return database
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT n.id, n.title, n.title_key, n.excerpt, n.created_at,
                n.updated_at, n.is_pinned, n.is_favorite, n.is_archived,
                n.trashed_at,
                snippet(notes_fts, -1, char(2), char(3), '…', 18) AS snippet
         FROM notes_fts
         JOIN notes AS n ON n.fts_id = notes_fts.rowid
         WHERE notes_fts MATCH ?
         ORDER BY rank, n.fts_id DESC
         LIMIT ?`,
      )
      .all('"rarebenchmarktoken"', 200)
      .flatMap((row) => (typeof row.detail === 'string' ? [row.detail] : []));
  } finally {
    database.close();
  }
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
  await expect(page.getByText('Здесь пока нет заметок')).toBeVisible();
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
  const theme = label === 'Тёмная' ? 'dark' : 'light';
  await expect
    .poll(() => getPanelColors(page))
    .toEqual({
      navigation: toRgb(tokens.color['bg-navigation'][theme]),
      list: toRgb(tokens.color['bg-list'][theme]),
      editor: toRgb(tokens.color['bg-editor'][theme]),
    });
}

async function waitForSelectedTitleTransition(page: Page): Promise<void> {
  await page.locator('.note-list-option.is-selected').evaluate(async (row) => {
    await Promise.all(
      row
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished),
    );
  });
}

async function getCanvasColor(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

async function getPanelColors(page: Page): Promise<{
  navigation: string;
  list: string;
  editor: string;
}> {
  return page.evaluate(() => {
    const navigation = document.querySelector('.navigation-panel');
    const list = document.querySelector('.notes-list-panel');
    const editor = document.querySelector('.editor-panel');
    if (!navigation || !list || !editor) {
      throw new Error('All three workspace panels must be visible.');
    }
    return {
      navigation: getComputedStyle(navigation).backgroundColor,
      list: getComputedStyle(list).backgroundColor,
      editor: getComputedStyle(editor).backgroundColor,
    };
  });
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
