export type CommandName =
  | 'bold'
  | 'italic'
  | 'strikethrough'
  | 'inlineCode'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'checklist'
  | 'toggleTask'
  | 'quote'
  | 'codeBlock'
  | 'link'
  | 'undo'
  | 'redo'
  | 'indent'
  | 'outdent';

export interface SelectionInfo {
  anchor: number;
  head: number;
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface CommandEdit {
  changes: readonly TextChange[];
  selection?: SelectionInfo;
}
