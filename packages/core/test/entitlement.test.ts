import { describe, expect, it, vi } from 'vitest';
import { FreeEntitlementProvider } from '../src/index.js';

describe('FreeEntitlementProvider', () => {
  it('always returns the free entitlement', async () => {
    const provider = new FreeEntitlementProvider();

    await expect(provider.getEntitlement()).resolves.toEqual({
      plan: 'free',
      source: 'none',
    });
  });

  it('notifies subscribers and returns an unsubscribe function', () => {
    const provider = new FreeEntitlementProvider();
    const listener = vi.fn();

    const unsubscribe = provider.subscribe(listener);

    expect(listener).toHaveBeenCalledWith({ plan: 'free', source: 'none' });
    expect(unsubscribe).toBeTypeOf('function');
    expect(() => unsubscribe()).not.toThrow();
  });
});
