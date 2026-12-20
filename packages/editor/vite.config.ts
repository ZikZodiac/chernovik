import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/bundle.ts',
      name: 'ChernovikEditor',
      formats: ['iife'],
      fileName: () => 'editor.iife.js',
      cssFileName: 'editor',
    },
    sourcemap: false,
    minify: 'oxc',
  },
});
