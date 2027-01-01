# Отчёт: 5.2b-fix — обрезанные маркеры и нумерованные пункты

## Итог

Статус: готово. Исправление и локальные проверки выполнены, изменения отправлены
в существующий PR #51. Три последовательных `ci-ok` прошли на одном SHA; PR
оставлен открытым и не смержен.

## Что сделано

- **A — маркеры внутри панели.** Поле маркеров рассчитывается из токена
  `editor-list-marker-width` (36 px, достаточно для `100.`) и существующего
  `space-1` (зазор 4 px). Слева и справа используется та же формула, поэтому
  текстовая колонка остаётся симметричной. Маркеры буллетов, номеров и чекбоксы
  проверяются при ширинах 960, 1280 и 1920 px в обеих темах.
- **B — одинаковое положение текста.** Причина сдвига — активный номер списка
  был inline-элементом и резервировал ширину в текстовом потоке, тогда как
  неактивный виджет уже позиционировался абсолютно. Обе формы номера теперь
  абсолютно позиционированы с одной токенной шириной, не сдвигая текст.
  Геометрия проверяет совпадение текстовых краёв с допуском 1 px.
- **C — e2e.** Editor и Desktop проверяют `getBoundingClientRect()` буллета,
  вложенного буллета, `1.`, `10.`, `100.`, невыполненной и выполненной задачи,
  а также списка в цитате. Проверяются все четыре края каждого маркера внутри
  панели; левые края абзаца, списка, номера и задачи совпадают с допуском 1 px.
  Оба геометрических теста запущены с `--repeat-each=20 --retries=0`, без
  фиксированных задержек.
- **D — скриншоты.** Заменены шесть Desktop-снимков обеих тем и трёх размеров;
  заметка включает вложенный список, `1.`, `10.`, `100.`, задачи и цитату со
  списком. Также обновлены два снимка курсора заголовка.
- **E — аудит токенов.** Добавлен токен ширины маркера и обновлены generated
  CSS/TypeScript/Kotlin. Для скрытого состояния общей workspace-панели добавлен
  токен `opacity.hidden: 0`; валидатор opacity принимает границы диапазона
  `0..1`. Проверка использования токенов выявляет числовую ширину маркера в
  TypeScript; тест содержит нарушающие примеры CSS-цвета, CSS-размера и
  TypeScript-размера. В allowlist новых записей нет.
- В Desktop-стилях панели редактора два прозрачных фона заменены surface-
  токенами для списка и редактора. CHANGELOG обновлён. Зависимости и контракты
  не менялись.

## Изменённые файлы

- `packages/editor/src/editor.css` — токенное поле маркеров, абсолютное
  позиционирование активных и неактивных номеров.
- `packages/tokens/tokens.json` и generated-файлы — ширина маркера 36 px.
- `packages/tokens/scripts/generate.ts`, `scripts/check-token-usage.ts` и тесты
  `packages/tokens` — диапазон opacity и защита от хардкоженных CSS/TypeScript
  размеров в редакторе.
- `packages/editor/playground/e2e/editor.spec.ts` и
  `apps/desktop/e2e/shell.spec.ts` — геометрические повторяемые e2e и
  screenshot-сценарий.
- `apps/desktop/src/renderer/styles.css`, `CHANGELOG.md` и восемь PNG в
  `docs/stages/5/screens/`.

История ветки на SHA исправления:

```text
0c31ccc fix(tokens): tokenize hidden panel opacity
875bb9c test(editor): verify marker bounds in both axes
00b6c3c fix(editor): contain list markers across widths
0a931db docs(stage-5): include branch history in report
40f8d8e docs(stage-5): record 5.2b verification
75f3f80 feat(editor): polish markdown preview layout
```

`git diff --stat origin/main` на этом SHA:

```text
 CHANGELOG.md                                       |  10 +-
 apps/desktop/e2e/shell.spec.ts                     | 296 +++++++++++++++++++
 apps/desktop/e2e/tag-operations.spec.ts            |  35 ++-
 apps/desktop/src/renderer/styles.css               |  13 +-
 apps/desktop/src/renderer/ui/kit/Tooltip.tsx       |  15 +-
 apps/desktop/test/ui-kit.test.tsx                  |  15 +
 docs/stages/5/report-5.2b.md                       | 241 +++++++++++++++
 .../5/screens/5.2b-editor-cursor-heading-dark.png  | Bin 0 -> 93176 bytes
 .../5/screens/5.2b-editor-cursor-heading-light.png | Bin 0 -> 93992 bytes
 docs/stages/5/screens/5.2b-editor-dark-1280.png    | Bin 0 -> 94469 bytes
 docs/stages/5/screens/5.2b-editor-dark-1920.png    | Bin 0 -> 98448 bytes
 docs/stages/5/screens/5.2b-editor-dark-960.png     | Bin 0 -> 93438 bytes
 docs/stages/5/screens/5.2b-editor-light-1280.png   | Bin 0 -> 88015 bytes
 docs/stages/5/screens/5.2b-editor-light-1920.png   | Bin 0 -> 99058 bytes
 docs/stages/5/screens/5.2b-editor-light-960.png    | Bin 0 -> 94074 bytes
 packages/editor/playground/e2e/editor.spec.ts      | 337 ++++++++++++++++++++-
 packages/editor/src/editor.css                     | 206 +++++++-------
 packages/editor/src/language.ts                    |   4 +-
 packages/editor/src/list-decorations.ts            |  47 +++-
 packages/editor/src/live-preview.ts                |  95 ++++++-
 packages/editor/test/live-preview-editor.test.ts   |   8 +-
 packages/editor/test/live-preview.test.ts          |  86 +++++-
 .../tokens/generated/kotlin/ChernovikTokens.kt     |  12 +
 packages/tokens/generated/tokens.css               |  16 +
 packages/tokens/generated/tokens.ts                |  24 +-
 packages/tokens/scripts/generate.ts                |   6 +-
 packages/tokens/test/token-usage.test.ts           |  34 +++
 packages/tokens/test/tokens.test.ts                |  11 +
 packages/tokens/tokens.json                        |  14 +-
 scripts/check-token-usage.ts                       |   2 +-
 30 files changed, 1372 insertions(+), 155 deletions(-)
```

## Как проверить

```sh
pnpm test
pnpm lint
pnpm format:check
pnpm typecheck && pnpm build
pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check
pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep 'keeps list markers inside the panel' --repeat-each=20 --retries=0 --workers=1
pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep 'keeps list markers inside the Desktop editor' --repeat-each=20 --retries=0 --workers=1
CAPTURE_EDITOR_POLISH=1 pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts --grep 'captures polished Markdown typography' --retries=0 --workers=1
pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --grep 'benchmarks typing in a 20,000-character document|benchmarks list editing on a 130,000-character document' --repeat-each=3 --retries=0 --workers=1
```

Ручной поиск по исходникам выполнялся в `packages/editor/src` и
`apps/desktop/src/renderer/styles.css`:

```sh
rg -n '#[[:xdigit:]]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch)\s*\(|\b(?:transparent|black|white|red|blue|green|gray|grey|orange|purple|currentColor)\b' packages/editor/src apps/desktop/src/renderer/styles.css
rg -n '[0-9]+(?:\.[0-9]+)?(?:px|rem|em|ms|s)\b' packages/editor/src apps/desktop/src/renderer/styles.css
rg -n '(opacity|z-index|border-radius|box-shadow|font-size|font-weight|line-height|letter-spacing)\s*:' packages/editor/src apps/desktop/src/renderer/styles.css
rg -n 'calc\([^)]*[0-9]+(?:\.[0-9]+)?(?:%|px|rem|em|ms|s)?' packages/editor/src apps/desktop/src/renderer/styles.css
rg -n 'setProperty|attributes\s*:\s*\{\s*style|style\s*\.|(?:width|height|rowHeight|columnWidth|panelWidth|editorMinWidth|viewportWidth|viewportHeight|splitterWidth|indentStep|markerWidth|\w+(?:Width|Height|Size|Radius|Indent|Gap|Padding|Margin|Offset))\s*[:=]\s*[0-9]+' packages/editor/src
```

## Результаты проверок

- `pnpm test` — 772 теста пройдены.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck && pnpm build` — пройдены.
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check` — пройдены;
  генерация актуальна, `tokens:lint`: 0 нарушений, allowlist: 1 запись
  (количество не изменилось), `contrast:check`: 266 пар, 13 ранее существовавших
  исключений.
- `editor-list-marker-width` и `opacity.hidden` — нецветовые токены без
  тематических переопределений; значения применяются в светлой и тёмной темах.
- Ключевой вывод проверок токенов:

  ```text
  Generated tokens match tokens.json.
  Проверка токенов: пройдена; файлов — 88, нарушений — 0, записей белого списка — 1.
  ИСКЛЮЧЕНИЕ: light: border-subtle on bg-canvas = 1.24:1 (порог 3:1; #E5E1DA / #FAF9F6) — декоративный разделитель
  ИСКЛЮЧЕНИЕ: light: border-subtle on bg-surface = 1.30:1 (порог 3:1; #E5E1DA / #FFFFFF) — декоративный разделитель
  ИСКЛЮЧЕНИЕ: light: border-subtle on bg-subtle = 1.12:1 (порог 3:1; #E5E1DA / #F0EEE9) — декоративный разделитель
  ИСКЛЮЧЕНИЕ: dark: accent-solid on bg-subtle = 2.65:1 (порог 3:1; #C94145 / #32322E) — состояние заливки
  ИСКЛЮЧЕНИЕ: dark: accent-solid-hover on bg-canvas = 2.93:1 (порог 3:1; #B53A3E / #1D1D1B) — состояние заливки
  ИСКЛЮЧЕНИЕ: dark: accent-solid-hover on bg-surface = 2.60:1 (порог 3:1; #B53A3E / #272724) — состояние заливки
  ИСКЛЮЧЕНИЕ: dark: accent-solid-hover on bg-subtle = 2.23:1 (порог 3:1; #B53A3E / #32322E) — состояние заливки
  ИСКЛЮЧЕНИЕ: dark: accent-solid-pressed on bg-canvas = 2.59:1 (порог 3:1; #A93337 / #1D1D1B) — состояние заливки
  ИСКЛЮЧЕНИЕ: dark: accent-solid-pressed on bg-surface = 2.29:1 (порог 3:1; #A93337 / #272724) — состояние заливки
  ИСКЛЮЧЕНИЕ: dark: accent-solid-pressed on bg-subtle = 1.97:1 (порог 3:1; #A93337 / #32322E) — состояние заливки
  ИСКЛЮЧЕНИЕ: dark: border-subtle on bg-canvas = 1.46:1 (порог 3:1; #3A3935 / #1D1D1B) — декоративный разделитель
  ИСКЛЮЧЕНИЕ: dark: border-subtle on bg-surface = 1.30:1 (порог 3:1; #3A3935 / #272724) — декоративный разделитель
  ИСКЛЮЧЕНИЕ: dark: border-subtle on bg-subtle = 1.11:1 (порог 3:1; #3A3935 / #32322E) — декоративный разделитель
  Проверка контраста: пройдена; пар проверено — 266, известных исключений — 13.
  ```

- В тесте токен-аудита синтетические примеры с `40px`, `#242321` и
  TypeScript `markerWidth = 36` обнаруживаются. В производственных файлах
  `packages/editor/src` не найдены цветовые литералы, размеры с единицами,
  inline-стили, `setProperty` или `Decoration` с `attributes.style`.
- Ручной поиск в Desktop-стилях редактора нашёл и устранил прозрачные фоны
  `.panel-icon-button` и `.kit-menu-icon-trigger`. Оставшийся `384px` —
  прежний breakpoint `@container editor-header`, связанный с существующим
  `space.save-status-compact-breakpoint`; запись уже была в allowlist и нужна,
  поскольку container query не принимает CSS custom property. Остальные
  `transparent`/`currentColor` в этом файле относятся к скроллбару, поиску
  списка, навигации/теме и splitter, а не к редакторным стилям.
- В `calc()` редактора оставлены только токенные размеры и `100%` как
  структурная относительная позиция (полная ширина строки, от которой
  позиционируется маркер), а также безразмерный множитель `-1`. Это не
  фиксированные дизайн-размеры. `width`/`height: 100%`, `min-height: 0` и
  размеры `0` у нулевого heading-marker также задают отношения/геометрию
  структуры, а не визуальные размеры.
- Результаты ручного аудита:

  | Файл                                                         | Найдено                                                                     | Что сделано / токен                                                                                                                                                                                   |
  | ------------------------------------------------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `packages/editor/src/editor.css`                             | Активный номер был inline; ширина не покрывала `100.`                       | Активный и неактивный номера абсолютно позиционированы; поле `editor-list-marker-width` = 36 px + `space-1` = 4 px                                                                                    |
  | `apps/desktop/src/renderer/styles.css`                       | `background: transparent` у `.panel-icon-button` и `.kit-menu-icon-trigger` | Фоны заменены на `bg-list`; для кнопки в `.editor-panel` задан `bg-editor`                                                                                                                            |
  | `apps/desktop/src/renderer/styles.css`                       | `384px` в container query                                                   | Прежний breakpoint, соответствует существующему `space.save-status-compact-breakpoint`; остается в одной существующей записи allowlist, так как CSS custom property не поддерживается в условии query |
  | `apps/desktop/src/renderer/styles.css`                       | `opacity: 0` у `.workspace-panel[data-visible='false']`                     | Заменено на `var(--chernovik-opacity-hidden)`; токен `opacity.hidden` равен 0 и сохраняет исходное поведение                                                                                          |
  | `packages/editor/src/list-decorations.ts`, `live-preview.ts` | Ограничения глубины списка `8`, цитат `6`; parse budget `100`               | Семантические уровни вложенности и бюджет построения syntax tree; не задают визуальные размеры. Индексы/позиции — смещения в тексте                                                                   |
  | `packages/editor/src/editor.css`                             | `100%`, `0`, `-1` в относительной геометрии                                 | Полная ширина родительской строки, нулевой размер heading-marker и безразмерный знак для токенной величины; не фиксированные размеры дизайн-системы                                                   |

- Добавленные нарушения в тесте токен-аудита покрывают CSS `40px`, цвет
  `#242321` и TypeScript `markerWidth = 36`; все три распознаются линтером.
- Поиск также находит `0s`/`opacity: 0` и `opacity: 1` в анимации поиска и
  состояний списка, а также `transparent` у scrollbar, поиска списка,
  навигации/темы и splitter. Они не относятся к CSS редактора; `currentColor`
  найден только в индикаторе списка.
- Editor geometry e2e — 20/20; Desktop geometry e2e — 20/20. Нет
  `waitForTimeout`; ожидание resize основано на фактической геометрии панели.
- Desktop screenshot capture scenario — 1 passed; записаны новые снимки для
  светлой/тёмной тем при трёх размерах окна.
- Editor benchmark, 3 повтора: ввод 20k — медиана 6.24/6.24/6.53 ms; списки
  130k — input P95 7.01/5.43/6.67 ms, Enter→frame 15.8/16.3/15.4 ms,
  checkbox→frame 12.4/14.2/10.8 ms.
- Bundle: 361,427 bytes raw; gzip 116,421 bytes, +1.06% относительно baseline
  115,202 bytes; в допуске +2%.
- На SHA `f861058af93a4836b7c94845dd50951f6a4df369` CI run `53121553059`
  завершился успешно в трёх последовательных попытках (6–8). `ci-ok` job IDs:
  `164514554576`, `164516007876`, `164517337908`. В первой попытке Desktop job
  не установил системные библиотеки из-за недоступного apt-репозитория
  `packages.microsoft.com`; все jobs прошли в трёх последующих попытках.
- PNG для размера окна 1920 px имеют bitmap-размер 1912×900; тест подтвердил
  `window.innerWidth === 1920` для Electron-окна, заданного как 1920×900.
  Файлы 960 и 1280 имеют соответствующую ширину 960 и 1280 px.

Скриншоты:

| Ширина окна | Светлая тема                                                                  | Тёмная тема                                                                 |
| ----------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 960 px      | ![Редактор, светлая тема, 960 px](./screens/5.2b-editor-light-960.png)        | ![Редактор, тёмная тема, 960 px](./screens/5.2b-editor-dark-960.png)        |
| 1280 px     | ![Редактор, светлая тема, 1280 px](./screens/5.2b-editor-light-1280.png)      | ![Редактор, тёмная тема, 1280 px](./screens/5.2b-editor-dark-1280.png)      |
| 1920 px     | ![Редактор, светлая тема, окно 1920 px](./screens/5.2b-editor-light-1920.png) | ![Редактор, тёмная тема, окно 1920 px](./screens/5.2b-editor-dark-1920.png) |

Курсор на заголовке:

![Светлая тема](./screens/5.2b-editor-cursor-heading-light.png)
![Тёмная тема](./screens/5.2b-editor-cursor-heading-dark.png)

## Отклонения и принятые решения

- При окне шириной 1920 px PNG имеет ширину 1912 px, хотя проверенное
  `window.innerWidth` равно 1920 px. Фактическая ширина изображения указана
  явно, без масштабирования или подмены скриншота.
- `git clean -xfd` и `pnpm install --frozen-lockfile` не запускались: очистка
  удаляет игнорируемые/неотслеживаемые данные; зависимости не менялись, исходное
  рабочее дерево было чистым.

## Не сделано

- Полный Desktop Playwright suite локально не запускался; соответствующий CI
  job прошёл трижды на одном SHA.

## Новые зависимости

Нет.

## Вопросы и риски

- Уточнить, требуется ли bitmap-ширина PNG ровно 1920 px; текущие Desktop PNG
  соответствуют окну 1920×900, но имеют bitmap 1912×900.
