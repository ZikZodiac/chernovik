# Отчёт: 4.1 — SQLite-хранилище Desktop

## Итог

Статус: локальная реализация готова; CI для этого follow-up ожидает запуска. Desktop подключён к `@chernovik/core` через встроенный `node:sqlite` в отдельном worker thread; проверены миграции с повторным запуском, строго валидируемый IPC, сохранность после `SIGKILL` и производительность на 10 000 заметках.

## Что сделано

- 4.1 — Добавлен SQLite adapter на Electron `node:sqlite` с проверками SQLite ≥ 3.27.0 и FTS5, WAL, таймаутом блокировки 5 секунд и безопасной миграцией: до миграции создаётся уникальный backup, более новая версия схемы отклоняется без записи.
- 4.1 — `NoteStore` и операции заметок/поиска/дерева тегов работают в worker thread; реализованы корреляция запросов, один перезапуск, типизированная ошибка незавершённых запросов и ограниченное по времени штатное завершение.
- 4.1 — Добавлен preload API и строгие Zod-контракты для запросов и ответов; проверяются доверенный frame, UUIDv7, размер Yjs update, лимиты списка и поиска. Ошибки IPC не содержат текст заметок.
- 4.1 — Добавлены unit и Electron e2e-тесты, включая 50 циклов принудительного завершения процесса и 50 измерений списка, общего/редкого поиска, дерева 100 тегов и `appendUpdate` для заметки 50 000 знаков на наборе 10 000 заметок.
- 4.1 — Обновлены описание архитектуры, README Desktop, CHANGELOG и ADR-0005/0012; добавлены ADR-0013/0014 и [benchmark-4.1.md](./benchmark-4.1.md). UI и контракты `@chernovik/core` не менялись.

## Изменённые файлы

Реализация относительно `origin/main` без этого отчёта:

```text
 CHANGELOG.md                                    |   1 +
 apps/desktop/README.md                          |   8 +
 apps/desktop/e2e/shell.spec.ts                  | 427 ++++++++++++++++++++++++
 apps/desktop/electron.vite.config.ts            |  32 ++-
 apps/desktop/package.json                       |  11 +-
 apps/desktop/scripts/package-smoke.mjs          |  18 +-
 apps/desktop/src/main/index.ts                  |  53 +++-
 apps/desktop/src/main/ipc-handlers.ts           |  36 ++-
 apps/desktop/src/main/sqlite-driver.ts          | 256 +++++++++++++++++++
 apps/desktop/src/main/storage-worker-client.ts  | 220 ++++++++++++++++
 apps/desktop/src/main/storage-worker.ts         | 297 +++++++++++++++++++++
 apps/desktop/src/preload/index.ts               |  76 ++++++
 apps/desktop/src/shared/assets.d.ts             |   4 +
 apps/desktop/src/shared/ipc.ts                  | 277 +++++++++++++++++---
 apps/desktop/src/shared/storage-protocol.ts     | 119 +++++++++
 apps/desktop/src/shared/strings.ts              |   6 +
 apps/desktop/test/ipc.test.ts                   |  43 ++++
 apps/desktop/test/sqlite-driver.test.ts         | 203 +++++++++++
 apps/desktop/test/storage-worker-client.test.ts | 135 ++++++++++
 docs/adr/0005-sqlite-schema.md                  |   2 +-
 docs/adr/0012-desktop-packaging.md              |   2 +-
 docs/adr/0013-desktop-sqlite-engine.md          |  17 ++
 docs/adr/0014-desktop-storage-worker-and-ipc.md |  17 ++
 docs/decisions.md                               |   3 +-
 docs/plan.md                                    |   7 +-
 docs/spec.md                                    |   4 +-
 docs/stages/4/benchmark-4.1.md                  |  27 ++
 pnpm-lock.yaml                                  |  11 +-
 28 files changed, 2248 insertions(+), 62 deletions(-)
```

Этот отчёт добавляет `docs/stages/4/report-4.1.md`. Коммиты реализации и CI fix относительно `origin/main` (до финального обновления этого отчёта):

```text
e2eb608 fix(desktop): build core before checks
4de93c1 feat(desktop): add SQLite-backed storage worker
a9a6941 docs(plan): update stage 4 navigation decision
```

## Как проверить

- `pnpm install --frozen-lockfile` — установка зафиксированных зависимостей.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm tokens:check`, `pnpm contrast:check`.
- `pnpm test` — unit-тесты workspace.
- `pnpm --filter @chernovik/desktop e2e` — Electron IPC, перезапуск, 50 `SIGKILL`-циклов и benchmark с 50 измерениями на 10 000 заметках.
- `pnpm build`.
- `pnpm --filter @chernovik/desktop package:dir`.
- Linux: `PACKAGED_APP_EXECUTABLE=release/linux-unpacked/chernovik pnpm --filter @chernovik/desktop package:smoke`.
- PR: [#28](https://github.com/ZikZodiac/chernovik/pull/28).

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно после изменения workspace dependency.
- `pnpm typecheck` — успешно.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно.
- `pnpm tokens:check` — успешно, generated tokens совпадают.
- `pnpm contrast:check` — успешно: проверены 122 пары, 13 задокументированных исключений.
- `pnpm test` — успешно: core 268, editor 128, editor-host 4, tokens 11 и Desktop 57; всего 468 тестов.
- `pnpm --filter @chernovik/desktop e2e` — успешно: 13/13. Тест долговечности подтвердил 50/50 записей после принудительного завершения. В benchmark на 10 000 заметках выполнено по 50 измерений: P95 список 4,1 мс (цель ≤50), общий поиск 56,4 мс и редкий поиск 3,2 мс (≤100), дерево 100 тегов 15,3 мс (≤100), `appendUpdate` на заметке 50 142 знака 6,8 мс (≤50). Редкое слово найдено в 100 заметках. Подробности — [benchmark-4.1.md](./benchmark-4.1.md).
- Миграционный тест — два последовательных запуска при схеме версии 0 после намеренно прерванной первой миграции создают две различные резервные копии; старые копии остаются на месте.
- `pnpm build` — успешно; собран `out/main/storage-worker.js`.
- `pnpm --filter @chernovik/desktop package:dir` — успешно, Linux x64.
- `PACKAGED_APP_EXECUTABLE=release/linux-unpacked/chernovik pnpm --filter @chernovik/desktop package:smoke` — успешно: окно «Черновик», база `library/chernovik.db`, Node execution и Inspector заблокированы.
- `git diff --check` — успешно.
- CI run [51002952128](https://github.com/ZikZodiac/chernovik/actions/runs/51002952128) для предыдущего SHA PR #28 — успешно: `ts`, `android`, `schema-compat-3.27`, `editor-e2e`, `desktop-e2e`, `package-linux`, `package-windows` и `ci-ok`. CI на commit с этими правками будет запущен после push.
- Первый CI run [50999951966](https://github.com/ZikZodiac/chernovik/actions/runs/50999951966) выявил отсутствие собранного `@chernovik/core` при запуске Desktop typecheck в чистом checkout. В Desktop scripts добавлена сборка core перед typecheck и unit tests; локальные проверки и полный повторный CI прошли.
- Android navigation пункт 8.3 восстановлен в исходном виде; проверка diff документации подтвердила, что другие изменения вне этапа 4 отсутствуют.

## Отклонения и принятые решения

`node:sqlite` в Node 24 имеет уровень Stability 1.2 — Release Candidate. Выбор обоснован встроенной поставкой Electron 45.8.2, наличием FTS5 и отсутствием нативной внешней зависимости; риск и необходимые проверки при обновлении Electron зафиксированы в ADR-0013. Операции SQLite выполняются в worker thread, а не непосредственно на event loop main process.

## Не сделано

Нет.

## Новые зависимости

- Внешние зависимости не добавлялись.
- `@chernovik/core` добавлен в Desktop как внутренняя workspace runtime dependency; версия workspace, лицензия и исходники не менялись.
- `node:sqlite` поставляется с Electron; отдельный SQLite-пакет не используется.

## Вопросы и риски

Перед обновлением Electron повторно проверить стабильность `node:sqlite`, SQLite ≥ 3.27.0, FTS5, миграции и worker packaging. Follow-up commit будет отправлен в PR #28; после зелёного CI PR можно squash-merge.
