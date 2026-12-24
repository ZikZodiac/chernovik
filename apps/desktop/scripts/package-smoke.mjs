import { spawn, spawnSync } from 'node:child_process';
import console from 'node:console';
import { createRequire } from 'node:module';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { createConnection, createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const executableRelativePath = process.env.PACKAGED_APP_EXECUTABLE;
if (!executableRelativePath) {
  throw new Error(
    'Set PACKAGED_APP_EXECUTABLE to the packaged executable path.',
  );
}

const executablePath = resolve(appRoot, executableRelativePath);
if (!statSync(executablePath, { throwIfNoEntry: false })?.isFile()) {
  throw new Error(`Packaged executable does not exist: ${executablePath}`);
}

const appDirectory = dirname(executablePath);
const appAsarPath = join(appDirectory, 'resources', 'app.asar');
const archiveEntries = listAsarEntries(appAsarPath);
const appSourceMaps = archiveEntries.filter(
  (entry) => entry.startsWith('out/') && entry.endsWith('.map'),
);
const appSourceDirectories = archiveEntries.filter(
  (entry) =>
    !entry.startsWith('node_modules/') &&
    ['src', 'test', 'e2e'].includes(entry.split('/')[0] ?? ''),
);
const devDependencyPackages = [
  'electron-builder',
  'electron-vite',
  '@playwright',
  '@testing-library',
  '@chernovik/tokens',
];
const packagedDevDependencies = archiveEntries.filter((entry) =>
  devDependencyPackages.some((dependency) =>
    entry.startsWith(`node_modules/${dependency}/`),
  ),
);

assertEmpty(appSourceMaps, 'Application source maps');
assertEmpty(appSourceDirectories, 'Application source directories');
assertEmpty(packagedDevDependencies, 'Development dependencies');
assertNoE2eWriteHook(appAsarPath, archiveEntries);

const topLevelEntries = [
  ...new Set(
    archiveEntries
      .map((entry) => entry.split('/')[0])
      .filter((entry) => entry !== ''),
  ),
].sort();
console.log(`PACKAGED_APP_DIRECTORY_BYTES=${directorySize(appDirectory)}`);
console.log(`PACKAGED_APP_ASAR_BYTES=${statSync(appAsarPath).size}`);
console.log(`PACKAGED_APP_ASAR_TOP_LEVEL=${topLevelEntries.join(',')}`);

await verifyPackagedApp([]);
await verifyRunAsNodeFuse();
await verifyInspectFuse();

async function verifyPackagedApp(extraArguments) {
  const profileDirectory = createProfileDirectory();
  const app = startApp(extraArguments, profileDirectory);
  try {
    await waitForWindowAndSettings(app, profileDirectory);
    console.log('PACKAGED_APP_WINDOW_TITLE=Черновик');
    console.log(
      'PACKAGED_APP_USER_DATA=settings.json,window-state.json,library/chernovik.db',
    );
  } finally {
    try {
      await stopApp(app, profileDirectory);
    } finally {
      rmSync(profileDirectory, { recursive: true, force: true });
    }
  }
}

async function verifyRunAsNodeFuse() {
  const profileDirectory = createProfileDirectory();
  const app = startApp(['-e', 'process.exit(42)'], profileDirectory, {
    ELECTRON_RUN_AS_NODE: '1',
  });
  try {
    await waitForWindowAndSettings(app, profileDirectory);
    console.log('FUSE_RUN_AS_NODE=blocked; packaged application window opened');
  } finally {
    try {
      await stopApp(app, profileDirectory);
    } finally {
      rmSync(profileDirectory, { recursive: true, force: true });
    }
  }
}

async function verifyInspectFuse() {
  const profileDirectory = createProfileDirectory();
  const inspectPort = await findAvailablePort();
  const app = startApp([`--inspect=${inspectPort}`], profileDirectory);
  try {
    await waitForWindowAndSettings(app, profileDirectory);
    if (await isPortOpen(inspectPort)) {
      throw new Error(`Node inspector opened port ${inspectPort}.`);
    }
    console.log(`FUSE_NODE_INSPECT=blocked; port ${inspectPort} is closed`);
  } finally {
    try {
      await stopApp(app, profileDirectory);
    } finally {
      rmSync(profileDirectory, { recursive: true, force: true });
    }
  }
}

function createProfileDirectory() {
  return mkdtempSync(join(tmpdir(), 'chernovik-package-smoke-'));
}

function startApp(extraArguments, profileDirectory, extraEnvironment = {}) {
  const environment = { ...process.env, NODE_ENV: 'production' };
  delete environment.NODE_OPTIONS;
  delete environment.ELECTRON_RUN_AS_NODE;
  Object.assign(environment, extraEnvironment);

  const argumentsList = [
    ...(process.platform === 'linux' ? ['--ozone-platform=x11'] : []),
    `--chernovik-user-data-dir=${profileDirectory}`,
    ...extraArguments,
  ];
  const child = spawn(executablePath, argumentsList, {
    cwd: appDirectory,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const appendOutput = (chunk) => {
    output = `${output}${chunk}`.slice(-20_000);
  };
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', appendOutput);
  child.stderr.on('data', appendOutput);
  child.on('error', (error) => appendOutput(error.message));

  const closed = new Promise((resolveClosed) => {
    child.once('close', (code, signal) => resolveClosed({ code, signal }));
  });
  return {
    child,
    closed,
    get output() {
      return output;
    },
  };
}

async function waitForWindowAndSettings(app, profileDirectory) {
  const deadline = Date.now() + 30_000;
  const settingsPath = join(profileDirectory, 'settings.json');
  const windowStatePath = join(profileDirectory, 'window-state.json');
  const databasePath = join(profileDirectory, 'library', 'chernovik.db');
  while (Date.now() < deadline) {
    if (app.child.exitCode !== null || app.child.signalCode !== null) {
      const result = await app.closed;
      const runAsNodeFailure =
        result.code === 42
          ? 'ELECTRON_RUN_AS_NODE executed the Node script.'
          : '';
      throw new Error(
        `Packaged app exited before opening its window (code=${result.code}, signal=${result.signal}). ${runAsNodeFailure}\n${app.output}`,
      );
    }

    if (
      hasWindowWithTitle() &&
      exists(settingsPath) &&
      exists(windowStatePath) &&
      exists(databasePath) &&
      readFileSync(databasePath).subarray(0, 16).toString() ===
        'SQLite format 3\u0000'
    ) {
      return;
    }
    await delay(500);
  }

  throw new Error(
    `Timed out waiting for the Черновик window and settings files.\n${app.output}`,
  );
}

function hasWindowWithTitle() {
  if (process.platform === 'linux') {
    const result = spawnSync(
      'xdotool',
      ['search', '--onlyvisible', '--name', '^Черновик$'],
      { encoding: 'utf8' },
    );
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0 && result.status !== 1) {
      throw new Error(`xdotool failed: ${result.stderr}`);
    }
    return result.status === 0 && result.stdout.trim().length > 0;
  }

  if (process.platform === 'win32') {
    const result = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "$process = Get-Process -Name 'chernovik' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq $env:CHERNOVIK_WINDOW_TITLE } | Select-Object -First 1; if ($process) { $process.Id }",
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, CHERNOVIK_WINDOW_TITLE: 'Черновик' },
      },
    );
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0) {
      throw new Error(`PowerShell window lookup failed: ${result.stderr}`);
    }
    return result.stdout.trim().length > 0;
  }

  throw new Error(`Unsupported smoke-test platform: ${process.platform}`);
}

function exists(filePath) {
  try {
    statSync(filePath);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

async function stopApp(app, profileDirectory) {
  if (process.platform === 'win32') {
    stopWindowsProcesses(profileDirectory);
  } else if (app.child.exitCode === null && app.child.signalCode === null) {
    app.child.kill('SIGTERM');
  }

  await waitForClose(app, profileDirectory, 5_000);
  await waitForProfileProcesses(profileDirectory);
}

async function waitForClose(app, profileDirectory, timeout) {
  if (app.child.exitCode !== null || app.child.signalCode !== null) {
    return;
  }
  await Promise.race([app.closed, delay(timeout)]);
  if (app.child.exitCode !== null || app.child.signalCode !== null) {
    return;
  }

  if (process.platform === 'win32') {
    stopWindowsProcesses(profileDirectory);
  } else if (app.child.pid !== undefined) {
    process.kill(app.child.pid, 'SIGKILL');
  }
  await Promise.race([app.closed, delay(5_000)]);
}

async function waitForProfileProcesses(profileDirectory) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const processIds = findProfileProcessIds(profileDirectory);
    if (processIds.length === 0) {
      return;
    }
    stopProfileProcesses(profileDirectory, processIds);
    await delay(250);
  }

  const remaining = findProfileProcessIds(profileDirectory);
  if (remaining.length > 0) {
    stopProfileProcesses(profileDirectory, remaining, true);
    await delay(500);
  }
  const stillRunning = findProfileProcessIds(profileDirectory);
  if (stillRunning.length > 0) {
    throw new Error(
      `Packaged app left child processes running: ${stillRunning.join(', ')}`,
    );
  }
}

function findProfileProcessIds(profileDirectory) {
  if (process.platform === 'win32') {
    const result = runPowerShell(
      '$profile = $env:CHERNOVIK_PROFILE_DIR; Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($profile) } | ForEach-Object { $_.ProcessId }',
      profileDirectory,
    );
    return result
      .split(/\s+/)
      .filter(Boolean)
      .map((processId) => Number(processId));
  }

  const result = spawnSync('ps', ['-eo', 'pid=,args='], {
    encoding: 'utf8',
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Process lookup failed: ${result.stderr}`);
  }
  return result.stdout.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    return match?.[2]?.includes(profileDirectory) ? [Number(match[1])] : [];
  });
}

function stopProfileProcesses(profileDirectory, processIds, force = false) {
  if (process.platform === 'win32') {
    stopWindowsProcesses(profileDirectory);
    return;
  }
  for (const processId of processIds) {
    try {
      process.kill(processId, force ? 'SIGKILL' : 'SIGTERM');
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ESRCH'
      )) {
        throw error;
      }
    }
  }
}

function stopWindowsProcesses(profileDirectory) {
  runPowerShell(
    '$profile = $env:CHERNOVIK_PROFILE_DIR; Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($profile) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
    profileDirectory,
  );
}

function runPowerShell(command, profileDirectory) {
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', command],
    {
      encoding: 'utf8',
      env: { ...process.env, CHERNOVIK_PROFILE_DIR: profileDirectory },
    },
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`PowerShell process operation failed: ${result.stderr}`);
  }
  return result.stdout;
}

async function findAvailablePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Could not allocate a local TCP port for the fuse check.');
  }
  await new Promise((resolveClose, rejectClose) => {
    server.close((error) => {
      if (error) {
        rejectClose(error);
      } else {
        resolveClose();
      }
    });
  });
  return address.port;
}

function isPortOpen(port) {
  return new Promise((resolvePort) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const finish = (isOpen) => {
      socket.destroy();
      resolvePort(isOpen);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(1_000, () => finish(false));
  });
}

function listAsarEntries(archivePath) {
  const localRequire = createRequire(import.meta.url);
  const builderRequire = createRequire(
    localRequire.resolve('electron-builder'),
  );
  const appBuilderRequire = createRequire(
    builderRequire.resolve('app-builder-lib'),
  );
  const asar = appBuilderRequire('@electron/asar');
  return asar
    .listPackage(archivePath)
    .map((entry) => entry.replace(/\\/g, '/').replace(/^\/+/, ''));
}

function assertEmpty(values, description) {
  if (values.length > 0) {
    throw new Error(`${description} found in app.asar: ${values.join(', ')}`);
  }
}

function assertNoE2eWriteHook(archivePath, entries) {
  const localRequire = createRequire(import.meta.url);
  const builderRequire = createRequire(
    localRequire.resolve('electron-builder'),
  );
  const appBuilderRequire = createRequire(
    builderRequire.resolve('app-builder-lib'),
  );
  const asar = appBuilderRequire('@electron/asar');
  const hookNames = [
    '__e2e:configure-writes',
    '__e2e:get-write-count',
    'testConfigureWrites',
    'testGetWriteCount',
  ];
  const extractedPath = mkdtempSync(join(tmpdir(), 'chernovik-asar-smoke-'));
  try {
    asar.extractAll(archivePath, extractedPath);
    const bundledCode = entries
      .filter((entry) => entry.startsWith('out/') && entry.endsWith('.js'))
      .map((entry) => readFileSync(join(extractedPath, entry), 'utf8'));
    const hooksFound = hookNames.filter((hookName) =>
      bundledCode.some((source) => source.includes(hookName)),
    );
    if (hooksFound.length > 0) {
      throw new Error(
        `End-to-end write hooks found in app.asar: ${hooksFound.join(', ')}`,
      );
    }
    console.log('PACKAGED_E2E_WRITE_HOOK=absent');
  } finally {
    rmSync(extractedPath, { recursive: true, force: true });
  }
}

function directorySize(directory) {
  return readdirSync(directory, { withFileTypes: true }).reduce(
    (size, entry) => {
      const entryPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        return size + directorySize(entryPath);
      }
      return entry.isFile() ? size + statSync(entryPath).size : size;
    },
    0,
  );
}
