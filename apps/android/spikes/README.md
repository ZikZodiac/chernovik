# Android headless-JS spike

Изолированный исследовательский APK: его модуль не входит в RuStore/Google
Play flavors приложения и не конфигурируется в обычных Gradle jobs.

## Сборка

Из `apps/android`:

```sh
./gradlew -PincludeAndroidSpikes=true :spikes:assembleDebug
```

Gradle отдельно собирает DOM-free IIFE `@chernovik/core` и общий benchmark runner
в `spikes/build/generated/assets/spike/`. Для Node-сравнения после сборки
выполните из корня репозитория:

```sh
node apps/android/spikes/bench/node-run.mjs
```

## Замеры на Android

Установите APK и запускайте каждый движок отдельным чистым процессом:

```sh
adb install -r apps/android/spikes/build/outputs/apk/debug/spikes-debug.apk
adb shell am force-stop app.chernovik.spikes
adb shell am start -n app.chernovik.spikes/.MainActivity --es mode webview
# В другом терминале: дождаться SPIKE_RESULT и остановить logcat через Ctrl+C.
adb logcat -s ChernovikSpike:I '*:S'
# После результата снова запустить команды ниже в первом терминале.
adb shell am force-stop app.chernovik.spikes
adb shell am start -n app.chernovik.spikes/.MainActivity --es mode quickjs
# Во втором терминале дождаться QUICKJS_RESULT.
adb logcat -s ChernovikSpike:I '*:S'
```

В `SPIKE_RESULT` публикуются измерения `extractMetadata` на 10 000 заметках,
`renameTag` на 1 000, распространения переименования на 1 000 входящих ссылок и
`appendUpdate` для заметки 50 000 символов. У операций — пять измерений;
создание набора данных не входит во время самих операций. SQLite-вызовы синхронны
и выполняются через локальный bridge; это экспериментальный транспорт, не
контракт приложения.

В системной SQLite эмулятора нет FTS5. Поэтому общий benchmark runner подменяет
только виртуальную FTS5-таблицу и её триггеры обычной таблицей SQLite; Node и оба
Android-движка используют эту же схему. Поиск и пересчёт самого FTS5-индекса этим
прогоном не измеряются. Релизное приложение обязано использовать SQLite с FTS5
согласно ADR-0005.

`mode=webview` запускает невидимый WebView через `WebViewAssetLoader`.
`mode=quickjs` запускает `quickjs-kt` и вызывает те же IIFE и тестовый набор.
APK, JS-ресурсы и нативные `.so` QuickJS остаются только в `spikes`; обычная
сборка приложения не включает модуль. Эмуляторные результаты не заменяют
измерения на физическом устройстве.
