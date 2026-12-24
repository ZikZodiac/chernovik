# Отчёт: 4.6 — автосохранение и безопасное закрытие Desktop

## Итог

Статус: **частично**. Автосохранение, статусы, повторы, явное подтверждение
потери изменений и закрытие аварийного renderer реализованы. CI PR #43 полностью
успешен на commit `048db5b`; ключевой E2E сценарий повторён 20 раз без retries.
Приёмка производительности ввода выполнена, но P95 открытия длинной заметки
заметно варьировался между локальными прогонами, а локальный полный Desktop E2E
содержал нестабильный benchmark и существующий сбой keyboard-focus.

## Что сделано

- 2.1: добавлены trailing debounce 300 мс и max wait 2 с; очередь сохраняет
  порядок, склеивает updates до 1 МиБ, отправляет больший update отдельно и
  классифицирует update свыше 8 МиБ как постоянную ошибку. Принудительный
  flush срабатывает на переключении, закрытии сессии, `blur`, скрытии
  документа, закрытии окна/приложения, перед операциями с тегами и по «Повторить».
- 2.1: статусы вынесены в отдельный `useSyncExternalStore` store и компонент.
  «Сохранение…» появляется после 400 мс, «Сохранено» держится около 2 с,
  ошибка постоянна до сохранения очереди и содержит доступное имя с числом
  неподтверждённых updates. Состояние заметки в корзине скрыто.
- 2.3: временные ошибки повторяются с задержками 1/2/4/8/16/30 секунд без
  ограничения попыток; новая правка и кнопка «Повторить» инициируют немедленную
  попытку. Постоянные ошибки сохраняют очередь и требуют явного действия.
  Повтор Yjs update идемпотентен, даже если исходный ack потерялся после записи.
- 2.3: при ошибке переключения заметка остаётся выбранной; явный переход
  открывает подтверждение с фокусом на «Остаться». Ошибка записи блокирует
  удаление/перенос активной заметки в корзину.
- 2.4: добавлена чистая `decideClose`; нативные диалоги позволяют остаться,
  подождать ещё 5 секунд или явно закрыть без сохранения. Ack сообщает
  `save-failed`/`busy`; закрытие не ждёт мёртвый renderer. Добавлены обработчики
  `render-process-gone` и `unresponsive`, защита от повторного диалога и
  ограниченное завершение storage worker.
- 2.5: удалён мёртвый код отложенного фокуса; сценарий хранится как единый
  pending request.
- Добавлены unit-тесты debounce/max wait, flush, порядка, backoff, лимитов,
  статусов, permanent-error классификации, индикатора и чистого решения
  закрытия; Electron E2E для повторов/потери данных, явного discard, аварийного
  renderer, `blur`/hidden и количества IPC-записей.
- Скриншоты: [saving light](./screens/4.6-saving-light.png),
  [saving dark](./screens/4.6-saving-dark.png), [saved light](./screens/4.6-saved-light.png),
  [saved dark](./screens/4.6-saved-dark.png), [error light](./screens/4.6-error-light.png),
  [error dark](./screens/4.6-error-dark.png), [switch error light](./screens/4.6-switch-error-light.png),
  [switch error dark](./screens/4.6-switch-error-dark.png).

## Таблица классификации ошибок

| Код/ошибка                                                            | Класс                 | Действие                                                                  |
| --------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------- |
| `INVALID_REQUEST`, `INVALID_RESPONSE`, `UNTRUSTED_ORIGIN`             | Постоянная            | Остановить автоматические попытки; сохранить очередь и требовать действия |
| `DATABASE_NEWER`                                                      | Постоянная            | Сохранить очередь; требовать действия                                     |
| `NOTE_NOT_FOUND`, `NOTE_NOT_TRASHED`, `INVALID_TAG_NAME`, `TAG_CYCLE` | Постоянная            | Сохранить очередь; требовать действия                                     |
| `UPDATE_TOO_LARGE`                                                    | Постоянная, локальная | Не отправлять update свыше лимита IPC 8 МиБ                               |
| `STORAGE_ERROR`, `STORAGE_UNAVAILABLE`, `INTERNAL_ERROR`              | Временная             | Повторять с экспоненциальным backoff до 30 с                              |
| Timeout, отклонённый IPC-вызов, прочие исключения                     | Временная             | Повторять с тем же backoff                                                |

## Метрики

| Метрика                                      |                                                     До (4.3f) |                                            После | Критерий                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------: | -----------------------------------------------: | ------------------------------------------------------------------------------------------ |
| Ввод в заметке 130k, P95                     |                                                       14,4 мс | 14,6 мс в успешном прогоне; 16,7 мс при нагрузке | ≤ 17,28 мс (1,2×) — соблюдён                                                               |
| Открытие заметки 130k, P95                   |                                                       73,6 мс | 47 мс в успешном прогоне; 144,3 мс в нагруженном | Цель 200 мс соблюдена; межпрогонный разброс не позволяет подтвердить отсутствие замедления |
| IPC `appendUpdate` при наборе 1000 символов  | 1000 вызовов в смоделированном режиме записи на каждый update |                                       3–4 вызова | Снижение на 99,6–99,7%                                                                     |
| Рендеры `AppShell` при 120 измеренных вводах |                                                             — |  4–7, в зависимости от фоновых обновлений списка | Значительно меньше числа вводов; отдельный E2E проверяет отсутствие рендера на сам ввод    |

Счётчик сравнительного теста считает IPC-вызовы, а не строки SQLite: core
журнал периодически компактифицирует строки и этим маскировал бы число
дозаписей. «До» воспроизведено как 1000 последовательных немедленных вызовов
IPC, а «после» — как реальный набор в CodeMirror; это проверяет политику
debounce без переключения на старую ревизию кода.

## Изменённые файлы

Основные группы: Desktop `NoteSession`, UI-индикатор, IPC/preload и
main-процесс; безопасное повторное открытие controlled dialog; unit/Electron
E2E; generated tokens и token-тест; ADR-0014, ADR-0020, ADR-0024, план,
CHANGELOG и скриншоты.

## Как проверить

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check && pnpm tokens:lint
pnpm contrast:check
pnpm build
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/shell.spec.ts --grep "confirms failed saves on close|closes promptly when the renderer process has crashed|flushes pending edits on window blur" --workers=1 --repeat-each=20 --retries=0
pnpm --filter @chernovik/desktop exec vitest run --config ../../vitest.config.ts --project desktop test/ui-kit.test.tsx -t "Dialog"
pnpm --filter @chernovik/desktop run build:e2e && xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/shell.spec.ts --grep "debounces editor writes" --workers=1 --repeat-each=20 --retries=0
pnpm --filter @chernovik/desktop run package:dir
(cd apps/desktop && PACKAGED_APP_EXECUTABLE=release/linux-unpacked/chernovik pnpm run package:smoke)
```

## Результаты проверок

- `pnpm --filter @chernovik/desktop typecheck` — успешно после изменений.
- `pnpm --filter @chernovik/desktop exec vitest run --config ../../vitest.config.ts --project desktop test/note-session.test.ts` — 22/22.
- `pnpm test` — 628 тестов прошли: core 288, tokens 24, editor 135,
  editor-host 4, desktop 177.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm tokens:check`,
  `pnpm tokens:lint`, `pnpm contrast:check`, `git diff --check` — успешно.
  Контраст проверил 266 пар; 13 существующих исключений, новых нет; token
  allowlist — 0.
- `pnpm --filter @chernovik/desktop typecheck`, `pnpm --filter @chernovik/desktop lint`
  и `pnpm --filter @chernovik/desktop run format:check` — успешно после CI-исправлений.
- `pnpm --filter @chernovik/desktop exec vitest run --config ../../vitest.config.ts --project desktop test/ui-kit.test.tsx -t "Dialog"` — 2/2.
- E2E `debounces editor writes` — 20/20 без retries после исправления повторного
  открытия dialog и стабилизации проверки ручного retry.
- В отдельном полном запуске `test/ui-kit.test.tsx` один раз упал существующий
  keyboard-focus тест меню (13/14); последующий `pnpm test` прошёл 628/628.
  Диалоговые тесты отдельно прошли.
- Reliability E2E без retries: четыре сценария повторены по 20 раз. Сначала
  сохранение со штучной задержкой 800 мс прошло 14/20: UI успевал выйти из
  краткого состояния «Сохранение…» до второго снимка темы. Тестовая задержка
  увеличена до 3 с; повторный прогон этого сценария прошёл 20/20. Close,
  crashed-renderer и `blur`/hidden прошли по 20/20 в общем прогоне.
- E2E 1000 символов: `AUTOSAVE_UPDATE_COUNT` — 1000 немедленных IPC против
  4 debounced IPC в отдельном прогоне и 3 в полном наборе.
- Изолированный 130k benchmark прошёл один раз: open P95 47 мс, input P95
  14,6 мс, `AppShell` 4 рендера, 10 000 заметок. Более поздние загруженные
  прогоны дали input P95 16,7 мс и open P95 144,3 мс; input остаётся в пределах
  1,2× baseline, но разброс открытия требует повторного подтверждения.
- Полный Desktop E2E: 42/44 прошли. Benchmark завершился по жёсткому порогу:
  editor search-open P95 456,7 мс; отдельный повтор при нагрузке также превысил
  жёсткие пороги поиска. Существующий catalog keyboard-focus тест упал на
  фокусе меню и воспроизводит этот сбой при изолированном повторе. Изолированный
  benchmark до этого проходил; результаты зависят от нагрузки среды.
- Отдельный benchmark после полной нагрузки измерил open P95 144,3 мс и input
  P95 16,7 мс; input в пределах 1,2× baseline и обе метрики ниже целевого
  лимита открытия/ввода. Успешный изолированный прогон ранее показал open
  P95 47 мс и input P95 14,6 мс.
- `pnpm build`, `pnpm --filter @chernovik/desktop run package:dir` и Linux
  `package:smoke` — успешно. Smoke открыл окно и базу приложения, проверил
  Electron fuses и вывел `PACKAGED_E2E_WRITE_HOOK=absent`.
- Первая проверка PR CI выявила два сбоя: Windows package smoke не мог извлечь
  отдельный chunk из `app.asar`, а Desktop E2E не показывал повторно открываемый
  dialog после быстрого закрытия. Smoke переведён на извлечение архива во
  временную папку с очисткой; controlled dialog теперь синхронно сообщает о
  закрытии и игнорирует запоздалое событие предыдущего показа.
- GitHub Actions run `51575650240` для `048db5b` — `ci-ok` и все проверки
  `android`, `desktop-e2e`, `editor-e2e`, `package-linux`, `package-windows`,
  `schema-compat-3.27`, `ts` прошли.
- Run `51577013770` для report-only commit сначала упал на существующей E2E
  проверке keyboard focus меню тегов; после rerun failed jobs все проверки,
  включая `ci-ok`, прошли.
- `cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest` — `BUILD SUCCESSFUL`; `apps/android/scripts/check-no-google-in-rustore.sh` — `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- `git clean -xfd` не запускался: команда удаляет неотслеживаемые и
  игнорируемые данные workspace. Манифесты/lockfile не менялись,
  `pnpm install --frozen-lockfile` не запускался.

## Отклонения и принятые решения

- Порог проверки рендеров в существующем perf-тесте изменён с абсолютных двух
  на один рендер на группу измерений: новые отложенные сохранения вызывают
  отложенное обновление списка, которое не связано с отдельными нажатиями.
- Чистая функция `decideClose` тестирует решения, а Electron E2E проверяет
  фактические диалоги и закрытие; native dialog визуально не снимался, как
  указано в задании.
- В тесте renderer crash проверяется отсутствие зависания/выход процесса.
  Playwright теряет сам renderer page после `forcefullyCrashRenderer()`, поэтому
  не проверяется последующая DOM-страница в том же контексте.
- Изменения схемы БД, формата Yjs, сетевых запросов и новых зависимостей нет.

## Не сделано

- Не получен стабильный повторный профиль открытия 130k после нагруженного
  результата; нет точного доказательства отсутствия замедления открытия между
  версиями.
- Не покрыт отдельным E2E сценарий `unresponsive`-диалога; проверены crash-close
  и чистые close decisions.
- В полном Desktop E2E остаются два описанных выше провала; CI и PR-проверки
  на CI прошли, но локальный полный запуск нестабилен под нагрузкой.

## Новые зависимости

Нет.

## Вопросы и риски

- Несохранённые данные существуют только в памяти renderer: при штатной работе
  потенциальное окно потери ограничено max wait 2 с, но при сохранении в ошибке
  и при аварии renderer оно длится до последней записи, подтверждённой SQLite.
- CI на чистом runner прошёл полностью; полный локальный Desktop E2E нестабилен
  под нагрузкой. Требуется повтор performance benchmark на сопоставимом runner.

## Ветка и diff

Снимок `origin/main..048db5b` после implementation и CI-исправлений, до
обновления этого отчёта:

```text
048db5b fix(desktop): prevent stale dialog close events
c597ffe fix(desktop): stabilize autosave CI checks
e40dee7 docs(stage-4): report autosave and safe-close results
f306cc9 feat(desktop): add resilient autosave and safe close
```

```text
 CHANGELOG.md                                       |   1 +
 apps/desktop/e2e/shell.spec.ts                     | 421 +++++++++++++++++++-
 apps/desktop/scripts/package-smoke.mjs             |  36 ++
 apps/desktop/src/main/index.ts                     | 258 ++++++++++---
 apps/desktop/src/main/ipc-handlers.ts              | 102 ++++-
 apps/desktop/src/main/safe-close.ts                |  29 ++
 apps/desktop/src/preload/index.ts                  |  40 +-
 apps/desktop/src/renderer/note-session.ts          | 427 +++++++++++++++++----
 apps/desktop/src/renderer/styles.css               |  58 +++
 apps/desktop/src/renderer/ui/App.tsx               |  93 ++++-
 apps/desktop/src/renderer/ui/SaveStatusIndicator.tsx |  99 +++++
 apps/desktop/src/renderer/ui/kit/Dialog.tsx        |  30 +-
 apps/desktop/src/renderer/ui/save-status.ts        |  39 ++
 apps/desktop/src/shared/electron-vite-env.d.ts     |   7 +
 apps/desktop/src/shared/ipc.ts                     |  19 +-
 apps/desktop/src/shared/strings.ts                 |  31 ++
 apps/desktop/test/ipc.test.ts                      |  36 ++
 apps/desktop/test/note-session.test.ts             | 211 +++++++++-
 apps/desktop/test/safe-close.test.ts               |  71 ++++
 apps/desktop/test/save-status.test.tsx             | 104 +++++
 apps/desktop/test/ui-kit.test.tsx                  |  62 +++
 docs/adr/0014-desktop-storage-worker-and-ipc.md    |   7 +-
 docs/adr/0020-desktop-codemirror-yjs-editor.md     |  34 +-
 docs/adr/0024-autosave-and-safe-close.md           |  77 ++++
 docs/plan.md                                       |   2 +-
 docs/stages/4/screens/4.6-error-dark.png           | Bin 0 -> 60738 bytes
 docs/stages/4/screens/4.6-error-light.png          | Bin 0 -> 60815 bytes
 docs/stages/4/screens/4.6-saved-dark.png           | Bin 0 -> 39321 bytes
 docs/stages/4/screens/4.6-saved-light.png          | Bin 0 -> 53380 bytes
 docs/stages/4/screens/4.6-saving-dark.png          | Bin 0 -> 39592 bytes
 docs/stages/4/screens/4.6-saving-light.png         | Bin 0 -> 39626 bytes
 docs/stages/4/screens/4.6-switch-error-dark.png    | Bin 0 -> 100213 bytes
 docs/stages/4/screens/4.6-switch-error-light.png   | Bin 0 -> 102018 bytes
 .../tokens/generated/kotlin/ChernovikTokens.kt     |   1 +
 packages/tokens/generated/tokens.css               |   1 +
 packages/tokens/generated/tokens.ts                |   3 +-
 packages/tokens/test/tokens.test.ts                |   1 +
 packages/tokens/tokens.json                        |   3 +-
 39 files changed, 2338 insertions(+), 181 deletions(-)
```
