# @chernovik/core

## SQLite и хранилище заметок

Ядро предоставляет `SqlDriver` без привязки к Node, DOM или конкретному
SQLite-модулю. Драйвер выполняет синхронные запросы и поддерживает вложенные
транзакции. Внешний `transaction` использует `BEGIN`/`COMMIT`/`ROLLBACK`,
вложенный — `SAVEPOINT`/`RELEASE`/`ROLLBACK TO`; сбой вложенного вызова
откатывает только его уровень и пробрасывает исключение вызывающему коду:

```ts
interface SqlDriver {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...parameters: readonly unknown[]): {
      changes: number | bigint;
      lastInsertRowid: number | bigint;
    };
    get<Row extends object = Record<string, unknown>>(
      ...parameters: readonly unknown[]
    ): Row | undefined;
    all<Row extends object = Record<string, unknown>>(
      ...parameters: readonly unknown[]
    ): Row[];
  };
  transaction<Result>(operation: () => Result): Result;
  close(): void;
}
```

Хост читает `schema.sql` и SQL-файлы миграций, затем передаёт их вместе с
драйвером в `openDatabase(driver, schemaSql, migrations)`. Инициализация
включает WAL, foreign keys и `synchronous=NORMAL`, затем применяет схему
версии 1 и последовательные транзакционные миграции. `schema-v2.sql` добавляет
`open_task_count` и индекс фильтра задач; SQL остаётся отдельным переносимым
файлом с разделителями `--#`. `createSqlMigration(version, sql)` создаёт
миграцию, исполняющую его инструкции. База с `user_version` выше последней
поддерживаемой версии отклоняется; `LATEST_SCHEMA_VERSION` равен 2.

Создайте `NoteStore`, передав ему драйвер, отдельный экземпляр генератора
`createNoteIdGenerator` и `Clock`. Идентификаторы и время не берутся из
глобального состояния. Хранилище поддерживает создание/загрузку Yjs-заметок,
транзакционную запись обновлений и сжатие журнала, флаги, корзину, выборки,
FTS5-поиск и дерево тегов. `appendUpdate` обновляет журнал, метаданные, теги,
ссылки и поисковый индекс в одной транзакции; повторное применение уже
сохранённого состояния не добавляет строк в журнал.

```ts
const createId = createNoteIdGenerator({ clock, random });
const notes = new NoteStore(driver, createId, clock);
const id = notes.createNote('# Черновик');
const page = notes.listNotes({ filter: 'all', sort: 'updated' });
```

Для профилирования массовых операций можно передать четвёртый аргумент
`measureTagOperationPhase`: он получает имя фазы и функцию её выполнения.
Обёртка должна выполнить эту функцию один раз и вернуть результат; обычным
потребителям этот аргумент не нужен.

`listNotes` использует курсорную пагинацию; по умолчанию сортирует по
`updated_at` по убыванию, с закреплёнными заметками сверху. Фильтры включают
`all`, `untagged`, `tasks`, `pinned`, `archive`, `trash`, `favorite`, `{ tag }`
и `{ activeBetween: { from, to } }`; их точная семантика описана в
`docs/contracts/navigation-filters.md`. Поиск принимает те же фильтры.
`getNavigationCounts({ today: { from, to } })` возвращает счётчики навигации
одним запросом. Флаг `derivedMetadataPending` обозначает ещё не завершённый
пересчёт старых заметок v1; `backfillDerivedMetadata({ batchSize })` выполняет
одну возобновляемую транзакционную пачку, не меняя `updated_at` и журнал Yjs.

FTS5-запросы экранируются ядром; для префиксного поиска используйте
`search(text, { prefix: true })`. Результат включает сниппет с границами
совпадения, обозначенными символами U+0002 и U+0003.

`NoteStore.runInTransaction(fn)` группирует все синхронные вызовы хранилища
внутри `fn` в одну транзакцию; отдельные методы хранилища используют вложенные
savepoint-уровни. `NoteStore` синхронный. Асинхронная обёртка размещается на
границе IPC, а не внутри ядра.

Массовые операции `assignTag`, `renameTag`, `moveTag` и `deleteTag` атомарны
для всего набора заметок и используют диапазоны тегов из `extractMetadata`.
Они включают архив и корзину; назначение обновляет `updated_at`, остальные
операции его сохраняют. `findNoteIdsByTag` выполняет чтение без изменения
состояния, а `planTagOperation(store, operation)` возвращает затронутые заметки,
число текстовых правок и причины пропуска, не записывая изменений. Невозможное
назначение перечисляется как `NOT_ADDABLE`; неверные имена и циклические пути
отклоняются `TagOperationError` с кодами `INVALID_TAG_NAME` и `TAG_CYCLE`.
`store.previewTagOperation(operation)` использует тот же план и возвращает
количество затронутых и пропущенных заметок, наличие целевой коллизии и число
вложенных тегов при удалении. Предпросмотр не записывает SQLite или Yjs.
`moveTag(from, null)` переносит тег в корень, сохраняя сегменты его потомков.

`resolveLink(targetKey)` выбирает заметку с таким `title_key`, исключая
корзину; при совпадении нескольких заголовков сортирует по `created_at`, затем
по `id`, и отмечает `ambiguous`. `resolveLinks(noteId)` возвращает разрешение
для каждого вхождения ссылки. `getUnresolvedLinks()` перечисляет пары
«заметка — ключ цели», для которых нет разрешённого заголовка.

`getBacklinks(noteId)` возвращает по одной записи на каждое вхождение ссылки,
включая архивные и находящиеся в корзине заметки. В `context` находятся
очищенный от Markdown фрагмент с максимум 80 Unicode code points по обе стороны
ссылки; поля `isArchived` и `trashedAt` различают состояние заметки.

Для распространения переименования сначала меняют заголовок обычным
`appendUpdate`, затем явно вызывают `planPropagateTitleChange` и
`propagateTitleChange`. План сообщает количество затронутых заметок и ссылок.
Распространение атомарно, сохраняет `updated_at` и выдаёт `warning: 'ambiguous'`
при конфликте заголовков или `warning: 'invalid_target'`, если новый заголовок
не может быть целью ссылки по правилам парсера. Обычный `appendUpdate` ссылки
не переписывает.
Бенчмарк 1 000 ссылок запускается после сборки командой
`node packages/core/bench/wiki-links.mjs`.

Полный воспроизводимый бенчмарк этапа 1 запускается из корня командой
`pnpm --filter @chernovik/core bench`. Он генерирует 10 000 заметок с
фиксированным seed, выполняет 20 прогонов сценариев и записывает таблицы,
медианы, p95 и сведения о машине в `docs/stages/1/benchmark.md`. В скриптах
`bench/tag-operations.mjs` и `bench/wiki-links.mjs` оставлены короткие
целенаправленные проверки отдельных массовых операций.

Замер переиндексации заголовков запускается командой
`pnpm --filter @chernovik/core bench:title-metadata`. Он создаёт отдельную
временную `userData` с 10 000 синтетических заметок, включает заметку на
130 000 символов и проверяет восстановление курсора после повторного открытия
БД. Цель — 15 секунд; предел ошибки — 30 секунд.

Node-адаптер `node:sqlite` находится только в `test/support/` и не входит в
публичный API. Приложения должны предоставлять собственные адаптеры SQLite.

## Импорт и экспорт Markdown

Ядро экспортирует асинхронные `exportNote`, `exportAll` и `importFiles`.
Операции принимают `FileSystemPort`: адаптер файловой системы предоставляет
чтение и запись байтов, список имён в каталоге, `stat` с `mtime`, создание
каталога и, при поддержке, переименование и удаление файлов. Node-адаптер для
тестов расположен в `test/support/` и не входит в публичный API приложения.

Экспорт записывает UTF-8 исходный текст заметки без преобразования Markdown.
Имя файла формируется из заголовка; запрещённые символы заменяются на `_`,
зарезервированные Windows-имена получают префикс `_`, а совпадения без учёта
регистра — суффикс ` (2)`, ` (3)` и далее. Заголовок без допустимых символов
становится `Без названия`. Архив экспортируется; корзина исключена, если не
передать `{ includeTrashed: true }`.
Имя до расширения ограничено 120 Unicode code points. Если порт поддерживает
переименование и удаление файлов, экспорт пишет во временный файл и
переименовывает его; иначе используется прямая запись, которая не гарантирует
атомарность при сбое файлового адаптера.

По умолчанию фронтматтер выключен. Опция `{ includeFrontmatter: true }`
добавляет перед исходным текстом блок:

```text
---
title: "Название заметки"
created_at: 1700000000000
updated_at: 1700000000000
---
```

Числа — Unix-время в миллисекундах. При импорте Markdown-файла его содержимое,
включая фронтматтер, считается текстом заметки; фронтматтер автоматически не
разбирается.

Импорт принимает `.md` и `.txt`, декодирует строгий UTF-8, снимает начальный
BOM и заменяет `\r\n` на `\n`, оставляя одиночный `\r` без изменений. Файлы
больше 5 МиБ пропускаются. `{ useFileTimes: true }` задаёт оба времени заметки
по `mtime` файла. Повторный импорт всегда создаёт новую заметку и не изменяет
существующие. Результат содержит `imported` и `skipped`; причины пропуска —
`NOT_UTF8`, `TOO_LARGE`, `UNSUPPORTED_EXTENSION` и `READ_ERROR`.

## Markdown

Для редактора доступны `markdownParser`, расширения `tagExtension` (TagExtension) и `wikiLinkExtension` (WikiLinkExtension), функция `isProtected(node)` и имена узлов: `TAG_NODE_NAME`, `TAG_MARK_NODE_NAME`, `WIKI_LINK_NODE_NAME`, `WIKI_LINK_MARK_NODE_NAME`, `WIKI_LINK_TARGET_NODE_NAME`, `INVALID_WIKI_LINK_NODE_NAME`. `InvalidWikiLink` остаётся видимым исходным текстом и не считается ссылкой.

Редактор обязан подключать те же `tagExtension` и `wikiLinkExtension`, что и `markdownParser` ядра: только так дерево Lezer, границы защищённых узлов и распознавание тегов и wiki-ссылок будут совпадать с результатами `extractMetadata`.

## Публичный API

| Функция / метод                                        | Назначение                                                                            | Пример                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `createNoteIdGenerator(options)`                       | Создаёт изолированный генератор UUIDv7 с внедрёнными часами и источником случайности. | `const createId = createNoteIdGenerator({ clock, random });`                               |
| `createNoteDoc(id, text)`                              | Создаёт Yjs-документ заметки с исходным Markdown.                                     | `const doc = createNoteDoc(id, '# Заголовок');`                                            |
| `applyUpdate(doc, update)`                             | Применяет сохранённое Yjs-обновление к документу.                                     | `applyUpdate(doc, update);`                                                                |
| `docFromUpdates(id, updates)`                          | Восстанавливает документ из упорядоченного журнала.                                   | `const doc = docFromUpdates(id, updates);`                                                 |
| `encodeFullState(doc)`                                 | Кодирует полное состояние документа для журнала обновлений.                           | `store.appendUpdate(id, encodeFullState(doc));`                                            |
| `encodeDiff(doc, stateVector)`                         | Кодирует состояние, отсутствующее у получателя.                                       | `const update = encodeDiff(doc, remoteStateVector);`                                       |
| `getText(doc)`                                         | Возвращает Markdown-текст документа.                                                  | `const markdown = getText(doc);`                                                           |
| `mergeUpdates(updates)`                                | Объединяет Yjs-обновления без восстановления документа.                               | `const merged = mergeUpdates(updates);`                                                    |
| `extractMetadata(markdown)`                            | Извлекает заголовок, теги, ссылки, текст поиска и счётчики.                           | `const metadata = extractMetadata(markdown);`                                              |
| `foldForSearch(text)` / `normalizeKey(text)`           | Нормализует текст поиска и ключи заголовков.                                          | `const query = foldForSearch('Ёлка');`                                                     |
| `normalizeTagOperation(operation)`                     | Нормализует операцию и отклоняет недопустимые циклические пути.                       | `normalizeTagOperation({ type: 'move', from: 'a/b', newParent: 'other' });`                |
| `openDatabase(driver, schemaSql, migrations)`          | Инициализирует схему SQLite и миграции, переданные хостом.                            | `openDatabase(driver, schemaSql, [createSqlMigration(2, migrationSql)]);`                  |
| `splitSchemaStatements(schemaSql)`                     | Разделяет SQL-схему по маркерам `--#`, сохраняя тела триггеров.                       | `const statements = splitSchemaStatements(schemaSql);`                                     |
| `createSqlMigration(version, sql)`                     | Создаёт миграцию, исполняющую разделённые инструкции SQL.                             | `const migration = createSqlMigration(2, migrationSql);`                                   |
| `LATEST_SCHEMA_VERSION`                                | Последняя поддерживаемая версия SQLite-схемы ядра.                                    | `if (version > LATEST_SCHEMA_VERSION) reject();`                                           |
| `new NoteStore(driver, createId, clock)`               | Создаёт синхронное хранилище заметок.                                                 | `const store = new NoteStore(driver, createId, clock);`                                    |
| `store.runInTransaction(fn)`                           | Группирует синхронные операции хранилища в одну транзакцию.                           | `store.runInTransaction(() => store.createNote('# Черновик'));`                            |
| `store.createNote(markdown)`                           | Создаёт заметку и начальное Yjs-обновление атомарно.                                  | `const id = store.createNote('# Черновик');`                                               |
| `store.loadDoc(id)`                                    | Восстанавливает Yjs-документ из журнала.                                              | `const doc = store.loadDoc(id);`                                                           |
| `store.appendUpdate(id, update)`                       | Записывает обновление и производные данные в одной транзакции.                        | `store.appendUpdate(id, encodeFullState(doc));`                                            |
| `store.setFlags(ids, flags)`                           | Атомарно задаёт закрепление, избранное и архив для заметок.                           | `store.setFlags([id], { pinned: true, favorite: false, archived: false });`                |
| `store.trashNotes(ids)` / `store.restoreNotes(ids)`    | Помещает заметки в корзину или восстанавливает их.                                    | `store.trashNotes([id]);`                                                                  |
| `store.listNotes(query)`                               | Возвращает страницу заметок по фильтру и сортировке.                                  | `store.listNotes({ filter: 'favorite', limit: 50 });`                                      |
| `store.getNavigationCounts(options)`                   | Возвращает однопроходные счётчики пунктов навигации и состояние пересчёта.            | `store.getNavigationCounts({ today: { from, to } });`                                      |
| `store.backfillDerivedMetadata(options)`               | Пересчитывает одну атомарную пачку производных метаданных старых заметок.             | `store.backfillDerivedMetadata({ batchSize: 50 });`                                        |
| `store.search(text, options)`                          | Ищет по FTS5; `{ prefix: true }` включает поиск по префиксу.                          | `store.search('преф', { prefix: true, limit: 50 });`                                       |
| `store.getTagTree()`                                   | Возвращает иерархию тегов со счётчиками активных заметок.                             | `const tags = store.getTagTree();`                                                         |
| `store.assignTag(ids, tag)`                            | Атомарно назначает тег списку заметок.                                                | `store.assignTag([id], 'проект/работа');`                                                  |
| `store.renameTag(from, to)`                            | Атомарно переименовывает тег и его потомков.                                          | `store.renameTag('проект', 'архив');`                                                      |
| `store.moveTag(from, parent)` / `store.deleteTag(tag)` | Перемещает или удаляет тег и связанные текстовые маркеры.                             | `store.moveTag('проект/дом', 'личное');`                                                   |
| `store.previewTagOperation(operation)`                 | Возвращает количество изменений, пропусков, коллизий и потомков без записи.           | `store.previewTagOperation({ type: 'delete', tag: 'проект' });`                            |
| `store.findNoteIdsByTag(tag, options)`                 | Находит заметки по тегу с выбором потомков.                                           | `store.findNoteIdsByTag('проект', { includeDescendants: true });`                          |
| `store.resolveLink(target)` / `store.resolveLinks(id)` | Разрешает wiki-ссылку на заметку или все ссылки заметки.                              | `const target = store.resolveLink('план');`                                                |
| `store.getUnresolvedLinks()`                           | Перечисляет ссылки без существующей цели.                                             | `const missing = store.getUnresolvedLinks();`                                              |
| `store.getBacklinks(id)`                               | Возвращает все входящие ссылки с контекстом.                                          | `const links = store.getBacklinks(id);`                                                    |
| `store.planPropagateTitleChange(input)`                | Проверяет число ссылок и возможные конфликты без записи.                              | `store.planPropagateTitleChange(input);`                                                   |
| `store.propagateTitleChange(input)`                    | Атомарно обновляет ссылки после переименования заметки.                               | `store.propagateTitleChange({ noteId: id, oldTitle: 'Старое', newTitle: 'Новое' });`       |
| `planTagOperation(store, operation)`                   | Планирует массовую операцию с тегом без записи изменений.                             | `planTagOperation(store, { type: 'rename', from: 'a', to: 'b' });`                         |
| `editNoteText(store, id, createEdits, options)`        | Применяет рассчитанные текстовые диапазоны в Yjs и сохраняет обновление.              | `editNoteText(store, id, (text) => [{ from: 0, to: 0, insert: '# ' }], { touch: false });` |
| `exportNote(store, id, port, directory)`               | Экспортирует Markdown одной заметки через файловый порт.                              | `await exportNote(store, id, files, '/notes');`                                            |
| `exportAll(store, port, directory)`                    | Экспортирует набор заметок через файловый порт.                                       | `await exportAll(store, files, '/notes');`                                                 |
| `importFiles(store, port, paths)`                      | Импортирует Markdown/TXT с проверкой UTF-8 и размера.                                 | `const result = await importFiles(store, files, ['/inbox/a.md']);`                         |

`NoteStore` и операции импорта/экспорта не привязаны к Node API. Хост
предоставляет `SqlDriver` и `FileSystemPort`; тестовые адаптеры не входят в
публичный API.
