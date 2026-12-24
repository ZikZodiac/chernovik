export interface FlushResult {
  success: boolean;
  reason?: 'save-failed' | 'busy';
}

export type CloseDecision =
  'close' | 'quit' | 'confirm-save-failed' | 'confirm-busy' | 'ignore';

export function decideClose({
  flush,
  rendererAlive,
  closing,
  quitRequested,
}: {
  flush: FlushResult;
  rendererAlive: boolean;
  closing: boolean;
  quitRequested: boolean;
}): CloseDecision {
  if (closing) {
    return 'ignore';
  }
  if (!rendererAlive || flush.success) {
    return quitRequested ? 'quit' : 'close';
  }
  return flush.reason === 'save-failed'
    ? 'confirm-save-failed'
    : 'confirm-busy';
}
