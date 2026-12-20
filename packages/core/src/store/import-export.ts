import { getText } from '../note-doc.js';
import { NoteNotFoundError } from './note-store.js';
import type { NoteRecord, NoteStore } from './note-store.js';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_FILENAME_CODE_POINTS = 120;
const WINDOWS_RESERVED_NAME =
  /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu;
const INVALID_FILENAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;
const LINE_ENDINGS = /\r\n/gu;
const UTF8_BOM = '\uFEFF';

export interface FileSystemPort {
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  listFiles(directory: string): Promise<readonly string[]>;
  stat(path: string): Promise<{ mtime: number }>;
  mkdir(directory: string): Promise<void>;
  rename?(from: string, to: string): Promise<void>;
  removeFile?(path: string): Promise<void>;
}

export interface ExportOptions {
  includeTrashed?: boolean;
  includeFrontmatter?: boolean;
}

export interface ImportOptions {
  useFileTimes?: boolean;
}

export interface SkippedImport {
  path: string;
  reason: 'NOT_UTF8' | 'TOO_LARGE' | 'UNSUPPORTED_EXTENSION' | 'READ_ERROR';
}

export interface ImportResult {
  imported: { path: string; noteId: string }[];
  skipped: SkippedImport[];
}

interface FileMetadata {
  title: string;
  createdAt: number;
  updatedAt: number;
}

let temporaryFileSequence = 0;

export async function exportNote(
  store: NoteStore,
  id: string,
  port: FileSystemPort,
  directory: string,
  options: ExportOptions = {},
): Promise<string | undefined> {
  const note = store.getNote(id);
  if (note === undefined) {
    throw new NoteNotFoundError(id);
  }
  if (note.trashedAt !== null && !options.includeTrashed) {
    return undefined;
  }

  await port.mkdir(directory);
  const usedNames = createUsedNames(await port.listFiles(directory));
  return exportNoteWithNames(store, note, port, directory, options, usedNames);
}

async function exportNoteWithNames(
  store: NoteStore,
  note: NoteRecord,
  port: FileSystemPort,
  directory: string,
  options: ExportOptions,
  usedNames: Set<string>,
): Promise<string> {
  const text = getText(store.loadDoc(note.id));
  const content =
    options.includeFrontmatter === true
      ? formatFrontmatter(
          {
            title: note.title,
            createdAt: note.createdAt,
            updatedAt: note.updatedAt,
          },
          text,
        )
      : text;

  const filename = uniqueFilename(note.title, usedNames);
  usedNames.add(filename.toLowerCase());
  const destination = joinPath(directory, filename);
  await writeExport(
    port,
    directory,
    filename,
    destination,
    encodeUtf8(content),
    usedNames,
  );
  return destination;
}

export async function exportAll(
  store: NoteStore,
  port: FileSystemPort,
  directory: string,
  options: ExportOptions = {},
): Promise<string[]> {
  const filters =
    options.includeTrashed === true
      ? (['all', 'archive', 'trash'] as const)
      : (['all', 'archive'] as const);
  const exported: string[] = [];
  await port.mkdir(directory);
  const usedNames = createUsedNames(await port.listFiles(directory));

  for (const filter of filters) {
    let page = store.listNotes({ filter, sort: 'created', limit: 100 });
    while (true) {
      for (const note of page.notes) {
        exported.push(
          await exportNoteWithNames(
            store,
            note,
            port,
            directory,
            options,
            usedNames,
          ),
        );
      }
      if (page.nextCursor === undefined) {
        break;
      }
      page = store.listNotes({
        filter,
        sort: 'created',
        limit: 100,
        cursor: page.nextCursor,
      });
    }
  }

  return exported;
}

export async function importFiles(
  store: NoteStore,
  port: FileSystemPort,
  paths: readonly string[],
  options: ImportOptions = {},
): Promise<ImportResult> {
  const imported: ImportResult['imported'] = [];
  const skipped: SkippedImport[] = [];

  for (const path of paths) {
    if (!isSupportedExtension(path)) {
      skipped.push({ path, reason: 'UNSUPPORTED_EXTENSION' });
      continue;
    }

    let bytes: Uint8Array;
    try {
      bytes = await port.readFile(path);
    } catch {
      skipped.push({ path, reason: 'READ_ERROR' });
      continue;
    }
    if (bytes.byteLength > MAX_IMPORT_BYTES) {
      skipped.push({ path, reason: 'TOO_LARGE' });
      continue;
    }

    let text: string;
    try {
      text = decodeUtf8(bytes);
    } catch {
      skipped.push({ path, reason: 'NOT_UTF8' });
      continue;
    }
    if (text.startsWith(UTF8_BOM)) {
      text = text.slice(1);
    }
    text = text.replace(LINE_ENDINGS, '\n');

    let timestamps: { createdAt: number; updatedAt: number } | undefined;
    if (options.useFileTimes === true) {
      try {
        const { mtime } = await port.stat(path);
        if (
          !Number.isFinite(mtime) ||
          mtime < 0 ||
          mtime > Number.MAX_SAFE_INTEGER
        ) {
          throw new RangeError('File modification time is invalid.');
        }
        const timestamp = Math.floor(mtime);
        timestamps = { createdAt: timestamp, updatedAt: timestamp };
      } catch {
        skipped.push({ path, reason: 'READ_ERROR' });
        continue;
      }
    }

    const noteId =
      timestamps === undefined
        ? store.createNote(text)
        : store.createNote(text, timestamps);
    imported.push({ path, noteId });
  }

  return { imported, skipped };
}

async function writeExport(
  port: FileSystemPort,
  directory: string,
  filename: string,
  destination: string,
  bytes: Uint8Array,
  usedNames: Set<string>,
): Promise<void> {
  if (port.rename === undefined || port.removeFile === undefined) {
    try {
      await port.writeFile(destination, bytes);
    } catch (writeError) {
      if (port.removeFile === undefined) {
        throw new Error('Export write failed.', { cause: writeError });
      }
      try {
        await port.removeFile(destination);
      } catch (removeError) {
        throw new AggregateError(
          [writeError, removeError],
          'Export write failed and the partial file could not be removed.',
          { cause: removeError },
        );
      }
      throw new Error('Export write failed.', { cause: writeError });
    }
    return;
  }

  let temporaryFilename: string;
  do {
    temporaryFilename = `.${filename}.tmp-${temporaryFileSequence++}`;
  } while (usedNames.has(temporaryFilename.toLowerCase()));
  usedNames.add(temporaryFilename.toLowerCase());
  const temporaryPath = joinPath(directory, temporaryFilename);

  try {
    await port.writeFile(temporaryPath, bytes);
    await port.rename(temporaryPath, destination);
  } catch (writeOrRenameError) {
    if (port.removeFile === undefined) {
      throw new Error('Export write or rename failed.', {
        cause: writeOrRenameError,
      });
    }
    try {
      await port.removeFile(temporaryPath);
    } catch (removeError) {
      throw new AggregateError(
        [writeOrRenameError, removeError],
        'Export failed and the temporary file could not be removed.',
        { cause: removeError },
      );
    }
    throw new Error('Export write or rename failed.', {
      cause: writeOrRenameError,
    });
  } finally {
    usedNames.delete(temporaryFilename.toLowerCase());
  }
}

function createUsedNames(existingFiles: readonly string[]): Set<string> {
  return new Set(existingFiles.map((filename) => filename.toLowerCase()));
}

function uniqueFilename(title: string, usedNames: Set<string>): string {
  const base = sanitizeFilename(title);
  let suffixNumber = 1;
  while (true) {
    const suffix = suffixNumber === 1 ? '' : ` (${suffixNumber})`;
    const candidateBase =
      suffix.length === 0
        ? base
        : truncateCodePoints(
            base,
            MAX_FILENAME_CODE_POINTS - Array.from(suffix).length,
          ).replace(/[. ]+$/gu, '') + suffix;
    const filename = `${candidateBase}.md`;
    if (!usedNames.has(filename.toLowerCase())) {
      return filename;
    }
    suffixNumber += 1;
  }
}

function sanitizeFilename(title: string): string {
  let filename = title
    .replace(INVALID_FILENAME_CHARACTERS, '_')
    .replace(/[. ]+$/gu, '');
  if (filename.length === 0) {
    filename = 'Без названия';
  }
  if (WINDOWS_RESERVED_NAME.test(filename)) {
    filename = `_${filename}`;
  }
  filename = truncateCodePoints(filename, MAX_FILENAME_CODE_POINTS).replace(
    /[. ]+$/gu,
    '',
  );
  return filename.length === 0 ? 'Без названия' : filename;
}

function truncateCodePoints(value: string, maximum: number): string {
  return Array.from(value).slice(0, maximum).join('');
}

function formatFrontmatter(metadata: FileMetadata, text: string): string {
  return [
    '---',
    `title: ${JSON.stringify(metadata.title)}`,
    `created_at: ${metadata.createdAt}`,
    `updated_at: ${metadata.updatedAt}`,
    '---',
    '',
    text,
  ].join('\n');
}

function isSupportedExtension(path: string): boolean {
  const filename = path.slice(
    Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1,
  );
  return /\.(?:md|txt)$/iu.test(filename);
}

function joinPath(directory: string, filename: string): string {
  const separator =
    /^[A-Za-z]:\\/u.test(directory) ||
    (directory.includes('\\') &&
      !directory.includes('/') &&
      !directory.startsWith('/'))
      ? '\\'
      : '/';
  return directory.endsWith('/') || directory.endsWith('\\')
    ? `${directory}${filename}`
    : `${directory}${separator}${filename}`;
}

function decodeUtf8(bytes: Uint8Array): string {
  const decoderConstructor = (
    globalThis as typeof globalThis & {
      TextDecoder: new (
        label?: string,
        options?: { fatal?: boolean; ignoreBOM?: boolean },
      ) => { decode(input: Uint8Array): string };
    }
  ).TextDecoder;
  return new decoderConstructor('utf-8', {
    fatal: true,
    ignoreBOM: true,
  }).decode(bytes);
}

function encodeUtf8(value: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of value) {
    let codePoint = character.codePointAt(0);
    if (codePoint === undefined) {
      continue;
    }
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
      codePoint = 0xfffd;
    }

    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}
