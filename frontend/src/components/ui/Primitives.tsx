import React, { useId, useRef } from 'react';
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
import { useOverlayBehavior } from './overlayBehavior';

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
    dot: 'bg-[var(--status-ok-fg)]',
    badge: 'status-chip status-chip-ok',
  },
  degraded: {
    label: 'Degradado',
    dot: 'bg-[var(--status-warn-fg)]',
    badge: 'status-chip status-chip-warn',
  },
  offline: {
    label: 'Offline',
    dot: 'bg-[var(--status-danger-fg)]',
    badge: 'status-chip status-chip-danger',
  },
  unreachable: {
    label: 'Inalcanzable',
    dot: 'bg-[var(--status-warn-fg)]',
    badge: 'status-chip status-chip-warn',
  },
  maintenance: {
    label: 'Mantenimiento',
    dot: 'bg-[var(--status-info-fg)]',
    badge: 'status-chip status-chip-info',
  },
  unknown: {
    label: 'Pendiente',
    dot: 'bg-[var(--text-muted)]',
    badge: 'status-chip status-chip-neutral',
  },
};

export const CRITICALITY_META: Record<Criticality, { label: string; cls: string }> = {
  critical: {
    label: 'Crítico',
    cls: 'status-chip status-chip-danger',
  },
  high: {
    label: 'Alto',
    cls: 'status-chip status-chip-warn',
  },
  warning: {
    label: 'Alerta',
    cls: 'status-chip status-chip-warn',
  },
  normal: {
    label: 'Normal',
    cls: 'status-chip status-chip-neutral',
  },
};

export function StatusBadge({ status, pulse }: { status: DeviceStatus; pulse?: boolean }) {
  const m = STATUS_META[status] ?? STATUS_META.unknown;
  return (
    <span className={m.badge}>
      <span className="relative flex h-1.5 w-1.5">
        {pulse && status === 'offline' && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--status-danger-fg)] opacity-75" />
        )}
        <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${m.dot}`} />
      </span>
      {m.label}
    </span>
  );
}

export function CriticalityBadge({ criticality }: { criticality: Criticality }) {
  const m = CRITICALITY_META[criticality] ?? CRITICALITY_META.normal;
  return <span className={m.cls}>{m.label}</span>;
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
  const barCls = badCrit
    ? 'bg-[var(--status-danger-fg)]'
    : badWarn
      ? 'bg-[var(--status-warn-fg)]'
      : 'bg-[var(--status-ok-fg)]';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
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
  const uid = useId();
  const gradId = `lat-fill-${uid.replace(/:/g, '')}`;
  const stroke = 'var(--status-ok-fg)';
  const danger = 'var(--status-danger-fg)';

  if (!samples.length) {
    return (
      <div className="h-20 flex items-center justify-center text-[length:var(--type-caption)] text-[var(--text-muted)] border border-dashed border-[var(--border-hairline)] rounded-[var(--radius-control)] bg-[var(--bg-subtle)]">
        Sin muestras de latencia todavía
      </div>
    );
  }

  const width = 420;
  const height = 76;
  const pad = 8;
  const validValues = samples
    .map((s) => s.latency_ms)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const maxVal = Math.max(...validValues, 10);
  const stepX = samples.length > 1 ? (width - pad * 2) / (samples.length - 1) : 0;
  const baseline = height - pad;

  const solid = samples
    .map((s, idx) => {
      if (s.latency_ms == null || s.status === 'offline' || !Number.isFinite(s.latency_ms)) {
        return null;
      }
      const x = pad + idx * stepX;
      const y = baseline - (s.latency_ms / maxVal) * (height - pad * 2);
      return { x, y };
    })
    .filter((p): p is { x: number; y: number } => p != null);

  const linePoints = solid.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaD =
    solid.length >= 2
      ? [
          `M ${solid[0].x.toFixed(1)} ${baseline.toFixed(1)}`,
          ...solid.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
          `L ${solid[solid.length - 1].x.toFixed(1)} ${baseline.toFixed(1)} Z`,
        ].join(' ')
      : '';
  const lastPt = solid[solid.length - 1];

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-20 overflow-visible"
        preserveAspectRatio="none"
        role="img"
        aria-label={`Latencia: últimas ${samples.length} sondas, máx ${maxVal.toFixed(1)} ms`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        <line
          x1={pad}
          y1={baseline}
          x2={width - pad}
          y2={baseline}
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />
        {areaD && <path d={areaD} fill={`url(#${gradId})`} stroke="none" />}
        {linePoints && (
          <polyline
            fill="none"
            stroke={stroke}
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={linePoints}
          />
        )}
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
        {samples.map((s, idx) => {
          if (s.status !== 'offline') return null;
          const x = pad + idx * stepX;
          return (
            <line
              key={s.id}
              x1={x}
              y1={pad}
              x2={x}
              y2={baseline}
              stroke={danger}
              strokeWidth="2"
              opacity="0.45"
            />
          );
        })}
      </svg>
      <div className="flex items-center justify-between text-[length:var(--type-caption)] text-[var(--text-muted)] font-mono-num tabular-nums">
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
              ? 'var(--status-ok-fg)'
              : pct >= 90
              ? 'var(--status-warn-fg)'
              : 'var(--status-danger-fg)';
          return (
            <div
              key={d.stat_date}
              title={`${d.stat_date}: ${pct.toFixed(1)}% disponible (${d.checks_total} sondas)`}
              className="flex-1 h-full rounded-[2px] transition-opacity hover:opacity-75"
              style={{ backgroundColor: color, opacity: 0.85 }}
            />
          );
        })}
      </div>
      <div className="flex justify-between text-xs text-[var(--text-muted)] font-mono-num">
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
  const panelRef = useRef<HTMLElement>(null);
  useOverlayBehavior(open, onClose, panelRef);

  if (!open) return null;
  return (
    <div className="apple-content-scope fixed inset-0 z-40 flex items-end md:items-stretch md:justify-end no-print">
      <button
        type="button"
        className="fixed inset-0 bg-black/30 backdrop-blur-[2px] transition-opacity cursor-default border-0 p-0"
        aria-label="Cerrar panel"
        onClick={onClose}
      />
      {/* Phone: bottom sheet · Desktop: side drawer */}
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="slide-drawer-title"
        tabIndex={-1}
        className="relative z-50 w-full md:max-w-[600px] max-h-[90dvh] md:max-h-[100dvh] md:h-full bg-[var(--bg-surface)] border-t md:border-t-0 md:border-l border-[var(--border-hairline)] shadow-[var(--shadow-elevated)] flex flex-col rounded-t-[var(--radius-sheet)] md:rounded-none pb-[env(safe-area-inset-bottom)] md:pt-[env(safe-area-inset-top)] outline-none"
      >
        <div className="md:hidden shrink-0 flex justify-center pt-2.5 pb-1" aria-hidden>
          <span className="sheet-handle" />
        </div>
        <div className="shrink-0 flex items-start justify-between gap-4 px-4 md:px-6 py-3 md:py-5 border-b border-[var(--border-hairline)]">
          <div className="min-w-0">
            <h2
              id="slide-drawer-title"
              className="text-[length:var(--type-title)] font-semibold tracking-tight truncate leading-tight"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-[length:var(--type-label)] text-[var(--text-secondary)] font-mono-num mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-11 w-11 md:h-7 md:w-7 -mr-1 md:mr-0 rounded-[var(--radius-panel)] md:rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer inline-flex items-center justify-center shrink-0 touch-manipulation"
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
  const panelRef = useRef<HTMLDivElement>(null);
  useOverlayBehavior(open, onClose, panelRef);

  if (!open) return null;
  return (
    <div className="apple-content-scope fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4 no-print">
      <button
        type="button"
        className="fixed inset-0 bg-black/40 backdrop-blur-[3px] cursor-default border-0 p-0"
        aria-label="Cerrar diálogo"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
        className={`relative z-10 w-full ${maxWidth} max-h-[90dvh] md:max-h-[min(90vh,100dvh)] flex flex-col rounded-t-[var(--radius-sheet)] md:rounded-[var(--radius-panel)] surface-elevated overflow-hidden pb-[env(safe-area-inset-bottom)] md:pb-0 overscroll-contain outline-none`}
      >
        <div className="md:hidden shrink-0 flex justify-center pt-2.5 pb-0.5" aria-hidden>
          <span className="sheet-handle" />
        </div>
        <div className="shrink-0 flex items-center justify-between px-5 md:px-6 py-3.5 border-b border-[var(--border-hairline)]">
          <h3
            id="modal-title"
            className="text-[length:var(--type-title)] md:text-sm font-semibold tracking-tight truncate pr-3 leading-tight"
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="h-11 w-11 md:h-7 md:w-7 -mr-2 md:mr-0 rounded-[var(--radius-panel)] md:rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0 inline-flex items-center justify-center touch-manipulation"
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
