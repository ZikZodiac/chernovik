import { describe, expect, it } from 'vitest';

import {
  createContentSecurityPolicy,
  createCspNonce,
  injectCspNonce,
} from '../src/shared/security.js';

describe('editor content security policy', () => {
  it('allows only nonce-bound style elements and inline style attributes', () => {
    const nonce = createCspNonce();
    const policy = createContentSecurityPolicy(nonce);

    expect(policy).toBe(
      `default-src 'none'; script-src 'self'; style-src 'self' 'nonce-${nonce}'; img-src 'self' data:; font-src 'self'; connect-src 'self'; style-src-attr 'unsafe-inline'`,
    );
    expect(policy).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  it('creates a fresh cryptographic nonce for each document response', () => {
    const first = createCspNonce();
    const second = createCspNonce();

    expect(first).not.toBe(second);
    expect(Buffer.from(first, 'base64')).toHaveLength(16);
    expect(Buffer.from(second, 'base64')).toHaveLength(16);
  });

  it('injects a fresh nonce into each HTML document response', () => {
    const template = '<head><meta name="csp-nonce" content="" /></head>';
    const first = injectCspNonce(template, createCspNonce());
    const second = injectCspNonce(template, createCspNonce());

    expect(first).not.toBe(second);
    expect(first).toMatch(/<meta name="csp-nonce" content="[^"]+" \/>/u);
    expect(second).toMatch(/<meta name="csp-nonce" content="[^"]+" \/>/u);
  });
});
