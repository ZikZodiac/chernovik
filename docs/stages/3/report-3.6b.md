# Отчёт: 3.6b. Исправление контраста токенов

## Итог

Статус: готово. Контраст токенов и их применений исправлен; PR [#26](https://github.com/ZikZodiac/chernovik/pull/26) открыт в `main`, не слит. CI run [50983723388](https://github.com/ZikZodiac/chernovik/actions/runs/50983723388) прошёл; все шесть jobs, включая `ci-ok`, зелёные.

## Что сделано

- **A — значения:** обновлены `text-secondary` (светлая `#6B6862`, тёмная `#A3A199`) и светлые `success` (`#1E7040`), `warning` (`#8F5409`), `error` (`#BF2F2F`), `info` (`#2D6C92`). Добавлен `border-control`: светлая `#85817A`, тёмная `#807D76`. Перегенерированы CSS, TypeScript и Kotlin токены.
- **B — применение:** аудит проверяет белый `text-on-accent` на трёх `accent-solid*` заливках в обеих темах с порогом 4.5:1; пары на `accent-primary`/`accent-hover` удалены. Обнаруженные белые надписи на этих не предназначенных для заливки токенах исправлены в preview; другие применения не найдены. Primary Button Desktop уже использовал `accent-solid*`.
- **C — исключения:** осталось 13 низкоконтрастных пар: 6 декоративных `border-subtle` и 7 тёмных состояний заливки. У каждой в проверке есть причина. Добавлены и проверены контрасты `border-control` не ниже 3:1 на canvas/surface/subtle обеих тем; интерактивные границы переведены на него.
- Обновлены ADR-0011, README токенов, CHANGELOG и скриншоты оболочки и каталога в светлой/тёмной темах. По скриншотам: низкоприоритетный текст стал темнее, рамки полей и Chip заметнее; иерархия вторичного текста с основным сохраняется. Основная заливка кнопки уже была насыщенной `accent-solid`, поэтому её оттенок в каталоге не изменился.

## Изменённые файлы

Реализация зафиксирована коммитом `9b04a48`; отчёт добавляется отдельным docs-коммитом. Ниже diffstat реализации относительно `origin/main` до добавления этого отчёта:

### `git log --oneline origin/main..HEAD`

```text
9b04a48 fix(tokens): meet contrast thresholds
```

### `git diff --stat origin/main...HEAD`

```text
 CHANGELOG.md                                       |   1 +
 .../java/app/chernovik/notes/ui/ChernovikTheme.kt  |   4 +-
 apps/desktop/src/renderer/styles.css               |   4 +-
 apps/desktop/src/renderer/ui/kit/kit.css           |   8 +-
 apps/desktop/src/shared/contrast.ts                | 184 +++++++++++++++------
 apps/desktop/test/contrast.test.ts                 |  25 +++
 .../0011-desktop-components-and-accessibility.md   |  51 +++---
 docs/stages/3/screens/component-catalog-dark.png   | Bin 102369 -> 103060 bytes
 docs/stages/3/screens/component-catalog-light.png  | Bin 101633 -> 102182 bytes
 docs/stages/3/screens/desktop-dark.png             | Bin 35679 -> 35739 bytes
 docs/stages/3/screens/desktop-light.png            | Bin 35940 -> 35999 bytes
 .../stages/3/screens/desktop-navigation-hidden.png | Bin 18469 -> 18576 bytes
 packages/editor/playground/playground.css          |   2 +-
 packages/tokens/README.md                          |  43 ++---
 packages/tokens/contrast-baseline.json             |  22 +--
 .../tokens/generated/kotlin/ChernovikTokens.kt     |  15 +-
 packages/tokens/generated/preview.html             |   3 +-
 packages/tokens/generated/tokens.css               |  17 +-
 packages/tokens/generated/tokens.ts                |  16 +-
 packages/tokens/scripts/generate.ts                |  73 ++++----
 packages/tokens/test/tokens.test.ts                |  66 ++++++--
 packages/tokens/tokens.json                        |  11 +-
 scripts/check-contrast.ts                          |   4 +-
 23 files changed, 352 insertions(+), 197 deletions(-)
```

## Как проверить

Из корня репозитория:

```sh
pnpm contrast:check
pnpm --filter @chernovik/tokens generate
pnpm tokens:check
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
ELECTRON_MAJOR_VER=45 ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron pnpm build
ELECTRON_MAJOR_VER=45 ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron pnpm --filter @chernovik/desktop e2e
pnpm --filter @chernovik/editor e2e
(cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:lintRustoreDebug :app:lintGooglePlayDebug)
apps/android/scripts/check-no-google-in-rustore.sh
git diff --check
```

## Результаты проверок

| Команда                                                                                                                                                               | Результат                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `pnpm contrast:check`                                                                                                                                                 | Пройдена: 122 пары; 13 согласованных исключений с причинами, ошибок и предупреждений «ждёт решения по дизайну» нет.         |
| `pnpm tokens:check`                                                                                                                                                   | Пройдена: generated CSS, TypeScript и Kotlin совпадают с `tokens.json`.                                                     |
| `pnpm typecheck`                                                                                                                                                      | Успешно для workspace.                                                                                                      |
| `pnpm lint`                                                                                                                                                           | Успешно для workspace.                                                                                                      |
| `pnpm format:check`                                                                                                                                                   | Успешно для workspace.                                                                                                      |
| `pnpm test`                                                                                                                                                           | Успешно: 459 тестов (core 268, tokens 11, Desktop 48, editor 128, editor-host 4).                                           |
| `ELECTRON_MAJOR_VER=45 ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron pnpm build`                           | Успешно для workspace.                                                                                                      |
| `ELECTRON_MAJOR_VER=45 ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron pnpm --filter @chernovik/desktop e2e` | Успешно: 10/10 Electron e2e; обновлены screenshot PNG.                                                                      |
| `pnpm --filter @chernovik/editor e2e`                                                                                                                                 | Успешно: 10/10 Chromium e2e.                                                                                                |
| Android assemble/test/lint для RuStore и Google Play                                                                                                                  | `BUILD SUCCESSFUL`; Rustore unit-тесты и lint обоих flavors прошли.                                                         |
| `apps/android/scripts/check-no-google-in-rustore.sh`                                                                                                                  | `No Google dependencies found in rustoreReleaseRuntimeClasspath.`                                                           |
| `git diff --check`                                                                                                                                                    | Успешно.                                                                                                                    |
| PR #26 CI                                                                                                                                                             | [Run 50983723388](https://github.com/ZikZodiac/chernovik/actions/runs/50983723388) прошёл; все шесть jobs, включая `ci-ok`. |

## Отклонения и принятые решения

- Указанная в задаче root-команда `pnpm tokens:generate` не определена в `package.json`. Токены сгенерированы штатной `pnpm --filter @chernovik/tokens generate`; root alias не добавлялся.
- Скрипт не проверяет более низкий контраст самих цветов заливки на окружающий фон для тёмных состояний согласно согласованному исключению; белый текст на каждой заливке проверяется отдельно с порогом 4.5:1.
- `git clean -xfd` не запускался: он удаляет все неотслеживаемые файлы checkout. Манифесты зависимостей не менялись, установленные зависимости использованы без переустановки.

## Не сделано

Нет.

## Новые зависимости

Нет.

## Вопросы и риски

Нет. `docs/design` не менялся; Android generated palette включает `borderControl`.
