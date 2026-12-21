import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const require = createRequire(resolve(process.cwd(), 'package.json'));
const { chromium } = require('@playwright/test');
const execFileAsync = promisify(execFile);

const packageName = 'app.chernovik.notes.debug.bench';
const activityName = `${packageName}/app.chernovik.notes.MainActivity`;
const outputDirectory = dirname(fileURLToPath(import.meta.url));
const delaysMs = [0, 50, 100, 200, 500];
const repeatsPerDelay = 30;
const testTextLength = 1000;

async function adb(...args) {
  const { stdout } = await execFileAsync('adb', args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trimEnd();
}

function makeSyntheticText(length) {
  const lineText =
    'synthetic persistence trial 0123456789 abcdefghijklmnopqrstuvwxyz';
  let text = '';
  while (text.length < length) {
    const remaining = length - text.length;
    const lineLength = Math.min(79, remaining);
    text += lineText
      .repeat(Math.ceil(lineLength / lineText.length))
      .slice(0, lineLength);
    if (text.length < length) text += '\n';
  }
  return text;
}

function checksum(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

async function connectToWebView() {
  const psOutput = await adb('shell', 'ps', '-A');
  const appLine = psOutput
    .split(/\r?\n/)
    .find((line) => line.includes(packageName));
  const appPid = appLine?.match(/^\S+\s+(\d+)\s+\S+/)?.[1];
  if (!appPid) throw new Error('Bench application process is not running');

  const sockets = await adb('shell', 'cat', '/proc/net/unix');
  const socketName = `@webview_devtools_remote_${appPid}`;
  if (!sockets.includes(socketName))
    throw new Error('Bench WebView DevTools socket not found');
  const forwards = await adb('forward', '--list');
  if (forwards.split(/\r?\n/).some((line) => line.includes('tcp:9222'))) {
    await adb('forward', '--remove', 'tcp:9222');
  }
  await adb(
    'forward',
    'tcp:9222',
    `localabstract:webview_devtools_remote_${appPid}`,
  );

  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error('CDP returned no WebView page');
  await page.waitForSelector('.cm-content', { timeout: 15_000 });
  return { browser, page };
}

async function launchCleanApp() {
  await adb('shell', 'am', 'force-stop', packageName);
  await adb('shell', 'pm', 'clear', packageName);
  await adb('shell', 'am', 'start', '-n', activityName);
  let lastError;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      return await connectToWebView();
    } catch (error) {
      lastError = error;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
  }
  throw new Error('Bench WebView did not become available through CDP', {
    cause: lastError,
  });
}

async function waitForSelfTest() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const output = await adb(
      'logcat',
      '-d',
      '-v',
      'raw',
      '-s',
      'ChernovikSelfTest:I',
      '*:S',
    );
    const json = output
      .split(/\r?\n/)
      .find((entry) => entry.trim().startsWith('{'));
    if (json) {
      const result = JSON.parse(json);
      if (result.status !== 'passed')
        throw new Error(`Self-test failed: ${JSON.stringify(result)}`);
      return result;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  throw new Error('Timed out waiting for the native self-test result');
}

async function tapTextWhenVisible(label) {
  const hierarchyPath = '/sdcard/chernovik-window.xml';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await adb('shell', 'uiautomator', 'dump', hierarchyPath);
    const hierarchy = await adb('exec-out', 'cat', hierarchyPath);
    await adb('shell', 'rm', '-f', hierarchyPath);
    const node = [
      ...hierarchy.matchAll(
        /text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g,
      ),
    ].find((match) => match[1] === label);
    if (node) {
      const x = Math.round((Number(node[2]) + Number(node[4])) / 2);
      const y = Math.round((Number(node[3]) + Number(node[5])) / 2);
      await adb('shell', 'input', 'tap', String(x), String(y));
      return;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  throw new Error(`Timed out waiting for the "${label}" control`);
}

async function runTrial(delayMs, repeat, expectedText, expectedHash) {
  const { browser, page } = await launchCleanApp();
  const cdp = await page.context().newCDPSession(page);
  await page.locator('.cm-content').click();
  await cdp.send('Input.insertText', { text: expectedText });
  const lastInputAck = performance.now();
  await new Promise((resolvePromise) =>
    setTimeout(
      resolvePromise,
      Math.max(0, lastInputAck + delayMs - performance.now()),
    ),
  );
  const killRequestedAt = performance.now();
  await adb('shell', 'am', 'force-stop', packageName);
  const killCommandDurationMs = performance.now() - killRequestedAt;
  if (browser.isConnected()) await browser.close();

  await adb('logcat', '-c');
  await adb('shell', 'am', 'start', '-n', activityName);
  await tapTextWhenVisible('Диагностика');
  await tapTextWhenVisible('Самотест');
  const report = await waitForSelfTest();
  const document = report.userDocument;
  const observedLength = document.textLengthBefore;
  const observedHash = document.hashBefore;
  const lostCharacters = Math.max(0, testTextLength - observedLength);
  const row = {
    delayMs,
    repeat,
    expectedLength: testTextLength,
    expectedHash,
    observedLength,
    observedHash,
    lostCharacters,
    hashMatches: observedHash === expectedHash,
    lastInputToKillCommandMs: Math.round(killRequestedAt - lastInputAck),
    killCommandDurationMs: Math.round(killCommandDurationMs),
    selfTestStatus: report.status,
  };
  console.log(
    `delay=${delayMs}ms repeat=${repeat} lost=${lostCharacters} ` +
      `hashMatch=${row.hashMatches} killCall=${row.killCommandDurationMs}ms`,
  );
  await adb('shell', 'am', 'force-stop', packageName);
  return row;
}

await mkdir(outputDirectory, { recursive: true });
const expectedText = makeSyntheticText(testTextLength);
const expectedHash = checksum(expectedText);
const csvPath = resolve(outputDirectory, 'force-stop-trials.csv');
const header = [
  'delay_ms',
  'repeat',
  'expected_length',
  'expected_hash',
  'observed_length',
  'observed_hash',
  'lost_characters',
  'hash_matches',
  'last_input_to_kill_command_ms',
  'kill_command_duration_ms',
  'self_test_status',
].join(',');
await writeFile(csvPath, `${header}\n`, 'utf8');

const results = [];
for (const delayMs of delaysMs) {
  for (let repeat = 1; repeat <= repeatsPerDelay; repeat += 1) {
    const result = await runTrial(delayMs, repeat, expectedText, expectedHash);
    results.push(result);
    await appendFile(
      csvPath,
      `${[
        result.delayMs,
        result.repeat,
        result.expectedLength,
        result.expectedHash,
        result.observedLength,
        result.observedHash,
        result.lostCharacters,
        result.hashMatches,
        result.lastInputToKillCommandMs,
        result.killCommandDurationMs,
        result.selfTestStatus,
      ].join(',')}\n`,
      'utf8',
    );
  }
}

function median(values) {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2
    ? ordered[middle]
    : ((ordered[middle - 1] ?? 0) + (ordered[middle] ?? 0)) / 2;
}

const summary = delaysMs.map((delayMs) => {
  const losses = results
    .filter((result) => result.delayMs === delayMs)
    .map((result) => result.lostCharacters);
  return {
    delayMs,
    repeats: losses.length,
    minLostCharacters: Math.min(...losses),
    medianLostCharacters: median(losses),
    maxLostCharacters: Math.max(...losses),
    hashMismatchCount: results.filter(
      (result) => result.delayMs === delayMs && !result.hashMatches,
    ).length,
  };
});

const summaryCsv = [
  'delay_ms,repeats,min_lost_characters,median_lost_characters,max_lost_characters,hash_mismatch_count',
  ...summary.map((row) =>
    [
      row.delayMs,
      row.repeats,
      row.minLostCharacters,
      row.medianLostCharacters,
      row.maxLostCharacters,
      row.hashMismatchCount,
    ].join(','),
  ),
].join('\n');
await writeFile(
  resolve(outputDirectory, 'force-stop-summary.csv'),
  `${summaryCsv}\n`,
  'utf8',
);
await writeFile(
  resolve(outputDirectory, 'force-stop-summary.json'),
  `${JSON.stringify(summary, null, 2)}\n`,
  'utf8',
);
