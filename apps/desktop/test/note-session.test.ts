// @vitest-environment jsdom

import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NOTE_CONTENT_TYPE } from '@chernovik/core/markdown';
import type { IpcResult } from '../src/shared/ipc.js';
import {
  NoteSession,
  NoteSessionController,
  type NoteSessionEditor,
  type NoteSessionApi,
} from '../src/renderer/note-session.js';

const noteId = '018f0000-0000-7000-8000-000000000001';
const emptyState = makeState();

afterEach(() => {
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
    session.text.insert(1, 'b');
    await Promise.resolve();
    expect(appendNoteUpdate).toHaveBeenCalledTimes(1);

    const flushing = session.flush();
    firstWrite.resolve(saved());
    await flushing;

    expect(appendNoteUpdate).toHaveBeenCalledTimes(2);
    expect(maxInFlight).toBe(1);
    expect(session.snapshot).toEqual({ status: 'idle', pendingUpdates: 0 });
    await session.close();
  });

  it('retains a failed update and allows a later flush to retry it', async () => {
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockResolvedValue({
        ok: false,
        error: { code: 'STORAGE_ERROR', message: 'write failed' },
      });
    const session = createSession(appendNoteUpdate);

    session.text.insert(0, 'текст');
    await expect(session.flush()).rejects.toThrow('write failed');

    expect(appendNoteUpdate).toHaveBeenCalledTimes(5);
    expect(session.snapshot).toEqual({ status: 'error', pendingUpdates: 1 });

    appendNoteUpdate.mockResolvedValue(saved());
    await session.flush();
    expect(session.snapshot).toEqual({ status: 'idle', pendingUpdates: 0 });
    await session.close();
  });

  it('does not destroy a session when close cannot flush its queued updates', async () => {
    const appendNoteUpdate = vi
      .fn<NoteSessionApi['appendNoteUpdate']>()
      .mockResolvedValue({
        ok: false,
        error: { code: 'STORAGE_ERROR', message: 'write failed' },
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
      onSaveError: () => undefined,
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
      onSaveError: () => undefined,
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
      onSaveError: () => undefined,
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
          setTheme: () => undefined,
          scrollToPosition: () => undefined,
        };
      },
      onSessionChange: (id) => {
        liveSessions += id ? 1 : -1;
        maxLiveSessions = Math.max(maxLiveSessions, liveSessions);
      },
      onSaved: () => undefined,
      onSaveError: () => undefined,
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
    wait: async () => undefined,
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
