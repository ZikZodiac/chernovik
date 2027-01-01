import { markdownParser } from '@chernovik/core/markdown';
import type { isProtected } from '@chernovik/core/markdown';
import type {
  CommandEdit,
  CommandName,
  SelectionInfo,
  TextChange,
} from './types.js';

type SyntaxNode = Parameters<typeof isProtected>[0];
type SyntaxTree = ReturnType<typeof markdownParser.parse>;
type FormatCommand = Exclude<CommandName, 'undo' | 'redo'>;
type ListCommand = 'bulletList' | 'orderedList' | 'checklist';

interface Line {
  from: number;
  to: number;
  text: string;
}

interface LineMarkup {
  headingMark?: SyntaxNode;
  setextHeading?: SyntaxNode;
  setextMark?: SyntaxNode;
  listMark?: SyntaxNode;
  taskMarker?: SyntaxNode;
  quoteMark?: SyntaxNode;
}

const WRAPPERS: Partial<
  Record<CommandName, { text: string; node: string; marker: string }>
> = {
  bold: { text: '**', node: 'StrongEmphasis', marker: 'EmphasisMark' },
  italic: { text: '*', node: 'Emphasis', marker: 'EmphasisMark' },
  strikethrough: {
    text: '~~',
    node: 'Strikethrough',
    marker: 'StrikethroughMark',
  },
  inlineCode: { text: '`', node: 'InlineCode', marker: 'CodeMark' },
};

export function buildCommandEdit(
  text: string,
  selection: SelectionInfo,
  command: FormatCommand,
): CommandEdit {
  const tree = markdownParser.parse(text);
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);
  const selectedText = text.slice(from, to);
  if (command === 'toggleTask') {
    return toggleTask(text, tree, selection.head);
  }
  const wrapper = WRAPPERS[command];

  if (wrapper !== undefined) {
    return toggleInlineFormat(tree, text, selectedText, from, to, wrapper);
  }
  if (command === 'link') {
    return toggleLink(tree, text, selectedText, from, to);
  }
  if (command === 'codeBlock') {
    return toggleCodeBlock(tree, text, selection, selectedText, from, to);
  }

  const lines = selectedLines(text, selection);
  const markup = collectLineMarkup(tree, lines);
  const toggleListOff =
    isListCommand(command) &&
    lines.every((_, index) => lineListKind(markup[index]) === command);
  const changes: TextChange[] = [];
  const handledSetextNodes = new Set<number>();

  for (const [index, line] of lines.entries()) {
    const lineMarkup = markup[index];
    if (lineMarkup === undefined) {
      continue;
    }
    if (isHeadingCommand(command) && lineMarkup.setextHeading !== undefined) {
      const setextNode = lineMarkup.setextHeading;
      if (handledSetextNodes.has(setextNode.from)) {
        continue;
      }
      handledSetextNodes.add(setextNode.from);
      changes.push(
        ...toggleSetextHeading(
          text,
          setextNode,
          lineMarkup.setextMark,
          command,
        ),
      );
      continue;
    }
    changes.push(
      ...buildLineChanges(
        text,
        line,
        lineMarkup,
        command,
        index,
        toggleListOff,
      ),
    );
  }
  return {
    changes: changes.sort((left, right) => left.from - right.from),
  };
}

function toggleInlineFormat(
  tree: SyntaxTree,
  text: string,
  selectedText: string,
  from: number,
  to: number,
  wrapper: { text: string; node: string; marker: string },
): CommandEdit {
  const node = findNode(tree, (candidate) => {
    if (candidate.name !== wrapper.node) {
      return false;
    }
    const marks = childNodes(candidate).filter(
      (child) => child.name === wrapper.marker,
    );
    const opening = marks[0];
    const closing = marks.at(-1);
    return (
      opening !== undefined &&
      closing !== undefined &&
      ((from === candidate.from && to === candidate.to) ||
        (from === opening.to && to === closing.from))
    );
  });

  if (node !== null) {
    const marks = childNodes(node).filter(
      (child) => child.name === wrapper.marker,
    );
    const opening = marks[0];
    const closing = marks.at(-1);
    if (opening !== undefined && closing !== undefined) {
      const content = text.slice(opening.to, closing.from);
      return {
        changes: [{ from: node.from, to: node.to, insert: content }],
        selection: { anchor: node.from, head: node.from + content.length },
      };
    }
  }

  const formatted = `${wrapper.text}${selectedText}${wrapper.text}`;
  return {
    changes: [{ from, to, insert: formatted }],
    selection: {
      anchor: from + wrapper.text.length,
      head: from + wrapper.text.length + selectedText.length,
    },
  };
}

function toggleLink(
  tree: SyntaxTree,
  text: string,
  selectedText: string,
  from: number,
  to: number,
): CommandEdit {
  const link = findNode(tree, (node) => {
    if (node.name !== 'Link') {
      return false;
    }
    const marks = childNodes(node).filter((child) => child.name === 'LinkMark');
    const opening = marks[0];
    const closing = marks[1];
    return (
      opening !== undefined &&
      closing !== undefined &&
      ((from === node.from && to === node.to) ||
        (from === opening.to && to === closing.from))
    );
  });

  if (link !== null) {
    const marks = childNodes(link).filter((child) => child.name === 'LinkMark');
    const opening = marks[0];
    const closing = marks[1];
    if (opening !== undefined && closing !== undefined) {
      const label = text.slice(opening.to, closing.from);
      return {
        changes: [{ from: link.from, to: link.to, insert: label }],
        selection: { anchor: link.from, head: link.from + label.length },
      };
    }
  }

  const label = selectedText.length > 0 ? selectedText : 'текст';
  return {
    changes: [{ from, to, insert: `[${label}](url)` }],
    selection: { anchor: from + 1, head: from + 1 + label.length },
  };
}

function toggleCodeBlock(
  tree: SyntaxTree,
  text: string,
  selection: SelectionInfo,
  selectedText: string,
  from: number,
  to: number,
): CommandEdit {
  const fencedCode = findNode(tree, (node) => {
    if (node.name !== 'FencedCode') {
      return false;
    }
    const codeMarks = childNodes(node).filter(
      (child) => child.name === 'CodeMark',
    );
    const opening = codeMarks[0];
    const closing = codeMarks.at(-1);
    if (opening === undefined || closing === undefined) {
      return false;
    }
    const contentFrom = text.indexOf('\n', opening.to) + 1;
    const contentTo = text.lastIndexOf('\n', closing.from - 1);
    return (
      (from === node.from && to === node.to) ||
      (from >= contentFrom && to <= contentTo)
    );
  });

  if (fencedCode !== null) {
    const codeMarks = childNodes(fencedCode).filter(
      (child) => child.name === 'CodeMark',
    );
    const opening = codeMarks[0];
    const closing = codeMarks.at(-1);
    if (opening !== undefined && closing !== undefined) {
      const contentFrom = text.indexOf('\n', opening.to) + 1;
      const contentTo = text.lastIndexOf('\n', closing.from - 1);
      const content = text.slice(contentFrom, contentTo);
      return {
        changes: [
          { from: fencedCode.from, to: fencedCode.to, insert: content },
        ],
        selection: {
          anchor: fencedCode.from,
          head: fencedCode.from + content.length,
        },
      };
    }
  }

  const line = selectedLines(text, selection)[0];
  const content = selectedText.length > 0 ? selectedText : (line?.text ?? '');
  const fence = '```';
  const replacement = `${fence}\n${content}\n${fence}`;
  const range = selectedText.length > 0 ? { from, to } : line;
  if (range === undefined) {
    return { changes: [] };
  }

  return {
    changes: [{ from: range.from, to: range.to, insert: replacement }],
    selection: {
      anchor: range.from,
      head: range.from + replacement.length,
    },
  };
}

function selectedLines(text: string, selection: SelectionInfo): Line[] {
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);
  const start = text.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
  const endPosition = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const end = text.indexOf('\n', endPosition);
  const finalPosition = end < 0 ? text.length : end;
  const lines: Line[] = [];

  for (let position = start; position <= finalPosition;) {
    const newline = text.indexOf('\n', position);
    const lineEnd =
      newline < 0 || newline > finalPosition ? finalPosition : newline;
    lines.push({
      from: position,
      to: lineEnd,
      text: text.slice(position, lineEnd),
    });
    if (lineEnd === finalPosition) {
      break;
    }
    position = lineEnd + 1;
  }
  return lines;
}

function collectLineMarkup(
  tree: SyntaxTree,
  lines: readonly Line[],
): LineMarkup[] {
  const markup = lines.map((): LineMarkup => ({}));
  const cursor = tree.cursor();

  do {
    const node = cursor.node;
    if (node.name === 'HeaderMark') {
      const setextHeading = findSetextAncestor(node);
      if (setextHeading !== null) {
        const headingLineIndex = findLineIndex(lines, setextHeading.from);
        const markerLineIndex = findLineIndex(lines, node.from);
        const headingLine = markup[headingLineIndex];
        const markerLine = markup[markerLineIndex];
        if (headingLine !== undefined) {
          headingLine.setextHeading = setextHeading;
          headingLine.setextMark = node;
        }
        if (markerLine !== undefined) {
          markerLine.setextHeading = setextHeading;
          markerLine.setextMark = node;
        }
        continue;
      }
    }

    const index = findLineIndex(lines, node.from);
    const current = index === -1 ? undefined : markup[index];
    if (current === undefined) {
      continue;
    }
    if (node.name === 'HeaderMark') {
      current.headingMark = node;
    } else if (node.name === 'ListMark') {
      current.listMark = node;
    } else if (node.name === 'TaskMarker') {
      current.taskMarker = node;
    } else if (node.name === 'QuoteMark') {
      current.quoteMark = node;
    }
  } while (cursor.next());

  return markup;
}

function findLineIndex(lines: readonly Line[], position: number): number {
  let low = 0;
  let high = lines.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const line = lines[middle];
    if (line === undefined) {
      return -1;
    }
    if (position < line.from) {
      high = middle - 1;
    } else if (position > line.to) {
      low = middle + 1;
    } else {
      return middle;
    }
  }
  return -1;
}

function buildLineChanges(
  text: string,
  line: Line,
  markup: LineMarkup,
  command: FormatCommand,
  index: number,
  toggleListOff: boolean,
): TextChange[] {
  if (
    command === 'heading1' ||
    command === 'heading2' ||
    command === 'heading3'
  ) {
    const level = Number(command.at(-1));
    if (markup.setextHeading !== undefined) {
      return toggleSetextHeading(
        text,
        markup.setextHeading,
        markup.setextMark,
        command,
      );
    }
    const marker = markup.headingMark;
    const from = marker?.from ?? line.from + headingIndentLength(line.text);
    const to =
      marker === undefined ? from : marker.to + Number(text[marker.to] === ' ');
    const currentLevel = marker === undefined ? 0 : headingLevel(marker);
    return [
      {
        from,
        to,
        insert: currentLevel === level ? '' : `${'#'.repeat(level)} `,
      },
    ];
  }

  if (isListCommand(command)) {
    const marker = markup.listMark;
    const from = marker?.from ?? line.from + indentationLength(line.text);
    const taskMarker = markup.taskMarker;
    const markerEnd = taskMarker?.to ?? marker?.to ?? from;
    const to =
      marker === undefined ? from : markerEnd + Number(text[markerEnd] === ' ');
    const insert = toggleListOff
      ? ''
      : command === 'bulletList'
        ? '- '
        : command === 'orderedList'
          ? `${index + 1}. `
          : '- [ ] ';
    return [{ from, to, insert }];
  }

  if (command === 'quote') {
    const marker = markup.quoteMark;
    if (marker === undefined) {
      return [{ from: line.from, to: line.from, insert: '> ' }];
    }
    const to = marker.to + Number(text[marker.to] === ' ');
    return [{ from: marker.from, to, insert: '' }];
  }
  if (command === 'indent') {
    if (markup.listMark !== undefined) {
      return indentListLine(text, line);
    }
    return [{ from: line.from, to: line.from, insert: '  ' }];
  }
  if (command === 'outdent') {
    if (markup.listMark !== undefined) {
      return outdentListLine(text, line);
    }
    const indentLength = indentationLength(line.text);
    const removeLength = line.text[0] === '\t' ? 1 : Math.min(indentLength, 2);
    return [
      {
        from: line.from,
        to: line.from + removeLength,
        insert: '',
      },
    ];
  }
  return [{ from: line.from, to: line.to, insert: line.text }];
}

function toggleTask(
  text: string,
  tree: SyntaxTree,
  position: number,
): CommandEdit {
  const lineFrom = text.lastIndexOf('\n', Math.max(0, position - 1)) + 1;
  const newline = text.indexOf('\n', position);
  const lineTo = newline < 0 ? text.length : newline;
  const marker = findNode(
    tree,
    (node) =>
      node.name === 'TaskMarker' &&
      node.from >= lineFrom &&
      node.to <= lineTo &&
      findAncestor(node, 'ListItem') !== null,
  );
  if (marker === null) {
    return { changes: [] };
  }
  const value = text.slice(marker.from, marker.to);
  return {
    changes: [
      {
        from: marker.from,
        to: marker.to,
        insert: value === '[ ]' ? '[x]' : '[ ]',
      },
    ],
  };
}

function indentListLine(text: string, line: Line): TextChange[] {
  const prefix = listIndentPrefix(line.text);
  if (prefix === null) {
    return [];
  }
  const width =
    findParentMarkerWidth(text, line.from, prefix) ??
    prefix.marker.length + prefix.separator.length;
  const from = line.from + prefix.quote.length + prefix.indentation.length;
  return [{ from, to: from, insert: ' '.repeat(width) }];
}

function outdentListLine(text: string, line: Line): TextChange[] {
  const prefix = listIndentPrefix(line.text);
  if (prefix === null || prefix.indentation.length === 0) {
    return [];
  }
  const width =
    findParentMarkerWidth(text, line.from, prefix) ??
    prefix.marker.length + prefix.separator.length;
  const remove = Math.min(prefix.indentation.length, width);
  const from =
    line.from + prefix.quote.length + prefix.indentation.length - remove;
  return [{ from, to: from + remove, insert: '' }];
}

interface ListIndentPrefix {
  quote: string;
  indentation: string;
  marker: string;
  separator: string;
}

function listIndentPrefix(line: string): ListIndentPrefix | null {
  const quote = /^(?:[ \t]{0,3}>[ \t]?)+/u.exec(line)?.[0] ?? '';
  const rest = line.slice(quote.length);
  const indentation = /^[ \t]*/u.exec(rest)?.[0] ?? '';
  const marker = /^([-*+]|\d+[.)])([ \t]+)/u.exec(
    rest.slice(indentation.length),
  );
  if (marker === null || marker[1] === undefined || marker[2] === undefined) {
    return null;
  }
  return {
    quote,
    indentation,
    marker: marker[1],
    separator: marker[2],
  };
}

function findParentMarkerWidth(
  text: string,
  lineFrom: number,
  prefix: ListIndentPrefix,
): number | null {
  if (prefix.indentation.length === 0) {
    return null;
  }
  for (
    let previousEnd = lineFrom - 1;
    previousEnd >= 0;
    previousEnd = text.lastIndexOf('\n', previousEnd - 1)
  ) {
    const previousFrom = text.lastIndexOf('\n', previousEnd - 1) + 1;
    const previous = listIndentPrefix(text.slice(previousFrom, previousEnd));
    if (
      previous !== null &&
      previous.quote === prefix.quote &&
      previous.indentation.length < prefix.indentation.length
    ) {
      return previous.marker.length + previous.separator.length;
    }
    if (previousEnd === 0) {
      break;
    }
  }
  return null;
}

function toggleSetextHeading(
  text: string,
  heading: SyntaxNode,
  marker: SyntaxNode | undefined,
  command: FormatCommand,
): TextChange[] {
  if (marker === undefined) {
    return [];
  }
  const level = Number(command.at(-1));
  const markerLevel = headingLevel(heading);
  const lineStart = text.lastIndexOf('\n', marker.from - 1) + 1;
  const lineEnd = text.indexOf('\n', marker.to);
  const markerLineEnd = lineEnd < 0 ? text.length : lineEnd;
  const changes: TextChange[] = [];
  if (markerLevel !== level) {
    changes.push({
      from: heading.from,
      to: heading.from,
      insert: `${'#'.repeat(level)} `,
    });
  }
  changes.push({
    from: Math.max(0, lineStart - 1),
    to: markerLineEnd,
    insert: '',
  });
  return changes;
}

function lineListKind(markup: LineMarkup | undefined): ListCommand | undefined {
  if (markup?.taskMarker !== undefined) {
    return 'checklist';
  }
  const marker = markup?.listMark;
  if (marker === undefined) {
    return undefined;
  }
  if (findAncestor(marker, 'BulletList') !== null) {
    return 'bulletList';
  }
  if (findAncestor(marker, 'OrderedList') !== null) {
    return 'orderedList';
  }
  return undefined;
}

function isListCommand(command: FormatCommand): command is ListCommand {
  return (
    command === 'bulletList' ||
    command === 'orderedList' ||
    command === 'checklist'
  );
}

function isHeadingCommand(
  command: FormatCommand,
): command is 'heading1' | 'heading2' | 'heading3' {
  return (
    command === 'heading1' || command === 'heading2' || command === 'heading3'
  );
}

function headingLevel(node: SyntaxNode): number {
  for (
    let current: SyntaxNode | null = node;
    current !== null;
    current = current.parent
  ) {
    if (current.name.endsWith('Heading1')) {
      return 1;
    }
    if (current.name.endsWith('Heading2')) {
      return 2;
    }
  }
  return 0;
}

function findSetextAncestor(node: SyntaxNode): SyntaxNode | null {
  for (
    let current: SyntaxNode | null = node.parent;
    current !== null;
    current = current.parent
  ) {
    if (
      current.name === 'SetextHeading1' ||
      current.name === 'SetextHeading2'
    ) {
      return current;
    }
  }
  return null;
}

function findAncestor(node: SyntaxNode, name: string): SyntaxNode | null {
  for (
    let current: SyntaxNode | null = node.parent;
    current !== null;
    current = current.parent
  ) {
    if (current.name === name) {
      return current;
    }
  }
  return null;
}

function findNode(
  tree: SyntaxTree,
  predicate: (node: SyntaxNode) => boolean,
): SyntaxNode | null {
  const cursor = tree.cursor();
  do {
    if (predicate(cursor.node)) {
      return cursor.node;
    }
  } while (cursor.next());
  return null;
}

function childNodes(node: SyntaxNode): SyntaxNode[] {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    children.push(child);
  }
  return children;
}

function headingIndentLength(line: string): number {
  const indentation = indentationLength(line);
  return indentation <= 3 ? indentation : 0;
}

function indentationLength(line: string): number {
  let length = 0;
  while (line[length] === ' ' || line[length] === '\t') {
    length += 1;
  }
  return length;
}
