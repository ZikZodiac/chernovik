import { insertNewline } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import type { isProtected } from '@chernovik/core/markdown';

type SyntaxNode = Parameters<typeof isProtected>[0];

interface ListPrefix {
  quote: string;
  indentation: string;
  marker: string;
  separator: string;
  taskMarker: string;
  taskSpacing: string;
  contentFrom: number;
}

const quotePrefixPattern = /^(?:[ \t]{0,3}>[ \t]?)+/u;
const listPrefixPattern = /^([-*+]|\d+[.)])([ \t]+)(?:\[([ xX])\]([ \t]*))?/u;

export function handleListEnter(
  view: EditorView,
  beforeDispatch?: () => void,
): boolean {
  if (view.state.facet(EditorState.readOnly)) {
    return false;
  }
  if (isInsideCodeBlock(view)) {
    return insertNewline(view);
  }
  const selection = view.state.selection.main;
  if (!selection.empty) {
    return insertNewlineContinueMarkup(view);
  }
  const line = view.state.doc.lineAt(selection.head);
  const prefix = getListPrefix(view, line);
  if (prefix === null) {
    return insertNewlineContinueMarkup(view);
  }

  const content = line.text.slice(prefix.contentFrom);
  if (content.trim().length === 0) {
    const parent = findParentPrefix(view, line, prefix);
    const replacement =
      parent === null
        ? ''
        : [
            parent.indentation,
            parent.marker,
            parent.separator,
            prefix.taskMarker.length > 0 ? '[ ] ' : '',
          ].join('');
    const from = line.from + prefix.quote.length;
    const to = line.from + prefix.contentFrom;
    beforeDispatch?.();
    view.dispatch({
      changes: { from, to, insert: replacement },
      selection: { anchor: from + replacement.length },
    });
    return true;
  }

  const nextMarker = incrementOrderedMarker(prefix.marker);
  const task = prefix.taskMarker.length > 0 ? '[ ]' + prefix.taskSpacing : '';
  const continuation = [
    prefix.quote,
    prefix.indentation,
    nextMarker,
    prefix.separator,
    task,
  ].join('');
  beforeDispatch?.();
  view.dispatch({
    changes: {
      from: selection.head,
      insert: `\n${continuation}`,
    },
    selection: {
      anchor: selection.head + 1 + continuation.length,
    },
  });
  return true;
}

export function handleListShiftEnter(view: EditorView): boolean {
  if (
    view.state.facet(EditorState.readOnly) ||
    isInsideCodeBlock(view) ||
    !view.state.selection.main.empty
  ) {
    return false;
  }
  const selection = view.state.selection.main;
  const line = view.state.doc.lineAt(selection.head);
  const prefix = getListPrefix(view, line);
  if (prefix === null) {
    return false;
  }
  const continuationIndent =
    prefix.marker.length +
    prefix.separator.length +
    prefix.taskMarker.length +
    prefix.taskSpacing.length;
  const continuation =
    prefix.quote + prefix.indentation + ' '.repeat(continuationIndent);
  view.dispatch({
    changes: { from: selection.head, insert: `\n${continuation}` },
    selection: {
      anchor: selection.head + 1 + continuation.length,
    },
  });
  return true;
}

export function handleListBackspace(
  view: EditorView,
  beforeDispatch?: () => void,
): boolean {
  if (
    view.state.facet(EditorState.readOnly) ||
    isInsideCodeBlock(view) ||
    !view.state.selection.main.empty
  ) {
    return false;
  }
  const selection = view.state.selection.main;
  const line = view.state.doc.lineAt(selection.head);
  const prefix = getListPrefix(view, line);
  if (prefix === null || selection.head !== line.from + prefix.contentFrom) {
    return false;
  }
  if (prefix.taskMarker.length > 0) {
    const from =
      line.from +
      prefix.quote.length +
      prefix.indentation.length +
      prefix.marker.length +
      prefix.separator.length;
    beforeDispatch?.();
    view.dispatch({
      changes: { from, to: line.from + prefix.contentFrom, insert: '' },
      selection: { anchor: from },
    });
    return true;
  }

  const parent = findParentPrefix(view, line, prefix);
  if (parent !== null) {
    const remove = prefix.indentation.length - parent.indentation.length;
    const from =
      line.from + prefix.quote.length + prefix.indentation.length - remove;
    beforeDispatch?.();
    view.dispatch({
      changes: { from, to: from + remove, insert: '' },
      selection: { anchor: selection.head - remove },
    });
    return true;
  }

  const from = line.from + prefix.quote.length;
  beforeDispatch?.();
  view.dispatch({
    changes: {
      from,
      to: line.from + prefix.contentFrom,
      insert: '',
    },
  });
  return true;
}

export function isListSelection(view: EditorView): boolean {
  const selection = view.state.selection.main;
  const first = view.state.doc.lineAt(selection.from);
  const lastPosition =
    selection.to > selection.from ? selection.to - 1 : selection.to;
  const last = view.state.doc.lineAt(lastPosition);
  for (
    let lineNumber = first.number;
    lineNumber <= last.number;
    lineNumber += 1
  ) {
    const line = view.state.doc.line(lineNumber);
    if (getListPrefix(view, line) === null) {
      return false;
    }
  }
  return true;
}

export function isInsideCodeBlock(view: EditorView): boolean {
  const position = view.state.selection.main.head;
  let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(
    position,
    -1,
  );
  while (node !== null) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
      return true;
    }
    node = node.parent;
  }
  return false;
}

function getListPrefix(
  view: EditorView,
  line: { from: number; text: string },
): ListPrefix | null {
  const quote = quotePrefixPattern.exec(line.text)?.[0] ?? '';
  const rest = line.text.slice(quote.length);
  const indentation = /^[ \t]*/u.exec(rest)?.[0] ?? '';
  const markerFrom = quote.length + indentation.length;
  const match = listPrefixPattern.exec(rest.slice(indentation.length));
  if (match === null) {
    return null;
  }
  const marker = match[1];
  const separator = match[2];
  if (marker === undefined || separator === undefined) {
    return null;
  }
  const taskMarker = match[3] === undefined ? '' : `[${match[3]}]`;
  const taskSpacing = match[4] ?? '';
  const markerPosition = line.from + markerFrom;
  if (!hasAncestorAt(view, markerPosition + 1, 'ListItem')) {
    return null;
  }
  return {
    quote,
    indentation,
    marker,
    separator,
    taskMarker,
    taskSpacing,
    contentFrom:
      markerFrom +
      marker.length +
      separator.length +
      taskMarker.length +
      taskSpacing.length,
  };
}

function hasAncestorAt(
  view: EditorView,
  position: number,
  name: string,
): boolean {
  for (
    let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(
      position,
      -1,
    );
    node !== null;
    node = node.parent
  ) {
    if (node.name === name) {
      return true;
    }
  }
  return false;
}

function findParentPrefix(
  view: EditorView,
  line: { number: number },
  prefix: ListPrefix,
): ListPrefix | null {
  if (prefix.indentation.length === 0) {
    return null;
  }
  for (let lineNumber = line.number - 1; lineNumber > 0; lineNumber -= 1) {
    const previousLine = view.state.doc.line(lineNumber);
    const previous = getListPrefix(view, previousLine);
    if (
      previous !== null &&
      previous.quote === prefix.quote &&
      previous.indentation.length < prefix.indentation.length
    ) {
      return previous;
    }
  }
  return null;
}

function incrementOrderedMarker(marker: string): string {
  const match = /^(\d+)([.)])$/u.exec(marker);
  if (match === null) {
    return marker;
  }
  const number = Number(match[1]);
  const punctuation = match[2];
  return Number.isSafeInteger(number) && punctuation !== undefined
    ? `${number + 1}${punctuation}`
    : marker;
}
