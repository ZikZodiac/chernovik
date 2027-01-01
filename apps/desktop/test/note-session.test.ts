// @vitest-environment jsdom

import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NOTE_CONTENT_TYPE } from '@chernovik/core/markdown';
import type { IpcResult } from '../src/shared/ipc.js';
import {
  NOTE_SAVE_DEBOUNCE_MS,
  NOTE_SAVE_MAX_MERGE_BYTES,
  NOTE_SAVE_MAX_UPDATE_BYTES,
  NOTE_SAVE_MAX_WAIT_MS,
  NOTE_SAVE_PENDING_DELAY_MS,
  NOTE_SAVE_SUCCESS_DURATION_MS,
  NoteSession,
  NoteSessionController,
  type NoteSessionEditor,
  type NoteSessionApi,
} from '../src/renderer/note-session.js';

const noteId = '018f0000-0000-7000-8000-000000000001';
const emptyState = makeState();

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('NoteSession', () => {
  it('captures and restores editor selection and scroll state', () => {
    const editor = fakeEditor();
    editor.getSelection.mockReturnValue({ anchor: 7, head: 9 });
    editor.getScrollPosition.mockReturnValue(120);
    const session = createSession(vi.fn().mockResolvedValue(saved()), editor);

    const viewState = session.getViewState();
    expect(viewState).toEqual({ anchor: 7, head: 9, scrollPosition: 120 });
    session.restoreViewState(viewState);

    expect(editor.setSelection).toHaveBeenCalledWith(7, 9);
    expect(editor.setScrollPosition).toHaveBeenCalledWith(120);
  });

  it('serializes updates and resolves flush only after every write is acknowledged', async () => {
    vi.useFakeTimers();
    const firstWrite = deferred<IpcResult<{ updatedAt: number }>>();
    let inFlight = 0;
    let maxInFlight = 0;
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockImplementation(async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        if (inFlight === 1 && maxInFlight === 1) {
          const response = await firstWrite.promise;
          inFlight -= 1;
          return response;
        }
        inFlight -= 1;
        return saved();
      });
    const session = createSession(appendNoteUpdate);

    session.text.insert(0, 'a');
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DEBOUNCE_MS);
    await Promise.resolve();
    expect(appendNoteUpdate).toHaveBeenCalledTimes(1);
    session.text.insert(1, 'b');

    const flushing = session.flush();
    firstWrite.resolve(saved());
    await flushing;

    expect(appendNoteUpdate).toHaveBeenCalledTimes(2);
    expect(maxInFlight).toBe(1);
    expect(session.snapshot).toEqual({
      status: 'saved',
      pendingUpdates: 0,
      requiresAction: false,
    });
    await session.close();
  });

  it('keeps retrying transient failures with exponential backoff capped at 30 seconds', async () => {
    vi.useFakeTimers();
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockImplementation(async () =>
        appendNoteUpdate.mock.calls.length < 8
          ? {
              ok: false,
              error: { code: 'STORAGE_ERROR', message: 'write failed' },
            }
          : saved(),
      );
    const session = createSession(appendNoteUpdate);

    session.text.insert(0, 'текст');
    const flushing = session.flush();
    for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
      await vi.advanceTimersByTimeAsync(delay);
    }
    await flushing;

    expect(appendNoteUpdate).toHaveBeenCalledTimes(8);
    expect(session.snapshot).toMatchObject({
      status: 'saved',
      pendingUpdates: 0,
    });
    await session.close();
  });

  it.each([
    'INVALID_REQUEST',
    'INVALID_RESPONSE',
    'UNTRUSTED_ORIGIN',
    'DATABASE_NEWER',
    'NOTE_NOT_FOUND',
    'NOTE_NOT_TRASHED',
    'INVALID_TAG_NAME',
    'TAG_CYCLE',
  ] as const)(
    'does not retry permanent IPC error %s and marks the queue as requiring action',
    async (code) => {
      const appendNoteUpdate = vi.fn<NoteSessionApi['appendNoteUpdate']>();
      appendNoteUpdate.mockResolvedValue({
        ok: false,
        error: { code, message: 'permanent write failure' },
      });
      const session = createSession(appendNoteUpdate);
      session.text.insert(0, 'text');

      await expect(session.flush()).rejects.toThrow('permanent write failure');
      expect(appendNoteUpdate).toHaveBeenCalledOnce();
      expect(session.snapshot).toMatchObject({
        status: 'error',
        pendingUpdates: 1,
        requiresAction: true,
      });
      await session.discardAndClose();
    },
  );

  it('debounces local edits and flushes at the maximum wait', async () => {
    vi.useFakeTimers();
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockResolvedValue(saved());
    const session = createSession(appendNoteUpdate);

    session.text.insert(0, 'a');
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DEBOUNCE_MS - 1);
    expect(appendNoteUpdate).not.toHaveBeenCalled();
    session.text.insert(1, 'b');
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_DEBOUNCE_MS);
    expect(appendNoteUpdate).toHaveBeenCalledOnce();

    for (let index = 0; index < 8; index += 1) {
      session.text.insert(session.text.length, 'c');
      await vi.advanceTimersByTimeAsync(250);
    }
    expect(appendNoteUpdate.mock.calls.length).toBeGreaterThanOrEqual(2);
    await session.flush();
    await session.close();
  });

  it('uses the 2-second maximum wait during continuous input', async () => {
    vi.useFakeTimers();
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockResolvedValue(saved());
    const session = createSession(appendNoteUpdate);

    for (let elapsed = 0; elapsed < NOTE_SAVE_MAX_WAIT_MS; elapsed += 250) {
      session.text.insert(session.text.length, 'x');
      await vi.advanceTimersByTimeAsync(250);
    }

    expect(appendNoteUpdate).toHaveBeenCalled();
    await session.flush();
    await session.close();
  });

  it('flushes immediately and shows saving only after 400ms', async () => {
    vi.useFakeTimers();
    const response = deferred<IpcResult<{ updatedAt: number }>>();
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockReturnValue(response.promise);
    const session = createSession(appendNoteUpdate);
    session.text.insert(0, 'text');

    const flushing = session.flush();
    await Promise.resolve();
    expect(appendNoteUpdate).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_PENDING_DELAY_MS - 1);
    expect(session.snapshot.status).toBe('idle');
    await vi.advanceTimersByTimeAsync(1);
    expect(session.snapshot.status).toBe('saving');

    response.resolve(saved());
    await flushing;
    expect(session.snapshot.status).toBe('saved');
    await vi.advanceTimersByTimeAsync(NOTE_SAVE_SUCCESS_DURATION_MS);
    expect(session.snapshot.status).toBe('idle');
    await session.close();
  });

  it('replays an update safely when the write applied but its response was lost', async () => {
    const persisted = new Y.Doc({ guid: noteId, gc: true });
    let firstAttempt = true;
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockImplementation(async (_id, update) => {
        Y.applyUpdate(persisted, update);
        if (firstAttempt) {
          firstAttempt = false;
          throw new Error('worker response timed out');
        }
        return saved();
      });
    vi.useFakeTimers();
    const session = createSession(appendNoteUpdate);
    session.text.insert(0, 'exactly once');
    const flushing = session.flush();
    await vi.advanceTimersByTimeAsync(1000);
    await flushing;

    expect(appendNoteUpdate).toHaveBeenCalledTimes(2);
    expect(persisted.getText(NOTE_CONTENT_TYPE).toString()).toBe(
      'exactly once',
    );
    await session.close();
    persisted.destroy();
  });

  it('does not merge updates beyond the 1 MiB request target', async () => {
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockResolvedValue(saved());
    const session = createSession(appendNoteUpdate);
    session.text.insert(0, 'a'.repeat(NOTE_SAVE_MAX_MERGE_BYTES + 1024));
    session.text.insert(
      session.text.length,
      'b'.repeat(NOTE_SAVE_MAX_MERGE_BYTES + 1024),
    );

    await session.flush();

    expect(appendNoteUpdate).toHaveBeenCalledTimes(2);
    expect(
      appendNoteUpdate.mock.calls.every(
        ([, update]) =>
          update.byteLength > NOTE_SAVE_MAX_MERGE_BYTES &&
          update.byteLength <= 8 * 1024 * 1024,
      ),
    ).toBe(true);
    await session.close();
  });

  it('classifies a single update beyond the IPC limit as a permanent error', async () => {
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockResolvedValue(saved());
    const session = createSession(appendNoteUpdate);
    session.text.insert(0, 'x'.repeat(NOTE_SAVE_MAX_UPDATE_BYTES + 1024));

    await expect(session.flush()).rejects.toThrow('channel limit');
    expect(appendNoteUpdate).not.toHaveBeenCalled();
    expect(session.snapshot).toMatchObject({
      status: 'error',
      pendingUpdates: 1,
      requiresAction: true,
    });
    await session.discardAndClose();
  });

  it('does not destroy a session when close cannot flush its queued updates', async () => {
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockResolvedValue({
        ok: false,
        error: { code: 'NOTE_NOT_FOUND', message: 'write failed' },
      });
    const editor = fakeEditor();
    const session = createSession(appendNoteUpdate, editor);
    session.text.insert(0, 'text');

    await expect(session.close()).rejects.toThrow('write failed');
    expect(editor.destroy).not.toHaveBeenCalled();
    expect(session.snapshot.pendingUpdates).toBe(1);

    appendNoteUpdate.mockResolvedValue(saved());
    await session.close();
    expect(editor.destroy).toHaveBeenCalledOnce();
  });
});

describe('NoteSessionController', () => {
  it('caches tag suggestions for new editors and updates the active editor', async () => {
    const editor = fakeEditor();
    const controller = new NoteSessionController({
      api: {
        openNote: async (id) => openedNote(id),
        appendNoteUpdate: vi.fn().mockResolvedValue(saved()),
      },
      ensureEditorAssets: async () => undefined,
      createEditor: () => editor,
      onSessionChange: () => undefined,
      onSaved: () => undefined,
      onOpenError: () => undefined,
    });
    const initial = [{ name: 'projects', count: 2 }];
    const updated = [{ name: 'projects/design', count: 1 }];

    controller.setTagSuggestions(initial);
    await expect(
      controller.open('note', document.createElement('div'), 'light', false),
    ).resolves.toBe(true);
    expect(editor.setTagSuggestions).toHaveBeenLastCalledWith(initial);

    controller.setTagSuggestions(updated);
    expect(editor.setTagSuggestions).toHaveBeenLastCalledWith(updated);
    await controller.close();
  });

  it('discards stale open responses and keeps only one live editor session', async () => {
    const oldResponse = deferred<
      IpcResult<{
        id: string;
        state: Uint8Array;
        flags: { pinned: boolean; favorite: boolean; archived: boolean };
      }>
    >();
    const newResponse = deferred<
      IpcResult<{
        id: string;
        state: Uint8Array;
        flags: { pinned: boolean; favorite: boolean; archived: boolean };
      }>
    >();
    const openNote = vi
      .fn<NoteSessionApi['openNote']>()
      .mockImplementation((id) =>
        id === 'old' ? oldResponse.promise : newResponse.promise,
      );
    const opened: string[] = [];
    const editors: ReturnType<typeof fakeEditor>[] = [];
    let liveEditors = 0;
    const controller = new NoteSessionController({
      api: {
        openNote,
        appendNoteUpdate: vi.fn().mockResolvedValue(saved()),
      },
      ensureEditorAssets: async () => undefined,
      createEditor: () => {
        liveEditors += 1;
        const editor = fakeEditor();
        editors.push(editor);
        return {
          ...editor,
          destroy: vi.fn(() => {
            liveEditors -= 1;
          }),
        };
      },
      onSessionChange: (id) => {
        if (id) {
          opened.push(id);
        }
      },
      onSaved: () => undefined,
      onOpenError: () => undefined,
    });

    const first = controller.open(
      'old',
      document.createElement('div'),
      'light',
      false,
    );
    await vi.waitFor(() => expect(openNote).toHaveBeenCalledWith('old'));
    controller.requestFocus('old');
    const second = controller.open(
      'new',
      document.createElement('div'),
      'dark',
      false,
    );
    controller.requestFocus('new');
    oldResponse.resolve(openedNote('old'));

    await expect(first).resolves.toBe(false);
    await vi.waitFor(() => expect(openNote).toHaveBeenCalledWith('new'));
    newResponse.resolve(openedNote('new'));
    await expect(second).resolves.toBe(true);
    controller.focusPending('new');

    expect(controller.currentNoteId).toBe('new');
    expect(opened).toEqual(['new']);
    expect(liveEditors).toBe(1);
    expect(editors).toHaveLength(1);
    expect(editors[0]?.focus).toHaveBeenCalledOnce();
    await controller.close();
    expect(liveEditors).toBe(0);
  });

  it('applies focus requested while the selected note is still opening', async () => {
    const response = deferred<
      IpcResult<{
        id: string;
        state: Uint8Array;
        flags: { pinned: boolean; favorite: boolean; archived: boolean };
      }>
    >();
    const openNote = vi
      .fn<NoteSessionApi['openNote']>()
      .mockReturnValue(response.promise);
    const editor = fakeEditor();
    const controller = new NoteSessionController({
      api: {
        openNote,
        appendNoteUpdate: vi.fn().mockResolvedValue(saved()),
      },
      ensureEditorAssets: async () => undefined,
      createEditor: () => editor,
      onSessionChange: () => undefined,
      onSaved: () => undefined,
      onOpenError: () => undefined,
    });

    const opening = controller.open(
      'selected',
      document.createElement('div'),
      'light',
      false,
    );
    await vi.waitFor(() => expect(openNote).toHaveBeenCalledWith('selected'));
    controller.requestFocus('selected');
    response.resolve(openedNote('selected'));

    await expect(opening).resolves.toBe(true);
    expect(editor.focus).not.toHaveBeenCalled();
    controller.focusPending('selected');
    expect(editor.focus).toHaveBeenCalledOnce();
    await controller.close();
  });

  it('does not apply an obsolete focus request after a newer target is requested', async () => {
    const response = deferred<
      IpcResult<{
        id: string;
        state: Uint8Array;
        flags: { pinned: boolean; favorite: boolean; archived: boolean };
      }>
    >();
    const openNote = vi
      .fn<NoteSessionApi['openNote']>()
      .mockReturnValue(response.promise);
    const editor = fakeEditor();
    const controller = new NoteSessionController({
      api: {
        openNote,
        appendNoteUpdate: vi.fn().mockResolvedValue(saved()),
      },
      ensureEditorAssets: async () => undefined,
      createEditor: () => editor,
      onSessionChange: () => undefined,
      onSaved: () => undefined,
      onOpenError: () => undefined,
    });

    const opening = controller.open(
      'opening',
      document.createElement('div'),
      'light',
      false,
      true,
    );
    await vi.waitFor(() => expect(openNote).toHaveBeenCalledWith('opening'));
    controller.requestFocus('newer');
    response.resolve(openedNote('opening'));

    await expect(opening).resolves.toBe(true);
    controller.focusPending('opening');
    expect(editor.focus).not.toHaveBeenCalled();
    await controller.close();
  });

  it('destroys each old document/editor pair during 200 consecutive switches', async () => {
    let liveSessions = 0;
    let maxLiveSessions = 0;
    let liveEditors = 0;
    let maxLiveEditors = 0;
    const controller = new NoteSessionController({
      api: {
        openNote: async (id) => openedNote(id),
        appendNoteUpdate: vi.fn().mockResolvedValue(saved()),
      },
      ensureEditorAssets: async () => undefined,
      createEditor: () => {
        liveEditors += 1;
        maxLiveEditors = Math.max(maxLiveEditors, liveEditors);
        return {
          destroy: () => {
            liveEditors -= 1;
          },
          focus: () => undefined,
          getSelection: () => ({ anchor: 0, head: 0 }),
          getScrollPosition: () => 0,
          setSelection: () => undefined,
          setScrollPosition: () => undefined,
          setReadOnly: () => undefined,
          setSearchHighlights: () => undefined,
          setTagSuggestions: () => undefined,
          setTheme: () => undefined,
          scrollToPosition: () => undefined,
        };
      },
      onSessionChange: (id) => {
        liveSessions += id ? 1 : -1;
        maxLiveSessions = Math.max(maxLiveSessions, liveSessions);
      },
      onSaved: () => undefined,
      onOpenError: () => undefined,
    });

    for (let index = 0; index < 200; index += 1) {
      await expect(
        controller.open(
          `note-${index}`,
          document.createElement('div'),
          'light',
          false,
        ),
      ).resolves.toBe(true);
    }

    expect(maxLiveSessions).toBe(1);
    expect(maxLiveEditors).toBe(1);
    expect(liveSessions).toBe(1);
    expect(liveEditors).toBe(1);
    await controller.close();
    expect(liveSessions).toBe(0);
    expect(liveEditors).toBe(0);
  });
});

function createSession(
  appendNoteUpdate: NoteSessionApi['appendNoteUpdate'],
  editor = fakeEditor(),
): NoteSession {
  return new NoteSession({
    id: noteId,
    state: emptyState,
    api: { appendNoteUpdate },
    createEditor: () => editor,
  });
}

function fakeEditor(): NoteSessionEditor & {
  destroy: ReturnType<typeof vi.fn<() => void>>;
  focus: ReturnType<typeof vi.fn<() => void>>;
  getSelection: ReturnType<
    typeof vi.fn<() => { anchor: number; head: number }>
  >;
  getScrollPosition: ReturnType<typeof vi.fn<() => number>>;
  setSelection: ReturnType<
    typeof vi.fn<(anchor: number, head?: number) => void>
  >;
  setScrollPosition: ReturnType<typeof vi.fn<(position: number) => void>>;
  setReadOnly: ReturnType<typeof vi.fn<(readOnly: boolean) => void>>;
  setSearchHighlights: ReturnType<
    typeof vi.fn<(terms: readonly string[] | null) => void>
  >;
  setTagSuggestions: ReturnType<
    typeof vi.fn<(tags: readonly { name: string; count: number }[]) => void>
  >;
  setTheme: ReturnType<typeof vi.fn<(theme: 'light' | 'dark') => void>>;
  scrollToPosition: ReturnType<typeof vi.fn<(offset: number) => void>>;
} {
  return {
    destroy: vi.fn<() => void>(),
    focus: vi.fn<() => void>(),
    getSelection: vi.fn<() => { anchor: number; head: number }>(() => ({
      anchor: 0,
      head: 0,
    })),
    getScrollPosition: vi.fn<() => number>(() => 0),
    setSelection: vi.fn<(anchor: number, head?: number) => void>(),
    setScrollPosition: vi.fn<(position: number) => void>(),
    setReadOnly: vi.fn<(readOnly: boolean) => void>(),
    setSearchHighlights: vi.fn<(terms: readonly string[] | null) => void>(),
    setTagSuggestions:
      vi.fn<(tags: readonly { name: string; count: number }[]) => void>(),
    setTheme: vi.fn<(theme: 'light' | 'dark') => void>(),
    scrollToPosition: vi.fn<(offset: number) => void>(),
  };
}

function makeState(): Uint8Array {
  const doc = new Y.Doc({ guid: noteId, gc: true });
  doc.getText(NOTE_CONTENT_TYPE);
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}

function saved(): IpcResult<{ updatedAt: number }> {
  return { ok: true, data: { updatedAt: 1 } };
}

function openedNote(id: string): IpcResult<{
  id: string;
  state: Uint8Array;
  flags: { pinned: boolean; favorite: boolean; archived: boolean };
}> {
  return {
    ok: true,
    data: {
      id,
      state: emptyState,
      flags: { pinned: false, favorite: false, archived: false },
    },
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}
