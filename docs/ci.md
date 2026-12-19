# CI на GitHub Actions

Workflow `.github/workflows/ci.yml` запускается для каждого pull request и каждого push в `main`. Оба job запускаются всегда, без фильтров по изменённым путям.

## Проверки TypeScript (`ts`)

На версии Node.js из `.nvmrc` workflow устанавливает pnpm через `pnpm/action-setup`, используя версию из поля `packageManager` в `package.json`, и кеширует хранилище pnpm. Выполняются установка по lock-файлу, проверка типов, lint, форматирование, сгенерированные токены, тесты и сборки всех workspace-пакетов. Electron-пакеты не собираются отдельно, e2e Playwright не запускается.

Локальный запуск из корня репозитория:

```sh
nvm install
nvm use
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check
pnpm test
pnpm build
```

Для локальных команд нужна установленная версия pnpm, указанная в поле `packageManager` файла `package.json`.

## Проверки Android (`android`)

На JDK 17 и Android SDK собираются оба debug flavor, запускаются их unit-тесты и Android lint. Затем проверяется, что в runtime-зависимостях RuStore нет Google SDK. Gradle-кешируется между запусками; при падении загружаются отчёты Android lint и тестов.

Локальный запуск из корня репозитория (требуются JDK 17 и Android SDK):

```sh
cd apps/android
./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest \
  :app:lintRustoreDebug :app:lintGooglePlayDebug
cd ../..
apps/android/scripts/check-no-google-in-rustore.sh
```

## Итоговая проверка

Job `ci-ok` завершается успешно только если оба job (`ts` и `android`) завершились успешно. Именно `ci-ok` следует назначить обязательной проверкой для `main`.

## Ручные настройки владельца репозитория

В настройках GitHub для ветки `main` владелец репозитория должен:

1. Включить защиту ветки (branch protection rule или ruleset).
2. Запретить прямые пуши, потребовав pull request перед слиянием.
3. Сделать проверку `ci-ok` обязательной.
4. Включить требование линейной истории.

Настройки репозитория агентом не меняются.
