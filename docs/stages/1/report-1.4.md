# Отчёт: 1.4 — SQLite-слой и `NoteStore`

## Итог

Статус: частично. Реализованы миграции, `NoteStore`, публичный API и документация; все TypeScript-проверки и SQLite compatibility check прошли. Android build/test и, следовательно, полный CI-гейт локально не выполнены: Android SDK отсутствует.

## Что сделано

1. **Миграции:** `openDatabase` включает `foreign_keys`, WAL и `synchronous=NORMAL`, применяет схему v1 через `splitSchemaStatements` в транзакции, принимает будущие последовательные миграции и отклоняет базу с более высоким `user_version`. Добавлены тесты пустой базы, повторного открытия, более новой базы и fixture для миграции v2.
2. **Ядро `NoteStore`:** создание и чтение заметок, восстановление Yjs-документа, атомарный `appendUpdate`, пересчёт `NoteMetadata`, теги, ссылки и FTS-триггеры. Дубликат уже применённого update не меняет журнал или метаданные. Добавлены явное и автоматическое сжатие журнала по порогам ADR-0004; сжатие проверяет state vector, delete set и текст.
3. **Флаги и корзина:** атомарные `setFlags`, `trashNotes`, `restoreNotes`, `deleteNotesPermanently`, `emptyTrash`. Флаги и корзина не меняют `updated_at`; физическое удаление очищает зависимые строки, FTS и осиротевшие теги.
4. **Выборки:** фильтры all/favorite/archive/trash/tag с потомками; сортировка, закрепление сверху и стабильный курсор; FTS5-поиск, префиксы, folding `ё → е`, сниппет с границами совпадений; дерево тегов, цвета и ключи тегов заметки. Согласно уточнению пользователя отдельного фильтра recent нет: это `all + updated`. Счётчики дерева включают потомков и исключают архив и корзину.
5. **Публичный API и документация:** экспортированы `SqlDriver`, миграции, `NoteStore` и типы из `src/index.ts`; README описывает драйвер, создание хранилища, выборки и формат сниппета. Обновлён `CHANGELOG.md`.

Тесты проверяют каждый публичный метод, перезапуск file-backed базы, специальные символы FTS, кириллицу, дубликаты/регистр тегов, `_` и `%`, планы запросов, seeded-серию обновлений и отказ на каждом из 8 SQL-write шагов `appendUpdate` с проверкой отката метаданных, журнала, тегов, ссылок и FTS.

## Изменённые файлы

Снимок `git diff --stat origin/main...HEAD` до добавления этого отчёта:

```text
 CHANGELOG.md                                       |   7 +
 packages/core/README.md                            |  62 ++
 packages/core/src/db/migrations.ts                 |  73 ++
 packages/core/src/db/schema-statements.ts          |  27 +
 packages/core/src/db/sql-driver.ts                 |  21 +
 packages/core/src/index.ts                         |  47 +-
 packages/core/src/store/note-store.ts              | 864 +++++++++++++++++++++
 packages/core/test/migrations.test.ts              |  96 +++
 packages/core/test/note-store.test.ts              | 804 +++++++++++++++++++
 .../core/test/support/fault-injecting-driver.ts    |  54 ++
 packages/core/test/support/node-sqlite-driver.ts   |  46 ++
 11 files changed, 2073 insertions(+), 28 deletions(-)
```

Коммиты реализации:

```text
e7e04d2 docs(core): publish NoteStore API
c93489c feat(core): add note queries and tag tree
53e1d9d feat(core): add note flags and trash operations
f6ea5eb feat(core): add transactional note storage
0589894 feat(core): add SQLite migrations
```

## Как проверить

Из корня репозитория:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm tokens:check
bash scripts/schema-compat-3.27.sh
```

Дополнительно:

```sh
pnpm --filter @chernovik/core exec vitest run --config ../../vitest.config.ts --project core test/note-store.test.ts -t 'lists and searches 2,000 notes' --reporter=verbose --silent=false
cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
apps/android/scripts/check-no-google-in-rustore.sh
```

## Результаты проверок

- `node --version`: `v26.15.0`; runtime SQLite `3.54.1`. Проверено создание FTS5 virtual table с `unicode61 remove_diacritics 2`.
- `pnpm typecheck` — успешно для core, editor, desktop и tokens.
- `pnpm lint` — успешно для всех TypeScript-пакетов.
- `pnpm format:check` — успешно, все файлы соответствуют Prettier.
- `pnpm test` — успешно: core 10 файлов / 199 тестов; tokens 1 / 8; desktop 1 / 1; editor 1 / 1.
- `pnpm build` — успешно для всех TypeScript-пакетов.
- `pnpm tokens:check` — успешно: `Generated tokens match tokens.json.`
- `bash scripts/schema-compat-3.27.sh` — успешно: схема, folded Cyrillic search и FTS-триггеры прошли на SQLite 3.27.0; SQLite 3.26.0 ожидаемо отклонил `remove_diacritics=2`.
- Тест производительности на 2 000 заметок — успешно: `list=0.97 ms`, `search=12.17 ms`; оба результата ниже 100 ms.
- `EXPLAIN QUERY PLAN` — тесты подтвердили индексы `idx_notes_active_updated` и `idx_note_tags_tag_note`, без полного сканирования таблицы заметок.
- `apps/android/scripts/check-no-google-in-rustore.sh` — успешно: `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- Android Gradle build/unit tests запускались, но завершились ошибкой до сборки: `SDK location not found`; не задан `ANDROID_HOME` и отсутствует `apps/android/local.properties` с `sdk.dir`.
- `pnpm install --frozen-lockfile` не запускался: манифесты и lockfile не менялись, зависимости уже установлены. `git clean -xfd` не запускался, чтобы не удалять игнорируемые данные окружения.
- Удалённый CI не запускался; PR не создавался.

## Отклонения и принятые решения

- При compaction найденные в Yjs незавершённые `pendingStructs`/`pendingDs` не теряются: операция явно завершается ошибкой до удаления журнала. Это сохраняет исходные данные и не позволяет записать снимок, который отбросил бы pending update.
- `NodeSqliteDriver` и инъекция ошибок находятся только в `test/support/`; production-код зависит лишь от `SqlDriver`.
- Схема БД и контракты не менялись; новые зависимости не добавлялись.

## Не сделано

- Не выполнены Android build/unit tests и полный Android CI-гейт из-за отсутствующего SDK.
- Не запускался удалённый CI, PR не открывался.
- Бенчмарк на 10 000 заметок оставлен для этапа 1.8.

## Новые зависимости

Нет.

## Вопросы и риски

- Для полного зелёного acceptance gate необходимо повторить Android Gradle-команду в окружении с установленным Android SDK. Остальные перечисленные локальные проверки прошли.
