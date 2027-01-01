# Отчёт: 5.2b — полировка редактора и исправление флейка

## Итог

Статус: готово. Ветка отправлена, PR #51 открыт и не смержен. Три последовательных
`ci-ok` завершились успешно на SHA `75f3f802d6c65f18951b8965b4e5dc9ed51cf58e`.

## Что сделано

- **A — общий левый край:** убраны смещение содержимого списков через
  `padding-inline-start`/`text-indent` и дополнительный отступ цитаты. Маркеры,
  номера и чекбоксы располагаются в левом поле; e2e сравнивает текст H1, H2,
  абзаца, цитаты и пункта через Range и `getBoundingClientRect` с допуском 1 px.
- **B — маркеры заголовков:** активный `# ` заменяется нулевой ширины виджетом
  в левом поле. Текст H1–H6 не перемещается; повторные e2e-проверки прошли.
- **C — колонка:** содержимое центрируется и ограничено токеном 760 px; при
  ширине редактора 400 px остаётся на всю ширину панели с боковым полем
  `space-4`. Скроллер остаётся у границы панели. 760 px — верхняя граница
  заданного диапазона 720–760 px, примерно 47,5 em при размере основного
  шрифта 16 px; это ограничивает длину строки, сохраняя полезную ширину.
- **D — вертикальный ритм:** добавлены токены интервалов; для H1–H3 заданы
  отступы до/после 32/8 px, для H4–H6 — 24/8 px, для блоков списков — 16 px.
  У первой строки нет верхнего отступа. H4 отличен размером, H5/H6 имеют общий
  стиль. Сверено с мокапами и типографикой дизайн-системы.
- **E — код и цитаты:** строки fenced code образуют единый блок с общим фоном,
  верхним/нижним скруглением и внутренним отступом; полоса цитаты вынесена за
  текстовую колонку.
- **F — e2e-флейк:** tooltip теперь проверяет состояние нативного Popover
  (`:popover-open`), а не отдельное React-состояние. Drag-тест ожидает, что
  цель станет допустимой drop-target, прежде чем отпускать тег.
- Добавлены Desktop-скриншоты обеих тем в размерах 1280, 1920 и минимальном
  размере окна 960 px, а также состояния курсора на заголовке.
- Изменения поведения интерфейса редактора не вносились; изменения контракта
  отсутствуют.

## Изменённые файлы

Изменения сгруппированы по стилям и декорациям общего редактора, токенам и их
генерации, геометрическим/unit/e2e-тестам, исправлениям Desktop tooltip и
drag-and-drop, CHANGELOG, этому отчёту и восьми Desktop-скриншотам. Diff
относительно свежего `origin/main`:

```text
CHANGELOG.md                                       |   5 +
apps/desktop/e2e/shell.spec.ts                     | 122 ++++++++++++++
apps/desktop/e2e/tag-operations.spec.ts            |  35 +++-
apps/desktop/src/renderer/styles.css               |   3 +-
apps/desktop/src/renderer/ui/kit/Tooltip.tsx       |  15 +-
apps/desktop/test/ui-kit.test.tsx                  |  15 ++
docs/stages/5/report-5.2b.md                       | 169 +++++++++++++++++++
.../5/screens/5.2b-editor-cursor-heading-dark.png  | Bin 0 -> 74735 bytes
.../5/screens/5.2b-editor-cursor-heading-light.png | Bin 0 -> 75319 bytes
docs/stages/5/screens/5.2b-editor-dark-1280.png    | Bin 0 -> 76049 bytes
docs/stages/5/screens/5.2b-editor-dark-1920.png    | Bin 0 -> 79918 bytes
docs/stages/5/screens/5.2b-editor-dark-960.png     | Bin 0 -> 75260 bytes
docs/stages/5/screens/5.2b-editor-light-1280.png   | Bin 0 -> 69397 bytes
docs/stages/5/screens/5.2b-editor-light-1920.png   | Bin 0 -> 80291 bytes
docs/stages/5/screens/5.2b-editor-light-960.png    | Bin 0 -> 75677 bytes
packages/editor/playground/e2e/editor.spec.ts      | 145 +++++++++++++++-
packages/editor/src/editor.css                     | 183 +++++++++++----------
packages/editor/src/language.ts                    |   4 +-
packages/editor/src/list-decorations.ts             |  47 ++++--
packages/editor/src/live-preview.ts                 |  95 ++++++++++-
packages/editor/test/live-preview-editor.test.ts    |   8 +-
packages/editor/test/live-preview.test.ts           |  86 ++++++++--
.../tokens/generated/kotlin/ChernovikTokens.kt       |  10 ++
packages/tokens/generated/tokens.css                 |  14 ++
packages/tokens/generated/tokens.ts                  |  20 ++-
packages/tokens/test/tokens.test.ts                  |   8 +
packages/tokens/tokens.json                          |  10 +-
27 files changed, 859 insertions(+), 135 deletions(-)
```

Снимок истории перед этим отчётным уточнением (`git log --oneline origin/main..HEAD`):

```text
40f8d8e docs(stage-5): record 5.2b verification
75f3f80 feat(editor): polish markdown preview layout
```

## Как проверить

```sh
pnpm test
pnpm lint
pnpm format:check
pnpm typecheck && pnpm build
pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check
pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep 'left edge|heading markers' --repeat-each=20 --retries=0 --workers=2
pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep 'debounces editor writes|moves a tag with descendants' --repeat-each=30 --retries=0 --workers=2
pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep 'debounces editor writes|moves a tag with descendants' --repeat-each=30 --retries=0 --workers=16
CAPTURE_EDITOR_POLISH=1 pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep 'captures polished Markdown typography' --retries=0 --workers=1
pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep 'benchmarks typing in a 20,000-character document|benchmarks list editing on a 130,000-character document' --repeat-each=3 --retries=0 --workers=1
```

## Результаты проверок

- `pnpm test`: пройдено — 771 тест (core 288, tokens 24, editor 270,
  editor-host 4, desktop 185).
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck && pnpm build`: пройдены.
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check`: пройдены;
  генерация совпадает, нарушений использования токенов — 0, проверено 266 пар
  контраста с 13 ранее разрешёнными исключениями. Файл allowlist не изменялся.
- Полный Editor Chromium e2e: 18 passed, 2 ожидаемо пропущены (отдельные
  скриншотные сценарии). Повтор A/B: `--repeat-each=20 --retries=0` —
  40 passed. Desktop screenshot/geometry e2e на реальном Electron-окне —
  1 passed.
- Editor benchmark, 3 прогона на документе 130 000 символов: input P95 —
  2,79/3,39/3,43 мс; Enter→кадр P95 — 15,7/16,6/15,9 мс; checkbox→кадр P95 —
  13,9/14,6/14,1 мс. Все ниже прежних порогов 20/30/50 мс. Тест ввода также
  прошёл трижды (медиана 6,16/6,32/6,14 мс).
- Размер `editor.iife.js`: 361 427 байт / gzip 115 202 байта; после PR #50
  было 359 970 / 114 635 байт. Рост 0,40% / 0,49%, ниже допуска +2%.
- Флейк до исправления не удалось локально воспроизвести: 0/60 падений при
  `--workers=2` и 0/60 при `--workers=16`. После исправления — также 0/60 в
  обоих режимах по двум сценариям, с `--repeat-each=30 --retries=0`;
  16 workers на машине с 12 CPU. Таймауты и retries не менялись,
  `waitForTimeout` не добавлялся.
- CI-свидетельство исходного сбоя: run `53084898582`, attempt 3, Desktop job
  `164386389682`. Autosave падал с timeout 5000 ms при ожидании tooltip;
  перемещение тега — с timeout 30000 ms при ожидании `.navigation-disclosure`.
  В artifact `18380451286` сохранены screenshot, `error-context.md` и `trace.zip`.
- После push PR #51 все jobs CI, включая `desktop-e2e`, прошли три раза подряд
  на одном SHA `75f3f802d6c65f18951b8965b4e5dc9ed51cf58e`; `ci-ok` job IDs:
  `164429939456`, `164431474300`, `164433225317`.
- Полный Desktop e2e локально: 45 passed, 2 пропущены и 1 провал. Единственный
  провал — существующий search response/render benchmark при двух параллельных
  workers: P95 204,3 мс против hard limit 100 мс; он не относится к изменённому
  редактору. Изолированный повтор этого теста с `--workers=1` прошёл; P95
  response/render составил 61,2 мс (выше целевых 50 мс, но ниже hard limit).
- Команда `git clean -xfd` не запускалась: она удаляет игнорируемые и
  неотслеживаемые файлы. Тестовые скриншоты предыдущих этапов, изменённые
  e2e-запусками, восстановлены; рабочее дерево до задачи было чистым.

Скриншоты:

| Ширина окна      | Светлая тема                                                             | Тёмная тема                                                            |
| ---------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| 1280 px          | ![Редактор, светлая тема, 1280 px](./screens/5.2b-editor-light-1280.png) | ![Редактор, тёмная тема, 1280 px](./screens/5.2b-editor-dark-1280.png) |
| 1920 px          | ![Редактор, светлая тема, 1920 px](./screens/5.2b-editor-light-1920.png) | ![Редактор, тёмная тема, 1920 px](./screens/5.2b-editor-dark-1920.png) |
| 960 px — минимум | ![Редактор, светлая тема, 960 px](./screens/5.2b-editor-light-960.png)   | ![Редактор, тёмная тема, 960 px](./screens/5.2b-editor-dark-960.png)   |

Курсор на строке заголовка:

![Редактор с активным заголовком, светлая тема](./screens/5.2b-editor-cursor-heading-light.png)

![Редактор с активным заголовком, тёмная тема](./screens/5.2b-editor-cursor-heading-dark.png)

## Отклонения и принятые решения

- Полный локальный Desktop e2e suite не прошёл из-за отдельного benchmark
  поиска под параллельной нагрузкой; изолированный повтор этого сценария
  прошёл. Изменения поиска не вносились.
- Локальные повторения двух исходно падавших сценариев не выявили флейк; причина
  подтверждена первичными CI-логами и устранена синхронизацией с фактическим
  состоянием Popover и допустимостью drop-target.

## Не сделано

Нет.

## Новые зависимости

Нет.

## Вопросы и риски

Нет вопросов. PR #51 оставлен открытым согласно требованиям; мержить его не
нужно.
