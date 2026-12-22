export interface NavigationWindowRange {
  startIndex: number;
  endIndex: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
}

export function getNavigationWindowRange(
  scrollTop: number,
  viewportHeight: number,
  itemCount: number,
  itemHeight: number,
  overscan = 10,
): NavigationWindowRange {
  if (!Number.isFinite(itemHeight) || itemHeight <= 0) {
    throw new RangeError('Navigation item height must be a positive number.');
  }
  if (!Number.isInteger(itemCount) || itemCount < 0) {
    throw new RangeError(
      'Navigation item count must be a non-negative integer.',
    );
  }
  if (!Number.isInteger(overscan) || overscan < 0) {
    throw new RangeError('Navigation overscan must be a non-negative integer.');
  }
  if (itemCount === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    };
  }

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    const endIndex = Math.min(itemCount, 50);
    return {
      startIndex: 0,
      endIndex,
      topSpacerHeight: 0,
      bottomSpacerHeight: (itemCount - endIndex) * itemHeight,
    };
  }

  const maxScrollTop = Math.max(0, itemCount * itemHeight - viewportHeight);
  const safeScrollTop = Math.min(
    maxScrollTop,
    Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0),
  );
  const startIndex = Math.max(
    0,
    Math.floor(safeScrollTop / itemHeight) - overscan,
  );
  const endIndex = Math.min(
    itemCount,
    Math.ceil((safeScrollTop + viewportHeight) / itemHeight) + overscan,
  );

  return {
    startIndex,
    endIndex,
    topSpacerHeight: startIndex * itemHeight,
    bottomSpacerHeight: (itemCount - endIndex) * itemHeight,
  };
}
