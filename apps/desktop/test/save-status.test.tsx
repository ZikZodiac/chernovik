// @vitest-environment jsdom

import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SaveStatusIndicator } from '../src/renderer/ui/SaveStatusIndicator.js';
import { NoteSaveStatusStore } from '../src/renderer/ui/save-status.js';

afterEach(cleanup);

describe('SaveStatusIndicator', () => {
  it('does not notify UI subscribers for per-edit updates outside the error category', () => {
    const store = new NoteSaveStatusStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.update({
      status: 'idle',
      pendingUpdates: 1,
      requiresAction: false,
    });
    store.update({
      status: 'saving',
      pendingUpdates: 2,
      requiresAction: false,
    });

    expect(listener).toHaveBeenCalledOnce();
    expect(store.getSnapshot().status).toBe('saving');
  });

  it('renders the saving and saved live status categories', () => {
    const store = new NoteSaveStatusStore();
    render(
      <SaveStatusIndicator
        onRetry={async () => undefined}
        store={store}
        visible
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();

    act(() => {
      store.update({
        status: 'saving',
        pendingUpdates: 2,
        requiresAction: false,
      });
    });
    expect(screen.getByRole('status').textContent).toContain('Сохранение…');

    act(() => {
      store.update({
        status: 'saved',
        pendingUpdates: 0,
        requiresAction: false,
      });
    });
    expect(screen.getByRole('status').textContent).toContain('Сохранено');
  });

  it('shows persistent error details, update count in the accessible name, and retry', async () => {
    const user = userEvent.setup();
    const store = new NoteSaveStatusStore();
    const onRetry = vi.fn<() => Promise<void>>().mockResolvedValue();
    render(<SaveStatusIndicator onRetry={onRetry} store={store} visible />);

    act(() => {
      store.update({
        status: 'error',
        pendingUpdates: 3,
        requiresAction: true,
      });
    });

    const alert = screen.getByRole('alert');
    expect(alert.getAttribute('aria-label')).toContain(
      'Несохранённых обновлений: 3',
    );
    expect(alert.textContent).toContain('Требуется действие');
    expect(alert.textContent).not.toContain('3');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('does not render a status for read-only trash notes', () => {
    const store = new NoteSaveStatusStore();
    store.update({
      status: 'error',
      pendingUpdates: 1,
      requiresAction: true,
    });
    render(
      <SaveStatusIndicator
        onRetry={async () => undefined}
        store={store}
        visible={false}
      />,
    );

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
