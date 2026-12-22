import { Worker } from 'node:worker_threads';

import type { IpcError } from '../shared/ipc.js';
import {
  storageResponseSchema,
  type StorageChannel,
  type StorageMessage,
} from '../shared/storage-protocol.js';
import { strings } from '../shared/strings.js';

export interface StorageWorkerPort {
  on(event: 'message', listener: (value: unknown) => void): StorageWorkerPort;
  on(event: 'error', listener: (error: Error) => void): StorageWorkerPort;
  on(event: 'exit', listener: (code: number) => void): StorageWorkerPort;
  postMessage(message: StorageMessage): void;
  terminate(): Promise<number>;
}

interface PendingRequest {
  resolve(value: unknown): void;
  reject(error: StorageWorkerError): void;
}

type WorkerFactory = () => StorageWorkerPort;

export class StorageWorkerError extends Error {
  constructor(readonly ipcError: IpcError) {
    super(ipcError.message);
    this.name = 'StorageWorkerError';
  }
}

export class StorageWorkerClient {
  private readonly pending = new Map<number, PendingRequest>();
  private worker: StorageWorkerPort | undefined;
  private readyPromise: Promise<void> = Promise.resolve();
  private resolveReady: (() => void) | undefined;
  private startupError: IpcError | undefined;
  private requestSequence = 0;
  private restartCount = 0;
  private unavailable = false;
  private shuttingDown = false;

  constructor(private readonly createWorker: WorkerFactory) {
    this.spawnWorker();
  }

  start(): Promise<void> {
    return this.readyPromise;
  }

  async request(channel: StorageChannel, request: unknown): Promise<unknown> {
    await this.waitUntilReady();
    if (this.unavailable || !this.worker) {
      throw new StorageWorkerError({
        code: 'STORAGE_UNAVAILABLE',
        message: strings.storageUnavailable,
      });
    }
    if (this.startupError) {
      throw new StorageWorkerError(this.startupError);
    }

    return new Promise((resolve, reject) => {
      const requestId = this.nextRequestId();
      this.pending.set(requestId, { resolve, reject });
      try {
        this.worker?.postMessage({
          type: 'request',
          requestId,
          channel,
          request,
        });
      } catch {
        this.pending.delete(requestId);
        reject(
          new StorageWorkerError({
            code: 'STORAGE_UNAVAILABLE',
            message: strings.storageUnavailable,
          }),
        );
      }
    });
  }

  async close(timeoutMs = 2_800): Promise<void> {
    this.shuttingDown = true;
    const deadline = Date.now() + timeoutMs;
    let readyTimer: NodeJS.Timeout | undefined;
    const ready = await Promise.race([
      this.waitUntilReady().then(() => true),
      new Promise<boolean>((resolve) => {
        readyTimer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    if (readyTimer !== undefined) {
      clearTimeout(readyTimer);
    }
    if (!ready) {
      const worker = this.worker;
      if (worker) {
        void worker.terminate();
      }
      return;
    }

    const worker = this.worker;
    if (!worker) {
      return;
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      void worker.terminate();
      return;
    }

    const requestId = this.nextRequestId();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        void worker.terminate();
        resolve();
      }, remainingMs);
      this.pending.set(requestId, {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: () => {
          clearTimeout(timer);
          resolve();
        },
      });
      try {
        worker.postMessage({ type: 'close', requestId });
      } catch {
        clearTimeout(timer);
        this.pending.delete(requestId);
        void worker.terminate();
        resolve();
      }
    });
  }

  private spawnWorker(): void {
    this.startupError = undefined;
    this.readyPromise = new Promise<void>((resolve) => {
      this.resolveReady = resolve;
    });
    const worker = this.createWorker();
    this.worker = worker;
    worker.on('message', (value) => this.handleMessage(worker, value));
    worker.on('error', () => this.handleWorkerExit(worker));
    worker.on('exit', () => this.handleWorkerExit(worker));
  }

  private handleMessage(worker: StorageWorkerPort, value: unknown): void {
    if (worker !== this.worker) {
      return;
    }
    const parsed = storageResponseSchema.safeParse(value);
    if (!parsed.success) {
      console.error('Rejected an invalid internal storage-worker response.');
      return;
    }
    if (parsed.data.type === 'ready') {
      if (!parsed.data.ok) {
        this.startupError = parsed.data.error;
      }
      this.resolveReady?.();
      this.resolveReady = undefined;
      return;
    }

    const pending = this.pending.get(parsed.data.requestId);
    if (!pending) {
      return;
    }
    this.pending.delete(parsed.data.requestId);
    if (parsed.data.ok) {
      pending.resolve(parsed.data.data);
    } else {
      pending.reject(new StorageWorkerError(parsed.data.error));
    }
  }

  private handleWorkerExit(worker: StorageWorkerPort): void {
    if (worker !== this.worker) {
      return;
    }
    this.worker = undefined;
    this.resolveReady?.();
    this.resolveReady = undefined;
    for (const [requestId, pending] of this.pending) {
      this.pending.delete(requestId);
      pending.reject(
        new StorageWorkerError({
          code: 'STORAGE_UNAVAILABLE',
          message: strings.storageUnavailable,
        }),
      );
    }
    if (this.shuttingDown) {
      return;
    }
    if (this.restartCount === 0) {
      this.restartCount += 1;
      this.spawnWorker();
      return;
    }
    this.unavailable = true;
    this.startupError = {
      code: 'STORAGE_UNAVAILABLE',
      message: strings.storageUnavailable,
    };
  }

  private nextRequestId(): number {
    this.requestSequence += 1;
    return this.requestSequence;
  }

  private async waitUntilReady(): Promise<void> {
    while (true) {
      const currentReadyPromise = this.readyPromise;
      await currentReadyPromise;
      if (currentReadyPromise === this.readyPromise) {
        return;
      }
    }
  }
}

export function createStorageWorkerClient(
  databasePath: string,
): StorageWorkerClient {
  return new StorageWorkerClient(
    () =>
      new Worker(new URL('./storage-worker.js', import.meta.url), {
        workerData: { databasePath },
      }),
  );
}
