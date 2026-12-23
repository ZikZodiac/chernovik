# ADR-0006: Автономный бандл и API редактора

## Контекст

`packages/editor` должен работать в Electron и Android WebView, изменять
Markdown только через `Y.Text` и использовать тот же парсер тегов и wiki-ссылок,
что и `core`. В pnpm 12 overrides задаются в `pnpm-workspace.yaml`: поле
`pnpm.overrides` в `package.json` этой версии менеджера не применяется.
Платформам нужен один браузерный файл без Node API и внешних запросов;
подключение корневого entrypoint ядра для Markdown при этом не должно включать
SQLite и `NoteStore`.

## Решение

Собираем `src/bundle.ts` в minified IIFE `dist/editor.iife.js` с глобальным
`ChernovikEditor`, отдельный `dist/editor.css`, декларации типов и
`dist/size.json` с несжатым и gzip-размерами. Vite используется только для
бандла; TypeScript проверяет и выпускает типы. Ядро экспортирует отдельный
`@chernovik/core/markdown`, который предоставляет существующие parser
extensions, `markdownParser`, `isProtected`, `extractMetadata` и тип `YText`.
Редактор добавляет к этому же парсеру только CodeMirror language data.

Публичный API `createEditor(parent, options)` принимает `Y.Text` и отдаёт
`EditorHandle`; события не содержат текст заметки. Все редактирования проходят
через y-codemirror. `options.readOnly` задаёт начальный режим, а
`EditorHandle.setReadOnly()` переключает его через CodeMirror `Compartment`,
не пересоздавая документ или view. Для undo используется `Y.UndoManager` с
пустым начальным `trackedOrigins`; плагин y-codemirror добавляет origin
локальной синхронизации, а удалённые обновления не попадают в локальную
историю. `yjs`, `@lezer/common` и `@lezer/markdown` закреплены pnpm overrides
на версиях `core`.

Аддитивный `EditorHandle.setSearchHighlights(terms)` отображает совпадения
только в видимых диапазонах; декорации не меняют документ и undo. Стиль
подсветки берётся из токенов. Android host может не вызывать этот метод.

`yjs` externalized из IIFE как глобальный `Y`: приложение выставляет namespace
того же Yjs runtime, которым создан переданный `Y.Text`, до загрузки бандла. Это
необходимо, чтобы UndoManager и относительные позиции работали на документах
core без второй несовместимой копии Yjs.
В Android IIFE должны присутствовать функции создания, разрешения,
сериализации и сравнения относительных позиций, используемые
`y-codemirror.next`; их экспорт проверяется в `editor-host`.

Стиль редактора использует CSS-переменные `@chernovik/tokens`; токеновый CSS
поддерживает локальные атрибуты `data-chernovik-theme` для независимой темы
редактора. Vite извлекает стили в CSS, а `cspNonce` передаётся CodeMirror для
его генерируемых style elements. Для runtime inline style attributes,
используемых позиционированием курсора и виртуализацией CM6, CSP должна
разрешить `style-src-attr 'unsafe-inline'`; `script-src` остаётся `'self'`.

## Последствия

Обе платформы используют одинаковый browser bundle и Markdown-грамматику;
собранный файл не требует загрузки зависимостей из сети. Приложение обязано
передать IIFE тот же namespace Yjs, которым создан `Y.Text`, через `globalThis.Y`
до загрузки скрипта. Это предотвращает несовместимость двух runtime-копий в
UndoManager и относительных позициях. Переопределения pnpm гарантируют по одной
версии Yjs и Lezer в workspace. Размер файла измеряется воспроизводимым
build-скриптом. Ограничения: потребитель должен загрузить CSS рядом с IIFE,
передать response nonce для CM6 и разрешить динамические inline style
attributes; динамические inline-стили нельзя полностью исключить в CodeMirror.
Playground и Chromium e2e для собранного IIFE используют общий runtime Yjs и
проверяют, что страница не обращается к внешним origin. Встроенный host обязан
ограничивать размеры `html`, `body` и контейнера редактора; CSS-класс редактора
задаётся через `EditorView.editorAttributes`, чтобы сохраняться при фокусе.

## Статус

Принято.
