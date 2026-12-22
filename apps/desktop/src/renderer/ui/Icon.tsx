import type { LucideIcon } from 'lucide-react';

type IconSize = 'small' | 'base' | 'navigation';

interface IconProps {
  icon: LucideIcon;
  size?: IconSize;
  className?: string;
}

export function Icon({
  className = '',
  icon: Glyph,
  size = 'base',
}: IconProps) {
  return (
    <Glyph
      aria-hidden="true"
      className={`icon icon--${size}${className ? ` ${className}` : ''}`}
      size="1em"
      strokeWidth="var(--chernovik-icon-stroke-max)"
    />
  );
}
