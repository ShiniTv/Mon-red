import React from 'react';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

const TONE: Record<
  ToastTone,
  { border: string; text: string; dot: string }
> = {
  error: {
    border: 'border-[var(--status-danger-border)]',
    text: 'text-[var(--status-danger-fg)]',
    dot: 'bg-[var(--status-danger-fg)]',
  },
  success: {
    border: 'border-[var(--status-ok-border)]',
    text: 'text-[var(--status-ok-fg)]',
    dot: 'bg-[var(--status-ok-fg)]',
  },
  info: {
    border: 'border-[var(--border-hairline)]',
    text: 'text-[var(--text-primary)]',
    dot: 'bg-[var(--text-primary)]',
  },
};

/**
 * Single toast stack. Portal branch uses `clearance="flush"`;
 * staff shell uses default clearance above the phone tab bar.
 */
export function ToastStack({
  toasts,
  clearance = 'tabs',
}: {
  toasts: ToastItem[];
  clearance?: 'tabs' | 'flush';
}) {
  const bottom =
    clearance === 'tabs'
      ? 'bottom-[max(4.25rem,calc(3.5rem+env(safe-area-inset-bottom)))] md:bottom-[max(1.25rem,env(safe-area-inset-bottom))]'
      : 'bottom-[max(1.25rem,env(safe-area-inset-bottom))]';

  return (
    <div
      className={`fixed ${bottom} right-3 md:right-5 z-50 flex flex-col gap-2 max-w-[min(24rem,calc(100vw-1.5rem))] no-print`}
      aria-live="polite"
      aria-relevant="additions"
    >
      {toasts.map((t) => {
        const tone = TONE[t.tone] ?? TONE.info;
        return (
          <div
            key={t.id}
            role="status"
            className={`px-3.5 py-2.5 rounded-[var(--radius-panel)] text-[length:var(--type-caption)] font-medium surface-elevated flex items-center gap-2 ${tone.border} ${tone.text}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tone.dot}`} />
            <span className="text-[var(--text-primary)]">{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}
