# Отчёт: 3.7 — Упаковка Desktop для Windows и Linux

## Итог

Статус: готово. Настроена упаковка распакованных x64-каталогов для Windows и Linux, добавлены проверки содержимого ASAR, работающего приложения и Electron fuses. Финальный CI прошёл для обеих платформ.

## Что сделано

- Добавлена конфигурация `electron-builder` с ASAR и целью `dir` для Linux x64 и Windows x64; инструменты сборки отделены от runtime-зависимостей.
- Добавлены обязательные CI jobs упаковки и smoke-проверки. Для Linux сохраняются штатные права `root:root`/`4755` у `chrome-sandbox`.
- Smoke-тест проверяет состав ASAR, окно «Черновик», начальные файлы профиля, запрет `ELECTRON_RUN_AS_NODE` и Node Inspector, а также завершение дочерних процессов.
- Добавлена атомарная начальная запись `settings.json`; заголовок окна становится «Черновик» после монтирования renderer.
- Обновлены README, CHANGELOG и ADR-0012.

## Изменённые файлы

Реализация относительно `origin/main` (до добавления этого отчёта):

```text
 .github/workflows/ci.yml                 |   90 +-
 .gitignore                               |    1 +
 CHANGELOG.md                             |    1 +
 apps/desktop/README.md                   |   11 +
 apps/desktop/electron-builder.yml        |   25 +
 apps/desktop/package.json                |   27 +-
 apps/desktop/scripts/package-smoke.mjs   |  437 ++++++
 apps/desktop/src/main/settings-store.ts  |    1 +
 apps/desktop/src/renderer/index.html     |    2 +-
 apps/desktop/src/renderer/ui/App.tsx     |    4 +
 apps/desktop/test/settings-store.test.ts |   13 +
 docs/adr/0012-desktop-packaging.md       |   21 +
 pnpm-lock.yaml                           | 2173 ++++++++++++++++++++++++++++--
 pnpm-workspace.yaml                      |    2 +
 14 files changed, 2675 insertions(+), 133 deletions(-)
```

Этот отчёт добавляет `docs/stages/3/report-3.7.md`. Коммиты реализации:

```text
4c491db fix(desktop): normalize packaged archive paths
ad88244 fix(ci): preserve packaged linux sandbox helper
395721e build(desktop): package linux and windows directories
```

## Как проверить

- `pnpm --filter @chernovik/desktop package:dir` — создаёт платформенный распакованный каталог.
- Linux: `PACKAGED_APP_EXECUTABLE=release/linux-unpacked/chernovik pnpm --filter @chernovik/desktop package:smoke` — проверяет Linux-бинарник и ASAR.
- В CI `package-linux` и `package-windows` создают пакет и запускают тот же smoke-тест на соответствующих runner-ах.

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` — успешно.
- `pnpm test` — успешно, 460 тестов.
- `pnpm contrast:check` — успешно, 122 пары; 13 существующих согласованных исключений.
- `pnpm tokens:check`, `pnpm build` — успешно.
- `pnpm --filter @chernovik/desktop e2e` — успешно, 10/10.
- `PACKAGED_APP_EXECUTABLE=release/linux-unpacked/chernovik pnpm --filter @chernovik/desktop package:smoke` — успешно локально; ASAR top-level: `node_modules,out,package.json`.
- Packaging CI run [50989496772](https://github.com/ZikZodiac/chernovik/actions/runs/50989496772) — все jobs успешно: `package-linux` 46 с, `package-windows` 60 с, `ci-ok` успешно. Он подтвердил метрики пакетов, указанные ниже.
- Финальный CI run [50990134455](https://github.com/ZikZodiac/chernovik/actions/runs/50990134455), запущенный после добавления отчёта, — все jobs успешно: `package-linux` 55 с, `package-windows` 68 с, `ci-ok` успешно.
- Linux: распакованный каталог 294 821 911 байт; `app.asar` 7 072 217 байт.
- Windows: распакованный каталог 382 058 068 байт; `app.asar` 7 072 217 байт.
- На обеих платформах smoke подтвердил окно «Черновик», запрет Node execution и закрытый порт Inspector; top-level `app.asar`: `node_modules,out,package.json`.
- Первый CI run выявил потерю владельца и SUID у Linux `chrome-sandbox` после упаковки. Workflow исправлен; финальная проверка прошла. В Windows smoke также была исправлена нормализация `\\` в путях ASAR, затем повторно пройдены обе packaging jobs.
- Не запускались проверки на физических устройствах и публикация установщиков: они не входят в задачу.

## Отклонения и принятые решения

Playwright `_electron.launch` не применяется к упакованному бинарнику: он добавляет `--inspect=0`, несовместимый с обязательным отключением Node Inspector. Smoke запускает пакет напрямую и проверяет окно средствами ОС. Установщики, подпись, публикация и автообновление не добавлялись.

## Не сделано

Нет.

## Новые зависимости

- `electron-builder@26.18.0` — MIT; создание распакованных платформенных пакетов.
- `electron` перемещён в `devDependencies` без смены версии; он нужен для сборки и не поставляется как runtime-зависимость приложения.

## Вопросы и риски

Перед выпуском установщиков и добавлением нативных модулей требуется отдельная работа по подписи, обновлению и совместимости ABI. Вопросов, блокирующих текущую задачу, нет.
