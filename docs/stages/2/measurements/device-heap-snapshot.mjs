import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { createWriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { finished } from 'node:stream/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const require = createRequire(resolve(process.cwd(), 'package.json'));
const { chromium } = require('@playwright/test');
const execFileAsync = promisify(execFile);
const packageName = 'app.chernovik.notes.debug.bench';
const activityName = `${packageName}/app.chernovik.notes.MainActivity`;
const outputDirectory = dirname(fileURLToPath(import.meta.url));
const runDurationMs = 5 * 60 * 1000;
const inputIntervalMs = 200;
const inputChunk = 'paced input chunk xx';
const inputCount = runDurationMs / inputIntervalMs;

async function adb(...args) {
  const { stdout } = await execFileAsync('adb', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout;
}

function makeSyntheticText(length) {
  const lineText =
    'synthetic benchmark text 0123456789 abcdefghijklmnopqrstuvwxyz';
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

async function connectToBench() {
  await adb('shell', 'am', 'force-stop', packageName);
  await adb('shell', 'pm', 'clear', packageName);
  await adb('shell', 'am', 'start', '-n', activityName);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const psOutput = await adb('shell', 'ps', '-A');
    const appPid = psOutput
      .split(/\r?\n/)
      .find((line) => line.includes(packageName))
      ?.match(/^\S+\s+(\d+)\s+\S+/)?.[1];
    if (appPid) {
      const sockets = await adb('shell', 'cat', '/proc/net/unix');
      const socketName = `@webview_devtools_remote_${appPid}`;
      if (sockets.includes(socketName)) {
        await adb('forward', '--remove', 'tcp:9222').catch(() => {});
        await adb(
          'forward',
          'tcp:9222',
          `localabstract:webview_devtools_remote_${appPid}`,
        );
        const response = await fetch('http://127.0.0.1:9222/json');
        if (response.ok) return;
      }
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  throw new Error('Bench WebView did not become available through CDP');
}

async function takeSnapshot(cdp, name) {
  const filePath = resolve(outputDirectory, name);
  const output = createWriteStream(filePath);
  const writeComplete = finished(output);
  const writeChunk = ({ chunk }) => output.write(chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', writeChunk);
  try {
    await cdp.send('HeapProfiler.takeHeapSnapshot', {
      reportProgress: false,
      captureNumericValue: true,
    });
  } finally {
    cdp.off('HeapProfiler.addHeapSnapshotChunk', writeChunk);
    output.end();
    await writeComplete;
  }
  return filePath;
}

await connectToBench();
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
try {
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error('CDP returned no WebView page');
  await page.waitForSelector('.cm-content', { timeout: 15_000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await page.locator('.cm-content').click();
  await cdp.send('Input.insertText', {
    text: makeSyntheticText(20_000),
  });
  await page.waitForTimeout(1500);
  const before = await takeSnapshot(cdp, 'memory-before.heapsnapshot');

  const startedAt = performance.now();
  const inputScheduleLagMs = [];
  const inputErrors = [];
  const inputTasks = Array.from(
    { length: inputCount },
    (_, index) =>
      new Promise((resolvePromise) => {
        setTimeout(
          () => {
            inputScheduleLagMs.push(
              Math.max(
                0,
                performance.now() - startedAt - index * inputIntervalMs,
              ),
            );
            cdp
              .send('Input.insertText', { text: inputChunk })
              .then(resolvePromise)
              .catch((error) => {
                inputErrors.push(error.message);
                resolvePromise();
              });
          },
          Math.max(0, startedAt + index * inputIntervalMs - performance.now()),
        );
      }),
  );
  await Promise.all(inputTasks);
  await page.waitForTimeout(2000);
  const elapsedMs = performance.now() - startedAt;
  const after = await takeSnapshot(cdp, 'memory-after.heapsnapshot');
  await cdp.detach();

  const summary = {
    before,
    after,
    initialDocumentCharacters: 20_000,
    inputChunks: inputCount,
    pacedCharacters: inputCount * inputChunk.length,
    expectedFinalDocumentCharacters: 20_000 + inputCount * inputChunk.length,
    elapsedSeconds: Math.round(elapsedMs / 1000),
    maxInputScheduleLagMs: Math.max(...inputScheduleLagMs),
    inputErrors,
    timestamp: new Date().toISOString(),
  };
  await writeFile(
    resolve(outputDirectory, 'heap-snapshot-summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await browser.close();
}
