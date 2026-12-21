# Отчёт: 2.6 — исправления редактора по результатам устройства

## Итог

Статус: **частично**. Исправлены ограничение геометрии editor-host, изоляция
самотеста, точная длина диагностических вставок и добавлен landscape/IME layout.
Пакетные проверки и Android-сборки зелёные. Целевые аппаратные прогоны памяти,
jank, потери данных и итоговой высоты viewport не завершены; поэтому причина
роста PSS и выполнение порогов на устройстве не подтверждены.

## Что сделано

### A. Память и геометрия editor-host

- До ограничения host Chromium на заметке 25 000 символов показывал scroller
  высотой 3 284.6 px при viewport 720 px; отдельный прогон редактора показал
  около 1.45 MB post-GC роста кучи после paced-ввода 5 000 символов.
- Исправлены размеры `html`, `body` и `#editor`. Класс редактора перенесён в
  `EditorView.editorAttributes`, поскольку внешний `classList.add` терялся при
  фокусе и повторно позволял scroller разрастаться.
- Добавлены Chromium e2e для заметки 20 000 символов и ввода порциями по 20
  каждые 200 мс; отдельный host-тест использует ack моста с задержкой 5 мс.
  Проверяются геометрия после фокуса и post-GC рост кучи менее 3 000 000 bytes.
  Порог выбран с запасом примерно в 3.8 раза относительно наибольшего
  post-GC результата последних прогонов (около 0.79 MB).
- Последний полный e2e прогон: standalone post-GC growth 791 036 bytes;
  host viewport/scroller 720/720 px, класс сохранён, post-GC growth 987 404
  bytes. Эти результаты не доказывают отсутствие native/WebView утечки.
- В раннем Chromium-прогоне были сняты snapshots начала/середины/конца, но
  retained-size dominator-анализ и сохраняемый список top-10 удерживаемых
  классов не получены. Прогон на Android и сводка PSS за пять минут не
  выполнены: на подключённом устройстве был только пользовательский документ
  (ранее измерено 129 840 символов), а отдельный синтетический профиль/способ
  безопасного восстановления после тестового ввода не подготовлен. Причина
  прежнего роста PSS остаётся неустановленной.

### B. Jank прокрутки

Повторные серии `gfxinfo` (5 000/20 000/50 000 символов, пять повторов по 30
свайпов) и Perfetto trace не сняты. Данных «после» для доли кадров >16 мс и p95
нет; причину jank и критерий p95 ≤32 мс нельзя считать проверенными. На
устройстве не было отдельной синтетической заметки заданного размера; реальные
данные не заменялись тестовыми.

### C. Landscape и IME

- `ChernovikWebView.onCreateInputConnection` сохраняет прежние `imeOptions` и
  добавляет `IME_FLAG_NO_FULLSCREEN | IME_FLAG_NO_EXTRACT_UI`.
- В коде добавлен режим landscape при видимой IME: status bar скрывается,
  редактор расширяется до области над клавиатурой, панель команд накладывается
  у нижней границы этой области.
- До этого изменения на устройстве измерялись `visualViewport.height` 54.9 CSS
  px с Яндекс Клавиатурой и 68.4 CSS px с Gboard; `dumpsys input_method`
  показывал `imeOptions=0x12000001` и `mInFullscreenMode=false`.
- После сборки приложение и обе Android flavor установлены/собраны, но
  поворот landscape через `wm user-rotation`/system settings закрывал IME.
  Поэтому новый layout, порог 120 CSS px и каретка в landscape после изменения
  не измерены. Скриншот до изменения был временно редактирован для исключения
  текста и подсказок клавиатуры; в репозиторий не добавлялся.
- Проверка каретки в начале, середине и конце заметки во всех четырёх
  сочетаниях ориентации/клавиатуры не завершена.

### D. Самотест, диагностика и потеря данных

- Web self-test выполняется на отдельном временном `Y.Doc`; тест подтверждает,
  что активный документ не меняется. Android SQLite self-test использует
  отдельный служебный ID и удаляет его по завершении.
- Диагностические вставки вынесены в helper точной длины; unit-тесты проверяют
  20 000 и 50 000 символов.
- В debug-сборке JSON самотеста пишется в logcat с тегом
  `ChernovikSelfTest`; экран диагностики копирует тот же JSON в буфер.
- Тест 30 повторов force-stop с задержками 0/50/100/200/500 мс и измерение
  потери символов не выполнены. Документ устройства содержит пользовательские
  данные; без отдельного изолированного профиля нельзя безопасно автоматизировать
  серию убийств процесса и считать данные восстановимыми.
- Немедленный flush и ожидание `flushed` в `onStop` не добавлялись: критерий
  изменения поведения — подтверждённая потеря при задержке ≥100 мс — не измерен.

## Таблица «до / после»

| Метрика                                           |                                  До |                           После | Статус              |
| ------------------------------------------------- | ----------------------------------: | ------------------------------: | ------------------- |
| Renderer PSS, 5 минут после прогрева              |         +117 MB по данным этапа 2.5 |                     не измерено | Не подтверждено     |
| Chromium post-GC рост heap, standalone paced-ввод |  около 1.45 MB в предыдущем прогоне |         0.79 MB в последнем e2e | Измерено в Chromium |
| Host scroller при viewport 720 px                 |                 3 284.6 px до фикса |          720 px; class сохранён | Пройдено в Chromium |
| Кадры >16 мс, 20 000 символов                     | 49.21% в коротком прогоне этапа 2.5 |                     не измерено | Не подтверждено     |
| p95 кадра, 20 000 символов                        |  69 мс в коротком прогоне этапа 2.5 |                     не измерено | Не подтверждено     |
| Landscape `visualViewport.height`, Яндекс         |                         54.9 CSS px | не измерено после layout change | Не подтверждено     |
| Landscape `visualViewport.height`, Gboard         |                         68.4 CSS px | не измерено после layout change | Не подтверждено     |
| Потеря символов при force-stop                    |                 не измерено сериями |                     не измерено | Не подтверждено     |

Baseline этапа 2.5 приведён только для контекста: темп и длительность прежних
замеров не полностью совпадают с методикой этого задания.

## Изменённые файлы

Изменены `packages/editor`, `packages/editor-host`, Android host/Compose UI,
тесты, [CHANGELOG](../../CHANGELOG.md), [ADR-0006](../../adr/0006-editor-bundle-and-api.md)
и [ADR-0007](../../adr/0007-android-bridge.md). Новых зависимостей и изменений
контрактов `core` нет.

## Как проверить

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

Для e2e memory-теста heap snapshots можно запросить переменной
`CAPTURE_HEAP_SNAPSHOTS=1`; штатный CI-тест проверяет порог роста кучи без
сохранения больших snapshot-файлов.

## Результаты проверок

- `pnpm typecheck` — успешно.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно после форматирования одного e2e-файла.
- `pnpm test` — успешно: 14 core files / 268 tests, 4 editor files / 128 tests,
  editor-host 3 tests, tokens 9 tests, desktop 1 test.
- `pnpm build` — успешно.
- `pnpm tokens:check` — успешно.
- `pnpm --filter @chernovik/editor e2e` — 10 passed; paced-edit growth
  791 036 bytes; host scroller 720/720 px, growth 987 404 bytes.
- Android assemble обоих flavors и оба unit-test варианта — `BUILD SUCCESSFUL`.
- `apps/android/scripts/check-no-google-in-rustore.sh` — успешно:
  `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- PR #20 CI (`ts`, `editor-e2e`, `android`, `schema-compat-3.27`, `ci-ok`) —
  все checks passed; PR открыт и не слит.
- После аппаратных проб восстановлены настройки: `wm user-rotation free`,
  `accelerometer_rotation=1`, `user_rotation=0`, активная IME — Яндекс Клавиатура.
- Не запускались: on-device 5-minute PSS, длительный `gfxinfo`/Perfetto,
  30× force-stop и полный cursor-position matrix.

## Отклонения и принятые решения

- Рост Chromium heap оказался небольшим после GC в текущем воспроизводимом
  сценарии; в ответ не вводились лимиты undo/history и не менялся протокол
  persistence без доказательства, что именно они удерживают память.
- Landscape layout реализован как отдельный overlay-режим, но порог 120 CSS px
  не заявляется выполненным, пока повторное измерение с обеими IME не пройдено.
- Force-stop тесты отложены из-за риска для единственного пользовательского
  документа на подключённом устройстве.

## Не сделано

- Устройство: PSS CSV/график и heap snapshots retained-size summary.
- Длительные прокрутки `gfxinfo`, Perfetto trace и сравнение p95.
- Измерение нового landscape viewport и скриншоты после фикса; cursor matrix.
- Force-stop таблица по пяти задержкам и при необходимости lifecycle flush.
- Таблица метрик полностью «до / после» с аппаратными результатами.

## Новые зависимости

Нет.

## Git

Снимок ветки перед финальной фиксацией отчёта:

```text
git log --oneline origin/main..HEAD
7a339fe docs: clarify 2.6 hardware benchmark blockers
3cc882b docs: record passing 2.6 pull request checks
b594eb1 docs: finalize 2.6 partial validation report
1970ab2 fix(editor): stabilize host layout and Android diagnostics
```

```text
git diff --stat origin/main...7a339fe
20 files changed, 868 insertions(+), 182 deletions(-)
```

## Вопросы и риски

- Для достоверного force-stop benchmark нужен отдельный синтетический профиль
  приложения/устройства, чтобы не подвергать риску пользовательскую заметку.
- Текущий статус задачи остаётся частичным из-за недостающих аппаратных
  измерений, перечисленных выше.
