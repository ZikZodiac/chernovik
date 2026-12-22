import type { BackfillDerivedMetadataResult } from '@chernovik/core';

const MAX_CONSECUTIVE_FAILURES = 5;
const RETRY_DELAY_MS = 1_000;

export interface DerivedMetadataBackfillRunner {
  start(): void;
  close(): void;
}

export function createDerivedMetadataBackfillRunner({
  runBatch,
  onSkippedNotes,
  onStopped,
}: {
  runBatch: () => BackfillDerivedMetadataResult;
  onSkippedNotes: (failed: number) => void;
  onStopped: () => void;
}): DerivedMetadataBackfillRunner {
  let immediate: NodeJS.Immediate | undefined;
  let retryTimer: NodeJS.Timeout | undefined;
  let consecutiveFailures = 0;
  let started = false;
  let closed = false;

  function schedule(delayMs = 0): void {
    if (closed || immediate !== undefined || retryTimer !== undefined) {
      return;
    }
    if (delayMs === 0) {
      immediate = setImmediate(run);
    } else {
      retryTimer = setTimeout(run, delayMs);
    }
  }

  function run(): void {
    immediate = undefined;
    retryTimer = undefined;
    if (closed) {
      return;
    }

    let result: BackfillDerivedMetadataResult;
    try {
      result = runBatch();
    } catch {
      consecutiveFailures += 1;
      if (consecutiveFailures < MAX_CONSECUTIVE_FAILURES) {
        schedule(RETRY_DELAY_MS);
      } else {
        onStopped();
      }
      return;
    }

    consecutiveFailures = 0;
    if (result.failed > 0) {
      onSkippedNotes(result.failed);
    }
    if (result.remaining > 0) {
      schedule();
    }
  }

  return {
    start(): void {
      if (started || closed) {
        return;
      }
      started = true;
      schedule();
    },
    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      if (immediate !== undefined) {
        clearImmediate(immediate);
        immediate = undefined;
      }
      if (retryTimer !== undefined) {
        clearTimeout(retryTimer);
        retryTimer = undefined;
      }
    },
  };
}
