import React from 'react';

/** Empty state dentro de PanelShell / workbench. */
export function EmptyWorkbench({
  icon,
  title,
  detail,
  actions,
  className = '',
}: {
  icon?: React.ReactNode;
  title: string;
  detail?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`px-4 py-6 md:py-10 text-left space-y-3 max-w-md ${className}`}>
      {icon != null && (
        <div className="w-10 h-10 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] inline-flex items-center justify-center">
          {icon}
        </div>
      )}
      <div>
        <p className="text-[length:var(--type-body)] font-semibold tracking-tight">{title}</p>
        {detail != null && detail !== '' && (
          <p className="text-[length:var(--type-caption)] text-[var(--text-secondary)] mt-1">
            {detail}
          </p>
        )}
      </div>
      {actions != null && <div className="flex flex-wrap gap-2 pt-1">{actions}</div>}
    </div>
  );
}

/** Page root contract — A/B/C pages. */
export function PageRoot({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`h-full min-h-0 flex flex-col overflow-y-auto md:overflow-hidden gap-3 md:gap-3.5 overscroll-contain phone-tab-pad [scrollbar-gutter:stable] ${className}`}
    >
      {children}
    </div>
  );
}
