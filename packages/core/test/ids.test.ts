import { describe, expect, it } from 'vitest';
import { createNoteIdGenerator, isNoteId } from '../src/index.js';

function fixedRandom(value: number) {
  return {
    fill(bytes: Uint8Array) {
      bytes.fill(value);
    },
  };
}

describe('note IDs', () => {
  it('creates deterministic lowercase UUIDv7 IDs from injected sources', () => {
    const createGenerator = () =>
      createNoteIdGenerator({
        clock: { now: () => 1_700_000_000_000 },
        random: fixedRandom(0),
      });
    const first = createGenerator()();
    const second = createGenerator()();

    expect(first).toBe(second);
    expect(isNoteId(first)).toBe(true);
    expect(first).toBe(first.toLowerCase());
  });

  it('increments IDs monotonically for 1000 calls with a frozen clock', () => {
    const nextId = createNoteIdGenerator({
      clock: { now: () => 1_700_000_000_000 },
      random: fixedRandom(0),
    });
    const ids = Array.from({ length: 1000 }, () => nextId());

    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps state independent between generators sharing the same sources', () => {
    const clock = { now: () => 1_700_000_000_000 };
    const random = fixedRandom(0);
    const firstGenerator = createNoteIdGenerator({ clock, random });
    const secondGenerator = createNoteIdGenerator({ clock, random });

    const firstId = firstGenerator();
    const secondId = secondGenerator();

    expect(secondId).toBe(firstId);
    expect(firstGenerator() > firstId).toBe(true);
    expect(secondGenerator() > secondId).toBe(true);
  });

  it('keeps IDs monotonic and holds the last timestamp if the clock moves backwards', () => {
    let timestamp = 1_700_000_000_001;
    const clock = { now: () => timestamp };
    const nextId = createNoteIdGenerator({
      clock,
      random: fixedRandom(0),
    });
    const first = nextId();
    timestamp -= 1;
    const second = nextId();
    const third = nextId();

    expect(second > first).toBe(true);
    expect(third > second).toBe(true);
    expect(getTimestamp(second)).toBe(getTimestamp(first));
  });

  it('advances the UUIDv7 timestamp when the monotonic counter overflows', () => {
    const nextId = createNoteIdGenerator({
      clock: { now: () => 1_700_000_000_000 },
      random: fixedRandom(0xff),
    });
    const first = nextId();
    const second = nextId();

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
