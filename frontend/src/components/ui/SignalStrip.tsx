import React from 'react';
import { KpiStat } from './ResponsiveData';
import { Sparkline, type SparklineTone } from './Sparkline';

export type SignalItem =
  | {
      id: string;
      kind: 'spark';
      label: string;
      points: Array<number | null | undefined>;
      unit?: string;
      tone?: SparklineTone;
      empty?: string;
    }
  | {
      id: string;
      kind: 'kpi';
      label: string;
      value: string;
      detail?: string;
      accent?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info';
      icon?: React.ReactNode;
    };

/** Banda B — 2–4 señales (sparkline o KPI). */
export function SignalStrip({ items, className = '' }: { items: SignalItem[]; className?: string }) {
  const safe = items.slice(0, 4);
  const n = Math.max(2, Math.min(4, safe.length || 2));
  const cols =
    n === 2 ? 'sm:grid-cols-2' : n === 3 ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4';

  if (!safe.length) return null;

  return (
    <div className={`signal-strip shrink-0 grid grid-cols-1 ${cols} gap-2 md:gap-2.5 ${className}`}>
      {safe.map((item, i) => (
        <div
          key={item.id}
          className="signal-strip-item page-enter surface-card rounded-[var(--radius-panel)] p-2.5 min-w-0"
          style={{ animationDelay: `${i * 60}ms` }}
        >
          {item.kind === 'spark' ? (
            <Sparkline
              label={item.label}
              points={item.points}
              unit={item.unit}
              tone={item.tone}
              empty={item.empty}
            />
          ) : (
            <KpiStat
              label={item.label}
              value={item.value}
              detail={item.detail}
              accent={item.accent}
              icon={item.icon}
              className="!border-0 !shadow-none !p-0 !rounded-none bg-transparent"
            />
          )}
        </div>
      ))}
    </div>
  );
}
