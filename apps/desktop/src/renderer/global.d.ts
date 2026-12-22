import type { DesktopApi } from '../shared/ipc.js';

declare global {
  interface Window {
    chernovik: DesktopApi;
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
