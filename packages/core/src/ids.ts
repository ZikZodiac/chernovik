const UUID_TIMESTAMP_MAX = 0xffffffffffff;
const UUID_RANDOM_BITS = 74n;
const UUID_RANDOM_MAX = (1n << UUID_RANDOM_BITS) - 1n;
const UUID_RANDOM_LOW_BITS = (1n << 62n) - 1n;

export interface Clock {
  now(): number;
}

export interface RandomSource {
  fill(bytes: Uint8Array): void;
}

interface GeneratorState {
  timestamp: number;
  counter: bigint;
}

const stateByRandomSource = new WeakMap<RandomSource, GeneratorState>();

export function generateNoteId(clock: Clock, random: RandomSource): string {
  const now = clock.now();
  if (!Number.isSafeInteger(now) || now < 0 || now > UUID_TIMESTAMP_MAX) {
    throw new RangeError('Clock value must fit the UUIDv7 timestamp field.');
  }

  const previous = stateByRandomSource.get(random);
  let timestamp = Math.max(now, previous?.timestamp ?? now);
  let counter: bigint;

  if (previous !== undefined && timestamp === previous.timestamp) {
    counter = previous.counter + 1n;
    if (counter > UUID_RANDOM_MAX) {
      timestamp += 1;
      counter = randomCounter(random);
    }
  } else {
    counter = randomCounter(random);
  }

  if (timestamp > UUID_TIMESTAMP_MAX) {
    throw new RangeError('UUIDv7 timestamp exceeds its 48-bit range.');
  }

  stateByRandomSource.set(random, { timestamp, counter });

  const timestampHex = timestamp.toString(16).padStart(12, '0');
  const randomA = (counter >> 62n).toString(16).padStart(3, '0');
  const randomB = counter & UUID_RANDOM_LOW_BITS & ((1n << 60n) - 1n);
  const variant = Number((counter & UUID_RANDOM_LOW_BITS) >> 60n) | 0x8;
  const randomBHex = randomB.toString(16).padStart(15, '0');

  return `${timestampHex.slice(0, 8)}-${timestampHex.slice(8)}-7${randomA}-${variant.toString(16)}${randomBHex.slice(0, 3)}-${randomBHex.slice(3)}`;
}

export function isNoteId(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
    s,
  );
}

function randomCounter(random: RandomSource): bigint {
  const bytes = new Uint8Array(10);
  random.fill(bytes);
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return BigInt(`0x${hex}`) & UUID_RANDOM_MAX;
}
