export const DEFAULT_SEED = 1_808_000_018;
export const DEFAULT_NOTE_COUNT = 10_000;

export function createRandom(seed = DEFAULT_SEED) {
  let state = seed >>> 0;
  if (state === 0) {
    throw new RangeError('The benchmark seed must be non-zero.');
  }

  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

export function generateDataset({
  count = DEFAULT_NOTE_COUNT,
  seed = DEFAULT_SEED,
} = {}) {
  if (!Number.isSafeInteger(count) || count < 1) {
    throw new RangeError(
      'The benchmark note count must be a positive integer.',
    );
  }

  const random = createRandom(seed);
  const tagPaths = createTagPaths();
  const notes = [];
  for (let index = 0; index < count; index += 1) {
    const tagPath = tagPaths[index % tagPaths.length];
    if (tagPath === undefined) {
      throw new Error('The benchmark tag path is missing.');
    }

    const length =
      index === 0
        ? randomLength(random)
        : index === 1
          ? 120
          : index === count - 1
            ? 20_000
            : randomLength(random);
    const isEnglish = index % 2 === 1;
    const title =
      index === 0
        ? 'Целевая заметка'
        : isEnglish
          ? `Note ${index.toString().padStart(5, '0')}`
          : `Заметка ${index.toString().padStart(5, '0')}`;
    const link = index > 0 && index % 10 === 9 ? ' [[Целевая заметка]]' : '';
    const markdown =
      index === 1
        ? fitToLength(
            `${title} производительность префиксный #${tagPath}${link} `,
            length,
          )
        : fitToLength(
            `# ${title}\n\n#${tagPath}${link}\n\n${isEnglish ? 'This note measures performance.' : 'Текст измеряет производительность.'} Префиксный поиск находит заметки.`,
            length,
          );
    notes.push({
      id: `bench-note-${index.toString().padStart(5, '0')}`,
      markdown,
      tagPath,
      hasWikiLink: link.length > 0,
    });
  }
  return notes;
}

export function summarizeDataset(notes) {
  const lengths = notes.map((note) => [...note.markdown].length);
  return {
    count: notes.length,
    averageCharacters:
      lengths.reduce((sum, length) => sum + length, 0) / lengths.length,
    minimumCharacters: Math.min(...lengths),
    maximumCharacters: Math.max(...lengths),
    wikiLinkNotes: notes.filter((note) => note.hasWikiLink).length,
    distinctTags: new Set(notes.map((note) => note.tagPath)).size,
    totalTextBytes: notes.reduce(
      (sum, note) => sum + Buffer.byteLength(note.markdown, 'utf8'),
      0,
    ),
  };
}

function createTagPaths() {
  const paths = [];
  for (let root = 0; root < 100; root += 1) {
    const rootName = `topic-${root.toString().padStart(3, '0')}`;
    paths.push(rootName);
    paths.push(`${rootName}/child`);
    paths.push(`${rootName}/child/item`);
  }
  return paths;
}

function randomLength(random) {
  const choice = random();
  if (choice < 0.5) {
    return 80 + Math.floor(random() * 921);
  }
  if (choice < 0.9) {
    return 1_001 + Math.floor(random() * 3_000);
  }
  if (choice < 0.98) {
    return 4_001 + Math.floor(random() * 4_000);
  }
  return 8_001 + Math.floor(random() * 12_000);
}

function fitToLength(markdown, targetLength) {
  const currentLength = [...markdown].length;
  if (currentLength >= targetLength) {
    return markdown;
  }

  const filler = 'Текст для измерения производительности. ';
  const padding = filler.repeat(
    Math.ceil((targetLength - currentLength) / filler.length),
  );
  return `${markdown}${[...padding].slice(0, targetLength - currentLength).join('')}`;
}
