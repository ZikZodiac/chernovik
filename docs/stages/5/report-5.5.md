# Отчёт: 5.5-fix — переиндексация заголовков и полоса цитаты

## Итог

Статус: частично. Исправлена непрерывность полосы цитаты, добавлены замер
переиндексации на 10 000 заметок и новые Desktop-скриншоты. CI на предыдущем
кодовом SHA прошёл, но последующий docs-only push выявил race в Desktop
скриншотном e2e; ожидание перехода заметки исправлено и сценарий прошёл 20/20
локально. CI после этого исправления ожидается. PR #52 открыт и не мержен;
новый PR не создавался.

## Что сделано

- **Замер пересчёта.** Добавлен изолированный синтетический benchmark: 10 000
  заметок, одна ровно на 130 000 символов, временные `userData` и SQLite.
  Переиндексация прерывается после 1 000 записей, база закрывается и
  открывается повторно, оставшиеся 9 000 обрабатываются по курсору. Цель —
  15 секунд, предупреждение выше цели, ошибка выше 30 секунд. Финальный
  локальный замер — 955,38 мс.
- **Полоса цитаты.** Убрано смещение, обрывавшее полосу у строк списка.
  Псевдоэлемент получает token-only смещение, а начало/конец списка
  компенсируются токеном `editor-list-block-spacing`. Unit и Chromium e2e
  проверяют вложенные списки, пустые строки и вложенные цитаты с допуском 1 px.
- **Desktop и строки.** Placeholder новой заметки — «Заголовок». Проверено,
  что Desktop передаёт `strings.noteTitlePlaceholder` в `titlePlaceholder`.
  Текст статуса — «Обновляем индекс заметок…»; для надёжного снимка
  незавершённого статуса добавлен hook, доступный только при `MODE=e2e` и
  `CHERNOVIK_E2E=1`.
- **Скриншоты.** Созданы 12 снимков реального Desktop-окна: шесть состояний
  в светлой и тёмной темах. Они перечислены ниже вместо прежних снимков
  заголовка.
- **Golden-файлы.** Изменены только поля `title` и `excerpt` в 89 `.meta.json`.
  Исходные `.md` и все остальные JSON-поля не изменялись. `titleKey` в этих
  golden-файлах отсутствует.
- **Документы и CI.** Обновлены ADR-0027, CHANGELOG и README core; в CI добавлен
  шаг benchmark переиндексации заголовков.

## Изменённые файлы

- `packages/core/bench/title-metadata-reindex.mjs`,
  `packages/core/package.json`, `.github/workflows/ci.yml` — изолированный
  benchmark и CI-команда.
- `packages/editor/src/editor.css`,
  `packages/editor/test/live-preview.test.ts`,
  `packages/editor/playground/e2e/editor.spec.ts` — токенизированная полоса
  цитаты и геометрические тесты.
- `apps/desktop/src/main/storage-worker.ts`,
  `apps/desktop/src/shared/strings.ts`,
  `apps/desktop/test/note-list-panel.test.tsx`,
  `apps/desktop/e2e/shell.spec.ts` — тестовый hook, строки и Desktop e2e.
- `packages/core/test/corpus/*.meta.json` — 86 файлов с изменённым только
  `excerpt`, 3 файла с изменёнными `title` и `excerpt`.
- `docs/adr/0027-note-title-metadata-reindex.md`, `packages/core/README.md`,
  `CHANGELOG.md`, этот отчёт и 12 новых файлов
  `docs/stages/5/screens/5.5-fix-*.png`.

История ветки на `3eaeac1` (`git log --oneline origin/main..HEAD` перед этим
обновлением отчёта):

```text
3eaeac1 docs(stage-5): finalize 5.5-fix branch summary
85b77fc docs(stage-5): record 5.5-fix verification
142219b fix(desktop): finish title reindex and quote polish
5b72149 docs(stage-5): record successful 5.5 CI runs
417481a docs(stage-5): record 5.5 title migration
2bda9c2 feat(core): derive note titles from first projected line
```

`git diff --stat origin/main` на `3eaeac1`: 142 files changed, 1775
insertions(+), 206 deletions(-).

### Golden-файлы

| Файлы                                                                                                                                                                                            | Поля изменены                | Причина                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------- |
| `003.meta.json`; `005–041.meta.json`; `046–075.meta.json`; `078.meta.json`; `082–083.meta.json`; `085.meta.json`; `089–091.meta.json`; `093–100.meta.json`; `104–105.meta.json`; `110.meta.json` | Только `excerpt` (86 файлов) | Исключить первую непустую строку, ставшую заголовком, из excerpt                            |
| `043.meta.json`, `079.meta.json`, `084.meta.json`                                                                                                                                                | `title`, `excerpt` (3 файла) | Пересчитать заголовок по первой непустой строке Markdown-проекции и исключить её из excerpt |

Проверка полей сравнила эти файлы с `origin/main`: 89 изменённых, неожиданных
полей — 0. `git diff --exit-code origin/main -- 'packages/core/test/corpus/*.md'`
завершился с кодом 0.

## Как проверить

Из корня репозитория:

```sh
pnpm --filter @chernovik/core bench:title-metadata
pnpm test
pnpm lint
pnpm format:check
pnpm typecheck && pnpm build
pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check
pnpm --filter @chernovik/editor e2e
pnpm --filter @chernovik/desktop e2e
```

Для повторов Vitest 5 использует `--repeats=20 --retry=0`; Playwright —
`--repeat-each=20 --retries=0`. Android:

```sh
cd apps/android
bash ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
```

## Результаты проверок

- `pnpm --filter @chernovik/core bench:title-metadata` — PASS:
  `{"noteCount":10000,"largeNoteCharacters":130000,"interruptedAfter":1000,"resumedProcessed":9000,"durationMs":955.38,"targetMs":15000,"failureMs":30000}`.
- `pnpm test` — PASS: core 291, editor 273, Desktop 189, tokens 25,
  editor-host 4; всего 782 теста.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck && pnpm build` —
  успешно на локальном прогоне.
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check` — успешно:
  generated tokens совпали; 88 проверенных файлов, 0 нарушений, allowlist —
  1 запись; contrast — 266 пар и 13 известных исключений, новых нет.
- Core resume test и Editor quote unit test — по 20 повторов, без retry;
  Playwright quote geometry — 20/20; Desktop schema-v1 migration e2e — 20/20.
- `pnpm --filter @chernovik/editor e2e` — 21 passed, 2 skipped. Chromium
  проверка полосы цитаты и marker/text geometry прошла.
- Desktop e2e targeted после исправления старого ожидания placeholder — 5
  passed. Полный `pnpm --filter @chernovik/desktop e2e` локально не зелёный:
  полный прогон выявил устаревшее ожидание placeholder (исправлено, targeted
  rerun прошёл) и жёсткий предел существующего search benchmark.
  Изолированный повтор `benchmarks storage IPC with 10,000 indexed notes`
  подтвердил `responseRenderP95Ms=157.2 ms` при hard limit 100 ms
  (target 50 ms). `lastCharacterToResultsP95Ms=435.6 ms` ниже hard limit
  500 ms. Порог не ослаблялся. Полный Desktop e2e в CI прошёл.
- CI run `53143048127` на docs-only SHA `0b3f94a4906000219a031471f4f54f5c028998e7`
  завершился ошибкой в `desktop-e2e` (job `164564954325`): создание следующей
  заметки проверяло видимость старого редактора, а не завершение перехода.
  Добавлено ожидание placeholder без таймера; обновлённый Desktop screenshot
  e2e прошло локально 20/20. Для нового commit CI ещё не завершён.
- Editor IIFE: 367 072 bytes raw / 116 882 bytes gzip; относительно baseline
  5.2b 361 427 / 116 421 bytes рост 1,56% raw и 0,40% gzip, ниже допуска 2%.
- Android: обе сборки и оба unit-test набора завершились `BUILD SUCCESSFUL`
  через `bash ./gradlew` (91 tasks, 7 executed, остальные up-to-date).
- CI run `53142244945` на SHA
  `3eaeac1eebf4890091227f19f3e86aa9627ed401` завершился success; TypeScript job
  `164562411941` зафиксировал title reindex за 1 245,54 мс. Три подряд зелёных
  `ci-ok` на этом SHA: job IDs `164564018933`, `164564310389`, `164564445799`.
  На этом кодовом SHA все CI jobs прошли, включая `desktop-e2e`
  (`164562412057`); последующий docs-only SHA выявил отдельный e2e race,
  который исправлен после этого прогона.

## Отклонения и принятые решения

- Vitest 5 не поддерживает флаги Playwright `--repeat-each`/`--retries`;
  применены эквивалентные `--repeats=20`/`--retry=0`. Playwright-команды
  запускались с указанными флагами без retry.
- Локальный порог search response/render не достигнут, хотя тот же Desktop e2e
  прошёл в CI. Порог не изменён; результат оставлен как локальный риск
  производительности, требующий наблюдения на других runner.
- CI запуска после исправления screenshot e2e race ещё нет.
- Дополнительные зависимости не добавлялись; Android-поведение и контракты
  не менялись.

## Не сделано

- Локально Desktop storage/search benchmark превышает hard limit по
  response/render P95; в CI Desktop e2e job зелёный. Порог не ослаблялся.
- CI для commit с исправлением перехода между заметками ожидается.
- PR #52 не мержен.

## Новые зависимости

Нет.

## Вопросы и риски

- Если локальное превышение response/render P95 воспроизведётся на CI или
  других runner, потребуется отдельная оптимизация Desktop search/render без
  изменения benchmark-порогов.

## Скриншоты

| Состояние                               | Светлая тема                                      | Тёмная тема                                      |
| --------------------------------------- | ------------------------------------------------- | ------------------------------------------------ |
| Пустая заметка, placeholder «Заголовок» | [PNG](./screens/5.5-fix-empty-note-light.png)     | [PNG](./screens/5.5-fix-empty-note-dark.png)     |
| Заголовок `# Заголовок`                 | [PNG](./screens/5.5-fix-title-h1-light.png)       | [PNG](./screens/5.5-fix-title-h1-dark.png)       |
| Заголовок без `#`                       | [PNG](./screens/5.5-fix-title-plain-light.png)    | [PNG](./screens/5.5-fix-title-plain-dark.png)    |
| Карточка в списке                       | [PNG](./screens/5.5-fix-note-card-light.png)      | [PNG](./screens/5.5-fix-note-card-dark.png)      |
| «Обновляем индекс заметок…»             | [PNG](./screens/5.5-fix-index-updating-light.png) | [PNG](./screens/5.5-fix-index-updating-dark.png) |
| Цитата со списками                      | [PNG](./screens/5.5-fix-quote-list-light.png)     | [PNG](./screens/5.5-fix-quote-list-dark.png)     |
