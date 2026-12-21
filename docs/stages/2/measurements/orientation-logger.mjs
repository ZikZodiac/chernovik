import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const outputDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(outputDirectory, '..', '..', '..', '..');
const require = createRequire(
  resolve(repositoryRoot, 'packages', 'editor', 'package.json'),
);
const { chromium } = require('@playwright/test');
const execFileAsync = promisify(execFile);

const packageName = 'app.chernovik.notes.debug.bench';

async function adb(...args) {
  const { stdout } = await execFileAsync('adb', args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trimEnd();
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

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function main() {
  const durationSeconds = Number(process.argv[2] ?? 90);
  const outputName = process.argv[3] ?? 'orientation-ime.csv';
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error('Duration must be a positive number of seconds');
  }

  await mkdir(outputDirectory, { recursive: true });
  const outputPath = resolve(outputDirectory, outputName);
  let position = 'unmarked';
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  console.log(
    'Type start, middle, or end in this terminal to label the current cursor position.',
  );
  prompt.on('line', (value) => {
    const marker = value.trim().toLowerCase();
    if (['start', 'middle', 'end'].includes(marker)) {
      position = marker;
      console.log(`Marker: ${position}`);
    } else {
      console.log(
        'Use start, middle, or end to label the current cursor position.',
      );
    }
  });
  const header = [
    'timestamp',
    'elapsed_ms',
    'cursor_position',
    'orientation',
    'orientation_angle',
    'ime_shown',
    'ime_fullscreen',
    'ime_method',
    'visual_viewport_width',
    'visual_viewport_height',
    'editor_x',
    'editor_y',
    'editor_width',
    'editor_height',
    'caret_x',
    'caret_y',
    'caret_width',
    'caret_height',
    'caret_visible',
  ];
  await writeFile(outputPath, `${header.join(',')}\n`, 'utf8');

  const { browser, page } = await connectToWebView();
  const startedAt = performance.now();
  const durationMs = durationSeconds * 1000;
  const intervalMs = 500;
  try {
    for (let index = 0; index * intervalMs <= durationMs; index += 1) {
      const target = startedAt + index * intervalMs;
      const waitMs = Math.max(0, target - performance.now());
      if (waitMs > 0)
        await new Promise((resolvePromise) =>
          setTimeout(resolvePromise, waitMs),
        );

      const [geometry, imeDump] = await Promise.all([
        page.evaluate(() => {
          const rect = (element) => {
            if (!element) return null;
            const bounds = element.getBoundingClientRect();
            return {
              x: bounds.x,
              y: bounds.y,
              left: bounds.left,
              right: bounds.right,
              width: bounds.width,
              height: bounds.height,
              bottom: bounds.bottom,
              top: bounds.top,
            };
          };
          const editorElement = document.querySelector('#editor');
          const editor = rect(editorElement);
          const selection = window.getSelection();
          let caret = null;
          if (
            selection?.focusNode &&
            editorElement?.contains(selection.focusNode)
          ) {
            const range = document.createRange();
            range.setStart(selection.focusNode, selection.focusOffset);
            range.collapse(true);
            caret = rect(range);
          }
          const viewport = window.visualViewport;
          const caretVisible =
            caret !== null &&
            caret.height > 0 &&
            caret.left >= (viewport?.offsetLeft ?? 0) &&
            caret.right <=
              (viewport?.offsetLeft ?? 0) +
                (viewport?.width ?? window.innerWidth) &&
            caret.top >= (viewport?.offsetTop ?? 0) &&
            caret.bottom <=
              (viewport?.offsetTop ?? 0) +
                (viewport?.height ?? window.innerHeight) &&
            caret.top >= (editor?.top ?? 0) &&
            caret.bottom <= (editor?.bottom ?? window.innerHeight);
          return {
            orientation: screen.orientation?.type ?? 'unknown',
            orientationAngle: screen.orientation?.angle ?? -1,
            viewportWidth: viewport?.width ?? window.innerWidth,
            viewportHeight: viewport?.height ?? window.innerHeight,
            editor,
            caret,
            caretVisible,
          };
        }),
        adb('shell', 'dumpsys', 'input_method'),
      ]);

      const imeShown = imeDump.match(/mInputShown=(true|false)/)?.[1] ?? '';
      const imeFullscreen =
        imeDump.match(/mInFullscreenMode=(true|false)/)?.[1] ?? '';
      const imeMethod =
        imeDump.match(/mCurMethodId=([^\s,]+)/)?.[1] ??
        imeDump.match(/mSelectedMethodId=([^\s,]+)/)?.[1] ??
        '';
      const elapsedMs = Math.round(performance.now() - startedAt);
      const editor = geometry.editor;
      const caret = geometry.caret;
      const row = [
        new Date().toISOString(),
        elapsedMs,
        position,
        geometry.orientation,
        geometry.orientationAngle,
        imeShown,
        imeFullscreen,
        imeMethod,
        geometry.viewportWidth,
        geometry.viewportHeight,
        editor?.x,
        editor?.y,
        editor?.width,
        editor?.height,
        caret?.x,
        caret?.y,
        caret?.width,
        caret?.height,
        geometry.caretVisible,
      ];
      await appendFile(outputPath, `${row.map(csvEscape).join(',')}\n`, 'utf8');
      console.log(
        `${elapsedMs}ms ${position} ${geometry.orientation} IME=${imeShown || 'unknown'} ` +
          `viewport=${Math.round(geometry.viewportWidth)}x${Math.round(geometry.viewportHeight)} ` +
          `editorHeight=${Math.round(editor?.height ?? 0)} caretVisible=${geometry.caretVisible}`,
      );
    }
  } finally {
    prompt.close();
    await browser.close();
  }
  console.log(`CSV: ${outputPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
