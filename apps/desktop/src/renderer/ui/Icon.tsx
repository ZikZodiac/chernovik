import type { LucideIcon } from 'lucide-react';

type IconSize = 'small' | 'base' | 'navigation';

interface IconProps {
  icon: LucideIcon;
  size?: IconSize;
}

export function Icon({ icon: Glyph, size = 'base' }: IconProps) {
  return (
    <Glyph
      aria-hidden="true"
      className={`icon icon--${size}`}
      size="1em"
      strokeWidth="var(--chernovik-icon-stroke-max)"
    />
  );
}
