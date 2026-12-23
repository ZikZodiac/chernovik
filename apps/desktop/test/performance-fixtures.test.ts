import { describe, expect, it } from 'vitest';
import {
  createLargeNote,
  largeNoteCharacterCount,
  largeNoteSeed,
} from '../e2e/performance-fixtures.js';

describe('large-note performance fixture', () => {
  it('is reproducible, exactly sized, and contains representative Markdown', () => {
    const first = createLargeNote();

    expect(createLargeNote()).toBe(first);
    expect(createLargeNote(largeNoteSeed + 1)).not.toBe(first);
    expect(first).toHaveLength(largeNoteCharacterCount);
    expect(first).toContain('# Раздел');
    expect(first).toContain('- [ ]');
    expect(first).toContain('- [x]');
    expect(first).toContain('#bench/performance');
    expect(first).toContain('[[Синтетическая ссылка');
    expect(first).toContain('> Цитата');
    expect(first).toContain('```ts');
  });
});
