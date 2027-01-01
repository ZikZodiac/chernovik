import * as Y from 'yjs';
import { createNoteDoc, NOTE_CONTENT_TYPE } from '@chernovik/core';
import type { CommandName } from '../../src/types.js';
import '../playground.css';

const CSP_NONCE = 'chernovik-e2e-nonce';
const COMMAND_NAMES: readonly CommandName[] = [
  'bold',
  'italic',
  'strikethrough',
  'inlineCode',
  'heading1',
  'heading2',
  'heading3',
  'bulletList',
  'orderedList',
  'checklist',
  'toggleTask',
  'quote',
  'codeBlock',
  'link',
  'undo',
  'redo',
  'indent',
  'outdent',
];
const commandNameSet = new Set<string>(COMMAND_NAMES);
const initialText = [
  '# Черновик',
  '',
  'Тег #пример и wiki-ссылка [[цель заметки]]',
  '',
  '```md',
  '#скрытый-тег [[скрытая цель]]',
  '```',
  '',
  'URL без тега: https://example.test/#часть',
].join('\n');
let activatedTag: string | null = null;

window.Y = Y;
await loadEditorBundle();

const doc = createNoteDoc('editor-playground', initialText);
const text = doc.getText(NOTE_CONTENT_TYPE);
const editorElement = requireElement('editor', HTMLDivElement);
const commandStatus = requireElement('command-status', HTMLParagraphElement);
const tagCount = requireElement('tag-count', HTMLOutputElement);
const wikiLinkCount = requireElement('wiki-link-count', HTMLOutputElement);
const editor = window.ChernovikEditor.createEditor(editorElement, {
  ytext: text,
  theme: 'light',
  lang: 'ru',
  cspNonce: CSP_NONCE,
  titlePlaceholder: 'Название заметки',
  onTagActivate: (tag) => {
    activatedTag = tag;
  },
});

for (const button of document.querySelectorAll<HTMLButtonElement>(
  '[data-command]',
)) {
  const command = button.dataset.command;
  if (!isCommandName(command)) {
    throw new Error('В панели найдено неизвестное имя команды редактора.');
  }
  button.addEventListener('click', () => {
    const handled = editor.execCommand(command);
    commandStatus.textContent = handled
      ? `Команда «${button.textContent}» выполнена.`
      : `Команда «${button.textContent}» не применена.`;
  });
}

const themeToggle = requireElement('theme-toggle', HTMLButtonElement);
let theme: 'light' | 'dark' = 'light';
themeToggle.addEventListener('click', () => {
  theme = theme === 'light' ? 'dark' : 'light';
  editor.setTheme(theme);
  themeToggle.textContent = `Тема: ${theme === 'light' ? 'светлая' : 'тёмная'}`;
  themeToggle.setAttribute('aria-pressed', String(theme === 'dark'));
});

const insertLength = requireElement('insert-length', HTMLInputElement);
requireElement('insert-length-button', HTMLButtonElement).addEventListener(
  'click',
  () => {
    const length = insertLength.valueAsNumber;
    if (!Number.isSafeInteger(length) || length < 0 || length > 50_000) {
      insertLength.setCustomValidity('Введите число от 0 до 50 000.');
      insertLength.reportValidity();
      return;
    }
    insertLength.setCustomValidity('');
    text.delete(0, text.length);
    if (length > 0) {
      text.insert(0, 'x'.repeat(length));
    }
    editor.setSelection(0);
    editor.focus();
  },
);

function getDecorationCounts(): { tags: number; wikiLinks: number } {
  return {
    tags: editorElement.querySelectorAll('.cm-chernovik-tag').length,
    wikiLinks: editorElement.querySelectorAll('.cm-chernovik-wiki-link').length,
  };
}

function updateDecorationCounts(): void {
  const counts = getDecorationCounts();
  tagCount.textContent = String(counts.tags);
  wikiLinkCount.textContent = String(counts.wikiLinks);
}

let countUpdateScheduled = false;
const observer = new MutationObserver(() => {
  if (countUpdateScheduled) {
    return;
  }
  countUpdateScheduled = true;
  requestAnimationFrame(() => {
    countUpdateScheduled = false;
    updateDecorationCounts();
  });
});
observer.observe(editorElement, {
  childList: true,
  characterData: true,
  subtree: true,
});
updateDecorationCounts();

window.editorPlayground = {
  doc,
  text,
  editor,
  getText: () => text.toString(),
  getDecorationCounts,
  getActivatedTag: () => activatedTag,
  setTagSuggestions(tags) {
    editor.setTagSuggestions(tags);
  },
  setText(value, anchor = 0, head = anchor) {
    text.delete(0, text.length);
    if (value.length > 0) {
      text.insert(0, value);
    }
    editor.setSelection(anchor, head);
  },
  appendRemoteText(value) {
    const remoteDoc = new Y.Doc();
    Y.applyUpdate(remoteDoc, Y.encodeStateAsUpdate(doc));
    const remoteText = remoteDoc.getText(NOTE_CONTENT_TYPE);
    remoteText.insert(remoteText.length, value);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(remoteDoc));
    remoteDoc.destroy();
  },
};

function requireElement<T extends HTMLElement>(
  id: string,
  elementType: { new (): T },
): T {
  const element = document.getElementById(id);
  if (!(element instanceof elementType)) {
    throw new Error(`Не найден элемент #${id}.`);
  }
  return element;
}

function isCommandName(value: string | undefined): value is CommandName {
  return value !== undefined && commandNameSet.has(value);
}

function loadEditorBundle(): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/editor.iife.js';
    script.nonce = CSP_NONCE;
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Не удалось загрузить бандл редактора.'));
    document.head.append(script);
  });
}
