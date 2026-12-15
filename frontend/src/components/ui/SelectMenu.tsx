import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import { BUTTON_SIZE, BUTTON_VARIANT } from './buttonStyles';
import { useOverlayBehavior } from './overlayBehavior';
import { useAnchoredMenuPosition, useCloseOnShellLayout } from './anchoredMenu';

export type SelectMenuOption<T extends string> = {
  id: T;
  label: string;
  badge?: string | number | null;
  disabled?: boolean;
};

/**
 * Token-styled listbox. Panel portals to body and tracks the trigger every frame
 * so sidebar width animations cannot detach it.
 */
export function SelectMenu<T extends string>({
  options,
  value,
  onChange,
  label,
  className = '',
  align = 'start',
  disabled = false,
}: {
  options: Array<SelectMenuOption<T>>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
  align?: 'start' | 'end';
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const labelId = useId();

  const close = useCallback(() => setOpen(false), []);
  useCloseOnShellLayout(open, close);

  useOverlayBehavior(open, close, panelRef, {
    scrollLock: false,
    focusTrap: true,
  });

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      window.setTimeout(() => close(), 0);
    };
    document.addEventListener('click', onPointer);
    return () => document.removeEventListener('click', onPointer);
  }, [open, close]);

  const selected = options.find((o) => o.id === value);
  const triggerLabel = selected?.label ?? value;

  const menuOptions = useMemo(
    () => options.filter((o) => o.id !== value),
    [options, value]
  );

  const pos = useAnchoredMenuPosition(open && menuOptions.length > 0, triggerRef, panelRef, {
    matchTriggerWidth: true,
    align,
    estimatedHeight: 220,
  });

  const panel =
    open && menuOptions.length > 0 && pos
      ? createPortal(
          <div
            ref={panelRef}
            id={listId}
            role="listbox"
            aria-labelledby={labelId}
            tabIndex={-1}
            data-side={pos.side}
            className={`apple-content-scope select-menu-panel overflow-y-auto overscroll-contain py-1 border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)] outline-none box-border ${
              pos.side === 'below'
                ? '!rounded-b-[var(--radius-control)] md:!rounded-b-md !rounded-t-none border-t-0'
                : '!rounded-t-[var(--radius-control)] md:!rounded-t-md !rounded-b-none border-b-0'
            }`}
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
              zIndex: 80,
            }}
          >
            <ul className="m-0 p-0 list-none">
              {menuOptions.map((opt) => (
                <li key={opt.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    disabled={opt.disabled}
                    className="w-full text-left px-3 min-h-11 md:min-h-8 h-11 md:h-8 text-[length:var(--type-label)] md:text-[length:var(--type-caption)] font-medium cursor-pointer touch-manipulation inline-flex items-center justify-between gap-2 text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.id);
                      close();
                    }}
                  >
                    <span className="truncate">{opt.label}</span>
                    {opt.badge != null && opt.badge !== '' && (
                      <span className="font-mono-num text-xs shrink-0 text-[var(--text-muted)]">
                        {opt.badge}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={rootRef} className={`relative inline-flex min-w-0 ${className}`}>
      <span id={labelId} className="sr-only">
        {label}
      </span>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
        }}
        className={`min-w-[7.5rem] max-w-full w-full inline-flex items-center gap-1.5 font-medium touch-manipulation cursor-pointer transition-[border-radius] duration-200 disabled:opacity-50 disabled:cursor-not-allowed ${BUTTON_SIZE.md} ${BUTTON_VARIANT.secondary} ${
          open && pos?.side === 'below'
            ? '!rounded-t-[var(--radius-control)] md:!rounded-t-md !rounded-b-none relative z-50'
            : open && pos?.side === 'above'
              ? '!rounded-b-[var(--radius-control)] md:!rounded-b-md !rounded-t-none relative z-50'
              : ''
        }`}
      >
        <span className="truncate flex-1 text-left">{triggerLabel}</span>
        {selected?.badge != null && selected.badge !== '' && (
          <span className="font-mono-num text-[length:var(--type-caption)] text-[var(--text-muted)] shrink-0">
            {selected.badge}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden
        />
      </button>
      {panel}
    </div>
  );
}
