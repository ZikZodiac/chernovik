# Отчёт: 0.2 — Дизайн-токены CSS, TypeScript и Compose

## Итог

Статус: готово. Утверждённые производные токены добавлены без изменения цветов v1.0; светлые цвета статусов минимально скорректированы для контраста. Генерация, контрастные тесты и корневые проверки проходят. `kotlinc` и Android/Compose-проекта в среде нет, поэтому Kotlin проверен только генерацией и будет скомпилирован в задаче 0.3.

## Что сделано

- 1 → В `packages/tokens/tokens.json` добавлены утверждённые `text-secondary-strong`, `accent-primary-text`, `accent-hover-text`, `accent-solid` и состояния hover/pressed. `text-on-accent-strong` не добавлялся. Значения исходной палитры v1.0 сохранены.
- 2 → Светлые цвета статусов минимально сдвинуты к более тёмным оттенкам, чтобы пройти контраст 4.5:1 на `bg-canvas` и `bg-surface`; тёмные значения статусов оставлены без изменений. Все цвета имеют обе темы в формате `#RRGGBB`.
- 3 → Генератор автоматически обновил CSS, TypeScript и Kotlin; предпросмотр показывает новые токены и пары foreground/background.
- 4 → Vitest проверяет все новые цветовые пороги, статусы, неизменность выбранных значений и старый baseline контрастов без его изменения.
- 5 → README дополнен таблицей назначения токенов и правилом не применять `text-secondary` и `accent-primary` для текста.

## Изменённые файлы

`git diff --stat` для изменённых относительно индекса файлов: 5 файлов, 18 вставок, 10 удалений; новые файлы ниже не входят в этот вывод.

- Пакет `packages/tokens`: обновлены источник токенов, тесты, README и предпросмотр; CSS/TS/Kotlin сгенерированы повторно. `contrast-baseline.json` не менялся.
- Интеграция корня: `tokens:check`, исключение сгенерированных файлов из Prettier, обновление `CHANGELOG.md`.
- Документация и проверка UI: этот отчёт, `tokens-preview-light.png`, `tokens-preview-dark.png`.

## Как проверить

Из корня:

```sh
pnpm --filter @chernovik/tokens generate
pnpm tokens:check
pnpm --filter @chernovik/tokens test
pnpm --filter @chernovik/tokens build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
```

Для визуальной проверки открыть `packages/tokens/generated/preview.html` в Chromium и переключить «Светлая», «Тёмная» и «Системная». Атрибут темы можно задать на `:root` как `data-theme="light"` или `data-theme="dark"`.

## Результаты проверок

- `pnpm --filter @chernovik/tokens generate` запущен дважды подряд. SHA-256 для каждого из трёх генерируемых файлов совпал между запусками; временных меток в выводе нет.
- `pnpm tokens:check` — успешно: `Generated tokens match tokens.json.`
- Исходные цвета v1.0 сверены с фиксированными ожиданиями теста. `contrast-baseline.json` не менялся; SHA-256 до и после правки: `5f9cdba77a3008253f30b9cca27db6b3595a602e915e4ed2d0871dcd24ce9b17`.
- Проверка отрицательного сценария контраста: `text-secondary-strong.light` временно заменён на `#85827C`; выделенный Vitest-тест завершился ожидаемо с кодом 1: `expected 3.6388154165096624 to be greater than or equal to 4.5`. Значение восстановлено.
- `pnpm --filter @chernovik/tokens test` — 8 тестов прошли.
- `pnpm --filter @chernovik/tokens build` — успешно; TypeScript-сборка `generated/tokens.ts` прошла.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` — успешно; всего 4 test-файла, 12 тестов прошли.
- `pnpm format:check` — успешно для корня и всех workspace-пакетов.
- `pnpm build` — успешно для всех четырёх workspace-пакетов.
- Chromium `--headless`: созданы скриншоты обеих тем. Дополнительно предпросмотр с `?theme=system` и `--force-dark-mode` показал системную тёмную палитру.
- Проверка Kotlin-компиляции не выполнена: `kotlinc` и Android/Compose-проект в рабочей среде отсутствуют; компиляция исходника отложена до задачи 0.3. Это ограничение среды, а не ошибка генератора.

## Таблица контрастов

Формула WCAG: относительная яркость sRGB и `(Lсветлый + 0.05) / (Lтёмный + 0.05)`. Все пары проверены как текст (порог 4.5); отдельно ни одна пара не ниже порога 3.0 для крупного текста и элементов интерфейса. «Да/нет» в столбце 4.5 означает соответствие для текста. Для значений ниже 4.5 тест требует точного соответствия baseline.

| Тема  | Цвет переднего плана   | Фон            | Контраст | Текст ≥ 4.5 | UI ≥ 3.0 |
| ----- | ---------------------- | -------------- | -------: | :---------: | :------: |
| Light | text-primary           | bg-canvas      |    14.91 |     Да      |    Да    |
| Light | text-primary           | bg-surface     |    15.70 |     Да      |    Да    |
| Light | text-primary           | bg-subtle      |    13.54 |     Да      |    Да    |
| Light | text-primary           | accent-muted   |    13.29 |     Да      |    Да    |
| Light | text-secondary         | bg-canvas      |     3.64 |     Нет     |    Да    |
| Light | text-secondary         | bg-surface     |     3.83 |     Нет     |    Да    |
| Light | text-secondary         | bg-subtle      |     3.30 |     Нет     |    Да    |
| Light | text-secondary         | accent-muted   |     3.24 |     Нет     |    Да    |
| Light | accent-primary         | bg-canvas      |     3.80 |     Нет     |    Да    |
| Light | accent-primary         | bg-surface     |     4.00 |     Нет     |    Да    |
| Light | accent-primary         | bg-subtle      |     3.45 |     Нет     |    Да    |
| Light | accent-primary         | accent-muted   |     3.38 |     Нет     |    Да    |
| Light | accent-hover           | bg-canvas      |     4.61 |     Да      |    Да    |
| Light | accent-hover           | bg-surface     |     4.85 |     Да      |    Да    |
| Light | accent-hover           | bg-subtle      |     4.19 |     Нет     |    Да    |
| Light | accent-hover           | accent-muted   |     4.11 |     Нет     |    Да    |
| Light | text-on-accent (white) | accent-primary |     4.00 |     Нет     |    Да    |
| Dark  | text-primary           | bg-canvas      |    13.89 |     Да      |    Да    |
| Dark  | text-primary           | bg-surface     |    12.32 |     Да      |    Да    |
| Dark  | text-primary           | bg-subtle      |    10.59 |     Да      |    Да    |
| Dark  | text-primary           | accent-muted   |    10.44 |     Да      |    Да    |
| Dark  | text-secondary         | bg-canvas      |     5.77 |     Да      |    Да    |
| Dark  | text-secondary         | bg-surface     |     5.12 |     Да      |    Да    |
| Dark  | text-secondary         | bg-subtle      |     4.40 |     Нет     |    Да    |
| Dark  | text-secondary         | accent-muted   |     4.34 |     Нет     |    Да    |
| Dark  | accent-primary         | bg-canvas      |     4.79 |     Да      |    Да    |
| Dark  | accent-primary         | bg-surface     |     4.25 |     Нет     |    Да    |
| Dark  | accent-primary         | bg-subtle      |     3.65 |     Нет     |    Да    |
| Dark  | accent-primary         | accent-muted   |     3.60 |     Нет     |    Да    |
| Dark  | accent-hover           | bg-canvas      |     5.65 |     Да      |    Да    |
| Dark  | accent-hover           | bg-surface     |     5.01 |     Да      |    Да    |
| Dark  | accent-hover           | bg-subtle      |     4.31 |     Нет     |    Да    |
| Dark  | accent-hover           | accent-muted   |     4.25 |     Нет     |    Да    |
| Dark  | text-on-accent (white) | accent-primary |     3.53 |     Нет     |    Да    |

Предварительно пересчитанные значения из задания совпали: `text-secondary` на светлых `bg-canvas` — 3.64 и `bg-subtle` — 3.30; светлый `accent-primary` на `bg-canvas` — 3.80; белый на светлом/тёмном `accent-primary` — 4.00/3.53; тёмный `accent-primary` на `accent-muted` — 3.60.

## Утверждённые токены и контраст

Контраст новых текстовых цветов приведён в порядке `bg-canvas / bg-surface / bg-subtle / accent-muted`. Все значения в Light и Dark не ниже 4.5:1.

В таблицах значения округлены до двух знаков; новые тесты сравнивают с порогами неокруглённый WCAG-контраст.

| Токен                 | Light   | Контраст Light            | Dark    | Контраст Dark             |
| --------------------- | ------- | ------------------------- | ------- | ------------------------- |
| text-secondary-strong | #6D6B66 | 5.06 / 5.32 / 4.59 / 4.51 | #9C9A92 | 5.99 / 5.31 / 4.57 / 4.50 |
| accent-primary-text   | #CE262A | 5.07 / 5.34 / 4.60 / 4.52 | #E9797A | 6.01 / 5.34 / 4.59 / 4.52 |
| accent-hover-text     | #C3373C | 5.07 / 5.34 / 4.61 / 4.52 | #F17375 | 5.99 / 5.31 / 4.57 / 4.50 |

| Токен                | Light / Dark      | Контраст                                                                                               |
| -------------------- | ----------------- | ------------------------------------------------------------------------------------------------------ |
| text-on-accent       | #FFFFFF / #FFFFFF | На `accent-solid`: 4.85 / 4.85; `accent-solid-hover`: 5.77 / 5.77; `accent-solid-pressed`: 6.53 / 6.53 |
| accent-solid         | #C94145 / #C94145 | Light на canvas/surface: 4.61 / 4.85; Dark: 3.48 / 3.09 (порог для default-индикатора 3.0)             |
| accent-solid-hover   | #B53A3E / #B53A3E | Белая подпись: 5.77 в обеих темах                                                                      |
| accent-solid-pressed | #A93337 / #A93337 | Белая подпись: 6.53 в обеих темах                                                                      |

`text-on-accent-strong` не добавлялся. Текст на кнопке остаётся белым; для кнопок используются только утверждённые сплошные состояния.

## Семантические статусы

Для статусов контрасты приведены как `bg-canvas / bg-surface`. Один и тот же статусный цвет используется для текста и иконок; минимум текстового контраста выше требуемых 3.0:1 для иконок.

| Статус  | Light (было → стало) | Было: canvas/surface | Контраст Light | Dark    | Контраст Dark | Минимум текста / иконки |
| ------- | -------------------- | -------------------- | -------------- | ------- | ------------- | ----------------------- |
| success | #2E8B57 → #2B8251    | 4.03 / 4.25          | 4.52 / 4.76    | #55B87A | 6.85 / 6.08   | 4.52 / 4.52             |
| warning | #B86F13 → #A56411    | 3.75 / 3.95          | 4.50 / 4.74    | #E6A94A | 8.15 / 7.23   | 4.50 / 4.50             |
| error   | #D64545 → #D33939    | 4.16 / 4.38          | 4.52 / 4.76    | #F1786B | 6.14 / 5.45   | 4.52 / 4.52             |
| info    | #397FA8 → #3679A0    | 4.18 / 4.40          | 4.53 / 4.77    | #69A8D1 | 6.53 / 5.79   | 4.53 / 4.53             |

Исходные светлые статусные значения до этой правки не проходили 4.5:1. Их оттенок сохранён, изменена только яркость до минимального округлённого RGB-шага, достаточного для порога. Тёмные значения уже проходили и оставлены без изменений.

## Тени

| Токен           | Light                               | Dark                             |
| --------------- | ----------------------------------- | -------------------------------- |
| shadow-floating | `0 4px 16px rgba(36, 35, 33, 0.12)` | `0 4px 16px rgba(0, 0, 0, 0.32)` |

## Отклонения и принятые решения

- Все исходные значения цветов v1.0 оставлены без изменений; фиксированный тест сверяет их с утверждёнными исходными значениями. Правки затронули ранее предложенные семантические статусы, которых в v1.0 численно не было.
- `contrast-baseline.json` не менялся. Известные нарушения исходной палитры остаются явно зафиксированными; отдельные новые тесты обеспечивают пороги для утверждённых производных токенов и статусов.
- `tokens.css` и `tokens.ts` исключены из Prettier: регенерация должна сохранять исходную запись токенов побайтно. Их актуальность и снимок проверяются генератором и Vitest.

## Не сделано

- Не добавлялись шрифты, иконки и UI-компоненты.
- Kotlin-файл не компилировался с Compose-заглушками: в окружении отсутствует Kotlin-компилятор и Android-проект; компиляция запланирована в задаче 0.3.

## Новые зависимости

Нет. Генерация работает встроенным запуском TypeScript в Node.js 26.15; используются только уже имеющиеся TypeScript, Vitest и Prettier.

## Вопросы и риски

Открытых вопросов по значениям токенов нет. Kotlin-компиляцию нужно выполнить при появлении Android/Compose-проекта или доступного `kotlinc`.

## Скриншоты

![Каталог токенов — светлая тема](tokens-preview-light.png)

![Каталог токенов — тёмная тема](tokens-preview-dark.png)
