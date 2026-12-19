# Отчёт: 1.2b — Очистка API модели заметки

## Итог

Статус: реализация и локальные критерии выполнены; PR открыт, первый удалённый CI прошёл. Финальный отчётный коммит запускает CI повторно.

## Что сделано

1. `generateNoteId(clock, random)` заменён на `createNoteIdGenerator({ clock, random }): () => string`. Состояние timestamp/counter находится только в замыкании; `WeakMap` и другое модульное изменяемое состояние удалены. `isNoteId` не изменялся.
2. Сохранено поведение UUIDv7: откат часов не уменьшает timestamp, монотонный счётчик растёт, переполнение переводит timestamp на 1 мс вперёд.
3. Из `packages/core/src/index.ts` экспортируются типы `TextEdit`, `TextEditErrorCode` и класс `TextEditError`.
4. Тесты идентификаторов используют фабрику и импортируют её из корневого API. Добавлены проверки независимых генераторов на общих источниках и 1000 возрастающих ID при замороженных часах.
5. Проверено, что старый `generateNoteId` не используется; поиск по `packages/core/src` и `packages/core/test` не дал совпадений.

Новые и обновлённые тесты:

- `increments IDs monotonically for 1000 calls with a frozen clock`
- `keeps state independent between generators sharing the same sources`
- `keeps IDs monotonic and holds the last timestamp if the clock moves backwards`
- `advances the UUIDv7 timestamp when the monotonic counter overflows`
- `text-edit.test.ts` теперь импортирует типы и ошибку из `src/index.ts`, проверяя доступность публичного API.

## Изменённые файлы

Снимок `git log --oneline origin/main..HEAD` и `git diff --stat origin/main` до заключительного обновления этого отчёта:

```text
191b1d9 docs(stage-1): include complete 1.2b diff summary
e594b80 docs(stage-1): report 1.2b API cleanup
cab080c fix(core): isolate UUID generator state and export edit types

 CHANGELOG.md                         |  1 +
 docs/stages/1/report-1.2b.md         | 89 ++++++++++++++++++++++++++++++++++++
 packages/core/src/ids.ts             | 66 +++++++++++++++++++-----------------
 packages/core/src/index.ts           |  3 +-
 packages/core/test/ids.test.ts       | 59 ++++++++++++++++++++++----------
 packages/core/test/text-edit.test.ts |  2 +-
 6 files changed, 169 insertions(+), 51 deletions(-)
```

Фабрика и exports затронули три исходных файла; два тестовых файла покрывают изменение и импорт через публичный API. Обновлены `CHANGELOG.md` и этот отчёт.

## Как проверить

Из корня репозитория:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm tokens:check
rg 'WeakMap|^let |^var ' packages/core/src
rg 'generateNoteId' packages/core/src packages/core/test
```

Ожидаемо оба последних `rg` не находят совпадений.

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно; lock-файл актуален.
- `pnpm typecheck` — успешно для четырёх TypeScript-пакетов.
- `pnpm lint` — успешно для четырёх TypeScript-пакетов.
- `pnpm format:check` — успешно для корня и всех пакетов.
- `pnpm test` — успешно: core 5 файлов / 36 тестов; остальные workspace suites также прошли.
- `pnpm build` — успешно для четырёх TypeScript-пакетов.
- `pnpm tokens:check` — успешно; generated tokens совпадают.
- `git diff --check` — успешно.
- `rg 'WeakMap|^let |^var ' packages/core/src` — совпадений нет (`rg` завершился кодом 1, ожидаемый результат при отсутствии совпадений).
- `rg 'generateNoteId' packages/core/src packages/core/test` — совпадений нет (`rg` завершился кодом 1, старое имя удалено).
- GitHub Actions run [50547797880](https://github.com/ZikZodiac/chernovik/actions/runs/50547797880) — успешно: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- PR: [#9](https://github.com/ZikZodiac/chernovik/pull/9). Заключительное обновление отчёта вызовет ещё один прогон; итоговый статус будет доступен на странице [PR checks](https://github.com/ZikZodiac/chernovik/pull/9/checks).
- `git clean -xfd` не выполнялся, чтобы не удалять игнорируемые и неотслеживаемые данные.

## Отклонения и принятые решения

- Нет. Контракт `Clock` и `RandomSource` сохранён; новая фабрика принимает их одним объектом, как указано в задаче.

## Не сделано

- Заключительный CI после обновления отчёта.

## Новые зависимости

- Нет.

## Вопросы и риски

- Нет открытых вопросов. PR открыт; готовность подтверждается финальным `ci-ok`.
