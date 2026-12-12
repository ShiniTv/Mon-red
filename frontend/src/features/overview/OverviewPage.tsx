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
    <div className="h-full min-h-0 flex flex-col overflow-y-auto md:overflow-hidden gap-4 sm:gap-5 overscroll-contain [scrollbar-gutter:stable] phone-island-pad">
      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-2xl font-semibold tracking-tight">Resumen de Red</h1>
          <p className="hidden sm:block text-xs text-[var(--text-secondary)] mt-1">
            Estado operativo en tiempo real de infraestructura de red, servidores, estaciones y seguridad.
          </p>
        </div>
        {canOperate && (
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto [&_button]:min-h-11 sm:[&_button]:min-h-0">
            <button
              onClick={onCheckAll}
              className="min-h-11 h-11 sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg text-xs font-medium btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Verificar
            </button>
            <button
              onClick={onOpenScanner}
              className="min-h-11 h-11 sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg text-xs font-medium btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Radar className="w-3.5 h-3.5" />
              Auditar
            </button>
            <button
              onClick={onOpenNewDevice}
              className="min-h-11 h-11 sm:min-h-0 sm:h-8 px-3 rounded-xl sm:rounded-lg text-xs font-medium btn-primary inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Registrar
            </button>
          </div>
        )}
      </div>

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
      <div className="md:flex-1 md:min-h-0 grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Critical & Server Spotlight */}
        <div className="lg:col-span-2 surface-card rounded-2xl overflow-hidden flex flex-col md:min-h-0">
          <div className="shrink-0 px-4 sm:px-5 py-3 sm:py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold line-clamp-2">Infraestructura Crítica y Core de Red</h2>
              <p className="hidden sm:block text-[11px] text-[var(--text-muted)]">
                Routers, firewalls, servidores y equipos con fallas activas
              </p>
            </div>
            <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
              {criticalDevices.length} equipos
            </span>
          </div>

          {criticalDevices.length === 0 ? (
            <div className="md:flex-1 md:min-h-0 p-8 sm:p-10 text-center space-y-3 flex flex-col items-center justify-center">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[var(--bg-subtle)]">
                <Activity className="w-5 h-5 text-[var(--text-muted)]" />
              </div>
              <div className="space-y-1">
                {devices.length === 0 ? (
                  <>
                    <p className="text-sm font-medium">Aún no hay equipos registrados</p>
                    <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                      Registra routers, switches y servidores o ejecuta el escáner de subred.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium">Sin equipos críticos / degradados</p>
                    <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                      Hay {devices.length} equipo(s) en inventario; ninguno requiere atención inmediata en este panel.
                    </p>
                  </>
                )}
              </div>
              {canOperate && devices.length === 0 && (
                <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                  <button
                    onClick={onOpenScanner}
                    className="h-11 sm:h-8 px-3 rounded-xl sm:rounded-lg text-xs font-medium btn-secondary cursor-pointer"
                  >
                    Descubrir red
                  </button>
                  <button
                    onClick={onOpenNewDevice}
                    className="h-11 sm:h-8 px-3 rounded-xl sm:rounded-lg text-xs font-medium btn-primary cursor-pointer"
                  >
                    Añadir primer equipo
                  </button>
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
      ? 'text-emerald-600 dark:text-emerald-400'
      : accent === 'rose'
      ? 'text-rose-600 dark:text-rose-400'
      : accent === 'amber'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-[var(--text-primary)]';

  return (
    <div className="surface-card rounded-2xl p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-1">
        <span className="text-xs font-medium text-[var(--text-muted)] uppercase tracking-wider">
          {label}
        </span>
        {icon}
      </div>
      <div className={`text-2xl font-semibold tracking-tight font-mono-num ${valClass}`}>
        {value}
      </div>
      <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{detail}</p>
    </div>
  );
}
