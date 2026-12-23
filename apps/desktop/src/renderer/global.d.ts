import type { DesktopApi } from '../shared/ipc.js';
import type * as Yjs from 'yjs';
import type { EditorHandle, EditorOptions } from '@chernovik/editor';

declare global {
  interface Window {
    chernovik: DesktopApi;
    __chernovikSearchResponseReceived?: () => void;
    Y: typeof Yjs;
    ChernovikEditor: {
      createEditor: (
        parent: HTMLElement,
        options: EditorOptions,
      ) => EditorHandle;
    };
  }

  interface ImportMetaEnv {
    readonly DEV: boolean;
    readonly MODE: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

export {};
