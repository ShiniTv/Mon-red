import React from 'react';

export type WorkbenchLayout = 'full' | 'main-rail' | 'split-equal';

/** Banda C — trabajo que llena altura en desktop. */
export function WorkbenchGrid({
  layout = 'full',
  fill = false,
  className = '',
  children,
}: {
  layout?: WorkbenchLayout;
  /** Stretch to remaining viewport on md+ */
  fill?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const cols =
    layout === 'main-rail'
      ? 'grid-cols-1 lg:grid-cols-3'
      : layout === 'split-equal'
        ? 'grid-cols-1 lg:grid-cols-2'
        : 'grid-cols-1';

  return (
    <div
      className={`workbench-grid grid ${cols} gap-2 md:gap-2.5 items-start ${
        fill ? 'md:flex-1 md:min-h-0 md:items-stretch' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

/** Primera columna ancha en layout main-rail. */
export function WorkbenchMain({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`min-w-0 lg:col-span-2 ${className}`}>{children}</div>;
}

export function WorkbenchRail({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`min-w-0 ${className}`}>{children}</div>;
}
