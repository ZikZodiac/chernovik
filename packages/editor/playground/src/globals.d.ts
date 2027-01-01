import type { EditorHandle, EditorOptions } from '../../src/index.js';
import type { Doc, Text } from 'yjs';

interface PlaygroundApi {
  doc: Doc;
  text: Text;
  editor: EditorHandle;
  getText(): string;
  getDecorationCounts(): { tags: number; wikiLinks: number };
  getActivatedTag(): string | null;
  setTagSuggestions(tags: readonly { name: string; count: number }[]): void;
  setText(value: string, anchor?: number, head?: number): void;
  appendRemoteText(value: string): void;
}

declare global {
  interface Window {
    Y: typeof import('yjs');
    ChernovikEditor: {
      createEditor(parent: HTMLElement, options: EditorOptions): EditorHandle;
    };
    editorPlayground: PlaygroundApi;
    __listInteractionMetrics?: {
      enter: number[];
      click: number[];
    };
  }
}

export {};
