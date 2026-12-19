# Отчёт: 1.1 — Контракты данных

## Итог

Статус: готово. Контракты и схема версии 1 добавлены; локальные проверки и CI прошли. Сборка подтвердила минимальную версию SQLite 3.27.0: схема и кириллический поиск работают на ней, а 3.26.0 отклоняет настройку FTS5.

## Что сделано

1. Добавлен [ADR-0003](../../adr/0003-note-data-model.md): UUIDv7 как `Y.Doc.guid`, один `Y.Text` `content`, обновления v1, содержимое документа, `gc: true` и ограничения будущей синхронизации.
2. Добавлен [ADR-0004](../../adr/0004-update-log-and-compaction.md): формат журнала, порог сжатия более 200 записей или более 1 MiB, транзакционная проверка состояния и удаление связанных строк.
3. Добавлена [спецификация Markdown-метаданных](../../contracts/markdown-metadata.md) с правилами извлечения и 49 примерами.
4. Добавлены контракты [операций с тегами](../../contracts/tag-operations.md) и [переименования wiki-ссылок](../../contracts/wiki-link-rename.md).
5. Добавлены [schema.sql](../../../packages/core/schema.sql), [ADR-0005](../../adr/0005-sqlite-schema.md) и тесты [schema.test.ts](../../../packages/core/test/schema.test.ts). Схема задаёт FTS5 external-content, индексы, каскады внешних ключей и `user_version = 1`.
6. Минимальная версия SQLite 3.27.0 записана в [ADR-0005](../../adr/0005-sqlite-schema.md), [спецификацию](../../spec.md), [план](../../plan.md) и [принятые решения](../../decisions.md). Добавлены CI job `schema-compat-3.27` и скрипт сборки с SHA-256 для версий 3.26.0 и 3.27.0.
7. Обновлён `CHANGELOG.md`. Производственная логика заметок не добавлялась; новых зависимостей нет.

## Изменённые файлы

Снимок `git diff --stat main` на коммите `7974e98`, до этого обновления результатов CI:

```text
 .github/workflows/ci.yml                   |  18 +++-
 CHANGELOG.md                               |   2 +
 docs/adr/0003-note-data-model.md           |  21 ++++
 docs/adr/0004-update-log-and-compaction.md |  21 ++++
 docs/adr/0005-sqlite-schema.md             |  46 +++++++++
 docs/contracts/markdown-metadata.md        | 122 +++++++++++++++++++++++
 docs/contracts/tag-operations.md           |  21 ++++
 docs/contracts/wiki-link-rename.md         |   7 +++
 docs/decisions.md                          |  13 +--
 docs/plan.md                               |   6 +-
 docs/spec.md                               |   4 +-
 docs/stages/1/report-1.1.md                | 113 ++++++++++++++++++++++
 packages/core/schema.sql                   | 110 +++++++++++++++++++++
 packages/core/test/schema.test.ts          | 150 +++++++++++++++++++++++++++++
 scripts/schema-compat-3.27.sh              |  96 ++++++++++++++++++
 15 files changed, 736 insertions(+), 14 deletions(-)
```

## Как проверить

Из корня репозитория:

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build
pnpm tokens:check
bash scripts/schema-compat-3.27.sh
```

## Результаты проверок

- `pnpm test` — успешно: 4 test-файла, 16 тестов; тест схемы выполняет SQL в `node:sqlite` в памяти.
- `pnpm typecheck` — успешно для всех четырёх TypeScript-проектов.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно, все файлы отформатированы.
- `pnpm build` — успешно для всех четырёх TypeScript-проектов.
- `pnpm tokens:check` — успешно: `Generated tokens match tokens.json.`
- `git diff --check` — успешно.
- Скрипт `scripts/schema-compat-3.27.sh` собрал SQLite 3.26.0 и 3.27.0 из тегированных исходников; SHA-256 обеих загрузок проверен.
- SHA-256 закреплён для архивов GitHub codeload: 3.26.0 — `2ac2ac24bdd63229fc1f7b00ddc4fd497a97448c2cc4ca067d600be53ce56ea5`; 3.27.0 — `7e4f294e01fe693e406402349367617ecf5cd0dcb7cb92b3d04d327f7e69dfb6`.
- SQLite 3.27.0 создала схему и выполнила кириллический поиск по префиксу: `SQLite 3.27.0 schema and Cyrillic prefix search: passed.`
- SQLite 3.26.0 ожидаемо завершила загрузку схемы с ошибкой:

  ```text
  Error: near line 84: error in tokenizer constructor
  ```

- Встроенный `node:sqlite` (SQLite 3.54.1) и FTS5 также проверены в `pnpm test`.
- FTS5-документация, предоставленная в задаче, описывает параметр `remove_diacritics = 2`, external-content, `content_rowid`, токенайзер `unicode61` и префиксные индексы. Сборка версий 3.26.0 и 3.27.0 проверила границу поддержки на реальном исходном коде.
- GitHub Actions run `50520973940` for the final compatibility update: `ts` pass (25 с), `android` pass (1 мин 23 с), `schema-compat-3.27` pass (1 мин 32 с), `ci-ok` pass (2 с).

## Отклонения и принятые решения

- План рекомендует по умолчанию автоматически обновлять wiki-ссылки при переименовании. В этом промпте операция должна быть явной, поэтому контракт следует промпту; противоречие вынесено в вопросы.
- Для внешнего содержимого FTS добавлен стабильный целочисленный `fts_id`; извлечённый текст хранится в `notes`, FTS5 ссылается на него и не хранит вторую копию содержимого.
- Колонка бинарного обновления названа `update_blob`, чтобы не использовать SQL-ключевое слово `UPDATE`.
- Для равных `created_at` у заметок с одинаковым заголовком задан стабильный дополнительный порядок по UUID.
- SQLite 3.27.0 закреплена как минимальная версия после проверки: FTS5 этой версии принимает `remove_diacritics = 2`, версия 3.26.0 — нет.

## Не сделано

- Реализация парсера, Yjs-хранилища и миграций не добавлялась: задача ограничена документами, схемой и тестами схемы.
- Собственная SQLite для Android и пересборка `better-sqlite3` для Desktop относятся к последующим задачам; в этом PR зафиксировано требование версии не ниже 3.27.0.

## Новые зависимости

Нет. Для теста используется встроенный модуль Node.js `node:sqlite`.

## Вопросы и риски

1. Подтвердить, что wiki-ссылки обновляются только отдельной явно подтверждённой операцией, несмотря на рекомендацию плана об автоматическом обновлении.
2. Уточнить формат `color` и политику удаления тегов без привязанных заметок; в схеме цвет допускает `NULL`, а очистка неиспользуемых строк `tags` не предписана.
3. Подтвердить состав метаданных вложения (`relative_path`, MIME-тип, размер, дата); физические файлы схема SQLite не удаляет.
4. Подтвердить `gc: true`; это стандартное значение Yjs, но оно не было отдельно задано в промпте.
5. Проверка на Android-устройстве и подтверждение конкретной сборки `better-sqlite3` остаются в задачах интеграции платформ.

## Git

Снимок команд на коммите `7974e98`, до этого обновления результатов CI:

```text
git log --oneline main..HEAD
7974e98 docs(stage-1): finalize SQLite compatibility report
7b063cd fix(core): require SQLite 3.27 for FTS5 schema
49a20fd docs(stage-1): record CI results for task
51e522b docs(stage-1): report contracts task
0e236e0 feat(core): define note data contracts and schema
```

Статистика на этом снимке: 15 файлов, 736 вставок, 14 удалений. Отчёт обновлён отдельным коммитом после завершения CI.
