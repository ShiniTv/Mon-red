import React, { useId } from 'react';

export type HealthRingTone = 'ok' | 'warn' | 'danger';

const TONE_STROKE: Record<HealthRingTone, string> = {
  ok: 'var(--status-ok-fg)',
  warn: 'var(--status-warn-fg)',
  danger: 'var(--status-danger-fg)',
};

/** Apple-style availability ring — shared by Overview / Widget / NOC. */
export function HealthRing({
  pct,
  tone,
  size = 120,
  strokeWidth = 6,
  className = '',
}: {
  pct: number;
  tone: HealthRingTone;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  const uid = useId();
  const gradId = `health-ring-${uid.replace(/:/g, '')}`;
  const stroke = TONE_STROKE[tone];
  const r = (size - strokeWidth * 2) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = c - (clamped / 100) * c;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={`overview-health-ring shrink-0 ${className}`}
      role="img"
      aria-label={`Disponibilidad ${clamped}%`}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={stroke} stopOpacity="1" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--border-hairline)"
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        className="overview-health-ring-arc"
      />
    </svg>
  );
}
