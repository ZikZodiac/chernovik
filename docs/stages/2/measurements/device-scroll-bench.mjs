import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const require = createRequire(resolve(process.cwd(), 'package.json'));
const { chromium } = require('@playwright/test');
const execFileAsync = promisify(execFile);

const packageName = 'app.chernovik.notes.debug.bench';
const activityName = `${packageName}/app.chernovik.notes.MainActivity`;
const outputDirectory = dirname(fileURLToPath(import.meta.url));
const sizes = [5_000, 20_000, 50_000];
const repeats = 5;
const swipesPerSeries = 30;
const swipeDurationMs = 1200;

async function adb(...args) {
  const { stdout } = await execFileAsync('adb', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout.trimEnd();
}

function makeSyntheticText(length) {
  const lineText =
    'synthetic scroll note 0123456789 abcdefghijklmnopqrstuvwxyz';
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
      const { browser, page } = await connectToWebView();
      return { browser, page };
    } catch (error) {
      lastError = error;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
  }
  throw new Error('Bench WebView did not become available through CDP', {
    cause: lastError,
  });
}

function summarizeGfxInfo(output) {
  const frameCount = gfxinfoCount(output, 'Total frames rendered');
  if (frameCount === null)
    throw new Error('gfxinfo output did not contain a frame count');
  const histogramText = output.match(/^HISTOGRAM:\s*(.*)$/m)?.[1];
  if (!histogramText)
    throw new Error('gfxinfo output did not contain a histogram');
  const histogram = [...histogramText.matchAll(/(\d+)ms=(\d+)/g)].map(
    (match) => [Number(match[1]), Number(match[2])],
  );
  const histogramFrameCount = histogram.reduce(
    (total, [, count]) => total + count,
    0,
  );
  if (histogramFrameCount !== frameCount) {
    throw new Error(
      `gfxinfo histogram has ${histogramFrameCount} frames; summary has ${frameCount}`,
    );
  }
  const percentile = (label) => {
    const match = output.match(
      new RegExp(`^${label}th percentile:\\s*(\\d+)ms`, 'm'),
    );
    if (!match) throw new Error(`gfxinfo output lacks ${label}th percentile`);
    return Number(match[1]);
  };
  const over16Count = histogram
    .filter(([milliseconds]) => milliseconds > 16)
    .reduce((total, [, count]) => total + count, 0);
  const over32Count = histogram
    .filter(([milliseconds]) => milliseconds > 32)
    .reduce((total, [, count]) => total + count, 0);
  return {
    frameCount,
    over16Count,
    over16Percent: (100 * over16Count) / frameCount,
    over32Count,
    over32Percent: (100 * over32Count) / frameCount,
    p50Ms: percentile(50),
    p90Ms: percentile(90),
    p95Ms: percentile(95),
    p99Ms: percentile(99),
  };
}

function gfxinfoCount(output, label) {
  const match = output.match(new RegExp(`${label}:\\s*(\\d+)`));
  return match ? Number(match[1]) : null;
}

function startPerfetto(tracePath) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      'adb',
      ['shell', 'perfetto', '--txt', '-c', '-', '-o', tracePath],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    );
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', rejectPromise);
    child.once('close', (code) => {
      if (code === 0) resolvePromise();
      else
        rejectPromise(
          new Error(`Perfetto exited with code ${code}: ${stderr.trim()}`),
        );
    });
    void readFile(
      resolve(outputDirectory, 'perfetto-scroll-config.pbtxt'),
      'utf8',
    ).then((config) => child.stdin.end(config), rejectPromise);
  });
}

async function runSeries(browser, page, size, repeat) {
  await page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller');
    if (scroller instanceof HTMLElement) scroller.scrollTop = 0;
  });
  await adb('shell', 'dumpsys', 'gfxinfo', packageName, 'reset');

  const hasTrace = size === 20_000 && repeat === 3;
  const remoteTracePath =
    '/data/misc/perfetto-traces/chernovik-20k-scroll.pftrace';
  let tracePromise = null;
  if (hasTrace) {
    tracePromise = startPerfetto(remoteTracePath);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
  }

  for (let index = 0; index < swipesPerSeries; index += 1) {
    const fingerStartY = index % 2 === 0 ? 1900 : 500;
    const fingerEndY = index % 2 === 0 ? 500 : 1900;
    await adb(
      'shell',
      'input',
      'swipe',
      '540',
      String(fingerStartY),
      '540',
      String(fingerEndY),
      String(swipeDurationMs),
    );
  }

  if (tracePromise) {
    await tracePromise;
    const localTracePath = resolve(
      outputDirectory,
      'scroll-20k-perfetto.pftrace',
    );
    await adb('pull', remoteTracePath, localTracePath);
  }

  const rawGfxInfo = await adb(
    'shell',
    'dumpsys',
    'gfxinfo',
    packageName,
    'framestats',
  );
  if (hasTrace) {
    await writeFile(
      resolve(outputDirectory, 'scroll-20k-gfxinfo.txt'),
      `${rawGfxInfo}\n`,
      'utf8',
    );
  }
  const summary = summarizeGfxInfo(rawGfxInfo);
  if (summary.frameCount < 300) {
    await writeFile(
      resolve(
        outputDirectory,
        `scroll-series-${size}-${repeat}-gfxinfo-failed.txt`,
      ),
      `${rawGfxInfo}\n`,
      'utf8',
    );
    throw new Error(
      `Only ${summary.frameCount} frames collected for ${size} chars, repeat ${repeat}`,
    );
  }

  const row = {
    size,
    repeat,
    swipes: swipesPerSeries,
    swipeDurationMs,
    trace: hasTrace ? 'scroll-20k-perfetto.pftrace' : '',
    ...summary,
    slowUiThreadFrames: gfxinfoCount(rawGfxInfo, 'Number Slow UI thread'),
    slowIssueDrawCommands: gfxinfoCount(
      rawGfxInfo,
      'Number Slow issue draw commands',
    ),
    highInputLatencyFrames: gfxinfoCount(
      rawGfxInfo,
      'Number High input latency',
    ),
    frameDeadlineMissed: gfxinfoCount(
      rawGfxInfo,
      'Number Frame deadline missed',
    ),
  };
  console.log(
    `${size} chars repeat ${repeat}: ${summary.frameCount} frames; ` +
      `>16ms ${summary.over16Percent.toFixed(2)}%; p95 ${summary.p95Ms}ms`,
  );
  return row;
}

await mkdir(outputDirectory, { recursive: true });
const results = [];
const csvPath = resolve(outputDirectory, 'scroll-series.csv');
const header = [
  'size_chars',
  'repeat',
  'swipes',
  'swipe_duration_ms',
  'trace',
  'frame_count',
  'over16_count',
  'over16_percent',
  'over32_count',
  'over32_percent',
  'p50_ms',
  'p90_ms',
  'p95_ms',
  'p99_ms',
  'slow_ui_thread_frames',
  'slow_issue_draw_commands',
  'high_input_latency_frames',
  'frame_deadline_missed',
].join(',');
await writeFile(csvPath, `${header}\n`, 'utf8');

for (const size of sizes) {
  const { browser, page } = await launchCleanApp();
  const cdp = await page.context().newCDPSession(page);
  await page.locator('.cm-content').evaluate((element) => {
    if (!(element instanceof HTMLElement))
      throw new Error('Editor content is not focusable');
    element.focus();
  });
  await cdp.send('Input.insertText', { text: makeSyntheticText(size) });
  await page.waitForTimeout(3000);
  for (let repeat = 1; repeat <= repeats; repeat += 1) {
    const result = await runSeries(browser, page, size, repeat);
    results.push(result);
    await appendFile(
      csvPath,
      `${[
        result.size,
        result.repeat,
        result.swipes,
        result.swipeDurationMs,
        result.trace,
        result.frameCount,
        result.over16Count,
        result.over16Percent,
        result.over32Count,
        result.over32Percent,
        result.p50Ms,
        result.p90Ms,
        result.p95Ms,
        result.p99Ms,
        result.slowUiThreadFrames,
        result.slowIssueDrawCommands,
        result.highInputLatencyFrames,
        result.frameDeadlineMissed,
      ].join(',')}\n`,
      'utf8',
    );
    await writeFile(
      resolve(outputDirectory, 'scroll-series.json'),
      `${JSON.stringify(results, null, 2)}\n`,
      'utf8',
    );
  }
  await cdp.detach();
  await browser.close();
}
