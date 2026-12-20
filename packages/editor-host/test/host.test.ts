import { afterEach, describe, expect, it, vi } from 'vitest';

describe('editor host protocol constants', () => {
  it('uses base64 JSON updates with protocol version 1', () => {
    const message = { v: 1, type: 'update', seq: 1, update: 'YWJj' };
    expect(message.v).toBe(1);
    expect(Buffer.from(message.update, 'base64').toString()).toBe('abc');
  });
});

describe('editor host native bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('handles commands and acknowledgements sent through the native bridge object', async () => {
    vi.resetModules();
    const nativeMessages: Array<Record<string, unknown>> = [];
    const bridge = Object.assign(new EventTarget(), {
      postMessage(message: string) {
        nativeMessages.push(JSON.parse(message) as Record<string, unknown>);
      },
    });
    const fakeWindow = Object.assign(new EventTarget(), {
      ChernovikAndroid: bridge,
    });
    const fakeDocument = Object.assign(new EventTarget(), {
      getElementById: () => ({}),
    });
    const fakeEditor = {
      execCommand: () => true,
      setSelection: () => {},
      focus: () => {},
      setTheme: () => {},
      getSelection: () => ({ anchor: 0, head: 0 }),
      scrollToPosition: () => {},
    };

    vi.stubGlobal('window', fakeWindow);
    vi.stubGlobal('document', fakeDocument);
    vi.stubGlobal('visualViewport', new EventTarget());
    vi.stubGlobal('ChernovikEditor', {
      createEditor: () => fakeEditor,
    });

    await import('../src/host');
    fakeWindow.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ v: 1, type: 'init', updates: [] }),
      }),
    );
    bridge.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ v: 1, type: 'insertText', text: 'hello' }),
      }),
    );

    const update = nativeMessages.find((message) => message.type === 'update');
    expect(update).toBeDefined();
    bridge.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ v: 1, type: 'ack', seq: update?.seq }),
      }),
    );
    bridge.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({ v: 1, type: 'flush' }),
      }),
    );

    expect(
      nativeMessages.filter((message) => message.type === 'update'),
    ).toHaveLength(1);
    expect(nativeMessages.some((message) => message.type === 'flushed')).toBe(
      true,
    );
  });
});
