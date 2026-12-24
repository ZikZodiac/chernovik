import { z } from 'zod';

import { ipcContracts, type IpcError } from './ipc.js';

export const storageChannels = [
  'notes:create',
  'notes:open',
  'notes:appendUpdate',
  'notes:list',
  'notes:search',
  'notes:navigationCounts',
  'notes:setFlag',
  'notes:trash',
  'notes:restore',
  'notes:deleteForever',
  'tags:tree',
  'tags:preview',
  'tags:assign',
  'tags:rename',
  'tags:move',
  'tags:delete',
  'tags:setColor',
] as const;

export type StorageChannel = (typeof storageChannels)[number];
export type StorageRequest = {
  [Channel in StorageChannel]: {
    channel: Channel;
    request: z.infer<(typeof ipcContracts)[Channel]['request']>;
  };
}[StorageChannel];

export type StorageMessage =
  | {
      type: 'request';
      requestId: number;
      channel: StorageChannel;
      request: unknown;
    }
  | { type: 'close'; requestId: number };

export type StorageResponse =
  | { type: 'response'; requestId: number; ok: true; data: unknown }
  | { type: 'response'; requestId: number; ok: false; error: IpcError }
  | {
      type: 'ready';
      ok: true;
      sqliteVersion: string;
      compileOptions: string[];
    }
  | { type: 'ready'; ok: false; error: IpcError };

export const storageMessageSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('request'),
      requestId: z.number().int().positive(),
      channel: z.enum(storageChannels),
      request: z.unknown(),
    })
    .strict(),
  z
    .object({
      type: z.literal('close'),
      requestId: z.number().int().positive(),
    })
    .strict(),
]);

export const storageResponseSchema = z.union([
  z
    .object({
      type: z.literal('response'),
      requestId: z.number().int().positive(),
      ok: z.literal(true),
      data: z.unknown(),
    })
    .strict(),
  z
    .object({
      type: z.literal('response'),
      requestId: z.number().int().positive(),
      ok: z.literal(false),
      error: z
        .object({
          code: z.enum([
            'INVALID_REQUEST',
            'UNTRUSTED_ORIGIN',
            'INVALID_RESPONSE',
            'INTERNAL_ERROR',
            'DATABASE_NEWER',
            'STORAGE_UNAVAILABLE',
            'STORAGE_ERROR',
            'NOTE_NOT_FOUND',
            'NOTE_NOT_TRASHED',
            'INVALID_TAG_NAME',
            'TAG_CYCLE',
          ]),
          message: z.string(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      type: z.literal('ready'),
      ok: z.literal(true),
      sqliteVersion: z.string(),
      compileOptions: z.array(z.string()),
    })
    .strict(),
  z
    .object({
      type: z.literal('ready'),
      ok: z.literal(false),
      error: z
        .object({
          code: z.enum([
            'DATABASE_NEWER',
            'STORAGE_UNAVAILABLE',
            'STORAGE_ERROR',
          ]),
          message: z.string(),
        })
        .strict(),
    })
    .strict(),
]);
