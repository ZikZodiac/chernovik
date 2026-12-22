import { describe, expect, it, vi } from 'vitest';

import { ipcContracts } from '../src/shared/ipc.js';
import {
  subscribeValidatedEvent,
  type EventSubscriptionPort,
} from '../src/preload/validated-event.js';

describe('validated preload events', () => {
  it('ignores invalid values and supports unsubscription', () => {
    const listeners = new Set<(event: unknown, value: unknown) => void>();
    const removeListener = vi.fn(
      (_channel: string, listener: (event: unknown, value: unknown) => void) =>
        listeners.delete(listener),
    );
    const port: EventSubscriptionPort = {
      on: (_channel, listener) => {
        listeners.add(listener);
      },
      removeListener,
    };
    const listener = vi.fn();
    const unsubscribe = subscribeValidatedEvent(
      port,
      'layout:toggle-panel',
      ipcContracts['layout:toggle-panel'].event,
      listener,
    );

    const emit = (value: unknown): void => {
      for (const activeListener of listeners) {
        activeListener({}, value);
      }
    };

    emit({ panel: 'sidebar' });
    expect(listener.mock.calls).toEqual([]);

    emit({ panel: 'navigation' });
    expect(listener).toHaveBeenCalledWith({ panel: 'navigation' });

    unsubscribe();
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
    emit({ panel: 'list' });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
