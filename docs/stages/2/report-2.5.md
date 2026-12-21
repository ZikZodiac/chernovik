# Отчёт: 2.5 — физическая проверка G1 на Redmi Note 9S

## Итог

Статус: **частично**. На физическом Xiaomi Redmi Note 9S (Android 16, API 36)
установлена RuStore-debug-сборка, три самотеста прошли, а основные ADB-сценарии
WebView и lifecycle воспроизведены. Ручные IME-жесты не выполнялись; 5-минутная
нагрузка обнаружила устойчивый рост PSS renderer. Результат недостаточен для Go
по G1 и для подтверждения минимальной версии Android.

## Что сделано

- Проверено, что обновлённый `origin/main` включает PR #16, #17 и #18; рабочая
  ветка создана от `origin/main`.
- Собран паспорт устройства с хэшированными идентификаторами.
- Установлена и запущена `rustoreDebug`; самотест выполнен три раза, JSON каждого
  прогона и медианы приведены ниже.
- Через ADB проверены вставка длинных заметок, прокрутка, поворот, фон/возврат,
  восстановление после смерти процесса, renderer crash и ввод через adb/CDP.
- Созданы пошаговая форма ручных проверок, JSON-шаблон ответа и скрипт
  восстановления исходных настроек устройства.

## Изменённые файлы

- `docs/stages/2/report-2.5.md` — результаты этого прогона.
- `docs/stages/2/g1-device-redmi-note-9s.md` и
  `docs/stages/2/g1-device-redmi-note-9s.json` — форма ручной проверки и шаблон
  ответа.
- `docs/stages/2/g1-device-redmi-note-9s/restore-device-state.sh` — восстановление
  временных настроек и удаление перечисленных временных XML-файлов устройства.
- `docs/stages/2/g1-device-redmi-note-9s/screenshots/` — скриншоты автоматических
  сценариев; на них только синтетический текст.
- `CHANGELOG.md` — запись о результатах физического прогона.

## Паспорт устройства

| Поле                              | Результат                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| Производитель / модель            | Xiaomi / Redmi Note 9S                                                              |
| `ro.product.device`               | `curtana`                                                                           |
| Android / SDK / патч безопасности | 16 / 36 / 2026-10-01                                                                |
| SoC                               | `SM7125`; `/proc/cpuinfo`: Qualcomm ATOLL-AB                                        |
| CPU                               | 8 ядер: 6 × 1.8048 GHz и 2 × 2.3232 GHz (максимальные частоты cpufreq)              |
| ОЗУ                               | `MemTotal` 3,690,564 KiB; `MemAvailable` 483,504 KiB при сборе паспорта             |
| `ro.config.low_ram`               | Не задан                                                                            |
| Экран                             | 1080 × 2400, 440 dpi, текущая частота 60.000004 Hz                                  |
| WebView                           | `com.google.android.webview`, 159.0.8154.107; текущий и preferred package совпадают |
| Доступные WebView packages        | `com.google.android.webview`                                                        |
| Fingerprint                       | SHA-256, первые 8 знаков: `756250a1`                                                |
| Serial                            | В отчёт не включён; SHA-256, первые 8 знаков: `d329b7ca`                            |
| Локаль                            | `ru-RU`                                                                             |
| Google services                   | Присутствуют                                                                        |
| Активная клавиатура               | `ru.yandex.androidkeyboard/com.android.inputmethod.latin.LatinIME`                  |

Пакеты input method и версии из `ime list -a` / Package Manager:

| Пакет                                           | Версия                                                  |
| ----------------------------------------------- | ------------------------------------------------------- |
| `com.google.android.inputmethod.latin` (Gboard) | `18.8.4.1022711984-release-arm64-v8a`                   |
| `ru.yandex.androidkeyboard`                     | `132.14`                                                |
| `com.android.inputmethod.latin`                 | `16`                                                    |
| `com.google.android.tts` (voice input service)  | `googletts.google-speech-apk_20261123.02_p0.1028560934` |
| `com.google.android.gms` (Autofill IME service) | `26.49.34 (260400-1044288524)`                          |

## Как проверить

Из корня репозитория:

```sh
git fetch origin
./apps/android/gradlew -p apps/android :app:installRustoreDebug --console=plain
adb shell am start -W -n app.chernovik.notes.debug/app.chernovik.notes.MainActivity
./apps/android/gradlew -p apps/android -PincludeAndroidSpikes=true :spikes:assembleDebug --console=plain
```

Для ручных сценариев использовать [форму устройства](./g1-device-redmi-note-9s.md)
и [JSON-шаблон](./g1-device-redmi-note-9s.json). До ручного прогона их колонки
результатов пусты.

Для возврата настроек выполнить `ADB=/home/void/Android/Sdk/platform-tools/adb
./docs/stages/2/g1-device-redmi-note-9s/restore-device-state.sh 1 0 1.0 1.0 null
ru.yandex.androidkeyboard/com.android.inputmethod.latin.LatinIME`.

## Результаты проверок

### Обновление main, сборка и запуск

- `git fetch origin` — выполнено; `origin/main` указывает на
  `1ab267c7 feat(android): исследовать headless JS для Android (#18)`.
- `git merge-base --is-ancestor` для commit PR #16 (`91e37ba`), #17 (`73ec484`)
  и #18 (`1ab267c`) относительно `origin/main` — все три проверки вернули код 0.
- `adb devices -l` через `/home/void/Android/Sdk/platform-tools/adb` — одно
  подключённое физическое устройство.
- `./apps/android/gradlew -p apps/android :app:installRustoreDebug --console=plain`
  — `BUILD SUCCESSFUL`, установлено на одном устройстве.
- `adb shell am start -W -n app.chernovik.notes.debug/app.chernovik.notes.MainActivity`
  — `Status: ok`, `LaunchState: COLD`, `TotalTime: 2318 ms`.
- После запуска и сценариев `FATAL EXCEPTION` не обнаружен; в журнале приложения
  и диагностических событиях `BLOCKED_EXTERNAL` не обнаружен.
- В manifest/package нет `android.permission.INTERNET`. `ss -tpn` на устройстве
  вернул `Permission denied`; `dumpsys netstats` содержит UID-статистику, которая
  сама по себе не подтверждает наличие или отсутствие активного сокета. Поэтому
  отсутствие соединений не объявляется доказанным.

### Самотест — 3 прогона

JSON считан из экрана диагностики через `uiautomator dump`; код приложения для
вывода JSON в `logcat` не менялся.

Прогон 1:

```json
{
  "status": "passed",
  "bridge": {
    "round100Bytes": {
      "medianMs": 3.399999998509884,
      "p95Ms": 8.799999997019768
    },
    "round100KBytes": {
      "medianMs": 28.550000000745058,
      "p95Ms": 77.39999999850988
    },
    "round1MBytes": {
      "medianMs": 197.10000000149012,
      "p95Ms": 197.10000000149012
    }
  },
  "writes1000By50Bytes": { "updates": 1000, "bytesEach": 50, "ms": 188.659218 },
  "insert20k": {
    "insertedChars": 20000,
    "documentChars": 20000,
    "journalAcked": true,
    "textHash": "4ac82165"
  },
  "restartRecovery": {
    "textMatches": true,
    "expectedHash": "4ac82165",
    "actualHash": "4ac82165"
  },
  "compression": {
    "textHashBefore": "4ac82165",
    "restoredTextMatches": true,
    "restoredHash": "4ac82165"
  },
  "durationMs": 2944
}
```

Прогон 2:

```json
{
  "status": "passed",
  "bridge": {
    "round100Bytes": { "medianMs": 1.5, "p95Ms": 3.6999999955296516 },
    "round100KBytes": {
      "medianMs": 35.94999999552965,
      "p95Ms": 79.89999999850988
    },
    "round1MBytes": {
      "medianMs": 231.89999999850988,
      "p95Ms": 231.89999999850988
    }
  },
  "writes1000By50Bytes": { "updates": 1000, "bytesEach": 50, "ms": 172.942604 },
  "insert20k": {
    "insertedChars": 20000,
    "documentChars": 40000,
    "journalAcked": true,
    "textHash": "444dc085"
  },
  "restartRecovery": {
    "textMatches": true,
    "expectedHash": "444dc085",
    "actualHash": "444dc085"
  },
  "compression": {
    "textHashBefore": "444dc085",
    "restoredTextMatches": true,
    "restoredHash": "444dc085"
  },
  "durationMs": 2128
}
```

Прогон 3:

```json
{
  "status": "passed",
  "bridge": {
    "round100Bytes": {
      "medianMs": 2.649999998509884,
      "p95Ms": 5.700000002980232
    },
    "round100KBytes": {
      "medianMs": 32.850000001490116,
      "p95Ms": 76.39999999850988
    },
    "round1MBytes": {
      "medianMs": 189.10000000149012,
      "p95Ms": 189.10000000149012
    }
  },
  "writes1000By50Bytes": { "updates": 1000, "bytesEach": 50, "ms": 175.157396 },
  "insert20k": {
    "insertedChars": 20000,
    "documentChars": 60000,
    "journalAcked": true,
    "textHash": "97920a25"
  },
  "restartRecovery": {
    "textMatches": true,
    "expectedHash": "97920a25",
    "actualHash": "97920a25"
  },
  "compression": {
    "textHashBefore": "97920a25",
    "restoredTextMatches": true,
    "restoredHash": "97920a25"
  },
  "durationMs": 2506
}
```

| Метрика                           | Медиана трёх прогонов | Эмулятор из ADR-0007 | Отношение к эмулятору |
| --------------------------------- | --------------------: | -------------------: | --------------------: |
| Bridge 100 B, `medianMs`          |               2.65 ms |               1.2 ms |       2.21× медленнее |
| Bridge 100 B, `p95Ms`             |                5.7 ms |               6.9 ms |                 0.83× |
| Bridge 100 KB, `medianMs`         |              32.85 ms |              29.1 ms |       1.13× медленнее |
| Bridge 100 KB, `p95Ms`            |               77.4 ms |                91 ms |                 0.85× |
| Bridge 1 MB, `medianMs` / `p95Ms` |      197.1 / 197.1 ms |     135.5 / 135.5 ms |       1.45× медленнее |
| 1 000 записей по 50 B             |            175.157 ms |           106.026 ms |       1.65× медленнее |

Все три статуса `passed`. Важно: `documentChars` растёт 20k → 40k → 60k при
последовательных прогонах, то есть self-test добавляет контрольный текст к уже
содержащемуся в `prototype` документу, а не начинает каждый раз с чистого
состояния. После теста созданные данные очищены; исходный журнал до проверки
содержал 0 строк.

### Автоматические сценарии 4–10

| Сценарий                     | Результат                                 | Наблюдаемое                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Скриншот                                                                                               |
| ---------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 20k-кнопка, прокрутка        | Дефект/частично                           | Кнопка с подписью «20 000» вставляет 21 500 символов по длине передаваемой строки. После 30 свайпов вниз и 30 вверх: `gfxinfo framestats` — 63 кадра; 31/63 (49.21%) дольше 16 ms, 13/63 (20.63%) дольше 32 ms; p95 69 ms, p99 150 ms. Activity PSS 118,742 → 151,528 KiB; связанный WebView renderer 52,601 → 56,907 KiB.                                                                                                                                                                                                                                                                        | [04-20k-editor.png](./g1-device-redmi-note-9s/screenshots/04-20k-editor.png)                           |
| 50k-кнопка, прокрутка        | OK по восстановлению / метрики ограничены | Кнопка формирует 50 000 символов. После 30 свайпов вниз и 30 вверх: 1 199 кадров; 99/1 199 (8.26%) дольше 16 ms, 2/1 199 (0.17%) дольше 32 ms; p95 18 ms, p99 23 ms. Activity PSS 158,530 → 169,170 KiB; renderer 52,014 → 60,610 KiB.                                                                                                                                                                                                                                                                                                                                                            | [04-50k-editor.png](./g1-device-redmi-note-9s/screenshots/04-50k-editor.png)                           |
| Поворот                      | Дефект/частично                           | Выполнено 5 циклов 0→1→0→3→0 с выключенным autorotate. WebView оставался готов, заполнял доступную область, toolbar «Диагностика» присутствовал, DOM-caret signature (selection offset 17) сохранялся на всех 20 переходах. В landscape с активной Яндекс Клавиатурой `visualViewport` сжимался примерно до 873×55 CSS px; курсор/редактор занимали мало доступной области. Системный dump display при этом продолжал печатать rotation 0, поэтому переходы дополнительно подтверждены viewport и скриншотом.                                                                                     | [05-rotation-landscape.png](./g1-device-redmi-note-9s/screenshots/05-rotation-landscape.png)           |
| Фон / возврат и trim         | OK                                        | 10 циклов HOME, пауза 5 секунд и возврат: WebView готов, позиция DOM-каретки оставалась 17. `am send-trim-memory ... RUNNING_CRITICAL` выполнен; после возврата состояние сохранялось.                                                                                                                                                                                                                                                                                                                                                                                                            | [06-background-return.png](./g1-device-redmi-note-9s/screenshots/06-background-return.png)             |
| Смерть процесса              | OK с оговоркой                            | После наблюдаемого ack тестовый marker восстановлен после ухода в фон и остановки процесса. `run-as ... kill <pid>` заблокирован SELinux; использован `am force-stop` после HOME. Во второй попытке после CDP input немедленный force-stop последовал через 367 ms; ack event не наблюдался до команды, но marker восстановился. Потеря в этом конкретном интервале не обнаружена; commit мог завершиться до доставки ack.                                                                                                                                                                        | [07-process-recovery.png](./g1-device-redmi-note-9s/screenshots/07-process-recovery.png)               |
| Renderer crash               | OK                                        | CDP `Page.navigate` на `chrome://crash` вернул ожидаемый `net::ERR_ABORTED`; записано `RENDER_PROCESS_crash`, WebView заново загрузился, acked и быстро введённый marker присутствовали после восстановления.                                                                                                                                                                                                                                                                                                                                                                                     | [08-renderer-crash-recovery.png](./g1-device-redmi-note-9s/screenshots/08-renderer-crash-recovery.png) |
| ADB ввод и мост              | OK для автоматического ввода              | Латиница вставлена `adb shell input text`; кириллица — `Input.insertText` через CDP, это **не настоящий IME**. После ввода журнал вырос с 3 строк / 90,111 B до 32 строк / 93,348 B.                                                                                                                                                                                                                                                                                                                                                                                                              | [09-input-bridge.png](./g1-device-redmi-note-9s/screenshots/09-input-bridge.png)                       |
| Непрерывная нагрузка 5 минут | Дефект/частично                           | Первый, невалидный по темпу ввод остановлен на 600 s: PSS renderer вырос с 96,383 KiB до 849,447 KiB за первые 300 s и до 1,493,224 KiB к 581 s; Activity PSS оставался около 178–199 MiB. Повторный контролируемый прогон завершился за 306 s: 417 порций по 20 символов; crash — 0. Renderer PSS по 30-секундным точкам: 87,560 → 204,329 KiB (рост 116,769 KiB); Activity PSS: 186,559 → 197,168 KiB. Журнал после прогона: 8,390 строк / 282,302 B. Батарея: 36.0°C до и 36.7°C после. Память renderer заметно росла и во втором прогоне; первый прогон не считать валидным темповым замером. | [10-load-end.png](./g1-device-redmi-note-9s/screenshots/10-load-end.png)                               |

### Headless-JS spike — ADR-0008

Сборка `./apps/android/gradlew -p apps/android -PincludeAndroidSpikes=true
:spikes:assembleDebug --console=plain` завершилась `BUILD SUCCESSFUL`. APK spike
установлен отдельно от приложения. Приведённый ниже WebView JSON получен из
`ChernovikSpike` / `SPIKE_RESULT` после выполнения всех workload на физическом
устройстве:

```json
{
  "appendUpdate50k": {
    "medianMs": 55.69999999552965,
    "p95Ms": 75.60000000149012
  },
  "dataset": { "notes": 10000, "operationNotes": 1000 },
  "engine": "webview",
  "extractMetadata10k": { "elapsedMs": 8932.10000000149 },
  "featureSupport": {
    "bigint": true,
    "cryptoGetRandomValues": true,
    "intl": true,
    "lezerAndYjsRoundTrip": true,
    "textDecoder": true,
    "textEncoder": true,
    "unicodePropertyEscapes": true
  },
  "memoryAfter": {
    "javaHeapUsedBytes": 22330336,
    "nativeHeapAllocatedBytes": 15737152,
    "processPssKb": 96773
  },
  "memoryBefore": {
    "javaHeapUsedBytes": 9998688,
    "nativeHeapAllocatedBytes": 13376384,
    "processPssKb": 77012
  },
  "metadataTags": 10000,
  "propagateTitleChange1k": {
    "medianMs": 27769.70000000298,
    "p95Ms": 51013.10000000149
  },
  "propagatedNoteCount": 1000,
  "renameTag1k": {
    "medianMs": 32186.20000000298,
    "p95Ms": 38325.10000000149
  },
  "renamedNoteCount": 1000,
  "startupMs": 869.054166
}
```

| Показатель                                  |     Физический WebView |   Эмулятор, ADR-0008 |                                   Отношение |
| ------------------------------------------- | ---------------------: | -------------------: | ------------------------------------------: |
| `extractMetadata`, 10 000                   |             8,932.1 ms |           2,787.6 ms |                             3.20× медленнее |
| `renameTag`, 1 000, median / p95            | 32,186.2 / 38,325.1 ms | 4,985.3 / 5,392.3 ms |                               6.46× / 7.11× |
| `propagateTitleChange`, 1 000, median / p95 | 27,769.7 / 51,013.1 ms | 5,003.6 / 5,091.1 ms |                              5.55× / 10.02× |
| `appendUpdate`, 50 000 знаков, median / p95 |         55.7 / 75.6 ms |       21.3 / 26.4 ms |                               2.62× / 2.86× |
| Engine ready                                |               869.1 ms |               638 ms |                                       1.36× |
| Activity PSS до → после                     |    77,012 → 96,773 KiB |  91,160 → 93,443 KiB | Разные устройства; напрямую не сопоставлять |

`renameTag` **не проходит** ADR-0008: физический p95 38.325 s при требовании
≤ 3 s. Для прохождения на этом устройстве потребуется сократить измеренное время
как минимум в 12.78 раза. Это пока не тест слабейшего устройства. Долю накладных
расходов моста отдельно не измеряли: для этого spike потребовался бы отдельный
runner с сопоставимым workload и вызовом-заглушкой; измерения не смешивались с
production-кодом.

QuickJS запущен один раз в отдельном свежем процессе. JSON-результат не появился
за 10 минут 1 секунду: процесс создан в 13:28:28 и остановлен через
`am force-stop` в 13:38:29. Последний `top` перед остановкой показал ~96% одного
CPU и RES около 222 MiB; это не PSS и не результат бенчмарка. Поскольку
`QUICKJS_RESULT` не получен, значения операций/startup/memory для QuickJS
отсутствуют и сравнение движков на этом устройстве неполное.

### Ручные сценарии

Форма подготовлена в [g1-device-redmi-note-9s.md](./g1-device-redmi-note-9s.md),
JSON-шаблон — [g1-device-redmi-note-9s.json](./g1-device-redmi-note-9s.json).
Ручные сценарии с Gboard, Яндекс Клавиатурой, composing, selection handles,
clipboard, жестами, масштабом и темами **не выполнялись**. Голосовой ввод
разрешён только при подтверждённом локальном распознавании; не отправлять аудио
во внешние сервисы.

## Отклонения и принятые решения

- У кнопки 20k обнаружено расхождение подписи и фактической длины строки: 21,500
  символов. Код приложения не изменялся, поскольку задача ограничивает изменения
  приложения явно разрешёнными случаями.
- Для подтверждения ack использован временный CDP listener без изменения исходников.
- `am kill <package>` блокируется средой выполнения команды, а `run-as ... kill
<pid>` на устройстве завершается `Permission denied` от SELinux. Для
  подтверждённого сценария использован разрешённый fallback: HOME, затем
  `am force-stop`; данные приложения не очищались.
- `ss -tpn` не имеет нужных прав; сетевой статус указан как не доказанный, а не
  как успешный.
- Первая попытка длительной нагрузки превысила 5 минут из-за стоимости каждого
  запуска `adb input text`; цикл остановлен при 600 s. PSS продолжал быстро
  расти, поэтому дальнейшее увеличение нагрузки остановлено.
- При тесте поворота исходные значения были `accelerometer_rotation=1`,
  `user_rotation=0`, `window_animation_scale=1.0`,
  `transition_animation_scale=1.0`, `animator_duration_scale` отсутствовал;
  активная IME — Яндекс Клавиатура. Скрипт восстановления выполнен; значения
  восстановлены.
- Финальная команда восстановления завершилась успешно; проверены
  `accelerometer_rotation=1`, `user_rotation=0`, масштабы анимаций `1.0`,
  отсутствие `animator_duration_scale` и активная IME
  `ru.yandex.androidkeyboard/com.android.inputmethod.latin.LatinIME`.
  `tcp:9222` forwarding удалён, временный пакет spike удалён; package path
  `app.chernovik.notes.debug` подтверждает, что RuStore-debug осталась установлена.
  `:spikes:clean` завершился `BUILD SUCCESSFUL`.

## Не сделано

- Физический QuickJS spike не вернул JSON за 10 минут 1 секунду и был остановлен;
  значения операций, времени запуска и PSS отсутствуют.
- Не доказано отсутствие активных сетевых соединений из-за ограниченных прав
  `ss` и неоднозначности данных `netstats`.
- Не выполнены ручные сценарии клавиатур, IME-композиции, жестов, выделения,
  системного масштаба и темы.
- Не проверены Android 8–10 / API 26–29 и самое слабое устройство матрицы.

## Новые зависимости

Нет.

## Вопросы и риски

- Во втором контролируемом прогоне renderer PSS вырос на 116,769 KiB за пять
  минут; причина и стабилизация памяти не установлены. Первый невалидный по
  темпу прогон достиг 1,493,224 KiB renderer PSS.
- Физический WebView spike показал `renameTag` p95 12.78× выше порога ADR-0008;
  нельзя утверждать, что пакетный API даст требуемое ускорение, пока он не
  измерен на целевой реализации и самом слабом устройстве.
- Нужен ручной прогон Gboard и Яндекс Клавиатуры; особенно проверить ввод в
  landscape, где WebView viewport при активной Яндекс Клавиатуре сжимался до
  ~55 CSS px.
- Минимальную версию Android оставить неподтверждённой: API 36 не заменяет тест
  API 26–29 и слабого устройства.

## Предварительные выводы по G1

- Автоматически пройдены запуск, bridge self-test, десять циклов background
  return, восстановление текста после force-stop и восстановление после
  renderer crash.
- Аппаратные повторные замеры 2.7 после ограничения геометрии editor-host
  показывают рост renderer PSS на 6,242–14,323 KiB за четыре минуты после
  прогрева; непрерывного монотонного роста в трёх рядах нет. Это подтверждает,
  что прежний рост +116,769 KiB/5 min не воспроизводится в этой методике, но не
  доказывает, что геометрия была единственной причиной.
- На заметке 20k p95 составил 12–15 ms во всех пяти сериях, кадров >32 ms не
  было; суммарно 203/11,301 кадров (1.80%) превысили 16 ms. Прежние 49.21%
  кадров >16 ms и p95 69 ms были коротким прогоном и не повторились.
- Force-stop серия 2.7: 30 повторов на каждой задержке 0/50/100/200/500 ms,
  потерь и несовпадений хэша не обнаружено. Это ограничивает наблюдаемое окно
  потери данных проверенным интервалом вплоть до немедленного force-stop;
  точное время выполнения команды ADB не равно нулю.
- Ручная проверка 2.7 ещё не закрыта: присланный фрагмент показывает видимую
  каретку в отдельных landscape-сэмплах, но не содержит полного CSV для шести
  сочетаний позиции и клавиатуры. Дополнительно сообщено о тексте под вырезом
  фронтальной камеры и самозакрытии IME. Поэтому вывод о полном прохождении G1
  преждевременен; проверка безопасной области и устойчивости IME ожидает
  повторного аппаратного прогона на исправленной сборке.
- Синхронный мост headless-JS на Redmi Note 9S не проходит массовую операцию:
  `renameTag` p95 38.3 s против 3.0 s. Нужно не менее 12.78× сокращения для
  текущего устройства; async batch API и слабейшее устройство остаются отдельным
  обязательным гейтом.
- Риск перехода на план Б (нативный Compose editor) оценивается как **средний**:
  WebView выдержал автоматические lifecycle-сценарии, но ручная IME-проверка и
  причина роста памяти не закрыты. Нативный редактор сам по себе не устранит
  узкое место `@chernovik/core`/синхронного моста.
- Предлагается временно сохранить текущий `minSdk 26`; это не подтверждение
  совместимости. Минимальную версию по одному устройству Android 16 выбирать
  нельзя. Отдельно прогнать API 26–29 и самое слабое физическое устройство перед
  утверждением.

## Git-состояние ветки

Срез ветки до завершающего обновления этого отчёта:

```text
ef27f44 docs(android): record G1 device validation results

 CHANGELOG.md                                       |   1 +
 docs/stages/2/g1-device-redmi-note-9s.json         |  62 +++
 docs/stages/2/g1-device-redmi-note-9s.md           | 101 +++++
 .../restore-device-state.sh                        |  39 ++
 .../screenshots/04-20k-editor.png                  | Bin 0 -> 316995 bytes
 .../screenshots/04-50k-editor.png                  | Bin 0 -> 508457 bytes
 .../screenshots/05-rotation-landscape.png          | Bin 0 -> 140297 bytes
 .../screenshots/06-background-return.png           | Bin 0 -> 319599 bytes
 .../screenshots/07-process-recovery.png            | Bin 0 -> 508457 bytes
 .../screenshots/08-renderer-crash-recovery.png     | Bin 0 -> 403639 bytes
 .../screenshots/09-input-bridge.png                | Bin 0 -> 329627 bytes
 .../screenshots/10-load-end.png                    | Bin 0 -> 389129 bytes
 .../screenshots/10-load-start.png                  | Bin 0 -> 434773 bytes
 docs/stages/2/report-2.5.md                        | 423 +++++++++++++++++++++
 14 files changed, 626 insertions(+)
```

Команды для актуального состояния ветки: `git log --oneline origin/main..HEAD`
и `git diff --stat origin/main...HEAD`. Последующий commit обновляет только эту
сводку; финальный вывод команд приведён в ответе к задаче.
