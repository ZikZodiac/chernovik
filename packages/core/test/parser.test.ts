import { describe, expect, it } from 'vitest';
import {
  isProtected,
  INVALID_WIKI_LINK_NODE_NAME,
  markdownParser,
  TAG_MARK_NODE_NAME,
  TAG_NODE_NAME,
  WIKI_LINK_MARK_NODE_NAME,
  WIKI_LINK_NODE_NAME,
  WIKI_LINK_TARGET_NODE_NAME,
} from '../src/markdown/parser.js';

function collectNodes(input: string) {
  const nodes: {
    name: string;
    from: number;
    to: number;
    protected: boolean;
  }[] = [];
  const tree = markdownParser.parse(input);

  function visit(node: typeof tree.topNode) {
    nodes.push({
      name: node.name,
      from: node.from,
      to: node.to,
      protected: isProtected(node),
    });
    for (
      let child = node.firstChild;
      child !== null;
      child = child.nextSibling
    ) {
      visit(child);
    }
  }

  visit(tree.topNode);
  return nodes;
}

describe('Markdown parser extensions', () => {
  it('creates Tag and WikiLink nodes with UTF-16 source positions', () => {
    const input = '😀 #тег [[  Цель 🐈  ]]';
    const nodes = collectNodes(input);

    expect(
      nodes
        .filter((node) =>
          [
            TAG_NODE_NAME,
            TAG_MARK_NODE_NAME,
            WIKI_LINK_NODE_NAME,
            WIKI_LINK_MARK_NODE_NAME,
            WIKI_LINK_TARGET_NODE_NAME,
          ].includes(node.name),
        )
        .map(({ name, from, to }) => ({ name, from, to })),
    ).toEqual([
      { name: TAG_NODE_NAME, from: 3, to: 7 },
      { name: TAG_MARK_NODE_NAME, from: 3, to: 4 },
      { name: WIKI_LINK_NODE_NAME, from: 8, to: 23 },
      { name: WIKI_LINK_MARK_NODE_NAME, from: 8, to: 10 },
      { name: WIKI_LINK_TARGET_NODE_NAME, from: 10, to: 21 },
      { name: WIKI_LINK_MARK_NODE_NAME, from: 21, to: 23 },
    ]);
  });

  it('recognizes valid tags and rejects invalid candidates as whole tokens', () => {
    const input =
      '#a #123 #тег- #a//b #а' + 'б'.repeat(128) + ' #_тег #-тег #a-/b #тег😀';
    const tags = collectNodes(input)
      .filter((node) => node.name === TAG_NODE_NAME)
      .map((node) => input.slice(node.from, node.to));

    expect(tags).toEqual(['#a', '#_тег', '#-тег', '#a-/b', '#тег']);
  });

  it('uses the documented boundaries and backslash rule', () => {
    const input =
      'word#tag foo_#tag foo-#tag https://x/#tag (#tag) “#tag” **#tag**' +
      ' \\\\#two \\\\\\#three';
    const tags = collectNodes(input)
      .filter((node) => node.name === TAG_NODE_NAME)
      .map((node) => input.slice(node.from, node.to));

    expect(tags).toEqual(['#tag', '#tag', '#tag']);
  });

  it('recognizes all Unicode White_Space boundary characters', () => {
    const input = '\u0085#первый\u00a0#второй\u3000#третий';
    const tags = collectNodes(input)
      .filter((node) => node.name === TAG_NODE_NAME)
      .map((node) => input.slice(node.from, node.to));

    expect(tags).toEqual(['#первый', '#второй', '#третий']);
  });

  it('keeps GFM tables, tasks, strikethrough, and autolinks enabled', () => {
    const input = [
      '| a | b |',
      '|---|---|',
      '| x | y |',
      '- [x] item',
      '~~old~~ https://x.test',
    ].join('\n');
    const names = new Set(collectNodes(input).map((node) => node.name));

    expect(names.has('Table')).toBe(true);
    expect(names.has('TaskMarker')).toBe(true);
    expect(names.has('Strikethrough')).toBe(true);
    expect(names.has('URL')).toBe(true);
  });

  it('marks link, image, code, HTML, and URL syntax as protected', () => {
    const input = [
      '[x #link](url) ![alt #image](image) `#code`',
      '```',
      '#block',
      '```',
      '<span>text #inline</span> https://x.test',
    ].join('\n');
    const nodes = collectNodes(input);

    for (const name of [
      'Link',
      'Image',
      'InlineCode',
      'FencedCode',
      'HTMLTag',
      'URL',
    ]) {
      expect(nodes.some((node) => node.name === name && node.protected)).toBe(
        true,
      );
    }
    expect(
      nodes.some((node) => node.name === TAG_NODE_NAME && node.protected),
    ).toBe(true);
  });

  it('does not protect ordinary text between inline HTML tags', () => {
    const input = '<span>text #tag</span> #outside';
    const tags = collectNodes(input).filter(
      (node) => node.name === TAG_NODE_NAME,
    );

    expect(tags.map((node) => input.slice(node.from, node.to))).toEqual([
      '#tag',
      '#outside',
    ]);
    expect(tags.some((node) => node.protected)).toBe(false);
  });

  it('leaves malformed wiki links as ordinary text', () => {
    for (const input of ['[[не [цель]]', '[[line\nbreak]]', '[[]]']) {
      const nodes = collectNodes(input);
      expect(nodes.some((node) => node.name === WIKI_LINK_NODE_NAME)).toBe(
        false,
      );
    }
  });

  it('limits malformed wiki-link nodes to the opening marker', () => {
    const input = '[[ #тег [[a] #второй]]';
    const invalidLinks = collectNodes(input)
      .filter((node) => node.name === INVALID_WIKI_LINK_NODE_NAME)
      .map(({ from, to }) => ({ from, to }));

    expect(invalidLinks).toEqual([
      { from: 0, to: 2 },
      { from: 8, to: 10 },
    ]);
  });

  it('limits wiki-link targets to 512 Unicode code points', () => {
    const validInput = `[[${'🐈'.repeat(512)}]]`;
    const invalidInput = `[[${'🐈'.repeat(513)}]]`;
    const validNodes = collectNodes(validInput);
    const invalidNodes = collectNodes(invalidInput);

    expect(validNodes.some((node) => node.name === WIKI_LINK_NODE_NAME)).toBe(
      true,
    );
    expect(invalidNodes.some((node) => node.name === WIKI_LINK_NODE_NAME)).toBe(
      false,
    );
    expect(
      invalidNodes
        .filter((node) => node.name === INVALID_WIKI_LINK_NODE_NAME)
        .map(({ from, to }) => ({ from, to })),
    ).toEqual([{ from: 0, to: 2 }]);
  });

  it('recognizes all Lezer comment and processing-instruction nodes as protected', () => {
    const input = [
      '<!-- #block [[target]] -->',
      '<?block #hidden [[target]]?>',
      'text <!-- #inline [[target]] --> <?inline #hidden [[target]]?>',
    ].join('\n');
    const nodes = collectNodes(input);

    for (const name of [
      'CommentBlock',
      'ProcessingInstructionBlock',
      'Comment',
      'ProcessingInstruction',
    ]) {
      expect(nodes.some((node) => node.name === name && node.protected)).toBe(
        true,
      );
    }
  });
});
