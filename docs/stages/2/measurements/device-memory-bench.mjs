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
const runDurationMs = 5 * 60 * 1000;
const warmupMs = 60 * 1000;
const sampleIntervalMs = 15 * 1000;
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

function sleepUntil(targetTime) {
  const delayMs = Math.max(0, targetTime - performance.now());
  return new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs));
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

function findPids(psOutput) {
  const appPids = [];
  const rendererPids = [];
  for (const line of psOutput.split(/\r?\n/)) {
    const match = line.match(/^\S+\s+(\d+)\s+\S+.*$/);
    if (!match) continue;
    const pid = Number(match[1]);
    if (line.includes(packageName)) appPids.push(pid);
    if (line.includes('com.google.android.webview:sandboxed_process'))
      rendererPids.push(pid);
  }
  return { appPids, rendererPids };
}

async function readPss(pid) {
  const output = await adb('shell', 'dumpsys', 'meminfo', String(pid));
  const match =
    output.match(/TOTAL PSS:\s*([\d,]+)/) ??
    output.match(/^\s*TOTAL\s+([\d,]+)/m);
  return match ? Number(match[1].replaceAll(',', '')) : null;
}

async function readMemorySample(cdp, run, elapsedMs) {
  const [psOutput, logOutput, heap, dom] = await Promise.all([
    adb('shell', 'ps', '-A'),
    adb('logcat', '-d'),
    cdp.send('Runtime.getHeapUsage'),
    cdp.send('Memory.getDOMCounters'),
  ]);
  const { appPids, rendererPids } = findPids(psOutput);
  const [appPssValues, rendererPssValues] = await Promise.all([
    Promise.all(appPids.map(readPss)),
    Promise.all(rendererPids.map(readPss)),
  ]);
  const appPss = appPssValues.reduce((total, value) => total + (value ?? 0), 0);
  const rendererPss = rendererPssValues.reduce(
    (total, value) => total + (value ?? 0),
    0,
  );
  const logBytes = Buffer.byteLength(logOutput, 'utf8');

  return {
    run,
    elapsedSeconds: Math.round(elapsedMs / 1000),
    phase: elapsedMs < warmupMs ? 'warmup' : 'measured',
    timestamp: new Date().toISOString(),
    appPssKiB: appPss || '',
    rendererPssKiB: rendererPss || '',
    rendererPids: rendererPids.join(';'),
    heapUsedBytes: heap.usedSize,
    heapTotalBytes: heap.totalSize,
    domDocuments: dom.documents,
    domNodes: dom.nodes,
    domEventListeners: dom.jsEventListeners,
    logLines: logOutput ? logOutput.split(/\r?\n/).filter(Boolean).length : 0,
    logBytes,
  };
}

function csvRow(sample) {
  return [
    sample.run,
    sample.elapsedSeconds,
    sample.phase,
    sample.timestamp,
    sample.appPssKiB,
    sample.rendererPssKiB,
    sample.rendererPids,
    sample.heapUsedBytes,
    sample.heapTotalBytes,
    sample.domDocuments,
    sample.domNodes,
    sample.domEventListeners,
    sample.logLines,
    sample.logBytes,
  ].join(',');
}

function linearSlopePerMinute(samples) {
  const measured = samples.filter(
    (sample) => sample.phase === 'measured' && sample.rendererPssKiB !== '',
  );
  if (measured.length < 2) return null;
  const xs = measured.map((sample) => sample.elapsedSeconds / 60);
  const ys = measured.map((sample) => Number(sample.rendererPssKiB));
  const xMean = xs.reduce((sum, value) => sum + value, 0) / xs.length;
  const yMean = ys.reduce((sum, value) => sum + value, 0) / ys.length;
  const numerator = xs.reduce(
    (sum, value, index) => sum + (value - xMean) * (ys[index] - yMean),
    0,
  );
  const denominator = xs.reduce((sum, value) => sum + (value - xMean) ** 2, 0);
  return denominator ? numerator / denominator : null;
}

async function forwardDevTools() {
  const psOutput = await adb('shell', 'ps', '-A');
  const appLine = psOutput
    .split(/\r?\n/)
    .find((line) => line.includes(packageName));
  const appPid = appLine?.match(/^\S+\s+(\d+)\s+\S+/)?.[1];
  if (!appPid) throw new Error('Bench application process is not running');

  const socketListing = await adb('shell', 'cat', '/proc/net/unix');
  const socketName = `@webview_devtools_remote_${appPid}`;
  if (!socketListing.includes(socketName))
    throw new Error('No WebView DevTools socket found for bench app');
  const forwards = await adb('forward', '--list');
  if (forwards.split(/\r?\n/).some((line) => line.includes('tcp:9222'))) {
    await adb('forward', '--remove', 'tcp:9222');
  }
  await adb(
    'forward',
    'tcp:9222',
    `localabstract:webview_devtools_remote_${appPid}`,
  );
}

async function launchCleanApp() {
  await adb('shell', 'am', 'force-stop', packageName);
  await adb('shell', 'pm', 'clear', packageName);
  await adb('shell', 'am', 'start', '-n', activityName);
  let lastError;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await forwardDevTools();
      const response = await fetch('http://127.0.0.1:9222/json');
      if (response.ok) {
        const targets = await response.json();
        if (targets.some((target) => target.type === 'page')) return;
      }
      lastError = new Error(`DevTools returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  throw new Error('Bench WebView did not become available through CDP', {
    cause: lastError,
  });
}

async function getPage() {
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error('CDP returned no WebView page');
  await page.waitForSelector('.cm-content', { timeout: 15_000 });
  return { browser, page };
}

async function runOnce(run) {
  await launchCleanApp();
  const { browser, page } = await getPage();
  const cdp = await page.context().newCDPSession(page);
  await page.locator('.cm-content').click();
  await cdp.send('Input.insertText', { text: makeSyntheticText(20_000) });
  await page.waitForTimeout(1500);
  await adb('logcat', '-c');

  const csvPath = resolve(outputDirectory, `memory-run-${run}.csv`);
  const header = [
    'run',
    'elapsed_seconds',
    'phase',
    'timestamp',
    'app_pss_kib',
    'renderer_pss_kib',
    'renderer_pids',
    'heap_used_bytes',
    'heap_total_bytes',
    'dom_documents',
    'dom_nodes',
    'dom_event_listeners',
    'log_lines',
    'log_bytes',
  ].join(',');
  await writeFile(csvPath, `${header}\n`, 'utf8');

  const startedAt = performance.now();
  const samples = [];
  const sampleTask = (async () => {
    const sampleCount = runDurationMs / sampleIntervalMs + 1;
    for (let index = 0; index < sampleCount; index += 1) {
      await sleepUntil(startedAt + index * sampleIntervalMs);
      const sample = await readMemorySample(
        cdp,
        run,
        performance.now() - startedAt,
      );
      samples.push(sample);
      await appendFile(csvPath, `${csvRow(sample)}\n`, 'utf8');
      console.log(
        `run=${run} t=${sample.elapsedSeconds}s phase=${sample.phase} ` +
          `rendererPss=${sample.rendererPssKiB}KiB appPss=${sample.appPssKiB}KiB ` +
          `heap=${sample.heapUsedBytes}B nodes=${sample.domNodes}`,
      );
    }
  })();

  const inputErrors = [];
  const inputScheduleLagMs = [];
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
  await Promise.all([sampleTask, Promise.all(inputTasks)]);
  await page.waitForTimeout(2000);

  const summary = {
    run,
    csv: csvPath,
    sampleCount: samples.length,
    inputChunks: inputCount,
    pacedCharacters: inputCount * inputChunk.length,
    expectedFinalDocumentCharacters: 20_000 + inputCount * inputChunk.length,
    measuredRendererPssSlopeKiBPerMinute: linearSlopePerMinute(samples),
    maxInputScheduleLagMs: Math.max(...inputScheduleLagMs),
    warmupStartRendererPssKiB:
      samples.find((sample) => sample.elapsedSeconds === 60)?.rendererPssKiB ??
      null,
    finalRendererPssKiB: samples.at(-1)?.rendererPssKiB ?? null,
    inputErrors,
  };
  await writeFile(
    resolve(outputDirectory, `memory-run-${run}-summary.json`),
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
  await cdp.detach();
  await browser.close();
  return summary;
}

await mkdir(outputDirectory, { recursive: true });
const summaries = [];
for (let run = 1; run <= 3; run += 1) {
  summaries.push(await runOnce(run));
}
await writeFile(
  resolve(outputDirectory, 'memory-summary.json'),
  `${JSON.stringify(summaries, null, 2)}\n`,
  'utf8',
);
console.log(JSON.stringify(summaries, null, 2));
