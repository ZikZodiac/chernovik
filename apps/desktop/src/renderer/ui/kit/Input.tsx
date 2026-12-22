import { useId, type InputHTMLAttributes } from 'react';
import type { LucideIcon } from 'lucide-react';
import { X } from 'lucide-react';

import { strings } from '../../../shared/strings.js';
import { Icon } from '../Icon.js';
import { IconButton } from './IconButton.js';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: LucideIcon;
  errorMessage?: string;
  onClear?: () => void;
}

export function Input({
  'aria-describedby': describedBy,
  className = '',
  errorMessage,
  icon: LeadingIcon,
  onClear,
  value,
  ...props
}: InputProps) {
  const errorId = useId();
  const valueIsPresent = value !== undefined && String(value).length > 0;
  const ariaDescribedBy =
    [describedBy, errorMessage ? errorId : undefined]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div
      className={`kit-input${errorMessage ? ' kit-input--error' : ''}${className ? ` ${className}` : ''}`}
    >
      <div
        className="kit-input-field"
        data-disabled={props.disabled ? 'true' : undefined}
      >
        {LeadingIcon ? <Icon icon={LeadingIcon} size="small" /> : null}
        <input
          {...props}
          aria-describedby={ariaDescribedBy}
          aria-invalid={errorMessage ? true : undefined}
          className="kit-input-control"
          value={value}
        />
        {onClear && valueIsPresent ? (
          <IconButton
            icon={X}
            label={strings.clearInput}
            onClick={onClear}
            size="sm"
          />
        ) : null}
      </div>
      {errorMessage ? (
        <p className="kit-input-error" id={errorId} role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
