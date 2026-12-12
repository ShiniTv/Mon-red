import React from 'react';
import {
  BatteryCharging,
  Camera,
  Cpu,
  Database,
  HardDrive,
  Monitor,
  Network,
  Phone,
  Printer,
  Receipt,
  Router,
  Server,
  Shield,
  ShoppingCart,
  Wifi,
  X,
} from 'lucide-react';
import type { CheckSample, Criticality, DailyStatRow, DeviceStatus, DeviceType } from '../../types';

export const DEVICE_TYPE_META: Record<
  DeviceType,
  { label: string; short: string; icon: React.ComponentType<{ className?: string }> }
> = {
  server: { label: 'Servidor', short: 'SRV', icon: Server },
  workstation: { label: 'Computadora', short: 'PC', icon: Monitor },
  router: { label: 'Router', short: 'RTR', icon: Router },
  switch: { label: 'Switch', short: 'SW', icon: Network },
  firewall: { label: 'Firewall', short: 'FW', icon: Shield },
  ap: { label: 'Access Point', short: 'AP', icon: Wifi },
  ups: { label: 'UPS / Energía', short: 'UPS', icon: BatteryCharging },
  nas: { label: 'NAS / Storage', short: 'NAS', icon: Database },
  pos: { label: 'Caja / POS', short: 'POS', icon: ShoppingCart },
  printer: { label: 'Impresora', short: 'IMP', icon: Printer },
  fiscal_printer: { label: 'Impresora Fiscal', short: 'FISC', icon: Receipt },
  dvr: { label: 'DVR / NVR', short: 'DVR', icon: HardDrive },
  camera: { label: 'Cámara IP', short: 'CAM', icon: Camera },
  phone_ip: { label: 'Teléfono IP', short: 'VOIP', icon: Phone },
  other: { label: 'Otro equipo', short: 'OTRO', icon: Cpu },
};

export const STATUS_META: Record<
  DeviceStatus,
  { label: string; dot: string; badge: string }
> = {
  online: {
    label: 'Online',
    dot: 'bg-emerald-500',
    badge: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  },
  degraded: {
    label: 'Degradado',
    dot: 'bg-amber-500',
    badge: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
  },
  offline: {
    label: 'Offline',
    dot: 'bg-rose-500',
    badge: 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/20',
  },
  unreachable: {
    label: 'Inalcanzable',
    dot: 'bg-orange-500',
    badge: 'text-orange-600 dark:text-orange-400 bg-orange-500/10 border-orange-500/20',
  },
  maintenance: {
    label: 'Mantenimiento',
    dot: 'bg-indigo-500',
    badge: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/20',
  },
  unknown: {
    label: 'Pendiente',
    dot: 'bg-zinc-400',
    badge: 'text-zinc-500 dark:text-zinc-400 bg-zinc-500/10 border-zinc-500/20',
  },
};

export const CRITICALITY_META: Record<Criticality, { label: string; cls: string }> = {
  critical: {
    label: 'Crítico',
    cls: 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/20',
  },
  high: {
    label: 'Alto',
    cls: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
  },
  warning: {
    label: 'Alerta',
    cls: 'text-yellow-600 dark:text-yellow-400 bg-yellow-500/10 border-yellow-500/20',
  },
  normal: {
    label: 'Normal',
    cls: 'text-[var(--text-secondary)] bg-[var(--bg-subtle)] border-[var(--border-hairline)]',
  },
};

export function StatusBadge({ status, pulse }: { status: DeviceStatus; pulse?: boolean }) {
  const m = STATUS_META[status] ?? STATUS_META.unknown;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${m.badge}`}
    >
      <span className="relative flex h-1.5 w-1.5">
        {pulse && status === 'offline' && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
        )}
        <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${m.dot}`} />
      </span>
      {m.label}
    </span>
  );
}

export function CriticalityBadge({ criticality }: { criticality: Criticality }) {
  const m = CRITICALITY_META[criticality] ?? CRITICALITY_META.normal;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${m.cls}`}
    >
      {m.label}
    </span>
  );
}

export function DeviceTypeBadge({ type }: { type: DeviceType }) {
  const m = DEVICE_TYPE_META[type] ?? DEVICE_TYPE_META.other;
  const Icon = m.icon;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
      <Icon className="w-3.5 h-3.5 opacity-75" />
      <span>{m.label}</span>
    </span>
  );
}

export function MetricProgressBar({
  label,
  value,
  warn = 80,
  crit = 92,
  invert = false,
}: {
  label: string;
  value?: number | null;
  warn?: number;
  crit?: number;
  invert?: boolean;
}) {
  if (value == null) return null;
  const pct = Math.max(0, Math.min(100, value));
  const badCrit = invert ? pct <= crit : pct >= crit;
  const badWarn = invert ? pct <= warn : pct >= warn;
  const barCls = badCrit ? 'bg-rose-500' : badWarn ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-mono-num font-medium">{pct.toFixed(1)}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
        <div className={`h-full rounded-full ${barCls}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function LatencySparkline({ samples }: { samples: CheckSample[] }) {
  if (!samples.length) {
    return (
      <div className="h-20 flex items-center justify-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-hairline)] rounded-lg">
        Sin muestras de latencia todavía
      </div>
    );
  }

  const width = 420;
  const height = 76;
  const pad = 6;
  const validValues = samples
    .map((s) => s.latency_ms)
    .filter((v): v is number => typeof v === 'number');
  const maxVal = Math.max(...validValues, 10);

  const stepX = samples.length > 1 ? (width - pad * 2) / (samples.length - 1) : 0;

  const points = samples
    .map((s, idx) => {
      if (s.latency_ms == null || s.status === 'offline') return null;
      const x = pad + idx * stepX;
      const y = height - pad - (s.latency_ms / maxVal) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-20 overflow-visible"
        preserveAspectRatio="none"
      >
        <line
          x1={pad}
          y1={height - pad}
          x2={width - pad}
          y2={height - pad}
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />
        {points && (
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            className="text-emerald-500"
            points={points}
          />
        )}
        {samples.map((s, idx) => {
          const x = pad + idx * stepX;
          if (s.status === 'offline') {
            return (
              <line
                key={s.id}
                x1={x}
                y1={pad}
                x2={x}
                y2={height - pad}
                stroke="#ef4444"
                strokeWidth="2"
                opacity="0.5"
              />
            );
          }
          return null;
        })}
      </svg>
      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono-num">
        <span>Últimas {samples.length} sondas</span>
        <span>Máx: {maxVal.toFixed(1)} ms</span>
      </div>
    </div>
  );
}

export function UptimeBarStrip({ stats }: { stats: DailyStatRow[] }) {
  const ordered = [...stats].reverse().slice(-30);
  if (!ordered.length) {
    return (
      <p className="text-xs text-[var(--text-muted)]">
        Aún no hay historial diario acumulado.
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-end gap-1 h-7">
        {ordered.map((d) => {
          const pct =
            d.checks_total > 0
              ? ((d.checks_ok + d.checks_degraded) / d.checks_total) * 100
              : 0;
          const color =
            pct >= 99
              ? 'bg-emerald-500/85'
              : pct >= 90
              ? 'bg-amber-500/85'
              : 'bg-rose-500/85';
          return (
            <div
              key={d.stat_date}
              title={`${d.stat_date}: ${pct.toFixed(1)}% disponible (${d.checks_total} sondas)`}
              className={`flex-1 h-full rounded-[2px] ${color} transition-opacity hover:opacity-75`}
            />
          );
        })}
      </div>
      <div className="flex justify-between text-[11px] text-[var(--text-muted)] font-mono-num">
        <span>{ordered[0]?.stat_date}</span>
        <span>{ordered[ordered.length - 1]?.stat_date}</span>
      </div>
    </div>
  );
}

export function SlideDrawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end md:items-stretch md:justify-end no-print">
      <div
        className="fixed inset-0 bg-black/30 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />
      {/* Phone: bottom sheet · Desktop: side drawer */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-50 w-full md:max-w-[600px] max-h-[90dvh] md:max-h-[100dvh] md:h-full bg-[var(--bg-surface)] border-t md:border-t-0 md:border-l border-[var(--border-hairline)] shadow-[var(--shadow-elevated)] flex flex-col rounded-t-[var(--radius-sheet)] md:rounded-none pb-[env(safe-area-inset-bottom)] md:pt-[env(safe-area-inset-top)]"
      >
        <div className="md:hidden shrink-0 flex justify-center pt-2.5 pb-1" aria-hidden>
          <span className="sheet-handle" />
        </div>
        <div className="shrink-0 flex items-start justify-between gap-4 px-4 md:px-6 py-3 md:py-5 border-b border-[var(--border-hairline)]">
          <div className="min-w-0">
            <h2 className="text-[var(--text-title)] font-semibold tracking-tight truncate leading-tight">{title}</h2>
            {subtitle && (
              <p className="text-[var(--text-label)] text-[var(--text-secondary)] font-mono-num mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="h-11 w-11 md:h-8 md:w-8 -mr-1 md:mr-0 rounded-[var(--radius-panel)] md:rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 touch-manipulation"
            aria-label="Cerrar panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 md:px-6 py-4 md:py-5">
          {children}
        </div>
        {footer != null && (
          <div className="shrink-0 px-4 md:px-6 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  maxWidth = 'max-w-2xl',
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  maxWidth?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4 no-print">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[3px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 w-full ${maxWidth} max-h-[90dvh] md:max-h-[min(90vh,100dvh)] flex flex-col rounded-t-[var(--radius-sheet)] md:rounded-[var(--radius-panel)] surface-elevated overflow-hidden pb-[env(safe-area-inset-bottom)] md:pb-0 overscroll-contain`}
      >
        <div className="md:hidden shrink-0 flex justify-center pt-2.5 pb-0.5" aria-hidden>
          <span className="sheet-handle" />
        </div>
        <div className="shrink-0 flex items-center justify-between px-5 md:px-6 py-3.5 border-b border-[var(--border-hairline)]">
          <h3 className="text-[var(--text-title)] md:text-sm font-semibold tracking-tight truncate pr-3 leading-tight">
            {title}
          </h3>
          <button
            onClick={onClose}
            className="h-11 w-11 md:h-8 md:w-8 -mr-2 md:mr-0 rounded-[var(--radius-panel)] md:rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0 inline-flex items-center justify-center touch-manipulation"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 md:px-6 py-4 md:py-5">
          {children}
        </div>
        {footer != null && (
          <div className="shrink-0 px-5 md:px-6 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 10) return 'ahora';
  if (diffSec < 60) return `hace ${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `hace ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `hace ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `hace ${days}d`;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-ES', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatBps(bps?: number | null): string {
  if (bps == null) return '—';
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(2)} Gbps`;
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  if (bps >= 1_000) return `${(bps / 1_000).toFixed(1)} Kbps`;
  return `${Math.round(bps)} bps`;
}
