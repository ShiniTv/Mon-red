import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ExternalLink,
  Maximize2,
  Minimize2,
  ShieldAlert,
} from 'lucide-react';
import { Moon as MoonIcon, Sun as SunIcon } from 'lucide';
import { Button } from '../../components/ui/Button';
import { MorphIconToggle } from '../../components/ui/MorphIconToggle';
import type { DeviceDto, FleetOverview, IncidentDto } from '../../types';
import { formatRelativeTime } from '../../components/ui/Primitives';

function wantsTvFullscreen() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('fs') === '1') return true;
  return localStorage.getItem('mon-red-widget-preset') === 'secondary';
}

export function NetworkWidget({
  orgName,
  overview,
  devices,
  incidents,
  sseConnected,
  dark,
  onToggleDark,
}: {
  orgName: string;
  overview: FleetOverview | null;
  devices: DeviceDto[];
  incidents: IncidentDto[];
  sseConnected: boolean;
  dark: boolean;
  onToggleDark: () => void;
}) {
  const tvPreset = useMemo(() => wantsTvFullscreen(), []);
  const [clock, setClock] = useState(() => new Date());
  const [latencyHistory, setLatencyHistory] = useState<number[]>([]);
  const [expanded, setExpanded] = useState(
    () => tvPreset || window.innerWidth >= 640
  );
  const [isFullscreen, setIsFullscreen] = useState(
    () => Boolean(document.fullscreenElement)
  );
  const [fsHint, setFsHint] = useState(() => tvPreset && !document.fullscreenElement);

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) setFsHint(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (overview?.avg_latency_ms != null) {
      setLatencyHistory((prev) => [...prev.slice(-23), overview.avg_latency_ms!]);
    }
  }, [overview?.avg_latency_ms, overview?.online, overview?.offline]);

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setExpanded(true);
        setFsHint(false);
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setFsHint(true);
    }
  }

  const total = overview?.total ?? devices.length;
  const online = overview?.online ?? 0;
  const degraded = overview?.degraded ?? 0;
  const offline = overview?.offline ?? 0;
  const unreachable = overview?.unreachable ?? 0;
  const openFindings = overview?.open_findings ?? 0;

  const healthPct = useMemo(() => {
    if (total === 0) return 100;
    return Math.round(((online + degraded * 0.6) / total) * 100);
  }, [total, online, degraded]);

  const openIncidents = useMemo(
    () => incidents.filter((i) => i.status !== 'resolved'),
    [incidents]
  );

  const tone: 'ok' | 'warn' | 'crit' =
    offline > 0 || openIncidents.some((i) => i.severity === 'critical')
      ? 'crit'
      : degraded > 0 || unreachable > 0 || openFindings > 0
      ? 'warn'
      : 'ok';

  const ringColor =
    tone === 'crit' ? '#ef4444' : tone === 'warn' ? '#f59e0b' : '#10b981';

  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (healthPct / 100) * circumference;

  const sparkPath = useMemo(() => {
    const pts =
      latencyHistory.length >= 2
        ? latencyHistory
        : [overview?.avg_latency_ms ?? 1, overview?.avg_latency_ms ?? 1];
    const max = Math.max(...pts, 10);
    const w = 220;
    const h = 36;
    return pts
      .map((v, idx) => {
        const x = (idx / Math.max(pts.length - 1, 1)) * w;
        const y = h - Math.min(v / max, 1) * (h - 6) - 3;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [latencyHistory, overview?.avg_latency_ms]);

  return (
    <div className="h-screen max-h-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] p-3 sm:p-5 flex flex-col gap-3 select-none">
      {/* Top Minimal Header */}
      <div className="shrink-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[var(--accent-bg)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
            <Activity className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold tracking-tight leading-none truncate">
              MON-RED · {orgName}
            </div>
            <div className="text-[10px] text-[var(--text-muted)] mt-0.5 flex items-center gap-1.5 font-mono-num">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  sseConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {sseConnected ? 'En vivo' : 'Reconectando'} · {clock.toLocaleTimeString('es-ES')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-8 px-0"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa / TV'}
            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="!hidden sm:!inline-flex"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Vista compacta' : 'Vista ampliada'}
          >
            {expanded ? 'Compacto' : 'Ampliar'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-8 px-0"
            onClick={onToggleDark}
            title="Cambiar tema"
            aria-label="Cambiar tema"
          >
            <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={14} />
          </Button>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            title="Abrir panel completo"
            className="h-7 w-7 rounded-lg btn-secondary flex items-center justify-center"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {fsHint && !isFullscreen && (
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="shrink-0 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-4 py-3 text-left cursor-pointer hover:bg-[var(--bg-hover)] transition-colors"
        >
          <div className="text-xs font-semibold">Pantalla completa / TV</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Pulsá aquí para ocultar las barras del navegador. Esc o el botón Minimizar para salir.
          </div>
        </button>
      )}

      {/* Main content — fills remaining viewport */}
      <div
        className={`flex-1 min-h-0 grid gap-3 items-stretch ${
          expanded ? 'grid-cols-1 md:grid-cols-2 max-w-5xl mx-auto w-full' : 'grid-cols-1 max-w-md mx-auto w-full'
        }`}
      >
        <div className="surface-card rounded-2xl p-5 flex flex-col items-center justify-center relative overflow-hidden min-h-0">
          <div className="relative w-36 h-36 flex items-center justify-center">
            <span
              className="absolute inset-3 rounded-full animate-ping opacity-15"
              style={{
                backgroundColor: ringColor,
                animationDuration: tone === 'crit' ? '1.4s' : '3.2s',
              }}
            />
            <svg className="w-36 h-36 -rotate-90" viewBox="0 0 132 132">
              <circle
                cx="66"
                cy="66"
                r={radius}
                fill="none"
                stroke="var(--border-hairline)"
                strokeWidth="8"
              />
              <circle
                cx="66"
                cy="66"
                r={radius}
                fill="none"
                stroke={ringColor}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 700ms ease, stroke 400ms ease' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-semibold font-mono-num tracking-tight">
                {healthPct}%
              </span>
              <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)] mt-0.5">
                {tone === 'crit' ? 'Alerta' : tone === 'warn' ? 'Atención' : 'Óptimo'}
              </span>
            </div>
          </div>

          <div className="w-full mt-3 pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Latencia Media
              </div>
              <div className="text-sm font-semibold font-mono-num">
                {overview?.avg_latency_ms != null ? `${overview.avg_latency_ms} ms` : '—'}
              </div>
            </div>
            <svg viewBox="0 0 220 36" className="w-36 h-9 overflow-visible">
              <path
                d={sparkPath}
                fill="none"
                stroke={ringColor}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ transition: 'all 400ms ease' }}
              />
            </svg>
          </div>
        </div>

        <div className="min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 grid grid-cols-2 gap-2.5">
            <MiniStat label="Online" value={online} tone="ok" />
            <MiniStat label="Offline" value={offline} tone={offline > 0 ? 'crit' : 'neutral'} />
            <MiniStat
              label="Degradados"
              value={degraded + unreachable}
              tone={degraded + unreachable > 0 ? 'warn' : 'neutral'}
            />
            <MiniStat
              label="Hallazgos"
              value={openFindings}
              tone={openFindings > 0 ? 'warn' : 'neutral'}
            />
          </div>

          <div className="surface-card rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
            <div className="shrink-0 px-3.5 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between text-[11px] font-medium">
              <span className="flex items-center gap-1.5">
                {openIncidents.length > 0 ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5 text-emerald-500" />
                )}
                {openIncidents.length > 0
                  ? `Incidentes Activos (${openIncidents.length})`
                  : 'Estado de la Red'}
              </span>
              <span className="font-mono-num text-[10px] text-[var(--text-muted)]">
                {total} equipos
              </span>
            </div>

            {openIncidents.length === 0 ? (
              <div className="flex-1 px-3.5 py-4 flex items-center justify-center text-center text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                Todos los sistemas operando con normalidad
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-[var(--border-hairline)] [scrollbar-gutter:stable]">
                {openIncidents.map((inc) => (
                  <div key={inc.id} className="px-3.5 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{inc.device_name}</span>
                      <span className="text-[10px] font-mono-num text-[var(--text-muted)] shrink-0">
                        {formatRelativeTime(inc.started_at)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {inc.title}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0 text-center text-[10px] text-[var(--text-muted)] font-mono-num">
        MON-RED 2.0 · Solo contenido
        {isFullscreen ? ' · Esc para salir' : ' · Maximizar / F11 para TV sin barras'}
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'ok' | 'warn' | 'crit' | 'neutral';
}) {
  const color =
    tone === 'crit'
      ? 'text-rose-600 dark:text-rose-400'
      : tone === 'warn'
      ? 'text-amber-600 dark:text-amber-400'
      : tone === 'ok'
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-[var(--text-primary)]';
  return (
    <div className="surface-card rounded-xl px-3.5 py-2.5">
      <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
      <div className={`text-xl font-semibold font-mono-num mt-0.5 ${color}`}>{value}</div>
    </div>
  );
}
