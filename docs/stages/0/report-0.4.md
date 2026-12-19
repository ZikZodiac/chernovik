# Отчёт: 0.4 — CI на GitHub Actions

## Итог

Статус: готово. PR [#1](https://github.com/ZikZodiac/chernovik/pull/1) открыт из `stage-0/0.4-ci`; `ts`, `android` и `ci-ok` прошли в [успешном запуске CI](https://github.com/ZikZodiac/chernovik/actions/runs/50449527863).

## Что сделано

1. Добавлен workflow для `pull_request` и push в `main`, с `permissions: contents: read`, отменой предыдущего запуска того же PR и без фильтрации Android-проверок по путям.
2. Job `ts` использует Node из `.nvmrc`, Corepack/pnpm `12.29.0`, кеш pnpm и выполняет все заданные команды: frozen install, typecheck, lint, format, проверку токенов, тесты и build.
3. Job `android` использует JDK 17, Android SDK 37.2 и кеш Gradle. Он собирает, тестирует и проверяет lint обоих flavors, затем запускает guard RuStore. При падении lint или тестов загружаются их отчёты.
4. Добавлен итоговый `ci-ok`, который падает, если любой из двух job не успешен.
5. Добавлены еженедельные обновления Dependabot для npm, Gradle и GitHub Actions; npm minor/patch сгруппированы.
6. Добавлены шаблон PR, локальная инструкция [docs/ci.md](../ci.md) и запись в `CHANGELOG.md`.

## Изменённые файлы

Вывод `git diff --stat origin/main` для итогового изменения, включая этот отчёт:

```text
 .github/dependabot.yml           |  21 +++++++
 .github/pull_request_template.md |  25 ++++++++
 .github/workflows/ci.yml         | 130 +++++++++++++++++++++++++++++++++++++++
 CHANGELOG.md                     |   1 +
 docs/ci.md                       |  56 +++++++++++++++++
 docs/stages/0/report-0.4.md      | 105 +++++++++++++++++++++++++++++++
 6 files changed, 338 insertions(+)
```

История реализации на тот же момент:

```text
5223670 chore(ci): update GitHub Actions majors
3e960c3 fix(ci): pin current Android setup action
b148c17 ci: add GitHub Actions validation
```

## Как проверить

Из корня:

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm tokens:check
pnpm test
pnpm build
```

Android-команды из `apps/android`, затем guard из корня:

```sh
cd apps/android
./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest \
  :app:lintRustoreDebug :app:lintGooglePlayDebug
cd ../..
apps/android/scripts/check-no-google-in-rustore.sh
```

Для ручных запусков на этой машине потребовалось задать `ANDROID_HOME` и `ANDROID_SDK_ROOT` на `$HOME/Android/Sdk`.

## Результаты проверок

- Все TypeScript-команды прошли локально. `pnpm test`: 4 test-файла, 12 тестов; `pnpm tokens:check`: `Generated tokens match tokens.json.`
- Android-команды прошли локально с указанным SDK: Gradle `BUILD SUCCESSFUL`; guard вывел `No Google dependencies found in rustoreReleaseRuntimeClasspath.`
- `pnpm format:check` и `git diff --check` прошли.
- На GitHub Actions зелёный запуск: [run 50449527863](https://github.com/ZikZodiac/chernovik/actions/runs/50449527863). Job `ts` — 23 с, `android` — 1 мин 46 с, `ci-ok` — 5 с. Оба кеша восстановлены.
- Время на холодном кеше: `ts` — 22 с в [run 50449048512](https://github.com/ZikZodiac/chernovik/actions/runs/50449048512), кеш pnpm отсутствовал; `android` — 2 мин 23 с в [run 50449221426](https://github.com/ZikZodiac/chernovik/actions/runs/50449221426), Gradle-кеш отсутствовал. В первом запуске Android setup ещё был с ошибочным SHA; исправленный запуск 50449221426 полностью зелёный.
- Временный PR [#2](https://github.com/ZikZodiac/chernovik/pull/2) проверил негативные сценарии; PR закрыт, временная ветка удалена:
  - [run 50449805095](https://github.com/ZikZodiac/chernovik/actions/runs/50449805095): намеренно неверное форматирование сделало `ts` красным на `Check formatting`.
  - [run 50450132527](https://github.com/ZikZodiac/chernovik/actions/runs/50450132527): рассинхронизация `tokens.json` и generated-файлов сделала `ts` красным на проверке токенов.
  - [run 50450488697](https://github.com/ZikZodiac/chernovik/actions/runs/50450488697): после успешной Android-сборки общий Google Play Services dependency вызвал ошибку именно в `Check RuStore has no Google dependencies`. При падении job загрузился артефакт `android-test-and-lint-reports`.
- Временная проверка guard сначала использовала flavor-конфигурацию, не поддержанную текущим Gradle DSL; после замены на общую `implementation` подтверждён целевой отказ guard, сборка перед ним прошла.
- `actionlint` в окружении недоступен (`command -v actionlint` не нашёл исполняемый файл). Формат YAML проверен общим `pnpm format:check`; workflow дополнительно исполнился на GitHub Actions.

## Отклонения и принятые решения

- Первоначально был указан SHA старой версии Android setup action при комментарии о `v4.0.4`; первый Android job завершился на setup SDK. SHA исправлен на `be39fa834029ff78f1a44aa3bb0819b8fc2bd8fd` (`v4.0.4`), после чего Android job прошёл.
- Для всех `actions/*` используются разрешённые major-версии; `android-actions/setup-android` закреплён полным SHA с комментарием версии.
- Настройки GitHub для `main` агентом не менялись.

## Не сделано

- Не настроены branch protection/ruleset и обязательные проверки: это ручное действие владельца репозитория.
- `actionlint` не запускался, так как он недоступен в окружении.

## Новые зависимости

Зависимостей проекта не добавлено. Corepack устанавливается глобально в job, так как он нужен для запуска pnpm, но отсутствует в некоторых установках Node.js.

## Вопросы

Открытых вопросов нет.

## Ручные действия владельца репозитория

Для ветки `main` в настройках GitHub нужно:

1. Включить branch protection rule или ruleset.
2. Запретить прямые пуши, потребовав pull request перед слиянием.
3. Сделать обязательной проверку `ci-ok`.
4. Включить требование линейной истории.
