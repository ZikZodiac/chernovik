import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createSqlMigration } from '../../src/db/migrations.js';

export const schemaSql = readFileSync(
  fileURLToPath(new URL('../../schema.sql', import.meta.url)),
  'utf8',
);

export const schemaV2Migration = createSqlMigration(
  2,
  readFileSync(
    fileURLToPath(new URL('../../schema-v2.sql', import.meta.url)),
    'utf8',
  ),
);
