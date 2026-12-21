import { expect, test } from '@playwright/test';
import type { CDPSession } from '@playwright/test';

interface HeapSnapshot {
  snapshot: {
    meta: {
      node_fields: string[];
      node_types: string[][];
    };
  };
  nodes: number[];
  strings: string[];
}

type HeapClassSummary = Array<{
  type: string;
  name: string;
  count: number;
  shallowBytes: number;
}>;

test('bounds post-warmup heap growth during paced edits in a 20,000-character note', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await page.locator('#insert-length').fill('20000');
  await page.locator('#insert-length-button').click();
  await expect
    .poll(() =>
      page
        .locator('#editor .cm-content')
        .evaluate((element) => element.textContent?.length),
    )
    .toBeGreaterThan(0);

  const content = page.locator('#editor .cm-content');
  await content.click();
  await page.keyboard.press('Control+End');
  const client = await page.context().newCDPSession(page);
  await client.send('HeapProfiler.enable');
  const warmupBatchCount = 10;
  for (let batch = 0; batch < warmupBatchCount; batch += 1) {
    await client.send('Input.insertText', { text: 'x'.repeat(20) });
  }
  await page.waitForTimeout(1_000);
  await client.send('HeapProfiler.collectGarbage');
  const captureSnapshots = process.env.CAPTURE_HEAP_SNAPSHOTS === '1';
  const snapshots: Array<{ phase: string; summary: HeapClassSummary }> = [];
  if (captureSnapshots) {
    snapshots.push({
      phase: 'start',
      summary: await captureHeapSnapshot(client),
    });
  }
  const initial = await client.send('Runtime.getHeapUsage');
  const samples: Array<{
    characters: number;
    usedHeapBytes: number;
    pageHeapBytes: number | null;
  }> = [];
  const batchCount = 240;
  const startedAt = performance.now();

  for (let batch = 1; batch <= batchCount; batch += 1) {
    const deadline = startedAt + batch * 200;
    await client.send('Input.insertText', { text: 'x'.repeat(20) });
    await page.waitForTimeout(Math.max(0, deadline - performance.now()));
    if (captureSnapshots && batch === batchCount / 2) {
      snapshots.push({
        phase: 'middle',
        summary: await captureHeapSnapshot(client),
      });
    }
    if (batch % 50 === 0) {
      const { usedSize } = await client.send('Runtime.getHeapUsage');
      const pageHeapBytes = await page.evaluate(() => {
        const memory = performance.memory;
        return memory ? memory.usedJSHeapSize : null;
      });
      samples.push({
        characters: (warmupBatchCount + batch) * 20,
        usedHeapBytes: usedSize,
        pageHeapBytes,
      });
    }
  }

  await client.send('HeapProfiler.collectGarbage');
  if (captureSnapshots) {
    snapshots.push({
      phase: 'end',
      summary: await captureHeapSnapshot(client),
    });
  }
  const final = await client.send('Runtime.getHeapUsage');
  const metrics = {
    initialUsedHeapBytes: initial.usedSize,
    finalUsedHeapBytes: final.usedSize,
    postCollectionGrowthBytes: final.usedSize - initial.usedSize,
    samples,
    snapshots,
  };
  await testInfo.attach('paced-edit-heap.json', {
    body: JSON.stringify(metrics, null, 2),
    contentType: 'application/json',
  });
  console.log(`Paced-edit heap metrics: ${JSON.stringify(metrics)}`);
  await client.detach();

  expect(
    await page.evaluate(() => window.editorPlayground.getText().length),
  ).toBe(25_000);
  expect(metrics.postCollectionGrowthBytes).toBeLessThan(3_000_000);
});

async function captureHeapSnapshot(
  client: CDPSession,
): Promise<HeapClassSummary> {
  const chunks: string[] = [];
  const onChunk = ({ chunk }: { chunk: string }) => chunks.push(chunk);
  client.on('HeapProfiler.addHeapSnapshotChunk', onChunk);
  await client.send('HeapProfiler.takeHeapSnapshot', {
    reportProgress: false,
    captureNumericValue: false,
  });
  client.off('HeapProfiler.addHeapSnapshotChunk', onChunk);

  const snapshot = JSON.parse(chunks.join('')) as HeapSnapshot;
  const nodeFields = snapshot.snapshot.meta.node_fields;
  const nodeTypes = snapshot.snapshot.meta.node_types[0] ?? [];
  const nameIndex = nodeFields.indexOf('name');
  const typeIndex = nodeFields.indexOf('type');
  const selfSizeIndex = nodeFields.indexOf('self_size');
  const fieldCount = nodeFields.length;
  const totals = new Map<
    string,
    { type: string; count: number; shallowBytes: number }
  >();

  for (let offset = 0; offset < snapshot.nodes.length; offset += fieldCount) {
    const name = snapshot.nodes[offset + nameIndex];
    const type = nodeTypes[snapshot.nodes[offset + typeIndex] ?? -1];
    const selfSize = snapshot.nodes[offset + selfSizeIndex] ?? 0;
    if (
      typeof type !== 'string' ||
      typeof name !== 'number' ||
      selfSize === 0
    ) {
      continue;
    }
    const className = snapshot.strings[name] ?? `node-${String(name)}`;
    const key = `${type}:${className}`;
    const total = totals.get(key) ?? { type, count: 0, shallowBytes: 0 };
    total.count += 1;
    total.shallowBytes += selfSize;
    totals.set(key, total);
  }

  return [...totals.entries()]
    .map(([key, total]) => ({
      name: key.slice(key.indexOf(':') + 1).slice(0, 80),
      ...total,
    }))
    .sort((left, right) => right.shallowBytes - left.shallowBytes)
    .slice(0, 10);
}
