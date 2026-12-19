# Отчёт: 1.3b — Исправления Markdown-парсера

## Итог

Статус: частично. Исправления парсера, проекций и защиты от глубокой вложенности выполнены; локальные проверки и все CI jobs зелёные. Поведение ведущего BOM при распознавании первого тега отличается от желаемого, поэтому правило не менялось без решения владельца.

PR [#10](https://github.com/ZikZodiac/chernovik/pull/10) открыт с базой `stage-1/1.3-markdown-metadata` и не слит.

## Что сделано

1. Некорректная wiki-конструкция теперь создаёт `InvalidWikiLink` только на двух открывающих символах `[[`. Остаток разбирается обычным Markdown, поэтому расположенные после маркера теги и другие конструкции распознаются. Сканирование цели ограничено 512 Unicode code points и заканчивается сразу при превышении.
2. `visit` в метаданных и `renderNode` в текстовой проекции заменены итеративным обходом через `TreeCursor` и явный стек. Обход URL внутри ссылочных определений тоже сделан итеративным. Все восемь заданных враждебных входов обрабатываются без исключения менее чем за 2 секунды.
3. Каждый `TableDelimiter` заменяется пробелом; строка таблицы даёт четыре слова и `searchText: "одно два три четыре"`.
4. Lezer 1.6.3 использует узлы `CommentBlock`, `ProcessingInstructionBlock`, `Comment` и `ProcessingInstruction`. Все четыре защищены от извлечения тегов и wiki-ссылок. В title/excerpt их содержимое невидимо; в search text остаётся содержимое без разделителей `<!--`, `-->`, `<?`, `?>`. То же поведение работает для комментариев внутри `HTMLBlock`.
5. Раннер корпуса поддерживает необязательное поле `searchText`; добавлены семь пар `089`–`095`. Из исходных 88 пар изменена только `082`: после нейтрализации только `[[` остаток `[цель]` разбирается как Markdown, поэтому title/excerpt стали `[[не цель]`; теги и wiki-ссылки не извлекаются. Остальные 87 прежних ожиданий не менялись.
6. Контракт дополнен правилами ограничения цели и некорректных wiki-ссылок, проекциями комментариев и разделителей таблиц, а также примерами из задачи. Обновлены README корпуса и `CHANGELOG.md`.

Изменённые строки контракта:

- «Текст без разметки»: `TableDelimiter` отображается пробелом; содержимое комментариев и инструкций обработки включается только в поисковую проекцию, без разделителей.
- «Wiki-ссылки»: максимум 512 code points, немедленная остановка сканирования после превышения; `InvalidWikiLink` покрывает только открывающие `[[`, оставшийся текст разбирается обычно.
- Таблица примеров: добавлены `[[ #тег`, `Использую [[ для ссылок, см. #docs`, `[[a] #тег]]`, цель в 513 code points, таблица с разделителями, два HTML-комментария.
- Строка `[[не [цель]]` отражает Markdown-проекцию `[[не цель]`; колонка ссылок относится к извлечённым wiki-ссылкам.

## Изменённые файлы

Снимок diff и log для implementation commit `174088a`, относительно базы PR `origin/stage-1/1.3-markdown-metadata` (отчёт добавлен следующим коммитом):

```text
174088a fix(core): harden markdown parsing and projections

 CHANGELOG.md                             |   1 +
 docs/contracts/markdown-metadata.md      |  22 +++-
 packages/core/src/markdown/metadata.ts   |  17 +--
 packages/core/src/markdown/parser.ts     |  44 +++++---
 packages/core/src/markdown/plain-text.ts | 177 +++++++++++++++++++++++++------
 packages/core/test/corpus.test.ts        |   8 +-
 packages/core/test/corpus/082.meta.json  |   6 +-
 packages/core/test/corpus/089.md         |   1 +
 packages/core/test/corpus/089.meta.json  |  15 +++
 packages/core/test/corpus/090.md         |   1 +
 packages/core/test/corpus/090.meta.json  |  15 +++
 packages/core/test/corpus/091.md         |   1 +
 packages/core/test/corpus/091.meta.json  |  15 +++
 packages/core/test/corpus/092.md         |   2 +
 packages/core/test/corpus/092.meta.json  |   8 ++
 packages/core/test/corpus/093.md         |   3 +
 packages/core/test/corpus/093.meta.json  |   9 ++
 packages/core/test/corpus/094.md         |   3 +
 packages/core/test/corpus/094.meta.json  |  16 +++
 packages/core/test/corpus/095.md         |   1 +
 packages/core/test/corpus/095.meta.json  |   9 ++
 packages/core/test/corpus/README.md      |   2 +-
 packages/core/test/metadata.test.ts      | 151 ++++++++++++++++++++++----
 packages/core/test/parser.test.ts        |  53 ++++++++-
 24 files changed, 497 insertions(+), 83 deletions(-)
```

Файл этого отчёта не включён в приведённый снимок; он добавлен отдельным commit.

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
```

Ожидаемый результат: все команды завершаются с кодом 0. Для проверки hostile inputs запустить тесты core; каждый из восьми тестов также проверяет порог менее 2 секунд.

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно; manifest и lock-файл не менялись, новых зависимостей нет.
- `pnpm typecheck` — успешно для `core`, `editor`, `tokens` и `desktop`.
- `pnpm lint` — успешно для всех workspace-проектов.
- `pnpm format:check` — успешно; корневой Prettier и проверки пакетов прошли.
- `pnpm test` — успешно: core 8 файлов / 167 тестов, desktop 1, editor 1, tokens 8.
- `pnpm build` — успешно для всех workspace-проектов.
- `pnpm tokens:check` — `Generated tokens match tokens.json.`
- `git diff --check` — успешно.
- GitHub Actions run [50549590308](https://github.com/ZikZodiac/chernovik/actions/runs/50549590308) — успешно: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- Отдельная локальная Android-сборка не запускалась; Android flavor проверен CI job `android`.
- `git clean -xfd` не запускался, чтобы не удалять игнорируемые данные рабочей директории.

Времена `extractMetadata` на восьми враждебных входах (каждое измерение отдельно):

| Тест                                                        |    Время |
| ----------------------------------------------------------- | -------: |
| `> `.repeat(20000) + `#тег`                                 | 212.1 ms |
| `- `.repeat(5000) + `#тег` (5000 уровней вложенности)       | 203.4 ms |
| `*`.repeat(100000)                                          |   1.1 ms |
| `[`.repeat(100000)                                          | 101.9 ms |
| `[[`.repeat(100000)                                         | 272.6 ms |
| `#a/`.repeat(100000)                                        | 110.8 ms |
| строка без пробелов длиной 1 MiB                            | 118.1 ms |
| seeded Unicode 1 MiB с суррогатными парами, `\r` и `\u0000` | 674.1 ms |

Точные имена добавленных поведенческих тестов: `limits malformed wiki-link nodes to the opening marker`, `limits wiki-link targets to 512 Unicode code points`, `recognizes all Lezer comment and processing-instruction nodes as protected`, `recognizes tags after malformed wiki-link opening markers`, `rejects wiki-link targets longer than 512 Unicode code points`, `separates table cells with spaces in the search projection`, `keeps comment and processing-instruction contents only in search text`, `records current leading BOM title and tag-boundary behavior`. Тесты времени называются `handles hostile input under 2 seconds: <описание входа>` для каждого из восьми входов.

Ни один из восьми входов не вызвал исключения в Lezer или метаданных после исправления.

## Отклонения и принятые решения

- Поведение malformed `[[` изменено строго по решению задачи: оставшийся текст разбирается как Markdown. Поэтому в `[[не [цель]]` остаток `[цель]` является обычной Markdown-конструкцией; обновлено единственное старое ожидание корпуса, `082`.
- BOM-поведение не менялось: желаемая граница тега потребовала бы изменения правила, которое задача запрещает принимать самостоятельно.
- PR создан stacked от ветки 1.3 и оставлен открытым; слияние не выполнялось.

## Не сделано

- Не изменена граница тегов для строки с начальным BOM; требуется решение из раздела «Вопросы».
- Не запускались Android gradle-команды локально; соответствующий CI job прошёл.

## Новые зависимости

Нет.

## Вопросы и риски

Для `extractMetadata('\uFEFF#тег')` проверено текущее поведение: заголовок равен `#тег` (BOM не попадает в результат), тегов нет (U+FEFF перед `#` блокирует границу начала строки). Предлагаю считать один начальный U+FEFF игнорируемым префиксом только при проверке границы тега, не меняя исходные UTF-16 offsets. Подтвердите, применять ли это правило в отдельной правке.
