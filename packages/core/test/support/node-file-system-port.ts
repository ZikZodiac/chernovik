import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import type { FileSystemPort } from '../../src/store/import-export.js';

export class NodeFileSystemPort implements FileSystemPort {
  async readFile(path: string): Promise<Uint8Array> {
    return readFile(path);
  }

  async writeFile(path: string, bytes: Uint8Array): Promise<void> {
    await writeFile(path, bytes);
  }

  async listFiles(directory: string): Promise<readonly string[]> {
    return readdir(directory);
  }

  async stat(path: string): Promise<{ mtime: number }> {
    return { mtime: Math.trunc((await stat(path)).mtimeMs) };
  }

  async mkdir(directory: string): Promise<void> {
    await mkdir(directory, { recursive: true });
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async removeFile(path: string): Promise<void> {
    await rm(path, { force: true });
  }
}
