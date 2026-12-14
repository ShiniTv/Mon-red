import React from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

const VARIANT: Record<Variant, string> = {
  primary: 'btn-primary text-[var(--accent-fg)]',
  secondary: 'btn-secondary',
  ghost:
    'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] border border-transparent',
  danger:
    'bg-[var(--status-danger-fg)] text-[var(--accent-fg)] dark:text-[var(--bg-canvas)] hover:opacity-90 border border-transparent',
};

const SIZE: Record<Size, string> = {
  sm: 'h-8 min-h-8 px-2.5 rounded-lg text-xs',
  md: 'min-h-11 px-3.5 rounded-[var(--radius-panel)] text-[13px] md:min-h-8 md:px-2.5 md:rounded-lg md:text-xs',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  type = 'button',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
}) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 font-medium transition-colors cursor-pointer touch-manipulation disabled:opacity-50 disabled:cursor-not-allowed ${SIZE[size]} ${VARIANT[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({
  className = '',
  children,
  type = 'button',
  label,
  size = 'md',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  size?: Size;
}) {
  const box =
    size === 'sm'
      ? 'h-8 w-8 min-h-8 min-w-8 rounded-lg'
      : 'min-h-11 min-w-11 rounded-[var(--radius-panel)] md:min-h-8 md:min-w-8 md:rounded-lg';
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center touch-manipulation cursor-pointer disabled:opacity-50 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] ${box} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
