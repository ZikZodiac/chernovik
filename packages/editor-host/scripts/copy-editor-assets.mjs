import { copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const source = resolve('..', 'editor', 'dist');
const destination = resolve('dist');

await copyFile(
  resolve(source, 'editor.iife.js'),
  resolve(destination, 'editor.iife.js'),
);
await copyFile(
  resolve(source, 'editor.css'),
  resolve(destination, 'editor.css'),
);
await copyFile(resolve('host.css'), resolve(destination, 'host.css'));
await copyFile(resolve('index.html'), resolve(destination, 'index.html'));
