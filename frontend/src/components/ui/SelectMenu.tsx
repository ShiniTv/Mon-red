import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useOverlayBehavior } from './overlayBehavior';

export type SelectMenuOption<T extends string> = {
  id: T;
  label: string;
  badge?: string | number | null;
  disabled?: boolean;
};

/**
 * Phone-only view/section switcher. Not for form fields — use native Select there.
 * Shows the selected option label on the trigger; field name is sr-only.
 */
export function SelectMenu<T extends string>({
  options,
  value,
  onChange,
  label,
  className = '',
  align = 'start',
}: {
  options: Array<SelectMenuOption<T>>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
  align?: 'start' | 'end';
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const labelId = useId();

  const close = useCallback(() => setOpen(false), []);

  useOverlayBehavior(open, close, panelRef, {
    scrollLock: false,
    focusTrap: true,
  });

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open, close]);

  const selected = options.find((o) => o.id === value);
  const triggerLabel = selected?.label ?? value;

  return (
    <div ref={rootRef} className={`relative inline-flex min-w-0 ${className}`}>
      <span id={labelId} className="sr-only">
        {label}
      </span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={labelId}
        onClick={() => setOpen((v) => !v)}
        className="min-h-11 md:min-h-8 h-11 md:h-8 px-3 rounded-[var(--radius-panel)] md:rounded-lg text-[13px] md:text-xs font-medium btn-secondary inline-flex items-center gap-1.5 max-w-full touch-manipulation cursor-pointer"
      >
        <span className="truncate">{triggerLabel}</span>
        {selected?.badge != null && selected.badge !== '' && (
          <span className="font-mono-num text-[var(--text-caption)] text-[var(--text-muted)] shrink-0">
            {selected.badge}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden
        />
      </button>
      {open && (
        <div
          ref={panelRef}
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          tabIndex={-1}
          className={`absolute z-40 mt-1 min-w-full w-max max-w-[min(100vw-2rem,20rem)] max-h-[min(60dvh,20rem)] overflow-y-auto overscroll-contain py-1 rounded-[var(--radius-panel)] surface-elevated outline-none ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
        >
          {options.map((opt) => {
            const active = opt.id === value;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={active}
                disabled={opt.disabled}
                className={`w-full text-left px-3 min-h-11 md:min-h-8 text-[var(--text-label)] font-medium cursor-pointer touch-manipulation inline-flex items-center justify-between gap-2 disabled:opacity-40 ${
                  active
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
                onClick={() => {
                  if (opt.disabled) return;
                  onChange(opt.id);
                  close();
                }}
              >
                <span className="truncate">{opt.label}</span>
                {opt.badge != null && opt.badge !== '' && (
                  <span
                    className={`font-mono-num text-xs shrink-0 ${
                      active ? 'opacity-75' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {opt.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
