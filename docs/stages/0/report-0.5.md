# Отчёт: 0.5 — Мелкая доработка CI

## Итог

Статус: готово. PR [#3](https://github.com/ZikZodiac/chernovik/pull/3) влит в `stage-0/0.4-ci`, затем PR [#1](https://github.com/ZikZodiac/chernovik/pull/1) влит в `main`. Job `ts`, `android` и `ci-ok` прошли в PR-запуске 50452279347 и в запуске `main` 50453341656.

## Что сделано

1. В job `ts` Corepack заменён на `pnpm/action-setup`, закреплённый полным SHA; версия pnpm автоматически берётся из `packageManager` в `package.json`. Глобальная установка Corepack удалена. Локальная инструкция CI обновлена.
2. Для Dependabot отключены мажорные обновления `typescript`.
3. В `AGENTS.md` пункт 6 уже предписывает коммитить работу, список правил нумерован до 8. Файл не менялся.
4. Включён `noImplicitOverride`. `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` и `verbatimModuleSyntax` уже были включены; проверки TypeScript после изменения прошли.
5. Обновлены `CHANGELOG.md` и этот отчёт.

## Подтверждение пунктов 2–4

`.github/dependabot.yml`:

```yaml
ignore:
  - dependency-name: typescript
    update-types:
      - version-update:semver-major
```

`AGENTS.md`:

```text
6. В конце задачи закоммить работу в свою ветку (осмысленные коммиты, Conventional Commits). Не оставляй результат в индексе или рабочей директории, не мержи в `main` сам. В отчёте приведи `git log --oneline` и `git diff --stat` по ветке относительно `main`.
8. Правки по результатам ревью приходят в том же промпте; исправляй в той же ветке и обновляй отчёт.
```

`tsconfig.base.json`:

```json
"strict": true,
"noUncheckedIndexedAccess": true,
"noImplicitOverride": true,
"exactOptionalPropertyTypes": true,
"verbatimModuleSyntax": true
```

## Изменённые файлы

Изменены workflow, правила Dependabot, базовый конфиг TypeScript, инструкция CI, журнал изменений и этот отчёт. Новых зависимостей проекта нет.

Снимок ветки на commit `2e86214`, до финального обновления этого отчёта:

```text
git log --oneline main..HEAD
2e86214 docs: preserve AGENTS checklist numbering in report
445b2bf chore(ci): clean up pnpm setup and TS options
8468d67 docs: report stage 0.4 CI
5223670 chore(ci): update GitHub Actions majors
3e960c3 fix(ci): pin current Android setup action
b148c17 ci: add GitHub Actions validation

git diff --stat main
 .github/dependabot.yml           |  25 ++++++++
 .github/pull_request_template.md |  25 ++++++++
 .github/workflows/ci.yml         | 127 +++++++++++++++++++++++++++++++++++++++
 CHANGELOG.md                     |   6 ++
 docs/ci.md                       |  53 ++++++++++++++++
 docs/stages/0/report-0.4.md      | 105 ++++++++++++++++++++++++++++++++
 docs/stages/0/report-0.5.md      |  99 ++++++++++++++++++++++++++++++
 tsconfig.base.json               |   1 +
 8 files changed, 441 insertions(+)
```

## Как проверить

Проверки TypeScript из корня:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check
pnpm test
pnpm build
```

Android-команды из корня:

```sh
cd apps/android
./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest \
  :app:lintRustoreDebug :app:lintGooglePlayDebug
cd ../..
apps/android/scripts/check-no-google-in-rustore.sh
```

## Результаты проверок

- `pnpm typecheck` — успешно; все четыре TypeScript-проекта проверены.
- `pnpm lint` — успешно.
- `pnpm format:check` — успешно, все файлы отформатированы.
- `pnpm tokens:check` — успешно: `Generated tokens match tokens.json.`
- `pnpm test` — успешно: 4 test-файла, 12 тестов.
- `pnpm build` — успешно для всех четырёх TypeScript-проектов.
- Android сборка, unit-тесты и lint обоих flavors — `BUILD SUCCESSFUL`; запуск с `ANDROID_HOME` и `ANDROID_SDK_ROOT`, указывающими на `$HOME/Android/Sdk`.
- `apps/android/scripts/check-no-google-in-rustore.sh` — успешно: `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- `git diff --check` — успешно.
- GitHub Actions run `50451863907`: `ts` — pass (23 с), `android` — pass (3 мин 15 с), `ci-ok` — pass (4 с).
- В логах `ts` нет упоминаний Corepack; `pnpm/action-setup` использовал версию `pnpm 12.29.0` из `packageManager`.

## Отклонения и принятые решения

PR #3 был направлен из `stage-0/0.5-ci-cleanup` в ветку `stage-0/0.4-ci`, смержен в неё, после чего PR #1 был смержен в `main`. Для ветки `main` включена protection rule:

- прямые пуши и обход администратором запрещены;
- обязательная проверка — `ci-ok`;
- линейная история обязательна;
- force-push и удаление ветки запрещены.

## Не сделано

Нет. `AGENTS.md` не изменялся, поскольку требуемый пункт 6 и нумерация до 8 уже присутствуют.

## Новые зависимости

Не добавлялись.

## Вопросы и риски

У `pnpm/action-setup` в логах есть предупреждение о переводе action с Node.js 20 на Node.js 24 раннерами GitHub; job успешно завершился. Открытых вопросов нет.
