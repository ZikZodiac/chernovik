import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const sourceDirectory = resolve(
  scriptDirectory,
  '../../../packages/editor/dist',
);
const targetDirectory = resolve(scriptDirectory, '../renderer-assets');

await mkdir(targetDirectory, { recursive: true });
for (const filename of ['editor.iife.js', 'editor.css']) {
  await copyFile(
    resolve(sourceDirectory, filename),
    resolve(targetDirectory, filename),
  );
}
