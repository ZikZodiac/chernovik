import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const hostAssetsPath = fileURLToPath(
  new URL('../../../editor-host/dist/', import.meta.url),
);
const hostAssets = new Map([
  ['index.html', 'text/html'],
  ['host.iife.js', 'text/javascript'],
  ['yjs.iife.js', 'text/javascript'],
  ['editor.iife.js', 'text/javascript'],
  ['editor.css', 'text/css'],
  ['host.css', 'text/css'],
]);

test.beforeEach(async ({ page }) => {
  await page.route('**/host/**', async (route) => {
    const assetName = new URL(route.request().url()).pathname.slice(
      '/host/'.length,
    );
    const contentType = hostAssets.get(assetName);
    if (contentType === undefined) {
      await route.abort();
      return;
    }
    const body =
      assetName === 'index.html'
        ? (
            await readFile(resolve(hostAssetsPath, assetName), 'utf8')
          ).replaceAll('__CSP_NONCE__', 'editor-host-test-nonce')
        : await readFile(resolve(hostAssetsPath, assetName));
    await route.fulfill({
      body,
      contentType,
    });
  });
  await page.addInitScript(() => {
    const bridge = new EventTarget() as EventTarget & {
      postMessage(message: string): void;
    };
    bridge.postMessage = (message) => {
      const data = JSON.parse(message) as { type?: string; seq?: number };
      if (data.type === 'update' && typeof data.seq === 'number') {
        window.setTimeout(() => {
          bridge.dispatchEvent(
            new MessageEvent('message', {
              data: JSON.stringify({ v: 1, type: 'ack', seq: data.seq }),
            }),
          );
        }, 5);
      }
    };
    Object.defineProperty(window, 'ChernovikAndroid', { value: bridge });
  });
});

test('keeps the editor viewport bounded with a 5 ms acknowledged bridge', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.goto('/host/index.html');
  await page.evaluate(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          v: 1,
          type: 'init',
          updates: [],
          nonce: 'editor-host-test-nonce',
        }),
      }),
    );
    window.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          v: 1,
          type: 'insertText',
          text: 'x'.repeat(20_000),
        }),
      }),
    );
  });
  await expect(page.locator('.cm-editor')).toBeVisible();
  await page.locator('.cm-content').click({ position: { x: 30, y: 20 } });
  await page.waitForTimeout(100);

  const viewport = await page.evaluate(() => {
    const editor = document.querySelector('.cm-editor');
    return {
      windowHeight: window.innerHeight,
      scrollerHeight: document
        .querySelector('.cm-scroller')
        ?.getBoundingClientRect().height,
      editorClassPreserved:
        editor?.classList.contains('chernovik-editor') ?? false,
    };
  });
  const client = await page.context().newCDPSession(page);
  await client.send('HeapProfiler.enable');
  await client.send('HeapProfiler.collectGarbage');
  const initial = await client.send('Runtime.getHeapUsage');

  const batchCount = 250;
  const startedAt = performance.now();
  for (let batch = 1; batch <= batchCount; batch += 1) {
    const deadline = startedAt + batch * 200;
    await page.evaluate(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({
            v: 1,
            type: 'insertText',
            text: 'x'.repeat(20),
          }),
        }),
      );
    });
    await page.waitForTimeout(Math.max(0, deadline - performance.now()));
  }

  await page.waitForTimeout(100);
  await client.send('HeapProfiler.collectGarbage');
  const final = await client.send('Runtime.getHeapUsage');
  const editorClassPreserved = await page
    .locator('.cm-editor')
    .evaluate((editor) => editor.classList.contains('chernovik-editor'));
  const metrics = {
    ...viewport,
    editorClassPreserved,
    characters: 25_000,
    initialUsedHeapBytes: initial.usedSize,
    finalUsedHeapBytes: final.usedSize,
    postCollectionGrowthBytes: final.usedSize - initial.usedSize,
  };
  await testInfo.attach('editor-host-memory.json', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });
  console.log(`Editor-host metrics: ${JSON.stringify(metrics)}`);
  await client.detach();

  expect(metrics.scrollerHeight).toBeLessThanOrEqual(metrics.windowHeight + 2);
  expect(metrics.editorClassPreserved).toBe(true);
  expect(metrics.postCollectionGrowthBytes).toBeLessThan(3_000_000);
});
