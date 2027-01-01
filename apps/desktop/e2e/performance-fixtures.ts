export const largeNoteCharacterCount = 130_000;
export const largeNoteSeed = 1_808_000_043;

export function createLargeNote(seed = largeNoteSeed): string {
  if (!Number.isSafeInteger(seed) || seed <= 0) {
    throw new RangeError('The large-note benchmark seed must be positive.');
  }

  let state = seed >>> 0;
  const random = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
  const blocks = [
    `- [ ] Проверить производительность редактора ${seed}\n`,
    `- [x] Сохранить исходный текст заметки ${seed}\n\n`,
    `> Цитата для синтетического профиля: текст остаётся локальным и не содержит личных данных ${seed}.\n\n`,
    `\`\`\`ts\nconst benchmarkSeed = ${seed};\nconsole.info(benchmarkSeed);\n\`\`\`\n\n`,
    `Текст с **жирным**, *курсивом*, ~~зачёркиванием~~ и [ссылкой](https://example.test) для проверки Live Preview.\n\n`,
    `Длинный русский абзац нужен для реалистичного переноса строк: заметки содержат описания, рассуждения и рабочий контекст. Этот текст генерируется детерминированно, чтобы повторные прогоны использовали одинаковую структуру и нагрузку. Внутри абзаца встречаются Unicode, пунктуация и слова разной длины.\n\n`,
  ];
  const sections = [
    `# Benchmark ${seed}\n\n#bench/performance [[Синтетическая ссылка ${seed}]]\n\n- [ ] Проверить список ${seed}\n- [x] Сохранить текст ${seed}\n\n> Цитата для проверки Live Preview.\n\n\`\`\`ts\nconst benchmarkSeed = ${seed};\n\`\`\`\n\nТекст с **жирным**, *курсивом*, ~~зачёркиванием~~ и [ссылкой](https://example.test).\n\n`,
  ];
  let length = sections[0]?.length ?? 0;
  let section = 0;
  while (length < largeNoteCharacterCount) {
    const block = blocks[Math.floor(random() * blocks.length)];
    if (block === undefined) {
      throw new Error('The large-note benchmark block is missing.');
    }
    const heading = `## Раздел ${section.toString().padStart(5, '0')}\n\n`;
    const selected = `${heading}${block}`;
    sections.push(selected);
    length += selected.length;
    section += 1;
  }

  return sections.join('').slice(0, largeNoteCharacterCount);
}
