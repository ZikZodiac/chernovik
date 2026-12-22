# Отчёт: 4.2a — фильтры и счётчики навигации

## Итог

Статус: готово. Фильтры и счётчики реализованы в core, миграция SQLite v2 и фоновый backfill подключены в Desktop. В PR #29 добавлена устойчивость к повреждённым Yjs-состояниям и временным ошибкам базы.

PR: [#29](https://github.com/ZikZodiac/chernovik/pull/29).

## Что сделано

- Реализованы core-фильтры `untagged`, `tasks`, `pinned`, `activeBetween` и однопроходное получение счётчиков.
- Добавлены parser-derived `openTaskCount`, SQLite v2-миграция и возобновляемый backfill пачками по 50 записей.
- Ошибка разбора одной заметки теперь записывает безопасный счётчик `0` и не останавливает пачку; ошибка всей пачки повторяется до пяти раз с задержкой в секунду.
- Подключены строгие схемы Desktop IPC и канал `notes:navigationCounts`; backfill уступает очередь обычным IPC-запросам между пачками.
- Добавлены unit, schema, IPC, E2E, migration-compatibility и interruption/resume проверки.
- Обновлены контракты, ADR-0015, benchmark, README, план и CHANGELOG.
- Добавлен отчёт по шаблону проекта.

## Изменённые файлы

Основной коммит `5b515d7`:

```text
38 files changed, 1613 insertions(+), 105 deletions(-)
```

Файлы сгруппированы по назначению: core store/metadata/schema и тесты; Desktop IPC, storage worker и E2E; контракты/ADR/план/benchmark; CHANGELOG и README.

Вывод `git log --oneline origin/main..HEAD` до добавления этого отчёта:

```text
5b515d7 feat(core): add navigation filters and schema v2
```

## Как проверить

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm tokens:check
bash scripts/schema-compat-3.27.sh
pnpm --filter @chernovik/desktop e2e
pnpm --filter @chernovik/desktop package:dir
```

CI и актуальный статус проверок: [PR #29](https://github.com/ZikZodiac/chernovik/pull/29).

## Результаты проверок

Локально:

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm tokens:check` — успешно.
- `pnpm test` — успешно: core 278, tokens 11, editor 130, editor-host 4, desktop 60 тестов.
- `bash scripts/schema-compat-3.27.sh` — успешно: SQLite 3.27 прошла миграцию и проверку индекса; SQLite 3.26 ожидаемо отклонила FTS-токенайзер.
- `pnpm --filter @chernovik/desktop e2e` — 14/14 успешно. Проверены 10 000 заметок, прерывание backfill после частичной обработки, возобновление и `PRAGMA integrity_check = ok`.
- `pnpm --filter @chernovik/desktop package:dir` — успешно.
- E2E benchmark, один прогон: P95 счётчиков 7,8 мс, `untagged` 8,2 мс, `tasks` 2,7 мс, `activeBetween` 3,6 мс, `pinned` 3,0 мс, поиск в `tasks` 12,0 мс. Backfill обработал 10 000 записей за 1 539 мс суммарно в двух запусках; максимум IPC 31,9 мс, `appendUpdate` во время backfill 55,9 мс.

GitHub Actions для исходного коммита `5b515d7`: `android`, `ci-ok`, `desktop-e2e`, `editor-e2e`, `package-linux`, `package-windows`, `schema-compat-3.27` и `ts` — все `pass`.

Не удалось запустить локальный Linux package-smoke: в окружении отсутствуют `xvfb-run` и `xdotool`. Windows package локально не запускался; соответствующие package jobs успешно прошли в CI.

## Отклонения и принятые решения

Локальный package-smoke делегирован GitHub Actions из-за отсутствующих системных утилит для виртуального дисплея. Фильтр `activeBetween` использует полуинтервал `[from,to)`; IPC ограничивает диапазон 48 часами.

## Не сделано

Нет.

## Новые зависимости

Нет.

## Вопросы и риски

Нет.
