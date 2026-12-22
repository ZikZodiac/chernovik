# Отчёт: 4.2b — Единая модель отступов в навигации

## Итог

Статус: готово. Все строки дерева используют общий 16-пиксельный шаг отступа,
фиксированный 16-пиксельный слот шеврона и одинаковые промежутки. Геометрия
проверена E2E при ширине панели 220 и 250 px.

## Что сделано

- Удалены исключения для отдельных `aria-level`; уровень строки задаёт отступ
  по токену `space-4`. Ширины панелей и ARIA-уровни не менялись.
- Слот шеврона и иконки выровнены для листьев, фиксированных пунктов и тегов.
  Внутренний правый отступ уменьшен, «Закреплённые» не усекается при 220/250 px.
- E2E проверяет шаг между родителем и потомком, выравнивание строк одного уровня,
  корневые фильтры, пустые слоты и усечение текста.
- Обновлены скриншоты тем и ширин 220/236 px; обновлён [CHANGELOG.md](../../../CHANGELOG.md).

## Изменённые файлы

До коммита этого отчёта:

```text
e9b3353 docs(changelog): note navigation indentation
bba182e fix(desktop): unify navigation indentation

8 files changed, 200 insertions(+), 88 deletions(-)
```

Основные изменения: [NavigationPanel.tsx](../../../apps/desktop/src/renderer/ui/NavigationPanel.tsx),
[styles.css](../../../apps/desktop/src/renderer/styles.css),
[shell.spec.ts](../../../apps/desktop/e2e/shell.spec.ts) и четыре скриншота в
[screens/](./screens/).

## Как проверить

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check
pnpm contrast:check
pnpm test
pnpm build
pnpm --filter @chernovik/desktop e2e
pnpm --filter @chernovik/editor e2e
bash scripts/schema-compat-3.27.sh
cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest :app:lintRustoreDebug :app:lintGooglePlayDebug
apps/android/scripts/check-no-google-in-rustore.sh
pnpm --filter @chernovik/desktop package:dir
```

## Результаты проверок

- Все команды выше прошли; Desktop E2E — 16/16, Editor E2E — 10/10, Android
  сборки, unit-тесты и lint обоих flavor прошли.
- GitHub Actions для [PR #31](https://github.com/ZikZodiac/chernovik/pull/31):
  все jobs, включая `ci-ok`, зелёные в [run 51030542859](https://github.com/ZikZodiac/chernovik/actions/runs/51030542859).
- Локальный `package:smoke` не запускался: в окружении нет `xvfb-run`.
  Linux и Windows packaging прошли в CI.

## Отклонения и принятые решения

Локальный Linux package smoke пропущен из-за отсутствия `xvfb-run`; соответствующий
smoke и Windows packaging проверены в CI.

## Не сделано

Нет.

## Новые зависимости

Нет.

## Вопросы и риски

Нет.
