# Отчёт: 3.5–3.6. Desktop UI kit и доступность

## Итог

Статус: готово. Реализованы библиотека компонентов Desktop, доступность, визуальный dev-каталог, проверка контраста и устранено краткое появление скрытой панели при запуске. [PR #25](https://github.com/ZikZodiac/chernovik/pull/25) открыт из ветки `stage-3/3.5-3.6-components-a11y`; PR 3.7 не начат и ожидает слияния этого PR.

## Что сделано

- **3.5 — компоненты:** добавлены Button, IconButton, Input, Tooltip, Menu, Popover, Dialog, Chip, ListItem и Toast; компоненты используют токены и не вызывают IPC. Добавлены варианты и интерактивные состояния, управление клавиатурой, тесты и каталог со светлой/тёмной темами.
- **3.6 — доступность:** добавлены skip link и landmarks, видимый общий focus ring, управление меню с клавиатуры и восстановление фокуса, доступные имена и состояния; скрытые панели отсутствуют в DOM, `prefers-reduced-motion` отключает анимации.
- Начальная раскладка передаётся из main через preload и валидируется до первого рендера; `layout:get` сохранён. В production отключены DevTools и их горячие клавиши.
- Добавлены скрипт WCAG-проверки 120 пар токенов и CI шаг `contrast:check`. Токены не менялись; 24 существующих нарушения оформлены как предупреждения, ожидающие решения по дизайну.
- Строгая CSP сохранена: Vite собирает шрифты отдельными локальными assets. Обновлены ADR-0011, README Desktop, CHANGELOG и скриншоты.

## Изменённые файлы

Изменения сгруппированы в библиотеке UI и каталоге, начальной раскладке Electron, проверке контраста, тестах и e2e, CI, документации и скриншотах.

### `git log --oneline origin/main..HEAD -- . ':!docs/stages/3/report-3.5-3.6.md'`

```text
04febb0 feat(desktop): add component kit and accessibility
```

### `git diff --stat origin/main...HEAD -- . ':!docs/stages/3/report-3.5-3.6.md'`

```text
 .github/workflows/ci.yml                           |   3 +
 CHANGELOG.md                                       |   3 +
 apps/desktop/README.md                             |  10 +
 apps/desktop/e2e/shell.spec.ts                     | 155 +++++-
 apps/desktop/package.json                          |   3 +-
 apps/desktop/src/main/index.ts                     |  27 +-
 apps/desktop/src/preload/index.ts                  |   3 +
 apps/desktop/src/preload/layout-arguments.ts       |  37 ++
 apps/desktop/src/renderer/fonts.css                |  16 +-
 apps/desktop/src/renderer/global.d.ts              |   9 +
 apps/desktop/src/renderer/styles.css               |  26 +-
 apps/desktop/src/renderer/ui/App.tsx               | 184 ++++----
 apps/desktop/src/renderer/ui/ComponentCatalog.tsx  | 225 +++++++++
 apps/desktop/src/renderer/ui/Notice.tsx            |  19 -
 apps/desktop/src/renderer/ui/kit/Button.tsx        |  35 ++
 apps/desktop/src/renderer/ui/kit/Chip.tsx          |  43 ++
 apps/desktop/src/renderer/ui/kit/Dialog.tsx        |  95 ++++
 apps/desktop/src/renderer/ui/kit/IconButton.tsx    |  39 ++
 apps/desktop/src/renderer/ui/kit/Input.tsx         |  63 +++
 apps/desktop/src/renderer/ui/kit/ListItem.tsx      |  56 +++
 apps/desktop/src/renderer/ui/kit/Menu.tsx          | 191 ++++++++
 apps/desktop/src/renderer/ui/kit/Popover.tsx       |  74 +++
 apps/desktop/src/renderer/ui/kit/Toast.tsx         | 123 +++++
 apps/desktop/src/renderer/ui/kit/Tooltip.tsx       |  94 ++++
 apps/desktop/src/renderer/ui/kit/anchor.ts         |  10 +
 apps/desktop/src/renderer/ui/kit/index.ts          |  10 +
 apps/desktop/src/renderer/ui/kit/kit.css           | 523 +++++++++++++++++++++
 apps/desktop/src/renderer/ui/useLayoutState.ts     |  10 +-
 apps/desktop/src/shared/contrast.ts                | 199 ++++++++
 apps/desktop/src/shared/ipc.ts                     |   1 +
 apps/desktop/src/shared/strings.ts                 |  59 +++
 apps/desktop/test/app.test.tsx                     |  54 ++-
 apps/desktop/test/contrast.test.ts                 |  17 +
 apps/desktop/test/layout-arguments.test.ts         |  46 ++
 apps/desktop/test/ui-kit.test.tsx                  | 423 +++++++++++++++++
 docs/adr/0011-desktop-components-and-accessibility.md |  50 ++
 docs/stages/3/screens/component-catalog-dark.png   | Bin 0 -> 102369 bytes
 docs/stages/3/screens/component-catalog-light.png  | Bin 0 -> 101633 bytes
 .../stages/3/screens/desktop-navigation-hidden.png | Bin 26074 -> 18469 bytes
 package.json                                       |   3 +-
 scripts/check-contrast.ts                          |  50 ++
 41 files changed, 2863 insertions(+), 125 deletions(-)
```

## Как проверить

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check
pnpm contrast:check
pnpm test
ELECTRON_MAJOR_VER=45 ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron pnpm build
pnpm --filter @chernovik/editor e2e
ELECTRON_MAJOR_VER=45 ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron pnpm --filter @chernovik/desktop e2e
(cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest :app:lintRustoreDebug :app:lintGooglePlayDebug)
apps/android/scripts/check-no-google-in-rustore.sh
bash scripts/schema-compat-3.27.sh
git diff --check
```

Проверка production bundle:

```sh
if grep -Eq 'catalog=1|dev-catalog-link' apps/desktop/out/renderer/assets/index-*.js; then
  printf '%s\n' 'Unexpected production catalog marker'
  exit 1
else
  printf '%s\n' 'Production bundle contains no catalog route or link markers'
fi
```

## Результаты проверок

| Команда                                                           | Результат                                                                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                  | Успешно на baseline; lockfile не менялся.                                                                                          |
| `pnpm typecheck`                                                  | Успешно для всех workspace-пакетов.                                                                                                |
| `pnpm lint`                                                       | Успешно для workspace.                                                                                                             |
| `pnpm format:check`                                               | Успешно для workspace.                                                                                                             |
| `pnpm tokens:check`                                               | Успешно; generated tokens совпадают с `tokens.json`.                                                                               |
| `pnpm contrast:check`                                             | Успешно: проверено 120 пар, 24 известных исключения выведены предупреждениями.                                                     |
| `pnpm test`                                                       | Успешно: 456 тестов — core 268, tokens 9, Desktop 47, editor 128, editor-host 4.                                                   |
| `pnpm build` с `ELECTRON_MAJOR_VER=45` и `ELECTRON_EXEC_PATH=...` | Успешно для всех workspace-пакетов.                                                                                                |
| Production bundle entry-point check                               | Успешно: в JS bundle отсутствуют маркеры `catalog=1` и `dev-catalog-link`; production-route дополнительно проверяется unit-тестом. |
| `pnpm --filter @chernovik/editor e2e`                             | Успешно: 10/10 Chromium e2e, включая ограничение median typing <50 ms.                                                             |
| `pnpm --filter @chernovik/desktop e2e`                            | Успешно: 10/10 Electron e2e, включая каталог в обеих темах и keyboard interaction.                                                 |
| Android build/test/lint для RuStore и Google Play                 | Успешно: `BUILD SUCCESSFUL` для всех шести задач.                                                                                  |
| `apps/android/scripts/check-no-google-in-rustore.sh`              | Успешно: `No Google dependencies found in rustoreReleaseRuntimeClasspath.`                                                         |
| `bash scripts/schema-compat-3.27.sh`                              | Успешно: SQLite 3.27 schema/FTS checks пройдены; SQLite 3.26 ожидаемо отклоняет `remove_diacritics=2`.                             |
| `git diff --check`                                                | Успешно.                                                                                                                           |
| PR #25 CI                                                         | [Run 50967856127](https://github.com/ZikZodiac/chernovik/actions/runs/50967856127) успешно прошёл: все шесть jobs.                 |

## Отклонения и принятые решения

- Известные контрастные нарушения не исправлялись изменением токенов без решения владельца дизайн-системы; все 24 пары явно перечислены в ADR-0011.
- Electron build и e2e требуют локальные `ELECTRON_MAJOR_VER` и `ELECTRON_EXEC_PATH` из-за текущего pnpm layout; зависимости и lockfile не менялись.
- `xvfb-run` в среде отсутствует; Desktop e2e запускался на доступном `DISPLAY=:0` и прошёл полностью.
- Первый параллельный запуск editor e2e столкнулся с lock другой одновременной Vite-сборки Android editor host. Повторный запуск editor e2e отдельно завершился успешно.
- `git clean -xfd` не запускался: команда удаляет untracked файлы проекта; проверки выполнялись в текущем checkout. Чистый CI checkout здесь не имитировался.

## Не сделано

Задача 3.7 (упаковка) не входит в этот PR и не начата; отдельная ветка/PR ожидают слияния PR 3.5–3.6.

## Новые зависимости

Нет.

## Вопросы и риски

24 контрастные пары текущих токенов ждут решения по дизайну; подробный перечень находится в ADR-0011.
