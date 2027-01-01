import * as Y from 'yjs';
import type { TagSuggestion } from '@chernovik/editor';
import {
  findFirstSearchMatchRange,
  NOTE_CONTENT_TYPE,
  type YText,
} from '@chernovik/core/markdown';

import type { EffectiveTheme, IpcResult } from '../shared/ipc.js';

export type NoteSessionStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface NoteSessionSnapshot {
  status: NoteSessionStatus;
  pendingUpdates: number;
  requiresAction: boolean;
}

export interface NoteSessionEditor {
  destroy(): void;
  focus(): void;
  getSelection(): { anchor: number; head: number };
  getScrollPosition(): number;
  setSelection(anchor: number, head?: number): void;
  setScrollPosition(position: number): void;
  setReadOnly(readOnly: boolean): void;
  setSearchHighlights(terms: readonly string[] | null): void;
  setTagSuggestions(tags: readonly TagSuggestion[]): void;
  setTheme(theme: EffectiveTheme): void;
  scrollToPosition(offset: number): void;
}

export interface NoteSessionViewState {
  anchor: number;
  head: number;
  scrollPosition: number;
}

export interface NoteSessionApi {
  openNote(id: string): Promise<
    IpcResult<{
      id: string;
      state: Uint8Array;
      flags: {
        pinned: boolean;
        favorite: boolean;
        archived: boolean;
      };
    }>
  >;
  appendNoteUpdate(
    id: string,
    update: Uint8Array,
  ): Promise<IpcResult<{ updatedAt: number }>>;
}

interface NoteSessionOptions {
  id: string;
  state: Uint8Array;
  api: Pick<NoteSessionApi, 'appendNoteUpdate'>;
  createEditor: (text: YText) => NoteSessionEditor;
  onStateChange?: (snapshot: NoteSessionSnapshot) => void;
  onSaved?: () => void;
}

export const NOTE_SAVE_DEBOUNCE_MS = 300;
export const NOTE_SAVE_MAX_WAIT_MS = 2000;
export const NOTE_SAVE_PENDING_DELAY_MS = 400;
export const NOTE_SAVE_SUCCESS_DURATION_MS = 2000;
export const NOTE_SAVE_MAX_MERGE_BYTES = 1024 * 1024;
export const NOTE_SAVE_MAX_UPDATE_BYTES = 8 * 1024 * 1024;
const INITIAL_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 30_000;
const permanentWriteErrorCodes = new Set<string>([
  'INVALID_REQUEST',
  'INVALID_RESPONSE',
  'UNTRUSTED_ORIGIN',
  'DATABASE_NEWER',
  'NOTE_NOT_FOUND',
  'NOTE_NOT_TRASHED',
  'INVALID_TAG_NAME',
  'TAG_CYCLE',
  'UPDATE_TOO_LARGE',
]);

export class NoteSession {
  readonly id: string;
  readonly doc: Y.Doc;
  readonly text: YText;
  readonly editor: NoteSessionEditor;

  private readonly api: Pick<NoteSessionApi, 'appendNoteUpdate'>;
  private readonly onStateChange: (snapshot: NoteSessionSnapshot) => void;
  private readonly onSaved: () => void;
  private readonly queue: Uint8Array[] = [];
  private readonly updateListener: (update: Uint8Array) => void;
  private flushTask: Promise<void> | null = null;
  private flushRequested = false;
  private drainQueue = false;
  private flushTargetCount = 0;
  private flushRequestResolver: (() => void) | null = null;
  private retryWake: (() => void) | null = null;
  private debounceTimer: number | undefined;
  private maxWaitTimer: number | undefined;
  private pendingTimer: number | undefined;
  private savedTimer: number | undefined;
  private retryTimer: number | undefined;
  private status: NoteSessionStatus = 'idle';
  private requiresAction = false;
  private retryDelayMs = INITIAL_RETRY_DELAY_MS;
  private lastSnapshot: NoteSessionSnapshot | null = null;
  private closed = false;

  constructor(options: NoteSessionOptions) {
    this.id = options.id;
    this.api = options.api;
    this.onStateChange = options.onStateChange ?? (() => undefined);
    this.onSaved = options.onSaved ?? (() => undefined);
    this.doc = new Y.Doc({ guid: options.id, gc: true });
    Y.applyUpdate(this.doc, options.state);
    this.text = this.doc.getText(NOTE_CONTENT_TYPE);
    try {
      this.editor = options.createEditor(this.text);
    } catch (error) {
      this.doc.destroy();
      throw error;
    }
    this.updateListener = (update) => {
      if (this.closed) {
        return;
      }
      this.queue.push(update.slice());
      if (this.status === 'saved') {
        this.clearTimer('saved');
        this.setStatus('idle', false);
      }
      this.publish();
      if (this.status === 'error') {
        void this.flush().catch(() => undefined);
      } else {
        this.scheduleFlush();
      }
    };
    this.doc.on('update', this.updateListener);
    this.publish();
  }

  get snapshot(): NoteSessionSnapshot {
    return {
      status: this.status,
      pendingUpdates: this.queue.length,
      requiresAction: this.requiresAction,
    };
  }

  setTheme(theme: EffectiveTheme): void {
    this.editor.setTheme(theme);
  }

  setReadOnly(readOnly: boolean): void {
    this.editor.setReadOnly(readOnly);
  }

  setSearchHighlights(terms: readonly string[] | null): void {
    this.editor.setSearchHighlights(terms);
  }

  setTagSuggestions(tags: readonly TagSuggestion[]): void {
    this.editor.setTagSuggestions(tags);
  }

  scrollToFirstSearchMatch(terms: readonly string[]): void {
    const match = findFirstSearchMatchRange(this.text.toString(), terms);
    if (match) {
      this.editor.scrollToPosition(match.from);
    }
  }

  focus(): void {
    this.editor.focus();
  }

  getViewState(): NoteSessionViewState {
    const selection = this.editor.getSelection();
    return {
      ...selection,
      scrollPosition: this.editor.getScrollPosition(),
    };
  }

  restoreViewState(state: NoteSessionViewState): void {
    this.editor.setSelection(state.anchor, state.head);
    this.editor.setScrollPosition(state.scrollPosition);
  }

  flush(): Promise<void> {
    if (this.closed || this.queue.length === 0) {
      return Promise.resolve();
    }
    this.cancelScheduledFlush();
    this.flushRequested = true;
    this.drainQueue = true;
    this.flushTargetCount = 0;
    this.flushRequestResolver?.();
    this.flushRequestResolver = null;
    this.wakeRetry();
    if (this.flushTask) {
      return this.flushTask;
    }

    return this.startFlushTask();
  }

  private startFlushTask(): Promise<void> {
    const task = this.flushQueue();
    this.flushTask = task;
    void task.then(
      () => {
        if (this.flushTask === task) {
          this.flushTask = null;
        }
      },
      () => {
        if (this.flushTask === task) {
          this.flushTask = null;
        }
      },
    );
    return task;
  }

  async discardAndClose(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.finishClose();
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    await this.flush();
    this.finishClose();
  }

  private finishClose(): void {
    this.closed = true;
    this.cancelScheduledFlush();
    this.clearTimer('pending');
    this.clearTimer('saved');
    this.wakeRetry();
    this.flushRequestResolver?.();
    this.flushRequestResolver = null;
    this.doc.off('update', this.updateListener);
    try {
      this.editor.destroy();
    } finally {
      this.doc.destroy();
    }
  }

  private async flushQueue(): Promise<void> {
    while (this.queue.length > 0) {
      if (!this.flushRequested) {
        await new Promise<void>((resolve) => {
          this.flushRequestResolver = resolve;
        });
      }
      this.flushRequested = false;
      if (this.closed || this.queue.length === 0) {
        break;
      }

      const batch = this.createBatch(
        this.drainQueue ? this.queue.length : this.flushTargetCount,
      );
      if (batch.update.byteLength > NOTE_SAVE_MAX_UPDATE_BYTES) {
        const error = new NoteSessionWriteError(
          'Update exceeds the storage channel limit.',
          'UPDATE_TOO_LARGE',
        );
        this.setError(true);
        throw error;
      }

      let saved = false;
      while (!saved) {
        if (this.closed) {
          return;
        }
        this.startPendingTimer();
        try {
          const response = await this.api.appendNoteUpdate(
            this.id,
            batch.update,
          );
          if (!response.ok) {
            throw new NoteSessionWriteError(
              response.error.message,
              response.error.code,
            );
          }
          saved = true;
        } catch (error) {
          const saveError = toError(error);
          this.clearTimer('pending');
          if (isPermanentError(error)) {
            this.setError(true);
            throw saveError;
          }
          this.setError(false);
          await this.waitForRetry(this.retryDelayMs);
          this.retryDelayMs = Math.min(
            this.retryDelayMs * 2,
            MAX_RETRY_DELAY_MS,
          );
        }
      }

      this.clearTimer('pending');
      this.queue.splice(0, batch.count);
      if (!this.drainQueue) {
        this.flushTargetCount = Math.max(
          0,
          this.flushTargetCount - batch.count,
        );
      }
      this.retryDelayMs = INITIAL_RETRY_DELAY_MS;
      this.onSaved();
      if (this.queue.length === 0) {
        this.drainQueue = false;
        this.setStatus('saved', false);
        this.savedTimer = window.setTimeout(() => {
          this.savedTimer = undefined;
          if (!this.closed && this.status === 'saved') {
            this.setStatus('idle', false);
          }
        }, NOTE_SAVE_SUCCESS_DURATION_MS);
      } else {
        this.setStatus('idle', false);
      }
      this.publish();
      if (this.drainQueue || this.flushTargetCount > 0) {
        this.flushRequested = true;
      }
    }

    if (this.queue.length === 0 && this.status !== 'saved') {
      this.drainQueue = false;
      this.flushTargetCount = 0;
      this.setStatus('idle', false);
    }
    this.publish();
  }

  private scheduleFlush(): void {
    if (this.debounceTimer !== undefined) {
      window.clearTimeout(this.debounceTimer);
    } else {
      this.maxWaitTimer = window.setTimeout(
        () => this.requestScheduledFlush(),
        NOTE_SAVE_MAX_WAIT_MS,
      );
    }
    this.debounceTimer = window.setTimeout(
      () => this.requestScheduledFlush(),
      NOTE_SAVE_DEBOUNCE_MS,
    );
  }

  private requestScheduledFlush(): void {
    this.cancelScheduledFlush();
    this.flushRequested = true;
    this.flushTargetCount = this.queue.length;
    this.flushRequestResolver?.();
    this.flushRequestResolver = null;
    this.wakeRetry();
    if (this.flushTask) {
      return;
    }
    void this.startFlushTask().catch(() => undefined);
  }

  private cancelScheduledFlush(): void {
    this.clearTimer('debounce');
    this.clearTimer('maxWait');
  }

  private clearTimer(
    timer: 'debounce' | 'maxWait' | 'pending' | 'saved' | 'retry',
  ): void {
    const timerId = {
      debounce: this.debounceTimer,
      maxWait: this.maxWaitTimer,
      pending: this.pendingTimer,
      saved: this.savedTimer,
      retry: this.retryTimer,
    }[timer];
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      if (timer === 'debounce') this.debounceTimer = undefined;
      if (timer === 'maxWait') this.maxWaitTimer = undefined;
      if (timer === 'pending') this.pendingTimer = undefined;
      if (timer === 'saved') this.savedTimer = undefined;
      if (timer === 'retry') this.retryTimer = undefined;
    }
  }

  private startPendingTimer(): void {
    this.clearTimer('pending');
    this.pendingTimer = window.setTimeout(() => {
      this.pendingTimer = undefined;
      if (!this.closed && this.status !== 'error') {
        this.setStatus('saving', false);
      }
    }, NOTE_SAVE_PENDING_DELAY_MS);
  }

  private waitForRetry(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      const finish = (): void => {
        this.clearTimer('retry');
        if (this.retryWake === finish) {
          this.retryWake = null;
        }
        resolve();
      };
      this.retryWake = finish;
      this.retryTimer = window.setTimeout(finish, milliseconds);
    });
  }

  private wakeRetry(): void {
    this.retryWake?.();
  }

  private createBatch(maxCount: number): { update: Uint8Array; count: number } {
    const first = this.queue[0];
    if (!first) {
      throw new Error('Cannot create a save batch from an empty queue.');
    }
    if (first.byteLength > NOTE_SAVE_MAX_MERGE_BYTES) {
      return { update: first, count: 1 };
    }

    let count = 0;
    let totalBytes = 0;
    const updates: Uint8Array[] = [];
    for (const update of this.queue.slice(0, maxCount)) {
      if (
        update.byteLength > NOTE_SAVE_MAX_MERGE_BYTES ||
        totalBytes + update.byteLength > NOTE_SAVE_MAX_MERGE_BYTES
      ) {
        break;
      }
      updates.push(update);
      totalBytes += update.byteLength;
      count += 1;
    }
    while (updates.length > 1) {
      const merged = Y.mergeUpdates(updates);
      if (merged.byteLength <= NOTE_SAVE_MAX_MERGE_BYTES) {
        return { update: merged, count };
      }
      updates.pop();
      count -= 1;
    }
    return { update: first, count: 1 };
  }

  private setError(requiresAction: boolean): void {
    this.setStatus('error', requiresAction);
  }

  private setStatus(status: NoteSessionStatus, requiresAction: boolean): void {
    this.status = status;
    this.requiresAction = requiresAction;
    this.publish();
  }

  private publish(): void {
    const snapshot = this.snapshot;
    if (
      this.lastSnapshot?.status === snapshot.status &&
      this.lastSnapshot.pendingUpdates === snapshot.pendingUpdates &&
      this.lastSnapshot.requiresAction === snapshot.requiresAction
    ) {
      return;
    }
    this.lastSnapshot = snapshot;
    this.onStateChange(snapshot);
  }
}

class NoteSessionWriteError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'NoteSessionWriteError';
  }
}

function isPermanentError(error: unknown): boolean {
  if (error instanceof NoteSessionWriteError) {
    return permanentWriteErrorCodes.has(error.code);
  }
  return false;
}

interface NoteSessionControllerOptions {
  api: NoteSessionApi;
  ensureEditorAssets: () => Promise<void>;
  createEditor: (
    parent: HTMLElement,
    text: YText,
    theme: EffectiveTheme,
    readOnly: boolean,
  ) => NoteSessionEditor;
  onSessionChange: (id: string | null) => void;
  onSaved: () => void;
  onOpenError: (id: string, error: Error) => void;
  onStateChange?: (snapshot: NoteSessionSnapshot | null) => void;
}

interface PendingFocusRequest {
  version: number;
  noteId: string;
}

export class NoteSessionController {
  private readonly options: NoteSessionControllerOptions;
  private session: NoteSession | null = null;
  private tagSuggestions: readonly TagSuggestion[] = [];
  private transition: Promise<void> = Promise.resolve();
  private requestId = 0;
  private focusRequestVersion = 0;
  private pendingFocus: PendingFocusRequest | null = null;

  constructor(options: NoteSessionControllerOptions) {
    this.options = options;
  }

  get currentNoteId(): string | null {
    return this.session?.id ?? null;
  }

  open(
    id: string,
    parent: HTMLElement,
    theme: EffectiveTheme,
    readOnly: boolean,
    focus = false,
  ): Promise<boolean> {
    const requestId = ++this.requestId;
    if (focus) {
      this.pendingFocus = {
        version: ++this.focusRequestVersion,
        noteId: id,
      };
    } else if (this.pendingFocus?.noteId !== id) {
      this.focusRequestVersion += 1;
      this.pendingFocus = null;
    }
    const focusVersion = this.pendingFocus?.version;
    const result = this.transition.then(async () => {
      if (requestId !== this.requestId) {
        return false;
      }
      if (this.session?.id === id) {
        this.session.setTheme(theme);
        this.session.setReadOnly(readOnly);
        if (
          focus &&
          focusVersion === this.pendingFocus?.version &&
          this.pendingFocus?.noteId === id
        ) {
          this.session.focus();
          this.pendingFocus = null;
        }
        return true;
      }

      const previous = this.session;
      if (previous) {
        try {
          await previous.close();
        } catch {
          if (this.pendingFocus?.version === focusVersion) {
            this.focusRequestVersion += 1;
            this.pendingFocus = null;
          }
          return false;
        }
        this.session = null;
        this.options.onSessionChange(null);
        this.options.onStateChange?.(null);
      }
      if (requestId !== this.requestId) {
        return false;
      }

      await this.options.ensureEditorAssets();
      if (requestId !== this.requestId) {
        return false;
      }
      const response = await this.options.api.openNote(id);
      if (!response.ok) {
        throw new Error(response.error.message);
      }
      if (requestId !== this.requestId) {
        return false;
      }

      const session = new NoteSession({
        id,
        state: response.data.state,
        api: this.options.api,
        createEditor: (text) =>
          this.options.createEditor(parent, text, theme, readOnly),
        onSaved: this.options.onSaved,
        onStateChange: (snapshot) => this.options.onStateChange?.(snapshot),
      });
      session.setTagSuggestions(this.tagSuggestions);
      this.session = session;
      this.options.onSessionChange(id);
      this.options.onStateChange?.(session.snapshot);
      if (
        focus &&
        focusVersion === this.pendingFocus?.version &&
        this.pendingFocus?.noteId === id
      ) {
        session.focus();
        this.pendingFocus = null;
      }
      return true;
    });
    this.transition = result.then(
      () => undefined,
      () => undefined,
    );
    return result.catch((error: unknown) => {
      if (requestId === this.requestId) {
        if (this.pendingFocus?.version === focusVersion) {
          this.focusRequestVersion += 1;
          this.pendingFocus = null;
        }
        this.options.onOpenError(id, toError(error));
      }
      return false;
    });
  }

  close(): Promise<boolean> {
    const requestId = ++this.requestId;
    this.focusRequestVersion += 1;
    this.pendingFocus = null;
    const result = this.transition.then(async () => {
      if (requestId !== this.requestId || !this.session) {
        return true;
      }
      const session = this.session;
      try {
        await session.close();
      } catch {
        return false;
      }
      if (this.session === session) {
        this.session = null;
        this.options.onSessionChange(null);
        this.options.onStateChange?.(null);
      }
      return true;
    });
    this.transition = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  discardCurrentAndClose(): Promise<void> {
    const requestId = ++this.requestId;
    this.focusRequestVersion += 1;
    this.pendingFocus = null;
    const result = this.transition.then(async () => {
      if (requestId !== this.requestId || !this.session) {
        return;
      }
      const session = this.session;
      await session.discardAndClose();
      if (this.session === session) {
        this.session = null;
        this.options.onSessionChange(null);
        this.options.onStateChange?.(null);
      }
    });
    this.transition = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  setTheme(theme: EffectiveTheme): void {
    this.session?.setTheme(theme);
  }

  setReadOnly(readOnly: boolean): void {
    this.session?.setReadOnly(readOnly);
  }

  setSearchHighlights(terms: readonly string[] | null): void {
    this.session?.setSearchHighlights(terms);
  }

  setTagSuggestions(tags: readonly TagSuggestion[]): void {
    this.tagSuggestions = tags.map(({ name, count }) => ({ name, count }));
    this.session?.setTagSuggestions(this.tagSuggestions);
  }

  scrollToFirstSearchMatch(terms: readonly string[]): void {
    this.session?.scrollToFirstSearchMatch(terms);
  }

  focus(): void {
    this.focusRequestVersion += 1;
    this.pendingFocus = null;
    this.session?.focus();
  }

  requestFocus(id: string): void {
    this.pendingFocus = {
      version: ++this.focusRequestVersion,
      noteId: id,
    };
  }

  focusPending(id: string): void {
    if (this.pendingFocus?.noteId === id && this.session?.id === id) {
      this.session.focus();
      this.pendingFocus = null;
    }
  }

  getViewState(): NoteSessionViewState | null {
    return this.session?.getViewState() ?? null;
  }

  restoreViewState(state: NoteSessionViewState): void {
    this.session?.restoreViewState(state);
  }

  flush(): Promise<void> {
    return this.session?.flush() ?? Promise.resolve();
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
