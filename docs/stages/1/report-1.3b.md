# Отчёт: 1.3b — Исправления Markdown-парсера

## Итог

Статус: готово. Исправления парсера, проекций, защиты от глубокой вложенности и принятое правило ведущего BOM реализованы; локальные проверки и CI зелёные.

PR [#10](https://github.com/ZikZodiac/chernovik/pull/10) открыт с базой `stage-1/1.3-markdown-metadata` и не слит.

## Что сделано

1. Некорректная wiki-конструкция теперь создаёт `InvalidWikiLink` только на двух открывающих символах `[[`. Остаток разбирается обычным Markdown, поэтому расположенные после маркера теги и другие конструкции распознаются. Сканирование цели ограничено 512 Unicode code points и заканчивается сразу при превышении.
2. `visit` в метаданных и `renderNode` в текстовой проекции заменены итеративным обходом через `TreeCursor` и явный стек. Обход URL внутри ссылочных определений тоже сделан итеративным. Все восемь заданных враждебных входов обрабатываются без исключения менее чем за 2 секунды.
3. Каждый `TableDelimiter` заменяется пробелом; строка таблицы даёт четыре слова и `searchText: "одно два три четыре"`.
4. Lezer 1.6.3 использует узлы `CommentBlock`, `ProcessingInstructionBlock`, `Comment` и `ProcessingInstruction`. Все четыре защищены от извлечения тегов и wiki-ссылок. В title/excerpt их содержимое невидимо; в search text остаётся содержимое без разделителей `<!--`, `-->`, `<?`, `?>`. То же поведение работает для комментариев внутри `HTMLBlock`.
5. Раннер корпуса поддерживает необязательное поле `searchText`; добавлены восемь пар `089`–`096`. Из исходных 88 пар изменена только `082`: после нейтрализации только `[[` остаток `[цель]` разбирается как Markdown, поэтому title/excerpt стали `[[не цель]`; теги и wiki-ссылки не извлекаются. Остальные 87 прежних ожиданий не менялись.
6. Контракт дополнен правилами ограничения цели и некорректных wiki-ссылок, проекциями комментариев и разделителей таблиц, а также примерами из задачи. Обновлены README корпуса и `CHANGELOG.md`.
7. По принятому решению один начальный U+FEFF в UTF-16 позиции 0 учитывается как начало строки только для тега непосредственно после него. Текст и offsets не сдвигаются; два BOM подряд и BOM в другой позиции не влияют на границу.

Изменённые строки контракта:

- «Текст без разметки»: `TableDelimiter` отображается пробелом; содержимое комментариев и инструкций обработки включается только в поисковую проекцию, без разделителей.
- «Теги»: один ведущий U+FEFF в позиции 0 игнорируется только при проверке границы немедленно следующего тега; два BOM или BOM в другой позиции не считаются границей.
- «Wiki-ссылки»: максимум 512 code points, немедленная остановка сканирования после превышения; `InvalidWikiLink` покрывает только открывающие `[[`, оставшийся текст разбирается обычно.
- Таблица примеров: добавлены `[[ #тег`, `Использую [[ для ссылок, см. #docs`, `[[a] #тег]]`, цель в 513 code points, таблица с разделителями, два HTML-комментария и три варианта BOM.
- Строка `[[не [цель]]` отражает Markdown-проекцию `[[не цель]`; колонка ссылок относится к извлечённым wiki-ссылкам.

## История ветки и diff

```text
git log --oneline origin/stage-1/1.3-markdown-metadata..HEAD
8a6727e fix(core): honor a single leading BOM for tag boundary
7f5bd60 docs(stage-1): report 1.3b markdown fixes
174088a fix(core): harden markdown parsing and projections

git diff --stat origin/stage-1/1.3-markdown-metadata...HEAD
 CHANGELOG.md                             |   1 +
 docs/contracts/markdown-metadata.md      |  27 +++--
 docs/stages/1/report-1.3b.md             | 125 ++++++++++++++++++++++
 packages/core/src/markdown/metadata.ts   |  17 +--
 packages/core/src/markdown/parser.ts     |  48 ++++++---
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
 packages/core/test/corpus/096.md         |   1 +
 packages/core/test/corpus/096.meta.json  |  16 +++
 packages/core/test/corpus/README.md      |   2 +-
 packages/core/test/metadata.test.ts      | 170 +++++++++++++++++++++++++----
 packages/core/test/parser.test.ts        |  53 ++++++++-
 27 files changed, 666 insertions(+), 84 deletions(-)
```

Это снимок на `8a6727e`, до заключительного обновления отчёта; сам заключительный commit отчёта в этом выводе не учитывается.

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
- `pnpm test` — успешно после дополнения BOM: core 8 файлов / 168 тестов, desktop 1, editor 1, tokens 8.
- `pnpm build` — успешно для всех workspace-проектов.
- `pnpm tokens:check` — `Generated tokens match tokens.json.`
- `git diff --check` — успешно.
- GitHub Actions run [50549590308](https://github.com/ZikZodiac/chernovik/actions/runs/50549590308) — успешно на реализации до принятого BOM-дополнения: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- GitHub Actions run [50550646478](https://github.com/ZikZodiac/chernovik/actions/runs/50550646478) — успешно на финальном commit `8a6727e`: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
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

Точные имена добавленных поведенческих тестов: `limits malformed wiki-link nodes to the opening marker`, `limits wiki-link targets to 512 Unicode code points`, `recognizes all Lezer comment and processing-instruction nodes as protected`, `recognizes tags after malformed wiki-link opening markers`, `rejects wiki-link targets longer than 512 Unicode code points`, `separates table cells with spaces in the search projection`, `keeps comment and processing-instruction contents only in search text`, `ignores one leading BOM only when checking the tag boundary`. Тесты времени называются `handles hostile input under 2 seconds: <описание входа>` для каждого из восьми входов.

Ни один из восьми входов не вызвал исключения в Lezer или метаданных после исправления.

## Отклонения и принятые решения

- Поведение malformed `[[` изменено строго по решению задачи: оставшийся текст разбирается как Markdown. Поэтому в `[[не [цель]]` остаток `[цель]` является обычной Markdown-конструкцией; обновлено единственное старое ожидание корпуса, `082`.
- BOM-поведение реализовано после отдельного решения ведущего инженера; правило применяется только к одному U+FEFF в позиции 0 и не меняет offsets.
- PR создан stacked от ветки 1.3 и оставлен открытым; слияние не выполнялось.

## Не сделано

- Не запускались Android gradle-команды локально; соответствующий CI job прошёл.

## Новые зависимости

Нет.

## Вопросы и риски

Открытых вопросов нет. Дополнительные детали решения BOM и его проверки приведены ниже.

## Дополнение к 1.3b: принятое правило ведущего BOM

Реализовано принятое правило: один U+FEFF в исходной позиции 0 считается началом строки только при проверке границы тега сразу после него. Проверка не удаляет BOM и не меняет offsets. `\uFEFF\uFEFF#тег` и `а\uFEFF#тег` не дают тег.

Заменён тест `records current leading BOM title and tag-boundary behavior` на `ignores one leading BOM only when checking the tag boundary`. Он проверяет тег `#тег` со смещением UTF-16 `[1, 5)`, а также неизменность title, excerpt, `wordCount` и `charCount`; два подряд BOM и BOM после буквы тегом не считаются. Новый raw UTF-8 corpus fixture `096.md` проверяется парой `096.meta.json`; раннер сохраняет BOM, поэтому отдельный обходной путь не потребовался.

До исправления новый unit-тест падал: title/excerpt и счётчики совпадали, но `tags` были пустыми вместо ожидаемого тега. После исправления BOM-тест и корпус `096` проходят.

После BOM-дополнения повторно успешно выполнены `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` (core 168 тестов), `pnpm build`, `pnpm tokens:check`; `git diff --check` также прошёл. Финальный CI run [50550646478](https://github.com/ZikZodiac/chernovik/actions/runs/50550646478) для `8a6727e` прошёл полностью.
