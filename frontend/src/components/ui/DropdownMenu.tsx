import React, { useEffect, useId, useRef, useState } from 'react';
import { useOverlayBehavior } from './overlayBehavior';

export type DropdownItem = {
  id: string;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  /** Real navigation/download — prefer over onSelect for anchors. */
  href?: string;
  onSelect?: () => void;
};

/**
 * Simple action menu. Prefer SelectMenu for value pickers;
 * use DropdownMenu for overflow actions (⋯).
 */
export function DropdownMenu({
  trigger,
  items,
  align = 'end',
  label = 'Acciones',
}: {
  trigger: React.ReactElement;
  items: DropdownItem[];
  align?: 'start' | 'end';
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useOverlayBehavior(open, () => setOpen(false), panelRef, {
    scrollLock: false,
    focusTrap: true,
  });

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [open]);

  const triggerNode = trigger as React.ReactElement<{
    onClick?: (e: React.MouseEvent) => void;
    'aria-haspopup'?: string;
    'aria-expanded'?: boolean;
    'aria-controls'?: string;
  }>;

  return (
    <div ref={rootRef} className="relative inline-flex">
      {React.cloneElement(triggerNode, {
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': listId,
        onClick: (e: React.MouseEvent) => {
          triggerNode.props.onClick?.(e);
          setOpen((v) => !v);
        },
      })}
      {open && (
        <div
          ref={panelRef}
          id={listId}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          className={`absolute z-40 mt-1 min-w-[10rem] py-1 rounded-[var(--radius-panel)] surface-elevated outline-none ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
        >
          {items.map((item) => {
            const itemClass = `w-full text-left px-3 min-h-11 md:min-h-7 text-[length:var(--type-label)] font-medium cursor-pointer touch-manipulation inline-flex items-center disabled:opacity-40 ${
              item.danger
                ? 'text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)]'
                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`;
            if (item.href && !item.disabled) {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  role="menuitem"
                  className={itemClass}
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </a>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                className={itemClass}
                onClick={() => {
                  if (item.disabled) return;
                  item.onSelect?.();
                  setOpen(false);
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
