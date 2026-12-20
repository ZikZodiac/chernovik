# Отчёт: 2.4 — исследование headless-JS для Android

## Итог

Статус: **частично**. Изолированные прототипы WebView и QuickJS запустили один IIFE `@chernovik/core` на эмуляторе API 36; результаты, ограничения и условное решение в пользу WebView с асинхронным batch API зафиксированы в [ADR-0008](../../adr/0008-android-headless-js.md). Целевая пакетная интеграция, FTS5-бенчмарк и проверки Android 8–10 не выполнялись, поэтому production-интеграция не одобрена.

## Что сделано

- Добавлены переключаемые spike-прототипы WebView и quickjs-kt с одним DOM-free IIFE ядра и общим runner для заданных сценариев.
- Замерены `extractMetadata` на 10 000 заметок, `renameTag` и `propagateTitleChange` на 1 000, `appendUpdate` на 50 000 символов с журналом 50 → 51; собран прямой Node baseline с тем же runner.
- Подтверждены запуск Lezer/Yjs bundle и требуемые runtime API. Зафиксированы отсутствующие в QuickJS `Intl`, `TextEncoder`, `TextDecoder` и переданный через host `crypto.getRandomValues`.
- Spike подключается только при `-PincludeAndroidSpikes=true`; обычные Android flavors не должны собирать модуль.
- Добавлены воспроизводимые команды в [README.md](../../apps/android/spikes/README.md), сравнительный ADR и запись в [CHANGELOG.md](../../CHANGELOG.md).

## Изменённые файлы

- `apps/android/settings.gradle.kts` — условное подключение spike.
- `apps/android/spikes/` — Gradle-модуль, IIFE-конфигурации, общий benchmark, синхронный тестовый SQLite bridge, WebView и QuickJS harness, Node runner и README.
- `docs/adr/0008-android-headless-js.md` — методика, сравнение A/B/C, решение, интеграционный план, риски и откаты.
- `docs/plan.md` — выбранное направление и гейты интеграции.
- `docs/stages/2/report-2.4.md` — этот отчёт.
- `CHANGELOG.md` — запись об исследовательском spike.

## Как проверить

Из корня:

```sh
export ANDROID_HOME="$HOME/Android/Sdk" ANDROID_SDK_ROOT="$HOME/Android/Sdk"
./apps/android/gradlew -p apps/android -PincludeAndroidSpikes=true :spikes:assembleDebug --console=plain
node apps/android/spikes/bench/node-run.mjs
```

Для Android на подключённом эмуляторе/устройстве:

```sh
adb install -r apps/android/spikes/build/outputs/apk/debug/spikes-debug.apk
adb shell am force-stop app.chernovik.spikes
adb shell am start -n app.chernovik.spikes/.MainActivity --es mode webview
adb logcat -s ChernovikSpike:I '*:S'
adb shell am force-stop app.chernovik.spikes
adb shell am start -n app.chernovik.spikes/.MainActivity --es mode quickjs
adb logcat -s ChernovikSpike:I '*:S'
```

Для проверки изоляции spike выполнить стандартные flavor-сборки без Gradle property:

```sh
export ANDROID_HOME="$HOME/Android/Sdk" ANDROID_SDK_ROOT="$HOME/Android/Sdk"
./apps/android/gradlew -p apps/android :app:assembleRustoreDebug :app:assembleGooglePlayDebug --console=plain
```

## Результаты проверок

- `./apps/android/gradlew -p apps/android -PincludeAndroidSpikes=true :spikes:assembleDebug --console=plain` — `BUILD SUCCESSFUL`; APK установлен на эмулятор API 36, x86_64, 2 GiB RAM. Результаты только эмуляторные.
- `./apps/android/gradlew -p apps/android :app:assembleRustoreDebug :app:assembleGooglePlayDebug --console=plain` с `ANDROID_HOME` и `ANDROID_SDK_ROOT`, указывающими на SDK — `BUILD SUCCESSFUL`. Сборка `:app` не включила `:spikes`; стандартный `tasks --all` также не показал задач `spikes`.
- `./apps/android/gradlew -p apps/android -PincludeAndroidSpikes=true :spikes:lintDebug --console=plain` — `BUILD SUCCESSFUL`.
- WebView: `SPIKE_RESULT` получен; все API probes и round-trip Lezer/Yjs — `true`. `extractMetadata` 10k — 2 787.6 ms; `renameTag` median/p95 — 4 985.3/5 392.3 ms; `propagateTitleChange` — 5 003.6/5 091.1 ms; `appendUpdate` — 21.3/26.4 ms; launch-to-IIFE-ready — 638 ms. Activity PSS — 91 160 → 93 443 KiB; отдельный WebView renderer — 26 988–31 090 KiB по выборочным `adb dumpsys meminfo` примерно раз в 10 секунд.
- QuickJS: `QUICKJS_RESULT` получен; Lezer/Yjs, BigInt и Unicode property escapes — `true`; Intl, TextEncoder и TextDecoder — `false`. `extractMetadata` 10k — 32 334.9 ms; `renameTag` — 13 096.9/13 611.8 ms; `propagateTitleChange` — 13 061.9/13 510.8 ms; `appendUpdate` — 132.5/139.1 ms; launch-to-IIFE-ready — 210 ms; PSS — 45 001 → 127 904 KiB до закрытия runtime.
- Node direct-driver baseline: `extractMetadata` — 2 566.3 ms; `renameTag` — 1 151.8/1 223.6 ms; `propagateTitleChange` — 1 156.0/1 200.1 ms; `appendUpdate` — 6.56/7.53 ms. Это baseline того же IIFE и тестовой схемы, не строгая замена 20-прогонному benchmark этапа 1.
- `pnpm --filter @chernovik/core test` — 14 файлов, 268 тестов пройдены.
- TypeScript spike проверен командой `pnpm --filter @chernovik/editor exec tsc --ignoreConfig --noEmit --target ES2022 --module ESNext --moduleResolution Bundler --strict --noUncheckedIndexedAccess --lib ES2022,DOM,DOM.Iterable ../../apps/android/spikes/src/vite-env.d.ts ../../apps/android/spikes/src/benchmark.ts ../../apps/android/spikes/src/bridge-driver.ts` — код 0.
- `pnpm exec eslint apps/android/spikes/src/benchmark.ts apps/android/spikes/src/bridge-driver.ts` — код 0; Android lint XML не содержит issues.
- `pnpm format:check` — прошёл после исправления форматирования `apps/android/spikes/bench/node-run.mjs`, выявленного первым запуском CI; `git diff --check` — ошибок нет.
- PR [#18](https://github.com/ZikZodiac/chernovik/pull/18) открыт с базой `main` и по запросу пользователя слит через squash. Итоговый [CI run](https://github.com/ZikZodiac/chernovik/actions/runs/50678298873) зелёный: `ts`, `android`, `schema-compat-3.27`, `editor-e2e`, `ci-ok` — `pass`. Сводка проверок: [PR checks](https://github.com/ZikZodiac/chernovik/pull/18/checks).
- `./apps/android/gradlew -p apps/android projects --console=plain` без Gradle property — `BUILD SUCCESSFUL`; в дереве только `:app`, проекта `:spikes` нет. Android job в CI тоже прошёл с командой только для `:app` и без `-PincludeAndroidSpikes`.
- System SQLite эмулятора не содержит FTS5 (`no such module: fts5`). Для одинакового workload во всех трёх runtime применена обычная таблица с поисковыми проекциями; FTS5-поиск и пересчёт полного FTS5-индекса не проверялись.
- Проверка Android 8–10 и физического устройства не проводилась: доступен только API 36 AVD. Среда не подтвердила доступность системных образов API 26–29.
- `pnpm lint`, общий `pnpm format:check`, полный `pnpm test` и общий `pnpm build` не запускались. Core tests, targeted formatting/typecheck, Node runner и обе Android flavor-сборки проверены отдельно.

## Отклонения и принятые решения

- Заданный синхронный `SqlDriver` нельзя напрямую реализовать поверх асинхронного WebView bridge. Для измерения границ использован sync callback bridge; он не является целевой архитектурой. ADR выбирает WebView + будущий асинхронный batch API с атомарным native commit и version check.
- В SQLite spike-схеме FTS5 заменён обычной таблицей, поскольку SQLite эмулятора не поддерживает FTS5. Релизная БД должна использовать FTS5 согласно ADR-0005.
- Быстрая сборка Gradle не включает `:spikes`; экспериментальная сборка требует явного `-PincludeAndroidSpikes=true`.
- Первый CI run обнаружил только несоответствие Prettier в Node runner; файл отформатирован, повторный CI прошёл полностью.
- PR #18 принят и слит через squash по запросу пользователя.

## Не сделано

- Не реализованы batch API, version-check/retry и transaction apply в production-коде.
- Не измерены SQLite-WASM, импорт, FTS5 rebuild/migration или слабое физическое устройство.
- Не подтверждена совместимость API 26–29 на эмуляторе или устройстве.
- Не запускался полный CI-набор проекта.

## Новые зависимости

Зависимости добавлены только в `apps/android/spikes/build.gradle.kts`:

| Имя                                                | Версия | Лицензия                             | Назначение                                   |
| -------------------------------------------------- | ------ | ------------------------------------ | -------------------------------------------- |
| `io.github.dokar3:quickjs-kt`                      | 1.1.4  | Apache-2.0; включённый QuickJS — MIT | Встраиваемый движок B                        |
| `org.jetbrains.kotlinx:kotlinx-coroutines-android` | 1.11.0 | Apache-2.0                           | Изолированный запуск и тестовый host QuickJS |
| `androidx.webkit:webkit`                           | 1.15.0 | Apache-2.0                           | `WebViewAssetLoader` для варианта A          |

Новых зависимостей в релизных flavors и TypeScript workspace не добавлено. Для варианта C исследован Yrs 0.28.2, MIT; зависимость не добавлялась.

## Вопросы и риски

- Интеграция A заблокирована до выполнения gate ADR: p95 ≤ 3 000 ms на 1 000 заметок на самом слабом устройстве, атомарность, FTS5 и проверка Android 8–10.
- QuickJS быстрее запускается, но измеренные массовые операции существенно медленнее; отсутствие `TextDecoder` требует отдельного решения для импорта.
- Удерживать пользовательские данные в SQLite неизменными до успешной одной транзакции; не использовать FTS fallback из spike в приложении.

## Git-состояние ветки

Снимок после публикации PR и прохождения CI, до этого финального обновления отчёта:

```text
$ git log --oneline origin/main..HEAD
1c067a7 docs(android): record PR and CI status for stage 2.4
ae4fe16 style(android): format headless JS runner
da07b0c docs(android): include branch snapshot in task report
99e4c0c feat(android): add isolated headless JS spike
```

```text
$ git diff --stat origin/main...HEAD
 CHANGELOG.md                                       |   1 +
 apps/android/settings.gradle.kts                   |   4 +
 apps/android/spikes/README.md                      |  56 ++++
 apps/android/spikes/bench/node-run.mjs             | 244 ++++++++++++++++
 apps/android/spikes/build.gradle.kts               |  88 ++++++
 apps/android/spikes/src/benchmark.ts               | 323 +++++++++++++++++++++
 apps/android/spikes/src/bridge-driver.ts           | 197 +++++++++++++
 apps/android/spikes/src/main/AndroidManifest.xml   |  15 +
 apps/android/spikes/src/main/assets/index.html     |  17 ++
 apps/android/spikes/src/main/assets/run.js         |   2 +
 .../main/java/app/chernovik/spikes/MainActivity.kt | 226 ++++++++++++++
 .../java/app/chernovik/spikes/SpikeDatabase.kt     | 245 ++++++++++++++++
 apps/android/spikes/src/vite-env.d.ts              |  11 +
 apps/android/spikes/vite.benchmark.config.ts       |  19 ++
 apps/android/spikes/vite.core.config.ts            |  19 ++
 docs/adr/0008-android-headless-js.md               |  73 +++++
 docs/plan.md                                       |   2 +-
 docs/stages/2/report-2.4.md                        | 134 +++++++++
 18 files changed, 1675 insertions(+), 1 deletion(-)
```
