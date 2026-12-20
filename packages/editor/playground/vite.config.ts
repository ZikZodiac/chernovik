import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const nonce = 'chernovik-e2e-nonce';
const sharedPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  `style-src 'self' 'nonce-${nonce}'`,
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  root,
  base: '/',
  html: {
    cspNonce: nonce,
  },
  publicDir: `${root}public`,
  resolve: {
    dedupe: ['yjs'],
  },
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    headers: {
      'Content-Security-Policy': `${sharedPolicy}; connect-src 'self' ws://127.0.0.1:4173`,
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    headers: {
      'Content-Security-Policy': `${sharedPolicy}; connect-src 'none'`,
    },
  },
  build: {
    outDir: `${root}dist`,
    emptyOutDir: true,
  },
});
