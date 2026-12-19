# Отчёт: 1.3 — Разбор Markdown и извлечение метаданных

## Итог

Статус: готово. Ветка перебазирована на актуальный `origin/main`, включающий squash-merge PR #9; исправления PR #10 предварительно влиты в ветку 1.3. Локальные проверки и удалённые `ts`, `android`, `schema-compat-3.27`, `ci-ok` прошли. PR #8 открыт и не слит.

## Что сделано

1. PR #9 (1.2b) слит в `main` через squash-коммит `4997cd6`. PR #10 (1.3b) слит обычным merge-коммитом `dc8574b` в ветку 1.3. После этого ветка 1.3 перебазирована на актуальный `origin/main`; конфликт в `packages/core/src/index.ts` разрешён объединением экспортов обеих задач.
2. Корпус читается из байтов с декодированием UTF-8 без нормализации переводов строк. Для корпуса заданы `-text -whitespace`, а EditorConfig отключает удаление конечных пробелов и добавление последнего перевода строки.
3. Добавлены CRLF, одиночный CR и смешанные CR/LF примеры. Golden-данные проверяют заголовки, фрагменты, теги и UTF-16 offsets исходного текста. Отдельный тест подтверждает, что CR/LF в excerpt и search text схлопываются в пробел.
4. Добавлен тест-страж CRLF-байтов и вручную проверено его падение при моделировании Git-нормализации без `-text`.
5. `InvalidWikiLink` документирован рядом с определением; `extractMetadata` тестируется на `[[`, `[[]]`, `[[ ]]`, `[[a\nb]]`, `[[a]`, `[[[a]]]`: ссылки не извлекаются, конструкции остаются видимым текстом.
6. В `packages/core/README.md` описан API Markdown для редактора и требование подключать те же расширения, что использует `markdownParser`.

## Исправления 1.3b, включённые в эту ветку

- Некорректный `[[` нейтрализуется только на открывающих двух символах; цель ограничена 512 Unicode code points, а остальной текст разбирается обычно.
- Рекурсивные обходы метаданных и plain-text заменены итеративными; восемь заданных враждебных входов обрабатываются без исключения менее чем за 2 секунды.
- `TableDelimiter` отображается пробелом, чтобы разделять слова в таблице.
- HTML-комментарии и инструкции обработки не дают тегов и wiki-ссылок; их содержимое отсутствует в title/excerpt и сохраняется в search text, включая комментарии в HTML-блоках.
- Раннер корпуса проверяет необязательное `searchText`; добавлены пары `089`–`096`, а из прежних golden-файлов изменён только `082`.
- Контракт дополнен правилами и примерами для некорректных wiki-ссылок, ограничений цели, комментариев и таблиц; обновлены README корпуса и `CHANGELOG.md`.
- Один начальный U+FEFF считается границей только для непосредственно следующего тега; исходные UTF-16 offsets не сдвигаются, два BOM и BOM в другой позиции границей не становятся.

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

Снимок команд до заключительного обновления этого отчёта:

```text
git log --oneline origin/main..HEAD
dad2408 docs(stage-1): finalize 1.3b report
40a8c1e fix(core): honor a single leading BOM for tag boundary
c631182 docs(stage-1): report 1.3b markdown fixes
73d286b fix(core): harden markdown parsing and projections
315f2a5 docs(stage-1): finalize 1.3 CI references
1ed2943 docs(stage-1): record 1.3 CI result
c984501 docs(stage-1): report 1.3 acceptance evidence
68c7cc8 fix(core): preserve markdown corpus bytes and invalid links
ef1c642 docs: report stage 1.3 markdown metadata
c69b375 feat(core): add markdown metadata parser
f261683 docs(contracts): state protected-node text principle
1f0aec9 docs(contracts): fix HTML block examples
4d4611f docs(contracts): align inline HTML examples with tag boundary rule
26b7928 docs(contracts): clarify inline HTML protection
a9f2b6b docs(contracts): clarify backslash before hash

git diff --stat origin/main
210 files changed, 3099 insertions(+), 12 deletions(-)
```

Diff включает основной парсер и тесты 1.3, дополнительные исправления 1.3b, 96 пар корпуса, документацию и обновлённый lock-файл. Этот снимок не учитывает финальный commit отчёта.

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
- `pnpm test` — успешно после включения 1.3b и обновления на `main`: core 8 файлов / 169 тестов, desktop 1, editor 1, tokens 8.
- `pnpm --filter @chernovik/core exec vitest run --config ../../vitest.config.ts --project core -t 'retains CRLF bytes'` — успешно после восстановления атрибутов.
- `git diff --check` — успешно.
- Временная проверка без `-text`: `git check-attr` показал `text: auto`, Git предупредил `CRLF will be replaced by LF`, тест упал на `expect(bytes.includes(0x0d)).toBe(true)` (`corpus.test.ts:26`). После возврата атрибута raw fixture и индекс содержат CRLF, повторный тест прошёл. Временная мутация не оставлена.
- Android локально не запускался; flavor build/tests и schema compatibility проверены обязательным PR CI.
- `git clean -xfd` не выполнялся, чтобы не удалять неотслеживаемые и игнорируемые данные.
- GitHub Actions run [50542128057](https://github.com/ZikZodiac/chernovik/actions/runs/50542128057) — успешно: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- GitHub Actions run [50542469542](https://github.com/ZikZodiac/chernovik/actions/runs/50542469542) — успешно на коммите с отчётом 1.3: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- GitHub Actions run [50552105196](https://github.com/ZikZodiac/chernovik/actions/runs/50552105196) — успешно после rebase и включения 1.3b: `ts`, `android`, `schema-compat-3.27`, `ci-ok`.
- PR: [#8](https://github.com/ZikZodiac/chernovik/pull/8), оставлен открытым. Актуальные проверки доступны на странице [PR checks](https://github.com/ZikZodiac/chernovik/pull/8/checks).

## Правки по ревью

- PR #9 слит в `main` методом squash, PR #10 слит обычным merge в `stage-1/1.3-markdown-metadata`; обе операции выполнены после проверки зелёного CI.
- Rebase на актуальный `origin/main` завершён. Конфликт `packages/core/src/index.ts` разрешён объединением exports 1.2b и Markdown API 1.3.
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

- PR #8 не сливался. PR #9 и #10 были слиты как необходимые предварительные изменения по дополнительному указанию пользователя.

## Новые зависимости

- В доводке новых зависимостей нет. Используются зависимости реализации 1.3: `@lezer/markdown` 1.6.3 (MIT) и `@lezer/common` 1.5.7 (MIT).

## Вопросы и риски

- Нет открытых вопросов.
