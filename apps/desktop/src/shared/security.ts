import { randomBytes } from 'node:crypto';

export function createCspNonce(): string {
  return randomBytes(16).toString('base64');
}

export function injectCspNonce(html: string, nonce: string): string {
  const marker =
    /<meta\s+name=["']csp-nonce["']\s+content=["'][^"']*["']\s*\/?>/u;
  if (!marker.test(html)) {
    throw new Error('The renderer document is missing its CSP nonce marker.');
  }
  return html.replace(marker, `<meta name="csp-nonce" content="${nonce}" />`);
}

export function createContentSecurityPolicy(nonce?: string): string {
  const nonceSource = nonce === undefined ? '' : ` 'nonce-${nonce}'`;
  const styleAttributeSource =
    nonce === undefined ? '' : "; style-src-attr 'unsafe-inline'";
  return `default-src 'none'; script-src 'self'; style-src 'self'${nonceSource}; img-src 'self' data:; font-src 'self'; connect-src 'self'${styleAttributeSource}`;
}

export const contentSecurityPolicy = createContentSecurityPolicy();
