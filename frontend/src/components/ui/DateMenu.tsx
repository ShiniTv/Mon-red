import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { BUTTON_SIZE, BUTTON_VARIANT } from './buttonStyles';
import { useOverlayBehavior } from './overlayBehavior';
import { useAnchoredMenuPosition, useCloseOnShellLayout } from './anchoredMenu';

const WEEKDAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa', 'Do'];
/** Compact Operate scale — fits filters without eating the viewport. */
const PANEL_W = 228;
const PANEL_EST_H = 268;
const PLACEHOLDER = 'dd/mm/aaaa';

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function toDateValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseDateValue(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, day] = value.split('-').map(Number);
  const d = new Date(y, m - 1, day);
  if (d.getFullYear() !== y || d.getMonth() !== m - 1 || d.getDate() !== day) return null;
  return d;
}

/** ISO `YYYY-MM-DD` → typed display `dd/mm/aaaa`. */
function toTypedDisplay(value: string): string {
  const d = parseDateValue(value);
  if (!d) return '';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Digits-only mask → `dd/mm/aaaa` while typing. */
function maskDdMmYyyy(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function parseDdMmYyyy(text: string): Date | null {
  const m = text.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function addMonths(d: Date, delta: number) {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1);
}

function monthLabel(d: Date) {
  const raw = d.toLocaleDateString('es', { month: 'long', year: 'numeric' });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Pad to complete weeks only (5–6 rows) — avoids empty sixth week eating height. */
function monthCells(view: Date): Array<Date | null> {
  const first = startOfMonth(view);
  const startPad = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const cells: Array<Date | null> = [];
  for (let i = 0; i < startPad; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(new Date(view.getFullYear(), view.getMonth(), day));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/**
 * Hybrid date control: type `dd/mm/aaaa` or open the calendar.
 * External value stays ISO `YYYY-MM-DD` (or `''`).
 */
export function DateMenu({
  value,
  onChange,
  label,
  placeholder,
  className = '',
  align = 'start',
  min,
  max,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  align?: 'start' | 'end';
  min?: string;
  max?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => toTypedDisplay(value));
  const [focused, setFocused] = useState(false);
  const selected = parseDateValue(value);
  const [view, setView] = useState(() => startOfMonth(selected ?? new Date()));
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const labelId = useId();
  const ph = placeholder ?? PLACEHOLDER;

  const close = useCallback(() => setOpen(false), []);
  useCloseOnShellLayout(open, close);

  useOverlayBehavior(open, close, panelRef, {
    scrollLock: false,
    focusTrap: true,
  });

  useEffect(() => {
    if (focused) return;
    setDraft(toTypedDisplay(value));
  }, [value, focused]);

  useEffect(() => {
    if (!open) return;
    setView(startOfMonth(parseDateValue(value) ?? new Date()));
  }, [open, value]);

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

  const pos = useAnchoredMenuPosition(open, triggerRef, panelRef, {
    matchTriggerWidth: true,
    align,
    estimatedHeight: PANEL_EST_H,
  });

  const cells = useMemo(() => monthCells(view), [view]);
  const today = toDateValue(new Date());

  const minD = min ? parseDateValue(min) : null;
  const maxD = max ? parseDateValue(max) : null;

  function isDisabled(d: Date) {
    if (minD && d < minD) return true;
    if (maxD && d > maxD) return true;
    return false;
  }

  function commitDraft(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange('');
      setDraft('');
      return;
    }
    const parsed = parseDdMmYyyy(maskDdMmYyyy(trimmed));
    if (!parsed) {
      setDraft(toTypedDisplay(value));
      return;
    }
    if (isDisabled(parsed)) {
      setDraft(toTypedDisplay(value));
      return;
    }
    const iso = toDateValue(parsed);
    onChange(iso);
    setDraft(toTypedDisplay(iso));
  }

  const shellOpen =
    open && pos
      ? pos.side === 'below'
        ? '!rounded-t-[var(--radius-control)] md:!rounded-t-md !rounded-b-none relative z-50'
        : '!rounded-b-[var(--radius-control)] md:!rounded-b-md !rounded-t-none relative z-50'
      : 'rounded-[var(--radius-control)] md:rounded-md';

  const panel =
    open && pos
      ? createPortal(
          <div
            ref={panelRef}
            id={listId}
            role="dialog"
            aria-labelledby={labelId}
            tabIndex={-1}
            data-side={pos.side}
            className={`apple-content-scope select-menu-panel border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)] outline-none p-1.5 box-border overflow-y-auto overscroll-contain ${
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
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-0.5 mb-1">
              <button
                type="button"
                className="h-8 w-8 md:h-7 md:w-7 shrink-0 rounded-md inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer touch-manipulation"
                aria-label="Mes anterior"
                onClick={() => setView((v) => addMonths(v, -1))}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="flex-1 text-center text-[length:var(--type-caption)] font-semibold tabular-nums truncate px-0.5">
                {monthLabel(view)}
              </div>
              <button
                type="button"
                className="h-8 w-8 md:h-7 md:w-7 shrink-0 rounded-md inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer touch-manipulation"
                aria-label="Mes siguiente"
                onClick={() => setView((v) => addMonths(v, 1))}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-px mb-px">
              {WEEKDAYS.map((w) => (
                <div
                  key={w}
                  className="h-6 w-full text-center text-[10px] md:text-[length:var(--type-caption)] font-medium text-[var(--text-muted)] leading-6"
                >
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-px">
              {cells.map((d, i) => {
                if (!d) return <div key={`e-${i}`} className="h-8 md:h-7 w-full" />;
                const key = toDateValue(d);
                const isSelected = key === value;
                const isToday = key === today;
                const disabled = isDisabled(d);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={disabled}
                    aria-pressed={isSelected}
                    className={`h-8 md:h-7 w-full rounded text-[length:var(--type-caption)] font-medium tabular-nums cursor-pointer touch-manipulation disabled:opacity-30 disabled:cursor-not-allowed ${
                      isSelected
                        ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                        : isToday
                          ? 'text-[var(--text-primary)] ring-1 ring-inset ring-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                    onClick={() => {
                      onChange(key);
                      setDraft(toTypedDisplay(key));
                      close();
                    }}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-1.5 mt-1.5 pt-1.5 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                className="h-8 md:h-7 px-2 rounded-md text-[length:var(--type-caption)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer touch-manipulation"
                onClick={() => {
                  const t = toDateValue(new Date());
                  const td = parseDateValue(t);
                  if (td && isDisabled(td)) return;
                  onChange(t);
                  setDraft(toTypedDisplay(t));
                  close();
                }}
              >
                Hoy
              </button>
              {value ? (
                <button
                  type="button"
                  className="h-8 md:h-7 px-2 rounded-md text-[length:var(--type-caption)] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer touch-manipulation"
                  onClick={() => {
                    onChange('');
                    setDraft('');
                    close();
                  }}
                >
                  <X className="w-3 h-3" />
                  Quitar
                </button>
              ) : (
                <span className="h-8 md:h-7" />
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={rootRef} className={`relative inline-flex min-w-0 ${className}`}>
      <span id={labelId} className="sr-only">
        {label}
      </span>
      <div
        ref={triggerRef}
        className={`max-w-full pl-2.5 pr-1 inline-flex items-center gap-1 font-medium transition-[border-radius] duration-200 ${BUTTON_SIZE.md} ${BUTTON_VARIANT.secondary} ${shellOpen}`}
        style={{ minWidth: PANEL_W }}
      >
        <input
          ref={inputRef}
          id={`${listId}-input`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          aria-labelledby={labelId}
          aria-invalid={draft.length > 0 && draft.length === 10 && !parseDdMmYyyy(draft)}
          placeholder={ph}
          value={draft}
          className="flex-1 min-w-0 h-full bg-transparent border-0 outline-none text-[length:inherit] font-medium tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          onFocus={() => {
            setFocused(true);
            close();
          }}
          onBlur={() => {
            setFocused(false);
            commitDraft(draft);
          }}
          onChange={(e) => setDraft(maskDdMmYyyy(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft(draft);
              inputRef.current?.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(toTypedDisplay(value));
              inputRef.current?.blur();
            } else if (e.key === 'ArrowDown' && (e.altKey || e.metaKey)) {
              e.preventDefault();
              setOpen(true);
            }
          }}
        />
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`Abrir calendario · ${label}`}
          className={`h-8 w-8 md:h-6 md:w-6 shrink-0 rounded-md inline-flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer touch-manipulation ${
            open ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]' : ''
          }`}
          onMouseDown={(e) => {
            // Keep focus out of input so blur/commit runs before toggle.
            e.preventDefault();
          }}
          onClick={() => setOpen((v) => !v)}
        >
          <Calendar className="w-3.5 h-3.5" aria-hidden />
        </button>
      </div>
      {panel}
    </div>
  );
}
