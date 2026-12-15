import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Maximize2,
  Minimize2,
  ShieldAlert,
} from 'lucide-react';
import { Volume2 as Volume2Icon, VolumeX as VolumeXIcon } from 'lucide';
import { Button } from '../../components/ui/Button';
import { MorphIconToggle } from '../../components/ui/MorphIconToggle';
import { api } from '../../api/client';
import type { DeviceDto, FleetOverview, IncidentDto, OnDutyOperator } from '../../types';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatRelativeTime,
  StatusBadge,
} from '../../components/ui/Primitives';
import { PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import { SignalStrip } from '../../components/ui/SignalStrip';
import {
  DataRow,
  OperateRow,
  PanelShell,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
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

  const shellClass = tvMode
    ? 'h-full min-h-0 flex flex-col overflow-hidden gap-3'
    : undefined;

  const healthTone =
    downDevices.length > 0
      ? 'danger'
      : degradedDevices.length > 0 || (overview?.open_findings ?? 0) > 0
        ? 'warn'
        : 'ok';

  const nocTitle =
    downDevices.length > 0
      ? `${downDevices.length} equipo(s) fuera de línea`
      : degradedDevices.length > 0
        ? `${degradedDevices.length} equipo(s) degradados`
        : 'Todos los sistemas operativos';

  const guardiaDetail =
    onDuty.length === 0
      ? 'Sin turno activo registrado'
      : onDuty.map((o) => o.full_name).join(' · ');

  const inner = (
    <>
      {/* NOC Top Bar */}
      <div
        className={`shrink-0 surface-card rounded-[var(--radius-panel)] flex flex-col gap-1.5 md:gap-2 ${
          tvMode ? 'p-4 md:p-5' : 'px-2.5 py-2 md:px-3 md:py-2.5'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2 md:gap-2.5 min-w-0 flex-1">
            <div
              className={`${tvMode ? 'w-12 h-12' : 'w-8 h-8'} rounded-[var(--radius-control)] flex items-center justify-center shrink-0 ${
                downDevices.length > 0
                  ? 'status-chip status-chip-danger border'
                  : degradedDevices.length > 0
                  ? 'status-chip status-chip-warn border'
                  : 'status-chip status-chip-ok border'
              }`}
            >
              {downDevices.length > 0 ? (
                <AlertTriangle className={tvMode ? 'w-6 h-6' : 'w-4 h-4'} />
              ) : (
                <Activity className={tvMode ? 'w-6 h-6' : 'w-4 h-4'} />
              )}
            </div>
            <div className="min-w-0">
              {/* Desktop / TV eyebrow — phone topbar already says «NOC» */}
              <div
                className={`${tvMode ? '' : 'hidden md:block '}text-[length:var(--type-caption)] uppercase tracking-wide text-[var(--text-muted)] font-medium line-clamp-1`}
              >
                Centro de Operaciones de Red (NOC) · {orgName}
              </div>
              <h1
                className={`${
                  tvMode
                    ? 'text-2xl md:text-3xl'
                    : 'text-[length:var(--type-body)] md:text-[length:var(--type-title)]'
                } font-semibold tracking-tight ${tvMode ? 'mt-0.5' : ''} line-clamp-2 leading-snug`}
              >
                {downDevices.length > 0
                  ? `${downDevices.length} Equipo(s) Fuera de Línea`
                  : degradedDevices.length > 0
                  ? `${degradedDevices.length} Equipo(s) Degradados`
                  : 'Todos los Sistemas Operativos'}
              </h1>
              <p
                className={`${
                  tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-caption)]'
                } text-[var(--text-muted)] mt-0.5 line-clamp-1 hidden md:block`}
              >
                Guardia:{' '}
                {onDuty.length === 0
                  ? 'sin turno activo'
                  : onDuty.map((o) => o.full_name).join(' · ')}
              </p>
            </div>
          </div>

          {/* Phone: clock + SSE + sound/TV */}
          {!tvMode && (
            <div className="flex md:hidden w-full items-center gap-1.5">
              <div className="font-mono-num text-[length:var(--type-label)] font-semibold leading-none tabular-nums shrink-0">
                {clock.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </div>
              <div className="text-[length:var(--type-caption)] text-[var(--text-muted)] inline-flex items-center gap-1 min-w-0 truncate">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    sseConnected
                      ? 'bg-[var(--status-ok-fg)]'
                      : 'bg-[var(--status-warn-fg)] animate-pulse'
                  }`}
                />
                <span className="truncate">{sseConnected ? 'En vivo' : 'Reconectando…'}</span>
              </div>
              <div className="flex items-center gap-1 ml-auto shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="!px-0 w-11"
                  onClick={onToggleSound}
                  title={soundEnabled ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
                  aria-label={soundEnabled ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
                >
                  <MorphIconToggle
                    icon={soundEnabled ? Volume2Icon : VolumeXIcon}
                    size={14}
                    className={
                      soundEnabled
                        ? 'text-[var(--status-ok-fg)]'
                        : 'text-[var(--text-muted)]'
                    }
                  />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="px-2"
                  onClick={toggleFullscreen}
                  title="Pantalla completa (TV / Monitor NOC)"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  TV
                </Button>
              </div>
            </div>
          )}

          <div className={`${tvMode ? 'flex' : 'hidden md:flex'} items-center gap-2`}>
            <div className="text-right font-mono-num mr-1">
              <div
                className={`${
                  tvMode ? 'text-3xl sm:text-4xl' : 'text-[length:var(--type-title)]'
                } font-semibold leading-none`}
              >
                {clock.toLocaleTimeString('es-ES')}
              </div>
              <div
                className={`${
                  tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-caption)]'
                } text-[var(--text-muted)] mt-0.5 flex items-center justify-end gap-1.5`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    sseConnected
                      ? 'bg-[var(--status-ok-fg)]'
                      : 'bg-[var(--status-warn-fg)] animate-pulse'
                  }`}
                />
                {sseConnected ? 'Tiempo Real Activo' : 'Reconectando SSE...'}
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size={tvMode ? 'md' : 'sm'}
              className={tvMode ? 'w-10 px-0' : 'w-11 px-0 md:w-7'}
              onClick={onToggleSound}
              title={soundEnabled ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
              aria-label={soundEnabled ? 'Silenciar alarma sonora' : 'Activar alarma sonora'}
            >
              <MorphIconToggle
                icon={soundEnabled ? Volume2Icon : VolumeXIcon}
                size={tvMode ? 16 : 14}
                className={
                  soundEnabled ? 'text-[var(--status-ok-fg)]' : 'text-[var(--text-muted)]'
                }
              />
            </Button>
            <Button
              type="button"
              variant={tvMode ? 'primary' : 'secondary'}
              size={tvMode ? 'md' : 'sm'}
              className={tvMode ? 'px-4' : undefined}
              onClick={toggleFullscreen}
              title="Pantalla completa (TV / Monitor NOC)"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {isFullscreen ? 'Salir' : 'Pantalla TV'}
            </Button>
          </div>
        </div>
      </div>

      {/* KPI strip — same hierarchy as Overview (health + what broke) */}
      {tvMode ? (
        <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <NocTile
            label="Salud Flota"
            value={`${healthyPct}%`}
            tone={
              downDevices.length > 0 ? 'crit' : degradedDevices.length > 0 ? 'warn' : 'ok'
            }
            large
          />
          <NocTile
            label="Offline"
            value={String((overview?.offline ?? 0) + (overview?.unreachable ?? 0))}
            tone={(overview?.offline ?? 0) + (overview?.unreachable ?? 0) > 0 ? 'crit' : 'neutral'}
            large
          />
          <NocTile
            label="Degradados"
            value={String(overview?.degraded ?? 0)}
            tone={(overview?.degraded ?? 0) > 0 ? 'warn' : 'neutral'}
            large
          />
          <NocTile
            label="Hallazgos"
            value={String(overview?.open_findings ?? 0)}
            tone={(overview?.open_findings ?? 0) > 0 ? 'warn' : 'neutral'}
            large
          />
        </div>
      ) : (
        <>
          <PageSituation
            eyebrow={`NOC · ${orgName}`}
            title={nocTitle}
            detail={`Guardia: ${guardiaDetail}`}
            ring={{ pct: healthyPct, tone: healthTone }}
            chips={[
              {
                label: 'Offline',
                value: (overview?.offline ?? 0) + (overview?.unreachable ?? 0),
                tone:
                  (overview?.offline ?? 0) + (overview?.unreachable ?? 0) > 0 ? 'danger' : 'ok',
              },
              {
                label: 'Incidentes',
                value: openIncidents.length,
                tone: openIncidents.length > 0 ? 'warn' : 'neutral',
              },
              {
                label: 'SSE',
                value: sseConnected ? 'En vivo' : '…',
                tone: sseConnected ? 'ok' : 'warn',
              },
            ]}
          />
          <SignalStrip
            items={[
              {
                id: 'noc-online',
                kind: 'kpi',
                label: 'Online',
                value: String(overview?.online ?? 0),
                accent: 'ok',
              },
              {
                id: 'noc-offline',
                kind: 'kpi',
                label: 'Offline / inalcanzables',
                value: String((overview?.offline ?? 0) + (overview?.unreachable ?? 0)),
                accent:
                  (overview?.offline ?? 0) + (overview?.unreachable ?? 0) > 0 ? 'danger' : 'neutral',
              },
              {
                id: 'noc-degraded',
                kind: 'kpi',
                label: 'Degradados',
                value: String(overview?.degraded ?? 0),
                accent: (overview?.degraded ?? 0) > 0 ? 'warn' : 'neutral',
              },
              {
                id: 'noc-findings',
                kind: 'kpi',
                label: 'Hallazgos',
                value: String(overview?.open_findings ?? 0),
                accent: (overview?.open_findings ?? 0) > 0 ? 'warn' : 'neutral',
              },
            ]}
          />
        </>
      )}

      {/* Main NOC Wallboard */}
      <div className={`md:flex-1 md:min-h-0 grid grid-cols-1 lg:grid-cols-3 ${tvMode ? 'gap-3' : 'gap-2 md:gap-2.5'}`}>
        {/* Problematic Devices Grid */}
        {tvMode ? (
        <div className="lg:col-span-2 min-h-0 flex flex-col gap-1.5 md:gap-2">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <h2
              className={`${
                tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-caption)]'
              } font-semibold uppercase tracking-wider text-[var(--text-muted)]`}
            >
              Equipos con Fallas o Degradación ({problemDevices.length})
            </h2>
            {tvMode && devicePageCount > 1 && (
              <span className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                Página {devicePage + 1}/{devicePageCount}
              </span>
            )}
          </div>

          {problemDevices.length === 0 ? (
            <div className="surface-card rounded-[var(--radius-panel)] px-3 py-3 md:py-4 text-left border border-[var(--status-ok-fg)]/25 flex flex-col md:flex-1 md:min-h-0 md:justify-center">
              <p
                className={`${
                  tvMode ? 'text-xl' : 'text-[length:var(--type-body)]'
                } font-semibold text-[var(--status-ok-fg)]`}
              >
                Red 100% estable — sin equipos caídos ni degradados
              </p>
              <p className={`${tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-caption)]'} text-[var(--text-muted)] mt-0.5`}>
                Monitoreando {total} activos en tiempo real.
              </p>
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-hidden">
              <div className="md:h-full md:min-h-0 md:overflow-y-auto overscroll-contain pr-0.5 md:[scrollbar-gutter:stable]">
                <div
                  className={`grid ${tvMode ? 'gap-2.5' : 'gap-1.5 md:gap-2'} ${
                    tvMode
                      ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
                      : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {visibleDevices.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onSelectDevice(d.id)}
                      className={`${tvMode ? 'p-3' : 'px-3 py-2'} rounded-[var(--radius-panel)] text-left transition-colors cursor-pointer border min-h-11 ${
                        d.status === 'offline'
                          ? 'bg-[var(--status-danger-bg)] border-[var(--status-danger-fg)]/30 hover:opacity-90'
                          : d.status === 'unreachable'
                          ? 'bg-[var(--status-warn-bg)] border-[var(--status-warn-fg)]/30 hover:opacity-90'
                          : 'bg-[var(--status-warn-bg)] border-[var(--status-warn-fg)]/25 hover:opacity-90'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className={`${
                              tvMode ? 'text-lg' : 'text-[length:var(--type-body)]'
                            } font-semibold truncate`}
                          >
                            {d.display_name}
                          </div>
                          <div
                            className={`${
                              tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-caption)]'
                            } font-mono-num text-[var(--text-secondary)]`}
                          >
                            {d.ip_address} {d.site_name ? `· ${d.site_name}` : ''}
                          </div>
                        </div>
                        <StatusBadge status={d.status} pulse />
                      </div>
                      <div
                        className={`mt-1.5 flex items-center justify-between ${
                          tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-caption)]'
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
        ) : (
        <PanelShell
          className="lg:col-span-2"
          fill={problemDevices.length > 0}
          title="Equipos con fallas o degradación"
          count={problemDevices.length}
          bodyClassName={problemDevices.length > 0 ? 'divide-y divide-[var(--border-hairline)]' : ''}
        >
          {problemDevices.length === 0 ? (
            <div className="px-3 py-3 md:py-4 text-left border border-[var(--status-ok-fg)]/25 m-3 rounded-[var(--radius-panel)]">
              <p className="text-[length:var(--type-body)] font-semibold text-[var(--status-ok-fg)]">
                Red 100% estable — sin equipos caídos ni degradados
              </p>
              <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
                Monitoreando {total} activos en tiempo real.
              </p>
            </div>
          ) : (
            problemDevices.map((d) => {
              const down = d.status === 'offline' || d.status === 'unreachable';
              const loss = d.last_packet_loss_pct;
              return (
                <OperateRow
                  key={d.id}
                  onClick={() => onSelectDevice(d.id)}
                  leading={<StatusBadge status={d.status} pulse />}
                  title={d.display_name}
                  chips={
                    down ? (
                      <span className="status-chip status-chip-danger font-semibold uppercase">
                        {d.status === 'unreachable' ? 'Inalcanzable' : 'Offline'}
                      </span>
                    ) : (
                      <span className="status-chip status-chip-warn font-semibold uppercase">
                        Degradado
                      </span>
                    )
                  }
                  meta={
                    <>
                      <span className="font-mono-num">{d.ip_address}</span>
                      {d.site_name && <span>{d.site_name}</span>}
                      <DeviceTypeBadge type={d.device_type} />
                    </>
                  }
                  metric={
                    <div className="text-[length:var(--type-caption)] font-mono-num font-medium text-right">
                      {down
                        ? 'Sin respuesta'
                        : d.last_latency_ms != null
                          ? `${d.last_latency_ms.toFixed(1)} ms`
                          : '—'}
                      {!down && loss != null && loss > 0 ? (
                        <div className="text-[var(--status-warn-fg)]">{loss.toFixed(0)}% pérdida</div>
                      ) : null}
                    </div>
                  }
                />
              );
            })
          )}
        </PanelShell>
        )}

        {/* Live Incident Feed */}
        {tvMode ? (
        <div className="min-h-0 flex flex-col gap-1.5 md:gap-2">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <h2
              className={`${
                tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-caption)]'
              } font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5`}
            >
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-danger-fg)]" />
              Incidentes Activos ({openIncidents.length})
            </h2>
            <div className="flex items-center gap-2">
              {tvMode && incidentPageCount > 1 && (
                <span className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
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
          <div className="md:flex-1 md:min-h-0 surface-card rounded-[var(--radius-panel)] overflow-hidden flex flex-col">
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto overscroll-contain md:[scrollbar-gutter:stable]">
              {openIncidents.length === 0 ? (
                <div className="px-3 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
                  {ownerFilter === 'mine'
                    ? 'No tienes incidentes asignados.'
                    : ownerFilter === 'unassigned'
                      ? 'No hay incidentes sin dueño.'
                      : 'Sin incidentes abiertos.'}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {visibleIncidents.map((inc) => (
                    <DataRow
                      key={inc.id}
                      className={tvMode ? '!px-4 !py-3' : undefined}
                    >
                      <div className={tvMode ? 'space-y-1.5' : 'space-y-1'}>
                        <button
                          type="button"
                          onClick={() => onSelectIncident(inc.id)}
                          className="w-full text-left space-y-0.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`${
                                tvMode ? 'text-[length:var(--type-label)]' : 'text-[length:var(--type-body)]'
                              } font-semibold truncate`}
                            >
                              {inc.device_name}
                            </span>
                            <CriticalityBadge criticality={inc.severity} />
                          </div>
                          <p
                            className={`text-[length:var(--type-label)] text-[var(--text-secondary)] ${
                              tvMode ? 'line-clamp-2' : 'line-clamp-1'
                            }`}
                          >
                            {inc.title}
                          </p>
                          <div className="flex items-center justify-between gap-2 text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                            <span className="truncate">
                              {inc.device_ip} · {inc.incident_type}
                              {inc.assigned_to_name
                                ? ` · ${inc.assigned_to === currentUserId ? 'tú' : inc.assigned_to_name}`
                                : ' · sin dueño'}
                            </span>
                            <span className="inline-flex items-center gap-2 shrink-0">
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
                            <div className="text-[length:var(--type-caption)] px-1.5 py-px rounded bg-[var(--status-warn-bg)] text-[var(--status-warn-fg)] inline-block">
                              Causa raíz · {inc.suppressed_children_count} equipos dependientes
                              suprimidos
                            </div>
                          )}
                        </button>
                        {canOperate && !tvMode && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {!inc.assigned_to && (
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={() => onClaim(inc.id)}
                              >
                                Me lo llevo
                              </Button>
                            )}
                            {inc.status === 'open' && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => onAcknowledge(inc.id)}
                              >
                                Acusar recibo
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </DataRow>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        ) : (
        <PanelShell
          className="min-h-0 md:flex-1"
          fill={openIncidents.length > 0}
          title={
            <span className="inline-flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-danger-fg)]" />
              Incidentes activos
            </span>
          }
          count={openIncidents.length}
          action={
            <SegmentedTabs
              tabs={[
                { id: 'all', label: 'Todos' },
                { id: 'mine', label: 'Míos' },
                { id: 'unassigned', label: 'Sin dueño' },
              ]}
              value={ownerFilter}
              onChange={setOwnerFilter}
            />
          }
          bodyClassName={openIncidents.length > 0 ? 'divide-y divide-[var(--border-hairline)]' : ''}
        >
          {openIncidents.length === 0 ? (
            <div className="px-3 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
              {ownerFilter === 'mine'
                ? 'No tienes incidentes asignados.'
                : ownerFilter === 'unassigned'
                  ? 'No hay incidentes sin dueño.'
                  : 'Sin incidentes abiertos.'}
            </div>
          ) : (
            openIncidents.map((inc) => (
              <OperateRow
                key={inc.id}
                onClick={() => onSelectIncident(inc.id)}
                title={inc.device_name}
                chips={
                  <>
                    <CriticalityBadge criticality={inc.severity} />
                    <SlaBadge
                      startedAt={inc.started_at}
                      resolvedAt={inc.resolved_at}
                      status={inc.status}
                      targetMinutes={minutesFor(inc.severity, slaTargets)}
                    />
                  </>
                }
                meta={
                  <>
                    <span className="line-clamp-1 text-[var(--text-secondary)] font-sans font-normal">
                      {inc.title}
                    </span>
                    <span>
                      {inc.device_ip} · {inc.incident_type}
                      {inc.assigned_to_name
                        ? ` · ${inc.assigned_to === currentUserId ? 'tú' : inc.assigned_to_name}`
                        : ' · sin dueño'}
                    </span>
                    {inc.suppressed_children_count > 0 && (
                      <span className="status-chip status-chip-warn">
                        Causa raíz · {inc.suppressed_children_count} suprimidos
                      </span>
                    )}
                  </>
                }
                metric={
                  <span className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                    {formatRelativeTime(inc.started_at)}
                  </span>
                }
                actions={
                  canOperate ? (
                    <>
                      {!inc.assigned_to && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => onClaim(inc.id)}
                        >
                          Me lo llevo
                        </Button>
                      )}
                      {inc.status === 'open' && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onAcknowledge(inc.id)}
                        >
                          Acusar recibo
                        </Button>
                      )}
                    </>
                  ) : undefined
                }
              />
            ))
          )}
        </PanelShell>
        )}
      </div>
    </>
  );

  if (tvMode) {
    return <div className={shellClass}>{inner}</div>;
  }

  return <PageRoot>{inner}</PageRoot>;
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
      ? 'text-[var(--status-danger-fg)]'
      : tone === 'warn'
      ? 'text-[var(--status-warn-fg)]'
      : tone === 'ok'
      ? 'text-[var(--status-ok-fg)]'
      : 'text-[var(--text-primary)]';
  return (
    <div
      className={`surface-card rounded-[var(--radius-panel)] ${
        large ? 'px-3 py-2.5 space-y-1' : 'px-2.5 py-1.5 space-y-0.5'
      }`}
    >
      <div className="text-[length:var(--type-caption)] font-medium uppercase tracking-wide text-[var(--text-muted)] truncate leading-none">
        {label}
      </div>
      <div
        className={`${
          large
            ? 'text-3xl'
            : 'text-[length:var(--type-body)] md:text-[length:var(--type-title)]'
        } font-semibold tracking-tight font-mono-num leading-none ${valCls}`}
      >
        {value}
      </div>
    </div>
  );
}
