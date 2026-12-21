import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

import { contentSecurityPolicy } from './src/shared/security.js';

const mainEntry = fileURLToPath(
  new URL('./src/main/index.ts', import.meta.url),
);
const preloadEntry = fileURLToPath(
  new URL('./src/preload/index.ts', import.meta.url),
);
const rendererRoot = fileURLToPath(new URL('./src/renderer/', import.meta.url));

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: mainEntry },
        output: { format: 'es', entryFileNames: 'index.js' },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      isolatedEntries: true,
      rollupOptions: {
        input: { index: preloadEntry },
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: {
    root: rendererRoot,
    base: './',
    plugins: [react()],
    server: {
      host: '127.0.0.1',
      hmr: false,
      headers: { 'Content-Security-Policy': contentSecurityPolicy },
    },
    build: {
      rollupOptions: {
        input: fileURLToPath(
          new URL('./src/renderer/index.html', import.meta.url),
        ),
      },
    },
  },
});
