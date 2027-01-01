# @chernovik/editor

Редактор CodeMirror 6 работает непосредственно с `Y.Text` и использует
Markdown-парсер и семантические диапазоны из `@chernovik/core/markdown`.
Исходный Markdown остаётся источником правды: Live Preview скрывает маркеры
декорациями CodeMirror, не меняя текст, undo или копирование; теги и wiki-ссылки
оформляются `Decoration.mark`, без заменяющих текст виджетов.

## Подключение

Сборка `pnpm --filter @chernovik/editor build` создаёт
`dist/editor.iife.js`, `dist/editor.css`, `dist/index.d.ts` и `dist/size.json`.
Скрипт регистрирует глобальный объект `ChernovikEditor`; CSS включает
сгенерированные токены `@chernovik/tokens`. До загрузки IIFE приложение должно
установить `globalThis.Y` в namespace того же экземпляра Yjs, который создал
передаваемый редактору `Y.Text`. Это необходимо для совместимости Yjs UndoManager
и относительных позиций при взаимодействии с core.

```html
<link rel="stylesheet" href="./editor.css" />
```

```ts
import * as Y from 'yjs';

globalThis.Y = Y;
// Load editor.iife.js as a classic script after assigning globalThis.Y.
const editor = ChernovikEditor.createEditor(container, {
  ytext: noteDoc.getText('content'),
  theme: 'light',
  lang: 'ru',
});
```

`EditorOptions` принимает `ytext`, тему, `onChange`, `onSelectionChange`,
`readOnly`, `livePreview`, `lang`, `titlePlaceholder` и `cspNonce`. По умолчанию
язык — `ru`, а `livePreview` включён. Первая непустая строка плоской
Markdown-проекции форматируется как заголовок заметки; `titlePlaceholder`
задаёт подсказку для пустого документа. Enter, Backspace и ввод остаются
обычными операциями над исходным Markdown. `setLivePreview(false)` показывает
исходные Markdown-маркеры; `setLivePreview(true)` возвращает форматированный
вид. Текст из событий изменения не передаётся: `ChangeEvent` содержит только
`docChanged`.
`setSelection`, `getSelection` и `scrollToPosition` используют UTF-16 offsets,
как и `Y.Text` и API ядра.

`setTagSuggestions(tags)` заменяет список подсказок редактора; каждый элемент
содержит полное имя тега и число заметок. Редактор не запрашивает дерево тегов
самостоятельно. Совпадения выбираются по префиксу любого сегмента пути,
регистр и диакритика не учитываются, кроме различия `ё`/`е`; список ограничен
восемью результатами. `onTagActivate` вызывается только по `Ctrl`/`Cmd`-клику и
получает имя без `#`. Обычный клик ставит каретку. Тег остаётся текстом
Markdown: его чип создаётся mark-декорацией, поэтому копируется исходная
разметка.

`setTheme('light' | 'dark')` меняет тему без пересоздания редактора. Цвета,
типографика, отступы и радиусы задаются токенами. Атрибут
`data-chernovik-theme` ограничивает тему экземпляром редактора, не меняя тему
всего документа.

## Playground и e2e

Playground создаёт документ через `createNoteDoc` из core, выставляет общий
Yjs runtime как `globalThis.Y` и после этого загружает собранный IIFE. Vite
dev-server разрешает только локальный HMR WebSocket; `preview` отдаёт статическую
сборку с `connect-src 'none'`.

```sh
pnpm --filter @chernovik/editor playground:dev
pnpm --filter @chernovik/editor playground:build
pnpm --filter @chernovik/editor playground:preview
pnpm --filter @chernovik/editor e2e
```

Chromium-проверки охватывают все `CommandName`, ввод кириллицы и emoji, IME
через CDP, выделение мышью и клавиатурой, локальный undo/redo при удалённом
обновлении, Live Preview, семантические декорации, CSP, темы и заметку на
20 000 символов.
Для производительности измеряется медиана задержки 200 вводимых символов;
порог — 50 мс.

## Команды

Команды форматирования применяются к выделенному тексту или текущей строке,
в зависимости от команды. Команды-обёртки переключают разметку: повторное
применение к тому же выделению снимает её. Если обёртка вызвана без выделения,
пара маркеров вставляется вокруг курсора.

| Команда         | До → после                                                          |
| --------------- | ------------------------------------------------------------------- |
| `bold`          | `текст` → `**текст**` → `текст`                                     |
| `italic`        | `текст` → `*текст*` → `текст`                                       |
| `strikethrough` | `текст` → `~~текст~~` → `текст`                                     |
| `inlineCode`    | `текст` → `` `текст` `` → `текст`                                   |
| `heading1`      | `Раздел` → `# Раздел`; повторное применение снимает H1              |
| `heading2`      | `Раздел` → `## Раздел`; повторное применение снимает H2             |
| `heading3`      | `Раздел` → `### Раздел`; повторное применение снимает H3            |
| `bulletList`    | `задача` → `- задача`; повторное применение снимает маркер          |
| `orderedList`   | `задача` → `1. задача`; несколько строк нумеруются подряд           |
| `checklist`     | `задача` → `- [ ] задача`; повторное применение снимает маркер      |
| `quote`         | `строка` → `> строка`; повторное применение снимает маркер          |
| `codeBlock`     | `код` → строка с \`\`\`, строка `код`, закрывающая строка с \`\`\`  |
| `link`          | `Черновик` → `[Черновик](url)`; повторное применение снимает ссылку |
| `undo`          | Отменяет последнее локальное изменение в `Y.Text`                   |
| `redo`          | Повторяет локальное изменение, отменённое командой `undo`           |
| `indent`        | Добавляет два пробела перед каждой затронутой строкой               |
| `outdent`       | Убирает до двух пробелов или один таб в начале каждой строки        |

Пустой `link` создаёт `[текст](url)` и выделяет подпись; `url` нужно заменить
адресом. `codeBlock` без выделения оборачивает текущую строку.
`Enter` продолжает Markdown-списки, цитаты и чек-листы; `Tab` и `Shift+Tab`
меняют отступ в строках списка. UndoManager отслеживает origin локальной
связки y-codemirror, поэтому удалённые обновления не отменяются локальной
историей. Для клавиатуры доступны `Ctrl/Cmd+Z`, `Shift+Ctrl/Cmd+Z` и `Ctrl+Y`.

Редактор задаёт для редактируемой области `autocapitalize="sentences"`,
`autocorrect="on"`, `spellcheck="true"`, `enterkeyhint="enter"` и `lang`.
Автозакрытие Markdown-пар не добавлено: используемая поддержка Markdown не
предоставляет требуемое поведение для `` ` `` и `**`.

## Content Security Policy

Бандл не использует `eval`, `new Function`, удалённые шрифты или сетевые API.
Vite извлекает CSS в отдельный файл. CodeMirror создаёт style elements для
своих таблиц стилей и динамически задаёт inline-стили для курсора,
виртуализации и измерения прокрутки. Поэтому для строгой политики передавайте
nonce каждого ответа через `cspNonce` и разрешайте inline style attributes,
не ослабляя `script-src`:

```text
default-src 'none'; script-src 'self'; style-src 'self' 'nonce-{nonce}';
style-src-attr 'unsafe-inline'
```

Передавайте в `cspNonce` значение без префикса `nonce-`. Nonce разрешает style
elements CodeMirror; `style-src-attr` нужен только для
его динамического позиционирования. Никаких внешних origin редактору не
требуется.
