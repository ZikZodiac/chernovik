import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: 'src/host.ts',
      formats: ['iife'],
      name: 'ChernovikHost',
    },
    rollupOptions: {
      external: ['yjs'],
      output: {
        entryFileNames: 'host.iife.js',
        globals: { yjs: 'Y' },
        assetFileNames: 'editor-host.[ext]',
      },
    },
  },
});
