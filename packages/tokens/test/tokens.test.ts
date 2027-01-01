import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import {
  contrastRatio,
  contrastRatioPrecise,
  contrastRows,
  generateArtifacts,
  validateTokens,
} from '../scripts/generate.ts';

const tokensUrl = new URL('../tokens.json', import.meta.url);
const baselineUrl = new URL('../contrast-baseline.json', import.meta.url);
const tokensSource = await readFile(tokensUrl, 'utf8');
const tokens: unknown = JSON.parse(tokensSource);
validateTokens(tokens);
const baseline: Record<string, number> = JSON.parse(
  await readFile(baselineUrl, 'utf8'),
);
const colorValues = (
  tokens as { color: Record<string, { light: string; dark: string }> }
).color;
type Theme = 'light' | 'dark';

function color(name: string, theme: Theme): string {
  return colorValues[name]![theme];
}

it('validates colors in light and dark #RRGGBB format', () => {
  expect(() => validateTokens(tokens)).not.toThrow();

  const invalidTokens: unknown = JSON.parse(tokensSource);
  if (
    typeof invalidTokens !== 'object' ||
    invalidTokens === null ||
    !('color' in invalidTokens)
  ) {
    throw new Error('Expected tokens.json color section');
  }
  const colorSection = invalidTokens.color;
  if (
    typeof colorSection !== 'object' ||
    colorSection === null ||
    !('bg-canvas' in colorSection)
  ) {
    throw new Error('Expected bg-canvas token');
  }
  const canvasColors = colorSection['bg-canvas'];
  if (typeof canvasColors !== 'object' || canvasColors === null) {
    throw new Error('Expected bg-canvas theme values');
  }
  Reflect.deleteProperty(canvasColors, 'dark');
  expect(() => validateTokens(invalidTokens)).toThrow(
    'light and dark values in #RRGGBB format',
  );

  const malformedTokens: unknown = JSON.parse(tokensSource);
  if (
    typeof malformedTokens !== 'object' ||
    malformedTokens === null ||
    !('color' in malformedTokens)
  ) {
    throw new Error('Expected tokens.json color section');
  }
  const malformedColors = malformedTokens.color;
  if (
    typeof malformedColors !== 'object' ||
    malformedColors === null ||
    !('bg-canvas' in malformedColors)
  ) {
    throw new Error('Expected bg-canvas token');
  }
  const malformedCanvas = malformedColors['bg-canvas'];
  if (typeof malformedCanvas !== 'object' || malformedCanvas === null) {
    throw new Error('Expected bg-canvas theme values');
  }
  Reflect.set(malformedCanvas, 'light', '#FFF');
  expect(() => validateTokens(malformedTokens)).toThrow(
    'light and dark values in #RRGGBB format',
  );

  const invalidFontRange: unknown = JSON.parse(tokensSource);
  if (
    typeof invalidFontRange !== 'object' ||
    invalidFontRange === null ||
    !('font' in invalidFontRange) ||
    typeof invalidFontRange.font !== 'object' ||
    invalidFontRange.font === null
  ) {
    throw new Error('Expected font tokens');
  }
  Reflect.set(invalidFontRange.font, 'sans-weight-range', '900 100');
  expect(() => validateTokens(invalidFontRange)).toThrow(
    'valid font-weight range',
  );
});

it('keeps the approved v1.0 palette and dimensional values', () => {
  const parsed = tokens as {
    color: Record<string, { light: string; dark: string }>;
    space: Record<string, number>;
    radius: Record<string, number>;
    stroke: Record<string, number>;
    font: Record<string, string>;
    type: Record<
      string,
      { size: number; lineHeight: number; weight: number; font: string }
    >;
    icon: Record<string, number>;
    motion: Record<string, number | string>;
    opacity: Record<string, number>;
    layer: Record<string, number>;
  };
  expect(parsed.color).toMatchObject({
    'bg-canvas': { light: '#FAF9F6', dark: '#1D1D1B' },
    'bg-surface': { light: '#FFFFFF', dark: '#272724' },
    'bg-subtle': { light: '#F0EEE9', dark: '#32322E' },
    'bg-navigation': { light: '#F6F1EB', dark: '#1E1D1B' },
    'bg-list': { light: '#FBF6EF', dark: '#1A1917' },
    'bg-editor': { light: '#FAF6F1', dark: '#191916' },
    'nav-item-selected': { light: '#F8D3CA', dark: '#552D2A' },
    'card-hover': { light: '#FAECE5', dark: '#232220' },
    'card-pressed': { light: '#F9E2DB', dark: '#2B2B28' },
    'text-primary': { light: '#242321', dark: '#EAE9E4' },
    'text-secondary': { light: '#6B6862', dark: '#A3A199' },
    'accent-primary': { light: '#E54E50', dark: '#E54E50' },
    'text-secondary-strong': { light: '#6D6B66', dark: '#9C9A92' },
    'accent-primary-text': { light: '#CE262A', dark: '#E9797A' },
    'accent-hover': { light: '#C94145', dark: '#F06B6D' },
    'accent-hover-text': { light: '#C3373C', dark: '#F17375' },
    'accent-muted': { light: '#FBE8E5', dark: '#4A2A29' },
    'accent-solid': { light: '#C94145', dark: '#C94145' },
    'accent-solid-hover': { light: '#B53A3E', dark: '#B53A3E' },
    'accent-solid-pressed': { light: '#A93337', dark: '#A93337' },
    'border-subtle': { light: '#E5E1DA', dark: '#3A3935' },
    'border-control': { light: '#85817A', dark: '#807D76' },
    'text-on-accent': { light: '#FFFFFF', dark: '#FFFFFF' },
    success: { light: '#1E7040', dark: '#55B87A' },
    warning: { light: '#8F5409', dark: '#E6A94A' },
    error: { light: '#BF2F2F', dark: '#F1786B' },
    info: { light: '#2D6C92', dark: '#69A8D1' },
  });
  expect(parsed.color.error.light).not.toBe(
    parsed.color['accent-primary'].light,
  );
  expect(parsed.color.error.dark).not.toBe(parsed.color['accent-primary'].dark);
  expect(parsed.color.error.dark).not.toBe(parsed.color['accent-hover'].dark);
  expect(parsed.color).not.toHaveProperty('text-on-accent-strong');
  expect(parsed.space).toEqual({
    'space-1': 4,
    'space-2': 8,
    'space-3': 12,
    'space-4': 16,
    'space-6': 24,
    'space-8': 32,
    'space-10': 40,
    'space-12': 48,
    'header-height': 52,
    'header-padding-top': 8,
    'header-control-size': 36,
    'space-16': 64,
    'save-status-compact-breakpoint': 384,
    'editor-content-max-width': 760,
    'editor-list-marker-width': 36,
    'editor-heading-before': 32,
    'editor-heading-after': 8,
    'editor-subheading-before': 24,
    'editor-subheading-after': 8,
    'editor-list-block-spacing': 16,
    'editor-code-block-padding': 8,
  });
  expect(parsed.radius).toEqual({
    'radius-xs': 4,
    'radius-sm': 6,
    'radius-md': 9,
    'radius-lg': 12,
    'radius-full': 999,
  });
  expect(parsed.type.code).toEqual({
    size: 14,
    lineHeight: 1.5,
    weight: 400,
    font: 'mono',
  });
  expect(parsed.font).toEqual({
    sans: 'Inter',
    mono: 'JetBrains Mono',
    'fallback-sans': 'sans-serif',
    'fallback-mono': 'monospace',
    'sans-weight-range': '100 900',
    'mono-weight-range': '100 800',
  });
  expect(parsed.type).toEqual({
    h1: { size: 30, lineHeight: 1.25, weight: 600, font: 'sans' },
    h2: { size: 24, lineHeight: 1.3, weight: 600, font: 'sans' },
    h3: { size: 19, lineHeight: 1.35, weight: 600, font: 'sans' },
    h4: { size: 18, lineHeight: 1.5, weight: 600, font: 'sans' },
    'h5-6': { size: 16, lineHeight: 1.6, weight: 600, font: 'sans' },
    body: { size: 16, lineHeight: 1.6, weight: 400, font: 'sans' },
    'body-small': { size: 14, lineHeight: 1.5, weight: 400, font: 'sans' },
    caption: { size: 12, lineHeight: 1.4, weight: 400, font: 'sans' },
    code: { size: 14, lineHeight: 1.5, weight: 400, font: 'mono' },
  });
  expect(parsed.icon).toEqual({
    'small-max': 16,
    base: 18,
    navigation: 20,
    'stroke-min': 1.7,
    'stroke-max': 1.8,
  });
  expect(parsed.motion.hover).toBe(100);
  expect(parsed.motion.panel).toBe(200);
  expect(parsed.motion.easing).toBe('cubic-bezier(0.2, 0, 0, 1)');
  expect(parsed.motion['editor']).toBe(220);
  expect(parsed.motion['search-open']).toBe(240);
  expect(parsed.motion['search-close']).toBe(190);
  expect(parsed.motion['search-content-delay']).toBe(50);
  expect(parsed.motion['easing-linear']).toBe('linear');
  expect(parsed.motion['easing-emphasized']).toBe(
    'cubic-bezier(0.16, 1, 0.3, 1)',
  );
  expect(parsed.stroke).toEqual({ hairline: 1, 'selection-indicator': 3 });
  expect(parsed.opacity).toEqual({
    'dialog-backdrop': 0.32,
    'fade-end': 0.01,
    hidden: 0,
  });
  expect(parsed.layer).toEqual({
    'retained-content': 1,
    overlay: 2,
    notification: 3,
  });
  expect(parsed.color['bg-navigation']).toBeDefined();
});

it('keeps derived text colors at WCAG 4.5 on all supported surfaces', () => {
  const foregrounds = [
    'text-secondary',
    'text-secondary-strong',
    'accent-primary-text',
    'accent-hover-text',
  ];
  const backgrounds = ['bg-canvas', 'bg-surface', 'bg-subtle', 'accent-muted'];

  for (const theme of ['light', 'dark'] as const) {
    for (const foreground of foregrounds) {
      for (const background of backgrounds) {
        expect(
          contrastRatioPrecise(
            color(foreground, theme),
            color(background, theme),
          ),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

it('keeps interactive control borders at WCAG 3:1 on neutral surfaces', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const background of ['bg-canvas', 'bg-surface', 'bg-subtle']) {
      expect(
        contrastRatioPrecise(
          color('border-control', theme),
          color(background, theme),
        ),
      ).toBeGreaterThanOrEqual(3);
    }
  }
});

it('keeps white text readable on solid accent button states', () => {
  const buttonStates = [
    'accent-solid',
    'accent-solid-hover',
    'accent-solid-pressed',
  ];

  for (const theme of ['light', 'dark'] as const) {
    for (const background of buttonStates) {
      expect(
        contrastRatioPrecise(
          color('text-on-accent', theme),
          color(background, theme),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
});

it('keeps the default solid accent visible on canvas and surfaces', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const background of ['bg-canvas', 'bg-surface']) {
      expect(
        contrastRatioPrecise(
          color('accent-solid', theme),
          color(background, theme),
        ),
      ).toBeGreaterThanOrEqual(3);
    }
  }
});

it('keeps semantic status colors readable as text and icons', () => {
  const statuses = ['success', 'warning', 'error', 'info'];
  const backgrounds = ['bg-canvas', 'bg-surface'];

  for (const theme of ['light', 'dark'] as const) {
    for (const status of statuses) {
      for (const background of backgrounds) {
        const ratio = contrastRatioPrecise(
          color(status, theme),
          color(background, theme),
        );
        expect(ratio).toBeGreaterThanOrEqual(4.5);
        expect(ratio).toBeGreaterThanOrEqual(3);
      }
    }
  }
});

it('keeps semantic status colors readable on muted surfaces', () => {
  const statuses = ['success', 'warning', 'error', 'info'];

  for (const theme of ['light', 'dark'] as const) {
    for (const status of statuses) {
      expect(
        contrastRatioPrecise(
          color(status, theme),
          color(`${status}-muted`, theme),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
});

it('matches generated files to the deterministic source artifacts', async () => {
  const artifacts = await generateArtifacts();
  for (const [name, contents] of Object.entries(artifacts)) {
    expect(
      await readFile(new URL(`../generated/${name}`, import.meta.url), 'utf8'),
    ).toBe(contents);
  }
});

it('generates font, opacity, layer and easing tokens for each platform', async () => {
  const artifacts = await generateArtifacts();
  expect(artifacts['tokens.css']).toContain(
    '--chernovik-opacity-dialog-backdrop: 0.32;',
  );
  expect(artifacts['tokens.css']).toContain('--chernovik-opacity-hidden: 0;');
  expect(artifacts['tokens.css']).toContain(
    '--chernovik-motion-easing-linear: linear;',
  );
  expect(artifacts['tokens.ts']).toContain('"retained-content": 1');
  expect(artifacts['kotlin/ChernovikTokens.kt']).toContain(
    'object ChernovikOpacity',
  );
  expect(artifacts['kotlin/ChernovikTokens.kt']).toContain(
    'val easingLinear = LinearEasing',
  );
  expect(artifacts['kotlin/ChernovikTokens.kt']).toContain(
    'const val FallbackSans = "sans-serif"',
  );
});

it('provides scoped light and dark token themes for embedded editors', async () => {
  const artifacts = await generateArtifacts();
  const css = artifacts['tokens.css'];
  expect(css).toContain('[data-chernovik-theme="light"]');
  expect(css).toContain('[data-chernovik-theme="dark"]');
  expect(css).toContain(
    '--chernovik-motion-easing-emphasized: cubic-bezier(0.16, 1, 0.3, 1);',
  );
  expect(artifacts['kotlin/ChernovikTokens.kt']).toContain(
    'val easingEmphasized = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)',
  );
});

it('checks text, icon and solid-button colors against WCAG thresholds', () => {
  expect(contrastRatio('#000000', '#FFFFFF')).toBe(21);
  expect(contrastRatio('#6B6862', '#FAF9F6')).toBe(5.27);
  expect(contrastRatio('#6B6862', '#F0EEE9')).toBe(4.79);
  expect(contrastRatio('#E54E50', '#FAF9F6')).toBe(3.6);
  expect(contrastRatio('#E54E50', '#1A1917')).toBe(4.63);

  const rows = contrastRows(tokens);
  expect(rows).toHaveLength(188);
  expect(
    rows
      .filter((row) => row.foreground === 'text-on-accent')
      .map((row) => row.background)
      .sort(),
  ).toEqual(
    [
      'accent-solid',
      'accent-solid-hover',
      'accent-solid-pressed',
      'accent-solid',
      'accent-solid-hover',
      'accent-solid-pressed',
    ].sort(),
  );
  const violations = rows.filter((row) => row.ratio < row.threshold);
  const violationKeys = violations.map(
    (row) => `${row.theme}|${row.foreground}|${row.background}`,
  );
  expect(rows.filter((row) => row.ratio < row.interfaceThreshold)).toEqual([]);
  expect(violationKeys.sort()).toEqual(Object.keys(baseline).sort());
  for (const row of violations) {
    expect(baseline[`${row.theme}|${row.foreground}|${row.background}`]).toBe(
      row.ratio,
    );
  }
});

it('keeps every tag palette color visible on tree, list and interaction surfaces', () => {
  const parsed = tokens as {
    color: Record<string, { light: string; dark: string }>;
    tagPalette: Record<string, { canonical: string; token: string }>;
  };
  const backgrounds = [
    'bg-navigation',
    'bg-list',
    'nav-item-selected',
    'card-hover',
    'card-pressed',
  ];

  expect(Object.keys(parsed.tagPalette)).toHaveLength(8);
  for (const entry of Object.values(parsed.tagPalette)) {
    expect(entry.canonical).toMatch(/^#[\da-f]{6}$/iu);
    for (const theme of ['light', 'dark'] as const) {
      for (const background of backgrounds) {
        expect(
          contrastRatioPrecise(
            parsed.color[entry.token]![theme],
            parsed.color[background]![theme],
          ),
        ).toBeGreaterThanOrEqual(3);
      }
    }
  }
});
