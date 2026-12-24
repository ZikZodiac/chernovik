import { resolve, join } from 'node:path';

import {
  app,
  BrowserWindow,
  dialog,
  nativeTheme,
  protocol,
  screen,
  session,
} from 'electron';
import { tokens } from '@chernovik/tokens/tokens';

import {
  effectiveThemeSchema,
  type EffectiveTheme,
  type WindowBounds,
} from '../shared/ipc.js';
import { strings } from '../shared/strings.js';
import {
  emitThemeChanged,
  registerIpcHandlers,
  requestRendererFlush,
} from './ipc-handlers.js';
import { installApplicationMenu } from './menu.js';
import { appOrigin, registerAppProtocol } from './protocol.js';
import { SettingsStore } from './settings-store.js';
import {
  createStorageWorkerClient,
  type StorageWorkerClient,
} from './storage-worker-client.js';
import {
  restoreWindowState,
  minimumWindowSize,
  WindowStateStore,
  type WindowDisplay,
} from './window-state.js';
import { decideClose, type FlushResult } from './safe-close.js';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false,
    },
  },
]);

const development = process.env.NODE_ENV === 'development';
const rendererUrl = process.env.ELECTRON_RENDERER_URL;
const userDataArgument = process.argv.find((argument) =>
  argument.startsWith('--chernovik-user-data-dir='),
);
if (userDataArgument) {
  app.setPath(
    'userData',
    resolve(userDataArgument.slice('--chernovik-user-data-dir='.length)),
  );
}

let mainWindow: BrowserWindow | null = null;
let windowStateStore: WindowStateStore | null = null;
let settingsStore: SettingsStore | null = null;
let storageWorker: StorageWorkerClient | null = null;
let flushWindowState: (() => void) | null = null;
let effectiveTheme: EffectiveTheme = 'light';
let allowAppQuit = false;
let allowWindowClose = false;
let closeFlowStarted = false;
let shutdownFlowStarted = false;
let rendererFailureDialogOpen = false;
let storageShutdownPromise: Promise<void> | null = null;

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      return;
    }
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(startApplication)
    .catch((error: unknown) => {
      console.error('Desktop application failed to start.', error);
      app.quit();
    });

  app.on('before-quit', (event) => {
    flushWindowState?.();
    if (allowAppQuit || !storageWorker) {
      return;
    }
    event.preventDefault();
    if (shutdownFlowStarted) {
      return;
    }
    shutdownFlowStarted = true;
    const window = mainWindow;
    void (
      window && !window.isDestroyed()
        ? runWindowCloseFlow(window, true)
        : closeStorageWorkerAndQuit()
    ).finally(() => {
      shutdownFlowStarted = false;
    });
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

async function startApplication(): Promise<void> {
  app.setName(strings.appTitle);
  const settings = new SettingsStore(app.getPath('userData'));
  settingsStore = settings;
  windowStateStore = new WindowStateStore(app.getPath('userData'));
  const storageClient = createStorageWorkerClient(
    join(app.getPath('userData'), 'library', 'chernovik.db'),
  );
  storageWorker = storageClient;
  await storageClient.start();
  nativeTheme.themeSource = settings.get().theme;
  effectiveTheme = getEffectiveTheme();

  registerIpcHandlers(
    settings,
    windowStateStore,
    (theme) => {
      nativeTheme.themeSource = theme;
      publishThemeIfChanged();
    },
    storageClient,
  );

  nativeTheme.on('updated', publishThemeIfChanged);
  installApplicationMenu(development);
  configurePermissionPolicy();
  configureRequestPolicy();

  if (!development) {
    registerAppProtocol(join(app.getAppPath(), 'out', 'renderer'));
  } else if (!rendererUrl) {
    throw new Error('The Electron Vite development server URL is unavailable.');
  }

  createMainWindow();
}

function createMainWindow(): void {
  const settings = settingsStore;
  const store = windowStateStore;
  if (!settings) {
    throw new Error('Settings storage is not initialized.');
  }
  if (!store) {
    throw new Error('Window state storage is not initialized.');
  }

  const displays: WindowDisplay[] = screen.getAllDisplays().map((display) => ({
    id: display.id,
    workArea: display.workArea,
  }));
  const initialState = restoreWindowState(
    store.read(),
    displays,
    screen.getPrimaryDisplay().id,
  );
  const window = new BrowserWindow({
    ...initialState.bounds,
    minWidth: minimumWindowSize.width,
    minHeight: minimumWindowSize.height,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: canvasColor(effectiveTheme),
    title: strings.appTitle,
    webPreferences: {
      preload: join(app.getAppPath(), 'out', 'preload', 'index.cjs'),
      additionalArguments: [
        `--chernovik-initial-theme=${effectiveTheme}`,
        `--chernovik-theme-preference=${nativeTheme.themeSource}`,
        `--chernovik-layout=${Buffer.from(
          JSON.stringify(settings.get().layout),
          'utf8',
        ).toString('base64url')}`,
        `--chernovik-navigation=${Buffer.from(
          JSON.stringify({
            selected: settings.get().navigation.selected,
            notesGroupExpanded: settings.get().navigation.notesGroupExpanded,
          }),
          'utf8',
        ).toString('base64url')}`,
        `--chernovik-list-view=${Buffer.from(
          JSON.stringify(settings.get().listView),
          'utf8',
        ).toString('base64url')}`,
      ],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: development,
    },
  });

  allowWindowClose = false;
  closeFlowStarted = false;
  rendererFailureDialogOpen = false;
  mainWindow = window;
  store.write(initialState);
  const stateWriter = createWindowStateWriter(window, store);
  flushWindowState = stateWriter.flush;
  window.on('move', stateWriter.schedule);
  window.on('resize', stateWriter.schedule);
  window.on('maximize', stateWriter.schedule);
  window.on('unmaximize', stateWriter.schedule);
  window.on('close', (event) => {
    stateWriter.flush();
    if (allowWindowClose) {
      return;
    }
    event.preventDefault();
    void runWindowCloseFlow(window, false);
  });
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null;
      flushWindowState = null;
    }
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url)) {
      event.preventDefault();
    }
  });
  window.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedUrl(url)) {
      event.preventDefault();
    }
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason !== 'clean-exit') {
      void showRendererFailureDialog(window, 'crashed');
    }
  });
  window.webContents.on('unresponsive', () => {
    void showRendererFailureDialog(window, 'unresponsive');
  });
  window.webContents.on('before-input-event', (event, input) => {
    if (
      !development &&
      input.type === 'keyDown' &&
      (input.key === 'F12' ||
        (input.control && input.shift && input.key.toLowerCase() === 'i'))
    ) {
      event.preventDefault();
    }
  });

  window.once('ready-to-show', () => {
    if (initialState.isMaximized) {
      window.maximize();
    }
    window.show();
  });

  if (development && rendererUrl) {
    void window.loadURL(rendererUrl);
  } else {
    void window.loadURL(`${appOrigin}/index.html`);
  }
}

async function runWindowCloseFlow(
  window: BrowserWindow,
  quitRequested: boolean,
): Promise<void> {
  if (closeFlowStarted) {
    return;
  }
  closeFlowStarted = true;
  try {
    while (!window.isDestroyed()) {
      let flush: FlushResult = { success: false, reason: 'busy' };
      if (isRendererAlive(window)) {
        try {
          flush = await requestRendererFlush(window, 3000);
        } catch {
          console.error('Failed to request a renderer note flush.');
        }
      }

      const decision = decideClose({
        flush,
        rendererAlive: isRendererAlive(window),
        closing: false,
        quitRequested,
      });
      if (decision === 'confirm-save-failed') {
        const result = await dialog.showMessageBox(window, {
          type: 'warning',
          title: strings.appTitle,
          message: strings.closeSaveFailedTitle,
          detail: strings.closeSaveFailedDescription,
          buttons: [strings.closeStay, strings.closeWithoutSaving],
          defaultId: 0,
          cancelId: 0,
        });
        if (result.response === 0) {
          return;
        }
        console.warn('User chose to close without saving.');
        closeWindow(window, quitRequested);
        return;
      }
      if (decision === 'confirm-busy') {
        const result = await dialog.showMessageBox(window, {
          type: 'warning',
          title: strings.appTitle,
          message: strings.closeBusyTitle,
          detail: strings.closeBusyDescription,
          buttons: [strings.closeWait, strings.closeWithoutSaving],
          defaultId: 0,
          cancelId: 0,
        });
        if (result.response === 0) {
          await new Promise<void>((resolveDelay) =>
            setTimeout(resolveDelay, 5000),
          );
          continue;
        }
        console.warn('User chose to close without saving.');
        closeWindow(window, quitRequested);
        return;
      }

      closeWindow(window, decision === 'quit');
      return;
    }

    if (quitRequested) {
      await closeStorageWorkerAndQuit();
    }
  } catch {
    console.error('Unable to complete the application close flow.');
  } finally {
    closeFlowStarted = false;
  }
}

function closeWindow(window: BrowserWindow, quitRequested: boolean): void {
  allowWindowClose = true;
  if (!window.isDestroyed()) {
    window.close();
  }
  if (quitRequested) {
    void closeStorageWorkerAndQuit();
  }
}

function closeStorageWorkerAndQuit(): Promise<void> {
  if (storageShutdownPromise) {
    return storageShutdownPromise;
  }
  storageShutdownPromise = (async () => {
    const worker = storageWorker;
    if (worker) {
      let timeoutId: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>((resolveTimeout) => {
        timeoutId = setTimeout(() => {
          console.error('Timed out while closing the note storage worker.');
          resolveTimeout();
        }, 3000);
      });
      timeoutId?.unref();
      try {
        await Promise.race([
          worker.close().catch(() => {
            console.error('Failed to close the note storage worker cleanly.');
          }),
          timeout,
        ]);
      } finally {
        if (timeoutId) {
          clearTimeout(timeoutId);
        }
      }
    }
    allowAppQuit = true;
    app.quit();
  })();
  return storageShutdownPromise;
}

async function showRendererFailureDialog(
  window: BrowserWindow,
  failure: 'crashed' | 'unresponsive',
): Promise<void> {
  if (rendererFailureDialogOpen || window.isDestroyed()) {
    return;
  }
  rendererFailureDialogOpen = true;
  try {
    const crashed = failure === 'crashed';
    const result = await dialog.showMessageBox(window, {
      type: 'warning',
      title: strings.appTitle,
      message: crashed
        ? strings.rendererCrashedTitle
        : strings.rendererUnresponsiveTitle,
      detail: crashed
        ? strings.rendererCrashedDescription
        : strings.rendererUnresponsiveDescription,
      buttons: crashed
        ? [strings.rendererReload, strings.rendererExit]
        : [strings.closeWait, strings.rendererExit],
      defaultId: 0,
      cancelId: 0,
    });
    if (result.response === 1) {
      forceQuitWithoutRenderer(window);
    } else if (crashed && !window.isDestroyed()) {
      window.webContents.reload();
    }
  } catch {
    console.error('Unable to show the renderer failure dialog.');
  } finally {
    rendererFailureDialogOpen = false;
  }
}

function forceQuitWithoutRenderer(window: BrowserWindow): void {
  allowWindowClose = true;
  if (!window.isDestroyed()) {
    window.close();
  }
  void closeStorageWorkerAndQuit();
}

function isRendererAlive(window: BrowserWindow): boolean {
  return (
    !window.isDestroyed() &&
    !window.webContents.isDestroyed() &&
    !window.webContents.isCrashed()
  );
}

function createWindowStateWriter(
  window: BrowserWindow,
  store: WindowStateStore,
): { schedule: () => void; flush: () => void } {
  let writeTimer: NodeJS.Timeout | undefined;

  const write = (): void => {
    if (writeTimer) {
      clearTimeout(writeTimer);
      writeTimer = undefined;
    }
    const bounds = window.isMaximized()
      ? window.getNormalBounds()
      : window.getBounds();
    store.write({
      bounds: normalizeBounds(bounds),
      isMaximized: window.isMaximized(),
      displayId: screen.getDisplayMatching(bounds).id.toString(),
    });
  };

  const schedule = (): void => {
    if (writeTimer) {
      clearTimeout(writeTimer);
    }
    writeTimer = setTimeout(write, 300);
  };

  return { schedule, flush: write };
}

function configurePermissionPolicy(): void {
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => callback(false),
  );
}

function configureRequestPolicy(): void {
  const trustedOrigin =
    development && rendererUrl ? new URL(rendererUrl).origin : appOrigin;
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    let url: URL;
    try {
      url = new URL(details.url);
    } catch {
      callback({ cancel: true });
      return;
    }
    callback({ cancel: !matchesOrigin(url, trustedOrigin) });
  });
}

function isTrustedUrl(value: string): boolean {
  try {
    const trustedOrigin =
      development && rendererUrl ? new URL(rendererUrl).origin : appOrigin;
    return matchesOrigin(new URL(value), trustedOrigin);
  } catch {
    return false;
  }
}

function matchesOrigin(url: URL, origin: string): boolean {
  if (origin === appOrigin) {
    return url.protocol === 'app:' && url.host === 'bundle';
  }
  return url.origin === origin;
}

function publishThemeIfChanged(): void {
  const nextTheme = getEffectiveTheme();
  if (nextTheme === effectiveTheme) {
    return;
  }
  effectiveTheme = nextTheme;
  for (const window of BrowserWindow.getAllWindows()) {
    window.setBackgroundColor(canvasColor(effectiveTheme));
  }
  emitThemeChanged(effectiveTheme);
}

function getEffectiveTheme(): EffectiveTheme {
  const theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return effectiveThemeSchema.parse(theme);
}

function canvasColor(theme: EffectiveTheme): string {
  return tokens.color['bg-canvas'][theme];
}

function normalizeBounds(bounds: Electron.Rectangle): WindowBounds {
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  };
}
