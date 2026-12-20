# Отчёт: 1.6 — wiki-ссылки

## Итог

Статус: частично до завершения GitHub Actions. Реализация и все локальные
проверки прошли; PR будет оставлен открытым и не слит.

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

## Изменённые файлы

```text
CHANGELOG.md
docs/stages/1/report-1.6.md
packages/core/README.md
packages/core/bench/wiki-links.mjs
packages/core/src/index.ts
packages/core/src/store/note-store.ts
packages/core/src/store/wiki-links.ts
packages/core/test/wiki-links.test.ts
```

`git diff --stat origin/main` и `git log --oneline origin/main..HEAD` будут
добавлены после фиксации изменений.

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
- `pnpm test` — успешно: core 226 тестов; остальные workspace-проекты также
  прошли.
- `pnpm build` — успешно.
- `pnpm tokens:check` — успешно: generated tokens совпадают с `tokens.json`.
- `node packages/core/bench/wiki-links.mjs` — успешно: 1 000 заметок и 1 000
  ссылок, 326.72 мс (порог — 2 секунды).
- GitHub Actions — ещё не запускались; будут проверены после создания PR.

## Отклонения и принятые решения

- Контракты и схема не изменялись. Новых зависимостей нет.
- `git clean -xfd` не запускался: он удаляет неотслеживаемые и игнорируемые
  файлы рабочего дерева. Проверки выполнены без очистки.

## Не сделано

Нет.

## Новые зависимости

Нет.

## Вопросы и риски

Ожидается результат GitHub Actions для PR.

## История и diff относительно `main`

Будут указаны после фиксации изменений.
