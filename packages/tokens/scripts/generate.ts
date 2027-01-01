import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Theme = 'light' | 'dark';
type ColorPair = Record<Theme, string>;
type TypeStyle = {
  size: number;
  lineHeight: number;
  weight: number;
  font: string;
};
type Tokens = {
  color: Record<string, ColorPair>;
  tagPalette: Record<string, { canonical: string; token: string }>;
  space: Record<string, number>;
  radius: Record<string, number>;
  font: Record<string, string>;
  type: Record<string, TypeStyle>;
  icon: Record<string, number>;
  stroke: Record<string, number>;
  opacity: Record<string, number>;
  layer: Record<string, number>;
  motion: Record<string, number | string>;
  shadow: Record<string, ColorPair>;
};
type ContrastRow = {
  theme: Theme;
  foreground: string;
  background: string;
  ratio: number;
  threshold: number;
  interfaceThreshold: number;
};

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const packageDirectory = resolve(scriptDirectory, '..');
const defaultKotlinPackage = 'app.chernovik.notes.ui.tokens';
const colorPattern = /^#[\da-f]{6}$/i;
const easingPattern =
  /^cubic-bezier\(\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*(-?(?:\d+(?:\.\d+)?|\.\d+))\s*\)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateTokens(value: unknown): asserts value is Tokens {
  if (!isRecord(value)) {
    throw new Error('tokens.json must contain a JSON object');
  }
  for (const section of [
    'color',
    'space',
    'radius',
    'font',
    'type',
    'icon',
    'stroke',
    'opacity',
    'layer',
    'motion',
    'shadow',
    'tagPalette',
  ]) {
    if (!isRecord(value[section])) {
      throw new Error(`tokens.json section "${section}" must be an object`);
    }
  }

  const colors = value.color;
  if (!isRecord(colors)) {
    throw new Error('tokens.json color section must be an object');
  }
  for (const [name, pair] of Object.entries(colors)) {
    if (
      !isRecord(pair) ||
      !colorPattern.test(String(pair.light)) ||
      !colorPattern.test(String(pair.dark))
    ) {
      throw new Error(
        `Color "${name}" must have light and dark values in #RRGGBB format`,
      );
    }
    const tagPalette = value.tagPalette;
    if (!isRecord(tagPalette)) {
      throw new Error('tokens.json tagPalette section must be an object');
    }
    const canonicalColors = new Set<string>();
    for (const [name, entry] of Object.entries(tagPalette)) {
      if (
        !isRecord(entry) ||
        typeof entry.canonical !== 'string' ||
        !colorPattern.test(entry.canonical) ||
        typeof entry.token !== 'string' ||
        !isRecord(colors[entry.token])
      ) {
        throw new Error(
          `Tag palette entry "${name}" must define a canonical color and color token`,
        );
      }
      const canonical = entry.canonical.toUpperCase();
      if (canonicalColors.has(canonical)) {
        throw new Error(
          `Tag palette canonical color "${canonical}" is repeated`,
        );
      }
      canonicalColors.add(canonical);
    }
  }

  const fonts = value.font;
  if (!isRecord(fonts)) {
    throw new Error('tokens.json font section must be an object');
  }
  for (const name of ['sans-weight-range', 'mono-weight-range']) {
    const range = fonts[name];
    const match =
      typeof range === 'string' ? /^(\d+)\s+(\d+)$/.exec(range) : null;
    if (
      !match ||
      Number(match[1]) > Number(match[2]) ||
      Number(match[1]) < 1 ||
      Number(match[2]) > 1000
    ) {
      throw new Error(
        `Token "font.${name}" must define a valid font-weight range`,
      );
    }
  }

  for (const section of [
    'space',
    'radius',
    'icon',
    'stroke',
    'layer',
  ] as const) {
    const values = value[section];
    if (!isRecord(values)) {
      throw new Error(`tokens.json section "${section}" must be an object`);
    }
    for (const [name, number] of Object.entries(values)) {
      if (
        typeof number !== 'number' ||
        !Number.isFinite(number) ||
        number <= 0
      ) {
        throw new Error(
          `Token "${section}.${name}" must be a positive finite number`,
        );
      }
    }
  }

  const opacity = value.opacity;
  if (!isRecord(opacity)) {
    throw new Error('tokens.json opacity section must be an object');
  }
  for (const [name, number] of Object.entries(opacity)) {
    if (
      typeof number !== 'number' ||
      !Number.isFinite(number) ||
      number < 0 ||
      number > 1
    ) {
      throw new Error(
        `Token "opacity.${name}" must be a finite number between 0 and 1 inclusive`,
      );
    }
  }

  const types = value.type;
  if (!isRecord(types)) {
    throw new Error('tokens.json type section must be an object');
  }
  for (const [name, style] of Object.entries(types)) {
    if (
      !isRecord(style) ||
      typeof style.size !== 'number' ||
      typeof style.lineHeight !== 'number' ||
      typeof style.weight !== 'number' ||
      typeof style.font !== 'string' ||
      !Number.isFinite(style.size) ||
      !Number.isFinite(style.lineHeight) ||
      !Number.isFinite(style.weight) ||
      !isRecord(value.font) ||
      typeof value.font[style.font] !== 'string'
    ) {
      throw new Error(
        `Typography token "${name}" must define valid size, lineHeight, weight and font`,
      );
    }
  }

  const motion = value.motion;
  if (!isRecord(motion) || typeof motion.easing !== 'string') {
    throw new Error('Motion tokens must contain an easing string');
  }
  for (const [name, duration] of Object.entries(motion)) {
    if (typeof duration === 'string') {
      if (duration !== 'linear' && !easingPattern.test(duration)) {
        throw new Error(
          `Motion token "${name}" must be a supported easing string`,
        );
      }
      if (!/^easing(?:-[a-z][a-z-]*)?$/.test(name)) {
        throw new Error(
          `Motion string token "${name}" must be an easing token`,
        );
      }
      continue;
    }
    if (
      typeof duration !== 'number' ||
      !Number.isFinite(duration) ||
      duration < 0
    ) {
      throw new Error(
        `Motion token "${name}" must be a non-negative finite duration`,
      );
    }
  }
  if (typeof motion.easing !== 'string' || !easingPattern.test(motion.easing)) {
    throw new Error('Motion tokens must contain a valid easing string');
  }

  const shadows = value.shadow;
  if (!isRecord(shadows)) {
    throw new Error('tokens.json shadow section must be an object');
  }
  for (const [name, pair] of Object.entries(shadows)) {
    if (
      !isRecord(pair) ||
      typeof pair.light !== 'string' ||
      typeof pair.dark !== 'string'
    ) {
      throw new Error(`Shadow token "${name}" must have light and dark values`);
    }
  }
}

function kebabToPascal(value: string): string {
  return value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

function kotlinName(value: string): string {
  return value
    .split('-')
    .map((part, index) =>
      index === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join('');
}

function kotlinEasing(value: string): string {
  if (value === 'linear') {
    return 'LinearEasing';
  }
  const match = easingPattern.exec(value);
  if (!match) {
    throw new Error(`Unsupported motion easing "${value}"`);
  }
  const values = match.slice(1).map((part) => `${Number(part)}f`);
  return `CubicBezierEasing(${values.join(', ')})`;
}

function kotlinColor(value: string): string {
  return `Color(0xFF${value.slice(1).toUpperCase()})`;
}

function cssArtifacts(tokens: Tokens): string {
  const lines = [
    ':root, [data-chernovik-theme="light"] {',
    ...Object.entries(tokens.color).map(
      ([name, pair]) => `  --chernovik-${name}: ${pair.light};`,
    ),
    ...Object.entries(tokens.space).map(
      ([name, value]) => `  --chernovik-${name}: ${value}px;`,
    ),
    ...Object.entries(tokens.radius).map(
      ([name, value]) => `  --chernovik-${name}: ${value}px;`,
    ),
    ...Object.entries(tokens.font).map(
      ([name, value]) => `  --chernovik-font-${name}: "${value}";`,
    ),
    ...Object.entries(tokens.type).flatMap(([name, style]) => [
      `  --chernovik-type-${name}-size: ${style.size}px;`,
      `  --chernovik-type-${name}-line-height: ${style.lineHeight};`,
      `  --chernovik-type-${name}-weight: ${style.weight};`,
      `  --chernovik-type-${name}-font: var(--chernovik-font-${style.font});`,
    ]),
    ...Object.entries(tokens.icon).map(
      ([name, value]) => `  --chernovik-icon-${name}: ${value}px;`,
    ),
    ...Object.entries(tokens.stroke).map(
      ([name, value]) => `  --chernovik-stroke-${name}: ${value}px;`,
    ),
    ...Object.entries(tokens.opacity).map(
      ([name, value]) => `  --chernovik-opacity-${name}: ${value};`,
    ),
    ...Object.entries(tokens.layer).map(
      ([name, value]) => `  --chernovik-layer-${name}: ${value};`,
    ),
    ...Object.entries(tokens.motion).map(([name, value]) =>
      typeof value === 'number'
        ? `  --chernovik-motion-${name}: ${value}ms;`
        : `  --chernovik-motion-${name}: ${value};`,
    ),
    ...Object.entries(tokens.shadow).map(
      ([name, pair]) => `  --chernovik-shadow-${name}: ${pair.light};`,
    ),
    '}',
    '',
    ':root[data-theme="dark"], [data-chernovik-theme="dark"] {',
    ...Object.entries(tokens.color).map(
      ([name, pair]) => `  --chernovik-${name}: ${pair.dark};`,
    ),
    ...Object.entries(tokens.shadow).map(
      ([name, pair]) => `  --chernovik-shadow-${name}: ${pair.dark};`,
    ),
    '}',
    '',
    '@media (prefers-color-scheme: dark) {',
    '  :root:not([data-theme="light"]) {',
    ...Object.entries(tokens.color).map(
      ([name, pair]) => `    --chernovik-${name}: ${pair.dark};`,
    ),
    ...Object.entries(tokens.shadow).map(
      ([name, pair]) => `    --chernovik-shadow-${name}: ${pair.dark};`,
    ),
    '  }',
    '}',
    '',
  ];
  return lines.join('\n');
}

function typescriptArtifacts(tokens: Tokens): string {
  return `export const tokens = ${JSON.stringify(tokens, null, 2)} as const;\n\nexport type Tokens = typeof tokens;\n`;
}

function kotlinArtifacts(tokens: Tokens, packageName: string): string {
  const colors = (theme: Theme): string =>
    `    val ${theme} = Palette(\n${Object.entries(tokens.color)
      .map(
        ([name, pair]) =>
          `        ${kotlinName(name)} = ${kotlinColor(pair[theme])},`,
      )
      .join('\n')}\n    )`;
  const spacing = Object.entries(tokens.space)
    .map(([name, value]) => `    val ${kebabToPascal(name)} = ${value}.dp`)
    .join('\n');
  const radius = Object.entries(tokens.radius)
    .map(([name, value]) => `    val ${kebabToPascal(name)} = ${value}.dp`)
    .join('\n');
  const typeStyles = Object.entries(tokens.type)
    .flatMap(([name, style]) => {
      const key = kebabToPascal(name);
      return [
        `    val ${key}Size = ${style.size}.sp`,
        `    val ${key}LineHeight = ${(style.size * style.lineHeight).toFixed(2).replace(/\.?0+$/, '')}.sp`,
      ];
    })
    .join('\n');
  const motion = Object.entries(tokens.motion)
    .map(([name, value]) =>
      typeof value === 'number'
        ? `    const val ${kebabToPascal(name)}Millis = ${value}`
        : `    val ${kotlinName(name)} = ${kotlinEasing(value)}`,
    )
    .join('\n');
  return `package ${packageName}

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object ChernovikColors {
    data class Palette(
${Object.keys(tokens.color)
  .map(
    (name, index, entries) =>
      `        val ${kotlinName(name)}: Color${index < entries.length - 1 ? ',' : ''}`,
  )
  .join('\n')}
    )

${colors('light')}

${colors('dark')}
}

object ChernovikTagColorPalette {
    data class Entry(val canonical: String, val light: Color, val dark: Color)

    val entries = listOf(
${Object.values(tokens.tagPalette)
  .map(
    ({ canonical, token }) =>
      `        Entry("${canonical}", ${kotlinColor(tokens.color[token]!.light)}, ${kotlinColor(tokens.color[token]!.dark)}),`,
  )
  .join('\n')}
    )
}

object ChernovikSpacing {
${spacing}
}

object ChernovikRadius {
${radius}
}

object ChernovikStroke {
${Object.entries(tokens.stroke)
  .map(([name, value]) => `    val ${kebabToPascal(name)} = ${value}.dp`)
  .join('\n')}
}

object ChernovikOpacity {
${Object.entries(tokens.opacity)
  .map(([name, value]) => `    const val ${kebabToPascal(name)} = ${value}f`)
  .join('\n')}
}

object ChernovikLayer {
${Object.entries(tokens.layer)
  .map(([name, value]) => `    const val ${kebabToPascal(name)} = ${value}`)
  .join('\n')}
}

object ChernovikFont {
${Object.entries(tokens.font)
  .map(([name, value]) => `    const val ${kebabToPascal(name)} = "${value}"`)
  .join('\n')}
}

object ChernovikType {
${typeStyles}
}

object ChernovikMotion {
${motion}
}
`;
}

function artifactMap(
  tokens: Tokens,
  packageName: string,
): Record<string, string> {
  return {
    'tokens.css': cssArtifacts(tokens),
    'tokens.ts': typescriptArtifacts(tokens),
    'kotlin/ChernovikTokens.kt': kotlinArtifacts(tokens, packageName),
  };
}

function parsePackageName(args: string[]): string {
  const packageIndex = args.indexOf('--package');
  if (packageIndex === -1) {
    return defaultKotlinPackage;
  }
  const packageName = args[packageIndex + 1];
  if (!packageName || !/^[a-zA-Z_]\w*(\.[a-zA-Z_]\w*)*$/.test(packageName)) {
    throw new Error('Expected a valid Kotlin package name after --package');
  }
  return packageName;
}

async function loadTokens(): Promise<Tokens> {
  const source = await readFile(join(packageDirectory, 'tokens.json'), 'utf8');
  const value: unknown = JSON.parse(source);
  validateTokens(value);
  return value;
}

async function writeArtifacts(
  outputDirectory: string,
  artifacts: Record<string, string>,
): Promise<void> {
  for (const [name, contents] of Object.entries(artifacts)) {
    const path = join(outputDirectory, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents, 'utf8');
  }
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? listFiles(path) : [path];
    }),
  );
  return nested.flat().sort();
}

async function checkArtifacts(
  artifacts: Record<string, string>,
): Promise<void> {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'chernovik-tokens-'));
  try {
    await writeArtifacts(temporaryDirectory, artifacts);
    const expectedFiles = Object.keys(artifacts).sort();
    const actualFiles = (await listFiles(temporaryDirectory))
      .map((path) => relative(temporaryDirectory, path))
      .sort();
    const changed: string[] = [];

    for (const name of new Set([...expectedFiles, ...actualFiles])) {
      const generated = await readFile(
        join(temporaryDirectory, name),
        'utf8',
      ).catch((error: unknown) => {
        if (isRecord(error) && error.code === 'ENOENT') {
          return undefined;
        }
        throw error;
      });
      const committed = await readFile(
        join(packageDirectory, 'generated', name),
        'utf8',
      ).catch((error: unknown) => {
        if (isRecord(error) && error.code === 'ENOENT') {
          return undefined;
        }
        throw error;
      });
      if (generated !== committed) {
        changed.push(name);
      }
    }

    if (changed.length > 0) {
      throw new Error(
        `Generated tokens are out of date: ${changed.join(', ')}. Run pnpm generate.`,
      );
    }
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

function hexToLinear(hex: string): number[] {
  const channels = [1, 3, 5].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  return channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
}

function luminance(hex: string): number {
  const channels = hexToLinear(hex);
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

export function contrastRatio(first: string, second: string): number {
  return Number(contrastRatioPrecise(first, second).toFixed(2));
}

export function contrastRatioPrecise(first: string, second: string): number {
  const firstLuminance = luminance(first);
  const secondLuminance = luminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

export function contrastRows(tokens: Tokens): ContrastRow[] {
  const backgrounds = ['bg-canvas', 'bg-surface', 'bg-subtle', 'accent-muted'];
  const columnBackgrounds = ['bg-navigation', 'bg-list', 'bg-editor'];
  const rows: ContrastRow[] = [];
  for (const theme of ['light', 'dark'] as const) {
    for (const [foregrounds, threshold] of [
      [
        [
          'text-primary',
          'text-secondary',
          'accent-primary-text',
          'accent-hover-text',
        ],
        4.5,
      ],
      [['accent-primary', 'accent-hover'], 3],
    ] as const) {
      for (const foreground of foregrounds) {
        for (const background of backgrounds) {
          rows.push({
            theme,
            foreground,
            background,
            ratio: contrastRatio(
              tokens.color[foreground]![theme],
              tokens.color[background]![theme],
            ),
            threshold,
            interfaceThreshold: 3,
          });
        }
      }
    }
    for (const foreground of [
      'text-primary',
      'text-secondary',
      'text-secondary-strong',
      'accent-primary-text',
      'accent-hover-text',
    ]) {
      for (const background of columnBackgrounds) {
        rows.push({
          theme,
          foreground,
          background,
          ratio: contrastRatio(
            tokens.color[foreground]![theme],
            tokens.color[background]![theme],
          ),
          threshold: 4.5,
          interfaceThreshold: 3,
        });
      }
    }
    for (const { token: foreground } of Object.values(tokens.tagPalette)) {
      for (const background of [
        'bg-navigation',
        'bg-list',
        'nav-item-selected',
        'card-hover',
        'card-pressed',
      ]) {
        rows.push({
          theme,
          foreground,
          background,
          ratio: contrastRatio(
            tokens.color[foreground]![theme],
            tokens.color[background]![theme],
          ),
          threshold: 3,
          interfaceThreshold: 3,
        });
      }
    }
    for (const [foreground, background] of [
      ['text-primary', 'nav-item-selected'],
      ['text-primary', 'card-hover'],
      ['text-primary', 'card-pressed'],
      ['text-secondary-strong', 'card-hover'],
    ]) {
      rows.push({
        theme,
        foreground: foreground ?? '',
        background: background ?? '',
        ratio: contrastRatio(
          tokens.color[foreground ?? '']![theme],
          tokens.color[background ?? '']![theme],
        ),
        threshold: 4.5,
        interfaceThreshold: 3,
      });
    }
    for (const foreground of ['accent-primary', 'accent-hover']) {
      for (const background of columnBackgrounds) {
        rows.push({
          theme,
          foreground,
          background,
          ratio: contrastRatio(
            tokens.color[foreground]![theme],
            tokens.color[background]![theme],
          ),
          threshold: 3,
          interfaceThreshold: 3,
        });
      }
    }
    for (const background of ['nav-item-selected', 'card-pressed']) {
      rows.push({
        theme,
        foreground: 'accent-primary-text',
        background,
        ratio: contrastRatio(
          tokens.color['accent-primary-text']![theme],
          tokens.color[background]![theme],
        ),
        threshold: 3,
        interfaceThreshold: 3,
      });
    }
    for (const background of [
      'accent-solid',
      'accent-solid-hover',
      'accent-solid-pressed',
    ]) {
      rows.push({
        theme,
        foreground: 'text-on-accent',
        background,
        ratio: contrastRatio(
          tokens.color['text-on-accent']![theme],
          tokens.color[background]![theme],
        ),
        threshold: 4.5,
        interfaceThreshold: 3,
      });
    }
  }
  return rows;
}

export async function generateArtifacts(): Promise<Record<string, string>> {
  const tokens = await loadTokens();
  return artifactMap(tokens, defaultKotlinPackage);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const packageName = parsePackageName(args);
  const tokens = await loadTokens();
  const artifacts = artifactMap(tokens, packageName);
  if (command === 'check') {
    await checkArtifacts(artifacts);
    console.log('Generated tokens match tokens.json.');
    return;
  }
  if (command !== 'generate') {
    throw new Error(
      'Usage: node scripts/generate.ts <generate|check> [--package package.name]',
    );
  }
  await writeArtifacts(join(packageDirectory, 'generated'), artifacts);
  console.log('Generated tokens.css, tokens.ts and kotlin/ChernovikTokens.kt.');
}

const invokedFile = process.argv[1];
if (invokedFile && resolve(invokedFile) === fileURLToPath(import.meta.url)) {
  await main();
}
