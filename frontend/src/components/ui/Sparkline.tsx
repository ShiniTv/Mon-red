import React, { useId } from 'react';

export type SparklineTone = 'info' | 'ok' | 'warn' | 'danger' | 'neutral';

const TONE_STROKE: Record<SparklineTone, string> = {
  info: 'var(--status-info-fg)',
  ok: 'var(--status-ok-fg)',
  warn: 'var(--status-warn-fg)',
  danger: 'var(--status-danger-fg)',
  neutral: 'var(--text-secondary)',
};

/** Map legacy Tailwind stroke classes to Apple system tones. */
function toneFromStrokeClass(strokeClass?: string): SparklineTone {
  if (!strokeClass) return 'info';
  if (/emerald|green|ok/i.test(strokeClass)) return 'ok';
  if (/amber|yellow|warn/i.test(strokeClass)) return 'warn';
  if (/rose|red|danger/i.test(strokeClass)) return 'danger';
  if (/violet|purple|zinc|neutral|muted/i.test(strokeClass)) return 'neutral';
  return 'info';
}

export function Sparkline({
  label,
  points,
  unit = '',
  empty = 'Sin datos en este periodo',
  strokeClass = 'text-sky-500',
  tone,
}: {
  label: string;
  points: Array<number | null | undefined>;
  unit?: string;
  empty?: string;
  /** @deprecated Prefer `tone` — kept for call-site compat. */
  strokeClass?: string;
  tone?: SparklineTone;
}) {
  const uid = useId();
  const gradId = `spark-fill-${uid.replace(/:/g, '')}`;
  const resolvedTone = tone ?? toneFromStrokeClass(strokeClass);
  const stroke = TONE_STROKE[resolvedTone];

  const values = points.map((p) => (typeof p === 'number' && Number.isFinite(p) ? p : null));
  const present = values.filter((v): v is number => v != null);

  if (!present.length) {
    return (
      <div className="space-y-1.5">
        <div className="text-[length:var(--type-caption)] text-[var(--text-secondary)] tracking-tight">
          {label}
        </div>
        <div className="h-16 flex items-center justify-center text-[length:var(--type-caption)] text-[var(--text-muted)] border border-dashed border-[var(--border-hairline)] rounded-[var(--radius-control)] px-2 text-center bg-[var(--bg-subtle)]">
          {empty}
        </div>
      </div>
    );
  }

  const width = 320;
  const height = 64;
  const pad = 8;
  const min = Math.min(...present);
  const max = Math.max(...present);
  const span = max - min || 1;
  const stepX = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;

  const pts: Array<{ x: number; y: number } | null> = values.map((v, idx) => {
    if (v == null) return null;
    const x = pad + idx * stepX;
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return { x, y };
  });

  const solid = pts.filter((p): p is { x: number; y: number } => p != null);
  const linePoints = solid.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const baseline = height - pad;
  const areaD =
    solid.length >= 2
      ? [
          `M ${solid[0].x.toFixed(1)} ${baseline.toFixed(1)}`,
          ...solid.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
          `L ${solid[solid.length - 1].x.toFixed(1)} ${baseline.toFixed(1)} Z`,
        ].join(' ')
      : '';
  const lastPt = solid[solid.length - 1];
  const last = present[present.length - 1];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[length:var(--type-caption)]">
        <span className="text-[var(--text-secondary)] tracking-tight font-medium">{label}</span>
        <span className="font-mono-num text-[var(--text-muted)] tabular-nums shrink-0">
          {last.toFixed(1)}
          {unit}
          <span className="text-[var(--text-muted)]/80">
            {' '}
            · máx {max.toFixed(1)}
            {unit}
          </span>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-16 overflow-visible"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}: ${last.toFixed(1)}${unit}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        {areaD && <path d={areaD} fill={`url(#${gradId})`} stroke="none" />}
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={linePoints}
        />
        {lastPt && (
          <circle
            cx={lastPt.x}
            cy={lastPt.y}
            r="3"
            fill="var(--bg-surface)"
            stroke={stroke}
            strokeWidth="2"
          />
        )}
      </svg>
    </div>
  );
}
