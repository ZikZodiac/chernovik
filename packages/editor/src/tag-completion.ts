import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completionStatus,
  moveCompletionSelection,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import {
  EditorState,
  StateEffect,
  StateField,
  type Extension,
} from '@codemirror/state';
import {
  EditorView,
  ViewPlugin,
  type KeyBinding,
  type ViewUpdate,
} from '@codemirror/view';

export interface TagSuggestion {
  name: string;
  count: number;
}

export interface TagQuery {
  from: number;
  to: number;
  prefix: string;
}

interface PreparedTagSuggestion {
  suggestion: TagSuggestion;
  normalizedName: string;
  segments: string[];
  hasChildren: boolean;
}

interface PreparedTagSuggestions {
  items: PreparedTagSuggestion[];
  exactByName: Map<string, PreparedTagSuggestion[]>;
}

const tagCharacters = /^[\p{L}\p{N}\p{M}_/-]*$/u;
const firstTagCharacter = /^\p{L}/u;
const tagNameCollator = new Intl.Collator('ru');
const protectedNodeNames = new Set([
  'CodeBlock',
  'FencedCode',
  'InlineCode',
  'URL',
  'Link',
  'LinkReference',
  'Autolink',
]);
const compositionChanged = StateEffect.define<boolean>();
const completionDismissed = StateEffect.define<boolean>();
const compositionState = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(compositionChanged)) {
        return effect.value;
      }
    }
    return value;
  },
});
const completionDismissedState = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(completionDismissed)) {
        value = effect.value;
      }
    }
    if (
      value &&
      transaction.docChanged &&
      (transaction.isUserEvent('input.type') ||
        transaction.isUserEvent('input.paste') ||
        transaction.isUserEvent('input.drop'))
    ) {
      return false;
    }
    return value;
  },
});

export function getTagQuery(
  state: EditorState,
  position: number,
  composing: boolean,
): TagQuery | null {
  if (
    composing ||
    state.facet(EditorState.readOnly) ||
    state.selection.ranges.length !== 1 ||
    !state.selection.main.empty ||
    state.selection.main.head !== position
  ) {
    return null;
  }

  const line = state.doc.lineAt(position);
  const cursorOffset = position - line.from;
  const hashOffset = line.text.lastIndexOf('#', cursorOffset - 1);
  if (hashOffset < 0) {
    return null;
  }
  const prefix = line.text.slice(hashOffset + 1, cursorOffset);
  if (!tagCharacters.test(prefix)) {
    return null;
  }
  if (prefix.length > 0 && !firstTagCharacter.test(prefix)) {
    return null;
  }
  if (
    prefix
      .split('/')
      .slice(0, -1)
      .some((segment) => segment.length === 0)
  ) {
    return null;
  }

  const hashFrom = line.from + hashOffset;
  if (!hasTagBoundary(line.text, hashOffset) || isMarkdownHeading(line.text)) {
    return null;
  }

  const node = syntaxTree(state).resolveInner(hashFrom, 1);
  if (node !== null && protectedNodeNames.has(node.name)) {
    return null;
  }
  let parent = node?.parent ?? null;
  while (parent !== null) {
    if (protectedNodeNames.has(parent.name)) {
      return null;
    }
    parent = parent.parent;
  }

  return {
    from: hashFrom + 1,
    to: position,
    prefix,
  };
}

export function filterTagSuggestions(
  suggestions: readonly TagSuggestion[],
  prefix: string,
): TagSuggestion[] {
  return filterPreparedTagSuggestions(
    prepareTagSuggestions(suggestions),
    prefix,
  );
}

function prepareTagSuggestions(
  suggestions: readonly TagSuggestion[],
): PreparedTagSuggestions {
  const parentNames = new Set<string>();
  const prepared = suggestions.map((suggestion) => {
    let slash = suggestion.name.indexOf('/');
    while (slash >= 0) {
      parentNames.add(suggestion.name.slice(0, slash));
      slash = suggestion.name.indexOf('/', slash + 1);
    }
    const normalizedName = normalizeTagText(suggestion.name);
    return {
      suggestion,
      normalizedName,
      segments: normalizedName.includes('/')
        ? normalizedName.split('/')
        : [normalizedName],
      hasChildren: false,
    };
  });
  for (const item of prepared) {
    item.hasChildren = parentNames.has(item.suggestion.name);
  }
  prepared.sort(comparePreparedSuggestions);
  const exactByName = new Map<string, PreparedTagSuggestion[]>();
  for (const item of prepared) {
    const matches = exactByName.get(item.normalizedName) ?? [];
    matches.push(item);
    exactByName.set(item.normalizedName, matches);
  }
  return { items: prepared, exactByName };
}

function filterPreparedTagSuggestions(
  suggestions: PreparedTagSuggestions,
  prefix: string,
): TagSuggestion[] {
  const normalizedPrefix = normalizeTagText(prefix);
  const exact =
    suggestions.exactByName.get(normalizedPrefix)?.slice(0, 8) ?? [];
  if (exact.length >= 8) {
    return exact.map((item) => item.suggestion);
  }
  const matches: PreparedTagSuggestion[] = [];
  const remaining = 8 - exact.length;
  for (const item of suggestions.items) {
    if (item.normalizedName === normalizedPrefix) {
      continue;
    }
    if (
      item.normalizedName.startsWith(normalizedPrefix) ||
      (!normalizedPrefix.includes('/') &&
        item.segments.some((segment) => segment.startsWith(normalizedPrefix)))
    ) {
      matches.push(item);
      if (matches.length === remaining) {
        break;
      }
    }
  }
  return [...exact, ...matches].map((item) => item.suggestion);
}

function comparePreparedSuggestions(
  left: PreparedTagSuggestion,
  right: PreparedTagSuggestion,
): number {
  return (
    right.suggestion.count - left.suggestion.count ||
    tagNameCollator.compare(left.suggestion.name, right.suggestion.name)
  );
}

export function tagCompletionExtension(
  getSuggestions: () => readonly TagSuggestion[],
  beforeAccept: () => void,
): Extension[] {
  let suggestions: readonly TagSuggestion[] | null = null;
  let preparedSuggestions: PreparedTagSuggestions = {
    items: [],
    exactByName: new Map(),
  };
  const source: CompletionSource = (context) => {
    const currentSuggestions = getSuggestions();
    if (currentSuggestions !== suggestions) {
      suggestions = currentSuggestions;
      preparedSuggestions = prepareTagSuggestions(currentSuggestions);
    }
    return getTagCompletion(context, preparedSuggestions, beforeAccept);
  };

  return [
    autocompletion({
      override: [source],
      activateOnTyping: false,
      activateOnTypingDelay: 0,
      closeOnBlur: true,
      defaultKeymap: false,
      icons: false,
      interactionDelay: 0,
      maxRenderedOptions: 8,
      tooltipClass: () => 'cm-chernovik-tag-completion',
    }),
    compositionState,
    completionDismissedState,
    tagInputCompletionPlugin,
    EditorView.domEventHandlers({
      compositionstart: (_event, view) => {
        view.dispatch({ effects: compositionChanged.of(true) });
        closeCompletion(view);
        return false;
      },
      compositionend: (_event, view) => {
        view.dispatch({ effects: compositionChanged.of(false) });
        queueMicrotask(() => {
          if (view.dom.isConnected) {
            startCompletion(view);
          }
        });
        return false;
      },
    }),
  ];
}

export function refreshActiveTagCompletion(view: EditorView): void {
  if (
    completionStatus(view.state) !== null &&
    getTagQuery(
      view.state,
      view.state.selection.main.head,
      view.composing || view.state.field(compositionState),
    ) !== null
  ) {
    startCompletion(view);
  }
}

const tagInputCompletionPlugin = ViewPlugin.fromClass(
  class {
    update(update: ViewUpdate): void {
      if (
        update.view.composing ||
        update.state.field(compositionState) ||
        !update.docChanged ||
        !hasUserInsertion(update)
      ) {
        return;
      }
      const wasDismissed = update.startState.field(completionDismissedState);
      const completionActive = completionStatus(update.startState) !== null;
      if (
        !completionActive &&
        !wasDismissed &&
        !hasHashInsertion(update) &&
        !isInsideTag(update.startState)
      ) {
        return;
      }
      queueMicrotask(() => {
        if (update.view.dom.isConnected) {
          startCompletion(update.view);
        }
      });
    }
  },
);

function getTagCompletion(
  context: CompletionContext,
  suggestions: PreparedTagSuggestions,
  beforeAccept: () => void,
) {
  const query = getTagQuery(
    context.state,
    context.pos,
    context.state.field(compositionState),
  );
  if (!query) {
    return null;
  }
  const matches = filterPreparedTagSuggestions(suggestions, query.prefix);
  if (matches.length === 0) {
    return null;
  }

  const options = matches.map<Completion>((suggestion) => ({
    label: suggestion.name,
    detail: String(suggestion.count),
    type: 'tag',
    apply(view, _completion, from, to) {
      beforeAccept();
      const prepared = suggestions.items.find(
        (item) => item.suggestion === suggestion,
      );
      const hasChildren = prepared?.hasChildren ?? false;
      const nextCharacter = view.state.sliceDoc(to, to + 1);
      const insert = hasChildren
        ? `${suggestion.name}/`
        : `${suggestion.name}${nextCharacter === ' ' || to === view.state.doc.length ? '' : ' '}`;
      const cursor = from + insert.length;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: cursor },
      });
      if (hasChildren) {
        startCompletion(view);
      }
    },
  }));
  return {
    from: query.from,
    options,
    filter: false,
    validFor: /^[\p{L}\p{N}\p{M}_/-]*$/u,
  };
}

export function tagCompletionKeymap(): KeyBinding[] {
  return [
    { key: 'ArrowDown', run: (view: EditorView) => moveIfActive(view, true) },
    { key: 'ArrowUp', run: (view: EditorView) => moveIfActive(view, false) },
    { key: 'Enter', run: acceptIfActive },
    { key: 'Tab', run: acceptIfActive },
    { key: 'Escape', run: closeIfActive },
  ];
}

function moveIfActive(view: EditorView, forward: boolean): boolean {
  return completionStatus(view.state) === 'active'
    ? moveCompletionSelection(forward)(view)
    : false;
}

function acceptIfActive(view: EditorView): boolean {
  return completionStatus(view.state) === 'active'
    ? acceptCompletion(view)
    : false;
}

function closeIfActive(view: EditorView): boolean {
  if (completionStatus(view.state) !== 'active') {
    return false;
  }
  const closed = closeCompletion(view);
  if (closed) {
    view.dispatch({ effects: completionDismissed.of(true) });
  }
  return closed;
}

function hasTagBoundary(line: string, hashOffset: number): boolean {
  if (hashOffset === 0 || (hashOffset === 1 && line[0] === '\uFEFF')) {
    return true;
  }
  const previous = line.slice(hashOffset - 1, hashOffset);
  if (previous === undefined || previous === '\\') {
    return false;
  }
  return /[\p{White_Space}(«"“*~]/u.test(previous);
}

function hasUserInsertion(update: ViewUpdate): boolean {
  return update.transactions.some((transaction) => {
    if (
      !transaction.docChanged ||
      (!transaction.isUserEvent('input.type') &&
        !transaction.isUserEvent('input.paste') &&
        !transaction.isUserEvent('input.drop'))
    ) {
      return false;
    }
    let inserted = false;
    transaction.changes.iterChanges((_from, _to, _newFrom, _newTo, text) => {
      if (text.length > 0) {
        inserted = true;
      }
    });
    return inserted;
  });
}

function hasHashInsertion(update: ViewUpdate): boolean {
  let hasHash = false;
  for (const transaction of update.transactions) {
    if (!transaction.docChanged) {
      continue;
    }
    transaction.changes.iterChanges((_from, _to, _newFrom, _newTo, text) => {
      if (text.toString().includes('#')) {
        hasHash = true;
      }
    });
    if (hasHash) {
      return true;
    }
  }
  return false;
}

function isInsideTag(state: EditorState): boolean {
  const node = syntaxTree(state).resolveInner(state.selection.main.head, -1);
  if (node.name === 'Tag') {
    return true;
  }
  let parent = node.parent;
  while (parent !== null) {
    if (parent.name === 'Tag') {
      return true;
    }
    parent = parent.parent;
  }
  return false;
}

function isMarkdownHeading(line: string): boolean {
  return /^ {0,3}#{1,6}\s/u.test(line);
}

function normalizeTagText(value: string): string {
  const lowered = value.toLowerCase();
  if (
    /^[\u0020-\u007F\u0400-\u045F]*$/u.test(lowered) &&
    !lowered.includes('ё')
  ) {
    return lowered;
  }
  return lowered
    .replaceAll('ё', '\uE000')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('\uE000', 'ё');
}
