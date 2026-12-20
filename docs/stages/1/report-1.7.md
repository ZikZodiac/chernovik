# Отчёт: 1.7 — экспорт и импорт `.md`

## Итог

Статус: готово. Реализация и все локальные проверки прошли. Все обязательные
jobs GitHub Actions зелёные в [run 50599265950](https://github.com/ZikZodiac/chernovik/actions/runs/50599265950).
[PR #14](https://github.com/ZikZodiac/chernovik/pull/14) открыт и не слит.

## Что сделано

1. Добавлены асинхронные `exportNote`, `exportAll` и `importFiles`, а также
   интерфейс `FileSystemPort`. Тестовый Node-адаптер расположен в
   `packages/core/test/support/` и не входит в публичный API.
2. Экспорт сохраняет исходный Markdown без преобразования, санитизирует
   Windows/Linux-имена, ограничивает длину 120 Unicode code points, разрешает
   коллизии без учёта регистра. Архив входит в экспорт, корзина — только с
   `includeTrashed`. Фронтматтер включается опцией и описан в README.
3. Импортирует `.md` и `.txt`, снимает UTF-8 BOM, проверяет UTF-8 в fatal-режиме,
   нормализует CRLF, пропускает файлы больше 5 МиБ и возвращает стабильные коды
   причин. Каждый импорт вызывает транзакционный `NoteStore.createNote`.
4. В `NoteStore.createNote` добавлен необязательный параметр времён с проверкой
   безопасных неотрицательных целых и `updatedAt >= createdAt`. `useFileTimes`
   использует целочисленный `mtime`.
5. Добавлены round-trip тесты для всего Markdown-корпуса, проверка имён,
   невалидного UTF-8, ошибок экспорта, файловых времён и повторного импорта.
   Обновлены README и `CHANGELOG.md`.

## Изменённые файлы

После `git fetch origin` ветка перебазирована с пропуском четырёх коммитов
этапа 1.6, уже включённых в squash-коммит `origin/main`. `git diff --stat
origin/main` содержит только восемь файлов задачи 1.7; полный вывод приведён
ниже.

## Как проверить

Из корня репозитория:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm tokens:check
```

## Результаты проверок

- `pnpm typecheck` — успешно.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно.
- `pnpm test` — успешно: core 14 файлов / 240 тестов; desktop, editor и tokens
  также прошли (в tokens — 8 тестов).
- `pnpm build` — успешно.
- `pnpm tokens:check` — успешно: generated tokens совпадают с `tokens.json`.
- `git diff --check` — успешно.
- GitHub Actions [run 50599265950](https://github.com/ZikZodiac/chernovik/actions/runs/50599265950) — успешно:
  `ts` (33 с), `android` (1 мин 18 с), `schema-compat-3.27` (1 мин 45 с),
  `ci-ok` (3 с).
- `git clean -xfd` не запускался, чтобы не удалять неотслеживаемые и игнорируемые
  данные рабочего дерева.

## Отклонения и принятые решения

- Для атомарного экспорта порт должен поддерживать и `rename`, и `removeFile`.
  При отсутствии любой из операций используется прямая запись; она не
  гарантирует атомарность при сбое, что описано в README. Тестовый Node-порт
  поддерживает обе операции и проходит сценарий сбоя с очисткой временного
  файла.
- Схема БД и контракты не менялись. Новых зависимостей нет.
- Выполнен `git rebase --onto origin/main 788ca04 stage-1/1.7-export-import`.
  Коммиты 1.6 пропущены; в диффе относительно `origin/main` файлов 1.6 нет.

## Не сделано

Нет. PR оставлен открытым и не слит согласно задаче.

## Новые зависимости

Нет.

## Вопросы и риски

Открытых вопросов и новых рисков нет.

## История и diff относительно `origin/main`

Состояние истории до отдельного коммита этого обновления отчёта:

```text
40b8e43 docs(stage-1): report markdown import-export
f83233f feat(core): add markdown import and export
```

`git diff --stat origin/main`:

```text
 CHANGELOG.md                                       |   1 +
 docs/stages/1/report-1.7.md                        | 123 +++++++
 packages/core/README.md                            |  41 +++
 packages/core/src/index.ts                         |   9 +
 packages/core/src/store/import-export.ts           | 378 +++++++++++++++++++++
 packages/core/src/store/note-store.ts              |  33 +-
 packages/core/test/import-export.test.ts           | 338 ++++++++++++++++++
 .../core/test/support/node-file-system-port.ts     |  40 +++
 8 files changed, 958 insertions(+), 5 deletions(-)
 CHANGELOG.md                                       |   3 +
 docs/contracts/wiki-link-rename.md                 |   2 +
 docs/stages/1/report-1.6.md                        | 123 +++++
 docs/stages/1/report-1.7.md                        | 117 +++++
 packages/core/README.md                            |  62 +++
 packages/core/bench/wiki-links.mjs                 | 122 +++++
 packages/core/src/index.ts                         |  18 +
 packages/core/src/markdown/parser.ts               |  45 +-
 packages/core/src/store/import-export.ts           | 378 ++++++++++++++++
 packages/core/src/store/note-store.ts              | 255 ++++++++++-
 packages/core/src/store/wiki-links.ts              | 150 +++++++
 packages/core/test/import-export.test.ts           | 338 ++++++++++++++
 .../core/test/support/node-file-system-port.ts     |  40 ++
 packages/core/test/wiki-links.test.ts              | 493 +++++++++++++++++++++
 14 files changed, 2128 insertions(+), 18 deletions(-)
```
