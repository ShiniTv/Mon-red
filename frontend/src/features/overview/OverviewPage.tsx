import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  MoreHorizontal,
  Plus,
  Radar,
  RefreshCw,
  Router,
  Server,
  ShieldAlert,
} from 'lucide-react';
import type { DeviceDto, FleetOverview, IncidentDto } from '../../types';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatRelativeTime,
  StatusBadge,
} from '../../components/ui/Primitives';
import { Button, IconButton } from '../../components/ui/Button';
import { DropdownMenu } from '../../components/ui/DropdownMenu';
import { EmptyWorkbench, PageRoot } from '../../components/ui/EmptyWorkbench';
import type { HealthRingTone } from '../../components/ui/HealthRing';
import { PageSituation } from '../../components/ui/PageSituation';
import { SignalStrip } from '../../components/ui/SignalStrip';
import {
  OperateRow,
  PageHeader,
  PanelShell,
} from '../../components/ui/ResponsiveData';
import {
  WorkbenchGrid,
  WorkbenchMain,
  WorkbenchRail,
} from '../../components/ui/WorkbenchGrid';

function healthTone(opts: {
  offline: number;
  degraded: number;
  unreachable: number;
  findings: number;
  openIncidents: number;
}): HealthRingTone {
  if (opts.offline > 0 || opts.openIncidents > 0) return 'danger';
  if (opts.degraded > 0 || opts.unreachable > 0 || opts.findings > 0) return 'warn';
  return 'ok';
}

export function OverviewPage({
  overview,
  devices,
  incidents,
  canOperate,
  onCheckAll,
  onOpenNewDevice,
  onOpenScanner,
  onSelectDevice,
  onSelectIncident,
  onOpenIncidents,
}: {
  overview: FleetOverview | null;
  devices: DeviceDto[];
  incidents: IncidentDto[];
  canOperate: boolean;
  onCheckAll: () => void;
  onOpenNewDevice: () => void;
  onOpenScanner: () => void;
  onSelectDevice: (id: string) => void;
  onSelectIncident?: (id: string) => void;
  onOpenIncidents: () => void;
}) {
  const total = overview?.total ?? 0;
  const online = overview?.online ?? 0;
  const degraded = overview?.degraded ?? 0;
  const offline = overview?.offline ?? 0;
  const unreachable = overview?.unreachable ?? 0;
  const findings = overview?.open_findings ?? 0;

  const onlinePct =
    total > 0 ? Math.round(((online + degraded) / total) * 100) : 0;

  const [latencyHistory, setLatencyHistory] = useState<number[]>([]);
  const [offlineHistory, setOfflineHistory] = useState<number[]>([]);
  const [findingsHistory, setFindingsHistory] = useState<number[]>([]);

  useEffect(() => {
    if (overview?.avg_latency_ms != null && Number.isFinite(overview.avg_latency_ms)) {
      setLatencyHistory((prev) => [...prev.slice(-31), overview.avg_latency_ms!]);
    }
  }, [overview?.avg_latency_ms]);

  useEffect(() => {
    if (!overview) return;
    setOfflineHistory((prev) => [...prev.slice(-31), offline + unreachable]);
    setFindingsHistory((prev) => [...prev.slice(-31), findings]);
  }, [overview, offline, unreachable, findings]);

  const criticalDevices = useMemo(
    () =>
      devices.filter(
        (d) =>
          d.criticality === 'critical' ||
          d.device_type === 'server' ||
          d.device_type === 'router' ||
          d.device_type === 'firewall' ||
          d.status === 'offline' ||
          d.status === 'unreachable'
      ),
    [devices]
  );

  const openIncidents = useMemo(
    () => incidents.filter((i) => i.status !== 'resolved'),
    [incidents]
  );

  const inventoryEmpty = devices.length === 0;
  const criticalEmpty = criticalDevices.length === 0;
  const incidentsEmpty = openIncidents.length === 0;

  const tone = healthTone({
    offline,
    degraded,
    unreachable,
    findings,
    openIncidents: openIncidents.length,
  });

  const toneLabel =
    tone === 'danger' ? 'Atención requerida' : tone === 'warn' ? 'Degradado' : 'Estable';

  const actions = canOperate && !inventoryEmpty && (
    <div className="flex items-center gap-2 justify-end">
      <Button type="button" variant="primary" size="md" onClick={onCheckAll}>
        <RefreshCw className="w-3.5 h-3.5" />
        Verificar
      </Button>
      <DropdownMenu
        label="Más acciones"
        trigger={
          <IconButton label="Más acciones">
            <MoreHorizontal className="w-4 h-4" />
          </IconButton>
        }
        items={[
          { id: 'register', label: 'Registrar equipo', onSelect: onOpenNewDevice },
          { id: 'audit', label: 'Auditar / descubrir red', onSelect: onOpenScanner },
        ]}
      />
    </div>
  );

  const fillWorkbench = !criticalEmpty || !incidentsEmpty || inventoryEmpty;

  return (
    <PageRoot>
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Resumen de Red"
          subtitle="Estado operativo de red, servidores y seguridad."
          actions={actions || undefined}
        />
      </div>

      {canOperate && !inventoryEmpty && (
        <div className="md:hidden shrink-0 flex items-center justify-end gap-2">{actions}</div>
      )}

      <PageSituation
        eyebrow="Salud de flota"
        title={inventoryEmpty ? 'Sin inventario' : toneLabel}
        detail={
          inventoryEmpty
            ? 'Registra o descubre equipos para ver disponibilidad.'
            : `${online} online · ${degraded} degr. · ${offline + unreachable} caídos · ${total} total`
        }
        ring={{ pct: total > 0 ? onlinePct : 0, tone: inventoryEmpty ? 'ok' : tone }}
        ringValue={inventoryEmpty ? '—' : undefined}
        chips={[
          {
            label: 'Offline',
            value: offline + unreachable,
            tone: offline + unreachable > 0 ? 'danger' : 'ok',
          },
          {
            label: 'Hallazgos',
            value: findings,
            tone: findings > 0 ? 'warn' : 'neutral',
            onClick: findings > 0 ? onOpenScanner : undefined,
          },
          {
            label: 'Incidentes',
            value: openIncidents.length,
            tone: openIncidents.length > 0 ? 'danger' : 'ok',
            onClick: onOpenIncidents,
          },
        ]}
      />

      <SignalStrip
        items={[
          {
            id: 'offline',
            kind: 'spark',
            label: 'Offline / inalcanzables',
            points: offlineHistory.length ? offlineHistory : [offline + unreachable],
            tone: offline + unreachable > 0 ? 'danger' : 'ok',
            empty: 'Sin serie aún',
          },
          {
            id: 'latency',
            kind: 'spark',
            label: 'Latencia media',
            unit: ' ms',
            points: latencyHistory.length
              ? latencyHistory
              : overview?.avg_latency_ms != null
                ? [overview.avg_latency_ms]
                : [],
            tone: 'info',
            empty: 'Sin muestras de latencia',
          },
          {
            id: 'findings',
            kind: 'spark',
            label: 'Hallazgos de seguridad',
            points: findingsHistory.length ? findingsHistory : [findings],
            tone: findings > 0 ? 'warn' : 'neutral',
            empty: 'Sin serie aún',
          },
        ]}
      />

      <WorkbenchGrid layout="main-rail" fill={fillWorkbench}>
        <WorkbenchMain className={fillWorkbench ? 'md:h-full md:min-h-0 flex flex-col' : ''}>
          <PanelShell
            className={fillWorkbench ? 'md:flex-1 md:min-h-0' : ''}
            fill={!criticalEmpty || inventoryEmpty}
            title="Infraestructura crítica"
            subtitle="Routers, firewalls, servidores y fallas activas"
            count={
              <span className="inline-flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                  <Router className="w-3 h-3" />
                  {overview?.network_online ?? 0}/{overview?.network_total ?? 0}
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                  <Server className="w-3 h-3" />
                  {overview?.servers_online ?? 0}/{overview?.servers_total ?? 0}
                </span>
                <span className="font-mono-num">{criticalDevices.length}</span>
              </span>
            }
            bodyClassName={criticalEmpty ? '' : 'divide-y divide-[var(--border-hairline)]'}
          >
            {criticalEmpty ? (
              inventoryEmpty ? (
                <EmptyWorkbench
                  icon={<Radar className="w-5 h-5 text-[var(--accent-bg)]" />}
                  title="Empieza por descubrir la red"
                  detail="Escanea la subred o registra un equipo crítico a mano. El resumen se llena solo con el inventario."
                  actions={
                    canOperate ? (
                      <>
                        <Button type="button" variant="primary" size="md" onClick={onOpenScanner}>
                          <Radar className="w-3.5 h-3.5" />
                          Descubrir red
                        </Button>
                        <Button type="button" variant="secondary" size="md" onClick={onOpenNewDevice}>
                          <Plus className="w-3.5 h-3.5" />
                          Añadir equipo
                        </Button>
                      </>
                    ) : undefined
                  }
                />
              ) : (
                <EmptyWorkbench
                  title="Sin equipos críticos"
                  detail={`${devices.length} en inventario.`}
                />
              )
            ) : (
              criticalDevices.map((d) => {
                const loss = d.last_packet_loss_pct;
                const down = d.status === 'offline' || d.status === 'unreachable';
                return (
                  <OperateRow
                    key={d.id}
                    onClick={() => onSelectDevice(d.id)}
                    leading={<StatusBadge status={d.status} pulse />}
                    title={
                      <span className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="truncate">{d.display_name}</span>
                        <CriticalityBadge criticality={d.criticality} />
                      </span>
                    }
                    chips={
                      down ? (
                        <span className="status-chip status-chip-danger font-semibold uppercase">
                          {d.status === 'unreachable' ? 'Inalcanzable' : 'Offline'}
                        </span>
                      ) : d.status === 'degraded' ? (
                        <span className="status-chip status-chip-warn font-semibold uppercase">
                          Degradado
                        </span>
                      ) : (
                        <span className="status-chip status-chip-ok font-semibold uppercase">
                          Normal
                        </span>
                      )
                    }
                    meta={
                      <>
                        <span>{d.ip_address}</span>
                        <DeviceTypeBadge type={d.device_type} />
                        {d.site_name && <span className="hidden sm:inline">{d.site_name}</span>}
                      </>
                    }
                    metric={
                      <div>
                        <div
                          className={`text-[length:var(--type-caption)] font-mono-num font-medium ${
                            down
                              ? 'text-[var(--status-danger-fg)]'
                              : loss != null && loss > 0
                                ? 'text-[var(--status-warn-fg)]'
                                : ''
                          }`}
                        >
                          {down
                            ? loss != null && loss >= 100
                              ? '100% loss'
                              : 'Sin respuesta'
                            : d.last_latency_ms != null
                              ? `${d.last_latency_ms.toFixed(1)} ms`
                              : '—'}
                          {!down && loss != null && loss > 0
                            ? ` · ${loss.toFixed(0)}% loss`
                            : ''}
                        </div>
                        <div className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                          {formatRelativeTime(d.last_checked_at)}
                        </div>
                      </div>
                    }
                  />
                );
              })
            )}
          </PanelShell>
        </WorkbenchMain>

        <WorkbenchRail className={fillWorkbench ? 'md:h-full md:min-h-0 flex flex-col' : ''}>
          <PanelShell
            className={fillWorkbench ? 'md:flex-1 md:min-h-0' : ''}
            fill={!incidentsEmpty || inventoryEmpty}
            title={
              <span className="inline-flex items-center gap-2">
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 ${
                    openIncidents.length > 0
                      ? 'text-[var(--status-danger-fg)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                />
                Incidentes activos
              </span>
            }
            action={
              <button
                type="button"
                onClick={onOpenIncidents}
                className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 px-1.5 -mr-1 rounded-[var(--radius-control)] text-[length:var(--type-caption)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center gap-0.5 cursor-pointer touch-manipulation shrink-0"
              >
                Ver todos
                <ArrowUpRight className="w-3 h-3" />
              </button>
            }
            bodyClassName={incidentsEmpty ? '' : 'divide-y divide-[var(--border-hairline)]'}
          >
            {incidentsEmpty ? (
              <EmptyWorkbench
                icon={<ShieldAlert className="w-5 h-5 text-[var(--status-ok-fg)]" />}
                title="Sistemas estables"
                detail="No hay incidentes sin resolver."
              />
            ) : (
              openIncidents.map((inc) => (
                <OperateRow
                  key={inc.id}
                  onClick={() =>
                    onSelectIncident ? onSelectIncident(inc.id) : onSelectDevice(inc.device_id)
                  }
                  title={inc.device_name}
                  chips={<CriticalityBadge criticality={inc.severity} />}
                  meta={
                    <>
                      <span className="line-clamp-1 text-[var(--text-secondary)] font-sans font-normal">
                        {inc.title}
                      </span>
                      <span>
                        {inc.device_ip} · {inc.incident_type}
                      </span>
                      <span>{formatRelativeTime(inc.started_at)}</span>
                    </>
                  }
                />
              ))
            )}
          </PanelShell>
        </WorkbenchRail>
      </WorkbenchGrid>
    </PageRoot>
  );
}
