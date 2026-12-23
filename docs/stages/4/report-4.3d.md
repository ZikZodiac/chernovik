# Отчёт: 4.3d — Аудит «всё через токены»

**Статус: частично.** Код готов, визуальные стили и геометрия совпадают;
снимки содержат динамические временные метки и зависят от кадра анимации.
CI на интеграционном коммите прошёл, включая обязательный `ci-ok`.

## Аудит до исправлений

Проверены `apps/desktop/src/**`, `packages/editor/src/**`,
`packages/editor-host/**` и стили каталога компонентов. Тесты, `tokens.json` и
`packages/tokens/generated/**` в подсчёт исходных нарушений не включены.

| Файл: строка                                                 | Значение                                                                                                                                                                                                  | Куда должно уйти                                                                                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/shared/contrast.ts:146–163`                | 6 hex-литералов в трёх парах исключений контраста                                                                                                                                                         | Токены `border-subtle`, `bg-canvas`, `bg-surface`, `bg-subtle`; эталон исключения должен ссылаться на токены                                              |
| `apps/desktop/src/shared/contrast.ts:170–187`                | 6 hex-литералов в трёх парах исключений контраста                                                                                                                                                         | Токены `border-subtle`, `bg-canvas`, `bg-surface`, `bg-subtle`; эталон исключения должен ссылаться на токены                                              |
| `apps/desktop/src/shared/contrast.ts:195–244`                | 14 hex-литералов в семи парах исключений контраста                                                                                                                                                        | Токены `accent-solid`, `accent-solid-hover`, `accent-solid-pressed`, `bg-canvas`, `bg-surface`, `bg-subtle`; эталон исключения должен ссылаться на токены |
| `apps/desktop/src/renderer/ui/Icon.tsx:20`                   | `1em`                                                                                                                                                                                                     | Убрать атрибут размера SVG; CSS-классы иконок уже задают размеры токенами                                                                                 |
| `apps/desktop/src/renderer/styles.css:93`                    | Смещение `-200%` для skip-link                                                                                                                                                                            | `calc(-100% - var(--chernovik-space-2))`, сохранив полное скрытие элемента                                                                                |
| `apps/desktop/src/renderer/styles.css:835`                   | `inset(50%)` для скрытого элемента                                                                                                                                                                        | `inset(100%)`; это сохраняет полное визуальное скрытие                                                                                                    |
| `apps/desktop/src/renderer/styles.css:12,51`                 | `sans-serif`, `monospace`                                                                                                                                                                                 | Токены шрифтового fallback в `tokens.json`                                                                                                                |
| `packages/editor/src/editor.css:20,28,41,48,55,78`           | `sans-serif`, `monospace`                                                                                                                                                                                 | Токены шрифтового fallback в `tokens.json`                                                                                                                |
| `apps/desktop/src/renderer/fonts.css:2,13,23,36,49,60,70,83` | Имена `Inter`, `JetBrains Mono` в `@font-face`                                                                                                                                                            | Имена `font.sans` и `font.mono`; регистрация файлов должна проверяться на совпадение с токенами                                                           |
| `apps/desktop/src/renderer/fonts.css:5,16,26,39,52,63,73,86` | Диапазоны весов `100 900`, `100 800` в `@font-face`                                                                                                                                                       | Метаданные диапазона вариативных font-файлов; не являются назначением веса текста и требуют отдельной проверки                                            |
| `apps/desktop/src/renderer/styles.css:90,307,531,649,954`    | `z-index: 2, 1, 1, 2, 2`                                                                                                                                                                                  | Семантические токены слоя                                                                                                                                 |
| `apps/desktop/src/renderer/ui/kit/kit.css:402`               | `z-index: 3`                                                                                                                                                                                              | Семантический токен слоя                                                                                                                                  |
| `apps/desktop/src/renderer/ui/kit/kit.css:279`               | `opacity: 0.32`                                                                                                                                                                                           | Токен прозрачности подложки диалога                                                                                                                       |
| `apps/desktop/src/renderer/ui/kit/kit.css:97`                | Easing `linear`                                                                                                                                                                                           | Именованный токен easing для вращения индикатора                                                                                                          |
| `apps/desktop/src/main/window-state.ts:16–17`                | Размеры окна `1280×800`, минимум `960×600`                                                                                                                                                                | Общие `layoutLimits`                                                                                                                                      |
| `apps/desktop/src/main/index.ts:186–187`                     | Повтор минимума окна `960×600`                                                                                                                                                                            | Те же `layoutLimits`, без повторных чисел                                                                                                                 |
| `packages/tokens/tokens.json`                                | 10 токенов не используются приложением: `space-5`, `radius-xl`, `type.display`, `type.body-large`, `icon.small-min`, `motion.press`, `motion.tooltip`, `motion.dropdown`, `motion.modal`, `motion.editor` | Удалить вместе с генерацией Kotlin/CSS/TS; проверить потребителей Android до изменения                                                                    |
| `packages/tokens/tokens.json`                                | `motion.hover` и `motion.press` имеют одинаковое значение `100`                                                                                                                                           | Удалить мёртвый `motion.press`; оставить используемый `motion.hover`                                                                                      |

### Итоги исходного аудита

| Категория                                               | Найдено |
| ------------------------------------------------------- | ------: |
| Цветовые hex-литералы в исходниках Desktop              |      26 |
| Литералы размеров в CSS/TSX                             |       3 |
| Литералы font-family fallback                           |       8 |
| Метаданные `@font-face` (имя семейства / диапазон веса) |      16 |
| Литералы z-index                                        |       6 |
| Непрозрачность, кроме 0/1                               |       1 |
| Литералы easing                                         |       1 |
| Дублирующиеся размерные значения окна в TS              |       6 |
| Мёртвые токены                                          |      10 |
| Точные дубликаты значений токенов                       |  1 пара |

`pnpm tokens:check` — успешно: generated-файлы совпадают с `tokens.json`.
`pnpm contrast:check` — успешно: проверено 176 пар, 13 существующих исключений,
новых исключений нет.

## Что исправлено

- 26 hex-литералов удалены из проверки контрастных исключений: значения
  сравниваются по именам токенов и рассчитанным отношениям контраста.
- Ручные fallback-шрифты, `z-index`, `opacity`, easing и размер SVG-иконки
  заменены токенами или существующими CSS-классами. Размеры окна вынесены в
  `layoutLimits`; прежние значения сохранены.
- Для skip-link сохранено полное скрытие до фокуса через выражение с токеном
  отступа; visually-hidden элемент использует `inset(100%)`.
- Добавлены 9 токенов: два fallback-шрифта, два диапазона весов файлов,
  прозрачность подложки диалога, три уровня наложения и linear easing.
  Диапазоны `@font-face` проверяются на совпадение с `font` токенами.
- Удалены 9 неиспользуемых токенов, включая дублирующий `motion.press`.
  `motion.editor` из исходного списка сохранён: после слияния PR #35 он
  используется редактором. Контрактные имена Android не переименовывались.
- Добавлены `scripts/check-token-usage.ts`, точечный пустой allowlist, тесты
  линтера, `pnpm tokens:lint` и CI-проверки lint/generated sync. `ci-ok` и
  зависимости не менялись.
- Правило документировано в `AGENTS.md`, README токенов, design guide и
  ADR-0019.

## Итоги после исправлений

| Проверка                                 | Результат                                                 |
| ---------------------------------------- | --------------------------------------------------------- |
| Исходники Desktop/editor/editor-host     | 74 файла просканировано                                   |
| Нарушения без исключений                 | 0                                                         |
| Allowlist                                | 0 записей (лимит — 15)                                    |
| `@font-face` семейства и диапазоны весов | все 16 деклараций сверены с токенами                      |
| Контраст                                 | 176 пар, 13 прежних исключений; новых нет                 |
| Мёртвые токены / точные дубликаты        | 0 после удаления 9 / 1 пары; `motion.editor` используется |
| Новые зависимости                        | 0                                                         |

Временный `color: #fff` в `styles.css` локально дал ожидаемый отказ
`pnpm tokens:lint` (нарушений — 1; exit code 1); литерал удалён, последующий
прогон прошёл с нулём нарушений.

## Визуальная проверка

Desktop E2E прошёл 22/22 сценария; каталог компонентов проверяется в обеих
темах. Бенчмарк common search p95 составил 175.1 мс (цель 100, hard limit 200);
остальные метрики остались в пределах целей, превышений hard limits нет.

Сравнены снимки светлой и тёмной тем из `origin/main` (4.3e) с текущими
E2E-снимками при одинаковом размере 1280×800. Визуальные стили и геометрия
совпадают; единственное заметное различие в карточках — динамическая метка
времени `16:02`/`17:38`. Промежуточные кадры раскрытия поиска также зависят от
момента захвата анимации. Перезаписанные E2E PNG восстановлены из `origin/main`
и в PR не включены; новых токен-связанных расхождений нет.

## Проверки

| Команда                                                                                                                                              | Результат                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm typecheck`                                                                                                                                     | успешно                                                                           |
| `pnpm lint`                                                                                                                                          | успешно                                                                           |
| `pnpm format:check`                                                                                                                                  | успешно                                                                           |
| `pnpm test`                                                                                                                                          | успешно: core 280, tokens 23, editor 130, editor-host 4, desktop 117              |
| `pnpm build`                                                                                                                                         | успешно                                                                           |
| `pnpm tokens:lint`                                                                                                                                   | успешно: 74 файла, 0 нарушений, allowlist 0                                       |
| `pnpm tokens:check`                                                                                                                                  | успешно                                                                           |
| `pnpm contrast:check`                                                                                                                                | успешно: 176 пар, 13 прежних исключений                                           |
| `pnpm --filter @chernovik/desktop e2e`                                                                                                               | успешно: 22/22; один target warning (common search p95 175.1 мс), ниже hard limit |
| `cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest` | успешно                                                                           |
| `cd apps/android && ./scripts/check-no-google-in-rustore.sh`                                                                                         | успешно: Google-зависимостей в RuStore нет                                        |

Точный CI-шаг `git diff --exit-code -- packages/tokens/generated` добавлен; в
локальном рабочем дереве `pnpm tokens:check` подтвердил соответствие
генерируемых файлов. CI job `ts` завершился успешно, включая генерацию и
проверку отсутствия diff в `packages/tokens/generated`.

## Не сделано

- Не сделаны новые скриншоты до/после; существующие тестовые PNG восстановлены,
  чтобы не включать недетерминированные артефакты. Сравнение базовых снимков
  4.3e и временных E2E-снимков описано выше.

## Вопросы

- Нет.

## Git и PR

- Ветка: `stage-4/4.3d-token-audit`.
- Снимок `git log --oneline origin/main..HEAD` перед финальной правкой отчёта:
  `3eb6662 docs(tokens): finalize audit report`,
  `1effa8b merge(main): integrate 4.3e header polish`,
  `e62a17d docs(tokens): record audit verification`,
  `0a3b88a feat(tokens): enforce token-only styling`.
- Снимок `git diff --stat origin/main...HEAD` на `3eb6662`: 25 files changed, 1469 insertions(+),
  144 deletions(-).
- GitHub Actions run `51312332918` на интеграционном коммите `1effa8b`:
  все jobs прошли, включая обязательный `ci-ok`.
- PR: [#36](https://github.com/ZikZodiac/chernovik/pull/36), открыт, не влит.
- `ci-ok`: пока отсутствует в status checks PR.
- `git diff --stat origin/main` для текущих изменений: 25 файлов,
  1485 insertions, 155 deletions.
