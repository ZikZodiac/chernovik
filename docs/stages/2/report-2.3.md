# Отчёт: 2.3 — прототип Android WebView

## Итог

Статус: **частично** — прототип проверен на доступном эмуляторе API 36, полный
самотест пройден. CI для исходного PR SHA был зелёным; новые изменения ещё
нужно отправить и проверить в CI. PR не слит.

## Что сделано

- Ветка `stage-2/2.3-android-webview-prototype` и PR [#17](https://github.com/ZikZodiac/chernovik/pull/17) с базой `main` сохранены открытыми.
- Ссылка на CI: [проверки PR #17](https://github.com/ZikZodiac/chernovik/pull/17/checks).
- Исправлен native→WebView маршрут: `JavaScriptReplyProxy` доставляет сообщения
  через объект `ChernovikAndroid`, поэтому хост теперь слушает и его, и
  `window` (fallback). Добавлен регрессионный тест команд и ack.
- Установлен APK RuStore и проверены поворот, Home/возврат, смерть процесса,
  восстановление из SQLite, renderer crash и полный bridge/SQLite self-test.
- Доступный AVD — `Pixel_8`, Google APIs x86_64, Android 16 / API 36. KVM
  доступен (`/dev/kvm`). WebView: `com.google.android.webview`
  `133.0.6943.137`; SQLite `3.44.3`.
- AVD запускался с `-no-snapshot -no-boot-anim -gpu swiftshader_indirect`.
- Запросы `sdkmanager` для API 34 и API 26 завершились сообщением
  `Failed to connect to remote repository`; вместо выдуманных замеров использован
  установленный API 36.

## Эмулятор: критерии приёмки

- Поворот: Activity пересоздалась; после поворота редактор восстановил `Hello
world` из журнала.
- Home/возврат: Activity осталась в задаче, приложение вернулось на передний
  план, текст сохранился.
- Смерть процесса: `run-as app.chernovik.notes.debug kill 6375` завершила
  процесс по конкретному PID; после запуска приложение восстановило `Hello
world`. Вместо `adb shell am kill <package>` использован PID-вариант, так как
  среда разрешает завершение процесса только по конкретному PID.
- Renderer crash: через DevTools выполнен `Page.navigate` на `chrome://crash`;
  CDP вернул ожидаемый `net::ERR_ABORTED`, записано событие
  `RENDER_PROCESS_crash`, WebView пересоздан, текст восстановлен из SQLite.
- Полный самотест завершился со статусом `passed`: 200×100 B, 20×100 KiB,
  1×1 MiB round-trip; 1000 записей SQLite по 50 B; подтверждённая вставка 20 000
  символов; reload и compaction с одинаковой checksum.
- После самотеста тестовый текст удалён, исходная демонстрационная заметка
  восстановлена до `Hello world` и сохранена в SQLite.
- Instrumentation smoke-test: `editorScreenShowsCommandBar` — 1 тест, 0
  failed, 0 ignored (AndroidJUnitRunner logcat).

### JSON самотеста

```json
{
  "status": "passed",
  "bridge": {
    "round100Bytes": {
      "medianMs": 1.2000000001862645,
      "p95Ms": 6.899999999906868
    },
    "round100KBytes": {
      "medianMs": 29.0999999998603,
      "p95Ms": 91
    },
    "round1MBytes": {
      "medianMs": 135.5,
      "p95Ms": 135.5
    }
  },
  "writes1000By50Bytes": {
    "updates": 1000,
    "bytesEach": 50,
    "ms": 106.025658
  },
  "insert20k": {
    "insertedChars": 20000,
    "documentChars": 20011,
    "journalAcked": true,
    "textHash": "f6ac9467"
  },
  "restartRecovery": {
    "textMatches": true,
    "expectedHash": "f6ac9467",
    "actualHash": "f6ac9467"
  },
  "compression": {
    "textHashBefore": "f6ac9467",
    "restoredTextMatches": true,
    "restoredHash": "f6ac9467"
  },
  "durationMs": 1694
}
```

## Изменённые файлы

Вывод `git diff --stat` относительно `main` и перечень коммитов будут обновлены
после отправки финальных изменений.

## Как проверить

```sh
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm tokens:check
cd apps/android
./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug
./gradlew :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
./gradlew :app:lintRustoreDebug :app:lintGooglePlayDebug
```

## Результаты проверок

- `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm test`,
  `pnpm build`, `pnpm tokens:check`: пройдены.
- Android assemble, unit tests и lint для `rustoreDebug` и `googlePlayDebug`:
  `BUILD SUCCESSFUL`.
- `apps/android/scripts/check-no-google-in-rustore.sh`: пройдено, Google
  dependencies в RuStore runtime classpath не найдены.
- `:app:connectedRustoreDebugAndroidTest`: Gradle завершился успешно; logcat
  подтвердил `run finished: 1 tests, 0 failed, 0 ignored`.
- CI исходного SHA PR #17: `ts`, `android`, `schema-compat-3.27`, `editor-e2e`,
  `ci-ok` — все `SUCCESS`. Для финального SHA требуется новый прогон.
- Connected instrumentation command:

  ```sh
  export ANDROID_HOME="$HOME/Android/Sdk" ANDROID_SDK_ROOT="$HOME/Android/Sdk"
  export ADB_SERVER_SOCKET=tcp:5039 ANDROID_ADB_SERVER_PORT=5039
  cd apps/android
  ./gradlew :app:connectedRustoreDebugAndroidTest -Pandroid.adbServerPort=5039
  ```

  Result: `BUILD SUCCESSFUL`; logcat `run finished: 1 tests, 0 failed, 0 ignored`.

- Нерабочие команды: попытка `prettier --write` с `.kt` файлом остановлена
  отсутствующим Kotlin parser; Kotlin проверен Gradle lint. Первая попытка
  connected test не видела TCP-serial через дополнительный collector; после
  отключения дублирующего serial тест пройден на `emulator-5554`.

## Отклонения и принятые решения

- API 34/26 system images не скачались из-за сетевой ошибки репозитория; для
  проверки использован имеющийся API 36.
- `adb shell am kill <package>` заменён завершением конкретного PID под
  `run-as`; восстановление после смерти процесса фактически проверено.
- Renderer crash подтверждён native-событием и восстановлением, несмотря на
  `net::ERR_ABORTED` в DevTools при переходе на `chrome://crash`.

## Не сделано

- Проверки на физическом устройстве и ручной G1-чеклист с Gboard и Яндекс
  Клавиатурой.
- Проверка Android 8 / API 26 и старого WebView: соответствующий image не
  удалось скачать.
- Re-run CI на финальном SHA и обновление его ссылки/результатов в этом отчёте.

## Новые зависимости

- `androidx.webkit:webkit` `1.15.0`, Apache-2.0 — WebViewAssetLoader,
  WebMessageListener и локальная загрузка assets.
- Для исправления и тестирования моста новые зависимости не добавлялись.

## Вопросы и риски

- Сценарии клавиатур и IME остаются для проверки на физическом Android-устройстве.
- Сборка и все приёмочные проверки API 36 не заменяют тест старых WebView.
