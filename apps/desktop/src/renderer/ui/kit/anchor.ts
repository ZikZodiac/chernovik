import { useId, type CSSProperties } from 'react';

export type AnchorStyle = CSSProperties & {
  '--kit-anchor-name': string;
};

export function useAnchorStyle(): AnchorStyle {
  const id = useId().replaceAll(':', '-');
  return { '--kit-anchor-name': `--kit-anchor-${id}` };
}
