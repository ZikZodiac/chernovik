import * as Y from 'yjs';
import { docFromUpdates, encodeFullState, getText } from '@chernovik/core';

declare global {
  interface Window {
    ChernovikAndroid?: {
      postMessage(message: string): void;
      addEventListener?(
        type: 'message',
        listener: (event: MessageEvent) => void,
      ): void;
      removeEventListener?(
        type: 'message',
        listener: (event: MessageEvent) => void,
      ): void;
    };
  }
}

type JsonObject = Record<string, unknown>;

const PROTOCOL_VERSION = 1;
const NOTE_ID = 'prototype';
const pending = new Map<number, Uint8Array>();
let nextSeq = 1;
let editor: {
  execCommand(name: string): boolean;
  setSelection(anchor: number, head?: number): void;
  focus(): void;
  setTheme(theme: 'light' | 'dark'): void;
  getSelection(): { anchor: number; head: number };
  scrollToPosition(offset: number): void;
} | null = null;
let doc: Y.Doc;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function send(type: string, fields: JsonObject = {}): void {
  window.ChernovikAndroid?.postMessage(
    JSON.stringify({ v: PROTOCOL_VERSION, type, ...fields }),
  );
}

function listenToNativeMessages(listener: (event: MessageEvent) => void): void {
  window.addEventListener('message', listener);
  window.ChernovikAndroid?.addEventListener?.('message', listener);
}

function removeNativeMessageListener(
  listener: (event: MessageEvent) => void,
): void {
  window.removeEventListener('message', listener);
  window.ChernovikAndroid?.removeEventListener?.('message', listener);
}

function acceptUpdate(update: Uint8Array): void {
  const seq = nextSeq++;
  pending.set(seq, update);
  send('update', { seq, update: bytesToBase64(update) });
}

function resendPending(): void {
  for (const [seq, update] of pending)
    send('update', { seq, update: bytesToBase64(update) });
}

function applyInitial(updates: readonly string[]): Y.Doc {
  const decoded = updates.map(base64ToBytes);
  return docFromUpdates(NOTE_ID, decoded);
}

function setSelection(anchor: number, head: number): void {
  editor?.setSelection(anchor, head);
}

function onCommand(message: JsonObject): void {
  switch (message.type) {
    case 'command':
      if (typeof message.name === 'string') editor?.execCommand(message.name);
      break;
    case 'setTheme':
      if (message.theme === 'light' || message.theme === 'dark')
        editor?.setTheme(message.theme);
      break;
    case 'setSelection':
      if (
        typeof message.anchor === 'number' &&
        typeof message.head === 'number'
      )
        setSelection(message.anchor, message.head);
      break;
    case 'focus':
      editor?.focus();
      break;
    case 'compact':
      send('snapshot', {
        update: bytesToBase64(encodeFullState(doc)),
        textHash: checksum(getText(doc)),
      });
      break;
    case 'flush':
      resendPending();
      send('flushed');
      break;
    case 'insertText':
      if (typeof message.text === 'string') {
        doc
          .getText('content')
          .insert(doc.getText('content').length, message.text);
      }
      break;
    case 'selfTest':
      void runBridgeSelfTest().catch((error: unknown) => {
        send('selfTestFailure', {
          message:
            error instanceof Error ? error.message : 'Bridge test failed',
        });
      });
      break;
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function percentile(values: number[], percentileValue: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[
      Math.min(sorted.length - 1, Math.floor(sorted.length * percentileValue))
    ] ?? 0
  );
}

async function roundTripPing(
  payload: number,
  repeats: number,
): Promise<{ medianMs: number; p95Ms: number }> {
  const latencies: number[] = [];
  for (let index = 0; index < repeats; index += 1) {
    const seq = 1_000_000 + index;
    const bytes = new Uint8Array(payload);
    bytes.fill(index % 251);
    const start = performance.now();
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        removeNativeMessageListener(ackHandler);
        reject(new Error(`Bridge ping ${payload} bytes timed out`));
      }, 5000);
      const ackHandler = (event: MessageEvent) => {
        try {
          const data = JSON.parse(String(event.data)) as JsonObject;
          if (data.type === 'ack' && data.seq === seq) {
            removeNativeMessageListener(ackHandler);
            window.clearTimeout(timer);
            latencies.push(performance.now() - start);
            resolve();
          }
        } catch {
          // The protocol ack handler ignores unrelated or malformed messages.
        }
      };
      listenToNativeMessages(ackHandler);
      send('ping', { seq, payload: bytesToBase64(bytes) });
    });
  }
  return { medianMs: median(latencies), p95Ms: percentile(latencies, 0.95) };
}

async function runBridgeSelfTest(): Promise<void> {
  const bridge100 = await roundTripPing(100, 200);
  const bridge100k = await roundTripPing(100 * 1024, 20);
  const bridge1m = await roundTripPing(1024 * 1024, 1);
  const userTextBefore = getText(doc);
  const userHashBefore = checksum(userTextBefore);
  const testDoc = new Y.Doc();
  const testText = testDoc.getText('content');
  testText.insert(0, 'ё'.repeat(20_000));
  const insertedText = testText.toString();
  testDoc.destroy();
  const userTextAfter = getText(doc);
  const userHashAfter = checksum(userTextAfter);
  send('selfTestBridgeResult', {
    json: JSON.stringify({
      bridge: {
        round100Bytes: bridge100,
        round100KBytes: bridge100k,
        round1MBytes: bridge1m,
      },
      insert20k: {
        insertedChars: insertedText.length,
        documentChars: insertedText.length,
        textHash: checksum(insertedText),
      },
      userDocument: {
        textLengthBefore: userTextBefore.length,
        textLengthAfter: userTextAfter.length,
        hashBefore: userHashBefore,
        hashAfter: userHashAfter,
        unchanged:
          userTextBefore.length === userTextAfter.length &&
          userHashBefore === userHashAfter,
      },
    }),
  });
}

function checksum(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

listenToNativeMessages((event: MessageEvent) => {
  try {
    const message = JSON.parse(String(event.data)) as JsonObject;
    if (message.v !== PROTOCOL_VERSION)
      throw new Error('Unsupported protocol version');
    if (message.type === 'init') {
      nextSeq =
        typeof message.nextSeq === 'number' && message.nextSeq >= 1
          ? Math.trunc(message.nextSeq)
          : 1;
      const updates = Array.isArray(message.updates)
        ? message.updates.filter(
            (value): value is string => typeof value === 'string',
          )
        : [];
      doc = applyInitial(updates);
      const container = document.getElementById('editor');
      if (!container) throw new Error('Editor container missing');
      const editorGlobal = (
        globalThis as typeof globalThis & {
          ChernovikEditor?: {
            createEditor(
              parent: HTMLElement,
              options: {
                ytext: Y.Text;
                theme: 'light' | 'dark';
                onSelectionChange?: (selection: {
                  anchor: number;
                  head: number;
                }) => void;
                lang?: string;
                cspNonce?: string;
              },
            ): {
              execCommand(name: string): boolean;
              setSelection(anchor: number, head?: number): void;
              focus(): void;
              setTheme(theme: 'light' | 'dark'): void;
              getSelection(): { anchor: number; head: number };
              scrollToPosition(offset: number): void;
            };
          };
        }
      ).ChernovikEditor;
      if (!editorGlobal) throw new Error('Editor bundle missing');
      const nonce =
        typeof message.nonce === 'string' ? message.nonce : undefined;
      editor = editorGlobal.createEditor(container, {
        ytext: doc.getText('content'),
        theme: 'light',
        lang: 'ru',
        onSelectionChange(selection: { anchor: number; head: number }) {
          send('selection', { anchor: selection.anchor, head: selection.head });
        },
        ...(nonce ? { cspNonce: nonce } : {}),
      });
      doc.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== 'remote') acceptUpdate(update);
      });
      const currentText = getText(doc);
      send('ready', {
        textLength: currentText.length,
        textHash: checksum(currentText),
      });
      if (
        typeof message.selectionAnchor === 'number' &&
        typeof message.selectionHead === 'number'
      ) {
        setSelection(message.selectionAnchor, message.selectionHead);
      }
      if (typeof message.scrollTop === 'number') {
        requestAnimationFrame(() => {
          const scroller = container.querySelector('.cm-scroller');
          if (scroller instanceof HTMLElement)
            scroller.scrollTop = message.scrollTop as number;
        });
      }
    } else if (message.type === 'ack' && typeof message.seq === 'number') {
      pending.delete(message.seq);
    } else if (message.type === 'snapshotAck') {
      pending.clear();
    } else {
      onCommand(message);
    }
  } catch (error) {
    send('error', {
      message: error instanceof Error ? error.message : 'Unknown host error',
    });
  }
});

document.addEventListener('compositionstart', () =>
  send('composition', { phase: 'start' }),
);
document.addEventListener('compositionend', () =>
  send('composition', { phase: 'end' }),
);

visualViewport?.addEventListener('resize', () => {
  const selection = editor?.getSelection();
  if (selection) editor?.scrollToPosition(selection.head);
});

document.addEventListener(
  'scroll',
  () => {
    const scroller = document.querySelector('.cm-scroller');
    if (scroller instanceof HTMLElement)
      send('scroll', { scrollTop: scroller.scrollTop });
  },
  true,
);
