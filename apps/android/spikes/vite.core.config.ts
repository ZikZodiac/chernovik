import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const spikeDirectory = fileURLToPath(new URL('.', import.meta.url));

export default {
  build: {
    emptyOutDir: false,
    lib: {
      entry: resolve(spikeDirectory, '../../../packages/core/src/index.ts'),
      formats: ['iife'],
      name: 'ChernovikCore',
      fileName: () => 'core.js',
    },
    minify: 'oxc',
    outDir: resolve(spikeDirectory, 'build/generated/assets/spike'),
    sourcemap: false,
  },
};
