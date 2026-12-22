import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDerivedMetadataBackfillRunner } from '../src/main/derived-metadata-backfill.js';

describe('derived metadata backfill runner', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries a failed database batch after one second', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const runBatch = vi.fn(() => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('Injected database failure.');
      }
      return { processed: 1, failed: 0, remaining: 0 };
    });
    const onSkippedNotes = vi.fn();
    const onStopped = vi.fn();
    const runner = createDerivedMetadataBackfillRunner({
      runBatch,
      onSkippedNotes,
      onStopped,
    });

    runner.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(runBatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(runBatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(runBatch).toHaveBeenCalledTimes(2);
    expect(onSkippedNotes).not.toHaveBeenCalled();
    expect(onStopped).not.toHaveBeenCalled();
    runner.close();
  });

  it('stops after five consecutive failed batches', async () => {
    vi.useFakeTimers();
    const runBatch = vi.fn(() => {
      throw new Error('Injected database failure.');
    });
    const onStopped = vi.fn();
    const runner = createDerivedMetadataBackfillRunner({
      runBatch,
      onSkippedNotes: vi.fn(),
      onStopped,
    });

    runner.start();
    await vi.advanceTimersByTimeAsync(0);
    for (let retry = 0; retry < 4; retry += 1) {
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(runBatch).toHaveBeenCalledTimes(5);
    expect(onStopped).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(runBatch).toHaveBeenCalledTimes(5);
    runner.close();
  });
});
