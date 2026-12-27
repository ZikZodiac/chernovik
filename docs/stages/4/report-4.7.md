# Отчёт: 4.7 — пустые состояния и приёмка этапа 4

## Итог

Статус: **частично — ожидает ручной приёмки**. Индикатор ошибки сохранения и
пустые состояния обновлены; надёжность, миграция и полный локальный не-benchmark
Desktop E2E прошли. Этап 4 всё ещё ожидает ручной приёмки владельцем; три
последовательных CI-запуска `ci-ok` выполняются после публикации финального
коммита.

## Что сделано

- 1.1: удалён дублирующий Toast обычной ошибки автосохранения; Toast разовых
  событий, включая ошибку открытия заметки, сохранён. Ошибка при переключении
  заметки по-прежнему подтверждается отдельным диалогом.
- 1.2–1.4: индикатор использует однострочный текст, иконку ошибки и Retry;
  полное сообщение и `requiresAction` доступны через Tooltip/ARIA. При узкой
  колонке индикатор и Retry сворачиваются в иконки по container query.
- 1.5–1.6: пустые состояния библиотеки, редактора, разделов, поиска и дерева
  тегов согласованы; пустая заметка списка имеет заголовок «Новая заметка».
- 1.7: добавлены/обновлены E2E для размеров окна и устойчивости координат;
  ожидание завершения workspace transition устраняет измерение промежуточной
  геометрии. Скриншоты `4.6-error-*` сняты при ширине 1280 с короткой строкой,
  `4.7-save-error-narrow-*` — при 960 с компактной иконкой.
- 2: создана [сводная приёмка этапа 4](./acceptance.md), включая benchmark
  таблицу, сравнение `EDITOR_SEARCH_OPEN`, проверки надежности, 21-пунктовый
  ручной чек-лист и открытые хвосты.
- 3–5: обновлены план, решения и `CHANGELOG.md`; индекса ADR в `docs/adr/` нет.
- Удалён 51 устаревший скриншот этапа 4 без ссылок в документации; целевые
  4.6 error и 4.7 screenshots оставлены.

## Результаты проверок

### Локальные целевые проверки

- Индикатор и геометрия при ширине 960 px: E2E прошёл 3/3 с
  `--repeat-each=3 --retries=0`; при ошибке сохранения проверяется единственный
  `role="alert"`.
- Миграция приложения v1→v2: 1/1; backup остался v1 и сохранил существующую
  заметку, мигрированная БД прошла `PRAGMA integrity_check`.
- Надёжность: 50/50 подтверждённых `appendNoteUpdate` перед `SIGKILL`; после
  каждого завершения `PRAGMA integrity_check` вернул `ok`, после перезапуска
  записи остались доступны.
- 1000 символов: 3 повтора прошли; `AUTOSAVE_UPDATE_COUNT` был 3, 3 и 4
  debounced IPC против 1000 смоделированных немедленных IPC.
- 10k storage benchmark: три E2E прогона прошли; сбор метрик включал
  navigation/backfill, поиск, список, pin, open/input 130k и search-open.
- Полный не-benchmark набор Desktop E2E: 220/220 при
  `--repeat-each=5 --retries=0`.
- `pnpm test` — 636/636: core 288, tokens 24, editor 135, editor-host 4,
  Desktop 185.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm tokens:check`,
  `pnpm tokens:lint`, `pnpm contrast:check`, `pnpm build` — прошли. Контраст:
  266 пар, 13 известных исключений; token usage: 0 нарушений, 1 точная запись
  allowlist для container query.
- `pnpm --filter @chernovik/desktop run package:dir` и Linux
  `package:smoke` — прошли; окно открылось, ASAR проверен, write hook отсутствует,
  Electron fuses блокируют запуск Node и инспектор.
- Первый `pnpm test` завершился из-за отсутствующей локальной ссылки workspace
  `yjs` для `@chernovik/editor-host`; `pnpm install --frozen-lockfile` восстановил
  ссылку без изменения lockfile, повторный `pnpm test` прошёл.
- После проверки `package:dir` первый повтор E2E был запущен поверх production
  сборки, в которой отсутствует test-only write hook. Три запуска остановились
  на начальной проверке hook; после `build:e2e` целевой тест прошёл 3/3. Это
  несовпадение режима сборки и E2E, а не нестабильность приложения.
- Core tag operations на 5k, три замера: rename 1439,41 / 1974,85 / 2614,54
  мс; move 1602,78 / 2168,07 / 2824,88 мс; delete 1718,83 / 2262,20 /
  3017,94 мс. Цель 3 секунды для delete превышена на 17,94 мс, hard limit
  10 секунд не достигнут.
- Полные результаты и сравнение revisions — в [acceptance.md](./acceptance.md).

### Нестабильность E2E

Предыдущий геометрический тест иногда измерял позицию кнопок панелей во время
CSS transition: разброс доходил до 1,67 CSS px. После ожидания завершения
анимаций тест прошёл 3/3 подряд. Полный не-benchmark локальный набор завершился
успешно: 220/220 при `--repeat-each=5 --retries=0`. Полный `desktop-e2e` в CI
нужно запустить трижды подряд на финальном коммите; ссылки и результаты
добавляются после этих запусков.

Первый локальный repeat-each запуск также обнаружил устаревшее ожидание пяти
кнопок при пустой библиотеке: по новому требованию кнопка создания остаётся
только в редакторе. Проверка теперь различает четыре controls пустого списка и
пять controls списка с заметками, подтверждая один экземпляр «Новая заметка».
Проверки пустого экрана и списка прошли 5/5 каждая, тесты single-instance и
window-bounds — 10/10.

Первый CI запуск обнаружил две нестабильности и форматирование `shell.spec.ts`.
Форматирование исправлено Prettier. В тесте назначения тега Playwright drag
иногда не доводил указатель до валидного drop target: failure screenshot не
показывал подсветку цели, а тег не добавлялся. Тест теперь двигает мышь
пошагово, проверяет подсветку цели до отпускания кнопки и ждёт подтверждение;
локально прошёл 10/10 без retries. Тест стартовой раскладки закрывал Electron
до завершения загрузки пустого списка, из-за чего close flow зависал в
`afterEach`; тест теперь ждёт пустое состояние перед очисткой и прошёл 5/5.
После исправлений полный локальный не-benchmark набор прошёл 220/220 при
`--repeat-each=5 --retries=0` (9,6 минуты).

Первый CI запуск [51940489041](https://github.com/ZikZodiac/chernovik/actions/runs/51940489041)
завершился неуспешно: `ts` нашёл форматирование `shell.spec.ts`, а
`desktop-e2e` выявил два описанных выше flakes. Android, editor-e2e, обе
package jobs и schema compatibility в этом запуске прошли. Исправления
проверены локально; CI workflow для ветки и последующие проверки финального
коммита доступны в [истории запусков CI](https://github.com/ZikZodiac/chernovik/actions/workflows/ci.yml?query=branch%3Astage-4%2F4.7-empty-states-acceptance).
При завершении задачи последние три последовательных `ci-ok` должны быть
успешными на одном и том же коммите.

## Изменённые файлы

Проверенный итоговый `git diff --stat origin/main...HEAD`: **93 files changed,
1121 insertions(+), 155 deletions(-)**. Изменения охватывают Desktop UI/E2E и
тесты, токены, документацию приёмки, актуальные скриншоты и удаление 51
неиспользуемого изображения.

`git log --oneline origin/main..HEAD` перед финальным коммитом отчёта:

```text
17307c1 test(desktop): stabilize drag and startup e2e
314b785 test(desktop): finalize stage 4 acceptance
470e5c0 test(desktop): keep search-open benchmark cold
9ceec32 test(desktop): profile editor search-open benchmark
99e4a66 test(desktop): collect all benchmark metrics before assertions
fe1845e fix(desktop): compact save errors and unify empty states
```

## Как проверить

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check
pnpm tokens:lint
pnpm contrast:check
pnpm build
pnpm --filter @chernovik/desktop run build:e2e
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/shell.spec.ts --grep "debounces editor writes, exposes save states, and retries without losing text" --workers=1 --repeat-each=3 --retries=0
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/shell.spec.ts --grep "opens and backs up a schema-v1 database" --workers=1 --retries=0
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/shell.spec.ts --grep "preserves committed note updates across 50 forced process terminations" --workers=1 --retries=0
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep-invert "benchmarks storage IPC with 10,000 indexed notes|expands a tag branch with 2,000 tags within the interaction budget" --workers=1 --repeat-each=5 --retries=0
pnpm --filter @chernovik/core build && node packages/core/bench/tag-operations.mjs
pnpm --filter @chernovik/desktop run package:dir
(cd apps/desktop && PACKAGED_APP_EXECUTABLE=release/linux-unpacked/chernovik pnpm run package:smoke)
```

## Отклонения и принятые решения

- Рабочее дерево содержало остатки уже влитого PR #44; они убраны в stash
  `pre-4.7 leftovers of PR 44 (already merged)` и не восстанавливались.
- Для Chromium `@container` условие использует буквальное значение breakpoint,
  поскольку CSS custom property в условии container query не применяется.
  Значение сверено с токеном, а точное исключение ограничено allowlist.
- Изменения схемы БД, IPC-контрактов и формата Yjs не требовались; ADR для
  новых контрактов не добавлялся.
- `git clean -xfd` не запускался: команда удаляет все ignored/untracked файлы
  workspace. `pnpm install --frozen-lockfile` запускался после отсутствующей
  локальной ссылки `yjs`; завершился `Already up to date`, lockfile не изменился.
- CI и ручная приёмка владельцем не могут быть заявлены зелёными до фактического
  завершения указанных проверок.

## Не сделано

- Ручной чек-лист владельца пока не выполнен.
- Три последовательных CI-запуска `desktop-e2e`/`ci-ok` ещё не выполнены;
  запускать их нужно после публикации финального коммита.
- Android assemble/unit и no-Google-проверка не запускались: изменения затрагивают
  только Desktop, Android-код и контракты не менялись.
- Нерешённые отложенные пункты перечислены в [acceptance.md](./acceptance.md).

## Новые зависимости

Нет.

## Вопросы и риски

- Измерения `EDITOR_SEARCH_OPEN` колеблются; сравнение ревизий на одной машине
  указывает на шум нагрузки, но результаты для владельца могут отличаться.
- Текущий статус этапа 4 — «ожидает ручной приёмки».
