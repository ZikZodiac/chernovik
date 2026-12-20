import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { readFile, stat, writeFile } from 'node:fs/promises';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const file = join(scriptDirectory, '../dist/editor.iife.js');
const bytes = await readFile(file);
const { size } = await stat(file);

await writeFile(
  join(scriptDirectory, '../dist/size.json'),
  `${JSON.stringify(
    {
      file: 'editor.iife.js',
      minBytes: size,
      gzipBytes: gzipSync(bytes, { level: 9, mtime: 0 }).byteLength,
    },
    null,
    2,
  )}\n`,
);
