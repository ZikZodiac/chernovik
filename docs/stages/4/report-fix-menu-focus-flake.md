# Отчёт: стабилизация фокуса меню

## Итог

Статус: **готово**. Причина флака подтверждена и исправлена в `Menu`.
Три последовательных полных CI-прогона завершились успешно, включая `ci-ok`.

## Что сделано

- До исправления без retries: unit-фокус меню — 2/50 падений (4%); e2e меню
  тегов — 4/50 (8%); e2e каталога компонентов — 3/50 (6%).
- Причина была в `Menu`: после синхронного открытия popover и фокуса первого
  пункта два `requestAnimationFrame` повторно переводили фокус на первый пункт.
  Если пользователь успевал нажать ArrowDown раньше второго кадра, отложенный
  callback перехватывал фокус. Это подтверждено трассировкой теста: события
  `focusin` шли по индексам `0 → 1 → 0`; в каждом событии popover уже был открыт.
- Удалён отложенный повторный фокус. После открытия popover пункты уже
  смонтированы, поэтому первый пункт получает фокус сразу; закрытие по-прежнему
  возвращает фокус триггеру, а меню без собственного триггера — строке-вызвавшей
  его через `onClose`.
- Добавлен unit-регрессионный тест, который контролирует кадры и проверяет
  последовательность фокуса. Проверены все найденные тесты, которые открывают
  меню и проверяют фокус: UI-kit, меню тегов и каталог. E2E уже дожидаются
  конкретного состояния через Playwright `toBeFocused`; корректировать их
  тайминг или ослаблять проверки не потребовалось.
- После исправления: UI-kit focus tests — 50 повторов каждого теста без
  падений; e2e меню тегов — 50/50; e2e каталог — 50/50.
- Изолированный benchmark Desktop завершился на проверке `EDITOR_SEARCH_OPEN`,
  P95 484,2 мс при жёстком пороге 400 мс. До проверки P95 открытия заметки
  размером 130 000 символов выполнение не дошло. Пороги benchmark не менялись.
- PR: [#44](https://github.com/ZikZodiac/chernovik/pull/44).

## Изменённые файлы

- `apps/desktop/src/renderer/ui/kit/Menu.tsx` — удалён отложенный второй фокус.
- `apps/desktop/test/ui-kit.test.tsx` — регрессионный тест гонки фокуса.
- `docs/adr/0011-desktop-components-and-accessibility.md` — задокументирован
  порядок фокусировки Menu.
- `CHANGELOG.md` — добавлена запись об исправлении.
- `docs/stages/4/report-fix-menu-focus-flake.md` — этот отчёт.

## Как проверить

```sh
pnpm --filter @chernovik/desktop exec vitest run --config ../../vitest.config.ts --project desktop test/ui-kit.test.tsx -t "Menu navigation|deferred initial focus" --repeats=50 --maxWorkers=1 --retry=0
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/tag-operations.spec.ts --grep "opens tag menus from keyboard and restores focus" --workers=1 --repeat-each=50 --retries=0
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/shell.spec.ts --grep "catalog is accessible in both themes and supports keyboard interaction" --workers=1 --repeat-each=50 --retries=0
pnpm --filter @chernovik/desktop typecheck
pnpm --filter @chernovik/desktop lint
pnpm --filter @chernovik/desktop run format:check
pnpm --filter @chernovik/desktop test
xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop e2e
```

## Результаты проверок

- До изменения регрессионный тест порядка фокуса упал с трассой индексов
  `0 → 1 → 0`, воспроизводя возврат фокуса первым `requestAnimationFrame`.
- После изменения unit: 50 повторов каждого из двух тестов Menu прошли;
  UI-kit целиком — 15/15.
- После изменения e2e tag menu — 50/50; e2e component catalog — 50/50.
- Desktop typecheck, lint, format check и unit suite прошли; unit suite —
  178/178.
- Benchmark команда:
  `xvfb-run -a -s "-screen 0 1600x1200x24" pnpm --filter @chernovik/desktop exec playwright test --config playwright.config.ts e2e/shell.spec.ts --grep "benchmarks storage IPC with 10,000 indexed notes" --workers=1 --retries=0`
  завершилась ошибкой: `EDITOR_SEARCH_OPEN_BENCHMARK` P95 484,2 мс; остановлена
  на пороге 400 мс до метрики открытия 130k заметки.
- Полные CI workflow прошли три раза подряд; в каждом `desktop-e2e` и `ci-ok`
  имеют результат success:
  - [попытка 1](https://github.com/ZikZodiac/chernovik/actions/runs/51582843112/attempt/1)
  - [попытка 2](https://github.com/ZikZodiac/chernovik/actions/runs/51582843112/attempt/2)
  - [попытка 3](https://github.com/ZikZodiac/chernovik/actions/runs/51582843112/attempt/3)
- Эти три workflow были запущены для коммита `7c2669b`. После отправки
  отчётного обновления PR автоматически запускает CI для нового HEAD.

## Отклонения и принятые решения

- Повторы использовались только для измерения частоты до/после; retries не
  включались, настройки retries и проверки не менялись.
- Не запускался `git clean -xfd`: он удаляет неотслеживаемые и игнорируемые
  данные workspace.

## Не сделано

- Benchmark открытия 130k заметки не выдал свою метрику: более ранняя проверка
  search-open завершилась на 484,2 мс.

## Новые зависимости

Нет.

## Вопросы и риски

- Изолированный benchmark дал 484,2 мс для search-open; причина превышения
  порога в этой задаче не исследовалась, пороги оставлены без изменений.

## Ветка и diff

`git log --oneline origin/main..HEAD` перед финальным коммитом отчёта:

```text
a0bfb08 docs(stage-4): record menu focus CI results
7c2669b fix(desktop): prevent menu focus race
```

`git diff --stat origin/main` приведён для текущей ветки после включения отчёта.

```text
 CHANGELOG.md                                       |   2 +
 apps/desktop/src/renderer/ui/kit/Menu.tsx          |   9 --
 apps/desktop/test/ui-kit.test.tsx                  |  63 +++++++++++++
 .../0011-desktop-components-and-accessibility.md   |   2 +-
 docs/stages/4/report-fix-menu-focus-flake.md       | 115 +++++++++++++++++++++
 5 files changed, 181 insertions(+), 10 deletions(-)
```
