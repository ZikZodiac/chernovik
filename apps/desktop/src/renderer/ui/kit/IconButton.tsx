import type { LucideIcon } from 'lucide-react';

import { Icon } from '../Icon.js';
import { Button, type ButtonSize, type ButtonVariant } from './Button.js';

interface IconButtonProps {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  size?: ButtonSize;
  variant?: ButtonVariant;
}

export function IconButton({
  disabled,
  icon,
  label,
  loading,
  onClick,
  size = 'md',
  variant = 'ghost',
}: IconButtonProps) {
  return (
    <Button
      aria-label={label}
      className="kit-icon-button"
      disabled={Boolean(disabled)}
      loading={Boolean(loading)}
      onClick={onClick}
      size={size}
      title={label}
      variant={variant}
    >
      <Icon icon={icon} />
    </Button>
  );
}
