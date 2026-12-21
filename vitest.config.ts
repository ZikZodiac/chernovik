import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'core',
          include: ['test/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'editor',
          include: ['test/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'tokens',
          include: ['test/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'editor-host',
          include: ['test/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'desktop',
          include: ['test/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
});
