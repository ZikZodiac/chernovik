import * as Y from 'yjs';
import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
import { defaultKeymap } from '@codemirror/commands';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import type { YText } from '@chernovik/core/markdown';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import { buildCommandEdit } from './commands.js';
import {
  searchHighlightPlugin,
  semanticDecorationPlugin,
  setSearchHighlights as dispatchSearchHighlights,
} from './decorations.js';
import {
  handleListBackspace,
  handleListEnter,
  handleListShiftEnter,
  isInsideCodeBlock,
  isListSelection,
} from './list-commands.js';
import { listDecorationPlugin } from './list-decorations.js';
import { livePreviewExtensions } from './live-preview.js';
import { markdownHighlighting, markdownLanguage } from './language.js';
import {
  tagCompletionExtension,
  tagCompletionKeymap,
  refreshActiveTagCompletion,
  type TagSuggestion,
} from './tag-completion.js';
import type { CommandName, SelectionInfo } from './types.js';

export interface ChangeEvent {
  docChanged: boolean;
}

export interface EditorOptions {
  ytext: YText;
  theme: 'light' | 'dark';
  onChange?: (event: ChangeEvent) => void;
  onSelectionChange?: (selection: SelectionInfo) => void;
  readOnly?: boolean;
  livePreview?: boolean;
  titlePlaceholder?: string;
  lang?: string;
  cspNonce?: string;
  onTagActivate?: (tag: string) => void;
}

export interface EditorHandle {
  execCommand(name: CommandName): boolean;
  setSelection(anchor: number, head?: number): void;
  getSelection(): SelectionInfo;
  focus(): void;
  setTheme(theme: 'light' | 'dark'): void;
  setReadOnly(readOnly: boolean): void;
  setLivePreview(enabled: boolean): void;
  scrollToPosition(offset: number): void;
  getScrollPosition(): number;
  setScrollPosition(position: number): void;
  setSearchHighlights(terms: readonly string[] | null): void;
  setTagSuggestions(tags: readonly TagSuggestion[]): void;
  destroy(): void;
}

declare global {
  interface Window {
    Y: typeof Y;
  }

  const ChernovikEditor: {
    createEditor: typeof createEditor;
  };
}

const undoCommands = new Set(['Mod-z', 'Mod-y', 'Mod-Shift-z']);
const baseKeymap = defaultKeymap.filter(
  (binding) => !undoCommands.has(binding.key ?? ''),
);

export function createEditor(
  parent: HTMLElement,
  options: EditorOptions,
): EditorHandle {
  const ytext = options.ytext;
  const undoManager = new Y.UndoManager(ytext, {
    trackedOrigins: new Set(),
  });
  let readOnly = options.readOnly ?? false;
  const readOnlyCompartment = new Compartment();
  const livePreviewCompartment = new Compartment();
  let tagSuggestions: readonly TagSuggestion[] = [];
  const lang = options.lang ?? 'ru';
  let livePreview = options.livePreview ?? true;
  let hoveredTag: HTMLElement | null = null;
  let pointerPosition: { x: number; y: number } | null = null;

  const updateTagHover = (view: EditorView, modifierPressed: boolean): void => {
    const element =
      pointerPosition === null
        ? null
        : (view.dom.ownerDocument
            .elementFromPoint(pointerPosition.x, pointerPosition.y)
            ?.closest<HTMLElement>('.cm-chernovik-tag') ?? null);
    const next = element && view.dom.contains(element) ? element : null;
    hoveredTag?.classList.remove('cm-chernovik-tag-hover');
    hoveredTag = null;
    if (next && modifierPressed) {
      next.classList.add('cm-chernovik-tag-hover');
      hoveredTag = next;
    }
  };

  const tagInteractions = EditorView.domEventHandlers({
    pointermove(event, view) {
      pointerPosition = { x: event.clientX, y: event.clientY };
      updateTagHover(view, event.ctrlKey || event.metaKey);
      return false;
    },
    pointerleave() {
      hoveredTag?.classList.remove('cm-chernovik-tag-hover');
      hoveredTag = null;
      pointerPosition = null;
      return false;
    },
    keydown(event, view) {
      if (event.key === 'Control' || event.key === 'Meta') {
        updateTagHover(view, event.ctrlKey || event.metaKey);
      }
      return false;
    },
    keyup(event, view) {
      if (event.key === 'Control' || event.key === 'Meta') {
        hoveredTag?.classList.remove('cm-chernovik-tag-hover');
        hoveredTag = null;
        updateTagHover(view, event.ctrlKey || event.metaKey);
      }
      return false;
    },
    click(event) {
      if (!event.ctrlKey && !event.metaKey) {
        return false;
      }
      const target = event.target;
      const tag =
        target instanceof Element
          ? target.closest<HTMLElement>('.cm-chernovik-tag')
          : null;
      if (tag) {
        options.onTagActivate?.(tag.textContent?.slice(1) ?? '');
      }
      return false;
    },
  });

  const keyBindings = [
    ...tagCompletionKeymap(),
    {
      key: 'Enter',
      run: (editorView: EditorView) => {
        return handleListEnter(editorView, () => undoManager.stopCapturing());
      },
    },
    { key: 'Shift-Enter', run: handleListShiftEnter },
    {
      key: 'Backspace',
      run: (editorView: EditorView) =>
        handleListBackspace(editorView, () => undoManager.stopCapturing()),
    },
    {
      key: 'Mod-Enter',
      run: (editorView: EditorView) =>
        runCommand(editorView, 'toggleTask', undoManager, readOnly),
    },
    {
      key: 'Tab',
      run: (editorView: EditorView) =>
        isListSelection(editorView) || isInsideCodeBlock(editorView)
          ? runCommand(editorView, 'indent', undoManager, readOnly)
          : false,
    },
    {
      key: 'Shift-Tab',
      run: (editorView: EditorView) =>
        isListSelection(editorView)
          ? runCommand(editorView, 'outdent', undoManager, readOnly)
          : false,
    },
    ...yUndoManagerKeymap,
    ...baseKeymap,
  ];

  const extensions = [
    markdownLanguage.extension,
    markdownHighlighting,
    EditorView.lineWrapping,
    EditorView.editorAttributes.of({ class: 'chernovik-editor' }),
    keymap.of(keyBindings),
    yCollab(ytext, null, { undoManager }),
    listDecorationPlugin,
    semanticDecorationPlugin,
    searchHighlightPlugin,
    tagInteractions,
    tagCompletionExtension(
      () => tagSuggestions,
      () => undoManager.stopCapturing(),
    ),
    ...(options.titlePlaceholder === undefined
      ? []
      : [placeholder(options.titlePlaceholder)]),
    livePreviewCompartment.of(livePreview ? livePreviewExtensions() : []),
    EditorView.contentAttributes.of({
      autocapitalize: 'sentences',
      autocorrect: 'on',
      spellcheck: 'true',
      enterkeyhint: 'enter',
      lang,
    }),
    readOnlyCompartment.of([
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
    ]),
    ...(options.cspNonce === undefined
      ? []
      : [EditorView.cspNonce.of(options.cspNonce)]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        options.onChange?.({ docChanged: true });
      }
      if (update.selectionSet) {
        options.onSelectionChange?.({
          anchor: update.state.selection.main.anchor,
          head: update.state.selection.main.head,
        });
      }
    }),
  ];

  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: ytext.toString(), extensions }),
  });
  view.dom.dataset.chernovikTheme = options.theme;
  view.dom.dataset.readOnly = String(readOnly);

  let destroyed = false;
  return {
    execCommand(name) {
      return runCommand(view, name, undoManager, readOnly);
    },
    setSelection(anchor, head = anchor) {
      view.dispatch({
        selection: EditorSelection.range(
          clampOffset(anchor, view.state.doc.length),
          clampOffset(head, view.state.doc.length),
        ),
      });
    },
    getSelection() {
      const selection = view.state.selection.main;
      return { anchor: selection.anchor, head: selection.head };
    },
    focus() {
      view.focus();
    },
    setTheme(nextTheme) {
      if (destroyed) {
        return;
      }
      view.dom.dataset.chernovikTheme = nextTheme;
    },
    setReadOnly(nextReadOnly) {
      if (destroyed || readOnly === nextReadOnly) {
        return;
      }
      readOnly = nextReadOnly;
      view.dom.dataset.readOnly = String(readOnly);
      view.dispatch({
        effects: readOnlyCompartment.reconfigure([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
      });
    },
    setLivePreview(enabled) {
      if (destroyed || livePreview === enabled) {
        return;
      }
      livePreview = enabled;
      view.dispatch({
        effects: livePreviewCompartment.reconfigure(
          livePreview ? livePreviewExtensions() : [],
        ),
      });
    },
    scrollToPosition(offset) {
      view.dispatch({
        effects: EditorView.scrollIntoView(
          clampOffset(offset, view.state.doc.length),
          {
            y: 'center',
          },
        ),
      });
    },
    getScrollPosition() {
      return view.scrollDOM.scrollTop;
    },
    setScrollPosition(position) {
      if (!destroyed && Number.isFinite(position)) {
        view.scrollDOM.scrollTop = Math.max(0, position);
      }
    },
    setSearchHighlights(terms) {
      if (destroyed) {
        return;
      }
      dispatchSearchHighlights(view, terms);
    },
    setTagSuggestions(tags) {
      if (destroyed) {
        return;
      }
      tagSuggestions = tags.map(({ name, count }) => ({ name, count }));
      refreshActiveTagCompletion(view);
    },
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      view.destroy();
      undoManager.destroy();
    },
  };
}

function runCommand(
  view: EditorView,
  name: CommandName,
  undoManager: Y.UndoManager,
  readOnly: boolean,
): boolean {
  if (readOnly) {
    return false;
  }
  if (name === 'undo') {
    undoManager.undo();
    return true;
  }
  if (name === 'redo') {
    undoManager.redo();
    return true;
  }

  const selection = view.state.selection.main;
  const edit = buildCommandEdit(view.state.doc.toString(), selection, name);
  if (edit.changes.length === 0) {
    return false;
  }
  view.dispatch({
    changes: edit.changes,
    ...(edit.selection === undefined
      ? {}
      : {
          selection: EditorSelection.range(
            edit.selection.anchor,
            edit.selection.head,
          ),
        }),
  });
  return true;
}

function clampOffset(offset: number, length: number): number {
  return Number.isFinite(offset)
    ? Math.max(0, Math.min(length, Math.trunc(offset)))
    : 0;
}

export type { CommandName, SelectionInfo } from './types.js';
export type { TagSuggestion } from './tag-completion.js';
