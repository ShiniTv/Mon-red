import React from 'react';
import { HealthRing, type HealthRingTone } from './HealthRing';

export type SituationTone = HealthRingTone | 'neutral';

export type SituationChipData = {
  label: string;
  value: string | number;
  tone?: SituationTone;
  onClick?: () => void;
};

const VALUE_TONE: Record<SituationTone, string> = {
  danger: 'text-[var(--status-danger-fg)]',
  warn: 'text-[var(--status-warn-fg)]',
  ok: 'text-[var(--status-ok-fg)]',
  neutral: 'text-[var(--text-primary)]',
};

/** Compact inline metric — no tinted pill. */
export function SituationChip({ label, value, tone = 'neutral', onClick }: SituationChipData) {
  const Comp = onClick ? 'button' : 'span';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`situation-stat inline-flex items-baseline gap-1.5 min-h-11 md:min-h-0 py-1 md:py-0.5 px-1 -mx-1 rounded-[var(--radius-control)] text-left ${
        onClick
          ? 'cursor-pointer touch-manipulation hover:bg-[var(--bg-hover)]'
          : ''
      }`}
    >
      <span className="text-[length:var(--type-caption)] text-[var(--text-muted)]">{label}</span>
      <span
        className={`font-mono-num font-semibold text-[length:var(--type-body)] tabular-nums tracking-tight ${VALUE_TONE[tone]}`}
      >
        {value}
      </span>
    </Comp>
  );
}

/** Banda A — situación de página (hero con anillo o strip). */
export function PageSituation({
  eyebrow,
  title,
  detail,
  ring,
  ringLabel = 'Disp.',
  ringValue,
  chips,
  variant = 'hero',
  className = '',
}: {
  eyebrow?: string;
  title: string;
  detail?: string;
  ring?: { pct: number; tone: HealthRingTone };
  ringLabel?: string;
  /** Override center label (default pct%). */
  ringValue?: string;
  chips?: SituationChipData[];
  variant?: 'hero' | 'strip';
  className?: string;
}) {
  const showRing = variant === 'hero' && ring != null;
  const chipsSafe = (chips ?? []).slice(0, 3);

  return (
    <section
      className={`page-situation page-enter shrink-0 surface-card rounded-[var(--radius-panel)] p-2.5 md:p-3 ${className}`}
    >
      <div
        className={`flex flex-col gap-2 md:gap-2.5 ${
          showRing ? 'sm:flex-row sm:items-center sm:gap-5' : ''
        }`}
      >
        {showRing && (
          <div className="relative flex items-center justify-center self-center sm:self-auto">
            <HealthRing
              pct={ring.pct}
              tone={ring.tone}
              size={96}
              className="max-md:hidden"
            />
            <HealthRing pct={ring.pct} tone={ring.tone} size={80} className="md:hidden" />
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="font-mono-num text-[length:var(--type-title)] md:text-[length:var(--type-display)] font-semibold tracking-tight tabular-nums leading-none">
                {ringValue ?? `${Math.round(ring.pct)}%`}
              </span>
              <span className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
                {ringLabel}
              </span>
            </div>
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1.5">
          <div>
            {eyebrow != null && eyebrow !== '' && (
              <p className="text-[length:var(--type-caption)] font-medium uppercase tracking-[0.04em] text-[var(--text-muted)]">
                {eyebrow}
              </p>
            )}
            <h2
              className={`font-semibold tracking-tight ${
                variant === 'strip'
                  ? 'text-[length:var(--type-title)]'
                  : 'text-[length:var(--type-title)] md:text-[length:var(--type-display)]'
              }`}
            >
              {title}
            </h2>
            {detail != null && detail !== '' && (
              <p className="text-[length:var(--type-caption)] text-[var(--text-secondary)] mt-0.5 line-clamp-2">
                {detail}
              </p>
            )}
          </div>
          {chipsSafe.length > 0 && (
            <div className="situation-stats flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              {chipsSafe.map((c, i) => (
                <React.Fragment key={c.label}>
                  {i > 0 && (
                    <span
                      className="text-[length:var(--type-caption)] text-[var(--border-strong)] select-none hidden sm:inline"
                      aria-hidden
                    >
                      ·
                    </span>
                  )}
                  <SituationChip {...c} />
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
