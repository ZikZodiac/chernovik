import { tokens } from '@chernovik/tokens/tokens';

export function getTagColorStyle(color: string | null): string | undefined {
  if (color === null) {
    return undefined;
  }
  const entry = Object.values(tokens.tagPalette).find(
    (candidate) => candidate.canonical.toUpperCase() === color.toUpperCase(),
  );
  return entry === undefined ? color : `var(--chernovik-${entry.token})`;
}
