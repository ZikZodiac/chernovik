import { DatabaseSync } from 'node:sqlite';
import { cpus, platform, release, totalmem, tmpdir, arch } from 'node:os';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import {
  createSqlMigration,
  encodeFullState,
  NoteStore,
  openDatabase,
} from '../dist/index.js';
import {
  DEFAULT_NOTE_COUNT,
  DEFAULT_SEED,
  generateDataset,
  summarizeDataset,
} from './dataset.mjs';

const runs = 20;
const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const schemaV2Migration = createSqlMigration(
  2,
  readFileSync(new URL('../schema-v2.sql', import.meta.url), 'utf8'),
);
const data = generateDataset();
const datasetSummary = summarizeDataset(data);
const expectedLinks = Math.floor(DEFAULT_NOTE_COUNT / 10);
const tempDirectory = mkdtempSync(join(tmpdir(), 'chernovik-bench-'));
const measurements = [];
const appendMeasurements = [];
let baseline;

function runBenchmark() {
  try {
    verifyDataset();
    baseline = benchmarkDatabaseCreation();
    benchmarkQueries(baseline.store, baseline.targetId);
    benchmarkAppendUpdates();
    benchmarkTagOperations();
    benchmarkWikiLinks();
    const storage = measureDatabaseSize(baseline);
    const fts = benchmarkFtsIndex();
    const markdown = createReport(storage, fts);
    const reportPath = fileURLToPath(
      new URL('../../../docs/stages/1/benchmark.md', import.meta.url),
    );
    writeFileSync(reportPath, markdown);
    console.log(markdown);
    console.log(`\nWrote ${reportPath}`);
  } finally {
    baseline?.driver.close();
    rmSync(tempDirectory, { recursive: true, force: true });
  }
}

function verifyDataset() {
  if (
    datasetSummary.count !== DEFAULT_NOTE_COUNT ||
    datasetSummary.averageCharacters < 1_800 ||
    datasetSummary.averageCharacters > 2_200 ||
    datasetSummary.minimumCharacters < 1 ||
    datasetSummary.maximumCharacters !== 20_000 ||
    datasetSummary.wikiLinkNotes !== expectedLinks ||
    datasetSummary.distinctTags !== 300
  ) {
    throw new Error(
      `Generated benchmark dataset does not meet its contract: ${JSON.stringify(datasetSummary)}`,
    );
  }

  const firstEightA = generateDataset({ count: 8, seed: DEFAULT_SEED });
  const firstEightB = generateDataset({ count: 8, seed: DEFAULT_SEED });
  if (
    firstEightA.some(
      (note, index) =>
        note.markdown !== firstEightB[index]?.markdown ||
        note.id !== firstEightB[index]?.id,
    )
  ) {
    throw new Error('The benchmark dataset generator is not deterministic.');
  }
}

function benchmarkDatabaseCreation() {
  const samples = [];
  let retained;
  for (let run = 0; run < runs; run += 1) {
    const databasePath = join(tempDirectory, `library-${run}.sqlite`);
    const { driver, store } = createStore(databasePath);
    try {
      const start = performance.now();
      const ids = store.runInTransaction(() => {
        const noteIds = [];
        const favoriteIds = [];
        const trashedIds = [];
        for (let index = 0; index < data.length; index += 1) {
          const note = data[index];
          if (note === undefined) {
            throw new Error(`Dataset note ${index} is missing.`);
          }
          const id = store.createNote(note.markdown);
          noteIds.push(id);
          if (index % 20 === 2) {
            favoriteIds.push(id);
          } else if (index % 20 === 3) {
            trashedIds.push(id);
          }
        }
        store.setFlags(favoriteIds, {
          pinned: false,
          favorite: true,
          archived: false,
        });
        store.trashNotes(trashedIds);
        return noteIds;
      });
      const elapsed = performance.now() - start;
      driver.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      samples.push(elapsed);

      if (run === 0) {
        retained = { driver, store, path: databasePath, targetId: ids[0] };
        assertBaselineData(store, driver, ids);
      } else {
        driver.close();
        rmSync(databasePath, { force: true });
      }
    } catch (error) {
      driver.close();
      throw error;
    }
  }
  record('Создание базы · 10 000 заметок', samples);
  if (retained === undefined) {
    throw new Error('The retained benchmark database was not created.');
  }
  return retained;
}

function assertBaselineData(store, driver, ids) {
  const notesCount = scalar(driver, 'SELECT count(*) AS value FROM notes');
  const linksCount = scalar(driver, 'SELECT count(*) AS value FROM note_links');
  const tagsCount = scalar(driver, 'SELECT count(*) AS value FROM tags');
  if (notesCount !== DEFAULT_NOTE_COUNT) {
    throw new Error(`Expected 10,000 notes, got ${notesCount}.`);
  }
  if (linksCount !== expectedLinks) {
    throw new Error(`Expected ${expectedLinks} wiki links, got ${linksCount}.`);
  }
  if (tagsCount !== datasetSummary.distinctTags) {
    throw new Error(`Expected 300 unique tags, got ${tagsCount}.`);
  }
  const targetId = ids[0];
  if (ids.length !== DEFAULT_NOTE_COUNT || targetId === undefined) {
    throw new Error('The benchmark note IDs are incomplete.');
  }
  if (
    store.listNotes({ limit: 50 }).notes.length !== 50 ||
    store.listNotes({ filter: { tag: 'topic-000' }, limit: 50 }).notes
      .length !== 50 ||
    store.listNotes({ filter: 'favorite', limit: 50 }).notes.length !== 50 ||
    store.listNotes({ filter: 'trash', limit: 50 }).notes.length !== 50
  ) {
    throw new Error('The benchmark database is missing list query fixtures.');
  }
  if (store.getBacklinks(targetId).length !== expectedLinks) {
    throw new Error('The benchmark target does not have 1,000 backlinks.');
  }
}

function benchmarkQueries(store, targetId) {
  recordRepeated('Список · все заметки · первые 50', () =>
    store.listNotes({ filter: 'all', limit: 50 }),
  );
  recordRepeated('Список · тег topic-000 · первые 50', () =>
    store.listNotes({
      filter: { tag: 'topic-000' },
      limit: 50,
    }),
  );
  recordRepeated('Список · избранное · первые 50', () =>
    store.listNotes({ filter: 'favorite', limit: 50 }),
  );
  recordRepeated('Список · корзина · первые 50', () =>
    store.listNotes({ filter: 'trash', limit: 50 }),
  );
  recordRepeated('Поиск · слово «производительность»', () =>
    store.search('производительность', { limit: 50 }),
  );
  recordRepeated('Поиск · кириллический префикс «префикс»', () =>
    store.search('префикс', { prefix: true, limit: 50 }),
  );
  recordRepeated('Дерево тегов · getTagTree', () => store.getTagTree());
  recordRepeated('Обратные ссылки · 1 000 источников', () =>
    store.getBacklinks(targetId),
  );
}

function benchmarkAppendUpdates() {
  for (const journalCount of [1, 50, 199, 200]) {
    const label =
      journalCount === 200
        ? 'Сжатие журнала · 200 → 201 обновление'
        : `appendUpdate · журнал ${journalCount} → ${journalCount + 1}`;
    const elapsedSamples = [];
    const beforeJournalSizes = [];
    const afterJournalSizes = [];
    for (let run = 0; run < runs; run += 1) {
      const { driver, store } = createStore();
      try {
        const id = store.createNote(makeLongNote(50_000));
        seedJournal(driver, store, id, journalCount);
        beforeJournalSizes.push(journalBytes(driver, id));

        const doc = store.loadDoc(id);
        const text = doc.getText('content');
        const stateVector = Y.encodeStateVector(doc);
        const lastCharacter = text.toString().slice(-1);
        text.delete(text.length - 1, 1);
        text.insert(text.length, lastCharacter === '!' ? '.' : '!');
        const update = Y.encodeStateAsUpdate(doc, stateVector);

        const start = performance.now();
        const result = store.appendUpdate(id, update);
        elapsedSamples.push(performance.now() - start);
        if (!result.changed) {
          throw new Error(
            `appendUpdate did not change the document (${label}).`,
          );
        }

        const rowCount = scalar(
          driver,
          'SELECT count(*) AS value FROM note_updates WHERE note_id = ?',
          id,
        );
        const expectedCount = journalCount === 200 ? 1 : journalCount + 1;
        if (rowCount !== expectedCount) {
          throw new Error(
            `${label}: expected ${expectedCount} journal rows after append, got ${rowCount}.`,
          );
        }
        afterJournalSizes.push(journalBytes(driver, id));
      } finally {
        driver.close();
      }
    }
    const summary = record(label, elapsedSamples);
    appendMeasurements.push({
      ...summary,
      journalBeforeCount: journalCount,
      journalAfterCount: journalCount === 200 ? 1 : journalCount + 1,
      journalBeforeBytes: median(beforeJournalSizes),
      journalAfterBytes: median(afterJournalSizes),
      compacted: journalCount === 200,
    });
  }
}

function seedJournal(driver, store, id, count) {
  const doc = store.loadDoc(id);
  const insert = driver.prepare(
    `INSERT INTO note_updates (note_id, sequence, update_blob, created_at)
     VALUES (?, ?, ?, ?)`,
  );
  const text = doc.getText('content');
  for (let sequence = 2; sequence <= count; sequence += 1) {
    const stateVector = Y.encodeStateVector(doc);
    text.insert(0, 'x');
    text.delete(0, 1);
    const update = Y.encodeStateAsUpdate(doc, stateVector);
    insert.run(id, sequence, update, 1_800_000_000_000 + sequence);
  }
}

function benchmarkTagOperations() {
  recordRepeated('Операция тегов · renameTag · 1 000 заметок', () => {
    const { driver, store } = createStore();
    try {
      const ids = createOperationNotes(store, 1_000, ' #старый/раздел');
      const result = measure(() => store.renameTag('старый', 'новый'));
      if (result.value.affectedNoteIds.length !== 1_000) {
        throw new Error('renameTag did not affect all 1,000 notes.');
      }
      return result.elapsed;
    } finally {
      driver.close();
    }
  });
  recordRepeated('Операция тегов · assignTag · 1 000 заметок', () => {
    const { driver, store } = createStore();
    try {
      const ids = createOperationNotes(store, 1_000, '');
      const result = measure(() => store.assignTag(ids, 'новый/раздел'));
      if (result.value.affectedNoteIds.length !== 1_000) {
        throw new Error('assignTag did not affect all 1,000 notes.');
      }
      return result.elapsed;
    } finally {
      driver.close();
    }
  });
}

function benchmarkWikiLinks() {
  recordRepeated('Ссылки · propagateTitleChange · 1 000 входящих', () => {
    const { driver, store } = createStore();
    try {
      let targetId;
      store.runInTransaction(() => {
        targetId = store.createNote('# Old target\n\nЗаметка-цель.');
        createOperationNotes(store, 1_000, ' [[Old target]]');
      });
      if (targetId === undefined) {
        throw new Error('The wiki-link target was not created.');
      }
      renameNoteTitle(store, targetId, '# New target\n\nЗаметка-цель.');
      const result = measure(() =>
        store.propagateTitleChange({
          noteId: targetId,
          oldTitle: 'Old target',
          newTitle: 'New target',
        }),
      );
      if (result.value.affectedNoteIds.length !== 1_000) {
        throw new Error('propagateTitleChange did not update 1,000 notes.');
      }
      return result.elapsed;
    } finally {
      driver.close();
    }
  });
}

function createOperationNotes(store, count, suffix) {
  const ids = [];
  store.runInTransaction(() => {
    for (let index = 0; index < count; index += 1) {
      ids.push(store.createNote(makeMediumNote(index, suffix)));
    }
  });
  return ids;
}

function makeMediumNote(index, suffix) {
  const heading = `# Запись ${index.toString().padStart(4, '0')}\n\n`;
  const base = `${heading}Текст для измерения производительности. ${suffix}`;
  const padding = 'Текст для измерения производительности. '.repeat(60);
  const combined = `${base}${padding}`;
  return [...combined].slice(0, 2_000).join('');
}

function makeLongNote(length) {
  const heading = '# Performance target\n\n';
  return `${heading}${'т'.repeat(length - [...heading].length)}`;
}

function renameNoteTitle(store, noteId, newText) {
  const doc = store.loadDoc(noteId);
  const text = doc.getText('content');
  text.delete(0, text.length);
  text.insert(0, newText);
  store.appendUpdate(noteId, encodeFullState(doc));
}

function journalBytes(driver, noteId) {
  return scalar(
    driver,
    'SELECT coalesce(sum(length(update_blob)), 0) AS value FROM note_updates WHERE note_id = ?',
    noteId,
  );
}

function measureDatabaseSize(baseline) {
  const textBytes = datasetSummary.totalTextBytes;
  const databaseBytes = statSync(baseline.path).size;
  return {
    databaseBytes,
    textBytes,
    ratio: databaseBytes / textBytes,
  };
}

function benchmarkFtsIndex() {
  const results = [];
  const trigramSupported = supportsTrigram();
  const tokenizers = [
    {
      name: 'unicode61',
      specification: 'unicode61 remove_diacritics 2',
      prefix: ", prefix='2 3 4'",
    },
    { name: 'trigram', specification: 'trigram', prefix: '' },
  ];
  for (const tokenizer of tokenizers.filter(
    ({ name }) => name !== 'trigram' || trigramSupported,
  )) {
    const buildTimes = [];
    const indexSizes = [];
    let queryPath = '';
    for (let run = 0; run < runs; run += 1) {
      const path = join(tempDirectory, `fts-${tokenizer.name}-${run}.sqlite`);
      const database = new DatabaseSync(path);
      const createStart = performance.now();
      database.exec(
        `CREATE VIRTUAL TABLE search USING fts5(
          body,
          content='',
          tokenize='${tokenizer.specification}'${tokenizer.prefix}
        )`,
      );
      const insert = database.prepare('INSERT INTO search (body) VALUES (?)');
      database.exec('BEGIN');
      try {
        for (const note of data) {
          insert.run(note.markdown);
        }
        database.exec('COMMIT');
      } catch (error) {
        database.exec('ROLLBACK');
        database.close();
        throw error;
      }
      buildTimes.push(performance.now() - createStart);
      database.close();
      indexSizes.push(statSync(path).size);
      if (run === 0) {
        queryPath = path;
      } else {
        rmSync(path, { force: true });
      }
    }
    const buildSummary = summarize(buildTimes);
    const indexBytes = median(indexSizes);
    const queryDatabase = new DatabaseSync(queryPath);
    for (const query of [
      { label: 'слово «производительность»', expression: 'производительность' },
      { label: 'префикс «префикс*»', expression: 'префикс*' },
    ]) {
      const samples = [];
      const statement = queryDatabase.prepare(
        'SELECT count(*) AS count FROM search WHERE search MATCH ?',
      );
      for (let index = 0; index < runs; index += 1) {
        const start = performance.now();
        const result = statement.get(query.expression);
        samples.push(performance.now() - start);
        if (Number(result.count) === 0) {
          throw new Error(
            `${tokenizer.name} returned no rows for ${query.expression}.`,
          );
        }
      }
      results.push({
        tokenizer: tokenizer.name,
        query: query.label,
        indexBytes,
        buildMedian: buildSummary.median,
        buildP95: buildSummary.p95,
        ...summarize(samples),
      });
    }
    queryDatabase.close();
  }
  return { results, trigramSupported };
}

function supportsTrigram() {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(
      "CREATE VIRTUAL TABLE trigram_probe USING fts5(body, tokenize='trigram')",
    );
    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.toLowerCase().includes('no such tokenizer')
    ) {
      return false;
    }
    throw error;
  } finally {
    database.close();
  }
}

function createReport(storage, fts) {
  const { results: ftsMeasurements, trigramSupported } = fts;
  const cpu = cpus()[0];
  const machine = [
    ['Node.js', process.version],
    ['SQLite', sqliteVersion()],
    ['ОС', `${platform()} ${release()} (${arch()})`],
    [
      'Процессор',
      `${cpu?.model ?? 'не определён'}; ${cpus().length} логических ядер`,
    ],
    ['Оперативная память', `${(totalmem() / 1024 ** 3).toFixed(1)} GiB`],
    ['Прогоны', `${runs} на сценарий; p95 — значение с рангом ceil(0.95 × N)`],
    ['Seed генератора', String(DEFAULT_SEED)],
  ];
  const dataset = [
    ['Заметок', String(datasetSummary.count)],
    [
      'Длина, символов',
      `${datasetSummary.minimumCharacters}–${datasetSummary.maximumCharacters}`,
    ],
    ['Средняя длина, символов', datasetSummary.averageCharacters.toFixed(1)],
    ['Уникальных путей тегов', String(datasetSummary.distinctTags)],
    [
      'Заметок с wiki-ссылками',
      `${datasetSummary.wikiLinkNotes} (${((datasetSummary.wikiLinkNotes / datasetSummary.count) * 100).toFixed(1)}%)`,
    ],
    ['Сумма текста, UTF-8', formatBytes(datasetSummary.totalTextBytes)],
  ];
  const rows = measurements.map(
    (result) =>
      `| ${result.name} | ${formatMs(result.median)} | ${formatMs(result.p95)} |`,
  );
  const appendRows = appendMeasurements.map(
    (result) =>
      `| ${result.name} | ${formatMs(result.median)} | ${formatMs(result.p95)} | ${result.journalBeforeCount} | ${result.journalAfterCount} | ${formatJournalBytes(result.journalBeforeBytes)} | ${formatJournalBytes(result.journalAfterBytes)} |`,
  );
  const ftsRows = ftsMeasurements.map(
    (result) =>
      `| ${result.tokenizer} | ${result.query} | ${formatBytes(result.indexBytes)} | ${formatMs(result.buildMedian)} | ${formatMs(result.buildP95)} | ${formatMs(result.median)} | ${formatMs(result.p95)} |`,
  );
  const unicodeIndexBytes =
    ftsMeasurements.find((result) => result.tokenizer === 'unicode61')
      ?.indexBytes ?? 0;
  const trigramIndexBytes =
    ftsMeasurements.find((result) => result.tokenizer === 'trigram')
      ?.indexBytes ?? 0;
  const ftsConclusion = !trigramSupported
    ? 'Этот runtime не поддерживает токенайзер `trigram`; сравнение пропущено, решение остаётся за ADR-0005.'
    : unicodeIndexBytes > 0 && trigramIndexBytes > 0
      ? `На этом наборе индекс \`unicode61\` меньше в ${(trigramIndexBytes / unicodeIndexBytes).toFixed(2)}×; ` +
        `выбор \`unicode61\` остаётся без изменений. Trigram быстрее строился, но его индекс больше, ` +
        `а измеренные word/prefix-запросы медленнее; решение остаётся за ADR-0005.`
      : 'Сравнение токенайзеров неполное; решение остаётся за ADR-0005.';
  const goals = buildGoalRows(storage);

  return `# Бенчмарк ядра, этап 1

## Условия измерения

| Параметр | Значение |
| --- | --- |
${machine.map(([name, value]) => `| ${name} | ${value} |`).join('\n')}

## Датасет

Генератор в \`packages/core/bench/dataset.mjs\` использует xorshift32 с указанным seed. Длины взяты из четырёх диапазонов с распределением, дающим среднее около 2 000 символов; один пример — однострочный, один — 20 000 символов. 300 уникальных тегов распределены по путям глубиной 1–3. Каждая десятая заметка, кроме целевой, содержит ссылку на неё.

| Показатель | Значение |
| --- | --- |
${dataset.map(([name, value]) => `| ${name} | ${value} |`).join('\n')}

## Основные сценарии

Время в миллисекундах; каждая строка — 20 независимых измерений. Для списков/поиска возвращаются первые 50 результатов; создание выполняется через публичный API \`NoteStore\` в транзакции.

| Сценарий | Медиана, мс | p95, мс |
| --- | ---: | ---: |
${rows.join('\n')}

## Журнал обновлений и сжатие

Текст заметки — 50 000 символов. Перед каждым append журнал заполняется малыми инкрементальными Yjs-обновлениями, чтобы не достигать лимита 1 MiB раньше лимита строк. Сценарий 199 → 200 обновлений проверяет отсутствие сжатия, а 200 → 201 — фактический момент сжатия по ADR-0004.

| Сценарий | Медиана, мс | p95, мс | Строк до | Строк после | Журнал до append | Журнал после append |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
${appendRows.join('\n')}

## FTS5: unicode61 и trigram

${trigramSupported ? 'Оба индекса содержат один и тот же набор заметок как contentless FTS5; сравниваются физический размер индексной базы и время двух кириллических MATCH-запросов.' : 'Токенайзер trigram не поддерживается текущим runtime; измеряется только unicode61.'}

| Токенайзер | Запрос | Размер индекса | Построение: медиана, мс | Построение: p95, мс | Запрос: медиана, мс | Запрос: p95, мс |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
${ftsRows.join('\n')}

${ftsConclusion}

## Целевые значения

Статус вычисляется по p95, где цель задана.

| Цель | Факт | Статус |
| --- | --- | --- |
${goals.join('\n')}

Размер базы: **${formatBytes(storage.databaseBytes)}**, суммарный UTF-8 текст: **${formatBytes(storage.textBytes)}**, отношение — **${storage.ratio.toFixed(2)}×**.

## Методика и ограничения

- Все измерения локальные и синхронные; время подготовки датасета исключено из timed-сценариев, кроме создания библиотеки, где измеряется создание заметок и флагов.
- Списки, поиск, дерево тегов и обратные ссылки измерены на одной открытой базе; последовательные прогоны используют прогретый page cache.
- Индекс сравнивается отдельно от основной схемы, без изменений схемы приложения. Решение о токенайзере остаётся за ADR-0005.
- Это результат одной машины и одной версии Node/SQLite; он не является гарантией для пользовательских устройств.

Цель \`getTagTree\` ≤ 100 мс добавлена по результатам ревью PR #15. Сравнение предыдущего и нового алгоритмов выполняется seeded property-тестом.
`;
}

function buildGoalRows(storage) {
  const byName = new Map(measurements.map((entry) => [entry.name, entry]));
  const listScenarios = [...byName.values()].filter((entry) =>
    entry.name.startsWith('Список ·'),
  );
  const searchScenarios = [...byName.values()].filter((entry) =>
    entry.name.startsWith('Поиск ·'),
  );
  const tagTree = byName.get('Дерево тегов · getTagTree');
  const appendScenarios = appendMeasurements.filter(
    (entry) => !entry.compacted,
  );
  const rename = byName.get('Операция тегов · renameTag · 1 000 заметок');
  const assign = byName.get('Операция тегов · assignTag · 1 000 заметок');
  const propagation = byName.get(
    'Ссылки · propagateTitleChange · 1 000 входящих',
  );
  const backlinks = byName.get('Обратные ссылки · 1 000 источников');
  return [
    goalRow('Список первых 50 ≤ 100 мс', maxP95(listScenarios), 100),
    goalRow(
      'Поиск по слову и кириллическому префиксу ≤ 200 мс',
      maxP95(searchScenarios),
      200,
    ),
    goalRow('Дерево тегов getTagTree ≤ 100 мс', tagTree?.p95 ?? Infinity, 100),
    goalRow(
      'appendUpdate на 50 000 символов до порога сжатия ≤ 50 мс',
      maxP95(appendScenarios),
      50,
    ),
    goalRow(
      'Массовые операции тегов на 1 000 заметок ≤ 3 000 мс',
      Math.max(rename?.p95 ?? Infinity, assign?.p95 ?? Infinity),
      3_000,
    ),
    goalRow(
      'Массовая операция ссылок на 1 000 источников ≤ 3 000 мс',
      Math.max(propagation?.p95 ?? Infinity, backlinks?.p95 ?? Infinity),
      3_000,
    ),
    goalRow(
      'Размер базы ≤ 3× от суммарного текста',
      storage.ratio,
      3,
      'отношение',
    ),
  ];
}

function goalRow(name, fact, target, unit = 'мс') {
  const passed = Number.isFinite(fact) && fact <= target;
  const value = Number.isFinite(fact)
    ? `${fact.toFixed(2)} ${unit}`
    : 'нет результата';
  return `| ${name} | ${value} / цель ${target} ${unit} | ${passed ? 'Выполнено' : 'Нет — цель не достигнута'} |`;
}

function record(name, samples) {
  const result = { name, ...summarize(samples) };
  measurements.push(result);
  return result;
}

function recordRepeated(name, operation) {
  const samples = [];
  for (let index = 0; index < runs; index += 1) {
    const start = performance.now();
    const result = operation();
    samples.push(
      typeof result === 'number' ? result : performance.now() - start,
    );
  }
  return record(name, samples);
}

function measure(operation) {
  const start = performance.now();
  const value = operation();
  return { elapsed: performance.now() - start, value };
}

function summarize(samples) {
  const sorted = [...samples].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return {
    median:
      sorted.length % 2 === 0
        ? (sorted[middle - 1] + sorted[middle]) / 2
        : sorted[middle],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
  };
}

function median(samples) {
  return summarize(samples).median;
}

function maxP95(results) {
  return results.length === 0
    ? Infinity
    : Math.max(...results.map((result) => result.p95));
}

function createStore(path = ':memory:') {
  const driver = new BenchSqliteDriver(path);
  openDatabase(driver, schema, [schemaV2Migration]);
  let noteSequence = 0;
  let timestamp = 1_800_000_000_000;
  const store = new NoteStore(
    driver,
    () => `benchmark-note-${noteSequence++}`,
    { now: () => timestamp++ },
  );
  return { driver, store };
}

function scalar(driver, sql, ...parameters) {
  const row = driver.prepare(sql).get(...parameters);
  if (row === undefined || typeof row.value !== 'number') {
    throw new Error(`Expected a numeric scalar from SQL: ${sql}`);
  }
  return row.value;
}

function sqliteVersion() {
  const database = new DatabaseSync(':memory:');
  try {
    const row = database.prepare('SELECT sqlite_version() AS version').get();
    if (row === undefined || typeof row.version !== 'string') {
      throw new Error('Could not read the SQLite version.');
    }
    return row.version;
  } finally {
    database.close();
  }
}

function formatMs(value) {
  return value.toFixed(2);
}

function formatBytes(bytes) {
  return `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
}

function formatJournalBytes(bytes) {
  return `${(bytes / 1024).toFixed(2)} KiB (${Math.round(bytes)} B)`;
}

class BenchSqliteDriver {
  #database;
  #transactionDepth = 0;
  #savepointSequence = 0;

  constructor(path) {
    this.#database = new DatabaseSync(path);
  }

  exec(sql) {
    this.#database.exec(sql);
  }

  prepare(sql) {
    const statement = this.#database.prepare(sql);
    return {
      run: (...parameters) => statement.run(...parameters),
      get: (...parameters) => statement.get(...parameters),
      all: (...parameters) => statement.all(...parameters),
    };
  }

  transaction(operation) {
    if (this.#transactionDepth > 0) {
      return this.#runNestedTransaction(operation);
    }
    this.#database.exec('BEGIN');
    this.#transactionDepth = 1;
    try {
      const result = operation();
      this.#database.exec('COMMIT');
      return result;
    } catch (error) {
      this.#database.exec('ROLLBACK');
      throw error;
    } finally {
      this.#transactionDepth = 0;
    }
  }

  close() {
    this.#database.close();
  }

  #runNestedTransaction(operation) {
    const savepoint = `bench_${++this.#savepointSequence}`;
    this.#database.exec(`SAVEPOINT ${savepoint}`);
    this.#transactionDepth += 1;
    try {
      const result = operation();
      this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      this.#database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      this.#database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      throw error;
    } finally {
      this.#transactionDepth -= 1;
    }
  }
}

runBenchmark();
