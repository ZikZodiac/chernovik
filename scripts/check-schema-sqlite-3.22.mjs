import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitSchemaStatements } from '../packages/core/dist/index.js';

const version = '3.22.0';
const archiveName = 'sqlite-amalgamation-3220000.zip';
const archiveSha256 =
  '0db7cb47613475c5060ce47ad24dc73875cddeda4d13196ab3a98b356326ac72';
const cacheDirectory = process.env.SQLITE_322_CACHE_DIR;
const temporaryDirectory = cacheDirectory
  ? undefined
  : await mkdtemp(join(tmpdir(), 'chernovik-sqlite-322-'));
const buildDirectory = cacheDirectory ?? temporaryDirectory;

if (!buildDirectory) {
  throw new Error('Unable to allocate SQLite build directory.');
}

await mkdir(buildDirectory, { recursive: true });

const archivePath = join(buildDirectory, archiveName);
const sourceDirectory = join(buildDirectory, 'sqlite-amalgamation-3220000');
const sqlitePath = join(sourceDirectory, 'sqlite3');
const databasePath = join(buildDirectory, 'schema-3.22.sqlite');

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: 'utf8',
    ...options,
  });
}

function requireSuccess(result, description) {
  if (result.status !== 0) {
    throw new Error(
      `${description} failed:\n${result.stdout ?? ''}${result.stderr ?? ''}`,
    );
  }
}

try {
  let archiveExists = false;
  try {
    await stat(archivePath);
    archiveExists = true;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }

  if (!archiveExists) {
    const download = run('curl', [
      '--fail',
      '--location',
      '--silent',
      '--show-error',
      '--output',
      archivePath,
      'https://www.sqlite.org/2018/sqlite-amalgamation-3220000.zip',
    ]);
    requireSuccess(download, 'Downloading SQLite amalgamation');
  }

  const archive = await readFile(archivePath);
  const actualHash = createHash('sha256').update(archive).digest('hex');
  if (actualHash !== archiveSha256) {
    throw new Error(
      `SQLite amalgamation SHA-256 mismatch: expected ${archiveSha256}, got ${actualHash}.`,
    );
  }

  let builtVersion = run(sqlitePath, [
    '-batch',
    ':memory:',
    'SELECT sqlite_version();',
  ]);
  if (builtVersion.status !== 0 || builtVersion.stdout.trim() !== version) {
    await rm(sourceDirectory, { recursive: true, force: true });
    execFileSync('unzip', ['-q', archivePath, '-d', buildDirectory]);
    const sourcePath = join(sourceDirectory, 'shell.c');
    const amalgamationPath = join(sourceDirectory, 'sqlite3.c');
    const compile = run('cc', [
      '-O2',
      '-DSQLITE_ENABLE_FTS5',
      '-o',
      sqlitePath,
      sourcePath,
      amalgamationPath,
      '-ldl',
      '-lm',
      '-lpthread',
    ]);
    requireSuccess(compile, 'Building SQLite with FTS5');
    builtVersion = run(sqlitePath, [
      '-batch',
      ':memory:',
      'SELECT sqlite_version();',
    ]);
    requireSuccess(builtVersion, 'Checking the SQLite build');
    if (builtVersion.stdout.trim() !== version) {
      throw new Error(
        `Built SQLite ${builtVersion.stdout.trim()}, expected ${version}.`,
      );
    }
  }

  const repoRoot = fileURLToPath(new URL('../', import.meta.url));
  const schemaPath = join(repoRoot, 'packages/core/schema.sql');
  const schema = await readFile(schemaPath, 'utf8');
  const statements = splitSchemaStatements(schema);
  await rm(databasePath, { force: true });
  const schemaResult = run(sqlitePath, ['-batch', '-bail', databasePath], {
    input: `${statements.join('\n')}\n`,
  });

  if (schemaResult.status !== 0) {
    const output = `${schemaResult.stdout ?? ''}${schemaResult.stderr ?? ''}`;
    if (!/error in tokenizer constructor/iu.test(output)) {
      throw new Error(
        `SQLite ${version} rejected schema unexpectedly:\n${output}`,
      );
    }
    console.log(
      `SQLite ${version} cannot create the FTS5 tokenizer configuration; this is the expected incompatibility with the supported 3.27.0 minimum.`,
    );
    console.log(output.trim());
  } else {
    const smoke = run(sqlitePath, ['-batch', '-bail', databasePath], {
      input: [
        'PRAGMA foreign_keys = ON;',
        `INSERT INTO notes (id, created_at, updated_at, search_text)
           VALUES ('smoke-note', 1, 1, 'Молоко и хлеб');`,
        `SELECT count(*) FROM notes_fts WHERE notes_fts MATCH '"МОЛО"*';`,
        `UPDATE notes SET search_text = 'Чай и хлеб' WHERE id = 'smoke-note';`,
        `SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'молоко';`,
        `SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'чай';`,
        `DELETE FROM notes WHERE id = 'smoke-note';`,
        `SELECT count(*) FROM notes_fts WHERE notes_fts MATCH 'чай';`,
      ].join('\n'),
    });
    requireSuccess(smoke, `SQLite ${version} schema smoke test`);
    const actual = smoke.stdout.trim().split(/\r?\n/u);
    if (actual.join(',') !== '1,0,1,0') {
      throw new Error(
        `SQLite ${version} FTS trigger smoke test returned ${actual.join(',')}; expected 1,0,1,0.`,
      );
    }
    console.log(`SQLite ${version} schema and FTS trigger smoke test: passed.`);
  }
} finally {
  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
