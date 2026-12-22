import { X } from 'lucide-react';

import { strings } from '../../../shared/strings.js';
import { IconButton } from './IconButton.js';

interface ChipProps {
  label: string;
  selected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
  onRemove?: () => void;
}

export function Chip({
  label,
  onRemove,
  onSelectedChange,
  selected = false,
}: ChipProps) {
  return (
    <span className={`kit-chip${selected ? ' is-selected' : ''}`}>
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
