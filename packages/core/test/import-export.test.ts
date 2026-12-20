import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createNoteIdGenerator } from '../src/ids.js';
import {
  exportAll,
  exportNote,
  importFiles,
  NoteStore,
  openDatabase,
} from '../src/index.js';
import type { Clock } from '../src/ids.js';
import type { FileSystemPort } from '../src/store/import-export.js';
import { extractMetadata } from '../src/markdown/metadata.js';
import { getText } from '../src/note-doc.js';
import { NodeFileSystemPort } from './support/node-file-system-port.js';
import { NodeSqliteDriver } from './support/node-sqlite-driver.js';

const schema = readFileSync(
  fileURLToPath(new URL('../schema.sql', import.meta.url)),
  'utf8',
);
const corpusDirectory = fileURLToPath(new URL('./corpus/', import.meta.url));
const drivers: NodeSqliteDriver[] = [];
const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const driver of drivers.splice(0)) {
    driver.close();
  }
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('Markdown import and export', () => {
  it('round-trips every corpus note without changing text or derived metadata', async () => {
    const markdownFiles = readdirSync(corpusDirectory)
      .filter((filename) => /^\d{3}\.md$/u.test(filename))
      .sort();
    const sourceContents = markdownFiles.map((filename) =>
      normalizeText(readFileSync(join(corpusDirectory, filename))),
    );
    const source = createStore();
    for (const text of [...sourceContents].reverse()) {
      source.store.createNote(text);
    }

    const directory = createTemporaryDirectory();
    const port = new NodeFileSystemPort();
    const exportedPaths = await exportAll(source.store, port, directory);
    const target = createStore();
    const result = await importFiles(target.store, port, exportedPaths);

    expect(exportedPaths).toHaveLength(sourceContents.length);
    expect(result.skipped).toEqual([]);
    expect(result.imported).toHaveLength(sourceContents.length);
    for (const [index, { noteId }] of result.imported.entries()) {
      const importedText = getText(target.store.loadDoc(noteId));
      const sourceText = sourceContents[index];
      expect(sourceText).toBeDefined();
      expect(importedText).toBe(sourceText);
      const actual = extractMetadata(importedText);
      const expected = extractMetadata(sourceText ?? '');
      expect({
        title: actual.title,
        tagKeys: actual.tagKeys,
        linkKeys: actual.links.map((link) => link.targetKey),
        wordCount: actual.wordCount,
      }).toEqual({
        title: expected.title,
        tagKeys: expected.tagKeys,
        linkKeys: expected.links.map((link) => link.targetKey),
        wordCount: expected.wordCount,
      });
    }
  });

  it('sanitizes Windows names, preserves Unicode, truncates, and resolves case collisions', async () => {
    const { store } = createStore();
    const port = new NodeFileSystemPort();
    const directory = createTemporaryDirectory();
    const reserved = [
      'CON',
      'PRN',
      'AUX',
      'NUL',
      ...Array.from({ length: 9 }, (_, index) => `COM${index + 1}`),
      ...Array.from({ length: 9 }, (_, index) => `LPT${index + 1}`),
    ];
    const exportedNames: string[] = [];
    for (const [index, name] of reserved.entries()) {
      const title = index % 2 === 0 ? name.toLowerCase() : `${name}.txt`;
      const id = store.createNote(`# ${title}`);
      const path = await exportNote(store, id, port, directory);
      expect(path).toBeDefined();
      exportedNames.push(basename(path ?? ''));
    }
    for (const filename of exportedNames) {
      expect(filename).not.toMatch(
        /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu,
      );
    }

    const unicodeId = store.createNote('# Кириллица 👩‍👩‍👧‍👦');
    const unicodePath = await exportNote(store, unicodeId, port, directory);
    expect(basename(unicodePath ?? '')).toContain('Кириллица 👩‍👩‍👧‍👦');

    const longId = store.createNote(`# ${'я'.repeat(300)}`);
    const longPath = await exportNote(store, longId, port, directory);
    expect(
      Array.from(basename(longPath ?? '').replace(/\.md$/u, '')).length,
    ).toBe(120);

    const nulId = store.createNote(`# NUL${'.'.repeat(150)}`);
    const nulPath = await exportNote(store, nulId, port, directory);
    expect(basename(nulPath ?? '')).toBe('_NUL.md');

    const comTitle = `COM1.${'c'.repeat(130)}`;
    const comId = store.createNote(`# ${comTitle}`);
    const comPath = await exportNote(store, comId, port, directory);
    const comFilename = basename(comPath ?? '').replace(/\.md$/u, '');
    expect(comFilename.startsWith('_COM1.')).toBe(true);
    expect(Array.from(comFilename)).toHaveLength(120);

    const duplicateTitle = 'z'.repeat(130);
    const duplicateIds = [
      store.createNote(`# ${duplicateTitle}`),
      store.createNote(`# ${duplicateTitle}`),
      store.createNote(`# ${duplicateTitle}`),
    ];
    const duplicatePaths: string[] = [];
    for (const id of duplicateIds) {
      duplicatePaths.push((await exportNote(store, id, port, directory)) ?? '');
    }
    const duplicateNames = duplicatePaths.map((path) =>
      basename(path).replace(/\.md$/u, ''),
    );
    expect(duplicateNames.map((name) => Array.from(name).length)).toEqual([
      120, 120, 120,
    ]);
    expect(duplicateNames[1]).toBe(`${'z'.repeat(116)} (2)`);
    expect(duplicateNames[2]).toBe(`${'z'.repeat(116)} (3)`);

    const firstCase = store.createNote('# Duplicate');
    const secondCase = store.createNote('# duplicate');
    const firstPath = await exportNote(store, firstCase, port, directory);
    const secondPath = await exportNote(store, secondCase, port, directory);
    expect(basename(firstPath ?? '')).toBe('Duplicate.md');
    expect(basename(secondPath ?? '')).toBe('duplicate (2).md');

    const invalidId = store.createNote('# <>:"/\\|?*');
    const invalidPath = await exportNote(store, invalidId, port, directory);
    expect(basename(invalidPath ?? '')).not.toMatch(/[<>:"/\\|?*\p{Cc}]/u);
    const emptyId = store.createNote('');
    const emptyPath = await exportNote(store, emptyId, port, directory);
    expect(basename(emptyPath ?? '')).toBe('Без названия.md');
    const trailingId = store.createNote('# Trailing. ');
    const trailingPath = await exportNote(store, trailingId, port, directory);
    expect(basename(trailingPath ?? '')).not.toMatch(/[. ]\.md$/u);
  });

  it('imports valid files around invalid UTF-8 and strips BOM while normalizing CRLF', async () => {
    const port = new NodeFileSystemPort();
    const directory = createTemporaryDirectory();
    const validOne = join(directory, 'one.md');
    const invalid = join(directory, 'invalid.md');
    const validTwo = join(directory, 'two.txt');
    const validThree = join(directory, 'three.md');
    await port.writeFile(
      validOne,
      new TextEncoder().encode('\uFEFF# Один\r\nСтрока\rОдна'),
    );
    await port.writeFile(invalid, Uint8Array.from([0xc3, 0x28]));
    await port.writeFile(validTwo, new TextEncoder().encode(''));
    await port.writeFile(validThree, new TextEncoder().encode('# Третий'));
    const { store } = createStore();

    const result = await importFiles(store, port, [
      validOne,
      invalid,
      validTwo,
      validThree,
    ]);

    expect(result.imported).toHaveLength(3);
    expect(result.skipped).toEqual([{ path: invalid, reason: 'NOT_UTF8' }]);
    expect(getText(store.loadDoc(result.imported[0]?.noteId ?? ''))).toBe(
      '# Один\nСтрока\rОдна',
    );
    expect(getText(store.loadDoc(result.imported[1]?.noteId ?? ''))).toBe('');
    expect(getText(store.loadDoc(result.imported[2]?.noteId ?? ''))).toBe(
      '# Третий',
    );
  });

  it('reports stable reasons for oversized, unsupported, and unreadable files', async () => {
    const { store } = createStore();
    const port = new NodeFileSystemPort();
    const directory = createTemporaryDirectory();
    const oversized = join(directory, 'large.md');
    await port.writeFile(oversized, new Uint8Array(5 * 1024 * 1024 + 1));
    const missing = join(directory, 'missing.md');

    const result = await importFiles(store, port, [
      join(directory, 'notes.pdf'),
      oversized,
      missing,
    ]);

    expect(result.imported).toEqual([]);
    expect(result.skipped).toEqual([
      { path: join(directory, 'notes.pdf'), reason: 'UNSUPPORTED_EXTENSION' },
      { path: oversized, reason: 'TOO_LARGE' },
      { path: missing, reason: 'READ_ERROR' },
    ]);
  });

  it('uses validated file times and repeat imports create separate notes', async () => {
    const { store } = createStore();
    const directory = createTemporaryDirectory();
    const path = join(directory, 'timed.md');
    const bytes = new TextEncoder().encode('# Повтор');
    const nodePort = new NodeFileSystemPort();
    await nodePort.writeFile(path, bytes);
    const port: FileSystemPort = {
      readFile: (filePath) => nodePort.readFile(filePath),
      writeFile: (filePath, fileBytes) =>
        nodePort.writeFile(filePath, fileBytes),
      listFiles: (targetDirectory) => nodePort.listFiles(targetDirectory),
      stat: async () => ({ mtime: 1_700_000_000_123.75 }),
      mkdir: (targetDirectory) => nodePort.mkdir(targetDirectory),
      rename: (from, to) => nodePort.rename(from, to),
      removeFile: (filePath) => nodePort.removeFile(filePath),
    };

    const first = await importFiles(store, port, [path], {
      useFileTimes: true,
    });
    const second = await importFiles(store, port, [path], {
      useFileTimes: true,
    });

    expect(first.imported[0]?.noteId).not.toBe(second.imported[0]?.noteId);
    expect(store.getNote(first.imported[0]?.noteId ?? '')).toMatchObject({
      createdAt: 1_700_000_000_123,
      updatedAt: 1_700_000_000_123,
    });
    expect(store.listNotes({ filter: 'all' }).notes).toHaveLength(2);
  });

  it('cleans the failed temporary write without damaging an earlier export', async () => {
    const { store } = createStore();
    store.createNote('# Second');
    store.createNote('# First');
    const directory = createTemporaryDirectory();
    const nodePort = new NodeFileSystemPort();
    let writeCount = 0;
    const failingPort: FileSystemPort = {
      readFile: (path) => nodePort.readFile(path),
      writeFile: async (path, bytes) => {
        writeCount += 1;
        if (writeCount === 2) {
          await nodePort.writeFile(path, bytes.subarray(0, 3));
          throw new Error('injected write failure');
        }
        await nodePort.writeFile(path, bytes);
      },
      listFiles: (targetDirectory) => nodePort.listFiles(targetDirectory),
      stat: (path) => nodePort.stat(path),
      mkdir: (targetDirectory) => nodePort.mkdir(targetDirectory),
      rename: (from, to) => nodePort.rename(from, to),
      removeFile: (path) => nodePort.removeFile(path),
    };

    await expect(
      exportAll(store, failingPort, directory),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ message: 'injected write failure' }),
    });
    expect(await nodePort.listFiles(directory)).toEqual(['First.md']);
    expect(
      new TextDecoder().decode(
        await nodePort.readFile(join(directory, 'First.md')),
      ),
    ).toBe('# First');
  });

  it('exports archived notes by default, excludes trash unless requested, and formats optional frontmatter', async () => {
    const { store } = createStore();
    const active = store.createNote('# Active');
    const archived = store.createNote('# Archived');
    const trashed = store.createNote('# Trashed');
    store.setFlags([archived], {
      pinned: false,
      favorite: false,
      archived: true,
    });
    store.trashNotes([trashed]);
    const directory = createTemporaryDirectory();
    const port = new NodeFileSystemPort();

    const paths = await exportAll(store, port, directory);
    expect(paths.map((path) => basename(path)).sort()).toEqual([
      'Active.md',
      'Archived.md',
    ]);
    expect(await exportNote(store, trashed, port, directory)).toBeUndefined();
    const frontmatterPath = await exportNote(store, active, port, directory, {
      includeFrontmatter: true,
    });
    expect(
      new TextDecoder().decode(await port.readFile(frontmatterPath ?? '')),
    ).toMatch(
      /^---\ntitle: "Active"\ncreated_at: \d+\nupdated_at: \d+\n---\n\n# Active$/u,
    );
    const includeTrashPaths = await exportAll(store, port, directory, {
      includeTrashed: true,
    });
    expect(includeTrashPaths).toHaveLength(3);
  });

  it('validates optional createNote timestamps before creating a note', () => {
    const { store } = createStore();
    const id = store.createNote('timed', { createdAt: 10, updatedAt: 15 });
    expect(store.getNote(id)).toMatchObject({ createdAt: 10, updatedAt: 15 });

    for (const options of [
      { createdAt: -1, updatedAt: 1 },
      { createdAt: 1.5, updatedAt: 2 },
      { createdAt: 1, updatedAt: Number.MAX_SAFE_INTEGER + 1 },
      { createdAt: 2, updatedAt: 1 },
    ]) {
      expect(() => store.createNote('invalid', options)).toThrow(RangeError);
    }
    expect(store.listNotes({ filter: 'all' }).notes).toHaveLength(1);
  });

  it('lists files once for a single export and at most once for 2,000 notes', async () => {
    const { store: singleStore } = createStore();
    const singleNote = singleStore.createNote('# Single');
    const singlePort = new CountingMemoryFileSystemPort();
    await exportNote(singleStore, singleNote, singlePort, '/memory/single');
    expect(singlePort.listFilesCalls).toBe(1);

    const { store } = createStore();
    for (let index = 0; index < 2_000; index += 1) {
      store.createNote(`# Bulk note ${index}`);
    }
    const port = new CountingMemoryFileSystemPort();
    const startedAt = performance.now();
    const exported = await exportAll(store, port, '/memory/bulk');
    const elapsedMilliseconds = performance.now() - startedAt;

    expect(exported).toHaveLength(2_000);
    expect(port.listFilesCalls).toBe(1);
    expect(elapsedMilliseconds).toBeLessThan(5_000);
  });
});

function createStore(): { driver: NodeSqliteDriver; store: NoteStore } {
  const driver = new NodeSqliteDriver(':memory:');
  drivers.push(driver);
  openDatabase(driver, schema);
  let timestamp = 1_800_000_000_000;
  const clock: Clock = { now: () => timestamp++ };
  let generated = 0;
  const idGenerator = createNoteIdGenerator({
    clock,
    random: {
      fill: (bytes) => {
        bytes.fill(++generated);
      },
    },
  });
  return { driver, store: new NoteStore(driver, idGenerator, clock) };
}

function createTemporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'chernovik-import-export-'));
  temporaryDirectories.push(directory);
  return directory;
}

function normalizeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes).replace(/\r\n/gu, '\n');
}

class CountingMemoryFileSystemPort implements FileSystemPort {
  private readonly files = new Map<string, Uint8Array>();
  listFilesCalls = 0;

  async readFile(path: string): Promise<Uint8Array> {
    const bytes = this.files.get(path);
    if (bytes === undefined) {
      throw new Error(`Missing test file: ${path}`);
    }
    return bytes;
  }

  async writeFile(path: string, bytes: Uint8Array): Promise<void> {
    this.files.set(path, bytes);
  }

  async listFiles(directory: string): Promise<readonly string[]> {
    this.listFilesCalls += 1;
    return [...this.files.keys()]
      .filter((path) => dirname(path) === directory)
      .map((path) => basename(path));
  }

  async stat(): Promise<{ mtime: number }> {
    return { mtime: 0 };
  }

  async mkdir(): Promise<void> {}

  async rename(from: string, to: string): Promise<void> {
    const bytes = this.files.get(from);
    if (bytes === undefined) {
      throw new Error(`Missing temporary file: ${from}`);
    }
    this.files.set(to, bytes);
    this.files.delete(from);
  }

  async removeFile(path: string): Promise<void> {
    this.files.delete(path);
  }
}
