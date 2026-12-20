import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: 'src/yjs.ts',
      formats: ['iife'],
      name: 'Y',
      fileName: () => 'yjs.iife.js',
    },
  },
});
