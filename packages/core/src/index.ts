export { createNoteIdGenerator, isNoteId } from './ids.js';
export type { Clock, RandomSource } from './ids.js';
export {
  NOTE_CONTENT_TYPE,
  applyUpdate,
  createNoteDoc,
  docFromUpdates,
  encodeDiff,
  encodeFullState,
  encodeStateVector,
  getText,
  mergeUpdates,
} from './note-doc.js';
export { replaceRanges, TextEditError } from './text-edit.js';
export type { TextEdit, TextEditErrorCode } from './text-edit.js';
export {
  extractMetadata,
  foldForSearch,
  normalizeKey,
} from './markdown/metadata.js';
export type { NoteMetadata } from './markdown/metadata.js';
export {
  INVALID_WIKI_LINK_NODE_NAME,
  isProtected,
  markdownParser,
  tagExtension,
  TAG_MARK_NODE_NAME,
  TAG_NODE_NAME,
  wikiLinkExtension,
  WIKI_LINK_MARK_NODE_NAME,
  WIKI_LINK_NODE_NAME,
  WIKI_LINK_TARGET_NODE_NAME,
} from './markdown/parser.js';
export { toPlainText } from './markdown/plain-text.js';
export type { PlainTextMode, PlainTextOptions } from './markdown/plain-text.js';

export type Entitlement = {
  plan: 'free' | 'pro';
  source: 'none' | 'local' | 'server';
  expiresAt?: number;
};

export interface EntitlementProvider {
  getEntitlement(): Promise<Entitlement>;
  subscribe(listener: (e: Entitlement) => void): () => void;
}

export function splitSchemaStatements(sql: string): string[] {
  const statements: string[] = [];
  let currentLines: string[] = [];

  for (const line of sql.split(/\r?\n/u)) {
    if (line === '--#') {
      const statement = currentLines.join('\n').trim();
      if (statement.length === 0) {
        throw new Error(
          'Schema statement separator follows an empty statement.',
        );
      }
      statements.push(statement);
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.some((line) => line.trim().length > 0)) {
    throw new Error(
      'Every schema statement must end with a --# separator line.',
    );
  }

  return statements;
}

export class FreeEntitlementProvider implements EntitlementProvider {
  async getEntitlement(): Promise<Entitlement> {
    return { plan: 'free', source: 'none' };
  }

  subscribe(listener: (e: Entitlement) => void): () => void {
    listener({ plan: 'free', source: 'none' });
    return () => {};
  }
}
