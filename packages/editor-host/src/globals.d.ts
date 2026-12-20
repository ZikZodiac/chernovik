interface ChernovikEditorHandle {
  execCommand(name: string): boolean;
  setSelection(anchor: number, head?: number): void;
  focus(): void;
  setTheme(theme: 'light' | 'dark'): void;
  getSelection(): { anchor: number; head: number };
  scrollToPosition(offset: number): void;
}

declare global {
  const ChernovikEditor: {
    createEditor(
      parent: HTMLElement,
      options: {
        ytext: import('yjs').Text;
        theme: 'light' | 'dark';
        onSelectionChange?: (selection: {
          anchor: number;
          head: number;
        }) => void;
        lang?: string;
        cspNonce?: string;
      },
    ): ChernovikEditorHandle;
  };
}
