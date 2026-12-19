# Отчёт: 1.3 Разбор Markdown и извлечение метаданных

## Итог

Статус: готово. Реализованы общий Lezer-парсер Markdown/GFM, расширения тегов и wiki-ссылок, извлечение метаданных и golden-корпус из 85 пар. Все локальные проверки, включая сборку и unit-тесты обоих Android flavors, прошли.

## Что сделано

1. `src/markdown/parser.ts`: настроен GFM-парсер и экспортированы отдельные расширения `Tag` и `WikiLink`, имена узлов и `isProtected`.
2. `src/markdown/metadata.ts` и `src/markdown/plain-text.ts`: реализованы `extractMetadata`, `normalizeKey`, `foldForSearch` и текстовая проекция для заголовка, фрагмента, поиска и счётчиков.
3. `src/index.ts`: публичный API Markdown экспортируется из core.
4. `test/corpus/`: добавлены 83 примера таблицы контракта и 2 примера таблицы фрагмента/счётчиков; раннер проверяет каждую пару.
5. Добавлены тесты парсера и метаданных: Unicode/UTF-16 offsets, защищённые узлы, ошибочные конструкции, детерминированный 1 MiB ввод и предел разбора заметки размером 50 000 знаков.
6. Обновлены `CHANGELOG.md` и контракт `docs/contracts/markdown-metadata.md`.

Дополнительные случаи: Unicode-пробелы NEL/NBSP/IDEOGRAPHIC SPACE как границы тегов; комбинируемые символы и emoji вне BMP в позициях; пустые и вложенно-некорректные wiki-ссылки и перенос строки внутри ссылки; содержимое ссылок/изображений/кода/HTML сохраняется в проекциях, но теги в защищённых областях не индексируются; title/excerpt ограничиваются Unicode code points, а не UTF-16 units.

## Изменённые файлы

`git diff --stat origin/main...HEAD` на момент подготовки отчёта (до коммита этого файла):

```text
183 files changed, 2445 insertions(+), 3 deletions(-)
```

Основные группы: три модуля `packages/core/src/markdown/`, публичные экспорты и зависимости core; 85 пар корпуса, тесты и описание формата; уточнения нормативного контракта; `CHANGELOG.md`, настройки форматирования и этот отчёт.

Снимок `git log --oneline origin/main..HEAD` до коммита отчёта:

```text
9366050 feat(core): add markdown metadata parser
6520ce2 docs(contracts): state protected-node text principle
35d5e2a docs(contracts): fix HTML block examples
3557465 docs(contracts): align inline HTML examples with tag boundary rule
b7568fd docs(contracts): clarify inline HTML protection
863b2fb docs(contracts): clarify backslash before hash
```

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
cd apps/android && ANDROID_HOME=/home/void/Android/Sdk ANDROID_SDK_ROOT=/home/void/Android/Sdk ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
apps/android/scripts/check-no-google-in-rustore.sh
```

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно; lockfile актуален.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm tokens:check` — успешно для workspace.
- `pnpm test` — успешно: core 106 тестов, остальные workspace suites также прошли.
- Android assemble и unit-тесты Rustore/Google Play — `BUILD SUCCESSFUL`; 90 задач Gradle.
- `apps/android/scripts/check-no-google-in-rustore.sh` — `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- Измерение на сборке core: ровно 50 000 UTF-16 code units, 10 запусков; медиана 15,71 мс, диапазон 8,92–25,76 мс. Порог теста 250 мс пройден.
- `git diff --cached --check` обнаружил пробел в конце строки в `078.md`; это намеренная часть входа `# ` из нормативного примера пустого H1. Проверка остального staged diff без сырого корпуса прошла.
- Не запускались: удалённые GitHub Actions (ветка не отправлялась в GitHub). `git clean -xfd` не выполнялся, чтобы не удалять рабочие и игнорируемые данные.

## Отклонения и принятые решения

- По согласованию уточнён контракт: обратная косая черта перед `#` блокирует тег при любом количестве слешей; HTML-теги защищены атомарно, текст между ними остаётся видимым; HTMLBlock продолжается до пустой строки; защищённость узла запрещает только извлечение тегов/ссылок, но не удаляет его видимый текст.
- Добавлен вспомогательный узел `InvalidWikiLink`, чтобы Lezer не трактовал некорректную wiki-конструкцию как обычную Markdown-ссылку и сохранял буквальный исходный текст.
- Сырые числовые `.md`-файлы корпуса исключены из Prettier: нормализация пробелов меняла бы нормативные входные строки и смещения. Скрипты форматирования core используют корневой `.prettierignore`.

## Не сделано

- Удалённый CI не запускался; все доступные локальные проверки прошли.
- Инструментальные Android-тесты и запуск на устройстве не выполнялись; критерии задачи требуют сборку и unit-тесты flavors.

## Новые зависимости

- `@lezer/markdown` 1.6.3 — Markdown/CommonMark и GFM-парсер; MIT.
- `@lezer/common` 1.5.7 — типы и общие структуры Lezer; MIT.

## Вопросы и риски

Открытых вопросов нет. Единственный whitespace в конце строки в корпусе намеренный и нужен для воспроизведения нормативного примера.
