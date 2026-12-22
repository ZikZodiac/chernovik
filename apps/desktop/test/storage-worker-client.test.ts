import { EventEmitter } from 'node:events';
import { setImmediate as nextTurn } from 'node:timers/promises';

import { describe, expect, it, vi } from 'vitest';

import {
  StorageWorkerClient,
  type StorageWorkerPort,
} from '../src/main/storage-worker-client.js';
import type { StorageMessage } from '../src/shared/storage-protocol.js';

describe('storage worker client', () => {
  it('terminates a worker that never becomes ready within the close budget', async () => {
    vi.useFakeTimers();
    try {
      const worker = new FakeStorageWorker();
      const client = new StorageWorkerClient(() => worker);
      const closing = client.close(40);

      await vi.advanceTimersByTimeAsync(40);
      await expect(closing).resolves.toBeUndefined();
      expect(worker.terminationCount).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves request order and correlates responses by request ID', async () => {
    const worker = new FakeStorageWorker();
    const client = new StorageWorkerClient(() => worker);
    const ready = client.start();
    worker.emitMessage({
      type: 'ready',
      ok: true,
      sqliteVersion: '3.54.1',
      compileOptions: ['ENABLE_FTS5'],
    });
    await ready;

    const create = client.request('notes:create', {});
    const list = client.request('notes:list', {});
    await nextTurn();

    expect(worker.messages).toMatchObject([
      { type: 'request', requestId: 1, channel: 'notes:create' },
      { type: 'request', requestId: 2, channel: 'notes:list' },
    ]);

    worker.emitMessage({
      type: 'response',
      requestId: 2,
      ok: true,
      data: { notes: [] },
    });
    worker.emitMessage({
      type: 'response',
      requestId: 1,
      ok: true,
      data: { id: '018f0000-0000-7000-8000-000000000001' },
    });
    await expect(create).resolves.toEqual({
      id: '018f0000-0000-7000-8000-000000000001',
    });
    await expect(list).resolves.toEqual({ notes: [] });
    await client.close();
  });

  it('restarts once after a crash and then returns a typed unavailable error', async () => {
    const workers = [new FakeStorageWorker(), new FakeStorageWorker()];
    let createdWorkers = 0;
    const client = new StorageWorkerClient(() => {
      const worker = workers[createdWorkers];
      if (!worker) {
        throw new Error('Unexpected extra storage worker.');
      }
      createdWorkers += 1;
      return worker;
    });
    const firstReady = client.start();
    workers[0]?.emitReady();
    await firstReady;

    const interruptedRequest = client.request('notes:create', {});
    await nextTurn();
    workers[0]?.emitExit(1);
    await expect(interruptedRequest).rejects.toMatchObject({
      ipcError: { code: 'STORAGE_UNAVAILABLE' },
    });
    expect(createdWorkers).toBe(2);

    const restartedReady = client.start();
    workers[1]?.emitReady();
    await restartedReady;
    const availableRequest = client.request('tags:tree', {});
    await nextTurn();
    workers[1]?.emitMessage({
      type: 'response',
      requestId: 2,
      ok: true,
      data: [],
    });
    await expect(availableRequest).resolves.toEqual([]);

    workers[1]?.emitExit(1);
    await expect(client.request('tags:tree', {})).rejects.toMatchObject({
      ipcError: { code: 'STORAGE_UNAVAILABLE' },
    });
    expect(createdWorkers).toBe(2);
  });
});

class FakeStorageWorker extends EventEmitter implements StorageWorkerPort {
  readonly messages: StorageMessage[] = [];
  terminationCount = 0;

  postMessage(message: StorageMessage): void {
    this.messages.push(message);
    if (message.type === 'close') {
      queueMicrotask(() => {
        this.emitMessage({
          type: 'response',
          requestId: message.requestId,
          ok: true,
          data: null,
        });
      });
    }
  }

  async terminate(): Promise<number> {
    this.terminationCount += 1;
    this.emitExit(1);
    return 1;
  }

  emitMessage(value: unknown): void {
    this.emit('message', value);
  }

  emitReady(): void {
    this.emitMessage({
      type: 'ready',
      ok: true,
      sqliteVersion: '3.54.1',
      compileOptions: ['ENABLE_FTS5'],
    });
  }

  emitExit(code: number): void {
    this.emit('exit', code);
  }
}
