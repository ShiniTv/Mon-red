import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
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
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/ResponsiveData';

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
  const onlinePct =
    total > 0 ? Math.round((((overview?.online ?? 0) + (overview?.degraded ?? 0)) / total) * 100) : 0;

  const criticalDevices = devices.filter(
    (d) =>
      d.criticality === 'critical' ||
      d.device_type === 'server' ||
      d.device_type === 'router' ||
      d.device_type === 'firewall' ||
      d.status === 'offline' ||
      d.status === 'unreachable'
  );
  const openIncidents = incidents.filter((i) => i.status !== 'resolved');

  return (
    <div className="h-full min-h-0 flex flex-col overflow-y-auto md:overflow-hidden gap-4 md:gap-5 overscroll-contain [scrollbar-gutter:stable]">
      <PageHeader
        title="Resumen de Red"
        subtitle="Estado operativo en tiempo real de infraestructura de red, servidores, estaciones y seguridad."
        actions={
          canOperate ? (
            <div className="flex flex-col gap-2 w-full md:flex-row md:w-auto md:items-center">
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={onOpenNewDevice}
                className="w-full md:w-auto md:order-3"
              >
                <Plus className="w-3.5 h-3.5" />
                Registrar equipo
              </Button>
              <div className="grid grid-cols-2 gap-2 md:contents">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={onCheckAll}
                  className="w-full md:w-auto"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Verificar
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={onOpenScanner}
                  className="w-full md:w-auto"
                >
                  <Radar className="w-3.5 h-3.5" />
                  Auditar
                </Button>
              </div>
            </div>
          ) : undefined
        }
      />

      {/* KPI Strip */}
      <div className="shrink-0 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiCard
          label="Disponibilidad"
          value={total > 0 ? `${onlinePct}%` : '—'}
          detail={`${overview?.online ?? 0} online · ${overview?.degraded ?? 0} degradados`}
          accent="emerald"
        />
        <KpiCard
          label="Offline / Inalc."
          value={`${overview?.offline ?? 0}${(overview?.unreachable ?? 0) > 0 ? ` (+${overview?.unreachable})` : ''}`}
          detail={overview?.offline ? 'Requiere atención' : 'Sin caídas activas'}
          accent={overview?.offline ? 'rose' : 'neutral'}
        />
        <KpiCard
          label="Latencia Media"
          value={overview?.avg_latency_ms != null ? `${overview.avg_latency_ms} ms` : '—'}
          detail="Promedio ICMP / TCP"
        />
        <KpiCard
          label="Red / Core"
          value={`${overview?.network_online ?? 0}/${overview?.network_total ?? 0}`}
          detail="Routers, switches, FW, AP"
          icon={<Router className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
        />
        <KpiCard
          label="Servidores / PC"
          value={`${overview?.servers_online ?? 0}/${overview?.servers_total ?? 0}`}
          detail={`PCs: ${overview?.workstations_online ?? 0}/${overview?.workstations_total ?? 0}`}
          icon={<Server className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
        />
        <KpiCard
          label="Hallazgos Seg."
          value={String(overview?.open_findings ?? 0)}
          detail={overview?.open_findings ? 'Intrusos / cambios red' : 'Red íntegra'}
          accent={overview?.open_findings ? 'amber' : 'neutral'}
          icon={<ShieldAlert className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
        />
      </div>

      {/* Two-column main content — page scrolls on mobile; panels scroll on md+ */}
      <div className="md:flex-1 md:min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6">
        {/* Critical & Server Spotlight */}
        <div className="lg:col-span-2 surface-card rounded-[var(--radius-panel)] overflow-hidden flex flex-col md:min-h-0">
          <div className="shrink-0 px-4 md:px-5 py-3 md:py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[var(--text-body)] font-semibold line-clamp-2">Infraestructura crítica</h2>
              <p className="hidden md:block text-[var(--text-caption)] text-[var(--text-muted)]">
                Routers, firewalls, servidores y equipos con fallas activas
              </p>
            </div>
            <span className="text-[var(--text-caption)] font-mono-num text-[var(--text-muted)] shrink-0">
              {criticalDevices.length} equipos
            </span>
          </div>

          {criticalDevices.length === 0 ? (
            <div className="md:flex-1 md:min-h-0 px-4 py-8 md:p-10 text-center space-y-3 flex flex-col items-center justify-center">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-[var(--radius-panel)] bg-[var(--bg-subtle)]">
                <Activity className="w-5 h-5 text-[var(--text-muted)]" />
              </div>
              <div className="space-y-1">
                {devices.length === 0 ? (
                  <>
                    <p className="text-[var(--text-body)] font-medium">Aún no hay equipos registrados</p>
                    <p className="text-[var(--text-label)] text-[var(--text-muted)] max-w-sm mx-auto">
                      Registra routers, switches y servidores o ejecuta el escáner de subred.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-[var(--text-body)] font-medium">Sin equipos críticos / degradados</p>
                    <p className="text-[var(--text-label)] text-[var(--text-muted)] max-w-sm mx-auto">
                      Hay {devices.length} equipo(s) en inventario; ninguno requiere atención inmediata en este panel.
                    </p>
                  </>
                )}
              </div>
              {canOperate && devices.length === 0 && (
                <div className="flex flex-col w-full max-w-xs gap-2 pt-2 md:flex-row md:max-w-none md:justify-center">
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={onOpenNewDevice}
                    className="w-full md:w-auto"
                  >
                    Añadir primer equipo
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={onOpenScanner}
                    className="w-full md:w-auto"
                  >
                    Descubrir red
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto overscroll-contain divide-y divide-[var(--border-hairline)] md:[scrollbar-gutter:stable]">
              {criticalDevices.map((d) => (
                <button
                  key={d.id}
                  onClick={() => onSelectDevice(d.id)}
                  className="w-full px-4 sm:px-5 py-3.5 min-h-14 flex items-center justify-between gap-3 sm:gap-4 hover:bg-[var(--bg-hover)]/60 transition-colors text-left cursor-pointer"
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <StatusBadge status={d.status} pulse />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium truncate">{d.display_name}</span>
                        <CriticalityBadge criticality={d.criticality} />
                      </div>
                      <div className="flex items-center gap-3 mt-0.5 text-[11px] text-[var(--text-muted)]">
                        <span className="font-mono-num">{d.ip_address}</span>
                        <DeviceTypeBadge type={d.device_type} />
                        {d.site_name && <span>· {d.site_name}</span>}
                        {d.department && <span>· {d.department}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono-num font-medium">
                      {d.last_latency_ms != null ? `${d.last_latency_ms.toFixed(1)} ms` : '—'}
                      {d.last_packet_loss_pct != null && d.last_packet_loss_pct > 0
                        ? ` · ${d.last_packet_loss_pct.toFixed(0)}% loss`
                        : ''}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {formatRelativeTime(d.last_checked_at)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Active Incidents */}
        <div className="surface-card rounded-2xl overflow-hidden flex flex-col md:min-h-0">
          <div className="shrink-0 px-4 sm:px-5 py-3 sm:py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  openIncidents.length > 0 ? 'text-rose-500' : 'text-[var(--text-muted)]'
                }`}
              />
              <h2 className="text-sm font-semibold line-clamp-2">Incidentes Activos</h2>
            </div>
            <button
              onClick={onOpenIncidents}
              className="h-11 md:h-auto px-2 md:px-0 rounded-xl md:rounded-none text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
            >
              Ver todos
              <ArrowUpRight className="w-3 h-3" />
            </button>
          </div>

          {openIncidents.length === 0 ? (
            <div className="md:flex-1 md:min-h-0 p-8 flex flex-col items-center justify-center text-center space-y-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              <p className="text-xs font-medium">Todos los sistemas estables</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                No hay incidentes sin resolver en este momento.
              </p>
            </div>
          ) : (
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto overscroll-contain divide-y divide-[var(--border-hairline)] md:[scrollbar-gutter:stable]">
              {openIncidents.map((inc) => (
                <button
                  key={inc.id}
                  onClick={() =>
                    onSelectIncident ? onSelectIncident(inc.id) : onSelectDevice(inc.device_id)
                  }
                  className="w-full px-4 sm:px-5 py-3.5 min-h-14 text-left hover:bg-[var(--bg-hover)]/60 transition-colors space-y-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">{inc.device_name}</span>
                    <CriticalityBadge criticality={inc.severity} />
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] line-clamp-1">
                    {inc.title}
                  </p>
                  <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)] font-mono-num">
                    <span>{inc.device_ip} · {inc.incident_type}</span>
                    <span>{formatRelativeTime(inc.started_at)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  detail,
  accent = 'neutral',
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  accent?: 'neutral' | 'emerald' | 'rose' | 'amber';
  icon?: React.ReactNode;
}) {
  const valClass =
    accent === 'emerald'
      ? 'text-[var(--status-ok-fg)]'
      : accent === 'rose'
      ? 'text-[var(--status-danger-fg)]'
      : accent === 'amber'
      ? 'text-[var(--status-warn-fg)]'
      : 'text-[var(--text-primary)]';

  return (
    <div className="surface-card rounded-[var(--radius-panel)] p-3 md:p-3.5 space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-1 min-w-0">
        <span className="text-[var(--text-caption)] font-medium text-[var(--text-muted)] uppercase tracking-[0.06em] truncate">
          {label}
        </span>
        {icon}
      </div>
      <div className={`text-[1.375rem] md:text-2xl font-semibold tracking-tight font-mono-num ${valClass}`}>
        {value}
      </div>
      <p className="text-[var(--text-caption)] text-[var(--text-secondary)] line-clamp-2">{detail}</p>
    </div>
  );
}
