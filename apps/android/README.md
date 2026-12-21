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

В Windows PowerShell используйте `gradlew.bat`. Gradle-задача `syncEditorAssets`
вызывает `sh` и `cp`, поэтому в `PATH` должны быть Git for Windows `bin` и
`usr\bin`; `JAVA_HOME` должен указывать на установленный JDK 17:

```powershell
$env:JAVA_HOME = 'C:\путь\к\jdk-17'
$env:PATH = 'C:\Program Files\Git\bin;C:\Program Files\Git\usr\bin;' + $env:PATH
Set-Location C:\projects\chernovik\apps\android
.\gradlew.bat :app:assembleRustoreDebug :app:assembleGooglePlayDebug
.\gradlew.bat :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
```

Для сборки и установки отдельной debug-песочницы:

```powershell
.\gradlew.bat -PbenchSuffix=.bench :app:installRustoreDebug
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

Для аппаратных замеров можно установить отдельную debug-песочницу:

```sh
./gradlew -PbenchSuffix=.bench :app:installRustoreDebug
```

Она получает `applicationId` `app.chernovik.notes.debug.bench` и отдельную
базу данных. Без `benchSuffix` идентификатор обычной debug-сборки не меняется;
release-варианты свойство не использует.

Проверить восстановление после убийства процесса:

```sh
adb shell am force-stop app.chernovik.notes.debug
adb shell am start -n app.chernovik.notes.debug/app.chernovik.notes.MainActivity
```
