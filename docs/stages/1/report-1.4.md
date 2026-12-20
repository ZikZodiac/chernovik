# Отчёт: 1.4 — SQLite-слой и `NoteStore`

## Итог

Статус: готово. Реализованы миграции, `NoteStore`, публичный API и документация. TypeScript-проверки, SQLite compatibility check и все обязательные GitHub Actions jobs прошли.

PR: [#11 — feat(core): SQLite layer and NoteStore (1.4)](https://github.com/ZikZodiac/chernovik/pull/11).
Зелёный CI run: [50593187527](https://github.com/ZikZodiac/chernovik/actions/runs/50593187527).

## Что сделано

1. **Миграции:** `openDatabase` включает `foreign_keys`, WAL и `synchronous=NORMAL`, применяет схему v1 через `splitSchemaStatements` в транзакции, принимает будущие последовательные миграции и отклоняет базу с более высоким `user_version`. Добавлены тесты пустой базы, повторного открытия, более новой базы и fixture для миграции v2.
2. **Ядро `NoteStore`:** создание и чтение заметок, восстановление Yjs-документа, атомарный `appendUpdate`, пересчёт `NoteMetadata`, теги, ссылки и FTS-триггеры. Дубликат уже применённого update не меняет журнал или метаданные. Добавлены явное и автоматическое сжатие журнала по порогам ADR-0004; сжатие проверяет state vector, delete set и текст.
3. **Флаги и корзина:** атомарные `setFlags`, `trashNotes`, `restoreNotes`, `deleteNotesPermanently`, `emptyTrash`. Флаги и корзина не меняют `updated_at`; физическое удаление очищает зависимые строки, FTS и осиротевшие теги.
4. **Выборки:** фильтры all/favorite/archive/trash/tag с потомками; сортировка, закрепление сверху и стабильный курсор; FTS5-поиск, префиксы, folding `ё → е`, сниппет с границами совпадений; дерево тегов, цвета и ключи тегов заметки. Согласно уточнению пользователя отдельного фильтра recent нет: это `all + updated`. Счётчики дерева включают потомков и исключают архив и корзину.
5. **Публичный API и документация:** экспортированы `SqlDriver`, миграции, `NoteStore` и типы из `src/index.ts`; README описывает драйвер, создание хранилища, выборки и формат сниппета. Обновлён `CHANGELOG.md`.

Тесты проверяют каждый публичный метод, перезапуск file-backed базы, специальные символы FTS, кириллицу, дубликаты/регистр тегов, `_` и `%`, планы запросов, seeded-серию обновлений и отказ на каждом из 8 SQL-write шагов `appendUpdate` с проверкой отката метаданных, журнала, тегов, ссылок и FTS.

### SQL-операции `appendUpdate` по порядку

1. `SELECT` заметки по `id` и проверка существования.
2. `SELECT sequence, update_blob FROM note_updates WHERE note_id = ? ORDER BY sequence`.
3. Применение update и сравнение Yjs-состояния в памяти; SQL-записей на этом шаге нет.
4. Если update уже применён и не оставляет pending-данных, операция возвращается без записей.
5. `INSERT INTO note_updates` для принятого update.
6. Если текст изменился: `UPDATE notes` с полями метаданных, поисковыми проекциями и условным `updated_at`. FTS5-триггер обновляет индекс внутри этого SQL statement.
7. Если текст изменился: `DELETE FROM note_tags WHERE note_id = ?`.
8. Для каждого уникального tag key: `INSERT INTO tags ... ON CONFLICT DO NOTHING`, затем `INSERT INTO note_tags`.
9. Если текст изменился: `DELETE FROM tags ...` для осиротевших тегов.
10. Если текст изменился: `DELETE FROM note_links WHERE source_note_id = ?`.
11. Для каждой уникальной wiki-цели: `INSERT INTO note_links`.
12. `SELECT` журнала для проверки count/byte threshold.
13. Если порог превышен: повторный `SELECT` журнала для compaction, затем `DELETE FROM note_updates` и `INSERT` единственного snapshot update. При pending Yjs updates операция завершается до удаления строк.

Пункты 6–11 пропускаются, если видимый текст не изменился; пункты 7–11 и FTS-триггер выполняются только для изменения текста.

## Изменённые файлы

Снимок `git diff --stat origin/main...HEAD` на коммите `0e5c3e6`:

```text
 CHANGELOG.md                                       |   8 +
 docs/stages/1/report-1.4.md                        | 131 +++
 packages/core/README.md                            |  70 ++
 packages/core/src/db/migrations.ts                 |  73 ++
 packages/core/src/db/schema-statements.ts          |  27 +
 packages/core/src/db/sql-driver.ts                 |  30 +
 packages/core/src/index.ts                         |  47 +-
 packages/core/src/store/note-store.ts              | 872 ++++++++++++++++++++
 packages/core/test/migrations.test.ts              |  96 +++
 packages/core/test/note-store.test.ts              | 906 +++++++++++++++++++++
 .../core/test/support/fault-injecting-driver.ts    |  94 +++
 packages/core/test/support/node-sqlite-driver.ts   |  88 ++
 12 files changed, 2414 insertions(+), 28 deletions(-)
```

Снимок `git log --oneline origin/main..HEAD` на коммите `0e5c3e6`:

```text
0e5c3e6 fix(core): support nested note store transactions
6d303db docs(stage-1): align report with PR checks
b83aacd docs(stage-1): finalize NoteStore PR report
bf3e0e5 docs(stage-1): report SQLite NoteStore 1.4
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
apps/android/scripts/check-no-google-in-rustore.sh
```

Android-сборка и unit tests выполняются GitHub Actions job `android`; локальный Android SDK для проверки не требуется.

## Правка по ревью

Контракт `SqlDriver.transaction` уточнён: вызовы вложены через savepoints, ошибка откатывает только текущий вложенный уровень и пробрасывается вызывающему коду. Реализации адаптеров в `test/support/` покрывают внешние транзакции и вложенные savepoints. Публичный `NoteStore.runInTransaction(fn)` атомарно группирует вызовы хранилища. Добавлены тесты полного отката трёх `appendUpdate` и перехвата ошибки вложенного `runInTransaction`; `pnpm --filter @chernovik/core test` — 10 файлов, 201 тест прошёл.

Зелёный CI для правки по ревью: [run 50593187527](https://github.com/ZikZodiac/chernovik/actions/runs/50593187527). Jobs `ts`, `android`, `schema-compat-3.27` и `ci-ok` завершились успешно.

## Результаты проверок

- `node --version`: `v26.15.0`; runtime SQLite `3.54.1`. Проверено создание FTS5 virtual table с `unicode61 remove_diacritics 2`.
- `pnpm typecheck` — успешно для core, editor, desktop и tokens.
- `pnpm lint` — успешно для всех TypeScript-пакетов.
- `pnpm format:check` — успешно, все файлы соответствуют Prettier.
- `pnpm test` — успешно: core 10 файлов / 201 тест; tokens 1 / 8; desktop 1 / 1; editor 1 / 1.
- `pnpm build` — успешно для всех TypeScript-пакетов.
- `pnpm tokens:check` — успешно: `Generated tokens match tokens.json.`
- `bash scripts/schema-compat-3.27.sh` — успешно: схема, folded Cyrillic search и FTS-триггеры прошли на SQLite 3.27.0; SQLite 3.26.0 ожидаемо отклонил `remove_diacritics=2`.
- Тест производительности на 2 000 заметок — успешно: `list=0.97 ms`, `search=12.17 ms`; оба результата ниже 100 ms.
- `EXPLAIN QUERY PLAN` — тесты подтвердили индексы `idx_notes_active_updated` и `idx_note_tags_tag_note`, без полного сканирования таблицы заметок.
- `apps/android/scripts/check-no-google-in-rustore.sh` — успешно: `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- GitHub Actions run [50593187527](https://github.com/ZikZodiac/chernovik/actions/runs/50593187527) — зелёный: `ts` pass (19s), `android` pass (1m24s), `schema-compat-3.27` pass (2m1s), `ci-ok` pass (3s). Android assemble/unit tests прошли в job `android`. Первоначальная локальная попытка до уточнения остановилась до сборки из-за отсутствующего SDK; Android проверил CI.
- `pnpm install --frozen-lockfile` не запускал вручную после изменений, так как манифесты и lockfile не менялись; frozen install прошёл в CI jobs `ts` и `schema-compat-3.27`. `git clean -xfd` не запускался, чтобы не удалять игнорируемые данные окружения.

## Отклонения

- При compaction найденные в Yjs незавершённые `pendingStructs`/`pendingDs` не теряются: операция явно завершается ошибкой до удаления журнала. Это сохраняет исходные данные и не позволяет записать снимок, который отбросил бы pending update.
- `NodeSqliteDriver` и инъекция ошибок находятся только в `test/support/`; production-код зависит лишь от `SqlDriver`.
- Схема БД и контракты не менялись; новые зависимости не добавлялись.
- `NoteStore` остаётся синхронным; async-обёртка размещается на границе IPC.

## Не сделано

- Бенчмарк на 10 000 заметок оставлен для этапа 1.8.

## Новые зависимости

Нет.

## Вопросы и риски

- Нет.
