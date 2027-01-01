# Отчёт: 5.1 — Live Preview Markdown

## Итог

Статус: выполнено. PR #49 влит 1 января 2027 года в `main` коммитом
`d1ce0e4`; CI на merge-коммите завершился успешно (`ci-ok` job
`164324191852`). Прежний статус «частично» устарел и исправлен задачей 5.2-fix.

## Что сделано

- 5.1.1: добавлена live-стилизация заголовков, форматирования, кода, цитат,
  ссылок и горизонтальных линий; маркеры раскрываются на строках с курсором или
  выделением.
- 5.1.2: добавлены `EditorOptions.livePreview` (по умолчанию `true`) и
  `EditorHandle.setLivePreview(enabled)`. Замена маркеров не меняет Y.Text или
  clipboard; диапазоны ограничены видимой областью, композиция IME замораживает
  декорации до завершения.
- 5.1.3: добавлены тесты синтаксических диапазонов, API, read-only, IME и
  отображения всех 122 Markdown-файлов корпуса. Chromium E2E проверяет
  исходную Markdown-разметку в clipboard и undo/redo.
- 5.1.4: добавлены rich Markdown benchmark и четыре скриншота светлой/тёмной
  темы.
- Документация обновлена в README редактора, CHANGELOG, плане и ADR-0006;
  добавлен ADR-0025.

## Изменённые файлы

Базовая ветка: `origin/main` на `98d2286`.
`git log --oneline origin/main..HEAD` перед отдельным commit отчёта:
`80b52eb feat(editor): add live Markdown preview`.
`git diff --stat origin/main`: 20 files changed, 1 354 insertions(+), 35 deletions(-).

Изменения сгруппированы: публичный API и плагины редактора; unit/jsdom и
Playwright-тесты; benchmark; ADR, README, CHANGELOG и план; четыре PNG в
`docs/stages/5/screens/`.

## Как проверить

- `pnpm test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm typecheck`
- `pnpm build`
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check`
- `pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts playground/e2e/editor.spec.ts --retries=0`
- `pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts playground/e2e/editor.spec.ts --grep "live previews Markdown" --repeat-each=20 --retries=0 --workers=1`
- Android из `apps/android`: `bash ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest`

## Результаты проверок

- `pnpm test`: прошло, 643 теста (core 288, tokens 24, editor 142,
  editor-host 4, desktop 185).
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build`: прошли.
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check`: прошли;
  нарушений использования токенов — 0, проверено 266 пар контраста, 13
  существующих исключений. Вторичный текст на `bg-editor`: 5,16:1 в светлой и
  6,81:1 в тёмной теме.
- Chromium editor E2E: 9 passed, 1 условно пропущен (захват скриншотов
  запускается отдельно). Целевой тест Live Preview повторён 20 раз: 20 passed.
- Desktop E2E без тяжёлого storage benchmark: 44 passed. Rich Markdown
  benchmark на документе 130k символов повторён трижды: 3 passed; худшие
  измеренные P95 — открытие 31,3 мс, ввод 14,9 мс, перемещение курсора 14,8 мс;
  кадров длиннее 33 мс — 0.
- Размер bundle: 349 998 байт / gzip 112 609 байт против 342 646 / gzip
  110 399 байт из отчёта 4.3f: рост 2,15% / 2,00%, в допуске 8%.
- Android Rustore и Google Play assemble/unit tests: `BUILD SUCCESSFUL`.
  Скрипт `apps/android/scripts/check-no-google-in-rustore.sh` не запустился,
  поскольку вызывает неисполняемый `./gradlew`; эквивалентная проверка
  `rustoreReleaseRuntimeClasspath` через `bash ./gradlew` завершилась успешно,
  Google-зависимостей не найдено.
- `git clean -xfd` намеренно не запускался: команда удаляет все игнорируемые и
  неотслеживаемые файлы рабочего дерева.
- В CI на merge-коммите PR #49 успешно завершились `ts`, `android`,
  `schema-compat-3.27`, `editor-e2e`, `desktop-e2e`, `package-linux`,
  `package-windows` и `ci-ok`.

## Отклонения и принятые решения

- Маркеры fenced code block остаются видимыми, приглушёнными и компактными:
  их скрытие могло бы менять геометрию строк и навигацию курсора.
- Подсветка синтаксиса языков внутри fenced code block не добавлялась.
- Для Android Gradle wrapper вызывался через `bash`, так как сам wrapper не
  имеет executable bit; файлы wrapper и guard-скрипт не менялись.

## Не сделано

- Нет; PR #49 влит и CI на merge-коммите прошёл.

## Новые зависимости

Нет.

## Вопросы и риски

- Отчёт обновлён: прежний статус «частично» не учитывал последующее завершение
  PR #49.
