type Theme = 'light' | 'dark';
type ColorTokens = Record<string, Record<Theme, string>>;

export interface ContrastTokens {
  color: ColorTokens;
}

interface PairSpec {
  foreground: string;
  background: string;
  threshold: number;
}

interface ContrastResult extends PairSpec {
  theme: Theme;
  foregroundValue: string;
  backgroundValue: string;
  ratio: number;
  knownException: boolean;
}

const backgroundTokens = ['bg-canvas', 'bg-surface', 'bg-subtle'] as const;
const textTokens = [
  'text-primary',
  'text-secondary',
  'text-secondary-strong',
] as const;

const pairSpecs: PairSpec[] = [
  ...textTokens.flatMap((foreground) =>
    backgroundTokens.map((background) => ({
      foreground,
      background,
      threshold: 4.5,
    })),
  ),
  ...backgroundTokens.map((background) => ({
    foreground: 'text-primary',
    background,
    threshold: 3,
  })),
  ...[
    'accent-primary',
    'accent-hover',
    'accent-solid',
    'accent-solid-hover',
    'accent-solid-pressed',
  ].map((background) => ({
    foreground: 'text-on-accent',
    background,
    threshold: 4.5,
  })),
  ...[
    'accent-primary',
    'accent-hover',
    'accent-solid',
    'accent-solid-hover',
    'accent-solid-pressed',
    'border-subtle',
  ].flatMap((foreground) =>
    backgroundTokens.map((background) => ({
      foreground,
      background,
      threshold: 3,
    })),
  ),
  ...['accent-primary-text', 'accent-hover-text'].flatMap((foreground) =>
    backgroundTokens.map((background) => ({
      foreground,
      background,
      threshold: 4.5,
    })),
  ),
  ...backgroundTokens.map((background) => ({
    foreground: 'accent-primary-text',
    background,
    threshold: 3,
  })),
  ...['success', 'warning', 'error', 'info'].flatMap((foreground) =>
    backgroundTokens.map((background) => ({
      foreground,
      background,
      threshold: 3,
    })),
  ),
  ...[
    ['success', 'success-muted'],
    ['warning', 'warning-muted'],
    ['error', 'error-muted'],
    ['info', 'info-muted'],
  ].map(([foreground, background]) => ({
    foreground: foreground ?? '',
    background: background ?? '',
    threshold: 4.5,
  })),
];

const knownExceptions = [
  ['light', 'text-secondary', 'bg-canvas', '#85827C', '#FAF9F6'],
  ['light', 'text-secondary', 'bg-surface', '#85827C', '#FFFFFF'],
  ['light', 'text-secondary', 'bg-subtle', '#85827C', '#F0EEE9'],
  ['light', 'text-on-accent', 'accent-primary', '#FFFFFF', '#DE4C4F'],
  ['light', 'border-subtle', 'bg-canvas', '#E5E1DA', '#FAF9F6'],
  ['light', 'border-subtle', 'bg-surface', '#E5E1DA', '#FFFFFF'],
  ['light', 'border-subtle', 'bg-subtle', '#E5E1DA', '#F0EEE9'],
  ['light', 'success', 'success-muted', '#2B8251', '#E6F4EC'],
  ['light', 'warning', 'warning-muted', '#A56411', '#FFF2D8'],
  ['light', 'error', 'error-muted', '#D33939', '#FCE8E7'],
  ['light', 'info', 'info-muted', '#3679A0', '#E7F2F8'],
  ['dark', 'text-secondary', 'bg-subtle', '#99978F', '#32322E'],
  ['dark', 'text-on-accent', 'accent-primary', '#FFFFFF', '#E45B5D'],
  ['dark', 'text-on-accent', 'accent-hover', '#FFFFFF', '#F06B6D'],
  ['dark', 'accent-solid', 'bg-subtle', '#C94145', '#32322E'],
  ['dark', 'accent-solid-hover', 'bg-canvas', '#B53A3E', '#1D1D1B'],
  ['dark', 'accent-solid-hover', 'bg-surface', '#B53A3E', '#272724'],
  ['dark', 'accent-solid-hover', 'bg-subtle', '#B53A3E', '#32322E'],
  ['dark', 'accent-solid-pressed', 'bg-canvas', '#A93337', '#1D1D1B'],
  ['dark', 'accent-solid-pressed', 'bg-surface', '#A93337', '#272724'],
  ['dark', 'accent-solid-pressed', 'bg-subtle', '#A93337', '#32322E'],
  ['dark', 'border-subtle', 'bg-canvas', '#3A3935', '#1D1D1B'],
  ['dark', 'border-subtle', 'bg-surface', '#3A3935', '#272724'],
  ['dark', 'border-subtle', 'bg-subtle', '#3A3935', '#32322E'],
] as const;

export const contrastPairCount = pairSpecs.length * 2;

export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

export function meetsContrastThreshold(
  foreground: string,
  background: string,
  threshold: number,
): boolean {
  return contrastRatio(foreground, background) >= threshold;
}

export function auditContrast(tokens: ContrastTokens): ContrastResult[] {
  const results: ContrastResult[] = [];
  for (const theme of ['light', 'dark'] as const) {
    for (const spec of pairSpecs) {
      const foregroundValue = tokens.color[spec.foreground]?.[theme];
      const backgroundValue = tokens.color[spec.background]?.[theme];
      if (!foregroundValue || !backgroundValue) {
        throw new Error(
          `Missing contrast token for ${spec.foreground} on ${spec.background} (${theme}).`,
        );
      }
      const ratio = contrastRatio(foregroundValue, backgroundValue);
      if (ratio >= spec.threshold) {
        continue;
      }
      const knownException = knownExceptions.some(
        ([
          exceptionTheme,
          foreground,
          background,
          expectedForeground,
          expectedBackground,
        ]) =>
          exceptionTheme === theme &&
          foreground === spec.foreground &&
          background === spec.background &&
          expectedForeground === foregroundValue &&
          expectedBackground === backgroundValue,
      );
      results.push({
        ...spec,
        theme,
        foregroundValue,
        backgroundValue,
        ratio,
        knownException,
      });
    }
  }
  return results;
}

function relativeLuminance(hexColor: string): number {
  const channels = [1, 3, 5].map(
    (start) => Number.parseInt(hexColor.slice(start, start + 2), 16) / 255,
  );
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  const red = linear[0];
  const green = linear[1];
  const blue = linear[2];
  if (red === undefined || green === undefined || blue === undefined) {
    throw new Error(`Invalid hexadecimal color: ${hexColor}`);
  }
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
