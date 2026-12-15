import React from 'react';
import {
  BUTTON_BASE,
  BUTTON_SIZE,
  BUTTON_VARIANT,
  buttonClassName,
  type ButtonSize,
  type ButtonVariant,
} from './buttonStyles';

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  type = 'button',
  href,
  download,
  target,
  rel,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** When set, renders an `<a>` with the same Operate chrome (downloads / API links). */
  href?: string;
  download?: boolean | string;
  target?: string;
  rel?: string;
}) {
  const cls = buttonClassName(variant, size, className);

  if (href) {
    return (
      <a
        href={href}
        download={download}
        target={target}
        rel={rel}
        className={`${cls} no-underline`}
      >
        {children}
      </a>
    );
  }

  return (
    <button type={type} className={cls} {...rest}>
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
  size?: ButtonSize;
}) {
  const box =
    size === 'sm'
      ? 'h-7 w-7 min-h-7 min-w-7 rounded-md'
      : 'h-11 w-11 min-h-11 min-w-11 rounded-[var(--radius-control)] md:h-7 md:w-7 md:min-h-7 md:min-w-7 md:rounded-md';
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`${BUTTON_BASE} text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] ${box} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export { BUTTON_BASE, BUTTON_SIZE, BUTTON_VARIANT, buttonClassName };
export type { ButtonSize, ButtonVariant };
