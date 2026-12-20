import { copyFile, mkdir } from 'node:fs/promises';
import { log } from 'node:console';
import { URL, fileURLToPath } from 'node:url';

const distDirectory = new URL('../../dist/', import.meta.url);
const publicDirectory = new URL('../public/', import.meta.url);

await mkdir(publicDirectory, { recursive: true });
await Promise.all(
  ['editor.iife.js', 'editor.css'].map((filename) =>
    copyFile(
      new URL(filename, distDirectory),
      new URL(filename, publicDirectory),
    ),
  ),
);

log(`Copied editor assets to ${fileURLToPath(publicDirectory)}`);
