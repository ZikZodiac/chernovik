# Отчёт: 1.3 — Разбор Markdown и извлечение метаданных

## Итог

Статус: готово. Ветка перебазирована на `origin/main` после слияния 1.2; локальные критерии и удалённые `ts`, `android`, `schema-compat-3.27`, `ci-ok` прошли. PR открыт и ожидает принятия.

## Что сделано

1. Rebase выполнен на `origin/main` с squash-коммитом 1.2 `26b68eb`. `git log --oneline origin/main..HEAD` содержит только коммиты 1.3.
2. Корпус читается из байтов с декодированием UTF-8 без нормализации переводов строк. Для корпуса заданы `-text -whitespace`, а EditorConfig отключает удаление конечных пробелов и добавление последнего перевода строки.
3. Добавлены CRLF, одиночный CR и смешанные CR/LF примеры. Golden-данные проверяют заголовки, фрагменты, теги и UTF-16 offsets исходного текста. Отдельный тест подтверждает, что CR/LF в excerpt и search text схлопываются в пробел.
4. Добавлен тест-страж CRLF-байтов и вручную проверено его падение при моделировании Git-нормализации без `-text`.
5. `InvalidWikiLink` документирован рядом с определением; `extractMetadata` тестируется на `[[`, `[[]]`, `[[ ]]`, `[[a\nb]]`, `[[a]`, `[[[a]]]`: ссылки не извлекаются, конструкции остаются видимым текстом.
6. В `packages/core/README.md` описан API Markdown для редактора и требование подключать те же расширения, что использует `markdownParser`.

Новые тесты:

- `retains CRLF bytes in the raw corpus source`
- `collapses CR, LF, and CRLF in excerpts and search text`
- `keeps malformed wiki-link syntax visible without extracting links`
- Golden-примеры `086.md`, `087.md`, `088.md`

Содержимое трёх новых golden-примеров:

| Файл                         | Заголовок   | Фрагмент                         | Тег, UTF-16 `[from, to)` |
| ---------------------------- | ----------- | -------------------------------- | ------------------------ |
| `086.md` (CRLF)              | `Заголовок` | `текст #метка`                   | `#метка` `[19, 25)`      |
| `087.md` (LF + одиночный CR) | `Один CR`   | `текст #одиночный`               | `#одиночный` `[16, 26)`  |
| `088.md` (LF + CRLF + CR)    | `Смешанный` | `строка 1 строка 2 #метка финал` | `#метка` `[31, 37)`      |

## Изменённые файлы

Снимок `git diff --stat origin/main...HEAD` и `git log --oneline origin/main..HEAD` до добавления этой финальной редакции отчёта:

```text
f301d79 fix(core): preserve markdown corpus bytes and invalid links
1799d9e docs: report stage 1.3 markdown metadata
e893224 feat(core): add markdown metadata parser
814f12c docs(contracts): state protected-node text principle
65a2592 docs(contracts): fix HTML block examples
904e0d7 docs(contracts): align inline HTML examples with tag boundary rule
e531c31 docs(contracts): clarify inline HTML protection
4ec40a9 docs(contracts): clarify backslash before hash

193 files changed, 2448 insertions(+), 7 deletions(-)
```

Основные группы: parser/metadata/plain-text модули, тесты; 88 пар corpus-файлов; сохранение байтов; README и отчёт; rebase-изменения core exports, зависимостей и lock-файла.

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

Точечная проверка байтов:

```sh
pnpm --filter @chernovik/core exec vitest run --config ../../vitest.config.ts --project core -t 'retains CRLF bytes'
```

## Результаты проверок

- После восстановления lock-файла из `origin/main` выполнен `pnpm install`; затем `pnpm install --frozen-lockfile` — успешно, lock-файл актуален.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm tokens:check` — успешно.
- `pnpm test` — успешно: core 8 файлов / 145 тестов, остальные workspace suites также прошли.
- `pnpm --filter @chernovik/core exec vitest run --config ../../vitest.config.ts --project core -t 'retains CRLF bytes'` — успешно после восстановления атрибутов.
- `git diff --check` — успешно.
- Временная проверка без `-text`: `git check-attr` показал `text: auto`, Git предупредил `CRLF will be replaced by LF`, тест упал на `expect(bytes.includes(0x0d)).toBe(true)` (`corpus.test.ts:26`). После возврата атрибута raw fixture и индекс содержат CRLF, повторный тест прошёл. Временная мутация не оставлена.
- Android локально не запускался; flavor build/tests и schema compatibility проверены обязательным PR CI.
- `git clean -xfd` не выполнялся, чтобы не удалять неотслеживаемые и игнорируемые данные.
- GitHub Actions run [50542128057](https://github.com/ZikZodiac/chernovik/actions/runs/50542128057) — успешно: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- GitHub Actions run [50542469542](https://github.com/ZikZodiac/chernovik/actions/runs/50542469542) — успешно на коммите с отчётом 1.3: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- PR: [#8](https://github.com/ZikZodiac/chernovik/pull/8). Актуальный статус последнего прогона после этого отчётного обновления отображается на странице [PR checks](https://github.com/ZikZodiac/chernovik/pull/8/checks).

## Правки по ревью

- Rebase на `origin/main` завершён. Конфликт `packages/core/src/index.ts` разрешён объединением exports 1.2 и 1.3.
- `packages/core/package.json` объединяет `yjs` и Lezer зависимости. Для `pnpm-lock.yaml` взята версия из `origin/main`, затем выполнен `pnpm install`; lock-файл не склеивался вручную.
- При add/add конфликте `docs/contracts/markdown-metadata.md` сохранены уже существовавшие в ветке 1.3 уточнения; новых смысловых правок контракта в этой доводке не добавлялось.
- Единственная попытка точной команды `grep -nE "RegExp|/[^/ ]+/[dgimsuvy]*" packages/core/src/markdown` завершается `grep: packages/core/src/markdown: Is a directory`. Для получения требуемого результата выполнен тот же grep по исходным файлам:

```text
packages/core/src/markdown/metadata.ts:26:const WORD_PATTERN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
packages/core/src/markdown/metadata.ts:27:const WHITESPACE_PATTERN = /\p{White_Space}+/gu;
packages/core/src/markdown/metadata.ts:28:const TRIM_WHITESPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;
packages/core/src/markdown/metadata.ts:39:  return text.replace(/[Ёё]/gu, (character) => (character === 'Ё' ? 'Е' : 'е'));
packages/core/src/markdown/metadata.ts:145:  for (const line of value.split(/\r\n|\r|\n/u)) {
packages/core/src/markdown/parser.ts:22:const TAG_CHARACTER = /^[\p{L}\p{N}\p{M}_/-]$/u;
packages/core/src/markdown/parser.ts:23:const TAG_LETTER = /\p{L}/u;
packages/core/src/markdown/parser.ts:24:const TRIM_WHITESPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;
```

Пояснения по каждому совпадению:

- `WORD_PATTERN` считает слова в уже полученной текстовой проекции.
- `WHITESPACE_PATTERN` схлопывает пробелы в проекциях и ключах.
- `TRIM_WHITESPACE` в `metadata.ts` обрезает пробелы по краям уже выделенной wiki-цели.
- `[Ёё]` выполняет поисковую нормализацию `ё → е`.
- Разбиение по CR/LF/CRLF обрабатывает строки для fallback-заголовка.
- `TAG_CHARACTER` проверяет разрешённые символы внутри кандидата, найденного Lezer.
- `TAG_LETTER` проверяет наличие буквы внутри токена.
- `TRIM_WHITESPACE` в `parser.ts` обрезает пробелы уже распознанной wiki-цели.

Границы тегов и wiki-ссылок определяются Lezer-узлами и посимвольным сканированием, а не регулярными выражениями.

## Отклонения и принятые решения

- Три fixture созданы с реальными CR/LF байтами; это необходимо для теста, который проверяет исходные байты, а не текстовое представление после нормализации.
- В репозитории расширения экспортируются как `tagExtension` и `wikiLinkExtension`; в README они также обозначены как TagExtension и WikiLinkExtension.
- Для команды grep из промпта понадобилось заменить каталог на glob `packages/core/src/markdown/*.ts`; результаты и причина приведены выше.

## Не сделано

- Слияние PR не выполнялось: промпт 1.3 требует PR и зелёный `ci-ok`, затем чистую редакцию контракта готовит владелец проекта.

## Новые зависимости

- В доводке новых зависимостей нет. Используются зависимости реализации 1.3: `@lezer/markdown` 1.6.3 (MIT) и `@lezer/common` 1.5.7 (MIT).

## Вопросы и риски

- Нет открытых вопросов. После публикации этого отчётного обновления CI запускается повторно; итоговый зелёный статус следует сверять по актуальным PR checks.
