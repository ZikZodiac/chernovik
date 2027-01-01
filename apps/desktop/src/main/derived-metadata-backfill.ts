const MAX_CONSECUTIVE_FAILURES = 5;
const RETRY_DELAY_MS = 1_000;

export interface DerivedMetadataBackfillRunner {
  start(): void;
  close(): void;
}

interface MetadataBatchResult {
  processed: number;
  remaining: number;
  failed?: number;
}

export function createDerivedMetadataBackfillRunner({
  runBatch,
  onSkippedNotes,
  onStopped,
}: {
  runBatch: () => MetadataBatchResult;
  onSkippedNotes?: (failed: number) => void;
  onStopped: (error?: unknown) => void;
}): DerivedMetadataBackfillRunner {
  let immediate: NodeJS.Immediate | undefined;
  let retryTimer: NodeJS.Timeout | undefined;
  let consecutiveFailures = 0;
  let lastError: unknown;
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

    let result: MetadataBatchResult;
    try {
      result = runBatch();
    } catch (error) {
      lastError = error;
      consecutiveFailures += 1;
      if (consecutiveFailures < MAX_CONSECUTIVE_FAILURES) {
        schedule(RETRY_DELAY_MS);
      } else {
        onStopped(lastError);
      }
      return;
    }

    consecutiveFailures = 0;
    if ('failed' in result && result.failed > 0) {
      onSkippedNotes?.(result.failed);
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
