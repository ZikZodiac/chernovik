import { describe, expect, it } from 'vitest';
import { generateNoteId, isNoteId } from '../src/ids.js';

function fixedRandom(value: number) {
  return {
    fill(bytes: Uint8Array) {
      bytes.fill(value);
    },
  };
}

describe('note IDs', () => {
  it('creates deterministic lowercase UUIDv7 IDs from injected sources', () => {
    const clock = { now: () => 1_700_000_000_000 };
    const first = generateNoteId(clock, fixedRandom(0));
    const second = generateNoteId(clock, fixedRandom(0));

    expect(first).toBe(second);
    expect(isNoteId(first)).toBe(true);
    expect(first).toBe(first.toLowerCase());
  });

  it('increments the UUIDv7 counter monotonically within one millisecond', () => {
    const clock = { now: () => 1_700_000_000_000 };
    const random = fixedRandom(0);
    const ids = Array.from({ length: 100 }, () =>
      generateNoteId(clock, random),
    );

    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps IDs monotonic and holds the last timestamp if the clock moves backwards', () => {
    let timestamp = 1_700_000_000_001;
    const clock = { now: () => timestamp };
    const random = fixedRandom(0);
    const first = generateNoteId(clock, random);
    timestamp -= 1;
    const second = generateNoteId(clock, random);
    const third = generateNoteId(clock, random);

    expect(second > first).toBe(true);
    expect(third > second).toBe(true);
    expect(getTimestamp(second)).toBe(getTimestamp(first));
  });

  it('advances the UUIDv7 timestamp when the monotonic counter overflows', () => {
    const clock = { now: () => 1_700_000_000_000 };
    const random = fixedRandom(0xff);
    const first = generateNoteId(clock, random);
    const second = generateNoteId(clock, random);

    expect(second > first).toBe(true);
    expect(getTimestamp(second)).toBe(getTimestamp(first) + 1);
  });

  it('rejects IDs that are not lowercase UUIDv7 values', () => {
    expect(isNoteId('018bcfe5-6800-7000-8000-000000000001')).toBe(true);
    expect(isNoteId('018BCFE5-6800-7000-8000-000000000001')).toBe(false);
    expect(isNoteId('018bcfe5-6800-4000-8000-000000000001')).toBe(false);
  });
});

function getTimestamp(id: string): number {
  return Number.parseInt(`${id.slice(0, 8)}${id.slice(9, 13)}`, 16);
}
