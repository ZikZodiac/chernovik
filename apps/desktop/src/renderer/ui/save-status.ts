import type { NoteSessionSnapshot } from '../note-session.js';

export class NoteSaveStatusStore {
  private snapshot: NoteSessionSnapshot = {
    status: 'idle',
    pendingUpdates: 0,
    requiresAction: false,
  };
  private readonly listeners = new Set<() => void>();

  readonly getSnapshot = (): NoteSessionSnapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  update(snapshot: NoteSessionSnapshot | null): void {
    const next = snapshot ?? {
      status: 'idle' as const,
      pendingUpdates: 0,
      requiresAction: false,
    };
    if (this.snapshot.status === next.status && next.status !== 'error') {
      return;
    }
    if (
      this.snapshot.status === next.status &&
      this.snapshot.pendingUpdates === next.pendingUpdates &&
      this.snapshot.requiresAction === next.requiresAction
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
