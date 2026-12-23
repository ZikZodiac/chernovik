import { describe, expect, it } from 'vitest';
import { tokens } from '@chernovik/tokens/tokens';

import {
  auditContrast,
  contrastRatio,
  meetsContrastThreshold,
} from '../src/shared/contrast.js';

describe('WCAG contrast calculations', () => {
  it('calculates black on white as 21:1', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBe(21);
  });

  it('handles colors on either side of the 4.5:1 text threshold', () => {
    expect(meetsContrastThreshold('#767676', '#FFFFFF', 4.5)).toBe(true);
    expect(meetsContrastThreshold('#777777', '#FFFFFF', 4.5)).toBe(false);
  });

  it('limits reported exceptions to decorative dividers and button fill states', () => {
    const results = auditContrast(tokens);

    expect(results.every((result) => result.knownException)).toBe(true);
    expect(
      results.filter(
        (result) => result.exceptionReason === 'декоративный разделитель',
      ),
    ).toHaveLength(6);
    expect(
      results.filter(
        (result) => result.exceptionReason === 'состояние заливки',
      ),
    ).toHaveLength(7);
    expect(
      results.some(
        (result) =>
          result.foreground === 'text-on-accent' &&
          ['accent-primary', 'accent-hover'].includes(result.background),
      ),
    ).toBe(false);
  });

  it('keeps search highlight text readable on every list/editor background', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const background of [
        'bg-list',
        'card-hover',
        'card-pressed',
        'bg-editor',
        'search-highlight-bg',
      ] as const) {
        expect(
          contrastRatio(
            tokens.color['search-highlight-text'][theme],
            tokens.color[background][theme],
          ),
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
