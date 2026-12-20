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

Хост читает `schema.sql` и передаёт SQL вместе с драйвером в
`openDatabase(driver, schemaSql)`. Инициализация включает WAL, foreign keys и
`synchronous=NORMAL`, затем применяет схему версии 1 через
`splitSchemaStatements`. Миграция выполняется вперёд и транзакционно; база с
`user_version` выше последней поддерживаемой версии отклоняется. Для будущих
версий функция принимает третий аргумент — упорядочиваемый список миграций.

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

`listNotes` использует курсорную пагинацию; по умолчанию сортирует по
`updated_at` по убыванию, с закреплёнными заметками сверху. Фильтр `all`
исключает архив и корзину. Фильтры `favorite`, `archive`, `trash` и `{ tag }`
доступны отдельно; тег выбирается вместе с потомками. Отдельного фильтра
«недавние» нет: это `filter: 'all'` с `sort: 'updated'`. Счётчики в `getTagTree`
считают заметки тега и потомков среди активных заметок, исключая архив и
корзину.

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

После сборки `@chernovik/core` бенчмарк 10 000 заметок запускается командой
`node packages/core/bench/tag-operations.mjs`.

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

Node-адаптер `node:sqlite` находится только в `test/support/` и не входит в
публичный API. Приложения должны предоставлять собственные адаптеры SQLite.

## Markdown

Для редактора доступны `markdownParser`, расширения `tagExtension` (TagExtension) и `wikiLinkExtension` (WikiLinkExtension), функция `isProtected(node)` и имена узлов: `TAG_NODE_NAME`, `TAG_MARK_NODE_NAME`, `WIKI_LINK_NODE_NAME`, `WIKI_LINK_MARK_NODE_NAME`, `WIKI_LINK_TARGET_NODE_NAME`, `INVALID_WIKI_LINK_NODE_NAME`. `InvalidWikiLink` остаётся видимым исходным текстом и не считается ссылкой.

Редактор обязан подключать те же `tagExtension` и `wikiLinkExtension`, что и `markdownParser` ядра: только так дерево Lezer, границы защищённых узлов и распознавание тегов и wiki-ссылок будут совпадать с результатами `extractMetadata`.
