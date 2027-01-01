# Отчёт: 5.3 — Чипы тегов и автодополнение

## Итог

Статус: **частично**. Чипы, автодополнение из дерева тегов и Desktop-переход
реализованы; функциональные тесты проходят. Приёмка не завершена: рост IIFE
превышает лимит +8%, а performance-тест не проходит заданный hard threshold во
всех 20 повторах.

## Что сделано

- Добавлены mark-декорации тегов, сохраняющие исходный Markdown, каретку,
  выделение, копирование и undo.
- Добавлено автодополнение по префиксу сегмента дерева, до восьми вариантов,
  клавиатурное принятие, поддержка ввода/вставки/drop и закрытие по Escape.
- Desktop передаёт подсказки из загруженного дерева; `Ctrl/Cmd`-клик по чипу
  открывает соответствующий тег. Список кэшируется и передаётся новым
  редакторским сессиям.
- Добавлены unit/e2e-проверки редактора и Desktop, benchmark 130 000 символов,
  200 тегов и 5 000 подсказок, а также восемь скриншотов в светлой и тёмной
  темах.
- Добавлены ADR-0028 и обновления README, плана, решений и CHANGELOG.

## Изменённые файлы

Ветка `stage-5/5.3-tags-editor`, PR #53. История на SHA `20f069d`:

```text
20f069d docs: include PR and branch details in stage 5.3 report
5147c39 docs: report stage 5.3 acceptance status
9323744 feat(editor): add tag chips and completion
```

`git diff --stat origin/main...20f069d`:

```text
33 files changed, 1662 insertions(+), 29 deletions(-)
```

Изменения сгруппированы по editor API/декорациям и completion, Desktop-интеграции,
unit/e2e-тестам, скриншотам, ADR и документации.

## Как проверить

Из корня репозитория:

```sh
pnpm test
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check
pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts --workers=1 --retries=0
pnpm --filter @chernovik/editor exec playwright test --config playwright.config.ts playground/e2e/editor.spec.ts --grep 'decorates tags and wiki links|benchmarks tag completion|completes tags from typing|preserves tag Markdown|replaces stale suggestions|completes parent tags|does not open tag completion|activates a tag' --repeat-each=20 --retries=0 --workers=1
pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/tag-operations.spec.ts --grep 'completes, saves, activates, and removes a tag|captures tag chips, suggestions, modifier hover, and selection' --repeat-each=20 --retries=0 --workers=1
pnpm --filter @chernovik/desktop e2e
```

Android:

```sh
cd apps/android
bash ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest
bash scripts/check-no-google-in-rustore.sh
bash ./gradlew --no-daemon --console=plain :app:dependencies --configuration rustoreReleaseRuntimeClasspath
```

## Результаты проверок

- `pnpm test` — успешно: core 291, tokens 25, editor 281, editor-host 4,
  Desktop 190 тестов.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build` — успешно.
- `pnpm tokens:check && pnpm tokens:lint && pnpm contrast:check` — успешно;
  проверены 266 пар контраста, выведено 13 известных исключений.
- Полный Editor Playwright suite с `--workers=1 --retries=0` — 28 пройдено,
  2 пропущено. В benchmark: input P95 15.56 мс, popup-open P95 70.2 мс,
  suggestion-update P95 58 мс. Последние два результата выше soft target
  50 мс, но ниже hard limit 100 мс.
- Editor e2e с `--repeat-each=20 --retries=0` — 150/160 пройдено. Все
  функциональные сценарии прошли 20 раз; benchmark провалился в 10 повторах
  из-за нестабильных измерений выше hard limit (input >40 мс и/или popup-open
  > 100 мс). Критерий повторяемости не выполнен.
- Desktop tag completion и light/dark screenshot e2e с
  `--repeat-each=20 --retries=0` — 60/60 пройдено.
- Полный Desktop e2e — 51 пройдено, 2 пропущено, 2 провалено. Тест счётчиков
  навигации провалился в параллельном запуске, но прошёл отдельно
  (`--workers=1`). Storage/search benchmark получил response/render P95
  107.3 мс при hard limit 100 мс; локальные превышения близких search-порогов
  также отмечены в [отчёте 5.5](./report-5.5.md).
- Android assemble завершился `BUILD SUCCESSFUL`; 91 Gradle-задача, 7 выполнены,
  остальные актуальны. Оба unit-test task были `UP-TO-DATE`.
- `bash apps/android/scripts/check-no-google-in-rustore.sh` не запустился:
  скрипт вызывает `./gradlew`, у которого нет executable bit (`Permission denied`).
  Эквивалентный вызов через `bash ./gradlew` для
  `rustoreReleaseRuntimeClasspath` завершился успешно; запрещённых Google
  dependency patterns в выводе нет.
- Bundle IIFE: базовый размер 367 072 raw / 116 882 gzip; текущий — 409 465 raw /
  131 247 gzip. Рост +42 393 bytes raw (**+11.55%**) и +14 365 bytes gzip
  (**+12.29%**), то есть лимит +8% нарушен.
- Не запускались ручная проверка на Android-устройстве и три последовательных
  зелёных `ci-ok` на одном SHA.

## Отклонения и принятые решения

- Для popup использована единственная новая зависимость
  `@codemirror/autocomplete`; штатные варианты и keymap библиотеки отключены,
  данные подсказок целиком передаются приложением.
- Отдельный click-handler использует `Decoration.mark`, чтобы чип визуально
  оформлял Markdown-текст, не заменяя его виджетом.
- Целевой рост IIFE и hard-пороги benchmark не ослаблялись.

## Не сделано

- Не достигнут рост IIFE ≤8%.
- Benchmark не проходит hard thresholds во всех обязательных 20 повторах.
- Не получены три последовательных зелёных `ci-ok` на одном SHA.

## Новые зависимости

| Имя                        | Версия   | Зачем                                   | Лицензия |
| -------------------------- | -------- | --------------------------------------- | -------- |
| `@codemirror/autocomplete` | `6.20.4` | Доступный popup completion в CodeMirror | MIT      |

## Вопросы и риски

- Требуется дальнейшее уменьшение IIFE или решение владельца продукта по
  превышению лимита. До такого решения лимит не считается принятым.
- Performance P95 чувствителен к нагрузке машины; 20-повторный прогон выявил
  превышение hard threshold, поэтому единичный успешный прогон недостаточен для
  статуса «готово».
