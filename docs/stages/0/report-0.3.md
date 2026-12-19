# Отчёт: 0.3 — Android Gradle-каркас и интерфейсы магазинов

## Итог

Статус: готово. Собраны и проверены оба Android-flavor, no-op интерфейсы магазинов, экран Compose с токенами и проверки отсутствия Google SDK в RuStore. Debug-сборки, unit/UI-тесты и lint проходят.

## Что сделано

1. Создан одно-модульный проект `apps/android` на Gradle Kotlin DSL с version catalog и Gradle Wrapper 9.9.4.
2. Добавлены flavors `rustore` и `googlePlay`, поле `BuildConfig.STORE` (`rustore` / `google_play`) и суффикс `.debug` для debug application ID.
3. Добавлены `EntitlementProvider`, `BillingProvider`, `PushProvider`, `AppUpdateProvider`, `ReviewPromptProvider`, `StoreServices` и flavor-фабрики. Оба flavor используют no-op провайдеры; операции магазина возвращают `UNAVAILABLE` или `false`, entitlement — `free/none`.
4. Добавлен экран Compose с названием приложения, flavor и образцами сгенерированных цветовых токенов. Тема следует системной настройке и строит `ColorScheme` из `ChernovikColors`.
5. Добавлен скрипт проверки `rustoreReleaseRuntimeClasspath`; проверены чистый граф, временная Google-зависимость в `googlePlay` и временная Google-зависимость в общей конфигурации.
6. Добавлены JUnit и Compose UI-тесты, README Android-проекта и запись в `CHANGELOG.md`.

## Изменённые файлы

Android-проект, отчёт 0.3 и связанные изменения `.gitignore`/`CHANGELOG.md` включены в третий коммит. Kotlin source set токенов подключён через новый DSL AGP; общее дерево токенов не копируется.

## Как проверить

Из `apps/android`:

```sh
./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest \
  :app:lintRustoreDebug :app:lintGooglePlayDebug
scripts/check-no-google-in-rustore.sh
```

UI-тесты на подключённом эмуляторе:

```sh
./gradlew :app:connectedRustoreDebugAndroidTest \
  :app:connectedGooglePlayDebugAndroidTest
```

Для генерации и проверки Kotlin-токенов из корня:

```sh
pnpm --filter @chernovik/tokens generate
pnpm tokens:check
```

## Результаты проверок

- Android acceptance-команда assemble/unit-test/lint вместе с `:app:processRustoreReleaseManifest` — `BUILD SUCCESSFUL in 1m 20s`; оба flavor собраны, по 2 unit-теста прошли для каждого.
- Compose UI-тесты прошли для обоих flavors на Pixel 8 (Android 16) в светлом и тёмном системном режиме: четыре flavor/theme тестовых прогона в двух Gradle-вызовах, оба завершились `BUILD SUCCESSFUL`; проверены текст «Черновик» и название flavor.
- `scripts/check-no-google-in-rustore.sh` — `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- Отрицательная проверка guard: временная зависимость `com.google.android.gms:play-services-base:18.11.1` только в `googlePlay` не попала в RuStore runtime-граф и проверка прошла. Та же зависимость во временной общей `implementation` привела к ожидаемому коду 1 и сообщению `Google dependency found in rustoreReleaseRuntimeClasspath`. Временные зависимости удалены.
- `:app:processRustoreReleaseManifest` прошёл. В merged manifest `app/build/intermediates/merged_manifests/rustoreRelease/processRustoreReleaseManifest/AndroidManifest.xml` поиск Firebase, Google Play Services и BillingClient ничего не нашёл.
- `aapt dump badging` debug APK показал `app.chernovik.notes.debug`, label `Черновик` и локальную adaptive launcher icon.
- Проверка обновления токена: временно изменено `bg-canvas.light` с `#FAF9F6` на `#FBF9F6`; `pnpm --filter @chernovik/tokens generate` создал `Color(0xFFFBF9F6)` в `ChernovikTokens.kt`, после чего `:app:compileRustoreDebugKotlin` прошёл без изменений Kotlin-кода. Токен восстановлен, генератор повторно запущен; исходное значение `#FAF9F6` подтверждено.
- `pnpm install --frozen-lockfile` прошёл. `pnpm format`, `pnpm tokens:check`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` и `pnpm build` прошли; TypeScript: 12 тестов в 4 пакетах.
- Проверен установленный toolchain: JDK 17.0.21, Gradle 9.9.4.
- `./gradlew buildEnvironment` подтвердил classpath `org.jetbrains.kotlin:kotlin-gradle-plugin:2.5.0`.

## Отклонения и принятые решения

- Версии на 19.12.2026: AGP 9.5.3, Kotlin 2.5.0, Compose BOM 2026.12.00, Material 3 1.5.0 (разрешён BOM), `compileSdk` 37.2, `targetSdk` 37, `minSdk` 26.
- Успешно включён штатный Kotlin и новый DSL AGP 9.5.3: удалены `android.builtInKotlin=false`, `android.newDsl=false` и плагин `org.jetbrains.kotlin.android`. KGP 2.5.0 явно добавлен в root buildscript classpath, Compose compiler plugin сохранён. Дополнительный Kotlin source directory подключается через `kotlin.directories` нового DSL.
- В окружении первая загрузка Maven Central из Gradle завершилась TLS-ошибкой. Для первичной загрузки зависимостей использован одноразовый локальный init-скрипт с зеркалом Maven Central; он не находится в репозитории. После заполнения Gradle-кэша точная acceptance-команда без init-скрипта прошла.
- SDK Manager в окружении не получил индекс от `dl.google.com` (404). Платформа Android 37.2 загружена с официального зеркала Google и проверена по SHA-1 из SDK repository metadata; локальные SDK-файлы не добавлялись в проект.

## Не сделано

Нет невыполненных пунктов промпта. Полная release APK-сборка не требовалась; для release проверен merged manifest. `git clean -xfd` не запускался: проверки выполнены в рабочем checkout с подготовленными изменениями этапов 0.1–0.3, чтобы не удалять их до коммитов.

## Новые зависимости

Новых runtime-зависимостей вне разрешённого списка нет. KGP `2.5.0` добавлен в buildscript classpath через version catalog, как требовалось; лицензия Apache-2.0. AndroidX-компоненты лицензированы Apache-2.0; JUnit 4 — EPL-1.0.

| Flavor       | Runtime / UI                                                                                                                                                                                                                             | Только debug или тесты                                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `rustore`    | `androidx.core:core-ktx:1.19.0`; `androidx.activity:activity-compose:1.12.0`; Compose BOM `2026.12.00`, `androidx.compose.ui:ui:1.13.1`, `androidx.compose.material3:material3:1.5.0`; `androidx.lifecycle:lifecycle-runtime-ktx:2.10.0` | Debug: `androidx.compose.ui:ui-tooling:1.13.1`; Android UI tests: `androidx.compose.ui:ui-test-junit4:1.13.1`; unit tests: `junit:junit:4.13.2` |
| `googlePlay` | Те же общие зависимости                                                                                                                                                                                                                  | Те же debug- и test-зависимости                                                                                                                 |

Специфичных для магазина зависимостей в обоих flavor нет.

## Вопросы и риски

- `minSdk = 26` остаётся рабочим допущением до гейта G1, как указано в плане.
- `git log --oneline main..stage-0/foundation` после коммита показывает ровно три этапных коммита в порядке 0.3, 0.2, 0.1; `git status --short --branch` показывает только `## stage-0/foundation`. Хеши и полный `git diff --stat main..stage-0/foundation` приведены в ответе.
