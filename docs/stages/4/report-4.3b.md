# Отчёт: 4.3b — интеграция Desktop-редактора CodeMirror/Yjs

## Итог

Статус: **частично**. Полный Desktop E2E и проверки сохранения прошли; редактор
открывает заметки из 10 000 записей и восстанавливает изменения после
принудительного завершения процесса. Несколько P95 превышают целевые значения,
хотя остаются ниже жёстких лимитов; необходима отдельная оптимизация.

## Что сделано

- 4.3b — правая панель подключена к CodeMirror/Yjs через существующие
  `notes:open` и `notes:appendUpdate`; локальные обновления сохраняются
  последовательно с повторами и явным состоянием ошибки.
- Создание и переключение заметок, смена темы, клавиатурный фокус и состояние
  read-only для корзины работают; восстановление возвращает редактирование без
  повторной загрузки заметки.
- Перед закрытием приложения выполняется flush. Интеграционный E2E проверяет
  сохранность данных после 50 принудительных завершений процесса.
- Редактор и CSS поставляются локально. CSP сохраняет строгий `script-src`;
  CSP nonce применяется к динамическим стилям, внешние запросы проверяются.
- Добавлены токен `editor-content-max-width`, тесты, ADR-0020 и обновления
  связанных ADR, плана и CHANGELOG. Сняты новые [светлые](./screens/4.3b-note-light.png)
  и [тёмные](./screens/4.3b-note-dark.png) скриншоты.

## Изменённые файлы

Основные группы: Desktop renderer, IPC/preload/main и сборка; unit/E2E-тесты;
общий редактор и generated tokens; ADR и план; скриншоты текущего UI.

На ревизии `bc55ab8` вывод `git --no-pager log --oneline origin/main..HEAD`:

```text
bc55ab8 fix(desktop): exclude token tooling from production package
7534417 docs(stage-4): report 4.3b editor integration
9565ce8 feat(desktop): integrate CodeMirror editor with Yjs
```

`git --no-pager diff --stat origin/main...HEAD` показал 89 файлов,
2160 вставок и 114 удалений.

## Как проверить

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm tokens:check
pnpm tokens:lint
pnpm contrast:check
pnpm --filter @chernovik/editor e2e
pnpm --filter @chernovik/desktop e2e
pnpm --filter @chernovik/desktop package:dir
(cd apps/desktop && PACKAGED_APP_EXECUTABLE=release/linux-unpacked/chernovik pnpm run package:smoke)
(cd apps/android && ./gradlew \
  :app:assembleRustoreDebug \
  :app:assembleGooglePlayDebug \
  :app:testRustoreDebugUnitTest \
  :app:testGooglePlayDebugUnitTest)
apps/android/scripts/check-no-google-in-rustore.sh
git diff --check
```

## Результаты проверок

- `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm lint`,
  `pnpm format:check` и `pnpm build` — успешно.
- `pnpm test` — успешно: 566 тестов (core 280, tokens 23, editor 131,
  editor-host 4, desktop 128).
- `pnpm tokens:check` и `pnpm tokens:lint` — успешно; generated tokens совпадают
  с `tokens.json`, нарушений token-only styling нет.
- `pnpm contrast:check` — успешно: 176 пар, 13 ранее известных исключений,
  новых исключений нет.
- `pnpm --filter @chernovik/editor e2e` — успешно, 10/10.
- `pnpm --filter @chernovik/desktop e2e` — успешно, 23/23. Список из 10 000
  заметок: P95 первого отображения 42,4 ms (цель 150 ms), закрепления
  116,3 ms (цель 200 ms). Навигация: первый рендер 118,3 ms (цель 200 ms),
  раскрытие ветки P95 17,8 ms (цель 50 ms).
- `pnpm --filter @chernovik/desktop package:dir` и Linux `package:smoke` —
  успешно. Пакет открыл окно «Черновик», создал файлы настроек/БД и заблокировал
  `ELECTRON_RUN_AS_NODE` и Node inspector. Локальный `xvfb-run` отсутствует;
  smoke запущен напрямую на доступном дисплее.
- `pnpm --filter @chernovik/desktop build` после переноса токенов в
  `devDependencies` — успешно.
- Замеры с 10 000 заметками: общий поиск P95 132,1 ms (цель 100 ms,
  жёсткий лимит 200 ms); максимальный IPC во время backfill 113,5 ms
  (цель 100 ms, лимит 200 ms). Для заметки длиной 130 000 символов: открытие
  P95 236,68 ms (цель 200 ms, лимит 400 ms), ввод P95 77,19 ms
  (цель 50 ms, лимит 100 ms). Все E2E-пороги пройдены, целевые значения
  производительности для этих показателей не достигнуты.
- Сборка двух Android flavors и их unit-тесты — успешно;
  `apps/android/scripts/check-no-google-in-rustore.sh` завершился с кодом 0.
- `git diff --check` — успешно.
- GitHub Actions run `51340722836` — все проверки прошли:
  `android`, `ci-ok`, `desktop-e2e`, `editor-e2e`, `package-linux`,
  `package-windows`, `schema-compat-3.27`, `ts`.
- Первый полный Desktop E2E выявил устаревший селектор редактора в тесте
  раскладки и отсутствие flush-обработчика на странице каталога компонентов.
  Селектор обновлён, обработчик перенесён в корневой компонент; последующий
  полный прогон прошёл 23/23.
- Первый GitHub Actions run `51339252870` выявил попадание
  `@chernovik/tokens` в production `app.asar` через зависимости общего
  редактора. Токены перемещены в его `devDependencies`; локальный package smoke
  и повторный CI прошли.
- PR [#37](https://github.com/ZikZodiac/chernovik/pull/37) открыт; CI run
  `51340722836` прошёл все проверки.

## Отклонения и принятые решения

- Для безопасного закрытия добавлено узкое событие `notes:flush-request`;
  контракт описан в ADR-0014. Сохранение содержимого по-прежнему использует
  существующий IPC `notes:appendUpdate`.
- `@chernovik/tokens` оставлен build-time зависимостью общего редактора, чтобы
  токеновый инструментарий не попадал в production-пакеты Desktop.
- Общий CSS редактора использует семантический `bg-editor`; проверка темы
  playground обновлена в соответствии с этой поверхностью.
- Статус оставлен частичным из-за P95 выше целевых значений, несмотря на
  успешные тесты и соблюдение жёстких лимитов.

## Не сделано

- Не оптимизированы превышающие целевые P95 поиска, backfill и длинной заметки.

## Новые зависимости

- Новых внешних библиотек не добавлено.
- `@chernovik/editor` `workspace:*` (внутренний пакет `0.0.0`) — подключение
  уже существующего общего CodeMirror-редактора.
- `yjs` `13.6.27`, MIT — прямой runtime-зависимый пакет Desktop для Yjs-документа
  и updates; версия уже использовалась общим редактором.
- `@chernovik/tokens` `workspace:*` — build-time зависимость общего редактора;
  перемещена из runtime-зависимостей, чтобы не включать инструментарий в пакет.

## Вопросы и риски

- Нужна отдельная задача на снижение P95 до целевых значений для общего поиска,
  backfill IPC и открытия/ввода в заметке 130 000 символов.
