# Отчёт: 2.1–2.2 — редактор v0 и Chromium e2e

## Итог

Статус: **готово** — реализация выполнена, локальные проверки и все обязательные
GitHub CI checks PR #16 прошли. PR открыт в `main` и не слит.

## Что сделано

- **2.1 — редактор:** CodeMirror 6 работает с `Y.Text`, использует Markdown-
  парсер из core, локальную историю, команды форматирования, токены и
  CSP nonce. Сборка выпускает IIFE, CSS, типы и сведения о размере.
- **2.2 — playground:** добавлена Vite dev-страница и production preview для
  e2e. Панель содержит все 17 `CommandName`, переключатель темы, вставку
  заданного числа символов, счётчики тегов и wiki-ссылок.
- **2.2 — Chromium e2e:** 8 сценариев проверяют кириллицу/emoji, IME через
  CDP `Input.imeSetComposition`, выделение мышью и клавиатурой, все команды,
  undo/redo при удалённом Yjs обновлении, подсветку тегов и ссылок вне code/URL,
  20 000 символов, темы, nonce CSP и отсутствие внешних запросов.
- **2.2 — CI:** job `editor-e2e` устанавливает Chromium Playwright, кэширует
  браузер, загружает трассы/скриншоты при сбое и включён в `needs` job `ci-ok`.
- Исправлено переключение темы: цвета редактора теперь полностью выбираются
  scoped token CSS, без конфликтующего CodeMirror dark theme extension.

## Изменённые файлы

Изменения затрагивают `packages/editor` (playground, конфигурация Playwright,
e2e, типы и runtime), `.github/workflows/ci.yml`, `pnpm-lock.yaml`, README,
ADR-0006, CHANGELOG и этот отчёт.

## Как проверить

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm -r run format:check
pnpm test
pnpm build
pnpm tokens:check
pnpm --filter @chernovik/editor playground:dev
pnpm --filter @chernovik/editor e2e
bash scripts/schema-compat-3.27.sh
apps/android/scripts/check-no-google-in-rustore.sh
```

Для локальной Android сборки CI использует:

```sh
cd apps/android && ./gradlew :app:assembleRustoreDebug :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest :app:testGooglePlayDebugUnitTest \
  :app:lintRustoreDebug :app:lintGooglePlayDebug
```

## Результаты проверок

- `pnpm install --frozen-lockfile` — успешно; lockfile актуален.
- `pnpm typecheck` — успешно для всех workspace-пакетов, включая playground.
- `pnpm lint` — успешно.
- `pnpm -r run format:check` и отдельный Prettier check изменённых документов —
  успешно. Полный `pnpm format:check` локально остановился только на
  незакоммиченном пользовательском `Chernovik-prompt-2.1-2.2.md`; файл не
  добавлялся и не форматировался.
- `pnpm test` — успешно: core 268, editor 128, tokens 9, desktop 1 тест.
- `pnpm build` — успешно; IIFE 342.51 kB, gzip 111.50 kB.
- `pnpm tokens:check` — успешно: сгенерированные токены совпадают с исходными.
- `pnpm --filter @chernovik/editor e2e` — **8/8 прошли**. На заметке 20 000
  символов для 200 последовательных вводов медиана — **17.7 ms**, максимум —
  **30.45 ms**; порог падения медианы — 50 ms.
- `pnpm --filter @chernovik/editor playground:dev` — Vite готов на
  `127.0.0.1:4173`; Chromium smoke check получил HTTP 200 и не обнаружил ошибок
  консоли/CSP.
- `bash scripts/schema-compat-3.27.sh` — успешно; SQLite 3.27.0 проходит, а
  SQLite 3.26.0 ожидаемо отклоняет `remove_diacritics=2`.
- `apps/android/scripts/check-no-google-in-rustore.sh` — успешно; Google
  dependencies не найдены в RuStore runtime classpath.
- Android Gradle build/tests/lint локально не стартовали: Android SDK не
  настроен (`SDK location not found`, нет `ANDROID_HOME` и `apps/android/local.properties`).
- PR: [#16](https://github.com/ZikZodiac/chernovik/pull/16), база `main`.
- GitHub Actions run [50648894637](https://github.com/ZikZodiac/chernovik/actions/runs/50648894637) —
  все обязательные checks успешно завершились: `ts` (38 s), `android` (1m 24s),
  `schema-compat-3.27` (1m 48s), `editor-e2e` (52 s), `ci-ok` (4 s).
  Актуальные статусы: [PR checks](https://github.com/ZikZodiac/chernovik/pull/16/checks).

## Отклонения и принятые решения

- `yjs` externalized из IIFE как `globalThis.Y`. Приложение выставляет тот же
  Yjs namespace, которым создан переданный из core `Y.Text`, до загрузки IIFE.
  Проверка IIFE выявила, что две runtime-копии ломают undo и относительные
  позиции; исправление описано в ADR-0006. Сетевые зависимости не добавляются.
- На локальной машине не удалось выполнить Android проверки из-за отсутствия
  Android SDK; для них добавлен обязательный CI job `android`.
- Полный локальный формат-чек не менялся ради пользовательского промпта;
  соответствующие tracked файлы проверены пакетными и точечными командами.

## Не сделано

Нет. Android Gradle build/tests/lint не запускались локально из-за отсутствия
SDK; обязательный GitHub CI check `android` прошёл.

## Новые зависимости

| Пакет              | Версия | Лицензия   | Зачем                                       |
| ------------------ | ------ | ---------- | ------------------------------------------- |
| `@playwright/test` | 1.66.1 | Apache-2.0 | Chromium e2e и управление трассами браузера |

## Вопросы и риски

Нет блокирующих вопросов. PR #16 остаётся открытым, не слитым.

## Git

Ветка: `stage-2/2.1-editor-v0`. Коммиты реализации до отдельного коммита отчёта:

```text
1d20d3b test(editor): add Chromium e2e playground
12080b3 docs(editor): report stage 2.1 implementation
e7a6ca0 feat(editor): add Yjs-backed Markdown editor
```

`git diff --stat origin/main` после замены отчёта:

```text
38 files changed, 3106 insertions(+), 15 deletions(-)
```
