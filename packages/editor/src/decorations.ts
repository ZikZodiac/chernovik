import { isProtected, markdownParser } from '@chernovik/core/markdown';
import type { Range } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
type SyntaxNode = Parameters<typeof isProtected>[0];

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
  text: string,
): EditorDecorationRange[] {
  const ranges: EditorDecorationRange[] = [];
  const cursor = tree.cursor();

  do {
    const node = cursor.node;
    if (node.name === 'Tag' && !isProtected(node)) {
      ranges.push({
        className: 'cm-chernovik-tag',
        kind: 'tag',
        from: node.from,
        to: node.to,
        value: text.slice(node.from, node.to),
      });
    } else if (node.name === 'WikiLink' && !isProtected(node)) {
      ranges.push({
        className: 'cm-chernovik-wiki-link',
        kind: 'wikiLink',
        from: node.from,
        to: node.to,
        value: text
          .slice(node.from + 2, node.to - 2)
          .replace(/^\p{White_Space}+|\p{White_Space}+$/gu, ''),
      });
    } else if (node.name === 'Table') {
      ranges.push({
        className: 'cm-chernovik-table',
        from: node.from,
        to: node.to,
      });
    } else if (node.name === 'HorizontalRule') {
      ranges.push({
        className: 'cm-chernovik-horizontal-rule',
        from: node.from,
        to: node.to,
      });
    } else if (
      (node.name === 'FencedCode' || node.name === 'CodeBlock') &&
      node.from < node.to
    ) {
      ranges.push({
        className: 'cm-chernovik-code-block',
        from: node.from,
        to: node.to,
      });
    } else if (node.name === 'TaskMarker' && isCheckedTask(node, text)) {
      const listItem = findAncestor(node, 'ListItem');
      if (listItem !== null) {
        ranges.push({
          className: 'cm-chernovik-task-checked',
          from: listItem.from,
          to: listItem.to,
        });
      }
    }
  } while (cursor.next());

  return ranges;
}

export function createSemanticDecorations(view: EditorView): DecorationSet {
  const text = view.state.doc.toString();
  const tree =
    ensureSyntaxTree(view.state, view.state.doc.length, 100) ??
    markdownParser.parse(text);
  const marks: Range<Decoration>[] = collectDecorationRanges(tree, text).map(
    (range) =>
      Decoration.mark({ class: range.className }).range(range.from, range.to),
  );
  return Decoration.set(marks, true);
}

export const semanticDecorationPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = createSemanticDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) {
        this.decorations = createSemanticDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function isCheckedTask(node: SyntaxNode, text: string): boolean {
  const marker = text.slice(node.from, node.to);
  return marker === '[x]' || marker === '[X]';
}

function findAncestor(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let parent = node.parent; parent !== null; parent = parent.parent) {
    if (parent.name === name) {
      return parent;
    }
  }
  return null;
}
