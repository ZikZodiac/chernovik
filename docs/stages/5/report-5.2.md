# Отчёт: 5.2 — Списки и чекбоксы

## Итог

Статус: частично. Реализация и локальные критерии приёмки проверены; ветка
ещё не отправлена, PR и требуемые три последовательных CI-прогона не выполнены.

## Что сделано

- 5.2.1: добавлены видимые маркеры списков с вложенными уровнями 1–8,
  нумерованные маркеры и виджеты задач; исходный Markdown остаётся в документе.
- 5.2.2: реализованы Enter/Shift+Enter, выход из пустого пункта, Tab/Shift+Tab,
  Backspace, продолжение цитаты и обычное поведение Enter/Tab в блоке кода.
- 5.2.3: добавлена команда `toggleTask` и Mod+Enter; переключение чекбокса
  выполняется одной undo-транзакцией, работает в read-only и сохраняет позицию.
- 5.2.4: добавлены unit/property и Chromium/Desktop e2e-проверки, включая
  копирование исходного Markdown, счётчик задач, сохранение и повторное открытие.
- 5.2.5: добавлен benchmark на заметке 130 000 символов и скриншоты обеих тем.
- Документы обновлены: ADR-0006, новый ADR-0026, план и CHANGELOG.

## Изменённые файлы

Рабочая ветка: `stage-5/5.2-lists`, основана на `origin/main` после merge PR #49
(базовый commit `d1ce0e4`).

Implementation commit: `752e9bd feat(editor): add Markdown lists and task checkboxes`.
На момент этого commit `git log --oneline origin/main..HEAD` содержал эту запись,
а `git diff --stat origin/main` — 21 файл, 1 784 вставки и 34 удаления.

Изменения сгруппированы: list decorations и клавиатурные команды редактора;
unit/e2e тесты; интеграция Desktop-счётчика задач; ADR, план, CHANGELOG и два
скриншота в `docs/stages/5/screens/`.

Размер бандла: 359 337 байт / gzip 114 702 байта. База после 5.1:
349 998 байт / gzip 112 609 байт. Рост 2,67% / 1,86%, в допуске PR 2 ≤ 5%.

## Как проверить

- `pnpm test`
- `pnpm lint`
- `pnpm format:check`
- `pnpm typecheck && pnpm build`
- `pnpm tokens:lint && pnpm contrast:check && pnpm tokens:check`
- `pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep "edits nested, ordered, quoted, and task lists" --repeat-each=20 --workers=1 --retries=0`
- `pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --retries=0 --workers=1`
- `CAPTURE_LISTS=1 pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep "captures nested lists and tasks"`
- `pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep "benchmarks list editing" --repeat-each=3 --workers=1 --retries=0`
- `pnpm --filter @chernovik/desktop run build:e2e`
- `pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep "opens, edits, saves, and restores notes" --repeat-each=20 --workers=1 --retries=0`
- `cd apps/android && bash ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest`

## Результаты проверок

- `pnpm test`: прошло, 769 тестов — core 288, tokens 24, editor 268,
  editor-host 4, desktop 185.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck && pnpm build`:
  пройдены.
- `pnpm tokens:lint && pnpm contrast:check && pnpm tokens:check`: пройдены;
  нарушений токенов — 0, проверено 266 пар контраста, 13 известных исключений.
- Editor Chromium e2e списков повторён 20 раз: 20 passed. Скриншотная проверка
  геометрии переноса прошла; скриншоты светлой и тёмной темы обновлены.
- Полный Editor Chromium e2e: 13 passed, 2 ожидаемо skipped (два сценария
  захвата скриншотов запускаются отдельно).
- Benchmark (3 прогона финальной версии, 130 000 символов): input P95 — 3,61 /
  2,85 / 6,10 мс; Enter→кадр P95 — 15,8 / 15,9 / 15,7 мс; checkbox→кадр P95 —
  14,3 / 13,7 / 14,3 мс. Все значения ниже порогов 20 / 30 / 50 мс.
- Desktop e2e проверки сохранения, счётчика задач и повторного открытия:
  20 passed. Первичный запуск выявил неверное ожидание теста о показе нулевого
  счётчика; навигация скрывает нулевой count, как и для других разделов.
  Проверка скорректирована, пустое состояние раздела задач подтверждается.
- Android assemble и unit tests для Rustore/Google Play: `BUILD SUCCESSFUL`.
  Скрипт `bash apps/android/scripts/check-no-google-in-rustore.sh` не прошёл:
  он вызывает неисполняемый `./gradlew`. Эквивалентный `rustoreReleaseRuntimeClasspath`
  через `bash ./gradlew` проверен отдельно; Google-зависимостей нет.
- `git clean -xfd` намеренно не запускался: удалил бы все игнорируемые и
  неотслеживаемые файлы рабочего дерева.
- Push, PR и GitHub Actions для этой ветки ещё не выполнены; `ci-ok` не проверен.

## Отклонения и принятые решения

- Маркеры-виджеты позиционируются абсолютно, чтобы не влиять на перенос текста;
  глубина и hanging indent задаются токенными line decorations.
- В Desktop e2e нулевой счётчик ожидается скрытым согласно текущей навигации;
  пустое состояние проверяется переходом в раздел задач.
- Guard-скрипт Google-зависимостей не менялся; использован эквивалентный вызов
  Gradle wrapper через `bash`, поскольку у wrapper отсутствует executable bit.

## Не сделано

- Push ветки, создание PR и три последовательных успешных `ci-ok` на одном SHA.
- `git clean -xfd` и полный Desktop e2e suite; запущен целевой Desktop e2e,
  который покрывает сценарий этой задачи.

## Новые зависимости

Нет.

## Вопросы и риски

- Перед завершением требуется открыть PR и подтвердить CI; статус готовности
  остаётся частичным до трёх успешных прогонов.
