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
  exceptionReason: string | null;
}

interface ContrastException {
  theme: Theme;
  foreground: string;
  background: string;
  ratio: number;
  reason: string;
}

const backgroundTokens = ['bg-canvas', 'bg-surface', 'bg-subtle'] as const;
const columnBackgroundTokens = [
  'bg-navigation',
  'bg-list',
  'bg-editor',
] as const;
const textTokens = [
  'text-primary',
  'text-secondary',
  'text-secondary-strong',
] as const;
const tagColorTokens = [
  'tag-red',
  'tag-orange',
  'tag-yellow',
  'tag-green',
  'tag-blue',
  'tag-purple',
  'tag-pink',
  'tag-teal',
] as const;

const pairSpecs: PairSpec[] = [
  ...tagColorTokens.flatMap((foreground) =>
    [
      'bg-navigation',
      'bg-list',
      'nav-item-selected',
      'card-hover',
      'card-pressed',
    ].map((background) => ({
      foreground,
      background,
      threshold: 3,
    })),
  ),
  ...textTokens.flatMap((foreground) =>
    backgroundTokens.map((background) => ({
      foreground,
      background,
      threshold: 4.5,
    })),
  ),
  ...[...textTokens, 'accent-primary-text', 'accent-hover-text'].flatMap(
    (foreground) =>
      columnBackgroundTokens.map((background) => ({
        foreground,
        background,
        threshold: 4.5,
      })),
  ),
  ...[
    ['text-primary', 'nav-item-selected'],
    ['text-primary', 'card-hover'],
    ['text-primary', 'card-pressed'],
    ['text-secondary-strong', 'card-hover'],
  ].map(([foreground, background]) => ({
    foreground: foreground ?? '',
    background: background ?? '',
    threshold: 4.5,
  })),
  ...[
    'bg-list',
    'card-hover',
    'card-pressed',
    'bg-editor',
    'search-highlight-bg',
  ].map((background) => ({
    foreground: 'search-highlight-text',
    background,
    threshold: 4.5,
  })),
  ...backgroundTokens.map((background) => ({
    foreground: 'text-primary',
    background,
    threshold: 3,
  })),
  ...['accent-solid', 'accent-solid-hover', 'accent-solid-pressed'].map(
    (background) => ({
      foreground: 'text-on-accent',
      background,
      threshold: 4.5,
    }),
  ),
  ...[
    'accent-primary',
    'accent-hover',
    'accent-solid',
    'accent-solid-hover',
    'accent-solid-pressed',
    'border-subtle',
    'border-control',
  ].flatMap((foreground) =>
    backgroundTokens.map((background) => ({
      foreground,
      background,
      threshold: 3,
    })),
  ),
  ...['accent-primary', 'accent-hover'].flatMap((foreground) =>
    columnBackgroundTokens.map((background) => ({
      foreground,
      background,
      threshold: 3,
    })),
  ),
  ...['nav-item-selected', 'card-pressed'].map((background) => ({
    foreground: 'accent-primary-text',
    background,
    threshold: 3,
  })),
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

const knownExceptions: readonly ContrastException[] = [
  // These dividers do not identify interactive controls.
  {
    theme: 'light',
    foreground: 'border-subtle',
    background: 'bg-canvas',
    ratio: 1.24,
    reason: 'декоративный разделитель',
  },
  {
    theme: 'light',
    foreground: 'border-subtle',
    background: 'bg-surface',
    ratio: 1.3,
    reason: 'декоративный разделитель',
  },
  {
    theme: 'light',
    foreground: 'border-subtle',
    background: 'bg-subtle',
    ratio: 1.12,
    reason: 'декоративный разделитель',
  },
  {
    theme: 'dark',
    foreground: 'border-subtle',
    background: 'bg-canvas',
    ratio: 1.46,
    reason: 'декоративный разделитель',
  },
  {
    theme: 'dark',
    foreground: 'border-subtle',
    background: 'bg-surface',
    ratio: 1.3,
    reason: 'декоративный разделитель',
  },
  {
    theme: 'dark',
    foreground: 'border-subtle',
    background: 'bg-subtle',
    ratio: 1.11,
    reason: 'декоративный разделитель',
  },
  // Fill states are distinguished by their state change and the focus ring.
  {
    theme: 'dark',
    foreground: 'accent-solid',
    background: 'bg-subtle',
    ratio: 2.65,
    reason: 'состояние заливки',
  },
  {
    theme: 'dark',
    foreground: 'accent-solid-hover',
    background: 'bg-canvas',
    ratio: 2.93,
    reason: 'состояние заливки',
  },
  {
    theme: 'dark',
    foreground: 'accent-solid-hover',
    background: 'bg-surface',
    ratio: 2.6,
    reason: 'состояние заливки',
  },
  {
    theme: 'dark',
    foreground: 'accent-solid-hover',
    background: 'bg-subtle',
    ratio: 2.23,
    reason: 'состояние заливки',
  },
  {
    theme: 'dark',
    foreground: 'accent-solid-pressed',
    background: 'bg-canvas',
    ratio: 2.59,
    reason: 'состояние заливки',
  },
  {
    theme: 'dark',
    foreground: 'accent-solid-pressed',
    background: 'bg-surface',
    ratio: 2.29,
    reason: 'состояние заливки',
  },
  {
    theme: 'dark',
    foreground: 'accent-solid-pressed',
    background: 'bg-subtle',
    ratio: 1.97,
    reason: 'состояние заливки',
  },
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
      const exception = knownExceptions.find(
        (candidate) =>
          candidate.theme === theme &&
          candidate.foreground === spec.foreground &&
          candidate.background === spec.background &&
          candidate.ratio === Number(ratio.toFixed(2)),
      );
      results.push({
        ...spec,
        theme,
        foregroundValue,
        backgroundValue,
        ratio,
        knownException: exception !== undefined,
        exceptionReason: exception?.reason ?? null,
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
