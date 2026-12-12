import React from 'react';
import type { LucideIcon } from 'lucide-react';

export type CalloutTone = 'warning' | 'danger' | 'info';

/**
 * Operate callout: body always uses --text-primary.
 * Tone colors apply only to icon / background / border (see .callout-* in index.css).
 */
export function Callout({
  tone,
  icon: Icon,
  children,
  className = '',
}: {
  tone: CalloutTone;
  icon?: LucideIcon;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`callout callout-${tone} ${className}`.trim()}>
      {Icon ? <Icon className="callout-icon" aria-hidden /> : null}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
