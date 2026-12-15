import React, { useEffect, useId, useRef, useState } from 'react';

/**
 * Lightweight tooltip. First open waits; subsequent opens in the same
 * session skip delay (Emil sequential-tooltip rule).
 */
let skipNextDelay = false;

export function Tooltip({
  label,
  children,
  side = 'top',
}: {
  label: string;
  children: React.ReactElement;
  side?: 'top' | 'bottom';
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);

  const show = () => {
    if (timer.current) window.clearTimeout(timer.current);
    const delay = skipNextDelay ? 0 : 180;
    timer.current = window.setTimeout(() => {
      setOpen(true);
      skipNextDelay = true;
    }, delay);
  };

  const hide = () => {
    if (timer.current) window.clearTimeout(timer.current);
    setOpen(false);
  };

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const pos =
    side === 'bottom'
      ? 'top-full mt-1.5 left-1/2 -translate-x-1/2'
      : 'bottom-full mb-1.5 left-1/2 -translate-x-1/2';

  const child = children as React.ReactElement<{ 'aria-describedby'?: string }>;

  return (
    <span className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {React.cloneElement(child, {
        'aria-describedby': open ? id : undefined,
      })}
      {open && (
        <span
          id={id}
          role="tooltip"
          className={`pointer-events-none absolute z-50 ${pos} whitespace-nowrap px-2 py-1 rounded-[var(--radius-control)] text-[length:var(--type-caption)] font-medium bg-[var(--accent-bg)] text-[var(--accent-fg)] shadow-[var(--shadow-subtle)]`}
        >
          {label}
        </span>
      )}
    </span>
  );
}
