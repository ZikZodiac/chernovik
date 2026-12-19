# Отчёт: 1.2 — Модель заметки на Yjs

## Итог

Статус: частично. Полный набор CI-проверок TypeScript и Android прошёл локально. Удалённый GitHub Actions workflow для этой ветки не запускался.

## Что сделано

1. Добавлены `generateNoteId(clock, random)` и `isNoteId(s)`: UUIDv7 в нижнем регистре, внедряемые часы и источник случайных байтов, счётчик обеспечивает монотонность на одном источнике в пределах миллисекунды.
2. Реализована модель `Y.Doc` с `guid = id`, `gc: true` и единственным общим `Y.Text` типа `content`, а также кодирование, применение, объединение обновлений и восстановление документа.
3. Реализован `replaceRanges`: проверки границ и пересечений, единая транзакция, применение диапазонов с конца к началу; запрет разрезать суррогатную пару.
4. Публичный API экспортирован из `packages/core/src/index.ts`; добавлены тесты UUID, сходимости и идемпотентности Yjs, а также редактирования Unicode-строк.
5. Добавлена зависимость `yjs` версии `13.6.27` и обновлены lock-файл и `CHANGELOG.md`.

## Изменённые файлы

Сводка реализации до добавления этого отчёта (`git diff --stat origin/main...c09856a`):

```text
 CHANGELOG.md                         |  1 +
 packages/core/package.json           |  3 ++
 packages/core/src/ids.ts             | 69 +++++++++++++++++++++++++++
 packages/core/src/index.ts           | 16 +++++++
 packages/core/src/note-doc.ts        | 51 ++++++++++++++++++++
 packages/core/src/text-edit.ts       | 82 ++++++++++++++++++++++++++++++++
 packages/core/test/ids.test.ts       | 48 +++++++++++++++++++
 packages/core/test/note-doc.test.ts  | 92 ++++++++++++++++++++++++++++++++++++
 packages/core/test/text-edit.test.ts | 60 +++++++++++++++++++++++
 pnpm-lock.yaml                       | 28 ++++++++++-
 10 files changed, 449 insertions(+), 1 deletion(-)
```

Коммит реализации: `c09856a feat(core): add Yjs note model`.

## Как проверить

Из корня репозитория:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check
pnpm test
pnpm build
```

Для Android CI:

```sh
export ANDROID_HOME=/home/void/Android/Sdk
export ANDROID_SDK_ROOT=/home/void/Android/Sdk
cd apps/android
./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest \
  :app:lintRustoreDebug :app:lintGooglePlayDebug
```

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно; lock-файл актуален.
- `pnpm typecheck` — успешно для всех четырёх TypeScript-пакетов.
- `pnpm lint` — успешно для всех четырёх TypeScript-пакетов.
- `pnpm format:check` — успешно для корня и всех пакетов.
- `pnpm tokens:check` — успешно; сгенерированные токены совпадают с исходными.
- `pnpm test` — успешно: core 4 файла / 16 тестов, остальные пакеты также прошли.
- `pnpm build` — успешно для всех четырёх TypeScript-пакетов.
- Android Gradle build, unit tests и lint для обоих flavors — успешно (`BUILD SUCCESSFUL`; 107 actionable tasks, 2 выполнены, остальные актуальны). SDK найден в `/home/void/Android/Sdk`; для запуска были выставлены `ANDROID_HOME` и `ANDROID_SDK_ROOT`.
- `apps/android/scripts/check-no-google-in-rustore.sh` — успешно; Google-зависимости в RuStore не найдены.
- Удалённый GitHub Actions CI не запускался, так как ветка не отправлялась и PR не создавался.
- `git clean -xfd` не выполнялся: команда удаляет все игнорируемые и неотслеживаемые файлы в рабочем дереве.

## Отклонения и принятые решения

- Монотонный счётчик UUID хранится отдельно для каждого внедрённого объекта `RandomSource`; разные источники не разделяют последовательность.
- Версия и лицензия зависимости проверены через npm: `yjs@13.6.27`, MIT. `lib0` и `isomorphic.js` присутствуют в lock-файле как транзитивные зависимости Yjs, отдельно не добавлялись.

## Не сделано

- Не подтверждён полный CI: Android-сборка и удалённый GitHub Actions workflow недоступны в текущем окружении.

## Новые зависимости

- `yjs` `13.6.27` — Yjs-документы и CRDT-обновления; лицензия MIT.

## Вопросы и риски

- Нет.
