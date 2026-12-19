# Отчёт: 0.1 — Монорепозиторий, инструменты и документы агентской работы

## Итог

Статус: готово. Каркас создан, TypeScript закреплён на 6.0.3 как осознанное решение из-за несовместимости актуального стабильного `typescript-eslint` с TypeScript 7. Все проверки прошли в чистом архивном снимке дерева, собранном из staged-файлов.

## Что сделано

- 1 → Уже инициализированный Git-репозиторий оставлен без повторного `git init`; создана ветка `stage-0/0.1-monorepo`. Добавлены корневые настройки, pnpm workspaces и конфигурация Vitest с четырьмя проектами.
- 2 → Созданы `core`, `editor`, `tokens` и `desktop` со своими манифестами, tsconfig, исходными файлами и тестами. В `core` добавлены `EntitlementProvider`, `Entitlement` и `FreeEntitlementProvider`; конфигурация `core` исключает DOM. `apps/server` и `apps/android` содержат только запрошенные README и не включены в workspace.
- 3 → Добавлены корневые скрипты через `pnpm -r`; ESLint настроен с `@typescript-eslint/no-explicit-any: error`.
- 4 → Добавлены шаблон промпта, шаблон отчёта, шаблон и ADR, чек-лист этапов и таблица решений. В ADR зафиксировано решение оставить TypeScript 6.0.3 и проверять совместимость на границе каждого этапа. `AGENTS.md` и `docs/spec.md` не изменялись. План переименован в `docs/plan.md`.
- 5 → Добавлен `CHANGELOG.md` версии 0.0.0.

## Изменённые файлы

Вывод `git diff --cached --stat -- . ':(exclude)docs/stages/0/report-0.1.md'` (отчёт исключён, чтобы избежать самоссылки):

```text
 .editorconfig                                      |   11 +
 .gitattributes                                     |    3 +
 .gitignore                                         |    8 +
 .nvmrc                                             |    1 +
 .prettierignore                                    |    8 +
 .prettierrc                                        |    4 +
 CHANGELOG.md                                       |   12 +
 apps/android/README.md                             |    1 +
 apps/desktop/package.json                          |   14 +
 apps/desktop/src/index.ts                          |    1 +
 apps/desktop/test/smoke.test.ts                    |    5 +
 apps/desktop/tsconfig.json                         |    8 +
 apps/server/README.md                              |    1 +
 docs/adr/0000-template.md                          |   17 +
 docs/adr/0001-monorepo-and-tooling.md              |   21 +
 docs/agent-report-template.md                      |   37 +
 docs/decisions.md                                  |    8 +
 .../plan.md                                        |    0
 docs/prompts/TEMPLATE.md                           |   25 +
 docs/stages/README.md                              |    3 +
 eslint.config.js                                   |   18 +
 package.json                                       |   28 +
 packages/core/package.json                         |   14 +
 packages/core/src/index.ts                         |   21 +
 packages/core/test/entitlement.test.ts             |   24 +
 packages/core/tsconfig.json                        |   10 +
 packages/editor/package.json                       |   14 +
 packages/editor/src/index.ts                       |    1 +
 packages/editor/test/smoke.test.ts                 |    5 +
 packages/editor/tsconfig.json                      |    9 +
 packages/tokens/package.json                       |   14 +
 packages/tokens/src/index.ts                       |    1 +
 packages/tokens/test/smoke.test.ts                 |    5 +
 packages/tokens/tsconfig.json                      |    8 +
 pnpm-lock.yaml                                     | 1686 ++++++++++++++++++++
 pnpm-workspace.yaml                                |    3 +
 tsconfig.base.json                                 |   15 +
 vitest.config.ts                                   |   32 +
 38 files changed, 2096 insertions(+)
```

В этот список входит переименование плана без изменения содержимого; сам текущий отчёт исключён из статистики.

- Корень: конфигурация репозитория и инструментов, манифесты, workspace-файл и lock-файл.
- Пакеты: `packages/core`, `packages/editor`, `packages/tokens`, `apps/desktop`, включая тесты.
- Документация: новые шаблоны, ADR, решения, чек-лист этапов, changelog и этот отчёт.
- Переименование: `docs/План реализации приложение заметок.md` → `docs/plan.md`; других имён файлов с кириллицей вне `docs/design/` нет.

## Как проверить

Из корня репозитория выполнить:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
```

Для проверки ограничений `core` временно добавлялись `document.title` и `const x: any = 1`; обе проверки завершились ожидаемыми ошибками. Временные файлы удалены.

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно, lock-файл актуален; предупреждений о peer-зависимостях нет. Вывод вместе с `pnpm peers check`:

  ```text
  ✓ Lockfile passes supply-chain policies
  · Lockfile is up to date, resolution step is skipped

  Done in 75ms using pnpm v12.29.0
  No peer dependency issues found
  ```

- В чистом архивном снимке выполнены `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test` и `pnpm build` — все успешно. Снимок создан из индекса Git через `git archive`, без `.git` и `node_modules`. Установка вывела предупреждение только о недоступности hardlink между `/home` и `/tmp` и использовала `/tmp/.pnpm-store`; предупреждений о peer-зависимостях не было.
- `pnpm typecheck` — успешно для всех четырёх workspace-пакетов.
- `pnpm lint` — успешно для всех четырёх workspace-пакетов.
- `pnpm format` — успешно; отформатированы новые файлы в корне, пакетах и документации.
- `pnpm format:check` — успешно; все файлы соответствуют Prettier.
- `pnpm test` — успешно: 4 test-файла, 5 тестов прошли.
- `pnpm build` — успешно для всех четырёх workspace-пакетов.
- Проверка DOM: временный `document.title` дал `TS2584: Cannot find name 'document'`; команда `pnpm typecheck` завершилась с ненулевым кодом, как и ожидалось.
- Проверка `any`: временный `const x: any = 1` дал `@typescript-eslint/no-explicit-any`; команда `pnpm lint` завершилась с ненулевым кодом, как и ожидалось.
- `git diff --check` — успешно.
- Проверка конфигурации peer-зависимостей: не найдены `pnpm.overrides`, `peerDependencyRules`, `.npmrc`, `legacy-peer-deps` или `strict-peer-dependencies=false`.
- Corepack в среде отсутствует; команды запускались через установленный pnpm 12.29.0. `packageManager` и `engines.pnpm` закреплены в `package.json`.
- Android Gradle-команды и `pnpm tokens:check` не запускались: Gradle-проект запрещён в задаче 0.1, проверка токенов относится к следующему этапу.

## Отклонения и принятые решения

- Проверены TypeScript 7.1.2 и `typescript-eslint` 8.76.0 с peer-диапазоном `>=4.8.4 <6.1.0`. По решению, записанному в ADR и `docs/decisions.md`, остаёмся на точной версии TypeScript 6.0.3 без обхода peer-зависимостей: type-aware lint обязателен. Пересмотр — после выхода стабильной поддержки TypeScript 7 в `typescript-eslint`, один раз на этап, на его границе. Пробный запуск lint с TypeScript 7.1.2 подтвердил несовместимость.
- Рекомендация плана исключает архив, тогда как этот промпт включает его в Релиз 1 с `is_archived` и разделом «Архив» в Sidebar и Drawer. Приоритет отдан промпту; решение внесено в `docs/decisions.md`.
- `git clean -xfd` не выполнялся, чтобы не удалять данные рабочей папки; вместо этого все acceptance-команды запускались в отдельном чистом архивном снимке staged-дерева.

## Не сделано

- Не создавались Gradle-проект, Android-код, `tokens:check` и проверки Android-сборок — они отложены или запрещены условиями задачи.

## Новые зависимости

Все зависимости добавлены как точные devDependencies:

| Имя                      | Версия  | Зачем                                                                                              | Лицензия   |
| ------------------------ | ------- | -------------------------------------------------------------------------------------------------- | ---------- |
| `@eslint/js`             | 10.0.1  | Рекомендуемые правила ESLint для JavaScript                                                        | MIT        |
| `eslint`                 | 10.17.0 | Линтинг                                                                                            | MIT        |
| `eslint-config-prettier` | 10.2.0  | Отключение конфликтующих правил форматирования                                                     | MIT        |
| `prettier`               | 3.10.3  | Форматирование                                                                                     | MIT        |
| `typescript`             | 6.0.3   | Компиляция и проверка типов; последняя стабильная версия, совместимая с `typescript-eslint` 8.76.0 | Apache-2.0 |
| `typescript-eslint`      | 8.76.0  | TypeScript-правила ESLint, включая запрет `any`                                                    | MIT        |
| `vitest`                 | 5.1.2   | Тесты пакетов и workspace-проекты                                                                  | MIT        |

## Вопросы и риски

Открытых вопросов нет. Совместимость с TypeScript 7 проверяется один раз на этап, на его границе, согласно ADR.
