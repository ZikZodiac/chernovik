# Отчёт: 2.7 — аппаратные замеры после исправлений 2.6

## Итог

Статус: **частично**. На Redmi Note 9S выполнены три прогона памяти, 15 серий
прокрутки и 150 force-stop испытаний в изолированном приложении `.bench`.
Пороговые условия памяти, прокрутки и восстановления данных пройдены. Полный
90-секундный набор landscape-сэмплов не приложен. После исправления Compose-
разметки пользователь подтвердил, что IME работает с Яндексом и Gboard, а текст
больше не перекрывает камеру. По скриншоту пользователь отметил недостаточный
отступ справа; горизонтальный safe inset теперь зеркалируется на обе стороны.
Пользователь подтвердил равные боковые отступы в portrait и landscape после
установки обновлённого `.bench`.

## Что сделано

### Резервная копия и безопасность данных

- `run-as app.chernovik.notes.debug id` на Android 16/API 36 вернул SELinux
  `Permission denied` (`seapp_context_lookup_internal: No match`). `adb backup`
  на устройстве недоступен.
- По разрешению пользователя замеры продолжены в отдельной песочнице
  `app.chernovik.notes.debug.bench` с независимым хранилищем. Основное приложение
  не очищалось, не удалялось и не использовалось для синтетической записи.
- Проверка SHA-256 исходного пользовательского документа до/после невозможна:
  доступ к его базе через `run-as` не предоставлен, а исходный хэш до тестов не
  снимался. Поэтому идентичность документа хэшем **не подтверждена**.
- После ручной проверки удалены `app.chernovik.notes.debug.bench` и его
  instrumentation package. `pm list packages` подтвердил, что основной
  `app.chernovik.notes.debug` остаётся установленным.

### A. PSS и память renderer

Каждый прогон начинался с 60 секунд прогрева, затем 240 секунд paced-ввода в
заметку с 20,000 символами: 1,500 порций по 20 символов с целевым интервалом
200 ms. Снято по 21 измерению с интервалом 15 секунд; максимальное отставание
ввода от расписания — 15.7–21.6 ms, ошибок ввода не было.

| Прогон | Renderer PSS на 60-й секунде | PSS на 300-й секунде | Рост за 4 минуты | App PSS, рост |
| ------ | ---------------------------: | -------------------: | ---------------: | ------------: |
| 1      |                  162,636 KiB |          168,878 KiB |       +6,242 KiB |    +1,774 KiB |
| 2      |                  136,533 KiB |          150,856 KiB |      +14,323 KiB |    +1,504 KiB |
| 3      |                  165,330 KiB |          177,824 KiB |      +12,494 KiB |    +2,148 KiB |

Максимальный рост renderer — 14.0 MiB (14,323 KiB), ниже порога 40 MB. Ряды
колеблются и содержат временные пики, но не растут монотонно от сэмпла к сэмплу.
Дополнительно снимки JS heap показали рост retained size с 5,554,221 до
7,181,252 bytes; среди крупнейших удерживателей — контекст редактора и кодовые
строки загруженных скриптов. Это не указывает на отдельный растущий DOM-класс и
не является доказательством отсутствия native/WebView утечки.

CSV и графики:

- [memory-run-1.csv](./measurements/memory-run-1.csv),
  [memory-run-2.csv](./measurements/memory-run-2.csv),
  [memory-run-3.csv](./measurements/memory-run-3.csv),
  [memory-summary.json](./measurements/memory-summary.json)
- [renderer-pss.png](./measurements/renderer-pss.png),
  [app-pss.png](./measurements/app-pss.png),
  [js-heap.png](./measurements/js-heap.png),
  [dom-nodes.png](./measurements/dom-nodes.png)
- [heap-snapshot-analysis.json](./measurements/heap-snapshot-analysis.json),
  [heap-snapshot-summary.json](./measurements/heap-snapshot-summary.json)

### B. Прокрутка

Для каждого размера выполнено по пять серий из 30 свайпов; каждая серия
содержит более 300 кадров. В каждой из пяти серий 20k p95 был не выше 15 ms,
кадров >32 ms не было.

| Размер | p95 по сериям, ms      | Доля кадров >16 ms по сериям          |            Кадры >32 ms |
| ------ | ---------------------- | ------------------------------------- | ----------------------: |
| 5,000  | 34 / 12 / 12 / 12 / 12 | 18.79% / 0.04% / 0% / 1.46% / 2.57%   | 55 (все в первой серии) |
| 20,000 | 13 / 12 / 15 / 14 / 12 | 0.27% / 0.04% / 3.66% / 4.74% / 0.27% |                       0 |
| 50,000 | 14 / 13 / 12 / 12 / 13 | 3.37% / 0.04% / 0.04% / 1.24% / 0%    |                       0 |

Для 20k суммарно 203 из 11,301 кадров (1.80%) превысили 16 ms; медиана p95 пяти
серий — 13 ms, maximum series p95 — 15 ms. Критерий p95 ≤32 ms выполнен.
Первый 5k повтор был выбросом (p95 34 ms), поэтому он не скрыт усреднением.

Perfetto trace для третьей 20k серии исключён из Git из-за размера. Конфигурация:
[perfetto-scroll-config.pbtxt](./measurements/perfetto-scroll-config.pbtxt).
По сводке CPU trace: главный поток приложения — около 7.44 s,
`CrRendererMain` — 3.21 s, `RenderThread` — 6.81 s. Trace включает категории
`gfx`, `view`, `webview`, `sched`; это суммарное время потоков внутри trace, не
длительность одного кадра. Размер, SHA-256 и способ повторного получения raw
trace указаны в разделе «Исключённые артефакты».

Данные: [scroll-series.csv](./measurements/scroll-series.csv),
[scroll-series.json](./measurements/scroll-series.json),
[scroll-20k-gfxinfo.txt](./measurements/scroll-20k-gfxinfo.txt).

### C. Landscape, IME и display cutout

- Пользователь сообщил, что каретка видна в проверенных положениях, IME работает
  с Яндексом и Gboard, а текст больше не заходит под камеру. После этого
  пользователь отметил недостаточный отступ справа (скриншот `124.jpg` в корне
  рабочей копии). В portrait системный dump сообщает top cutout inset 102 px и
  нулевые left/right insets; в landscape отверстие камеры оказывается слева.
- Для одинакового бокового поля Compose теперь применяет максимум из системных
  left/right safe insets симметрично к обеим сторонам. Новая regression-проверка
  задаёт левый inset 48 px и проверяет равные поля редактора. Обе Android-flavor
  собираются, `compileRustoreDebugAndroidTestKotlin` проходит; пользователь
  подтвердил визуально равные отступы на устройстве в portrait и landscape.
- Файл не содержит подтверждённой выборки всех шести сочетаний
  start/middle/end × Яндекс/Gboard. Поэтому порог ≥120 CSS px и видимость
  каретки во всей матрице пока **не объявляются пройденными**. В новых CSV
  все строки `unmarked`; в `orientation-yandex-final.csv` 65 landscape+IME
  сэмплов (минимальная высота editor 130.9 CSS px), а в
  `orientation-gboard-final.csv` есть только portrait сэмплы. Старые
  `orientation-yandex.csv` и `orientation-gboard-verified.csv` также не
  являются финальным доказательством полного набора.
- После установки исправленного `.bench` сделан короткий controlled tap smoke
  с Gboard: 11/11 сэмплов за 5 секунд показывали `ime_shown=true`,
  `caret_visible=true`, `visualViewport/editor` высотой 484.7 CSS px. Это
  подтверждает стабильность в одном portrait-сценарии, но не заменяет
  90-секундные сессии и полную landscape-матрицу.
- В `ChernovikApp.kt` исправлена структура layout: `AndroidView` остаётся в
  одном `Column` при появлении IME, вместо переноса между ветками. После
  сообщений о перекрытии добавлены верхние и боковые `WindowInsets.safeDrawing`
  insets; боковой inset симметрично добавляется с противоположной стороны.
  Compose instrumentation tests проверяют сохранение композиции и симметрию
  inset. Обе Android-flavor собираются, Kotlin unit-тесты и androidTest
  compilation проходят; assertions instrumentation test заблокированы
  существующей ошибкой Compose test runtime.

Для получения полных CSV по шести сочетаниям позиции курсора и клавиатуры:

1. Запустить установленную debug-песочницу и открыть синтетическую заметку:

   ```sh
   adb shell am start -n app.chernovik.notes.debug.bench/app.chernovik.notes.MainActivity
   ```

   Скрипт сам подключится к WebView CDP через ADB.

2. Отдельно для Яндекс Клавиатуры и Gboard выполнить из корня репозитория:

   ```sh
   node docs/stages/2/measurements/orientation-logger.mjs 90 orientation-yandex-final.csv
   node docs/stages/2/measurements/orientation-logger.mjs 90 orientation-gboard-final.csv
   ```

3. В начале сессии поставить курсор в начало заметки и в терминале логгера
   ввести `start`. Затем переместить курсор в середину и конец, каждый раз
   вводя в терминале `middle` и `end`.
4. Для каждой позиции открыть клавиатуру тапом по редактору, физически повернуть
   телефон в landscape и дождаться нескольких строк индикатора; повторить
   обратный поворот. Не использовать `wm user-rotation` с открытой клавиатурой.
5. Переключать IME через Настройки Android: найти поиском «Текущая клавиатура»,
   выбрать нужную клавиатуру; если её нет в списке, найти «Управление
   клавиатурами» и сначала включить её. Для каждого CSV проверить все три
   position markers, `ime_shown=true`, `editor_height >= 120` в landscape и
   `caret_visible=true`.

### D. Потеря данных при остановке процесса

Выполнено по 30 повторов для задержек 0/50/100/200/500 ms (150 испытаний
всего). Во всех строках потеря символов равна нулю и hash восстановленного
документа совпал. Немедленный flush и lifecycle-изменения для persistence не
понадобились.

| Задержка | Повторы | Потеря символов (min / median / max) | Несовпадение хэша |
| -------: | ------: | -----------------------------------: | ----------------: |
|     0 ms |      30 |                            0 / 0 / 0 |                 0 |
|    50 ms |      30 |                            0 / 0 / 0 |                 0 |
|   100 ms |      30 |                            0 / 0 / 0 |                 0 |
|   200 ms |      30 |                            0 / 0 / 0 |                 0 |
|   500 ms |      30 |                            0 / 0 / 0 |                 0 |

`0 ms` означает запуск `am force-stop` сразу после CDP acknowledgement;
сама ADB-команда занимает дополнительное время. CSV: [force-stop-trials.csv](./measurements/force-stop-trials.csv),
[force-stop-summary.csv](./measurements/force-stop-summary.csv).

### E. Сводка 2.5 → 2.7

| Метрика                 | 2.5, до исправлений                          | 2.7, после исправлений                                 | Оценка                       |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------ | ---------------------------- |
| Renderer PSS            | +116,769 KiB за 5 min в прежнем сценарии     | +6,242 / +14,323 / +12,494 KiB за 4 min после прогрева | <40 MB во всех трёх повторах |
| Доля кадров >16 ms, 20k | 49.21% в короткой серии                      | 1.80% агрегированно                                    | Значительно ниже             |
| p95 кадра, 20k          | 69 ms в короткой серии                       | 13 ms aggregate; 12–15 ms по повторам                  | ≤32 ms                       |
| Landscape editor height | 54.9 CSS px (Яндекс) / 68.4 CSS px (Gboard)  | Только частичные ручные сэмплы 144–321 CSS px          | Полная матрица ожидается     |
| Force-stop loss window  | Серии не было; единичный recovery без потери | 0 потерь в 150 испытаниях до 500 ms                    | Потери не наблюдалось        |

Гипотеза о неограниченной высоте `.cm-scroller` как причине роста памяти и
jank **получила поддержку, но не доказана как единственная причина**: обе
метрики существенно улучшились после исправления геометрии, однако аппаратные
сценарии 2.5 и 2.7 различаются, а PSS включает память вне JS heap. Анализ
возможных эффектов IME и display cutout остаётся отдельной задачей.

## Исключённые артефакты и воспроизведение

Сырые heap snapshots и Perfetto trace исключены из Git, но соответствующие
сводки JSON остаются в measurements. Их точные размеры и SHA-256 до удаления:

| Файл                          | Размер, bytes | SHA-256                                                            |
| ----------------------------- | ------------: | ------------------------------------------------------------------ |
| `memory-before.heapsnapshot`  |     9,799,324 | `91329A474E29934EFAB1B4DD3A5FACAD41FCECD65EA953B8F54F51EA038A0275` |
| `memory-after.heapsnapshot`   |    11,224,934 | `D5CA3D17AED94EEE87D21F68A267E220882D959E0325B08563BEA8DD7F581293` |
| `scroll-20k-perfetto.pftrace` |    33,509,096 | `BE3323A08C28561A2512DD0A7B7808EAEEECF0E1C2411EE8594E8BD4F0510392` |

После подготовки `.bench` по инструкции в [measurements/README.md](./measurements/README.md)
снимки воспроизводятся командой
`node docs/stages/2/measurements/device-heap-snapshot.mjs`; анализ — командой
`node docs/stages/2/measurements/analyze-heap-snapshots.mjs`. Trace повторно
создаётся как часть `node docs/stages/2/measurements/device-scroll-bench.mjs`
на 20k знаков, в третьей серии. `.gitignore` исключает сырые `.heapsnapshot` и
`.pftrace`, чтобы их нельзя было случайно добавить в коммит.

## Изменённые файлы

- Android: изолированный debug `benchSuffix`; Compose layout учитывает safe
  drawing insets по верхнему и боковым краям и не переносит WebView при изменении IME; добавлен
  instrumentation test.
- Скрипт `orientation-logger.mjs` теперь резолвит Playwright из пакета editor
  и запускается из корня репозитория.
- `packages/editor-host`: экспорт API относительных позиций Yjs и regression
  test после ошибки runtime.
- `docs/stages/2/measurements/`: README, скрипты, CSV/JSON, графики, gfxinfo и
  конфигурация Perfetto; крупные raw snapshots и trace исключены из Git.
- `CHANGELOG.md`, [ADR-0006](../../adr/0006-editor-bundle-and-api.md),
  [Android README](../../../apps/android/README.md), этот отчёт и обновление
  предварительных выводов G1 в [report-2.5.md](./report-2.5.md).

## Как проверить

Из корня репозитория:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm tokens:check
pnpm --filter @chernovik/editor e2e
cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
apps/android/scripts/check-no-google-in-rustore.sh
```

Для физического лога см. инструкцию в разделе C и скрипты в
`docs/stages/2/measurements/`.

## Результаты проверок

- `pnpm typecheck` — успешно.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно после форматирования четырёх затронутых файлов.
- `pnpm test` — успешно: core 268, editor 128, editor-host 4, tokens 9,
  desktop 1 тест.
- `pnpm build` — успешно.
- `pnpm tokens:check` — успешно.
- `pnpm --filter @chernovik/editor e2e` — 10/10 passed; paced-edit growth
  797,144 bytes; host scroller 720/720 px.
- `.\gradlew.bat --init-script "$env:USERPROFILE\.gradle\chernovik-google-mirror.gradle" :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest :app:lintRustoreDebug :app:lintGooglePlayDebug :app:compileRustoreDebugAndroidTestKotlin` — `BUILD SUCCESSFUL` с AndroidX WebKit `1.15.0`. Сборка выполнялась на доступном JDK 21, так как настроенного JDK 17 в окружении нет.
- `apps/android/scripts/check-no-google-in-rustore.sh` — успешно:
  `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- `:app:connectedRustoreDebugAndroidTest` не дошёл до тестов: Gradle не смог
  разрешить `com.android.tools.utp:gradle-work-action:32.5.3`.
- Прямой запуск `EditorLayoutTest` через `adb shell am instrument` завершился
  до выполнения тестового тела с
  `Exception handler was not found via a ServiceLoader`. Существующий
  `MainActivityTest` завершился той же ошибкой, поэтому это ограничение текущего
  Compose instrumentation runtime, а не только нового теста.
- AndroidX WebKit восстановлена на `1.15.0`. Google Maven с этой машины отвечает
  HTTP 404; локальный Gradle init script подключает публичное зеркало и хранится
  вне Git.
- Проверка добавленных файлов по размеру прошла: максимальный размер — 102,722
  bytes (`js-heap.png`); добавленных файлов больше 1 MiB нет.
- GitHub Actions [run 50799671113](https://github.com/ZikZodiac/chernovik/actions/runs/50799671113)
  завершился успешно: `ts` (37 s), `android` (3m22s),
  `schema-compat-3.27` (2m2s), `editor-e2e` (1m51s), `ci-ok` (4 s).

## Отклонения и принятые решения

- Из-за запрета `run-as` резервная копия и SHA-256 пользовательской базы не
  получены. Тесты изолированы в `.bench`; основной пакет не очищался.
- Изменения Compose сделаны после пользовательских сообщений о перекрытии
  камеры, самозакрытии IME и несимметричном правом отступе. Пользователь
  подтвердил исправление IME и равные боковые отступы на обновлённой сборке.
- Локальный обход недоступного Google Maven находится вне репозитория в
  `%USERPROFILE%\\.gradle\\chernovik-google-mirror.gradle`.
- Не добавлялись flush в `onStop` или `pagehide`: force-stop серия потерь не
  выявила.

## Не сделано

- Не снят и не сравнен SHA-256 пользовательского документа.
- Не получены полные исправленные 90-секундные CSV для Яндекс Клавиатуры и
  Gboard; не подтверждён полный набор шести landscape-состояний.
- Compose instrumentation assertions не выполнены: connected task заблокирован
  разрешением UTP-зависимости, а прямой запуск instrumentation завершился на
  ошибке Compose test runtime.

## Новые зависимости

Нет.

## Вопросы и риски

- Для окончательного статуса нужны два финальных CSV с полным набором шести
  landscape-состояний.

## Git

Ветка `stage-2/2.7-device-remeasure` перебазирована на `origin/main` и отправлена.
Открыт [PR #21](https://github.com/ZikZodiac/chernovik/pull/21) в `main`;
PR не слит.

`git log --oneline origin/main..HEAD` до финального обновления этого отчёта:

```text
75a63c7 docs(android): document excluded measurement traces
7553373 fix(android): complete device remeasurements
```

`git diff --stat origin/main...HEAD` до финального обновления отчёта:

```text
47 files changed, 3962 insertions(+), 22 deletions(-)
```

Пользовательские `123.jpg`/`124.jpg` и mode-only изменения трёх shell-скриптов
оставлены вне коммитов.
