# ADR-0006: Автономный бандл и API редактора

## Контекст

`packages/editor` должен работать в Electron и Android WebView, изменять
Markdown только через `Y.Text` и использовать тот же парсер тегов и wiki-ссылок,
что и `core`. В pnpm 12 overrides задаются в `pnpm-workspace.yaml`: поле
`pnpm.overrides` в `package.json` этой версии менеджера не применяется. Платформам нужен один браузерный файл без Node API и внешних
запросов; подключение корневого entrypoint ядра для Markdown при этом не должно
включать SQLite и `NoteStore`.

## Решение

Собираем `src/bundle.ts` в один minified IIFE `dist/editor.iife.js` с глобальным
`ChernovikEditor`, отдельный `dist/editor.css`, декларации типов и
`dist/size.json` с несжатым и gzip-размерами. Vite используется только для
бандла; TypeScript проверяет и выпускает типы. Ядро экспортирует отдельный
`@chernovik/core/markdown`, который предоставляет существующие parser
extensions, `markdownParser`, `isProtected`, `extractMetadata` и тип `YText`.
Редактор добавляет к этому же парсеру только CodeMirror language data.

Публичный API `createEditor(parent, options)` принимает `Y.Text` и отдаёт
`EditorHandle`; события не содержат текст заметки. Все редактирования проходят
через y-codemirror. Для undo используется `Y.UndoManager` с пустым начальным
`trackedOrigins`; плагин y-codemirror добавляет origin локальной синхронизации,
а удалённые обновления не попадают в локальную историю. `yjs`, `@lezer/common`
и `@lezer/markdown` закреплены pnpm overrides на версиях `core`.

Стиль редактора использует CSS-переменные `@chernovik/tokens`; токеновый CSS
поддерживает локальные атрибуты `data-chernovik-theme` для независимой темы
редактора. Vite извлекает стили в CSS, а `cspNonce` передаётся CodeMirror для
его генерируемых style elements. Для runtime inline style attributes,
используемых позиционированием курсора и виртуализацией CM6, CSP должна
разрешить `style-src-attr 'unsafe-inline'`; `script-src` остаётся `'self'`.

## Последствия

Обе платформы используют одинаковый browser bundle и Markdown-грамматику;
собранный файл не требует загрузки зависимостей из сети. Переопределения pnpm
гарантируют по одной версии Yjs и Lezer в workspace. Размер файла измеряется
воспроизводимым build-скриптом. Ограничения: потребитель должен загрузить CSS
рядом с IIFE и передать response nonce для CM6; динамические inline-стили
нельзя полностью исключить в CodeMirror. Тестовая страница и Chromium e2e
остаются отдельной задачей 2.2.

## Статус

Принято.
