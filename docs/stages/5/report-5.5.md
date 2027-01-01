# Отчёт: 5.5 — заголовок заметки из первой строки

## Итог

Статус: готово. PR #52 создан, оставлен открытым и не смержен; три
последовательных `ci-ok` прошли на одном SHA. Заголовок берётся из первой
непустой строки Markdown-проекции, сохранённые заголовки переиндексируются
возобновляемо, а редактор оформляет эту строку как заголовок заметки.

## Что сделано

- **Core metadata.** Добавлен поиск исходного диапазона первой непустой строки
  плоской проекции. Из неё формируются `title`, `title_key` и `search_title`;
  строка исключается из excerpt. Обновлены ожидания соответствующих полей в
  общем Markdown golden-корпусе.
- **Переиндексация.** Добавлена версия правила и курсор в существующие
  `settings`. Пакетное обновление заголовков, excerpt и поискового заголовка
  выполняется транзакционно из журнала Yjs; при ошибке пакет и курсор
  откатываются. Текст заметки, `updated_at`, теги, ссылки и журнал Yjs не
  изменяются. Desktop скрывает устаревшие заголовки, показывает состояние
  переиндексации и сообщает о постоянной ошибке.
- **Редактор.** Live Preview оформляет первую непустую строку проекции как
  title line; для пустой заметки добавлен placeholder. Поведение проверено
  unit- и Chromium e2e-тестами.
- **Desktop.** Статусы переиндексации передаются через внутренний IPC; список
  не показывает заголовки до завершения обновления. Добавлены тесты и e2e для
  старой базы SQLite.
- **Документы и скриншоты.** Добавлены ADR-0027, обновлены план и CHANGELOG.
  Снимки получены из реального Desktop-окна в светлой и тёмной темах.
- **Зависимости и границы.** Новых зависимостей нет. Desktop-вызов
  `propagateTitleChange` для переименования wiki-ссылок в задачу не включён,
  согласно согласованной границе 5.5.

## Изменённые файлы

- `packages/core/src/markdown/metadata.ts`,
  `packages/core/src/markdown/plain-text.ts`,
  `packages/core/src/store/note-store.ts` — правило заголовка и переиндексация.
- `packages/core/test/` — тесты метаданных, возобновления и отката; 89 файлов
  `.meta.json` обновлены только в ожиданиях `title`/`excerpt`.
- `packages/editor/src/` и `packages/editor/playground/` — title line,
  placeholder и e2e.
- `apps/desktop/src/` и `apps/desktop/test/` — worker, IPC, состояния списка и
  тесты; `apps/desktop/e2e/shell.spec.ts` — миграция и Desktop e2e.
- `docs/adr/0027-note-title-metadata-reindex.md`, `docs/plan.md`,
  `CHANGELOG.md`, этот отчёт и два снимка в `docs/stages/5/screens/`.

История ветки на коммите реализации:

```text
2bda9c2 feat(core): derive note titles from first projected line
```

`git diff --stat origin/main` на этом коммите:

```text
126 files changed, 1261 insertions(+), 198 deletions(-)
```

## Как проверить

Из корня репозитория:

```sh
pnpm test
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check
pnpm --filter @chernovik/editor e2e
pnpm --filter @chernovik/desktop e2e
```

Для Android:

```sh
cd apps/android
bash ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
```

## Результаты проверок

- `pnpm test` — успешно: core 291, editor 272, Desktop 189, tokens 25,
  editor-host 4; всего 781 тест.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build` —
  успешно.
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check` — успешно.
  Использование токенов: 0 нарушений, allowlist — 1 запись (без новых).
  Контраст: 266 пар, 13 уже известных исключений; новых исключений нет.
- `pnpm --filter @chernovik/editor e2e` — 20 passed, 2 skipped.
- `pnpm --filter @chernovik/desktop e2e` — 48 passed, 2 skipped. Геометрия
  title/list не менялась; сценарии переиндексации старой БД и статусов прошли.
- Desktop e2e-бенчмарки — в заданных пределах: поиск P95 206 мс (лимит 500),
  открытие заметки 130k символов P95 44 мс (лимит 400), ввод P95 12,8 мс
  (лимит 40), backfill IPC P95 32,9 мс (лимит 200). Рендер списка P95 18 мс
  (лимит 300); ни один кадр прокрутки не превысил 16 мс.
- Editor IIFE: 367 072 bytes raw / 116 882 bytes gzip. Относительно baseline
  5.2b (361 427 / 116 421 bytes) рост 1,56% raw и 0,40% gzip; ниже допуска 2%.
- Android: обе сборки и оба unit-test набора успешны. Запуск `./gradlew`
  завершился `Permission denied`, так как wrapper не имеет executable-бита;
  тот же Gradle вызов через `bash ./gradlew` прошёл. Встроенный скрипт проверки
  RuStore столкнулся с тем же битом wrapper; эквивалентная проверка
  `rustoreReleaseRuntimeClasspath` прошла: Google-зависимостей нет.
- Первая попытка полного Desktop e2e выявила ошибку в новом сценарии и
  устаревшее IPC-ожидание. Оба исправлены; полный повторный прогон выше
  завершился успешно.
- После push три последовательных `ci-ok` прошли на одном SHA
  `417481a201c51428f9c8507316ae443189254945` в run `53134649245` (attempts 1–3).
  Job IDs: `164539798034`, `164541528873`, `164542784665`. Все обязательные jobs
  были зелёными во всех трёх попытках.

## Отклонения и принятые решения

- Схема SQLite не менялась: версия, курсор и признак ошибки используют
  существующую таблицу `settings`, как описано в ADR-0027.
- `apps/android/scripts/check-no-google-in-rustore.sh` нельзя было запустить
  как есть из-за неисполняемого Gradle wrapper; проверка зависимости выполнена
  эквивалентной командой через `bash ./gradlew`.

## Не сделано

- Подключение Desktop к распространению переименований wiki-заголовков
  (`propagateTitleChange`) — намеренно вне задачи 5.5.
- PR #52 создан; не мержен.

## Новые зависимости

Нет.

## Вопросы и риски

- Нет открытых вопросов. Отдельно запланировать интеграцию
  `propagateTitleChange`, если она требуется продукту.

## Скриншоты

| Тема    | Реальное Desktop-окно                                                  |
| ------- | ---------------------------------------------------------------------- |
| Светлая | ![Заголовок заметки, светлая тема](./screens/5.5-note-title-light.png) |
| Тёмная  | ![Заголовок заметки, тёмная тема](./screens/5.5-note-title-dark.png)   |
