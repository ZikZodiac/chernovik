import { isProtected, markdownParser } from '@chernovik/core/markdown';
import { StateEffect, type Range, type Text } from '@codemirror/state';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { findSearchMatchRanges } from '@chernovik/core/markdown';
import { getExpandedVisibleRanges } from './live-preview.js';
type SyntaxNode = Parameters<typeof isProtected>[0];
type MarkdownText = string | Text;

const searchHighlightsEffect = StateEffect.define<readonly string[] | null>();

export type SemanticDecorationKind = 'tag' | 'wikiLink';

export interface SemanticDecorationRange {
  kind: SemanticDecorationKind;
  from: number;
  to: number;
  value: string;
}

export interface EditorDecorationRange {
  className: string;
  from: number;
  to: number;
  kind?: SemanticDecorationKind;
  value?: string;
}

export function collectSemanticDecorationRanges(
  text: string,
): SemanticDecorationRange[] {
  return collectDecorationRanges(markdownParser.parse(text), text).flatMap(
    (range) =>
      range.kind === undefined || range.value === undefined
        ? []
        : [
            {
              kind: range.kind,
              from: range.from,
              to: range.to,
              value: range.value,
            },
          ],
  );
}

export function collectEditorDecorationRanges(
  text: string,
): EditorDecorationRange[] {
  return collectDecorationRanges(markdownParser.parse(text), text);
}

function collectDecorationRanges(
  tree: ReturnType<typeof markdownParser.parse>,
  text: MarkdownText,
  visibleRanges?: readonly { from: number; to: number }[],
): EditorDecorationRange[] {
  const ranges: EditorDecorationRange[] = [];
  const addRange = (range: EditorDecorationRange): void => {
    if (visibleRanges === undefined) {
      ranges.push(range);
      return;
    }
    for (const visible of visibleRanges) {
      const from = Math.max(range.from, visible.from);
      const to = Math.min(range.to, visible.to);
      if (from < to) {
        ranges.push({ ...range, from, to });
      }
    }
  };

  const visit = (node: SyntaxNode): void => {
    if (node.name === 'Tag' && !isProtected(node)) {
      addRange({
        className: 'cm-chernovik-tag',
        kind: 'tag',
        from: node.from,
        to: node.to,
        value: sliceText(text, node.from, node.to),
      });
    } else if (node.name === 'WikiLink' && !isProtected(node)) {
      addRange({
        className: 'cm-chernovik-wiki-link',
        kind: 'wikiLink',
        from: node.from,
        to: node.to,
        value: sliceText(text, node.from + 2, node.to - 2).replace(
          /^\p{White_Space}+|\p{White_Space}+$/gu,
          '',
        ),
      });
    } else if (node.name === 'Table') {
      addRange({
        className: 'cm-chernovik-table',
        from: node.from,
        to: node.to,
      });
    } else if (node.name === 'HorizontalRule') {
      addRange({
        className: 'cm-chernovik-horizontal-rule',
        from: node.from,
        to: node.to,
      });
    } else if (
      (node.name === 'FencedCode' || node.name === 'CodeBlock') &&
      node.from < node.to
    ) {
      addRange({
        className: 'cm-chernovik-code-block',
        from: node.from,
        to: node.to,
      });
    } else if (node.name === 'TaskMarker' && isCheckedTask(node, text)) {
      const listItem = findAncestor(node, 'ListItem');
      if (listItem !== null) {
        addRange({
          className: 'cm-chernovik-task-checked',
          from: listItem.from,
          to: Math.min(listItem.to, lineEndAt(text, node.from)),
        });
      }
    }
  };

  if (visibleRanges === undefined) {
    const cursor = tree.cursor();
    do {
      visit(cursor.node);
    } while (cursor.next());
  } else {
    for (const range of visibleRanges) {
      tree.iterate({
        from: range.from,
        to: range.to,
        enter: (node) => visit(node.node),
      });
    }
  }

  return ranges;
}

export function createSemanticDecorations(view: EditorView): DecorationSet {
  const visibleRanges = getExpandedVisibleRanges(view);
  const end = visibleRanges.reduce(
    (maximum, range) => Math.max(maximum, range.to),
    0,
  );
  const tree = ensureSyntaxTree(view.state, end, 100) ?? syntaxTree(view.state);
  const marks: Range<Decoration>[] = collectDecorationRanges(
    tree,
    view.state.doc,
    visibleRanges,
  ).map((range) => {
    const selected =
      range.kind === 'tag' &&
      view.state.selection.ranges.some(
        (selection) =>
          !selection.empty &&
          selection.from < range.to &&
          selection.to > range.from,
      );
    return Decoration.mark({
      class: selected
        ? `${range.className} cm-chernovik-tag-selected`
        : range.className,
    }).range(range.from, range.to);
  });
  return Decoration.set(marks, true);
}

export const semanticDecorationPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = createSemanticDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = createSemanticDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export function collectSearchHighlightRanges(
  text: string,
  visibleRanges: readonly { from: number; to: number }[],
  terms: readonly string[] | null,
): EditorDecorationRange[] {
  if (terms === null || terms.length === 0) {
    return [];
  }

  return visibleRanges.flatMap(({ from, to }) =>
    findSearchMatchRanges(text.slice(from, to), terms).map((range) => ({
      className: 'cm-chernovik-search-highlight',
      from: from + range.from,
      to: from + range.to,
    })),
  );
}

export const searchHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    terms: readonly string[] | null = null;

    constructor(view: EditorView) {
      this.decorations = createSearchHighlightDecorations(view, this.terms);
    }

    update(update: ViewUpdate): void {
      let termsChanged = false;
      for (const transaction of update.transactions) {
        for (const effect of transaction.effects) {
          if (effect.is(searchHighlightsEffect)) {
            this.terms = effect.value;
            termsChanged = true;
          }
        }
      }
      if (update.docChanged || update.viewportChanged || termsChanged) {
        this.decorations = createSearchHighlightDecorations(
          update.view,
          this.terms,
        );
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export function setSearchHighlights(
  view: EditorView,
  terms: readonly string[] | null,
): void {
  view.dispatch({
    effects: searchHighlightsEffect.of(terms === null ? null : [...terms]),
  });
}

function createSearchHighlightDecorations(
  view: EditorView,
  terms: readonly string[] | null,
): DecorationSet {
  if (terms === null || terms.length === 0) {
    return Decoration.none;
  }
  const marks: Range<Decoration>[] = view.visibleRanges.flatMap(
    ({ from, to }) =>
      findSearchMatchRanges(view.state.doc.sliceString(from, to), terms).map(
        (range) =>
          Decoration.mark({ class: 'cm-chernovik-search-highlight' }).range(
            from + range.from,
            from + range.to,
          ),
      ),
  );
  return Decoration.set(marks, true);
}

function isCheckedTask(node: SyntaxNode, text: MarkdownText): boolean {
  const marker = sliceText(text, node.from, node.to);
  return marker === '[x]' || marker === '[X]';
}

function sliceText(text: MarkdownText, from: number, to: number): string {
  return typeof text === 'string'
    ? text.slice(from, to)
    : text.sliceString(from, to);
}

function lineEndAt(text: MarkdownText, position: number): number {
  if (typeof text !== 'string') {
    return text.lineAt(position).to;
  }
  const newline = text.indexOf('\n', position);
  return newline < 0 ? text.length : newline;
}

function findAncestor(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === name) {
      return parent;
    }
  }
  return null;
}
