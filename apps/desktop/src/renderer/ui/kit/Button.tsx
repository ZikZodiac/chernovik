import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  children,
  className = '',
  disabled = false,
  loading = false,
  size = 'md',
  variant = 'primary',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      aria-busy={loading || undefined}
      className={`kit-button kit-button--${variant} kit-button--${size}${className ? ` ${className}` : ''}`}
      disabled={disabled || loading}
      type={props.type ?? 'button'}
    >
      {loading ? <span aria-hidden="true" className="kit-spinner" /> : null}
      {children}
    </button>
  );
}
