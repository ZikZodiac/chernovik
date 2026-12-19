# @chernovik/core

## Markdown

Для редактора доступны `markdownParser`, расширения `tagExtension` (TagExtension) и `wikiLinkExtension` (WikiLinkExtension), функция `isProtected(node)` и имена узлов: `TAG_NODE_NAME`, `TAG_MARK_NODE_NAME`, `WIKI_LINK_NODE_NAME`, `WIKI_LINK_MARK_NODE_NAME`, `WIKI_LINK_TARGET_NODE_NAME`, `INVALID_WIKI_LINK_NODE_NAME`. `InvalidWikiLink` остаётся видимым исходным текстом и не считается ссылкой.

Редактор обязан подключать те же `tagExtension` и `wikiLinkExtension`, что и `markdownParser` ядра: только так дерево Lezer, границы защищённых узлов и распознавание тегов и wiki-ссылок будут совпадать с результатами `extractMetadata`.
