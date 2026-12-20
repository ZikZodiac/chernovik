declare module '*.sql?raw' {
  const contents: string;
  export default contents;
}

declare module '*.mjs' {
  export function generateDataset(): {
    markdown: string;
    hasWikiLink: boolean;
  }[];
}
