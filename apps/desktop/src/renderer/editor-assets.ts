import * as Y from 'yjs';
import type { EditorHandle, EditorOptions } from '@chernovik/editor';
import type { YText } from '@chernovik/core/markdown';
import { strings } from '../shared/strings.js';

declare global {
  interface Window {
    Y: typeof Y;
    ChernovikEditor: {
      createEditor: (
        parent: HTMLElement,
        options: EditorOptions,
      ) => EditorHandle;
    };
  }
}

let assetsPromise: Promise<void> | null = null;

export function ensureEditorAssets(): Promise<void> {
  window.Y = Y;
  if (window.ChernovikEditor) {
    return ensureEditorStylesheet();
  }
  if (!assetsPromise) {
    assetsPromise = Promise.all([
      ensureEditorStylesheet(),
      loadEditorBundle(),
    ]).then(() => undefined);
    void assetsPromise.catch(() => {
      assetsPromise = null;
    });
  }
  return assetsPromise;
}

export function createDesktopEditor(
  parent: HTMLElement,
  ytext: YText,
  theme: 'light' | 'dark',
  readOnly: boolean,
  onTagActivate?: (tag: string) => void,
): EditorHandle {
  const nonce = getEditorCspNonce();
  return window.ChernovikEditor.createEditor(parent, {
    ytext,
    theme,
    readOnly,
    cspNonce: nonce,
    titlePlaceholder: strings.noteTitlePlaceholder,
    ...(onTagActivate === undefined ? {} : { onTagActivate }),
  });
}

export function getEditorCspNonce(): string {
  const nonce = document.querySelector<HTMLMetaElement>(
    'meta[name="csp-nonce"]',
  )?.content;
  if (!nonce) {
    throw new Error('The renderer document is missing its CSP nonce.');
  }
  return nonce;
}

function ensureEditorStylesheet(): Promise<void> {
  const existing = document.querySelector<HTMLLinkElement>(
    'link[data-chernovik-editor-styles]',
  );
  if (existing) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/editor.css';
    link.dataset.chernovikEditorStyles = '';
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('Unable to load editor styles.'));
    document.head.append(link);
  });
}

function loadEditorBundle(): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/editor.iife.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Unable to load the editor bundle.'));
    document.head.append(script);
  });
}
