import { EditorState, StateEffect, type Extension } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { findTitleRange, markdownParser } from '@chernovik/core/markdown';
import type { isProtected } from '@chernovik/core/markdown';

type SyntaxNode = Parameters<typeof isProtected>[0];
type MarkdownTree = ReturnType<typeof markdownParser.parse>;

export interface LivePreviewRange {
  kind: 'replace' | 'mark' | 'line';
  className: string;
  from: number;
  to: number;
}

interface TextSource {
  readonly length: number;
  slice(from: number, to: number): string;
  lineAt(position: number): { from: number; to: number };
}

export interface PositionRange {
  from: number;
  to: number;
  empty: boolean;
}

type TitleRange = { from: number; to: number } | null;

const refreshLivePreview = StateEffect.define<void>();
const MARK_CLASS = 'cm-chernovik-mark-visible';

export const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    atomicRanges: DecorationSet;
    titleRange: TitleRange;
    composing = false;
    destroyed = false;

    constructor(readonly view: EditorView) {
      this.titleRange = findTitleRange(
        view.state.doc.toString(),
        syntaxTree(view.state),
      );
      const result = createLivePreviewDecorations(view, this.titleRange);
      this.decorations = result.decorations;
      this.atomicRanges = result.atomicRanges;
    }

    update(update: ViewUpdate): void {
      if (this.composing || update.view.composing) {
        return;
      }
      if (update.docChanged && changesTouchTitle(update, this.titleRange)) {
        this.titleRange = findTitleRange(
          update.state.doc.toString(),
          syntaxTree(update.state),
        );
      }
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.startState.facet(EditorState.readOnly) !==
          update.state.facet(EditorState.readOnly) ||
        update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(refreshLivePreview)),
        )
      ) {
        this.refresh();
      }
    }

    setCompositionActive(active: boolean): void {
      this.composing = active;
      if (!active) {
        queueMicrotask(() => {
          if (!this.destroyed) {
            this.view.dispatch({ effects: refreshLivePreview.of() });
          }
        });
      }
    }

    destroy(): void {
      this.destroyed = true;
    }

    refresh(): void {
      const result = createLivePreviewDecorations(this.view, this.titleRange);
      this.decorations = result.decorations;
      this.atomicRanges = result.atomicRanges;
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export const livePreviewAtomicRanges = EditorView.atomicRanges.of(
  (view) => view.plugin(livePreviewPlugin)?.atomicRanges ?? Decoration.none,
);

function changesTouchTitle(
  update: ViewUpdate,
  titleRange: TitleRange,
): boolean {
  if (titleRange === null) {
    return update.docChanged;
  }
  let touchesTitle = false;
  update.changes.iterChangedRanges((fromA) => {
    if (fromA <= titleRange.to) {
      touchesTitle = true;
    }
  });
  return touchesTitle;
}

export const livePreviewCompositionHandlers = EditorView.domEventHandlers({
  compositionstart: (_event, view) => {
    view.plugin(livePreviewPlugin)?.setCompositionActive(true);
    return false;
  },
  compositionend: (_event, view) => {
    view.plugin(livePreviewPlugin)?.setCompositionActive(false);
    return false;
  },
});

export function getExpandedVisibleRanges(view: EditorView): PositionRange[] {
  const documentLength = view.state.doc.length;
  const visibleRanges = view.visibleRanges;
  const screenLength = Math.max(
    view.viewport.to - view.viewport.from,
    view.defaultLineHeight,
  );
  const ranges = (visibleRanges.length === 0 ? [view.viewport] : visibleRanges)
    .map(({ from, to }) => ({
      from: Math.max(0, from - screenLength),
      to: Math.min(documentLength, to + screenLength),
      empty: false,
    }))
    .sort((left, right) => left.from - right.from);
  const merged: PositionRange[] = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous !== undefined && range.from <= previous.to) {
      previous.to = Math.max(previous.to, range.to);
    } else {
      merged.push(range);
    }
  }
  return merged;
}

export function collectLivePreviewRanges(
  text: string,
  visibleRanges: readonly { from: number; to: number }[],
  selections: readonly PositionRange[],
  readOnly = false,
): LivePreviewRange[] {
  const source: TextSource = {
    length: text.length,
    slice: (from, to) => text.slice(from, to),
    lineAt: (position) => lineAt(text, position),
  };
  return collectRanges(
    markdownParser.parse(text),
    source,
    normalizeRanges(visibleRanges, text.length),
    selections,
    readOnly,
  );
}

function createLivePreviewDecorations(
  view: EditorView,
  titleRange: TitleRange,
): {
  decorations: DecorationSet;
  atomicRanges: DecorationSet;
} {
  const ranges = getExpandedVisibleRanges(view);
  const to = ranges.reduce((maximum, range) => Math.max(maximum, range.to), 0);
  const tree = ensureSyntaxTree(view.state, to, 100) ?? syntaxTree(view.state);
  const source: TextSource = {
    length: view.state.doc.length,
    slice: (from, end) => view.state.doc.sliceString(from, end),
    lineAt: (position) => {
      const line = view.state.doc.lineAt(position);
      return { from: line.from, to: line.to };
    },
  };
  const selections = view.state.selection.ranges.map(({ from, to, empty }) => ({
    from,
    to,
    empty,
  }));
  const previewRanges = collectRanges(
    tree,
    source,
    ranges,
    selections,
    view.state.facet(EditorState.readOnly),
    titleRange,
  );
  const decorations = previewRanges.flatMap((range) => {
    if (range.kind === 'line') {
      return [Decoration.line({ class: range.className }).range(range.from)];
    }
    if (range.kind === 'replace') {
      if (range.className === 'cm-chernovik-heading-marker') {
        return [
          Decoration.replace({
            widget: new HeadingMarkerWidget(
              view.state.doc.sliceString(range.from, range.to),
            ),
          }).range(range.from, range.to),
        ];
      }
      return [
        Decoration.replace({ class: range.className }).range(
          range.from,
          range.to,
        ),
      ];
    }
    return [
      Decoration.mark({ class: range.className }).range(range.from, range.to),
    ];
  });
  return {
    decorations: Decoration.set(decorations, true),
    atomicRanges: Decoration.set(
      previewRanges
        .filter((range) => range.kind === 'replace')
        .map((range) => Decoration.replace({}).range(range.from, range.to)),
      true,
    ),
  };
}

function collectRanges(
  tree: MarkdownTree,
  source: TextSource,
  regions: readonly { from: number; to: number }[],
  selections: readonly PositionRange[],
  readOnly: boolean,
  titleRange: TitleRange = findTitleRange(source.slice(0, source.length), tree),
): LivePreviewRange[] {
  const nodes = collectNodes(tree, regions);
  const activeLines = getActiveLines(source, selections, readOnly);
  const ranges: LivePreviewRange[] = [];
  const seen = new Set<string>();
  const addRange = (range: LivePreviewRange): void => {
    if (range.from < 0 || range.to < range.from || range.to > source.length) {
      return;
    }
    const key = `${range.kind}:${range.className}:${range.from}:${range.to}`;
    if (!seen.has(key)) {
      seen.add(key);
      ranges.push(range);
    }
  };
  if (titleRange !== null) {
    const titleLine = source.lineAt(titleRange.from);
    if (
      regions.some(
        (region) => region.from <= titleLine.to && region.to >= titleLine.from,
      )
    ) {
      addRange({
        kind: 'line',
        className: 'cm-chernovik-title-line',
        from: titleLine.from,
        to: titleLine.from,
      });
    }
  }
  const quoteMarkerCounts = new Map<number, number>();
  const quoteLevels = new Map<number, number>();

  for (const node of nodes) {
    if (node.name === 'QuoteMark') {
      const line = source.lineAt(node.from).from;
      quoteMarkerCounts.set(line, (quoteMarkerCounts.get(line) ?? 0) + 1);
    } else if (node.name === 'Blockquote') {
      const level = quoteDepth(node);
      for (const region of regions) {
        const from = Math.max(node.from, region.from);
        const to = Math.min(node.to, region.to);
        if (from > to) {
          continue;
        }
        let line = source.lineAt(from).from;
        const finalLine = source.lineAt(to).from;
        while (line <= finalLine) {
          quoteLevels.set(line, Math.max(quoteLevels.get(line) ?? 0, level));
          const nextLine = source.lineAt(line).to + 1;
          if (nextLine <= line || nextLine > source.length) {
            break;
          }
          line = nextLine;
        }
      }
    }
  }
  for (const [line, markerCount] of quoteMarkerCounts) {
    quoteLevels.set(line, Math.max(quoteLevels.get(line) ?? 0, markerCount));
  }
  for (const [line, level] of quoteLevels) {
    addRange({
      kind: 'line',
      className: `cm-chernovik-quote-line-${Math.min(level, 6)}`,
      from: line,
      to: line,
    });
  }

  const addMarkup = (
    node: SyntaxNode,
    from = node.from,
    to = node.to,
  ): void => {
    if (to <= from) {
      return;
    }
    addRange(
      isActivePosition(node.from, activeLines)
        ? { kind: 'mark', className: MARK_CLASS, from, to }
        : {
            kind: 'replace',
            className: 'cm-chernovik-mark-hidden',
            from,
            to,
          },
    );
  };

  for (const node of nodes) {
    if (node.name === 'HeaderMark') {
      const line = source.lineAt(node.to);
      let to = node.to;
      while (to < line.to && /[ \t]/u.test(source.slice(to, to + 1))) {
        to += 1;
      }
      addRange({
        kind: 'replace',
        className: isActivePosition(node.from, activeLines)
          ? 'cm-chernovik-heading-marker'
          : 'cm-chernovik-mark-hidden',
        from: node.from,
        to,
      });
    } else if (
      node.name === 'EmphasisMark' ||
      node.name === 'StrikethroughMark'
    ) {
      addMarkup(node);
    } else if (node.name === 'CodeMark') {
      if (findAncestor(node, 'FencedCode') !== null) {
        addRange({
          kind: 'mark',
          className: 'cm-chernovik-code-fence-mark',
          from: node.from,
          to: node.to,
        });
      } else {
        addMarkup(node);
      }
    } else if (node.name === 'QuoteMark') {
      const line = source.lineAt(node.from);
      const beforeMarker = source.slice(line.from, node.from);
      if (/^[ \t]+$/u.test(beforeMarker)) {
        addRange({
          kind: 'replace',
          className: 'cm-chernovik-mark-hidden',
          from: line.from,
          to: node.from,
        });
      }
      const nextCharacter = source.slice(node.to, node.to + 1);
      addRange({
        kind: 'replace',
        className: 'cm-chernovik-mark-hidden',
        from: node.from,
        to: node.to + Number(nextCharacter === ' ' || nextCharacter === '\t'),
      });
    } else if (node.name === 'LinkMark') {
      addMarkup(node);
    } else if (node.name === 'URL' && findAncestor(node, 'Link') !== null) {
      addMarkup(node);
    } else if (node.name === 'HorizontalRule') {
      if (!isActivePosition(node.from, activeLines)) {
        addRange({
          kind: 'replace',
          className: 'cm-chernovik-mark-hidden',
          from: node.from,
          to: node.to,
        });
        const line = source.lineAt(node.from).from;
        addRange({
          kind: 'line',
          className: 'cm-chernovik-horizontal-rule-line',
          from: line,
          to: line,
        });
      }
    } else if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
      addCodeBlockLines(node, source, regions, addRange);
    }
  }

  return ranges.sort(
    (left, right) => left.from - right.from || left.to - right.to,
  );
}

class HeadingMarkerWidget extends WidgetType {
  constructor(readonly value: string) {
    super();
  }

  override toDOM(): HTMLElement {
    const marker = document.createElement('span');
    marker.className = 'cm-chernovik-heading-marker';
    marker.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'cm-chernovik-heading-marker-text';
    text.textContent = this.value;
    marker.append(text);
    return marker;
  }

  override eq(other: HeadingMarkerWidget): boolean {
    return this.value === other.value;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function collectNodes(
  tree: MarkdownTree,
  regions: readonly { from: number; to: number }[],
): SyntaxNode[] {
  const nodes: SyntaxNode[] = [];
  for (const region of regions) {
    tree.iterate({
      from: region.from,
      to: region.to,
      enter: (node) => {
        nodes.push(node.node);
      },
    });
  }
  return nodes;
}

function addCodeBlockLines(
  node: SyntaxNode,
  source: TextSource,
  regions: readonly { from: number; to: number }[],
  addRange: (range: LivePreviewRange) => void,
): void {
  const openFence = children(node).find((child) => child.name === 'CodeMark');
  const codeMarks = children(node).filter((child) => child.name === 'CodeMark');
  const closeFence = codeMarks.length > 1 ? codeMarks.at(-1) : undefined;
  for (const region of regions) {
    const from = Math.max(node.from, region.from);
    const to = Math.min(node.to, region.to);
    if (from > to) {
      continue;
    }
    let line = source.lineAt(from).from;
    const finalLine = source.lineAt(to).from;
    const firstLine = source.lineAt(node.from).from;
    const lastLine = source.lineAt(
      closeFence?.from ?? Math.max(node.from, node.to - 1),
    ).from;
    while (line <= finalLine) {
      const isFence =
        (openFence !== undefined &&
          line === source.lineAt(openFence.from).from) ||
        (closeFence !== undefined &&
          line === source.lineAt(closeFence.from).from);
      addRange({
        kind: 'line',
        className: isFence
          ? 'cm-chernovik-code-fence-line'
          : 'cm-chernovik-code-line',
        from: line,
        to: line,
      });
      if (line === firstLine) {
        addRange({
          kind: 'line',
          className: 'cm-chernovik-code-first-line',
          from: line,
          to: line,
        });
      }
      if (line === lastLine) {
        addRange({
          kind: 'line',
          className: 'cm-chernovik-code-last-line',
          from: line,
          to: line,
        });
      }
      const nextLine = source.lineAt(line).to + 1;
      if (nextLine <= line || nextLine > source.length) {
        break;
      }
      line = nextLine;
    }
  }
}

function getActiveLines(
  source: TextSource,
  selections: readonly PositionRange[],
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

function normalizeRanges(
  ranges: readonly { from: number; to: number }[],
  length: number,
): { from: number; to: number }[] {
  return ranges
    .map(({ from, to }) => ({
      from: Math.max(0, from),
      to: Math.min(length, to),
    }))
    .filter(({ from, to }) => from <= to);
}

function lineAt(text: string, position: number): { from: number; to: number } {
  const from = text.lastIndexOf('\n', position - 1) + 1;
  const newline = text.indexOf('\n', position);
  return { from, to: newline < 0 ? text.length : newline };
}

function findAncestor(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === name) {
      return parent;
    }
  }
  return null;
}

function quoteDepth(node: SyntaxNode): number {
  let depth = 1;
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === 'Blockquote') {
      depth += 1;
    }
  }
  return depth;
}

function children(node: SyntaxNode): SyntaxNode[] {
  const result: SyntaxNode[] = [];
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    result.push(child);
  }
  return result;
}

export function livePreviewExtensions(): readonly Extension[] {
  return [
    livePreviewPlugin,
    livePreviewAtomicRanges,
    livePreviewCompositionHandlers,
  ];
}
