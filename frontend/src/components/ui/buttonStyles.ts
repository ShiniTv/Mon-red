/** Shared Operate button chrome — Button, SelectMenu, DateMenu must use these. */

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

export const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'btn-primary text-[var(--accent-fg)]',
  secondary: 'btn-secondary',
  ghost:
    'bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] border border-transparent',
  danger:
    'bg-[var(--status-danger-fg)] text-[var(--accent-fg)] dark:text-[var(--bg-canvas)] hover:opacity-90 border border-transparent',
};

/** Phone ≥44 / desktop 28 — never ship fixed h-8 page actions. */
export const BUTTON_SIZE: Record<ButtonSize, string> = {
  sm: 'h-11 min-h-11 px-2.5 rounded-[var(--radius-control)] text-[length:var(--type-label)] md:h-7 md:min-h-7 md:px-2 md:rounded-md md:text-[length:var(--type-caption)]',
  md: 'h-11 min-h-11 px-3 rounded-[var(--radius-control)] text-[length:var(--type-label)] md:h-7 md:min-h-7 md:px-2 md:rounded-md md:text-[length:var(--type-caption)]',
};

export const BUTTON_BASE =
  'inline-flex items-center justify-center gap-1.5 font-medium transition-colors cursor-pointer touch-manipulation disabled:opacity-50 disabled:cursor-not-allowed';

export function buttonClassName(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  className = ''
) {
  return `${BUTTON_BASE} ${BUTTON_SIZE[size]} ${BUTTON_VARIANT[variant]} ${className}`.trim();
}
