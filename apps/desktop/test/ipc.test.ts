import { describe, expect, it } from 'vitest';

import { ipcContracts } from '../src/shared/ipc.js';

describe('IPC schemas', () => {
  it('rejects invalid theme values and extra request properties', () => {
    const schema = ipcContracts['theme:set'].request;

    expect(schema.safeParse({ theme: 'automatic' }).success).toBe(false);
    expect(schema.safeParse({ theme: 'dark', extra: true }).success).toBe(
      false,
    );
  });

  it('rejects renderer responses with invalid theme values', () => {
    const schema = ipcContracts['theme:changed'].event;

    expect(schema.safeParse('sepia').success).toBe(false);
  });
});
