# Отчёт: 2.3 — прототип Android WebView

## Итог

Статус: **частично** — реализация пакета хоста, Android-моста, SQLite-журнала,
экрана диагностики и матрицы G1 выполнена. Реальный эмулятор/устройство в этой
среде не доступен, поэтому самотест и матрица G1 не могут быть заполнены
результатами устройства.

## Что сделано

- Добавлен пакет `@chernovik/editor-host`: Yjs IIFE, host IIFE, editor IIFE/CSS
  и index для загрузки через Android assets.
- Реализованы протокол версии 1, base64-обновления, ack, повтор `flush`,
  selection/scroll/composition-события и команды редактора.
- Добавлен Kotlin-мост на `WebViewCompat` с fallback на
  `addJavascriptInterface`, блокировкой внешних origin и asset loading.
- Добавлен `JournalStore` с WAL, `synchronous=NORMAL`, транзакциями и
  идемпотентным `INSERT OR IGNORE`.
- Добавлены Compose-экран редактора, панель команд, edge-to-edge/IME layout,
  экран диагностики и копирование JSON отчёта.
- Добавлены Gradle task `syncEditorAssets`, Android CI setup Node/pnpm и
  матрица G1.
- Добавлены JVM-тесты протокола/правил журнала и Compose smoke-сценарий.

## Изменённые файлы

```text
.github/workflows/ci.yml                           |  14 +
CHANGELOG.md                                       |   2 +
apps/android/README.md                             |  28 ++
apps/android/app/build.gradle.kts                  |  21 ++
apps/android/app/src/main/AndroidManifest.xml      |   3 +-
apps/android/app/src/main/java/app/chernovik/notes/ | 723 +++++++++
docs/adr/0007-android-bridge.md                   |  48 +
docs/stages/2/g1-matrix.md                         |  26 +
packages/editor-host/                              | 480 +++++
pnpm-lock.yaml                                     |  16 +
vitest.config.ts                                   |   6 +
30 files changed, 1470 insertions(+), 77 deletions(-)
```

## Git

```text
564c9f1 feat(android): add WebView editor prototype
```

## Как проверить

```sh
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm tokens:check
cd apps/android
ANDROID_HOME="$HOME/Android/Sdk" ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug
ANDROID_HOME="$HOME/Android/Sdk" ./gradlew :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
ANDROID_HOME="$HOME/Android/Sdk" ./gradlew :app:lintRustoreDebug :app:lintGooglePlayDebug
apps/android/scripts/check-no-google-in-rustore.sh
```

## Результаты проверок

- `pnpm format:check`: пройдено.
- `pnpm typecheck`: пройдено.
- `pnpm lint`: пройдено.
- `pnpm test`: пройдено, включая 268 core-тестов, 128 editor-тестов,
  9 tokens-тестов и editor-host-тест.
- `pnpm build`: пройдено.
- `pnpm tokens:check`: пройдено.
- Android unit-тесты: пройдено для `rustore` и `googlePlay`.
- Android lint: пройдено для обоих flavors.
- Сборка обоих APK: пройдено.
- RuStore check no Google: пройдено.
- Эмулятор и устройство: не запускались, в среде отсутствуют AVD/подключённое устройство.

## Размеры артефактов

| Артефакт         |           Размер |
| ---------------- | ---------------: |
| RuStore APK      | 13 384 425 bytes |
| Google Play APK  | 13 384 425 bytes |
| `yjs.iife.js`    |     82 584 bytes |
| `editor.iife.js` |    342 513 bytes |
| `host.iife.js`   |     65 473 bytes |
| `editor.css`     |      8 344 bytes |
| `index.html`     |        616 bytes |

## Замеры моста

```json
{
  "status": "not-run-on-emulator",
  "round100Bytes": { "repeats": 200, "medianMs": null, "p95Ms": null },
  "round100KBytes": { "repeats": 20, "medianMs": null, "p95Ms": null },
  "round1MBytes": { "repeats": 1, "medianMs": null, "p95Ms": null }
}
```

## Самотест

Не выполнен на эмуляторе/устройстве: отсутствует AVD и adb-устройство.

## Отклонения и принятые решения

- Эмуляционные и device-критерии отмечены как невыполненные, не заменены
  вымышленными замерами.
- Инструментальные тесты добавлены, но в CI не запускались.
- Системный SQLite использован только как журнал прототипа.

## Не сделано

- Запуск на эмуляторе/API и реальном устройстве.
- Поворот, Home/возврат, `am kill`, renderer crash и ручной G1-чеклист.
- Таблица замеров ADR-0007 без реальных чисел.

## Новые зависимости

- `androidx.webkit:webkit` версии `1.15.0`, Apache-2.0, для WebViewAssetLoader,
  WebMessageListener и asset-only загрузки.
- JavaScript-пакет использует уже разрешённые workspace-зависимости без новых
  сторонних библиотек.

## Вопросы и риски

- Требуется эмулятор API 26+ и устройство для реального IME/Gboard/Яндекс
  Клавиатуры.
- Старые WebView ниже Chromium 90 требуют ручной проверки и экрана причины.
- Полный JSON самотеста должен запускаться и копироваться на устройстве перед
  заполнением матрицы G1.
