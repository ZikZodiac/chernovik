import { X } from 'lucide-react';

import { strings } from '../../../shared/strings.js';
import { IconButton } from './IconButton.js';

interface ChipProps {
  ariaLabel?: string;
  label: string;
  selected?: boolean;
  title?: string;
  onSelectedChange?: (selected: boolean) => void;
  onRemove?: () => void;
}

export function Chip({
  ariaLabel,
  label,
  onRemove,
  onSelectedChange,
  selected = false,
  title,
}: ChipProps) {
  return (
    <span
      aria-label={ariaLabel}
      className={`kit-chip${selected ? ' is-selected' : ''}`}
      role={ariaLabel ? 'img' : undefined}
      title={title}
    >
      {onSelectedChange ? (
        <button
          aria-pressed={selected}
          className="kit-chip-toggle"
          onClick={() => onSelectedChange(!selected)}
          type="button"
        >
          {label}
        </button>
      ) : (
        <span>{label}</span>
      )}
      {onRemove ? (
        <IconButton
          icon={X}
          label={strings.removeChip(label)}
          onClick={onRemove}
          size="sm"
        />
      ) : null}
    </span>
  );
}
