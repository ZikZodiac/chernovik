# Аппаратные измерения Android 2.7

Измерения выполнены на Redmi Note 9S, Android 16, в отдельном пакете
`app.chernovik.notes.debug.bench`. Не запускайте бенчмарки против основного
пакета: сценарии очищают данные только `.bench` и записывают синтетические
заметки.

## Подготовка

Из корня репозитория установите JS-зависимости и Chromium для Playwright:

```powershell
pnpm install --frozen-lockfile
pnpm --filter @chernovik/editor exec playwright install chromium
```

Соберите и установите изолированный Android debug flavor:

```powershell
cd apps/android
.\gradlew.bat '-PbenchSuffix=.bench' :app:installRustoreDebug
cd ..\..
adb shell am start -n app.chernovik.notes.debug.bench/app.chernovik.notes.MainActivity
```

Запускайте следующие команды из корня репозитория. Все скрипты CDP сохраняют
выходные файлы в эту директорию.

## Повторное получение данных

```powershell
node docs/stages/2/measurements/device-memory-bench.mjs
node docs/stages/2/measurements/device-heap-snapshot.mjs
node docs/stages/2/measurements/analyze-heap-snapshots.mjs
node docs/stages/2/measurements/plot-memory.mjs
node docs/stages/2/measurements/device-scroll-bench.mjs
node docs/stages/2/measurements/device-force-stop-bench.mjs
```

`device-memory-bench.mjs` выполняет три paced-input прогона и создаёт
`memory-run-*.csv`, `memory-summary.json`. Heap snapshot скрипт повторяет
20,000-символьный сценарий с пятью минутами ввода и создаёт два снимка плюс
сводку. `device-scroll-bench.mjs` выполняет 5 серий по 30 свайпов для каждого
размера 5k/20k/50k; Perfetto trace автоматически собирается для третьей серии
на 20k. `device-force-stop-bench.mjs` выполняет 30 повторов для каждой задержки
0/50/100/200/500 ms.

Для ручных замеров IME подключите устройство и запускайте логгер отдельно для
каждой клавиатуры:

```powershell
node docs/stages/2/measurements/orientation-logger.mjs 90 orientation-yandex.csv
node docs/stages/2/measurements/orientation-logger.mjs 90 orientation-gboard.csv
```

## Крупные исключённые артефакты

Сырые heap snapshots и Perfetto trace не хранятся в Git и игнорируются
`.gitignore`. Их SHA-256 и размеры на момент удаления:

| Файл                          | Размер, bytes | SHA-256                                                            |
| ----------------------------- | ------------: | ------------------------------------------------------------------ |
| `memory-before.heapsnapshot`  |     9,799,324 | `91329A474E29934EFAB1B4DD3A5FACAD41FCECD65EA953B8F54F51EA038A0275` |
| `memory-after.heapsnapshot`   |    11,224,934 | `D5CA3D17AED94EEE87D21F68A267E220882D959E0325B08563BEA8DD7F581293` |
| `scroll-20k-perfetto.pftrace` |    33,509,096 | `BE3323A08C28561A2512DD0A7B7808EAEEECF0E1C2411EE8594E8BD4F0510392` |

Не добавляйте эти файлы в индекс после повторного запуска. JSON-анализ,
сводки, CSV, PNG, сценарии и конфигурация Perfetto остаются в репозитории.
