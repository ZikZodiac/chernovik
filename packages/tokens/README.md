# @chernovik/tokens

Единый источник дизайн-токенов — [`tokens.json`](./tokens.json). Цвета всегда задаются парами `light`/`dark`. Все визуальные значения приложения берутся из токенов; новые значения сначала добавляйте в `tokens.json`.

```sh
pnpm tokens:generate
pnpm contrast:check
pnpm tokens:lint
pnpm tokens:check
```

`generate` работает на Node.js 26.15+ без `tsx` и дополнительных зависимостей. Генератор проверяет структуру и формат цветов; `check` генерирует артефакты во временную папку и сравнивает с версиями в репозитории. Для проверки другого Kotlin-пакета используйте `pnpm --filter @chernovik/tokens generate -- --package com.example.notes.ui.tokens`.

`tokens:lint` запрещает ручные визуальные значения в Desktop, редакторе и editor host. Белый список находится в `scripts/token-usage-allowlist.json`: только точные записи файл/правило/значение с причиной, не более 15. CI повторно генерирует токены и проверяет, что `packages/tokens/generated/**` не изменился.

## Подключение

- **CSS (Desktop и редактор):** импортируйте `@chernovik/tokens/tokens.css` из CSS-бандла. Токены доступны как `var(--chernovik-bg-canvas)`, `var(--chernovik-space-4)` и `var(--chernovik-type-body-size)`. Тему приложения задавайте атрибутом `data-theme="light"` или `data-theme="dark"` на `:root`; отдельный компонент может выбрать тему через `data-chernovik-theme="light"` или `data-chernovik-theme="dark"`. Без явного выбора применяется системная тема.
- **TypeScript:** импортируйте `tokens` из `@chernovik/tokens/tokens`. Константа типизирована через `as const` и содержит все значения, включая обе темы.
- **Compose:** добавьте `generated/kotlin` как исходную Kotlin-папку Android-модуля. Используйте `ChernovikColors.light` / `dark`, `ChernovikSpacing`, `ChernovikRadius`, `ChernovikType` и `ChernovikMotion` из `app.chernovik.notes.ui.tokens`.

## Какой токен для чего

| Назначение                  | Токен                                      | Правило                                                                                              |
| --------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Основной текст              | `text-primary`                             | Обычный текст заметок и интерфейса.                                                                  |
| Вторичный текст и даты      | `text-secondary` / `text-secondary-strong` | `text-secondary` — низший приоритет; `text-secondary-strong` — более заметные подписи и даты.        |
| Фон панели навигации        | `bg-navigation`                            | Фон левой Desktop-панели.                                                                            |
| Фон списка заметок          | `bg-list`                                  | Фон центральной панели и её шапки.                                                                   |
| Фон редактора               | `bg-editor`                                | Фон редактора и его шапки.                                                                           |
| Выбранная навигация         | `nav-item-selected`                        | Фон выбранного пункта слева; маркер использует токен акцента.                                        |
| Состояния карточки          | `card-hover` / `card-pressed`              | Фоны наведения и выбранной/нажатой карточки заметки.                                                 |
| Placeholder                 | `text-secondary-strong`                    | Placeholder остаётся читаемым в обеих темах.                                                         |
| Ссылки и теги               | `accent-primary-text`                      | Текстовый акцент с контрастом не ниже 4.5:1.                                                         |
| Ссылки при наведении        | `accent-hover-text`                        | Контрастный текстовый цвет hover-состояния.                                                          |
| Кнопка с подписью           | `accent-solid` + `text-on-accent`          | Основное действие: сплошной фон и белая подпись.                                                     |
| Кнопка при наведении        | `accent-solid-hover` + `text-on-accent`    | Состояние hover сохраняет контраст подписи.                                                          |
| Кнопка при нажатии          | `accent-solid-pressed` + `text-on-accent`  | Состояние pressed сохраняет контраст подписи.                                                        |
| FAB                         | `accent-solid` + `text-on-accent`          | Основное действие на компактном экране.                                                              |
| Индикатор выбранной заметки | `accent-solid`                             | Акцентный маркер, не текст.                                                                          |
| Фон выбранной заметки       | `accent-muted`                             | Мягкое выделение поверхности.                                                                        |
| Курсор редактора            | `accent-primary`                           | Графический индикатор, не текст.                                                                     |
| Клавиатурный фокус          | `accent-primary-text`                      | Используйте как видимое кольцо фокуса.                                                               |
| Иконки                      | `accent-primary`                           | Для статусных иконок используйте соответствующий `success`, `warning`, `error` или `info`.           |
| Неактивные элементы         | `text-secondary`                           | Для подписи низкого приоритета и графики; более заметные подписи используют `text-secondary-strong`. |
| Декоративные разделители    | `border-subtle`                            | Ненавязчивые разделители панелей и списков; не используйте для распознаваемой границы контрола.      |
| Границы контролов           | `border-control`                           | Поля, Chip с рамкой, outline-кнопки и другие интерактивные границы; контраст не ниже 3:1.            |
| Толщина линии               | `stroke.hairline`                          | Однопиксельные разделители панелей и строк списка.                                                   |
| Маркер выбора               | `stroke.selection-indicator`               | Ширина акцентной полосы у выбранного пункта/карточки.                                                |

`text-secondary` подходит для текста с низшим визуальным приоритетом и сохраняет контраст не ниже 4.5:1; для более заметных подписей и placeholder используйте `text-secondary-strong`. Текстовый акцент использует `accent-primary-text` или `accent-hover-text`, а `accent-primary` остаётся нетекстовым акцентом редактора. `accent-primary` не используется как заливка под `text-on-accent`; для таких заливок предназначены `accent-solid`, `accent-solid-hover` и `accent-solid-pressed`.

Токены `bg-canvas`, `bg-surface` и `bg-subtle` остаются нейтральными и
используются компонентами UI-кита. Фоны трёх Desktop-колонок задаются отдельно
через `bg-navigation`, `bg-list` и `bg-editor`. Контраст токенов на новых
поверхностях проверяет `pnpm contrast:check`.

Файлы шрифтов и иконок намеренно не входят в пакет: он задаёт названия семейств,
fallback-шрифтов, диапазоны возможностей вариативных шрифтов и размеры иконок.
Семейства и диапазоны веса в `@font-face` проверяются линтером на совпадение с
токенами `font.sans`, `font.mono`, `font.sans-weight-range` и
`font.mono-weight-range`.

Правило изменения внешнего вида и исключения описаны в
[`docs/design/token-only-styling.md`](../../docs/design/token-only-styling.md)
и [ADR-0019](../../docs/adr/0019-token-only-styling.md).

## Шапки Desktop и поиск

Шапки используют `space.header-height`, `space.header-padding-top` и
`space.header-control-size` для общей геометрии. Поиск использует
`motion.search-open`, `motion.search-close`, `motion.search-content-delay` и
`motion.easing-emphasized`; поведение и применение описаны в
[ADR-0018](../../docs/adr/0018-panel-surfaces-and-header-layout.md).

Откройте [`generated/preview.html`](./generated/preview.html) в Chromium для визуальной проверки палитры, типографики, радиусов и тем. Контраст исходных цветов проверяйте командой `pnpm contrast:check`; обоснованные исключения описаны в [ADR-0011](../../docs/adr/0011-desktop-components-and-accessibility.md).
