import * as Y from 'yjs';
import {
  findFirstSearchMatchRange,
  NOTE_CONTENT_TYPE,
  type YText,
} from '@chernovik/core/markdown';

import type { EffectiveTheme, IpcResult } from '../shared/ipc.js';

export type NoteSessionStatus = 'idle' | 'saving' | 'error';

export interface NoteSessionSnapshot {
  status: NoteSessionStatus;
  pendingUpdates: number;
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
  onError?: (error: Error) => void;
  wait?: (milliseconds: number) => Promise<void>;
}

const retryCount = 5;
const retryDelay = 1000;

export class NoteSession {
  readonly id: string;
  readonly doc: Y.Doc;
  readonly text: YText;
  readonly editor: NoteSessionEditor;

  private readonly api: Pick<NoteSessionApi, 'appendNoteUpdate'>;
  private readonly onStateChange: (snapshot: NoteSessionSnapshot) => void;
  private readonly onSaved: () => void;
  private readonly onError: (error: Error) => void;
  private readonly wait: (milliseconds: number) => Promise<void>;
  private readonly queue: Uint8Array[] = [];
  private readonly updateListener: (update: Uint8Array) => void;
  private flushTask: Promise<void> | null = null;
  private status: NoteSessionStatus = 'idle';
  private closed = false;

  constructor(options: NoteSessionOptions) {
    this.id = options.id;
    this.api = options.api;
    this.onStateChange = options.onStateChange ?? (() => undefined);
    this.onSaved = options.onSaved ?? (() => undefined);
    this.onError = options.onError ?? (() => undefined);
    this.wait = options.wait ?? delay;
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
      this.publish();
      void this.flush().catch((error: unknown) => {
        this.onError(toError(error));
      });
    };
    this.doc.on('update', this.updateListener);
    this.publish();
  }

  get snapshot(): NoteSessionSnapshot {
    return { status: this.status, pendingUpdates: this.queue.length };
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
    if (this.flushTask) {
      return this.flushTask;
    }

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

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    await this.flush();
    this.closed = true;
    this.doc.off('update', this.updateListener);
    try {
      this.editor.destroy();
    } finally {
      this.doc.destroy();
    }
  }

  private async flushQueue(): Promise<void> {
    while (this.queue.length > 0) {
      const update = this.queue[0];
      if (!update) {
        break;
      }
      this.status = 'saving';
      this.publish();

      let saved = false;
      let lastError = new Error('Unable to save note update.');
      for (let attempt = 0; attempt < retryCount; attempt += 1) {
        try {
          const response = await this.api.appendNoteUpdate(this.id, update);
          if (!response.ok) {
            throw new Error(response.error.message);
          }
          saved = true;
          break;
        } catch (error) {
          lastError = toError(error);
          if (attempt + 1 < retryCount) {
            await this.wait(retryDelay);
          }
        }
      }

      if (!saved) {
        this.status = 'error';
        this.publish();
        throw lastError;
      }

      this.queue.shift();
      this.onSaved();
      this.publish();
    }

    this.status = 'idle';
    this.publish();
  }

  private publish(): void {
    this.onStateChange(this.snapshot);
  }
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
  onSaveError: (id: string, error: Error) => void;
  onOpenError: (id: string, error: Error) => void;
  onStateChange?: (snapshot: NoteSessionSnapshot | null) => void;
}

export class NoteSessionController {
  private readonly options: NoteSessionControllerOptions;
  private session: NoteSession | null = null;
  private transition: Promise<void> = Promise.resolve();
  private requestId = 0;
  private focusRequestId = 0;
  private pendingFocusNoteId: string | null = null;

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
      this.focusRequestId += 1;
      this.pendingFocusNoteId = id;
    } else if (this.pendingFocusNoteId !== id) {
      this.focusRequestId += 1;
      this.pendingFocusNoteId = null;
    }
    const focusRequestId = this.focusRequestId;
    const result = this.transition.then(async () => {
      if (requestId !== this.requestId) {
        return false;
      }
      if (this.session?.id === id) {
        this.session.setTheme(theme);
        this.session.setReadOnly(readOnly);
        if (
          focus &&
          focusRequestId === this.focusRequestId &&
          this.pendingFocusNoteId === id
        ) {
          this.session.focus();
          this.pendingFocusNoteId = null;
          this.focusRequestId += 1;
        }
        return true;
      }

      const previous = this.session;
      if (previous) {
        try {
          await previous.close();
        } catch (error) {
          if (this.pendingFocusNoteId === id) {
            this.pendingFocusNoteId = null;
            this.focusRequestId += 1;
          }
          this.options.onSaveError(previous.id, toError(error));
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
        onError: (error) => this.options.onSaveError(id, error),
        onStateChange: (snapshot) => this.options.onStateChange?.(snapshot),
      });
      this.session = session;
      this.options.onSessionChange(id);
      this.options.onStateChange?.(session.snapshot);
      if (
        focus &&
        focusRequestId === this.focusRequestId &&
        this.pendingFocusNoteId === id
      ) {
        session.focus();
        this.pendingFocusNoteId = null;
        this.focusRequestId += 1;
      }
      return true;
    });
    this.transition = result.then(
      () => undefined,
      () => undefined,
    );
    return result.catch((error: unknown) => {
      if (requestId === this.requestId) {
        if (this.pendingFocusNoteId === id) {
          this.pendingFocusNoteId = null;
          this.focusRequestId += 1;
        }
        this.options.onOpenError(id, toError(error));
      }
      return false;
    });
  }

  close(): Promise<boolean> {
    const requestId = ++this.requestId;
    this.focusRequestId += 1;
    this.pendingFocusNoteId = null;
    const result = this.transition.then(async () => {
      if (requestId !== this.requestId || !this.session) {
        return true;
      }
      const session = this.session;
      try {
        await session.close();
      } catch (error) {
        this.options.onSaveError(session.id, toError(error));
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

  setTheme(theme: EffectiveTheme): void {
    this.session?.setTheme(theme);
  }

  setReadOnly(readOnly: boolean): void {
    this.session?.setReadOnly(readOnly);
  }

  setSearchHighlights(terms: readonly string[] | null): void {
    this.session?.setSearchHighlights(terms);
  }

  scrollToFirstSearchMatch(terms: readonly string[]): void {
    this.session?.scrollToFirstSearchMatch(terms);
  }

  focus(): void {
    this.focusRequestId += 1;
    this.pendingFocusNoteId = null;
    this.session?.focus();
  }

  requestFocus(id: string): void {
    this.focusRequestId += 1;
    this.pendingFocusNoteId = id;
  }

  focusPending(id: string): void {
    if (this.pendingFocusNoteId === id && this.session?.id === id) {
      this.session.focus();
      this.focusRequestId += 1;
      this.pendingFocusNoteId = null;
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

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}
