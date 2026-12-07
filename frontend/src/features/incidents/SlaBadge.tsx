import React, { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { SlaTargets } from '../../types';

export const DEFAULT_SLA: SlaTargets = {
  critical: 15,
  high: 60,
  warning: 240,
  normal: 480,
};

export function minutesFor(severity: string, targets: SlaTargets): number {
  if (severity === 'critical') return targets.critical;
  if (severity === 'high') return targets.high;
  if (severity === 'warning') return targets.warning;
  return targets.normal;
}

function formatSpan(seconds: number): string {
  const abs = Math.abs(Math.floor(seconds));
  if (abs < 60) return 'menos de 1 min';
  const min = Math.floor(abs / 60);
  if (min < 60) return `${min} min`;
  const hours = Math.floor(min / 60);
  const rest = min % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function SlaBadge({
  startedAt,
  resolvedAt,
  status,
  targetMinutes,
}: {
  startedAt: string;
  resolvedAt?: string | null;
  status: string;
  targetMinutes: number;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (status === 'resolved') return;
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [status, startedAt]);

  const start = Date.parse(startedAt);
  if (!Number.isFinite(start) || targetMinutes <= 0) return null;
  const end = status === 'resolved' && resolvedAt ? Date.parse(resolvedAt) : now;
  const elapsedSec = Math.max(0, (end - start) / 1000);
  const targetSec = targetMinutes * 60;
  const breached = elapsedSec > targetSec;
  const label = status === 'resolved'
    ? breached
      ? `Cerró fuera de plazo (${formatSpan(elapsedSec - targetSec)})`
      : 'Cerró dentro del plazo'
    : breached
      ? `Plazo vencido hace ${formatSpan(elapsedSec - targetSec)}`
      : `Plazo: quedan ${formatSpan(targetSec - elapsedSec)}`;

  return (
    <span
      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
        breached
          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
      }`}
    >
      {label}
    </span>
  );
}

export function useSlaTargets(): SlaTargets {
  const [targets, setTargets] = useState<SlaTargets>(DEFAULT_SLA);
  useEffect(() => {
    api.getSla().then(setTargets).catch(() => setTargets(DEFAULT_SLA));
  }, []);
  return targets;
}
