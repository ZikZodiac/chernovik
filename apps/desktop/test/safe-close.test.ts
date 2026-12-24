import { describe, expect, it } from 'vitest';

import { decideClose } from '../src/main/safe-close.js';

describe('decideClose', () => {
  it('closes after a successful flush', () => {
    expect(
      decideClose({
        flush: { success: true },
        rendererAlive: true,
        closing: false,
        quitRequested: false,
      }),
    ).toBe('close');
  });

  it('asks before closing after a save failure', () => {
    expect(
      decideClose({
        flush: { success: false, reason: 'save-failed' },
        rendererAlive: true,
        closing: false,
        quitRequested: false,
      }),
    ).toBe('confirm-save-failed');
  });

  it('asks whether to wait when a live renderer times out', () => {
    expect(
      decideClose({
        flush: { success: false, reason: 'busy' },
        rendererAlive: true,
        closing: false,
        quitRequested: false,
      }),
    ).toBe('confirm-busy');
  });

  it('does not block a close when the renderer is dead', () => {
    expect(
      decideClose({
        flush: { success: false, reason: 'busy' },
        rendererAlive: false,
        closing: false,
        quitRequested: false,
      }),
    ).toBe('close');
  });

  it('uses the same decision for application quit', () => {
    expect(
      decideClose({
        flush: { success: true },
        rendererAlive: true,
        closing: false,
        quitRequested: true,
      }),
    ).toBe('quit');
  });

  it('ignores repeated close attempts while a dialog is open', () => {
    expect(
      decideClose({
        flush: { success: false, reason: 'busy' },
        rendererAlive: true,
        closing: true,
        quitRequested: false,
      }),
    ).toBe('ignore');
  });
});
