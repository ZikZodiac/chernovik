# Отчёт: 3.1–3.2. Каркас Electron и темы

## Итог

Статус: готово. Реализованы безопасное Electron-окно, типизированный IPC, темы, токены, локальные шрифты и иконки; добавлены проверки и CI job `desktop-e2e`. Все локальные проверки, включая Android, SQLite schema compatibility и editor e2e, прошли.

## Что сделано

- **3.1 — каркас:** добавлена сборка main/preload/renderer через electron-vite, React оболочка, строгие TypeScript-конфигурации и команды `dev`, `build`, `start`, `typecheck`, `lint`, `test`, `e2e`.
- **3.1 — безопасность:** sandbox, context isolation, запрет Node.js в renderer, проверка CSP для `app://bundle`, блокирование внешней навигации, окон, запросов и разрешений, единственный экземпляр приложения.
- **3.1 — IPC и настройки:** схемы запросов/ответов/event в `src/shared/ipc.ts`, проверки в preload и main, типизированные ошибки; `SettingsStore` с атомарной записью и резервной копией повреждённого файла.
- **3.1 — окно и интерфейс:** меню с нативными ролями, начальный размер 1280×800 и минимум 960×600, сохранение/восстановление позиции и размера, оболочка с версиями и переключателем тем.
- **3.2 — визуальная система:** workspace CSS-токены, системная/светлая/тёмная темы без перезагрузки, локальные Inter и JetBrains Mono с кириллическими подмножествами, обёртка `Icon` на Lucide, глобальные стили.
- Добавлены unit/component/e2e тесты, ADR-0009, README Desktop, запись в CHANGELOG, Dependabot и CI job `desktop-e2e`, включённый в `ci-ok`.

Скриншоты:

- [Светлая тема](./screens/desktop-light.png)
- [Тёмная тема](./screens/desktop-dark.png)

## Изменённые файлы

Изменения сгруппированы по Electron-каркасу и тестам в `apps/desktop/`, конфигурации зависимостей/CI, ADR-0009, CHANGELOG и двум PNG-скриншотам. Дифф ниже зафиксирован после кодового коммита, до отдельного коммита этого отчёта.

### `git log --oneline origin/main..HEAD`

```text
23dcad0 feat(desktop): add secure Electron shell and themes
```

### `git diff --stat origin/main...HEAD`

```text
 .github/dependabot.yml                         |    3 +
 .github/workflows/ci.yml                       |   64 +-
 .gitignore                                     |    3 +
 CHANGELOG.md                                   |    1 +
 apps/desktop/README.md                         |    5 +
 apps/desktop/e2e/shell.spec.ts                 |  380 ++++++++
 apps/desktop/electron.vite.config.ts           |   52 ++
 apps/desktop/package.json                      |   38 +-
 apps/desktop/playwright.config.ts              |   16 +
 apps/desktop/src/index.ts                      |    1 -
 apps/desktop/src/main/atomic-json.ts           |   10 +
 apps/desktop/src/main/index.ts                 |  295 ++++++
 apps/desktop/src/main/ipc-handlers.ts          |  150 +++
 apps/desktop/src/main/menu.ts                  |   62 ++
 apps/desktop/src/main/protocol.ts              |   71 ++
 apps/desktop/src/main/settings-store.ts        |   70 ++
 apps/desktop/src/main/window-state.ts          |  119 +++
 apps/desktop/src/preload/index.ts              |  126 +++
 apps/desktop/src/renderer/fonts.css            |   93 ++
 apps/desktop/src/renderer/global.d.ts          |    9 +
 apps/desktop/src/renderer/index.html           |   14 +
 apps/desktop/src/renderer/main.tsx             |   17 +
 apps/desktop/src/renderer/styles.css            |  199 ++++
 apps/desktop/src/renderer/ui/App.tsx           |   82 ++
 apps/desktop/src/renderer/ui/Icon.tsx          |   19 +
 apps/desktop/src/renderer/ui/ThemeSwitcher.tsx |   59 ++
 apps/desktop/src/shared/ipc.ts                 |   91 ++
 apps/desktop/src/shared/security.ts            |    2 +
 apps/desktop/src/shared/strings.ts             |   27 +
 apps/desktop/test/icon.test.tsx                |   19 +
 apps/desktop/test/ipc.test.ts                  |   20 +
 apps/desktop/test/settings-store.test.ts       |   57 ++
 apps/desktop/test/smoke.test.ts                |    5 -
 apps/desktop/test/theme-switcher.test.tsx      |   56 ++
 apps/desktop/test/window-state.test.ts         |   39 +
 apps/desktop/tsconfig.e2e.json                 |   10 +
 apps/desktop/tsconfig.json                     |   14 +-
 apps/desktop/tsconfig.main.json                |   10 +
 apps/desktop/tsconfig.preload.json             |   10 +
 apps/desktop/tsconfig.renderer.json             |   16 +
 apps/desktop/tsconfig.test.json                |   11 +
 docs/adr/0009-desktop-shell-security.md        |   21 +
 docs/stages/3/screens/desktop-dark.png         |  Bin 0 -> 23743 bytes
 docs/stages/3/screens/desktop-light.png        |  Bin 0 -> 24205 bytes
 pnpm-lock.yaml                                 | 1162 +++++++++++++++++++++++-
 vitest.config.ts                               |    2 +-
 46 files changed, 3502 insertions(+), 28 deletions(-)
```

## Как проверить

Из корня репозитория:

```sh
pnpm --filter @chernovik/desktop dev
pnpm --filter @chernovik/desktop e2e
```

В `dev` запускается Electron с локальным Vite renderer; для e2e используется Electron и Playwright `_electron`.

## Результаты проверок

| Команда                                                                | Результат                                                                                                                                                                                                             |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                       | Успешно; lockfile актуален                                                                                                                                                                                            |
| `pnpm typecheck`                                                       | Успешно для всех workspace-пакетов                                                                                                                                                                                    |
| `pnpm lint`                                                            | Успешно                                                                                                                                                                                                               |
| `pnpm format:check`                                                    | Успешно                                                                                                                                                                                                               |
| `pnpm test`                                                            | Успешно: core 268, tokens 9, desktop 10, editor 128, editor-host 3 теста                                                                                                                                              |
| `pnpm tokens:check`                                                    | Успешно; generated tokens совпадают с `tokens.json`                                                                                                                                                                   |
| `pnpm build`                                                           | Успешно для всех workspace-пакетов                                                                                                                                                                                    |
| `pnpm --filter @chernovik/desktop e2e`                                 | Успешно: 3 теста; проверены webPreferences, стартовый/минимальный размер, темы и системное переключение, локальные шрифты, отсутствие внешних запросов, single instance, восстановление окна и повреждённые настройки |
| `pnpm --filter @chernovik/editor e2e`                                  | Успешно: 10 тестов                                                                                                                                                                                                    |
| `bash scripts/schema-compat-3.27.sh`                                   | Успешно; SQLite 3.27 schema/FTS проверена, ожидаемая ошибка SQLite 3.26 подтверждена                                                                                                                                  |
| Android Gradle build/tests/lint для `RustoreDebug` и `GooglePlayDebug` | `BUILD SUCCESSFUL`                                                                                                                                                                                                    |
| `apps/android/scripts/check-no-google-in-rustore.sh`                   | Успешно; Google-зависимости в RuStore не найдены                                                                                                                                                                      |
| `pnpm --filter @chernovik/desktop dev`                                 | Electron запущен; renderer вернул HTTP 200 и строгий CSP. Процесс остановлен после проверки                                                                                                                           |

E2E проверяет Electron `45.8.2` и major встроенного Node `24`; ADR фиксирует runtime Node `24.24.0`. Типы Node закреплены на `24.19.5` в Desktop и исключены из Renderer через отдельный tsconfig. Проверка размера окна подтверждает 1280×800 при старте и минимум 960×600. В production CSP не ослаблялся.

GitHub Actions на удалённом сервере отдельно не запускался: PR не создавался. Локально выполнены команды всех существующих проверок CI и добавленный Desktop e2e job.

## Отклонения и принятые решения

- Electron закреплён на стабильной версии `45.8.2`; для main/preload/renderer выбран разрешённый `electron-vite` `6.0.0`.
- React Vite plugin добавляет inline refresh preamble, несовместимый со строгим CSP. В dev отключён HMR вместо ослабления CSP; production CSP остался без исключений.
- Начальная тема передаётся через валидируемые `additionalArguments`, чтобы выставить `data-theme` до первой отрисовки без sync IPC и inline-скрипта.
- `@types/node@24.19.5` добавлен в Desktop после согласования; его major совпадает со встроенным Node Electron. Другие зависимости за пределами разрешённого списка не добавлялись.
- Electron runtime-бинарник устанавливается скриптом `install-electron`, поскольку pnpm не загрузил его автоматически в среде разработки; `electron-builder` не добавлялся.
- В тестовом проекте e2e используется X11 (`--ozone-platform=x11`) для детерминированного восстановления координат окна в Linux.

## Не сделано

Нет пунктов задачи 3.1–3.2. Три панели, верхняя панель, библиотека компонентов, доступность и упаковка остаются за пределами этой задачи.

## Новые зависимости

Все версии закреплены точно; лицензии считаны из метаданных установленных пакетов.

| Пакет                                 | Версия    | Лицензия   | Назначение                        |
| ------------------------------------- | --------- | ---------- | --------------------------------- |
| `electron`                            | `45.8.2`  | MIT        | Desktop runtime                   |
| `electron-vite`                       | `6.0.0`   | MIT        | Сборка main/preload/renderer      |
| `react`                               | `19.3.1`  | MIT        | UI                                |
| `react-dom`                           | `19.3.1`  | MIT        | React renderer                    |
| `@types/react`                        | `19.3.4`  | MIT        | Типы React                        |
| `@types/react-dom`                    | `19.3.0`  | MIT        | Типы React DOM                    |
| `@types/node`                         | `24.19.5` | MIT        | Типы main/preload и тестов        |
| `@vitejs/plugin-react`                | `6.3.1`   | MIT        | React в Vite                      |
| `zod`                                 | `4.6.7`   | MIT        | Валидация IPC                     |
| `@fontsource-variable/inter`          | `5.3.2`   | OFL-1.1    | Локальный интерфейсный шрифт      |
| `@fontsource-variable/jetbrains-mono` | `5.3.1`   | OFL-1.1    | Локальный моноширинный шрифт      |
| `lucide-react`                        | `1.94.0`  | ISC        | Локальные SVG-иконки              |
| `@testing-library/react`              | `16.3.3`  | MIT        | Тестирование компонентов          |
| `@testing-library/user-event`         | `14.6.15` | MIT        | Пользовательские события в тестах |
| `jsdom`                               | `31.3.0`  | MIT        | DOM для компонентных тестов       |
| `@playwright/test`                    | `1.66.1`  | Apache-2.0 | Electron e2e через `_electron`    |

## Вопросы и риски

Нет. GitHub CI остаётся непроверенным удалённым запуском; локальные эквивалентные jobs зелёные.
