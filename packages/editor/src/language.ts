import {
  HighlightStyle,
  Language,
  defineLanguageFacet,
  languageDataProp,
  syntaxHighlighting,
} from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { markdownParser } from '@chernovik/core/markdown';

const markdownLanguageData = defineLanguageFacet();
const editorMarkdownParser = markdownParser.configure({
  props: [languageDataProp.add({ Document: markdownLanguageData })],
});

export const markdownLanguage = new Language(
  markdownLanguageData,
  editorMarkdownParser,
  [],
  'markdown',
);

export const markdownHighlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.heading1, class: 'cm-chernovik-heading1' },
    { tag: tags.heading2, class: 'cm-chernovik-heading2' },
    { tag: tags.heading3, class: 'cm-chernovik-heading3' },
    { tag: tags.heading4, class: 'cm-chernovik-heading4' },
    { tag: tags.heading5, class: 'cm-chernovik-heading5-6' },
    { tag: tags.heading6, class: 'cm-chernovik-heading5-6' },
    { tag: tags.strong, class: 'cm-chernovik-strong' },
    { tag: tags.emphasis, class: 'cm-chernovik-emphasis' },
    { tag: tags.strikethrough, class: 'cm-chernovik-strikethrough' },
    { tag: tags.monospace, class: 'cm-chernovik-monospace' },
    { tag: tags.quote, class: 'cm-chernovik-quote' },
    { tag: tags.list, class: 'cm-chernovik-list' },
    { tag: tags.link, class: 'cm-chernovik-link' },
    { tag: tags.url, class: 'cm-chernovik-url' },
    { tag: tags.meta, class: 'cm-chernovik-meta' },
    { tag: tags.separator, class: 'cm-chernovik-separator' },
  ]),
);
