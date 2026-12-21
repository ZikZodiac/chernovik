import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(resolve(process.cwd(), 'package.json'));
const { chromium } = require('@playwright/test');
const outputDirectory = dirname(fileURLToPath(import.meta.url));
const colors = ['#1769aa', '#d1495b', '#2a9d8f'];

async function readSeries(run, field) {
  const contents = await readFile(
    resolve(outputDirectory, `memory-run-${run}.csv`),
    'utf8',
  );
  const [headerLine, ...lines] = contents.trim().split(/\r?\n/);
  const headers = headerLine.split(',');
  const xIndex = headers.indexOf('elapsed_seconds');
  const yIndex = headers.indexOf(field);
  return lines.flatMap((line) => {
    const columns = line.split(',');
    if (!columns[xIndex]?.trim() || !columns[yIndex]?.trim()) return [];
    const x = Number(columns[xIndex]);
    const y = Number(columns[yIndex]);
    return Number.isFinite(x) && Number.isFinite(y) ? [{ x, y }] : [];
  });
}

function chartSvg(title, yLabel, series) {
  const width = 1200;
  const height = 680;
  const left = 100;
  const right = 1140;
  const top = 88;
  const bottom = 590;
  const values = series.flatMap((entry) =>
    entry.points.map((point) => point.y),
  );
  if (values.length === 0)
    throw new Error(`No data points available for ${title}`);
  const minimum = Math.floor(Math.min(...values) / 1000) * 1000;
  const maximum = Math.ceil(Math.max(...values) / 1000) * 1000;
  const range = Math.max(1, maximum - minimum);
  const xPosition = (seconds) => left + (seconds / 300) * (right - left);
  const yPosition = (value) =>
    bottom - ((value - minimum) / range) * (bottom - top);
  const elements = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    '<rect width="100%" height="100%" fill="#ffffff"/>',
    `<text x="${left}" y="48" font-family="Arial,sans-serif" font-size="26" font-weight="600" fill="#222">${title}</text>`,
  ];

  for (let tick = 0; tick <= 5; tick += 1) {
    const y = top + ((bottom - top) * tick) / 5;
    const value = maximum - (range * tick) / 5;
    elements.push(
      `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="#d8dde3"/>`,
    );
    elements.push(
      `<text x="${left - 12}" y="${y + 5}" text-anchor="end" font-family="Arial,sans-serif" font-size="14" fill="#444">${Math.round(value)}</text>`,
    );
  }

  for (let seconds = 0; seconds <= 300; seconds += 60) {
    const x = xPosition(seconds);
    elements.push(
      `<line x1="${x}" y1="${top}" x2="${x}" y2="${bottom}" stroke="#edf0f2"/>`,
    );
    elements.push(
      `<text x="${x}" y="${bottom + 25}" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#444">${seconds}</text>`,
    );
  }

  const warmupX = xPosition(60);
  elements.push(
    `<line x1="${warmupX}" y1="${top}" x2="${warmupX}" y2="${bottom}" stroke="#555" stroke-dasharray="7 6"/>`,
  );
  elements.push(
    `<text x="${warmupX + 8}" y="${top + 18}" font-family="Arial,sans-serif" font-size="13" fill="#555">60s warmup</text>`,
  );
  elements.push(
    `<text x="${(left + right) / 2}" y="${height - 24}" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" fill="#222">Elapsed seconds</text>`,
  );
  elements.push(
    `<text x="24" y="${(top + bottom) / 2}" transform="rotate(-90 24 ${(top + bottom) / 2})" text-anchor="middle" font-family="Arial,sans-serif" font-size="16" fill="#222">${yLabel}</text>`,
  );
  elements.push(
    `<line x1="${left}" y1="${bottom}" x2="${right}" y2="${bottom}" stroke="#222"/>`,
  );
  elements.push(
    `<line x1="${left}" y1="${top}" x2="${left}" y2="${bottom}" stroke="#222"/>`,
  );

  series.forEach((entry, index) => {
    const points = entry.points
      .map((point) => `${xPosition(point.x)},${yPosition(point.y)}`)
      .join(' ');
    elements.push(
      `<polyline points="${points}" fill="none" stroke="${colors[index]}" stroke-width="3"/>`,
    );
    const legendX = left + index * 150;
    elements.push(
      `<line x1="${legendX}" y1="635" x2="${legendX + 28}" y2="635" stroke="${colors[index]}" stroke-width="4"/>`,
    );
    elements.push(
      `<text x="${legendX + 36}" y="640" font-family="Arial,sans-serif" font-size="14" fill="#222">Run ${entry.run}</text>`,
    );
  });

  elements.push('</svg>');
  return elements.join('');
}

const seriesByField = await Promise.all(
  [1, 2, 3].map(async (run) => ({
    run,
    renderer: await readSeries(run, 'renderer_pss_kib'),
    app: await readSeries(run, 'app_pss_kib'),
    heap: await readSeries(run, 'heap_used_bytes'),
    nodes: await readSeries(run, 'dom_nodes'),
  })),
);

const charts = [
  {
    file: 'renderer-pss.png',
    title: 'WebView renderer PSS',
    yLabel: 'PSS (KiB)',
    field: 'renderer',
  },
  {
    file: 'app-pss.png',
    title: 'Android app PSS',
    yLabel: 'PSS (KiB)',
    field: 'app',
  },
  {
    file: 'js-heap.png',
    title: 'WebView JavaScript heap',
    yLabel: 'Used heap (bytes)',
    field: 'heap',
  },
  {
    file: 'dom-nodes.png',
    title: 'WebView DOM nodes',
    yLabel: 'Node count',
    field: 'nodes',
  },
];

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 680 },
    deviceScaleFactor: 1,
  });
  for (const chart of charts) {
    const series = seriesByField.map((run) => ({
      run: run.run,
      points: run[chart.field],
    }));
    await page.setContent(chartSvg(chart.title, chart.yLabel, series));
    await page
      .locator('svg')
      .screenshot({ path: resolve(outputDirectory, chart.file) });
  }
} finally {
  await browser.close();
}
