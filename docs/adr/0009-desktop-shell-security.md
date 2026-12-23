# ADR-0009: Безопасность каркаса Desktop

## Контекст

Каркас Electron должен запускать изолированный renderer, не раскрывать Node.js API и не допускать переходов, запросов или IPC-вызовов из недоверенного источника. Окно и тема должны сохранять состояние локально без добавления сетевых сервисов.

## Решение

Использовать Electron `45.8.2` — актуальную стабильную версию на дату решения — и `electron-vite` `6.0.0` для общих Vite-конфигураций main, preload и renderer. В production renderer открывается только как `app://bundle/index.html`; схема регистрируется до `ready` с `standard` и `secure`, а обработчик протокола проверяет host и нормализованный путь. В dev renderer доступен только с origin Vite при `NODE_ENV=development`; renderer HMR отключён, потому что React-плагин добавляет inline preamble. Ответы `app://` задают CSP `default-src 'none'; script-src 'self'; style-src 'self' 'nonce-<random>'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'`. На каждый HTML-ответ main создаёт 128-битный криптографический nonce и подставляет его в документ и `style-src`, чтобы CodeMirror мог добавлять локальные style-элементы. Атрибутные стили нужны динамической раскладке редактора; inline-скрипты запрещены, `script-src` остаётся только `'self'` и не включает `'unsafe-eval'`. Renderer и sandboxed preload до загрузки схем настраивают Zod в режиме `jitless`: его JIT-проба `new Function` иначе порождает CSP-нарушение даже при успешном fallback. `session.webRequest` отменяет запросы не к разрешённому origin; все новые окна и навигация за пределы origin блокируются, разрешения отклоняются.

Единственный preload-мост — `contextBridge.exposeInMainWorld('chernovik', api)`. Каналы `app:getInfo`, `theme:get`, `theme:set` и `window:getState`, а также событие `theme:changed` описаны zod-схемами в `src/shared/ipc.ts`. Renderer/preload проверяют запросы и ответы, main повторно проверяет вход/выход и удостоверяется, что `senderFrame` — главный frame собственного origin. Нарушение контракта возвращает `{ ok: false, error: { code, message } }`; исключения не пересекают IPC. При расширении добавлять канал можно только вместе с request/response-схемами, типизированным методом моста, проверкой main, пользовательским/внутренним тестом и обновлением этого ADR; `ipcRenderer` не экспортировать.

Начальная эффективная тема и предпочтение передаются preload через проверяемые `additionalArguments`, чтобы он выставил `data-theme` до загрузки renderer и CSS; синхронный IPC не используется. Неизвестное или отсутствующее значение предпочтения становится `system`; при неизвестной эффективной теме используется валидная системная тема. В DOM попадают только `light` или `dark`, никогда непроверенная строка аргумента. Предпочтение хранится в `settings.json`, окно — в `window-state.json`; оба файла записываются через временный файл и переименование. При повреждении настроек исходный файл сохраняется как `settings.json.bak`, затем применяются значения по умолчанию. Состояние окна ограничивается `workArea` сохранённого монитора, а при его отключении сбрасывается на основной экран.

Linux CI устанавливает Electron через `install-electron`, затем назначает `chrome-sandbox` владельца `root:root` и режим `4755`, чтобы Chromium мог использовать штатный setuid sandbox на runner. `--no-sandbox` не передаётся; e2e отдельно проверяет `sandbox: true` в фактических `webPreferences` окна. Electron `45.8.2` включает Node `24.24.0`; Electron поставляет `@types/node@24.19.5`, и эта версия закреплена только в desktop. E2E проверяет major `24`, а Dependabot игнорирует только major-обновления типов.

## Последствия

Renderer не получает `ipcRenderer`, Node.js API, разрешения или внешний сетевой доступ; ошибочные сообщения и URL не становятся командами main. Custom protocol устраняет production-зависимость от `file://`, но требует явного безопасного разрешения каждого ресурса и корректного MIME-типа. `electron-vite` встраивает zod в sandboxed preload; `@types/node` нужен только main/preload и тестам, а Renderer проверяется отдельным tsconfig с `types: []`. Для рендеринга динамических CodeMirror-стилей CSP использует отдельный nonce и разрешает style-атрибуты, но не ослабляет исполнение скриптов. Установка desktop запускает Electron `install-electron` для загрузки проверенного upstream-бинарника; в runtime приложение не обращается к сети.

## Статус

Принято.
