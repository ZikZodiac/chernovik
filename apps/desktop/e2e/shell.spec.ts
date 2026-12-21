import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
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
const screenshotsDirectory = resolve(appRoot, '../../docs/stages/3/screens');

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

test('launches securely, switches themes, and stays offline', async () => {
  currentApp = await launchApp(createProfile());
  await installRequestAudit(currentApp);
  const page = await currentApp.firstWindow();

  await expect(page.getByRole('heading', { name: 'Черновик' })).toBeVisible();
  await expect(page.locator('.app-version')).toContainText(/Electron \d/);
  expect(await page.title()).toBe('Черновик');
  const electronNodeVersion = await currentApp.evaluate(
    () => process.versions.node,
  );
  expect(electronNodeVersion.split('.')[0]).toBe('24');
  await expectSecurePreferences(currentApp);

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
  });
  expect(await getCanvasColor(page)).toBe(
    toRgb(tokens.color['bg-canvas'].light),
  );

  await setTheme(page, 'Тёмная');
  await page.screenshot({
    path: join(screenshotsDirectory, 'desktop-dark.png'),
    fullPage: true,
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
  });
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

async function installRequestAudit(
  electronApp: ElectronApplication,
): Promise<void> {
  mkdirSync(screenshotsDirectory, { recursive: true });
  await electronApp.evaluate(({ session }) => {
    globalThis.__chernovikExternalRequests = [];
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      const isAppRequest = details.url.startsWith('app://');
      if (!isAppRequest) {
        globalThis.__chernovikExternalRequests?.push(details.url);
      }
      callback({ cancel: !isAppRequest });
    });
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
