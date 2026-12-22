# ADR-0012: Упаковка Desktop для Linux и Windows

## Контекст

До этапа 4 нужно проверять платформенную упаковку Electron на штатных CI-раннерах, не выпуская установщики и не настраивая подпись, публикацию или автообновление. Упаковка должна включать только production-приложение и защищать возможности Node/Electron в собранном бинарнике.

## Решение

Использовать `electron-builder` с точной версией `26.18.0` (MIT), `asar: true` и `files: [out/**, package.json]`; собирать только каталоги `dir` для Windows x64 и Linux x64. Runtime-зависимость `zod` остаётся в `dependencies`; Electron и инструменты сборки находятся в `devDependencies`, которые не попадают в приложение. Включить `onlyLoadAppFromAsar` и `enableEmbeddedAsarIntegrityValidation`, отключить `runAsNode`, `enableNodeOptionsEnvironmentVariable` и `enableNodeCliInspectArguments`.

Smoke-тест запускает собранный бинарник обычным дочерним процессом, без Playwright Electron launcher. Linux CI устанавливает `root:root` и режим `4755` для `chrome-sandbox` как в Electron cache, так и в packaged output: упаковщик не сохраняет SUID-владельца исходного helper. Linux проверяет заголовок окна через `xdotool`, Windows — через `MainWindowTitle`; оба варианта ждут `settings.json` и `window-state.json`, затем завершают процесс и проверяют отсутствие процессов с профилем теста. Заголовок HTML равен «Загрузка…» до монтирования React; только renderer устанавливает `document.title` в «Черновик», что позволяет проверить загрузку JS под штатной CSP. Отдельно бинарник запускается с `ELECTRON_RUN_AS_NODE=1` и с `--inspect=<порт>`: первый запуск должен открыть обычное окно вместо выполнения Node-скрипта, второй не должен открыть TCP-порт инспектора. Состав `app.asar` читается через транзитивный `@electron/asar` и проверяется на включение исходников приложения и dev-зависимостей.

Playwright `_electron.launch` не используется для упакованного smoke-теста: он добавляет `--inspect=0` и требует Node Inspector, который намеренно запрещён fuse `enableNodeCliInspectArguments`. Существующие Playwright e2e остаются для непакованного приложения. Установщики, подпись, публикация и `electron-updater` не входят в задачу. На этапе 4 встроенный `node:sqlite` выбран вместо ранее рассматривавшегося `better-sqlite3`; worker thread попадает в `out/**` внутри `app.asar`, поэтому нативная пересборка и `asarUnpack` не нужны (см. [ADR-0013](./0013-desktop-sqlite-engine.md)).

## Последствия

Упаковка выполняется отдельно на Windows и Linux, поэтому платформенные ошибки выявляются до добавления установщиков. Размер распакованного пакета, `app.asar` и его верхнеуровневые записи выводятся в smoke-тесте и фиксируются в отчёте. Install-скрипт `electron-winstaller` явно запрещён через `allowBuilds.electron-winstaller: false`: для целей `dir` он не требуется. Без явного решения `pnpm install --frozen-lockfile` в pnpm 12.29.0 завершается с кодом 1 и `ERR_PNPM_IGNORED_BUILDS`, указывая `Ignored build scripts: electron-winstaller@5.4.0` и предлагая `pnpm approve-builds`; явное значение `false` фиксирует отказ от скрипта, после чего frozen install проходит. Проверено, что без запуска этого скрипта успешно собираются Linux `package:dir` и Windows x64 target (`electron-builder --dir --win --publish never`). Перед добавлением будущих нативных модулей нужно отдельно решить совместимость ABI, пересборку под Electron и `asarUnpack`.

## Статус

Принято.
