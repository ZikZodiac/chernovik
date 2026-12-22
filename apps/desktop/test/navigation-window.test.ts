import { describe, expect, it } from 'vitest';

import { getNavigationWindowRange } from '../src/renderer/ui/navigation-window.js';

describe('getNavigationWindowRange', () => {
  it('includes the viewport and overscan, with spacer heights', () => {
    expect(getNavigationWindowRange(1_600, 128, 100, 32)).toEqual({
      startIndex: 40,
      endIndex: 64,
      topSpacerHeight: 1_280,
      bottomSpacerHeight: 1_152,
    });
  });

  it('clamps a near-end viewport to the final item', () => {
    expect(getNavigationWindowRange(10_000, 128, 100, 32)).toEqual({
      startIndex: 86,
      endIndex: 100,
      topSpacerHeight: 2_752,
      bottomSpacerHeight: 0,
    });
  });

  it('uses the first 50 items when the viewport has no measurable height', () => {
    expect(getNavigationWindowRange(0, 0, 2_000, 32)).toEqual({
      startIndex: 0,
      endIndex: 50,
      topSpacerHeight: 0,
      bottomSpacerHeight: 62_400,
    });
  });

  it('returns an empty range for an empty tree', () => {
    expect(getNavigationWindowRange(0, 400, 0, 32)).toEqual({
      startIndex: 0,
      endIndex: 0,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    });
  });

  it('rejects invalid item dimensions', () => {
    expect(() => getNavigationWindowRange(0, 100, 5, 0)).toThrow(RangeError);
    expect(() => getNavigationWindowRange(0, 100, -1, 32)).toThrow(RangeError);
  });
});
