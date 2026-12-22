import { Pin } from 'lucide-react';

import { strings } from '../../../shared/strings.js';
import { Icon } from '../Icon.js';

interface ListItemProps {
  title: string;
  description: string;
  secondaryText: string;
  selected?: boolean;
  pinned?: boolean;
  onSelect?: () => void;
}

export function ListItem({
  description,
  onSelect,
  pinned = false,
  secondaryText,
  selected = false,
  title,
}: ListItemProps) {
  const content = (
    <>
      <span className="kit-list-item-heading">
        <span className="kit-list-item-title">{title}</span>
        {pinned ? (
          <span aria-label={strings.pinnedNote} className="kit-list-item-pin">
            <Icon icon={Pin} size="small" />
          </span>
        ) : null}
      </span>
      <span className="kit-list-item-description">{description}</span>
      <span className="kit-list-item-secondary">{secondaryText}</span>
    </>
  );

  return onSelect ? (
    <button
      aria-current={selected ? 'true' : undefined}
      className={`kit-list-item${selected ? ' is-selected' : ''}`}
      onClick={onSelect}
      type="button"
    >
      {content}
    </button>
  ) : (
    <div
      aria-current={selected ? 'true' : undefined}
      className={`kit-list-item${selected ? ' is-selected' : ''}`}
      role="listitem"
    >
      {content}
    </div>
  );
}
