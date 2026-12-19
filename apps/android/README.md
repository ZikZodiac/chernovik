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
