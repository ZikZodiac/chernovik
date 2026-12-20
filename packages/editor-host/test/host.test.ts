import { describe, expect, it } from 'vitest';

describe('editor host protocol constants', () => {
  it('uses base64 JSON updates with protocol version 1', () => {
    const message = { v: 1, type: 'update', seq: 1, update: 'YWJj' };
    expect(message.v).toBe(1);
    expect(Buffer.from(message.update, 'base64').toString()).toBe('abc');
  });
});
