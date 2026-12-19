# Отчёт: 1.1 — Контракты данных (правки по ревью 1.1b)

## Итог

Статус: частично. Контракты, схема и проверки по ревью обновлены; локальные проверки и CI зелёные. Поддерживаемый минимум SQLite остаётся 3.27.0, как согласовано: схема ожидаемо не создаётся на 3.22.0 из-за `remove_diacritics = 2`, поэтому smoke-запросы на 3.22.0 не запускались. По таблице измерений принято решение нормализовать `ё → е` в поисковой проекции и пользовательском запросе; код парсера/поиска не входит в эту задачу.

## Что сделано

1. Переписана нормативная спецификация Markdown на основе дерева CommonMark + GFM `@lezer/markdown`; защищённые узлы, правила тегов, H1, фрагмент, `normalizeKey`, счётчики и `search_tags` уточнены. В основной таблице 73 примера.
2. Уточнены операции тегов: область заметок, `updated_at`, ошибки `INVALID_TAG_NAME`/`TAG_CYCLE`, пропуск `NOT_ADDABLE`, очистка строк-маркеров, `display_name`, цвет и сборка строк предков.
3. Переписан контракт `propagateTitleChange` и отделена от него политика приложения.
4. В `schema.sql` введён разделитель `--#` после каждой инструкции; добавлен `splitSchemaStatements(sql)` и тест целостности трёх триггеров с внутренними точками с запятой.
5. Добавлены `idx_notes_title_key`, many-to-many `note_attachments`, проверка формата цвета и SHA-256 ID вложения. Исправлен диапазонный выбор потомков тега; тесты проверяют `a_b`, `axb` и `a/b`.
6. ADR-0004 использует `length(update_blob)` и проверяемую эквивалентность состояния Yjs; `updated_at` и флаги не меняются при сжатии.
7. Добавлена таблица измерений FTS5 в ADR-0005 и тесты поиска, безопасного экранирования пунктуации, триггеров FTS, индекса заголовка и каскадного удаления связей вложений. Зафиксировано решение нормализовать `ё → е` только для поисковой проекции и запроса.
8. CI job `schema-compat` собирает официальную SQLite 3.22.0 amalgamation с FTS5 и проверяет ожидаемую ошибку настройки токенайзера; также запускается проверка границы 3.26.0/3.27.0. Job входит в `ci-ok`.
9. Обновлены ADR-0003–0005, `docs/decisions.md`, `docs/plan.md` и `CHANGELOG.md`.

## Правки по ревью

| Правило                                                | Проверенная строка примера или тест                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Защита кода в списке и цитате                          | `- ~~~\n  #внутри\n  ~~~\n- #снаружи`; `> ~~~\n> #внутри\n> ~~~\n> #снаружи`                            |
| Защита ссылочных определений, HTML и URL               | `[текст][ref]\n\n[ref]: https://x.test/#внутри`; `<span>#внутри</span> #снаружи`; `<https://x.test/#a>` |
| Допустимые символы перед `#` и исключения              | `(#тег)`, `**#тег**`, `~~#тег~~`, `«#тег»`, `"#тег"`, `foo_#bar`                                        |
| H1 Setext, вложенный H1 и пустой H1                    | `Заголовок\n===\nтекст #метка`; `> Заголовок\n> ===\n> текст #метка`; `# \nтекст`                       |
| Фрагмент включает текст до выбранного H1               | `До заголовка\n\n# Заголовок\nПосле заголовка` → `До заголовка После заголовка`                         |
| `normalizeKey`: схлопывание пробелов, `ё` не равно `е` | `# Моя заметка\n[[Моя   заметка]]`; `# Ёж\n[[еж]]`                                                      |
| Счётчики code points и слов                            | `can't well-known` → `wordCount = 2`, `charCount = 16`                                                  |
| Полный путь тега в `search_tags`                       | `#план/работа`; тест FTS подтверждает, что `План` находит `План/Работа`                                 |
| Запрет `LIKE` для потомков                             | Тест диапазона выбирает `a_b` и `a_b/child`, не захватывает `axb`                                       |

## Изменённые файлы

Снимок `git diff --stat main` на коммите `cca1183`, до этого обновления отчёта:

```text
 .github/workflows/ci.yml                   |  43 +++-
 CHANGELOG.md                               |   4 +
 docs/adr/0003-note-data-model.md           |  21 ++
 docs/adr/0004-update-log-and-compaction.md |  23 ++
 docs/adr/0005-sqlite-schema.md             |  77 ++++++
 docs/contracts/markdown-metadata.md        | 175 +++++++++++++
 docs/contracts/tag-operations.md           |  38 +++
 docs/contracts/wiki-link-rename.md         |  15 ++
 docs/decisions.md                          |  19 +-
 docs/plan.md                               |   6 +-
 docs/spec.md                               |   4 +-
 docs/stages/1/report-1.1.md                | 123 +++++++++
 packages/core/schema.sql                  | 148 +++++++++++
 packages/core/src/index.ts                |  28 +++
 packages/core/test/schema.test.ts         | 387 +++++++++++++++++++++++++++++
 scripts/check-schema-sqlite-3.22.mjs      | 159 ++++++++++++
 scripts/schema-compat-3.27.sh              | 102 ++++++++
 17 files changed, 1358 insertions(+), 14 deletions(-)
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
pnpm --filter @chernovik/core build && node scripts/check-schema-sqlite-3.22.mjs
git diff --check
```

## Результаты проверок

- `pnpm test` — успешно: 5 test-файлов, 24 теста.
- `pnpm typecheck` — успешно для всех четырёх TypeScript-проектов.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно.
- `pnpm build` — успешно для всех четырёх TypeScript-проектов.
- `pnpm tokens:check` — успешно: `Generated tokens match tokens.json.`
- `bash scripts/schema-compat-3.27.sh` — успешно: SQLite 3.27.0 создала схему, прошёл кириллический поиск и smoke-тест FTS insert/update/delete; SQLite 3.26.0 ожидаемо отклонила настройку токенайзера.
- `node scripts/check-schema-sqlite-3.22.mjs` — успешно как проверка ожидаемого отказа: официальная amalgamation собрана с FTS5, SHA-256 проверен; SQLite 3.22.0 остановилась на `Error: near line 87: error in tokenizer constructor`. Из-за этого smoke-запросы на 3.22.0 выполнить нельзя.
- SHA-256 архивов: SQLite 3.22.0 — `0db7cb47613475c5060ce47ad24dc73875cddeda4d13196ab3a98b356326ac72`; 3.26.0 — `2ac2ac24bdd63229fc1f7b00ddc4fd497a97448c2cc4ca067d600be53ce56ea5`; 3.27.0 — `7e4f294e01fe693e406402349367617ecf5cd0dcb7cb92b3d04d327f7e69dfb6`.
- FTS5-измерения выполнены тестом `node:sqlite` на SQLite 3.54.1; значения перечислены в ADR-0005. `ёж` не находит `Ёж`, `мои` не находит `мой`, `cafe` находит `Café`, регистр и префикс работают; экранированная пунктуация не вызывает ошибки.
- По результатам FTS-измерений принято: `Ё → Е` и `ё → е` применяется к `search_text` и пользовательскому запросу; исходный текст и ключи остаются без изменений.
- GitHub Actions run [`50526247640`](https://github.com/ZikZodiac/chernovik/actions/runs/50526247640): `ts`, `android`, `schema-compat`, `ci-ok` — success.
- `git diff --check` — успешно.

## Отклонения и принятые решения

- Совместимость с SQLite 3.22.0 не заявляется: её FTS5 не принимает необходимый `remove_diacritics = 2`. Поддерживаемый минимум 3.27.0 сохранён согласно уточнению; CI явно фиксирует границу, а не скрывает отказ.
- Нормализация `ё → е` зафиксирована как контракт поиска после отдельного решения ведущего инженера; реализация нормализатора остаётся в будущей задаче ядра.
- В `updated_at` зафиксировано исключение для операций `rename`, `move`, `delete` и распространения wiki-переименования; `assign` обновляет дату у изменённых заметок.

## Не сделано

- Smoke-запросы по созданной схеме на SQLite 3.22.0 не запускались: создание `notes_fts` прекращается на неподдерживаемом параметре токенайзера.
- Реализация Markdown-парсера, операций тегов и wiki-переименования не входит в эту задачу.

## Новые зависимости

Нет. Использован встроенный `node:sqlite`.

## Вопросы и риски

Открытых вопросов нет. Результат `мои` ↔ `мой` отрицательный; нормализация `й → и` не согласовывалась и не добавлялась.

## Git

Снимок на коммите `cca1183`, до этого обновления отчёта:

```text
git log --oneline main..HEAD
cca1183 docs(core): record FTS search normalization decision
bd7f895 docs(stage-1): report 1.1b review corrections
a964944 fix(core): align data contracts with review
918fa1a docs(stage-1): record final schema CI result
7974e98 docs(stage-1): finalize SQLite compatibility report
7b063cd fix(core): require SQLite 3.27 for FTS5 schema
49a20fd docs(stage-1): record CI results for task
51e522b docs(stage-1): report contracts task
0e236e0 feat(core): define note data contracts and schema
```
