# Отчёт: 1.6 — wiki-ссылки

## Итог

Статус: готово. Реализация, локальные проверки и все обязательные jobs GitHub
Actions прошли. PR оставлен открытым и не слит.

## Что сделано

1. Добавлены `resolveLink` и `resolveLinks`: поиск исключает корзину, учитывает
   архив и стабильно разрешает дубликаты по `created_at`, затем по `id`.
2. Добавлены `getBacklinks` с отдельной записью для каждого вхождения,
   plain-text контекстом до 80 Unicode code points с каждой стороны и полями
   состояния архива/корзины; `getUnresolvedLinks` возвращает неразрешённые пары.
3. Добавлены планирование и атомарное `propagateTitleChange`. Изменения текста
   проходят через `editNoteText`, включают архив, корзину и исходную заметку,
   сохраняют `updated_at`; коллизии возвращают `warning: 'ambiguous'`.
4. Добавлены тесты нормализации, дубликатов, контекста, защищённых участков,
   корзины/архива, коллизий, идемпотентности, явного вызова и отката при ошибке.
5. Добавлен benchmark propagation на 1 000 заметок с 1 000 ссылками. Изменены
   README core и `CHANGELOG.md`.

## Правки по ревью

- Общая `isValidWikiTarget` вынесена в Markdown-парсер и используется как
  парсером, так и `NoteStore`. Недопустимый `newTitle` возвращает
  `warning: 'invalid_target'` без записи; проверка идёт после no-op проверок и
  до проверки `ambiguous`.
- Добавлены тесты для квадратных скобок, LF/CR, 513 и ровно 512 Unicode code
  points, заголовка с `|` и `#`, а также приоритета `invalid_target` над
  `ambiguous`. Обновлены контракт wiki-переименования и README.

## Изменённые файлы

```text
CHANGELOG.md
docs/contracts/wiki-link-rename.md
docs/stages/1/report-1.6.md
packages/core/README.md
packages/core/bench/wiki-links.mjs
packages/core/src/index.ts
packages/core/src/markdown/parser.ts
packages/core/src/store/note-store.ts
packages/core/src/store/wiki-links.ts
packages/core/test/wiki-links.test.ts
```

Вывод `git diff --stat origin/main`:

```text
 CHANGELOG.md                          |   2 +
 docs/contracts/wiki-link-rename.md    |   2 +
 docs/stages/1/report-1.6.md           | 123 +++++++++
 packages/core/README.md               |  21 ++
 packages/core/bench/wiki-links.mjs    | 122 +++++++++
 packages/core/src/index.ts            |   9 +
 packages/core/src/markdown/parser.ts  |  45 +++-
 packages/core/src/store/note-store.ts | 222 +++++++++++++++
 packages/core/src/store/wiki-links.ts | 150 +++++++++++
 packages/core/test/wiki-links.test.ts | 493 ++++++++++++++++++++++++++++++++++
 10 files changed, 1176 insertions(+), 13 deletions(-)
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
node packages/core/bench/wiki-links.mjs
```

Benchmark запускается после сборки `@chernovik/core`.

## Результаты проверок

- `pnpm typecheck` — успешно.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно.
- `pnpm test` — успешно: core 232 теста; остальные workspace-проекты также
  прошли.
- `pnpm build` — успешно.
- `pnpm tokens:check` — успешно: generated tokens совпадают с `tokens.json`.
- `node packages/core/bench/wiki-links.mjs` — успешно: 1 000 заметок и 1 000
  ссылок, 326.72 мс (порог — 2 секунды).
- GitHub Actions run [50597504129](https://github.com/ZikZodiac/chernovik/actions/runs/50597504129):
  `ts` (27 с), `android` (1 мин 33 с), `schema-compat-3.27` (2 мин) и
  `ci-ok` (3 с) прошли, включая тесты правки по ревью.

## Отклонения и принятые решения

- Контракт wiki-переименования дополнен по запросу; схема и остальные контракты
  не изменялись. Новых зависимостей нет.
- `git clean -xfd` не запускался: он удаляет неотслеживаемые и игнорируемые
  файлы рабочего дерева. Проверки выполнены без очистки.

## Не сделано

Нет.

## Новые зависимости

Нет.

## Вопросы и риски

Нет. GitHub Actions run [50597504129](https://github.com/ZikZodiac/chernovik/actions/runs/50597504129)
завершился успешно по всем jobs.

## История и diff относительно `main`

`git log --oneline origin/main..HEAD` до фиксации этого обновления отчёта:

```text
2dea7f8 fix(core): reject invalid wiki rename targets
88bcb3c docs: finalize 1.6 wiki-link report
73e652e feat(core): add wiki link resolution and propagation
```
