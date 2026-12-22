# Отчёт: 3.3–3.4. Раскладка и верхняя панель

## Итог

Статус: частично. Реализация, локальные проверки и коммиты завершены; ветка не отправлена, PR и GitHub CI отсутствуют из-за недействительной GitHub-аутентификации.

## Что сделано

- **3.3 — раскладка:** добавлены три панели с ограниченными изменяемыми ширинами, авто-сжатием и скрытием навигации при недостатке места; панели скрываются независимо. Разделители поддерживают мышь, клавиатуру, сброс двойным щелчком и Enter, сохраняют ширину при завершении изменения.
- **Настройки и IPC:** добавлен блок `layout` с миграцией старых настроек, нормализацией ширин, восстановлением повреждённого блока и атомарной записью. Добавлены `layout:get`, `layout:set` и согласованное событие `layout:toggle-panel`; схемы валидируются в main/preload.
- **3.4 — верхняя панель:** добавлены переключатели панелей, поиск-заглушка с `/`, Ctrl/Cmd+K и Escape, заглушки новой заметки и настроек, переключатель темы, локальные уведомления и русские подписи. Горячие клавиши панелей подключены к меню и renderer без двойного переключения.
- Добавлены чистые функции геометрии и unit/component/e2e-тесты; обновлены README Desktop, CHANGELOG, ADR-0010 и скриншоты [светлой темы](./screens/desktop-light.png), [тёмной темы](./screens/desktop-dark.png) и [скрытой навигации](./screens/desktop-navigation-hidden.png).
- Отдельным коммитом обновлены Android performance gate в [плане](../../plan.md) и [ADR-0008](../../adr/0008-android-headless-js.md): фоновые атомарные операции с индикатором прогресса, цель ≤15 с на Redmi Note 9S и ≤40 с на самом слабом поддерживаемом устройстве; прежний p95 ≤3 с отменён с фактическими замерами 32/28 с.
- Инцидент с неверным checkout: `pnpm install --frozen-lockfile`, `pnpm typecheck` и Desktop tests сначала запускались из `/home/void/projects/chernovik`, а не `chernovik-stage3`; оттуда `git status` показал `apps/android/gradlew`, `apps/android/scripts/check-no-google-in-rustore.sh`, `docs/stages/2/g1-device-redmi-note-9s/restore-device-state.sh`, а `git diff --summary` — только смены режима `100755 => 100644`. Эти результаты не засчитывались; в чужом checkout файлы не изменялись.

## Изменённые файлы

Изменения сгруппированы в Desktop-раскладке, оболочке и тестах, двух ADR, плане, CHANGELOG и трёх PNG-скриншотах. Изменения Android performance gate закоммичены отдельно.

### `git log --oneline origin/main..HEAD -- . ':!docs/stages/3/report-3.3-3.4.md'`

```text
d2730ef feat(desktop): add resizable three-panel layout and toolbar
ad78ecd docs(android): revise bulk operation performance gate
```

### `git diff --stat origin/main...HEAD -- . ':!docs/stages/3/report-3.3-3.4.md'`

```text
 CHANGELOG.md                                       |   1 +
 apps/desktop/README.md                             |   4 +
 apps/desktop/e2e/shell.spec.ts                     | 213 ++++++++++++++-
 apps/desktop/src/main/ipc-handlers.ts              |  60 ++++-
 apps/desktop/src/main/menu.ts                      |  14 +
 apps/desktop/src/main/settings-store.ts            |  61 ++++-
 apps/desktop/src/preload/index.ts                  |  35 +++
 apps/desktop/src/preload/validated-event.ts        |  25 ++
 apps/desktop/src/renderer/styles.css               | 266 ++++++++++++++++---
 apps/desktop/src/renderer/ui/App.tsx               | 295 +++++++++++++++++++--
 apps/desktop/src/renderer/ui/Notice.tsx             |  19 ++
 apps/desktop/src/renderer/ui/ResizeSeparator.tsx    | 174 ++++++++++++
 apps/desktop/src/renderer/ui/ThemeSwitcher.tsx      |   1 +
 apps/desktop/src/renderer/ui/useLayoutState.ts      | 111 ++++++++
 apps/desktop/src/shared/ipc.ts                      |  47 ++++
 apps/desktop/src/shared/layout.ts                   | 158 +++++++++++
 apps/desktop/src/shared/strings.ts                  |  22 ++
 apps/desktop/test/app.test.tsx                      |  95 +++++++
 apps/desktop/test/ipc.test.ts                       |  29 ++
 apps/desktop/test/layout.test.ts                    |  81 ++++++
 apps/desktop/test/preload-event.test.ts             |  48 ++++
 apps/desktop/test/resize-separator.test.tsx         |  89 +++++++
 apps/desktop/test/settings-store.test.ts            |  96 ++++++-
 docs/adr/0008-android-headless-js.md                |   4 +-
 docs/adr/0010-desktop-layout-and-toolbar.md         |  23 ++
 docs/plan.md                                        |   2 +
 docs/stages/3/screens/desktop-dark.png              | Bin 23597 -> 35679 bytes
 docs/stages/3/screens/desktop-light.png             | Bin 24202 -> 35940 bytes
 docs/stages/3/screens/desktop-navigation-hidden.png | Bin 0 -> 26074 bytes
 29 files changed, 1889 insertions(+), 84 deletions(-)
```

## Как проверить

```sh
pnpm --filter @chernovik/desktop dev
pnpm --filter @chernovik/desktop e2e
```

## Результаты проверок

| Команда                                                                                                                                                               | Результат                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile`                                                                                                                                      | Успешно; после обнаружения отсутствующей ссылки `std-env` восстановлены локальные pnpm-ссылки повторной frozen-установкой с `--force`, lockfile не менялся.                                                                                                                    |
| `pnpm typecheck`                                                                                                                                                      | Успешно для всех workspace-пакетов.                                                                                                                                                                                                                                            |
| `pnpm lint`                                                                                                                                                           | Успешно для workspace.                                                                                                                                                                                                                                                         |
| `pnpm format:check`                                                                                                                                                   | Успешно для workspace.                                                                                                                                                                                                                                                         |
| `pnpm test`                                                                                                                                                           | Успешно: 433 теста — core 268, tokens 9, Desktop 24, editor 128, editor-host 4.                                                                                                                                                                                                |
| `pnpm tokens:check`                                                                                                                                                   | Успешно; generated tokens совпадают с `tokens.json`.                                                                                                                                                                                                                           |
| `pnpm build`                                                                                                                                                          | Без локальных Electron-подсказок сборка Desktop упала с `Cannot find module 'electron/package.json'`; workspace build успешно повторён с `ELECTRON_MAJOR_VER=45` и `ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron`. |
| `ELECTRON_MAJOR_VER=45 ELECTRON_EXEC_PATH=/home/void/projects/chernovik-stage3/apps/desktop/node_modules/electron/dist/electron pnpm --filter @chernovik/desktop e2e` | Успешно: 8/8 Electron e2e, включая минимальную ширину окна, сохранение раскладки, мышиный resize и Ctrl+B/Ctrl+Alt+B.                                                                                                                                                          |
| `git diff --check`                                                                                                                                                    | Успешно.                                                                                                                                                                                                                                                                       |

`xvfb-run` в локальной среде отсутствует, поэтому Desktop e2e запускались напрямую; отдельный CI run пока не получен. Публикация заблокирована: `git push -u origin stage-3/3.3-3.4-layout` завершился `Invalid username or token`, а `gh auth status` сообщил HTTP 401 для сохранённого токена.

## Отклонения и принятые решения

- Меню отправляет только строго валидированное событие `layout:toggle-panel` в доверенное сфокусированное окно; это сохраняет единственное состояние в renderer и не меняет CSP, `webPreferences`, политику навигации или запросов.
- Локальный build/e2e требуют переменные `ELECTRON_MAJOR_VER` и `ELECTRON_EXEC_PATH` из-за разрешения Electron в текущем pnpm layout; зависимости и lockfile не менялись.

## Не сделано

- Пуш ветки, создание PR и проверка CI не выполнены из-за GitHub HTTP 401; после восстановления авторизации нужно отправить ветку, открыть PR на `main`, дождаться зелёного CI и записать его ссылку здесь.

## Новые зависимости

Нет.

## Вопросы и риски

- Требуется восстановить GitHub CLI/Git HTTPS-аутентификацию для `ZikZodiac`, затем открыть PR и дождаться CI.
