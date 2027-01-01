import { EditorState, Transaction, type Range } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { markdownParser } from '@chernovik/core/markdown';
import type { isProtected } from '@chernovik/core/markdown';
import { getExpandedVisibleRanges } from './live-preview.js';

type SyntaxNode = Parameters<typeof isProtected>[0];
type MarkdownTree = ReturnType<typeof markdownParser.parse>;

interface ListDecorationRange {
  kind: 'replace' | 'mark' | 'line';
  className: string;
  from: number;
  to: number;
  widget?: 'bullet' | 'ordered' | 'task';
  value?: string;
  checked?: boolean;
  markerText?: string;
  label?: string;
  depth?: number;
}

interface TextSource {
  readonly length: number;
  slice(from: number, to: number): string;
  lineAt(position: number): { from: number; to: number };
}

const bulletGlyphs = ['•', '◦', '▪'];
const quotePrefixPattern = /^(?:[ \t]{0,3}>[ \t]?)+/u;

export function collectListDecorationRanges(
  text: string,
  visibleRanges: readonly { from: number; to: number }[],
  selections: readonly { from: number; to: number; empty: boolean }[],
  readOnly = false,
): ListDecorationRange[] {
  const source: TextSource = {
    length: text.length,
    slice: (from, to) => text.slice(from, to),
    lineAt: (position) => lineAt(text, position),
  };
  return collectRanges(
    markdownParser.parse(text),
    source,
    visibleRanges,
    selections,
    readOnly,
  );
}

export function createListDecorations(view: EditorView): DecorationSet {
  const visibleRanges = getExpandedVisibleRanges(view);
  const end = visibleRanges.reduce(
    (maximum, range) => Math.max(maximum, range.to),
    0,
  );
  const tree = ensureSyntaxTree(view.state, end, 100) ?? syntaxTree(view.state);
  const source: TextSource = {
    length: view.state.doc.length,
    slice: (from, to) => view.state.doc.sliceString(from, to),
    lineAt: (position) => {
      const line = view.state.doc.lineAt(position);
      return { from: line.from, to: line.to };
    },
  };
  return makeDecorationSet(
    collectRanges(
      tree,
      source,
      visibleRanges,
      view.state.selection.ranges.map(({ from, to, empty }) => ({
        from,
        to,
        empty,
      })),
      view.state.facet(EditorState.readOnly),
    ),
    view,
  );
}

export const listDecorationPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = createListDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.startState.facet(EditorState.readOnly) !==
          update.state.facet(EditorState.readOnly)
      ) {
        this.decorations = createListDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function collectRanges(
  tree: MarkdownTree,
  source: TextSource,
  visibleRanges: readonly { from: number; to: number }[],
  selections: readonly { from: number; to: number; empty: boolean }[],
  readOnly: boolean,
): ListDecorationRange[] {
  const nodes = collectNodes(tree, visibleRanges);
  const taskMarkers = new Map<SyntaxNode, SyntaxNode>();
  const listItems = nodes.filter((node) => node.name === 'ListItem');

  for (const node of nodes) {
    if (node.name !== 'TaskMarker') {
      continue;
    }
    const item = findAncestor(node, 'ListItem');
    if (item !== null) {
      taskMarkers.set(item, node);
    }
  }

  const activeLines = getActiveLines(source, selections, readOnly);
  const ranges: ListDecorationRange[] = [];
  const seen = new Set<string>();
  const addRange = (range: ListDecorationRange): void => {
    const key = `${range.kind}:${range.className}:${range.from}:${range.to}:${range.widget ?? ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      ranges.push(range);
    }
  };

  for (const node of nodes) {
    if (node.name !== 'ListMark') {
      continue;
    }
    const item = findAncestor(node, 'ListItem');
    if (item === null) {
      continue;
    }
    const depth = Math.min(listDepth(item), 8);
    const taskMarker = taskMarkers.get(item);
    const active = isActivePosition(node.from, activeLines);
    const line = source.lineAt(node.from);
    const beforeMarker = source.slice(line.from, node.from);
    const quoteLength = quotePrefixPattern.exec(beforeMarker)?.[0].length ?? 0;
    const indentationFrom = line.from + quoteLength;
    if (indentationFrom < node.from) {
      addRange({
        kind: 'replace',
        className: 'cm-chernovik-list-indent',
        from: indentationFrom,
        to: node.from,
      });
    }
    if (taskMarker !== undefined) {
      const replaceTo = active
        ? taskMarker.to
        : consumeWhitespace(source, taskMarker.to);
      addRange({
        kind: active ? 'mark' : 'replace',
        className: active
          ? 'cm-chernovik-list-mark-visible'
          : 'cm-chernovik-task-marker',
        from: node.from,
        to: replaceTo,
        ...(active ? {} : { widget: 'task' as const }),
        checked: isCheckedTask(taskMarker, source),
        markerText: source.slice(node.from, replaceTo),
        label:
          source.slice(taskMarker.to, source.lineAt(item.to).to).trim() ||
          source.slice(node.from, taskMarker.to),
        depth,
      });
    } else if (findAncestor(node, 'BulletList') !== null) {
      const replaceTo = active ? node.to : consumeWhitespace(source, node.to);
      addRange({
        kind: active ? 'mark' : 'replace',
        className: active
          ? 'cm-chernovik-list-mark-visible'
          : 'cm-chernovik-list-bullet',
        from: node.from,
        to: replaceTo,
        ...(active
          ? {}
          : {
              widget: 'bullet' as const,
              value: bulletGlyphs[(depth - 1) % bulletGlyphs.length] ?? '•',
            }),
        depth,
      });
    } else if (findAncestor(node, 'OrderedList') !== null) {
      addRange(
        active
          ? {
              kind: 'mark',
              className: 'cm-chernovik-list-ordered-marker',
              from: node.from,
              to: node.to,
              depth,
            }
          : {
              kind: 'replace',
              className: 'cm-chernovik-list-ordered-widget',
              from: node.from,
              to: consumeWhitespace(source, node.to),
              widget: 'ordered',
              value: source.slice(node.from, node.to),
              depth,
            },
      );
    }
  }

  const lineDepths = new Map<number, number>();
  for (const item of listItems) {
    const depth = Math.min(listDepth(item), 8);
    for (const region of visibleRanges) {
      const from = Math.max(item.from, region.from);
      const to = Math.min(item.to, region.to);
      if (from > to) {
        continue;
      }
      for (const node of nodes) {
        if (
          (node.name !== 'BulletList' && node.name !== 'OrderedList') ||
          findAncestor(node, 'ListItem') !== null
        ) {
          continue;
        }
        const firstLine = source.lineAt(node.from).from;
        const lastLine = source.lineAt(Math.max(node.from, node.to - 1)).from;
        addRange({
          kind: 'line',
          className: 'cm-chernovik-list-start',
          from: firstLine,
          to: firstLine,
        });
        addRange({
          kind: 'line',
          className: 'cm-chernovik-list-end',
          from: lastLine,
          to: lastLine,
        });
      }
      let line = source.lineAt(from).from;
      const finalLine = source.lineAt(to).from;
      while (line <= finalLine) {
        lineDepths.set(line, Math.max(lineDepths.get(line) ?? 0, depth));
        const nextLine = source.lineAt(line).to + 1;
        if (nextLine <= line || nextLine > source.length) {
          break;
        }
        line = nextLine;
      }
    }
  }
  for (const [from, depth] of lineDepths) {
    addRange({
      kind: 'line',
      className: `cm-chernovik-list-level-${depth}`,
      from,
      to: from,
      depth,
    });
    if (isActivePosition(from, activeLines)) {
      addRange({
        kind: 'line',
        className: 'cm-chernovik-list-active-line',
        from,
        to: from,
        depth,
      });
    }
  }

  return ranges.sort(
    (left, right) => left.from - right.from || left.to - right.to,
  );
}

function makeDecorationSet(
  ranges: readonly ListDecorationRange[],
  view: EditorView,
): DecorationSet {
  const decorations: Range<Decoration>[] = ranges.map((range) => {
    if (range.kind === 'line') {
      return Decoration.line({ class: range.className }).range(range.from);
    }
    if (range.widget === 'bullet') {
      return Decoration.replace({
        widget: new ListMarkerWidget(
          range.value ?? '',
          'cm-chernovik-list-bullet-widget',
        ),
      }).range(range.from, range.to);
    }
    if (range.widget === 'ordered') {
      return Decoration.replace({
        widget: new ListMarkerWidget(
          range.value ?? '',
          'cm-chernovik-list-ordered-widget',
        ),
      }).range(range.from, range.to);
    }
    if (range.widget === 'task') {
      return Decoration.replace({
        widget: new TaskCheckboxWidget(
          range.from,
          range.to,
          range.checked ?? false,
          range.markerText ?? '- [ ]',
          range.label ?? '',
          view.state.facet(EditorState.readOnly),
        ),
      }).range(range.from, range.to);
    }
    if (range.kind === 'replace') {
      return Decoration.replace({ class: range.className }).range(
        range.from,
        range.to,
      );
    }
    return Decoration.mark({ class: range.className }).range(
      range.from,
      range.to,
    );
  });
  return Decoration.set(decorations, true);
}

class ListMarkerWidget extends WidgetType {
  constructor(
    readonly value: string,
    readonly className: string,
  ) {
    super();
  }

  override toDOM(): HTMLElement {
    const marker = document.createElement('span');
    marker.className = this.className;
    marker.setAttribute('aria-hidden', 'true');
    marker.textContent = this.value;
    return marker;
  }

  override eq(other: ListMarkerWidget): boolean {
    return this.value === other.value && this.className === other.className;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

class TaskCheckboxWidget extends WidgetType {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly checked: boolean,
    readonly markerText: string,
    readonly label: string,
    readonly readOnly: boolean,
  ) {
    super();
  }

  override toDOM(view: EditorView): HTMLElement {
    const checkbox = document.createElement('input');
    checkbox.className = 'cm-chernovik-task-checkbox';
    checkbox.type = 'checkbox';
    checkbox.checked = this.checked;
    checkbox.disabled = this.readOnly;
    checkbox.setAttribute('aria-label', this.label);
    checkbox.addEventListener('click', (event) => {
      event.preventDefault();
      if (!this.readOnly) {
        view.dispatch({
          changes: {
            from: this.from,
            to: this.to,
            insert: this.markerText.replace(
              /\[[ xX]\]/u,
              this.checked ? '[ ]' : '[x]',
            ),
          },
          annotations: Transaction.userEvent.of('input.toggleTask'),
        });
      }
    });
    return checkbox;
  }

  override eq(other: TaskCheckboxWidget): boolean {
    return (
      this.from === other.from &&
      this.to === other.to &&
      this.checked === other.checked &&
      this.markerText === other.markerText &&
      this.label === other.label &&
      this.readOnly === other.readOnly
    );
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function collectNodes(
  tree: MarkdownTree,
  ranges: readonly { from: number; to: number }[],
): SyntaxNode[] {
  const nodes: SyntaxNode[] = [];
  for (const range of ranges) {
    tree.iterate({
      from: range.from,
      to: range.to,
      enter: (node) => {
        nodes.push(node.node);
      },
    });
  }
  return nodes;
}

function getActiveLines(
  source: TextSource,
  selections: readonly { from: number; to: number; empty: boolean }[],
  readOnly: boolean,
): { from: number; to: number }[] {
  return selections.flatMap((selection) => {
    if (readOnly && selection.empty) {
      return [];
    }
    return [
      {
        from: source.lineAt(selection.from).from,
        to: source.lineAt(selection.to).to,
      },
    ];
  });
}

function isActivePosition(
  position: number,
  activeLines: readonly { from: number; to: number }[],
): boolean {
  return activeLines.some(
    (line) => position >= line.from && position <= line.to,
  );
}

function listDepth(node: SyntaxNode): number {
  let depth = 0;
  for (
    let current: SyntaxNode | null = node;
    current !== null;
    current = current.parent
  ) {
    if (current.name === 'ListItem') {
      depth += 1;
    }
  }
  return Math.max(depth, 1);
}

function findAncestor(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === name) {
      return parent;
    }
  }
  return null;
}

function isCheckedTask(node: SyntaxNode, source: TextSource): boolean {
  const marker = source.slice(node.from, node.to);
  return marker === '[x]' || marker === '[X]';
}

function consumeWhitespace(source: TextSource, position: number): number {
  const lineEnd = source.lineAt(position).to;
  let end = position;
  while (end < lineEnd && /[ \t]/u.test(source.slice(end, end + 1))) {
    end += 1;
  }
  return end;
}

function lineAt(text: string, position: number): { from: number; to: number } {
  const from = text.lastIndexOf('\n', position - 1) + 1;
  const newline = text.indexOf('\n', position);
  return { from, to: newline < 0 ? text.length : newline };
}
