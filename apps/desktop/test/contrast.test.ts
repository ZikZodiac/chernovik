import { describe, expect, it } from 'vitest';

import {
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
});
