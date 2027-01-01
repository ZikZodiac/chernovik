# Отчёт: 5.2 — Списки и чекбоксы

## Итог

Статус: задача 5.2 и исправление 5.2-fix выполнены. Локальные проверки
пройдены; на исходном коммите исправления `27fae04` все проверки GitHub CI
успешны после повторного запуска. PR #50 открыт и не мержился.

## Что сделано

- 5.2.1: добавлены видимые маркеры списков с вложенными уровнями 1–8,
  нумерованные маркеры и виджеты задач; исходный Markdown остаётся в документе.
- 5.2.2: реализованы Enter/Shift+Enter, выход из пустого пункта, Tab/Shift+Tab,
  Backspace, продолжение цитаты и обычное поведение Enter/Tab в блоке кода.
- 5.2.3: добавлена команда `toggleTask` и Mod+Enter; переключение чекбокса
  выполняется одной undo-транзакцией, работает в read-only и сохраняет позицию.
- Исправлена область зачёркивания выполненной задачи: строка продолжения без
  чекбокса больше не перечёркивается вместе с задачей.
- 5.2.4: добавлены unit/property и Chromium/Desktop e2e-проверки, включая
  копирование исходного Markdown, счётчик задач, сохранение и повторное открытие.
- 5.2.5: добавлен benchmark на заметке 130 000 символов и скриншоты обеих тем.
- Документы обновлены: ADR-0006, новый ADR-0026, план и CHANGELOG.
- 5.2-fix: Enter на пустом вложенном пункте поднимает на один уровень,
  сохраняя маркер (и `[ ]` для задач); номер берётся у непосредственного
  родителя. Пустой пункт верхнего уровня очищается, цитата остаётся.
- 5.2-fix: Backspace снимает только `[ ] ` задачи, затем обычный Backspace
  поднимает вложенный пункт или удаляет маркер верхнего уровня. Каждое
  преобразование Enter изолировано в истории undo.
- 5.2-fix: маркеры и чекбоксы привязаны к висячему отступу текста; проверены
  одинаковый зазор на уровнях 1–4, номера `1.`/`10.`, цитаты и вертикальное
  положение чекбокса.
- 5.2-fix: скриншоты `5.2-fix-light.png` и `5.2-fix-dark.png` сняты из
  настоящего Electron Desktop-окна на заметке с уровнями 1–8, номерами,
  задачами, цитатой и длинным переносом.
- В `report-5.1.md` исправлен устаревший статус «частично»: PR #49 влит, а CI
  на merge-коммите успешно завершился.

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
- `pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep "steps empty quoted|handles Backspace" --repeat-each=20 --retries=0 --workers=1`
- `pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --retries=0 --workers=1`
- `pnpm --filter @chernovik/desktop run build:e2e`
- `CAPTURE_DESKTOP_LISTS=1 pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep "captures nested lists in the real Desktop window" --retries=0 --workers=1`
- `pnpm --filter @chernovik/desktop run build:e2e`
- `pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep "opens, edits, saves, and restores notes" --repeat-each=20 --workers=1 --retries=0`
- `cd apps/android && bash ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest`
- `pnpm --filter @chernovik/editor exec vitest run --config ../../vitest.config.ts --project editor test/decorations.test.ts`

## Результаты проверок

- `pnpm test`: прошло, 769 тестов — core 288, tokens 24, editor 268,
  editor-host 4, desktop 185.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck && pnpm build`:
  пройдены.
- `pnpm tokens:lint && pnpm contrast:check && pnpm tokens:check`: пройдены;
  нарушений токенов — 0, проверено 266 пар контраста, 13 известных исключений.
- Editor Chromium e2e списков повторён 20 раз: 20 passed. Скриншотная проверка
  геометрии переноса прошла; скриншоты светлой и тёмной темы обновлены.
- Регрессионный тест подтвердил, что зачёркивание checked task теперь
  ограничено исходной строкой чекбокса; целевой файл декораций: 127 passed.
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
- Первый CI-прогон завершился ошибкой в Desktop e2e: таймаут tooltip в
  autosave-сценарии; перемещение тега прошло на автоматическом retry.
  Autosave-сценарий локально прошёл. Затем три последовательных прогона
  `ci-ok` на одном SHA завершились успешно (job IDs
  `164363665578`, `164365009457`, `164366813526`); все jobs, включая полный
  Desktop e2e suite, прошли на SHA `615ffeb`. После исправления зачёркивания
  все CI jobs, включая полный Desktop e2e suite, прошли на SHA `f3e3e22`
  (`ci-ok` job `164372207953`).
- Ветка отправлена, PR #50 открыт; merge не выполнялся.

## Отклонения и принятые решения

- Маркеры-виджеты позиционируются абсолютно, чтобы не влиять на перенос текста;
  глубина и hanging indent задаются токенными line decorations.
- В Desktop e2e нулевой счётчик ожидается скрытым согласно текущей навигации;
  пустое состояние проверяется переходом в раздел задач.
- Guard-скрипт Google-зависимостей не менялся; использован эквивалентный вызов
  Gradle wrapper через `bash`, поскольку у wrapper отсутствует executable bit.

## Не сделано

- `git clean -xfd` намеренно не выполнялся, чтобы не удалять игнорируемые и
  неотслеживаемые файлы рабочего дерева.

## Новые зависимости

Нет.

## Вопросы и риски

Нет. PR #50 оставлен открытым согласно требованиям; мержить его не нужно.

## Дополнение 5.2-fix

### Результаты проверок

- `pnpm test`: прошло, 770 тестов — core 288, tokens 24, editor 269,
  editor-host 4, desktop 185.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck && pnpm build`:
  пройдены.
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check`: пройдены;
  сгенерированные токены совпадают, нарушений токенов — 0, проверено 266 пар
  контраста, 13 известных исключений.
- Enter/Backspace Chromium e2e с `--repeat-each=20 --retries=0`: 40 passed
  (по 20 каждого сценария). Полный Editor Chromium e2e: 16 passed, 2
  пропущены (отдельный захват скриншотов песочницы).
- Геометрия в Chromium измерена через `getBoundingClientRect`: зазор
  одинаков с точностью до 1 px для уровней 1–4, включая `1.` и `10.`;
  подтверждены колонка и вертикальное выравнивание чекбокса и отсутствие
  наложения маркеров в цитате.
- Benchmark списка на 130 000 символов, 3 прогона: ввод P95 — 11,01 / 15,64 /
  14,65 мс; Enter→кадр P95 — 21,8 / 21,9 / 23,0 мс; checkbox→кадр P95 — 12,1 /
  10,1 / 9,9 мс. Все ниже прежних порогов 20 / 30 / 50 мс.
- Реальный Electron Desktop screenshot e2e: 1 passed; оба PNG сохранены в
  `screens/5.2-fix-light.png` и `screens/5.2-fix-dark.png`.

![Списки в Desktop, светлая тема](./screens/5.2-fix-light.png)

![Списки в Desktop, тёмная тема](./screens/5.2-fix-dark.png)

- Размер `editor.iife.js`: 359 970 байт / gzip 114 635 байт против базы 5.1
  349 998 / 112 609 байт; рост 2,85% / 1,80%, в допуске +5%.
- `git clean -xfd` не запускался: команда удаляет игнорируемые и
  неотслеживаемые файлы; состояние рабочего дерева до начала было чистым.

### Изменения и статус CI

- Обновлён ADR-0026 и CHANGELOG; новых зависимостей нет.
- Отчёт 5.1 обновлён: PR #49 (`d1ce0e4`) влит, `ci-ok` job
  `164324191852` завершился успешно.
- Исправление отправлено в существующий PR #50; merge не выполнялся.
- На коммите `27fae04` полный CI прошёл при повторном запуске workflow
  `53084898582` (attempt 4): `desktop-e2e` job `164394134169`,
  `ci-ok` job `164395389753`; все обязательные jobs зелёные. Первый запуск
  этого коммита завершился неуспешно из-за таймаута tooltip в autosave E2E и
  таймаута теста перемещения тега; локально после `build:e2e` оба сценария
  прошли (`2 passed`). Настройки retries не менялись. Три зелёных `ci-ok`
  ранее относились к SHA `615ffeb`; окончательные jobs на SHA отчёта указаны
  в проверках PR и в итоговом ответе.
