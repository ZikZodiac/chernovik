import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

import { contentSecurityPolicy } from './src/shared/security.js';

process.env.ELECTRON_MAJOR_VER ??= readElectronMajorVersion();

const mainEntry = fileURLToPath(
  new URL('./src/main/index.ts', import.meta.url),
);
const storageWorkerEntry = fileURLToPath(
  new URL('./src/main/storage-worker.ts', import.meta.url),
);
const preloadEntry = fileURLToPath(
  new URL('./src/preload/index.ts', import.meta.url),
);
const rendererRoot = fileURLToPath(new URL('./src/renderer/', import.meta.url));

function readElectronMajorVersion(): string {
  const packageData: unknown = JSON.parse(
    readFileSync(
      new URL('./node_modules/electron/package.json', import.meta.url),
      'utf8',
    ),
  );
  if (
    typeof packageData !== 'object' ||
    packageData === null ||
    !('version' in packageData) ||
    typeof packageData.version !== 'string'
  ) {
    throw new Error('Unable to read the installed Electron version.');
  }
  const major = packageData.version.split('.')[0];
  if (!major) {
    throw new Error('Unable to read the installed Electron major version.');
  }
  return major;
}

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: mainEntry, 'storage-worker': storageWorkerEntry },
        output: { format: 'es', entryFileNames: '[name].js' },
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
