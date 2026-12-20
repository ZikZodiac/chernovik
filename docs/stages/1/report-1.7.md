# Отчёт: 1.7 — экспорт и импорт `.md`

## Итог

Статус: частично. Экспорт и импорт реализованы, все локальные проверки
workspace прошли. GitHub Actions не проверялись: ветка не отправлялась в GitHub
и PR не создавался.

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

Полный `git diff --stat origin/main` приведён ниже. Он также содержит файлы
этапа 1.6: текущая ветка создана от `stage-1/1.6-wiki-links`, так как
`origin/main` пока не содержит этот предшествующий этап.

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
- GitHub Actions — не запускались: ветка не отправлялась, PR не создавался.
- `git clean -xfd` не запускался, чтобы не удалять неотслеживаемые и игнорируемые
  данные рабочего дерева.

## Отклонения и принятые решения

- Для атомарного экспорта порт должен поддерживать и `rename`, и `removeFile`.
  При отсутствии любой из операций используется прямая запись; она не
  гарантирует атомарность при сбое, что описано в README. Тестовый Node-порт
  поддерживает обе операции и проходит сценарий сбоя с очисткой временного
  файла.
- Схема БД и контракты не менялись. Новых зависимостей нет.
- Ветка основана на 1.6, а не на `origin/main`: иначе diff задачи не содержал
  бы текущий код предыдущего этапа. Это будет видно в истории и статистике
  изменений.

## Не сделано

- Не проверен CI GitHub Actions; критерий «CI зелёные» остаётся непроверенным.
- PR не создавался и не сливался.

## Новые зависимости

Нет.

## Вопросы и риски

Открытых вопросов нет. Перед созданием PR следует дождаться включения этапа 1.6
в `main` либо согласовать stacked PR.

## История и diff относительно `origin/main`

Состояние истории до отдельного коммита этого отчёта:

```text
d641061 feat(core): add markdown import and export
788ca04 docs: record wiki target review fix
2dea7f8 fix(core): reject invalid wiki rename targets
88bcb3c docs: finalize 1.6 wiki-link report
73e652e feat(core): add wiki link resolution and propagation
```

`git diff --stat origin/main`:

```text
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
