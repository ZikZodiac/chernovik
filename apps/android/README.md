# Android-приложение «Черновик»

## Открытие в Android Studio

Откройте каталог `apps/android` как Gradle-проект. Используются JDK 17 и Android SDK
API 37.2 для компиляции; приложение целится в API 37. Установленный Android Studio
должен поддерживать Android Gradle Plugin 9.5.3. Минимальная версия приложения —
Android 8.0 (API 26).

Версии плагинов и Compose BOM зафиксированы в `gradle/libs.versions.toml`. Kotlin
компилятор работает с JVM target 17.

## Сборка

Из каталога `apps/android`:

```sh
./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug
./gradlew :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
./gradlew :app:lintRustoreDebug :app:lintGooglePlayDebug
```

Для проверки отсутствия Google SDK в RuStore-сборке запустите из любого каталога:

```sh
apps/android/scripts/check-no-google-in-rustore.sh
```

Изменения токенов Compose генерируются из корня монорепозитория:

```sh
pnpm --filter @chernovik/tokens generate
```

Android-модуль подключает `packages/tokens/generated/kotlin` напрямую, поэтому
сгенерированный `ChernovikTokens.kt` не нужно копировать или менять вручную.

## Прототип редактора

Установить RuStore-debug-сборку:

```sh
cd apps/android
./gradlew :app:installRustoreDebug
```

Перед сборкой Gradle запускает `syncEditorAssets`, собирает
`@chernovik/editor-host` и копирует временные dist-ресурсы в generated assets.

На экране редактора доступна панель команд; «Диагностика» открывает WebView,
SQLite, журнал, мост и самотест.

Открыть Chrome DevTools:

1. Запустите debug-сборку на устройстве или эмуляторе.
2. Откройте `chrome://inspect` в Chrome.
3. Найдите WebView пакета приложения и выберите inspect.

Проверить восстановление после убийства процесса:

```sh
adb shell am force-stop app.chernovik.notes.debug
adb shell am start -n app.chernovik.notes.debug/app.chernovik.notes.MainActivity
```
