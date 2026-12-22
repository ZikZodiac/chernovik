import { afterEach, describe, expect, it, vi } from 'vitest';

import { getLocalDayRange } from '../src/shared/navigation-time.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getLocalDayRange', () => {
  it('uses local calendar midnights across daylight-saving transitions', () => {
    vi.stubEnv('TZ', 'America/New_York');

    const springForward = getLocalDayRange(new Date(2026, 2, 8, 12));
    const fallBack = getLocalDayRange(new Date(2026, 10, 1, 12));

    expect(springForward.to - springForward.from).toBe(23 * 60 * 60 * 1000);
    expect(fallBack.to - fallBack.from).toBe(25 * 60 * 60 * 1000);
    expect(new Date(springForward.from).getHours()).toBe(0);
    expect(new Date(springForward.to).getHours()).toBe(0);
  });
});
