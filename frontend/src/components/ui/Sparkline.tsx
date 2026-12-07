import React from 'react';

export function Sparkline({
  label,
  points,
  unit = '',
  empty = 'Sin datos en este periodo',
  strokeClass = 'text-sky-500',
}: {
  label: string;
  points: Array<number | null | undefined>;
  unit?: string;
  empty?: string;
  strokeClass?: string;
}) {
  const values = points.map((p) => (typeof p === 'number' && Number.isFinite(p) ? p : null));
  const present = values.filter((v): v is number => v != null);

  if (!present.length) {
    return (
      <div className="space-y-1.5">
        <div className="text-[11px] text-[var(--text-secondary)]">{label}</div>
        <div className="h-16 flex items-center justify-center text-[11px] text-[var(--text-muted)] border border-dashed border-[var(--border-hairline)] rounded-lg px-2 text-center">
          {empty}
        </div>
      </div>
    );
  }

  const width = 320;
  const height = 64;
  const pad = 6;
  const min = Math.min(...present);
  const max = Math.max(...present);
  const span = max - min || 1;
  const stepX = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  const coords = values
    .map((v, idx) => {
      if (v == null) return null;
      const x = pad + idx * stepX;
      const y = height - pad - ((v - min) / span) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');
  const last = present[present.length - 1];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-mono-num text-[var(--text-muted)]">
          {last.toFixed(1)}
          {unit} · máx {max.toFixed(1)}
          {unit}
        </span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-16" preserveAspectRatio="none">
        <line
          x1={pad}
          y1={height - pad}
          x2={width - pad}
          y2={height - pad}
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          className={strokeClass}
          points={coords}
        />
      </svg>
    </div>
  );
}
