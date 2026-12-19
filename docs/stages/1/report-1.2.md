# Отчёт: 1.2 — Модель заметки на Yjs

## Итог

Статус: готово к слиянию. Реализация, локальные критерии и два удалённых CI-прогона прошли; после этого отчётного обновления PR проверяется ещё раз.

## Что сделано

1. UUIDv7 сохраняет последнюю временную метку при откате часов, монотонно увеличивает счётчик и при переполнении переводит метку на 1 мс вперёд.
2. `replaceRanges` проверяет весь список до открытия Yjs-транзакции: целочисленные границы, `from <= to`, длину исходного текста, пересечения и границы суррогатных пар. Ошибки представлены `TextEditError` с кодами `OUT_OF_RANGE`, `OVERLAP`, `SURROGATE_SPLIT`, `INVALID_RANGE`. Пустой список — no-op с пустым обновлением; вставки в одну позицию применяются в порядке входного списка.
3. Критерии Yjs покрыты тестами офлайн-сходимости, объединения и порядка обновлений, идемпотентности и редактирования Unicode-текста.
4. Публичный API для модели добавлен в `packages/core/src/index.ts`; типы `TextEdit` и `TextEditErrorCode` не реэкспортируются из корневого API. Вызовы `createNoteDoc`, `applyUpdate` и `replaceRanges` типизированы через `Y.Doc`, а редактору нужен `Y.Text` из типа `content`; сами классы `Y.Doc` и `Y.Text` отдельно из `index.ts` не экспортируются.
5. Существовавшие до задачи API схемы SQLite и entitlement не удалялись, чтобы не нарушать ранее принятый контракт ядра.
6. Обновлён `CHANGELOG.md`; зависимость `yjs` закреплена на `13.6.27` (MIT).

Имена тестов по критериям:

- UUID: `keeps IDs monotonic and holds the last timestamp if the clock moves backwards`; `increments the UUIDv7 counter monotonically within one millisecond`; `advances the UUIDv7 timestamp when the monotonic counter overflows`.
- Сходимость двух офлайн-документов с кириллицей, emoji вне BMP и вставками в одну позицию: `converges offline same-position insertions with Cyrillic and non-BMP text`.
- `mergeUpdates` против последовательного применения (текст и вектор состояния): `merges encoded updates to the same state as applying them sequentially`.
- Повторное применение: `makes repeated application of the same update idempotent`.
- Восстановление при любом порядке: `reconstructs the same document from updates in any order`.
- Несколько диапазонов, вставка в конец, удаление всего текста: `applies multiple ranges in original-text coordinates in one update`; `inserts at the end and deletes the complete original text`.
- До транзакции и без изменения текста/вектора состояния при ошибке: `rejects invalid and out-of-bounds ranges before changing document state`; `rejects edits that split an emoji surrogate pair without changing state`.
- Сохранение порядка одинаковых вставок и no-op пустого списка: `accepts same-position insertions and executes them in list order`; `returns an empty update without opening a transaction for no edits`.

Проверка регрессии выполнялась временным изменением кода, которое не оставлено в рабочей копии:

- Возврат к `timestamp = now` дал падение `keeps IDs monotonic...`: `expected false to be true`, строка 43 `ids.test.ts`.
- Возврат к прямому порядку применения одинаковых вставок дал падение `accepts same-position insertions...`: ожидалось `aABb`, получено `aBAb`, строка 50 `text-edit.test.ts`.

## Изменённые файлы

Сводка реализации относительно `origin/main` до обновления этого отчёта:

```text
 CHANGELOG.md                         |   1 +
 packages/core/package.json           |   3 +
 packages/core/src/ids.ts             |  69 ++++++++++++++++
 packages/core/src/index.ts           |  15 ++++
 packages/core/src/note-doc.ts        |  51 ++++++++++++
 packages/core/src/text-edit.ts       | 123 +++++++++++++++++++++++++++
 packages/core/test/ids.test.ts       |  67 +++++++++++++++
 packages/core/test/note-doc.test.ts  | 155 +++++++++++++++++++++++++++++++++++
 packages/core/test/text-edit.test.ts | 150 +++++++++++++++++++++++++++++++++
 pnpm-lock.yaml                       |  28 ++++++-
 10 files changed, 661 insertions(+), 1 deletion(-)
```

Финальная реализация включает изменение порядка одинаковых вставок и целевой тест; отчёт добавлен отдельно. Сводка ветки и коммиты:

```text
d3081a4 docs(stage-1): record 1.2 CI result
42a23fb fix(core): preserve note ID and text edit guarantees
009c675 fix(core): harden UUID monotonicity and text edits
6fafe62 docs(stage-1): update Android validation result
18f17e8 docs(stage-1): report 1.2 note model
590a60a feat(core): add Yjs note model

 CHANGELOG.md                         |   1 +
 docs/stages/1/report-1.2.md          | 127 ++++++++++++++++++++++++++++
 packages/core/package.json           |   3 +
 packages/core/src/ids.ts             |  69 ++++++++++++++++
 packages/core/src/index.ts           |  15 ++++
 packages/core/src/note-doc.ts        |  51 ++++++++++++
 packages/core/src/text-edit.ts       | 123 +++++++++++++++++++++++++++
 packages/core/test/ids.test.ts       |  67 +++++++++++++++
 packages/core/test/note-doc.test.ts  | 155 +++++++++++++++++++++++++++++++++++
 packages/core/test/text-edit.test.ts | 150 +++++++++++++++++++++++++++++++++
 pnpm-lock.yaml                       |  28 ++++++-
 11 files changed, 788 insertions(+), 1 deletion(-)
```

Это снимок `git log --oneline origin/main..HEAD` и `git diff --stat origin/main` непосредственно перед заключительным отчётным коммитом.

## Как проверить

Из корня репозитория:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm tokens:check
```

Для точечных тестов core:

```sh
pnpm --filter @chernovik/core test
```

Удалённый CI запускается PR и включает `ts`, `android`, `schema-compat-3.27` и агрегирующий `ci-ok`.

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно; lock-файл актуален.
- `pnpm typecheck` — успешно для всех четырёх TypeScript-пакетов.
- `pnpm lint` — успешно для всех четырёх TypeScript-пакетов.
- `pnpm format:check` — успешно для корня и всех пакетов.
- `pnpm test` — успешно: core 5 файлов / 35 тестов; остальные пакеты также прошли.
- `pnpm build` — успешно для всех четырёх TypeScript-пакетов.
- `pnpm tokens:check` — успешно; сгенерированные токены совпадают с исходными.
- Временные mutation-проверки дали ожидаемые падения; изменения для них восстановлены, после чего `pnpm --filter @chernovik/core test` прошёл: 5 файлов / 35 тестов.
- `git diff --check` — успешно.
- GitHub Actions run [50539985509](https://github.com/ZikZodiac/chernovik/actions/runs/50539985509) — успешно: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- GitHub Actions run [50540390486](https://github.com/ZikZodiac/chernovik/actions/runs/50540390486) — успешно на коммите `d3081a4`: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- PR: [#7](https://github.com/ZikZodiac/chernovik/pull/7); актуальный статус последнего прогона доступен на странице [PR checks](https://github.com/ZikZodiac/chernovik/pull/7/checks).
- Заключительное обновление отчёта отправляется отдельным коммитом; соответствующий CI будет виден по ссылке PR checks.
- В CI есть предупреждение о переводе некоторых GitHub Actions с Node.js 20 на Node.js 24; оно не повлияло на результат.
- `git clean -xfd` не выполнялся: команда удаляет игнорируемые и неотслеживаемые файлы в рабочей копии.

## Отклонения и принятые решения

- Счётчик UUID хранит состояние отдельно для каждого внедрённого объекта `RandomSource`; это сохраняет сигнатуру `Clock`/`RandomSource`.
- Существовавшие экспортируемые API схемы и entitlement сохранены; удаление было бы несовместимым изменением вне задачи.
- `Y.Doc` требуется потребителям для создания и редактирования документа; `Y.Text` — редактору для доступа к содержимому. Корневой API не экспортирует их классы отдельно.

## Не сделано

- Ожидаются зелёный CI на заключительном отчётном коммите и слияние PR #7 в `main`.

## Новые зависимости

- `yjs` `13.6.27` — документы и CRDT-обновления; MIT. Добавлена в исходной реализации 1.2, в доводке новых зависимостей нет.

## Вопросы и риски

- Нет открытых вопросов. PR готов к слиянию после прохождения заключительного `ci-ok`.
