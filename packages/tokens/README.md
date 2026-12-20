# @chernovik/tokens

Единый источник дизайн-токенов — [`tokens.json`](./tokens.json). Цвета всегда задаются парами `light`/`dark`; при изменении токенов проверьте контраст, затем обновите сгенерированные файлы:

```sh
pnpm --filter @chernovik/tokens generate
pnpm tokens:check
pnpm --filter @chernovik/tokens test
```

`generate` работает на Node.js 26.15+ без `tsx` и дополнительных зависимостей. Генератор проверяет структуру и формат цветов; `check` генерирует артефакты во временную папку и сравнивает с версиями в репозитории. Для проверки другого Kotlin-пакета используйте `pnpm --filter @chernovik/tokens generate -- --package com.example.notes.ui.tokens`.

## Подключение

- **CSS (Desktop и редактор):** импортируйте `@chernovik/tokens/tokens.css` из CSS-бандла. Токены доступны как `var(--chernovik-bg-canvas)`, `var(--chernovik-space-4)` и `var(--chernovik-type-body-size)`. Тему приложения задавайте атрибутом `data-theme="light"` или `data-theme="dark"` на `:root`; отдельный компонент может выбрать тему через `data-chernovik-theme="light"` или `data-chernovik-theme="dark"`. Без явного выбора применяется системная тема.
- **TypeScript:** импортируйте `tokens` из `@chernovik/tokens/tokens`. Константа типизирована через `as const` и содержит все значения, включая обе темы.
- **Compose:** добавьте `generated/kotlin` как исходную Kotlin-папку Android-модуля. Используйте `ChernovikColors.light` / `dark`, `ChernovikSpacing`, `ChernovikRadius`, `ChernovikType` и `ChernovikMotion` из `app.chernovik.notes.ui.tokens`.

## Какой токен для чего

| Назначение                  | Токен                                     | Правило                                                                                    |
| --------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------ |
| Основной текст              | `text-primary`                            | Обычный текст заметок и интерфейса.                                                        |
| Вторичный текст и даты      | `text-secondary-strong`                   | Читаемый вторичный текст; используйте вместо `text-secondary` для надписей.                |
| Placeholder                 | `text-secondary-strong`                   | Placeholder остаётся читаемым в обеих темах.                                               |
| Ссылки и теги               | `accent-primary-text`                     | Текстовый акцент с контрастом не ниже 4.5:1.                                               |
| Ссылки при наведении        | `accent-hover-text`                       | Контрастный текстовый цвет hover-состояния.                                                |
| Кнопка с подписью           | `accent-solid` + `text-on-accent`         | Основное действие: сплошной фон и белая подпись.                                           |
| Кнопка при наведении        | `accent-solid-hover` + `text-on-accent`   | Состояние hover сохраняет контраст подписи.                                                |
| Кнопка при нажатии          | `accent-solid-pressed` + `text-on-accent` | Состояние pressed сохраняет контраст подписи.                                              |
| FAB                         | `accent-solid` + `text-on-accent`         | Основное действие на компактном экране.                                                    |
| Индикатор выбранной заметки | `accent-solid`                            | Акцентный маркер, не текст.                                                                |
| Фон выбранной заметки       | `accent-muted`                            | Мягкое выделение поверхности.                                                              |
| Курсор редактора            | `accent-primary`                          | Графический индикатор, не текст.                                                           |
| Клавиатурный фокус          | `accent-solid`                            | Используйте как видимое кольцо фокуса.                                                     |
| Иконки                      | `accent-primary`                          | Для статусных иконок используйте соответствующий `success`, `warning`, `error` или `info`. |
| Неактивные элементы         | `text-secondary`                          | Только графические элементы и иконки; подписи используют `text-secondary-strong`.          |
| Границы и разделители       | `border-subtle`                           | Ненавязчивые границы поверхностей.                                                         |

Текст не должен использовать `text-secondary` или `accent-primary`: выбирайте `text-secondary-strong`, `accent-primary-text` либо `accent-hover-text`. `text-secondary` оставлен для неактивной графики, а `accent-primary` — для нетекстовых акцентов редактора.

Шрифты и иконки намеренно не входят в пакет: он задаёт только названия шрифтов и размеры иконок.

Откройте [`generated/preview.html`](./generated/preview.html) в Chromium для визуальной проверки палитры, типографики, радиусов и тем. Статусы и контрасты исходных цветов смотрите в [`contrast-baseline.json`](./contrast-baseline.json) и отчёте этапа.
