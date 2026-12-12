import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Maximize2,
  Minimize2,
  ShieldAlert,
} from 'lucide-react';
import { Volume2 as Volume2Icon, VolumeX as VolumeXIcon } from 'lucide';
import { MorphIconToggle } from '../../components/ui/MorphIconToggle';
import { api } from '../../api/client';
import type { DeviceDto, FleetOverview, IncidentDto, OnDutyOperator } from '../../types';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatRelativeTime,
  StatusBadge,
} from '../../components/ui/Primitives';
import { SegmentedTabs } from '../../components/ui/ResponsiveData';
import { minutesFor, SlaBadge, useSlaTargets } from '../incidents/SlaBadge';

const TV_ROTATE_MS = 10_000;
const TV_DEVICE_PAGE = 12;
const TV_INCIDENT_PAGE = 8;

export function NocPage({
  orgName,
  overview,
  devices,
  incidents,
  sseConnected,
  soundEnabled,
  onToggleSound,
  onSelectDevice,
  onSelectIncident,
  onAcknowledge,
  onClaim,
  currentUserId,
  canOperate,
  onTvModeChange,
}: {
  orgName: string;
  overview: FleetOverview | null;
  devices: DeviceDto[];
  incidents: IncidentDto[];
  sseConnected: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onSelectDevice: (id: string) => void;
  onSelectIncident: (id: string) => void;
  onAcknowledge: (id: string) => void;
  onClaim: (id: string) => void;
  currentUserId: string;
  canOperate: boolean;
  onTvModeChange?: (active: boolean) => void;
}) {
  const [clock, setClock] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine' | 'unassigned'>('all');
  const [onDuty, setOnDuty] = useState<OnDutyOperator[]>([]);
  const [devicePage, setDevicePage] = useState(0);
  const [incidentPage, setIncidentPage] = useState(0);
  const slaTargets = useSlaTargets();
  const tvMode = isFullscreen;

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .listOnDuty()
        .then((rows) => {
          if (!cancelled) setOnDuty(rows);
        })
        .catch(() => {
          if (!cancelled) setOnDuty([]);
        });
    load();
    const t = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    onTvModeChange?.(tvMode);
  }, [tvMode, onTvModeChange]);

  useEffect(() => {
    return () => {
      onTvModeChange?.(false);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
    // Solo al desmontar la página NOC
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  const downDevices = devices.filter((d) => d.status === 'offline' || d.status === 'unreachable');
  const degradedDevices = devices.filter((d) => d.status === 'degraded');
  const problemDevices = useMemo(
    () =>
      devices.filter(
        (d) =>
          d.status === 'offline' || d.status === 'unreachable' || d.status === 'degraded'
      ),
    [devices]
  );
  const openIncidents = incidents.filter((i) => {
    if (i.status === 'resolved') return false;
    if (ownerFilter === 'mine') return i.assigned_to === currentUserId;
    if (ownerFilter === 'unassigned') return !i.assigned_to;
    return true;
  });
  const total = overview?.total ?? devices.length;
  const healthyPct =
    total > 0 ? Math.round(((overview?.online ?? 0) / total) * 100) : 100;

  const devicePageCount = Math.max(1, Math.ceil(problemDevices.length / TV_DEVICE_PAGE));
  const incidentPageCount = Math.max(1, Math.ceil(openIncidents.length / TV_INCIDENT_PAGE));

  useEffect(() => {
    setDevicePage(0);
  }, [problemDevices.length]);

  useEffect(() => {
    setIncidentPage(0);
  }, [openIncidents.length, ownerFilter]);

  useEffect(() => {
    if (!tvMode) return;
    if (devicePageCount <= 1 && incidentPageCount <= 1) return;
    const t = setInterval(() => {
      setDevicePage((p) => (p + 1) % devicePageCount);
      setIncidentPage((p) => (p + 1) % incidentPageCount);
    }, TV_ROTATE_MS);
    return () => clearInterval(t);
  }, [tvMode, devicePageCount, incidentPageCount]);

  const visibleDevices = tvMode
    ? problemDevices.slice(devicePage * TV_DEVICE_PAGE, devicePage * TV_DEVICE_PAGE + TV_DEVICE_PAGE)
    : problemDevices;
  const visibleIncidents = tvMode
    ? openIncidents.slice(
        incidentPage * TV_INCIDENT_PAGE,
        incidentPage * TV_INCIDENT_PAGE + TV_INCIDENT_PAGE
      )
    : openIncidents;

  return (
    <div
      className={`h-full min-h-0 flex flex-col ${
        tvMode
          ? 'overflow-hidden gap-5'
          : 'overflow-y-auto md:overflow-hidden overscroll-contain gap-4'
      }`}
    >
      {/* NOC Top Bar */}
      <div
        className={`shrink-0 surface-card rounded-[var(--radius-panel)] flex flex-col gap-3 ${
          tvMode ? 'p-5 md:p-6' : 'p-3 md:p-4'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              className={`${tvMode ? 'w-14 h-14' : 'w-10 h-10'} rounded-xl flex items-center justify-center shrink-0 ${
                downDevices.length > 0
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25'
                  : degradedDevices.length > 0
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25'
                  : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25'
              }`}
            >
              {downDevices.length > 0 ? (
                <AlertTriangle className={tvMode ? 'w-7 h-7' : 'w-5 h-5'} />
              ) : (
                <Activity className={tvMode ? 'w-7 h-7' : 'w-5 h-5'} />
              )}
            </div>
            <div className="min-w-0">
              <div
                className={`${
                  tvMode ? 'text-xs' : 'text-xs'
                } uppercase tracking-wider text-[var(--text-muted)] font-medium line-clamp-1`}
              >
                <span className="md:hidden">NOC · {orgName}</span>
                <span className="hidden md:inline">
                  Centro de Operaciones de Red (NOC) · {orgName}
                </span>
              </div>
              <h1
                className={`${
                  tvMode
                    ? 'text-3xl md:text-4xl'
                    : 'text-[var(--text-display)] md:text-[var(--text-xl,1.25rem)]'
                } font-semibold tracking-tight mt-0.5 line-clamp-2`}
              >
                {downDevices.length > 0
                  ? `${downDevices.length} Equipo(s) Fuera de Línea`
                  : degradedDevices.length > 0
                  ? `${degradedDevices.length} Equipo(s) Degradados`
                  : 'Todos los Sistemas Operativos'}
              </h1>
              <p
                className={`${
                  tvMode ? 'text-sm' : 'text-xs'
                } text-[var(--text-muted)] mt-1 line-clamp-1 hidden sm:block`}
              >
                Guardia:{' '}
                {onDuty.length === 0
                  ? 'sin turno activo'
                  : onDuty.map((o) => o.full_name).join(' · ')}
              </p>
            </div>
          </div>

          {/* Phone: clock + SSE status on one compact row */}
          {!tvMode && (
            <div className="flex md:hidden w-full items-center justify-between gap-2">
              <div className="font-mono-num text-lg font-semibold leading-none tabular-nums">
                {clock.toLocaleTimeString('es-ES')}
              </div>
              <div className="text-xs text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    sseConnected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
                  }`}
                />
                {sseConnected ? 'Tiempo real' : 'Reconectando…'}
              </div>
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  onClick={onToggleSound}
                  title={soundEnabled ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
                  className="min-h-11 min-w-11 h-11 w-11 rounded-[var(--radius-panel)] btn-secondary inline-flex items-center justify-center cursor-pointer"
                >
                  <MorphIconToggle
                    icon={soundEnabled ? Volume2Icon : VolumeXIcon}
                    size={14}
                    className={soundEnabled ? 'text-emerald-500' : 'text-[var(--text-muted)]'}
                  />
                </button>
                <button
                  onClick={toggleFullscreen}
                  title="Pantalla completa (TV / Monitor NOC)"
                  className="min-h-11 h-11 px-3 rounded-[var(--radius-panel)] text-xs font-medium btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  TV
                </button>
              </div>
            </div>
          )}

          <div className={`${tvMode ? 'flex' : 'hidden md:flex'} items-center gap-2.5`}>
            <div className="text-right font-mono-num mr-1">
              <div
                className={`${
                  tvMode ? 'text-4xl sm:text-5xl' : 'text-xl'
                } font-semibold leading-none`}
              >
                {clock.toLocaleTimeString('es-ES')}
              </div>
              <div
                className={`${
                  tvMode ? 'text-sm' : 'text-xs'
                } text-[var(--text-muted)] mt-1 flex items-center justify-end gap-1.5`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    sseConnected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
                  }`}
                />
                {sseConnected ? 'Tiempo Real Activo' : 'Reconectando SSE...'}
              </div>
            </div>
            <button
              onClick={onToggleSound}
              title={soundEnabled ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
              className={`${
                tvMode ? 'h-10 w-10' : 'h-11 w-11 md:h-8 md:w-8'
              } rounded-[var(--radius-panel)] md:rounded-lg btn-secondary flex items-center justify-center cursor-pointer`}
            >
              <MorphIconToggle
                icon={soundEnabled ? Volume2Icon : VolumeXIcon}
                size={tvMode ? 16 : 14}
                className={soundEnabled ? 'text-emerald-500' : 'text-[var(--text-muted)]'}
              />
            </button>
            <button
              onClick={toggleFullscreen}
              title="Pantalla completa (TV / Monitor NOC)"
              className={`${
                tvMode ? 'h-10 px-4 text-sm btn-primary' : 'h-11 md:h-8 px-3 text-xs btn-secondary'
              } rounded-[var(--radius-panel)] md:rounded-lg inline-flex items-center gap-1.5 font-medium cursor-pointer`}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {isFullscreen ? 'Salir' : 'Pantalla TV'}
            </button>
          </div>
        </div>
      </div>

      {/* Big KPI Strip */}
      <div className={`shrink-0 grid grid-cols-2 lg:grid-cols-6 ${tvMode ? 'gap-4' : 'gap-3'}`}>
        <NocTile
          label="Salud Flota"
          value={`${healthyPct}%`}
          tone={healthyPct >= 95 ? 'ok' : 'warn'}
          large={tvMode}
        />
        <NocTile label="Online" value={String(overview?.online ?? 0)} tone="ok" large={tvMode} />
        <NocTile
          label="Offline"
          value={String(overview?.offline ?? 0)}
          tone={(overview?.offline ?? 0) > 0 ? 'crit' : 'neutral'}
          large={tvMode}
        />
        <NocTile
          label="Inalcanzables"
          value={String(overview?.unreachable ?? 0)}
          tone={(overview?.unreachable ?? 0) > 0 ? 'warn' : 'neutral'}
          large={tvMode}
        />
        <NocTile
          label="Degradados"
          value={String(overview?.degraded ?? 0)}
          tone={(overview?.degraded ?? 0) > 0 ? 'warn' : 'neutral'}
          large={tvMode}
        />
        <NocTile
          label="Hallazgos Seg."
          value={String(overview?.open_findings ?? 0)}
          tone={(overview?.open_findings ?? 0) > 0 ? 'warn' : 'neutral'}
          large={tvMode}
        />
      </div>

      {/* Main NOC Wallboard */}
      <div className="md:flex-1 md:min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Problematic Devices Grid */}
        <div className="lg:col-span-2 min-h-0 flex flex-col gap-3">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <h2
              className={`${
                tvMode ? 'text-base' : 'text-sm'
              } font-semibold uppercase tracking-wider text-[var(--text-muted)]`}
            >
              Equipos con Fallas o Degradación ({problemDevices.length})
            </h2>
            {tvMode && devicePageCount > 1 && (
              <span className="text-xs font-mono-num text-[var(--text-muted)]">
                Página {devicePage + 1}/{devicePageCount}
              </span>
            )}
          </div>

          {problemDevices.length === 0 ? (
            <div className="flex-1 min-h-0 surface-card rounded-2xl p-12 text-center border border-emerald-500/30 flex flex-col items-center justify-center">
              <div className="w-3 h-3 rounded-full bg-emerald-500 mx-auto mb-3" />
              <p
                className={`${
                  tvMode ? 'text-2xl' : 'text-lg'
                } font-semibold text-emerald-600 dark:text-emerald-400`}
              >
                Red 100% estable — Sin equipos caídos ni degradados
              </p>
              <p className={`${tvMode ? 'text-sm' : 'text-xs'} text-[var(--text-muted)] mt-1`}>
                Monitoreando {total} activos en tiempo real.
              </p>
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-hidden rounded-2xl">
              <div className="md:h-full md:min-h-0 md:overflow-y-auto overscroll-contain pr-1 md:[scrollbar-gutter:stable]">
                <div
                  className={`grid gap-3 ${
                    tvMode
                      ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
                      : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {visibleDevices.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => onSelectDevice(d.id)}
                      className={`p-3 rounded-[var(--radius-panel)] text-left transition-colors cursor-pointer border ${
                        d.status === 'offline'
                          ? 'bg-rose-500/5 border-rose-500/30 hover:bg-rose-500/10'
                          : d.status === 'unreachable'
                          ? 'bg-orange-500/5 border-orange-500/30 hover:bg-orange-500/10'
                          : 'bg-amber-500/5 border-amber-500/30 hover:bg-amber-500/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className={`${
                              tvMode ? 'text-lg' : 'text-base'
                            } font-bold truncate`}
                          >
                            {d.display_name}
                          </div>
                          <div
                            className={`${
                              tvMode ? 'text-sm' : 'text-xs'
                            } font-mono-num text-[var(--text-secondary)]`}
                          >
                            {d.ip_address} {d.site_name ? `· ${d.site_name}` : ''}
                          </div>
                        </div>
                        <StatusBadge status={d.status} pulse />
                      </div>
                      <div
                        className={`mt-3 flex items-center justify-between ${
                          tvMode ? 'text-sm' : 'text-xs'
                        } text-[var(--text-secondary)]`}
                      >
                        <DeviceTypeBadge type={d.device_type} />
                        <span className="font-mono-num">
                          {d.last_latency_ms != null
                            ? `${d.last_latency_ms.toFixed(1)} ms`
                            : 'Sin respuesta'}
                          {d.last_packet_loss_pct != null && d.last_packet_loss_pct > 0
                            ? ` · ${d.last_packet_loss_pct.toFixed(0)}% pérdida`
                            : ''}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Live Incident Feed */}
        <div className="min-h-0 flex flex-col gap-3">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <h2
              className={`${
                tvMode ? 'text-base' : 'text-sm'
              } font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-2`}
            >
              <ShieldAlert className="w-4 h-4 text-rose-500" />
              Incidentes Activos ({openIncidents.length})
            </h2>
            <div className="flex items-center gap-2">
              {tvMode && incidentPageCount > 1 && (
                <span className="text-xs font-mono-num text-[var(--text-muted)]">
                  {incidentPage + 1}/{incidentPageCount}
                </span>
              )}
              <SegmentedTabs
                tabs={[
                  { id: 'all', label: 'Todos' },
                  { id: 'mine', label: 'Míos' },
                  { id: 'unassigned', label: 'Sin dueño' },
                ]}
                value={ownerFilter}
                onChange={setOwnerFilter}
              />
            </div>
          </div>
          <div className="md:flex-1 md:min-h-0 surface-card rounded-2xl overflow-hidden flex flex-col">
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto overscroll-contain divide-y divide-[var(--border-hairline)] md:[scrollbar-gutter:stable]">
              {openIncidents.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {ownerFilter === 'mine'
                    ? 'No tienes incidentes asignados.'
                    : ownerFilter === 'unassigned'
                      ? 'No hay incidentes sin dueño.'
                      : 'Sin incidentes abiertos.'}
                </div>
              ) : (
                visibleIncidents.map((inc) => (
                  <div
                    key={inc.id}
                    className={`${
                      tvMode ? 'p-5 space-y-2' : 'p-3 space-y-1.5'
                    } hover:bg-[var(--bg-hover)]/60`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectIncident(inc.id)}
                      className="w-full text-left space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`${
                            tvMode ? 'text-sm' : 'text-xs'
                          } font-semibold truncate`}
                        >
                          {inc.device_name}
                        </span>
                        <CriticalityBadge criticality={inc.severity} />
                      </div>
                      <p
                        className={`${
                          tvMode ? 'text-sm' : 'text-xs'
                        } text-[var(--text-secondary)] line-clamp-2`}
                      >
                        {inc.title}
                      </p>
                      <div
                        className={`flex items-center justify-between ${
                          tvMode ? 'text-xs' : 'text-[10px]'
                        } font-mono-num text-[var(--text-muted)]`}
                      >
                        <span>
                          {inc.device_ip} · {inc.incident_type}
                          {inc.assigned_to_name
                            ? ` · ${inc.assigned_to === currentUserId ? 'tú' : inc.assigned_to_name}`
                            : ' · sin dueño'}
                        </span>
                        <span className="inline-flex items-center gap-2">
                          <SlaBadge
                            startedAt={inc.started_at}
                            resolvedAt={inc.resolved_at}
                            status={inc.status}
                            targetMinutes={minutesFor(inc.severity, slaTargets)}
                          />
                          <span>{formatRelativeTime(inc.started_at)}</span>
                        </span>
                      </div>
                      {inc.suppressed_children_count > 0 && (
                        <div className="text-[10px] px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 dark:text-orange-400 inline-block">
                          Causa raíz · {inc.suppressed_children_count} equipos dependientes
                          suprimidos
                        </div>
                      )}
                    </button>
                    {canOperate && !tvMode && (
                      <div className="flex flex-wrap gap-1.5">
                        {!inc.assigned_to && (
                          <button
                            type="button"
                            onClick={() => onClaim(inc.id)}
                            className="h-11 md:h-8 px-3 md:px-2.5 rounded-[var(--radius-panel)] md:rounded-lg text-xs md:text-[11px] font-medium btn-primary cursor-pointer"
                          >
                            Me lo llevo
                          </button>
                        )}
                        {inc.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => onAcknowledge(inc.id)}
                            className="h-11 md:h-8 px-3 md:px-2.5 rounded-[var(--radius-panel)] md:rounded-lg text-xs md:text-[11px] font-medium btn-secondary cursor-pointer"
                          >
                            Acusar recibo
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function NocTile({
  label,
  value,
  tone,
  large,
}: {
  label: string;
  value: string;
  tone: 'ok' | 'warn' | 'crit' | 'neutral';
  large?: boolean;
}) {
  const valCls =
    tone === 'crit'
      ? 'text-rose-600 dark:text-rose-400'
      : tone === 'warn'
      ? 'text-amber-600 dark:text-amber-400'
      : tone === 'ok'
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-[var(--text-primary)]';
  return (
    <div className={`surface-card rounded-[var(--radius-panel)] ${large ? 'p-5 space-y-2' : 'p-3 space-y-1.5'}`}>
      <div className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
        {label}
      </div>
      <div
        className={`${
          large ? 'text-4xl' : 'text-2xl'
        } font-semibold tracking-tight font-mono-num ${valCls}`}
      >
        {value}
      </div>
    </div>
  );
}
