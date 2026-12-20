# Отчёт: 2.1 — редактор v0

## Итог

Статус: **частично**. Задача 2.1 реализована: CodeMirror 6 редактирует `Y.Text`,
использует парсер `core`, собирается в автономный IIFE и покрыта unit-тестами.
Полный `pnpm format:check` блокируется форматированием пользовательского файла
промпта; задачи 2.2 не входят в запрошенный объём.

## Что сделано

- **2.1.1 — API и команды:** добавлен `createEditor` с `EditorHandle`, UTF-16
  offsets, read-only, переключением темы, событиями без текста заметки,
  CSP nonce и командами форматирования. Поведение команд описано в README.
- **2.1.2 — расширения:** изменения проходят через `y-codemirror.next` и Yjs;
  настроена локальная история, стандартные клавиши, продолжение Markdown-списков,
  Tab/Shift+Tab в списках и мобильные content attributes. Автозакрытие пар не
  добавлено: требуемой поддержки нет в `lang-markdown`, что разрешено промптом.
- **2.1.3 — подсветка:** добавлены токенизированные стили Markdown и
  `Decoration.mark` для тегов и wiki-ссылок. Семантические диапазоны сверяются с
  `extractMetadata` на каждом Markdown-файле корпуса core; защищённые узлы и
  `InvalidWikiLink` не подсвечиваются как ссылки/теги.
- **2.1.4 — сборка:** Vite выпускает IIFE, CSS, декларации и `size.json`.
  Повторная сборка дала идентичные SHA-256 для JS, CSS и JSON.
- **2.1.5 — ADR:** добавлен ADR-0006 с решениями по IIFE/API, общему парсеру,
  версиям Yjs/Lezer, размеру и CSP.

## Изменённые файлы

Изменения сгруппированы по API и командам редактора (`packages/editor`),
узкому Markdown-экспорту (`packages/core`), scoped-теме (`packages/tokens`),
зависимостям (`pnpm-lock.yaml`, `pnpm-workspace.yaml`), ADR и changelog.

Снимок `git diff --stat origin/main...HEAD` после коммита реализации
`e7a6ca0` (отчёт ещё не включён):

```text
 CHANGELOG.md                             |   1 +
 docs/adr/0006-editor-bundle-and-api.md   |  48 +++
 packages/core/package.json               |  10 +
 packages/core/src/markdown/index.ts      |  15 +
 packages/editor/README.md                |  95 +++++
 packages/editor/package.json             |  33 +-
 packages/editor/scripts/write-size.mjs   |  22 ++
 packages/editor/src/assets.d.ts          |   1 +
 packages/editor/src/bundle.ts            |  10 +
 packages/editor/src/commands.ts          | 581 +++++++++++++++++++++++++++++++
 packages/editor/src/decorations.ts       | 158 +++++++++
 packages/editor/src/editor.css           | 124 +++++++
 packages/editor/src/index.ts             | 236 ++++++++++++-
 packages/editor/src/language.ts          |  39 +++
 packages/editor/src/types.ts              |  34 ++
 packages/editor/test/commands.test.ts    |  75 ++++
 packages/editor/test/decorations.test.ts |  85 +++++
 packages/editor/test/language.test.ts    |  15 +
 packages/editor/tsconfig.types.json      |  11 +
 packages/editor/vite.config.ts           |  15 +
 packages/tokens/README.md                |   2 +-
 packages/tokens/generated/tokens.css     |   4 +-
 packages/tokens/scripts/generate.ts      |   4 +-
 packages/tokens/test/tokens.test.ts      |   7 +
 pnpm-lock.yaml                           | 226 +++++++++++-
 pnpm-workspace.yaml                      |   4 +
 26 files changed, 1843 insertions(+), 12 deletions(-)
```

`git log --oneline` на момент этого снимка:

```text
e7a6ca0 feat(editor): add Yjs-backed Markdown editor
54b7658 feat(core): benchmark stage 1 note workloads (#15)
```

## Как проверить

Из корня репозитория:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm -r run format:check
pnpm test
pnpm build
pnpm tokens:check
pnpm --filter @chernovik/editor build
pnpm why yjs
pnpm why @lezer/markdown
pnpm why @lezer/common
```

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно; lock-файл актуален.
- `pnpm typecheck` — успешно для core, tokens, desktop и editor.
- `pnpm lint` — успешно для всех workspace-пакетов.
- `pnpm -r run format:check` — успешно для всех workspace-пакетов. Полный
  `pnpm format:check` завершился ошибкой только на незакоммиченном
  `Chernovik-prompt-2.1-2.2.md` (`[warn] Code style issues found`); это
  пользовательский файл не менялся. Форматирование изменённых исходников и
  документации проверено отдельно.
- `pnpm test` — успешно: core 268, editor 128, tokens 9, desktop 1 тест.
- `pnpm build` — успешно. Vite собрал `editor.iife.js` (400.59 kB) и
  `editor.css` (8.34 kB).
- `pnpm tokens:check` — успешно: `Generated tokens match tokens.json.`
- `dist/size.json`: JS minified — **400 595 B**, gzip — **127 339 B**; бюджет
  600 KB соблюдён. Gzip в `size.json` измеряется скриптом с уровнем 9; оценка
  Vite в выводе сборки — 128.66 kB.
- Повторная сборка дала совпадающие SHA-256 JS/CSS/size.json. JS:
  `dfa75da82ddfa810ec6c6b2922ec2f0aff430db9847a3eded397c307bf52f2c7`.
- `pnpm why yjs` — одна версия `13.6.27`; `pnpm why @lezer/markdown` — одна
  версия `1.6.3`; `pnpm why @lezer/common` — одна версия `1.5.7`.
- Статическая проверка итогового IIFE не нашла `eval`, `new Function`, `fetch`,
  `XMLHttpRequest`, `WebSocket`, `navigator.sendBeacon` или абсолютных путей.
  Это не заменяет браузерную проверку сетевых запросов.
- Chromium e2e и CI не запускались: playground/e2e/job относятся к задаче 2.2,
  которую пользователь не просил выполнять.

## Отклонения и принятые решения

- `yjs` добавлен как прямая зависимость editor той же версии, что уже использует
  core; это нужно для `Y.UndoManager`. Lezer версии закреплены overrides, чтобы
  CodeMirror и core делили одну копию. pnpm 12 читает overrides из
  `pnpm-workspace.yaml`, поэтому они указаны там.
- Для CSP требуется nonce на style elements CodeMirror и
  `style-src-attr 'unsafe-inline'` для динамического позиционирования. `script-src`
  остаётся `'self'`; внешние origin не нужны. Подробности — в README editor.
- Поведение CM6 под Chromium/WebView, IME и вычисленные цвета тем в браузере не
  проверялись. В WebView следует отдельно подтвердить поддержку nonce для
  style elements, inline style attributes и IME-композиции.
- `git clean -xfd` не запускался: он удалил бы незакоммиченный пользовательский
  `Chernovik-prompt-2.1-2.2.md`; проверки выполнены в текущем worktree.

## Не сделано

- Задача 2.2: playground, Playwright/Chromium e2e, замеры задержки на заметках
  20 000/50 000 знаков и CI job.
- Автозакрытие пар Markdown, так как нужной поддержки нет в `lang-markdown`;
  этот пункт явно разрешает промпт.
- Полный `pnpm format:check` остаётся красным из-за форматирования исходного
  пользовательского файла промпта; сам файл намеренно не редактировался.

## Новые зависимости

Размер — `dist.unpackedSize` опубликованного пакета в байтах; все перечисленные
лицензии — MIT. `@lezer/common` и `@lezer/markdown` — транзитивные зависимости,
закреплённые overrides; Yjs уже использовался core.

| Пакет                       | Версия  | Лицензия |  Размер, B |
| --------------------------- | ------- | -------- | ---------: |
| `@codemirror/commands`      | 6.11.2  | MIT      |    246 833 |
| `@codemirror/lang-markdown` | 6.5.3   | MIT      |     74 006 |
| `@codemirror/language`      | 6.13.1  | MIT      |    291 304 |
| `@codemirror/state`         | 6.7.6   | MIT      |    440 367 |
| `@codemirror/view`          | 6.44.3  | MIT      |  1 286 900 |
| `@lezer/common`             | 1.5.7   | MIT      |    251 974 |
| `@lezer/highlight`          | 1.2.5   | MIT      |     99 935 |
| `@lezer/markdown`           | 1.6.3   | MIT      |    451 977 |
| `y-codemirror.next`         | 0.3.6   | MIT      | 12 319 018 |
| `yjs`                       | 13.6.27 | MIT      |  2 302 816 |
| `vite`                      | 8.4.4   | MIT      |  2 612 406 |

## Вопросы и риски

- Нет вопросов, блокирующих задачу 2.1. Перед выпуском на Android/WebView
  остаётся выполнить браузерные проверки задачи 2.2, особенно IME, CSP и
  производительности на больших заметках.
