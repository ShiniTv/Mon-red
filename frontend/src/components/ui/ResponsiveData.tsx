import React, { useRef } from 'react';
import { Filter, X } from 'lucide-react';
import { useOverlayBehavior } from './overlayBehavior';
import { Button } from './Button';

/** Minimum touch target for primary mobile controls. */
export const TOUCH_TARGET =
  'min-h-11 min-w-11 md:min-h-0 md:min-w-0 inline-flex items-center justify-center';

/**
 * Page root layout contract.
 * - document: page scrolls as one flow on mobile; nested panes only on md+
 * - list: fixed chrome + one nested scrollport (shellMode)
 */
export function PageShell({
  mode = 'list',
  children,
  className = '',
}: {
  mode?: 'document' | 'list';
  children: React.ReactNode;
  className?: string;
}) {
  const base =
    mode === 'document'
      ? 'h-full min-h-0 flex flex-col overflow-y-auto md:overflow-hidden overscroll-contain'
      : 'h-full min-h-0 flex flex-col overflow-hidden';
  return <div className={`${base} ${className}`}>{children}</div>;
}

/** Single nested scroll region for list/shell pages. */
export function ScrollRegion({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex-1 min-h-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Phone list item — compact card. Prefer DataRow / DataTableSurface on md+.
 * Density: py-2, body 14px — never 15px+ padding hero cards.
 */
export function DataCard({
  onClick,
  children,
  className = '',
  active,
}: {
  onClick?: () => void;
  children: React.ReactNode;
  className?: string;
  active?: boolean;
}) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`w-full text-left surface-card rounded-[var(--radius-panel)] px-3 py-2 text-[length:var(--type-body)] leading-snug transition-colors [&_.meta]:text-[length:var(--type-caption)] ${
        onClick ? 'cursor-pointer active:bg-[var(--bg-hover)] hover:bg-[var(--bg-hover)]/50' : ''
      } ${active ? 'ring-1 ring-[var(--border-strong)]' : ''} ${className}`}
    >
      {children}
    </Comp>
  );
}

/** Desktop / tablet row inside DataTableSurface — hairline divide, no per-item card. */
export function DataRow({
  onClick,
  children,
  className = '',
  active,
}: {
  onClick?: () => void;
  children: React.ReactNode;
  className?: string;
  active?: boolean;
}) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`w-full text-left px-3 py-2 text-[length:var(--type-body)] leading-snug transition-colors ${
        onClick ? 'cursor-pointer hover:bg-[var(--bg-hover)]/60' : ''
      } ${active ? 'bg-[var(--bg-hover)]' : ''} ${className}`}
    >
      {children}
    </Comp>
  );
}

/** Full-width list shell for desktop rows (border once, divide-y). */
export function DataTableSurface({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`surface-card overflow-hidden divide-y divide-[var(--border-hairline)] ${className}`}
    >
      {children}
    </div>
  );
}

export function DataList({
  children,
  className = '',
  empty,
}: {
  children: React.ReactNode;
  className?: string;
  empty?: React.ReactNode;
}) {
  const items = React.Children.toArray(children).filter(Boolean);
  if (items.length === 0 && empty) {
    return <>{empty}</>;
  }
  return <div className={`flex flex-col gap-1.5 ${className}`}>{items}</div>;
}

/**
 * Operate workbench row — title → chips → meta → actions.
 * Phone: stacked actions below. Desktop: actions trailing.
 */
export function OperateRow({
  onClick,
  leading,
  title,
  chips,
  meta,
  metric,
  actions,
  active,
  className = '',
}: {
  onClick?: () => void;
  leading?: React.ReactNode;
  title: React.ReactNode;
  chips?: React.ReactNode;
  meta?: React.ReactNode;
  metric?: React.ReactNode;
  actions?: React.ReactNode;
  active?: boolean;
  className?: string;
}) {
  const stop = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`operate-row w-full text-left px-3 py-2.5 text-[length:var(--type-body)] leading-snug transition-colors ${
        onClick ? 'cursor-pointer hover:bg-[var(--bg-hover)]/50' : ''
      } ${active ? 'bg-[var(--bg-hover)]' : ''} ${className}`}
    >
      <div className="flex items-start gap-2 md:gap-3 min-w-0">
        {leading != null && <div className="shrink-0 mt-0.5">{leading}</div>}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-[length:var(--type-body)] font-semibold break-words [&_button]:font-semibold">
            {title}
          </div>
          {chips != null && (
            <div className="flex items-center gap-1.5 flex-wrap">{chips}</div>
          )}
          {meta != null && (
            <div className="meta text-[length:var(--type-caption)] text-[var(--text-muted)] font-mono-num flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {meta}
            </div>
          )}
          {actions != null && (
            <div
              className="flex flex-wrap items-center gap-1.5 pt-0.5 md:hidden"
              onClick={stop}
              onKeyDown={stop}
            >
              {actions}
            </div>
          )}
        </div>
        {(metric != null || actions != null) && (
          <div className="shrink-0 flex flex-col items-end gap-1.5 max-w-[40%] md:max-w-none">
            {metric != null && <div className="hidden md:block text-right">{metric}</div>}
            {actions != null && (
              <div className="hidden md:flex flex-wrap items-center justify-end gap-1.5" onClick={stop}>
                {actions}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Dominant KPI tile for operate dashboards. */
export function KpiStat({
  label,
  title,
  value,
  detail,
  accent = 'neutral',
  icon,
  className = '',
}: {
  label: string;
  title?: string;
  value: string;
  detail?: string;
  accent?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info';
  icon?: React.ReactNode;
  className?: string;
}) {
  const valClass =
    accent === 'ok'
      ? 'text-[var(--status-ok-fg)]'
      : accent === 'danger'
        ? 'text-[var(--status-danger-fg)]'
        : accent === 'warn'
          ? 'text-[var(--status-warn-fg)]'
          : accent === 'info'
            ? 'text-[var(--status-info-fg)]'
            : 'text-[var(--text-primary)]';

  return (
    <div
      className={`surface-card rounded-[var(--radius-panel)] px-3 py-2.5 space-y-1 min-w-0 ${className}`}
      title={title ?? label}
    >
      <div className="flex items-center justify-between gap-1 min-w-0">
        <span className="text-[length:var(--type-caption)] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] truncate">
          {label}
        </span>
        {icon}
      </div>
      <div
        className={`text-[length:var(--type-title)] md:text-[length:var(--type-display)] font-semibold tracking-tight font-mono-num leading-none ${valClass}`}
      >
        {value}
      </div>
      {detail != null && detail !== '' && (
        <p className="text-[length:var(--type-caption)] text-[var(--text-secondary)] truncate">{detail}</p>
      )}
    </div>
  );
}

/** Panel with title/count header and scrollable body. */
export function PanelShell({
  title,
  subtitle,
  count,
  action,
  children,
  className = '',
  bodyClassName = '',
  fill = false,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  count?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Stretch to fill parent height on md+ when lists have data */
  fill?: boolean;
}) {
  return (
    <div
      className={`surface-card rounded-[var(--radius-panel)] overflow-hidden flex flex-col ${
        fill ? 'md:min-h-0 md:h-full' : ''
      } ${className}`}
    >
      <div className="shrink-0 px-3 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <div className="min-w-0">
            <h2 className="text-[length:var(--type-body)] font-semibold truncate">{title}</h2>
            {subtitle != null && (
              <p className="hidden lg:block text-[length:var(--type-caption)] text-[var(--text-muted)] truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {count != null && (
            <span className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
              {count}
            </span>
          )}
          {action}
        </div>
      </div>
      <div
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain md:[scrollbar-gutter:stable] ${bodyClassName}`}
      >
        {children}
      </div>
    </div>
  );
}

export function FilterSheet({
  open,
  onClose,
  title = 'Filtros',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useOverlayBehavior(open, onClose, panelRef);

  if (!open) return null;

  return (
    <div className="apple-content-scope fixed inset-0 z-50 flex items-end justify-center no-print md:hidden">
      <button
        type="button"
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px] cursor-default border-0 p-0"
        aria-label="Cerrar filtros"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="filter-sheet-title"
        tabIndex={-1}
        className="relative z-10 w-full max-h-[min(88dvh,640px)] flex flex-col rounded-t-[var(--radius-sheet)] surface-elevated pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none"
      >
        <div className="shrink-0 flex justify-center pt-2.5" aria-hidden>
          <span className="sheet-handle" />
        </div>
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border-hairline)]">
          <h3
            id="filter-sheet-title"
            className="text-[length:var(--type-title)] font-semibold tracking-tight leading-tight"
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className={`${TOUCH_TARGET} h-11 w-11 rounded-[var(--radius-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer`}
            aria-label="Cerrar filtros"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4 text-[length:var(--type-label)] [&_label]:text-[length:var(--type-label)]">
          {children}
        </div>
        {footer != null && (
          <div className="shrink-0 px-4 py-3 border-t border-[var(--border-hairline)] pb-[max(0.75rem,env(safe-area-inset-bottom))] [&_button]:min-h-11">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function FilterTriggerButton({
  onClick,
  activeCount = 0,
  label = 'Filtros',
  iconOnly = false,
}: {
  onClick: () => void;
  activeCount?: number;
  label?: string;
  /** Compact trigger for toolbars (search + filter on one row). */
  iconOnly?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`md:hidden shrink-0 justify-center ${
        iconOnly ? 'min-h-11 min-w-11 px-0 relative' : ''
      }`}
    >
      <Filter className="w-3.5 h-3.5" />
      {!iconOnly && label}
      {activeCount > 0 && (
        <span
          className={
            iconOnly
              ? 'absolute -top-1 -right-1 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-[var(--accent-bg)] text-[var(--accent-fg)] font-mono-num text-xs leading-none inline-flex items-center justify-center'
              : 'font-mono-num text-[length:var(--type-caption)] px-1.5 py-0.5 rounded-full bg-[var(--accent-bg)] text-[var(--accent-fg)]'
          }
        >
          {activeCount}
        </span>
      )}
    </Button>
  );
}

export function SegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
  className = '',
  variant = 'default',
}: {
  tabs: Array<{ id: T; label: string; badge?: number | string | null }>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
  /** compact: phone shows ≤3 labels with shorter chrome; still scrollable if more */
  variant?: 'default' | 'compact';
}) {
  const compact = variant === 'compact';
  return (
    <div
      className={`segmented-control shrink-0 inline-flex max-w-full flex-nowrap items-center gap-0.5 p-0.5 overflow-x-auto overscroll-x-contain snap-x snap-mandatory [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden rounded-[var(--radius-control)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] ${className}`}
      role="tablist"
    >
      {tabs.map((tab) => {
        const active = value === tab.id;
        const label =
          compact && tab.label.length > 14 ? `${tab.label.slice(0, 12)}…` : tab.label;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            title={tab.label}
            onClick={() => onChange(tab.id)}
            className={`snap-start shrink-0 min-h-11 h-11 md:min-h-0 md:h-7 px-2.5 md:px-2 rounded-[calc(var(--radius-control)-2px)] text-[length:var(--type-label)] md:text-[length:var(--type-caption)] font-medium transition-colors cursor-pointer inline-flex items-center gap-1 touch-manipulation ${
              active
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-subtle)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {compact ? <span className="md:hidden">{label}</span> : null}
            <span className={compact ? 'hidden md:inline' : undefined}>{tab.label}</span>
            {tab.badge != null && tab.badge !== '' && (
              <span
                className={`font-mono-num text-[length:var(--type-caption)] tabular-nums ${
                  active ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function PageHeaderMobile({
  title,
  titleMobile,
  subtitle,
  actions,
}: {
  title: string;
  /** Shorter title shown below md; falls back to `title`. */
  titleMobile?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="shrink-0 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1">
        <h1 className="font-semibold tracking-tight leading-tight text-[length:var(--type-title)] md:text-[length:var(--type-title)]">
          <span className="md:hidden line-clamp-2">{titleMobile ?? title}</span>
          <span className="hidden md:inline truncate">{title}</span>
        </h1>
        {subtitle && (
          <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-secondary)] mt-0.5 leading-snug max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex items-center justify-end gap-2 flex-wrap w-auto max-w-full min-w-0 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

/** Alias — prefer PageHeader in new code (Linear page title). */
export function PageHeader(props: {
  title: string;
  titleMobile?: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return <PageHeaderMobile {...props} />;
}

export function ActiveFilterChips({
  chips,
  onClearAll,
}: {
  chips: Array<{ id: string; label: string; onClear: () => void }>;
  onClearAll?: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 md:hidden">
      {chips.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={c.onClear}
          className="min-h-11 md:min-h-0 h-11 md:h-7 pl-2.5 pr-2 rounded-[var(--radius-control)] text-[length:var(--type-caption)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] inline-flex items-center gap-1 cursor-pointer"
        >
          {c.label}
          <X className="w-3 h-3 text-[var(--text-muted)]" />
        </button>
      ))}
      {onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="min-h-11 md:min-h-0 h-11 md:h-7 px-2 text-xs text-[var(--text-muted)] cursor-pointer"
        >
          Limpiar
        </button>
      )}
    </div>
  );
}
