import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Server,
  Upload,
} from 'lucide-react';
import { api } from '../../api/client';
import type { DeviceDto, DeviceStatus, DeviceType } from '../../types';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatRelativeTime,
  Modal,
  StatusBadge,
} from '../../components/ui/Primitives';
import {
  ActiveFilterChips,
  DataCard,
  DataList,
  FilterSheet,
  FilterTriggerButton,
  PageHeader,
} from '../../components/ui/ResponsiveData';

const TYPE_FILTERS: Array<{ id: 'all' | DeviceType; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'router', label: 'Routers' },
  { id: 'switch', label: 'Switches' },
  { id: 'firewall', label: 'Firewalls' },
  { id: 'ap', label: 'Wi-Fi / AP' },
  { id: 'server', label: 'Servidores' },
  { id: 'workstation', label: 'Computadoras' },
  { id: 'ups', label: 'UPS' },
  { id: 'nas', label: 'NAS' },
  { id: 'pos', label: 'Cajas' },
  { id: 'printer', label: 'Impresoras' },
  { id: 'fiscal_printer', label: 'Fiscales' },
  { id: 'dvr', label: 'DVR' },
  { id: 'camera', label: 'Cámaras' },
  { id: 'phone_ip', label: 'VoIP' },
];

const SAMPLE_CSV = `display_name,hostname,ip_address,device_type,criticality,department,site_name,location,mac_address,notes
RTR-Core-MikroTik,rtr-core.local,192.168.1.1,router,critical,TI,Casa Matriz,Rack Principal,,Gateway WAN principal
SRV-ERP-01,srv-erp-01.local,192.168.1.10,server,critical,Sistemas,Casa Matriz,Rack Principal,,Servidor ERP
SW-Piso2,sw-piso2.local,192.168.1.2,switch,high,TI,Casa Matriz,Piso 2,,Switch 24 puertos`;

function primaryRemoteFor(d: DeviceDto) {
  if (d.remote_access.teamviewer_id) return { tool: 'teamviewer', label: 'TeamViewer' };
  if (d.remote_access.anydesk_id) return { tool: 'anydesk', label: 'AnyDesk' };
  if (d.remote_access.rustdesk_id) return { tool: 'rustdesk', label: 'RustDesk' };
  if (d.remote_access.rdp_enabled) return { tool: 'rdp', label: 'RDP' };
  if (d.remote_access.ssh_enabled) return { tool: 'ssh', label: 'SSH' };
  return null;
}

export function DevicesPage({
  devices,
  canOperate,
  onSelectDevice,
  onNewDevice,
  onQuickPing,
  onQuickRemote,
  onImported,
  onToast,
}: {
  devices: DeviceDto[];
  canOperate: boolean;
  onSelectDevice: (id: string) => void;
  onNewDevice: () => void;
  onQuickPing: (id: string) => void;
  onQuickRemote: (device: DeviceDto, tool: string) => void;
  onImported?: () => void;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | DeviceType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DeviceStatus>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [actionDeviceId, setActionDeviceId] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (typeFilter !== 'all' && d.device_type !== typeFilter) return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.display_name.toLowerCase().includes(q) ||
        d.hostname.toLowerCase().includes(q) ||
        d.ip_address.toLowerCase().includes(q) ||
        (d.asset_tag ?? '').toLowerCase().includes(q) ||
        (d.department ?? '').toLowerCase().includes(q) ||
        (d.site_name ?? '').toLowerCase().includes(q) ||
        (d.assigned_user ?? '').toLowerCase().includes(q)
      );
    });
  }, [devices, search, typeFilter, statusFilter]);

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0);

  const actionDevice = actionDeviceId
    ? devices.find((d) => d.id === actionDeviceId) ?? null
    : null;

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!csvText.trim()) return;
    setImporting(true);
    setImportErrors([]);
    try {
      const res = await api.importDevicesCsv(csvText);
      if (res.errors.length > 0) {
        setImportErrors(res.errors);
      }
      onToast?.(
        `Importación completada: ${res.created} creados, ${res.skipped} omitidos`,
        res.created > 0 ? 'success' : 'info'
      );
      onImported?.();
      if (res.errors.length === 0) {
        setImportOpen(false);
        setCsvText('');
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Error importando CSV', 'error');
    } finally {
      setImporting(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result ?? ''));
    reader.readAsText(f);
  }

  const emptyState = (
    <div className="p-12 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
      <Server className="w-6 h-6 mx-auto text-[var(--text-muted)] opacity-60" />
      <p className="text-sm font-medium">No hay equipos que coincidan</p>
      <p className="text-xs text-[var(--text-muted)]">
        Ajusta los filtros, importa un archivo CSV o registra nuevos equipos.
      </p>
    </div>
  );

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      <PageHeader
        title="Inventario de Equipos"
        subtitle="Supervisión continua, telemetría SNMP/Agente, ficha técnica y acceso remoto auditado."
        actions={
          canOperate ? (
            <>
              <button
                onClick={() => setImportOpen(true)}
                className="h-11 md:h-8 px-3 rounded-[var(--radius-panel)] md:rounded-lg text-xs font-medium btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span className="hidden xs:inline sm:inline">Importar CSV</span>
                <span className="sm:hidden">CSV</span>
              </button>
              <button
                onClick={onNewDevice}
                className="h-11 md:h-8 px-3.5 rounded-[var(--radius-panel)] md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Registrar
              </button>
            </>
          ) : undefined
        }
      />

      {/* Mobile search + filter trigger */}
      <div className="shrink-0 flex md:hidden items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar nombre, IP, sede..."
            className="w-full h-11 pl-8 pr-3 rounded-xl text-xs input-field"
          />
        </div>
        <FilterTriggerButton
          onClick={() => setFiltersOpen(true)}
          activeCount={activeFilterCount}
        />
      </div>

      <ActiveFilterChips
        chips={[
          ...(typeFilter !== 'all'
            ? [
                {
                  id: 'type',
                  label: TYPE_FILTERS.find((f) => f.id === typeFilter)?.label ?? typeFilter,
                  onClear: () => setTypeFilter('all'),
                },
              ]
            : []),
          ...(statusFilter !== 'all'
            ? [
                {
                  id: 'status',
                  label: statusFilter,
                  onClear: () => setStatusFilter('all'),
                },
              ]
            : []),
        ]}
        onClearAll={() => {
          setTypeFilter('all');
          setStatusFilter('all');
        }}
      />

      {/* Desktop filters toolbar */}
      <div className="shrink-0 hidden md:flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-1 flex-nowrap overflow-x-auto pb-0.5 scroll-rail">
          {TYPE_FILTERS.map((f) => {
            const count =
              f.id === 'all'
                ? devices.length
                : devices.filter((d) => d.device_type === f.id).length;
            if (count === 0 && !['all', 'router', 'server', 'workstation'].includes(f.id)) {
              return null;
            }
            const active = typeFilter === f.id;
            return (
              <button
                key={f.id}
                onClick={() => setTypeFilter(f.id)}
                className={`h-8 px-2.5 sm:px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  active
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {f.label}
                <span
                  className={`ml-1.5 font-mono-num text-[11px] ${
                    active ? 'opacity-75' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar nombre, IP, sede, área..."
              className="w-full h-8 pl-8 pr-3 rounded-lg text-xs input-field"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DeviceStatus)}
            className="h-8 px-2.5 rounded-lg text-xs input-field"
          >
            <option value="all">Todos los estados</option>
            <option value="online">Online</option>
            <option value="degraded">Degradado</option>
            <option value="offline">Offline</option>
            <option value="unreachable">Inalcanzable</option>
            <option value="maintenance">Mantenimiento</option>
          </select>
        </div>
      </div>

      {/* Mobile card list */}
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain">
        {filtered.length === 0 ? (
          emptyState
        ) : (
          <DataList>
            {filtered.map((d) => {
              const primaryRemote = primaryRemoteFor(d);
              return (
                <DataCard key={d.id} onClick={() => onSelectDevice(d.id)}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusBadge status={d.status} pulse />
                        {d.criticality !== 'normal' && (
                          <CriticalityBadge criticality={d.criticality} />
                        )}
                      </div>
                      <div className="mt-1.5 font-medium text-[13px] truncate">
                        {d.display_name}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] font-mono-num truncate">
                        {d.ip_address}
                        {d.hostname ? ` · ${d.hostname}` : ''}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                        <DeviceTypeBadge type={d.device_type} />
                        <span className="text-[11px] font-mono-num text-[var(--text-secondary)]">
                          {d.last_latency_ms != null
                            ? `${d.last_latency_ms.toFixed(1)} ms`
                            : '—'}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {formatRelativeTime(d.last_checked_at)}
                        </span>
                      </div>
                    </div>
                    {canOperate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActionDeviceId(d.id);
                        }}
                        className="h-11 w-11 rounded-xl btn-secondary inline-flex items-center justify-center cursor-pointer shrink-0"
                        aria-label="Acciones"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {canOperate && primaryRemote && (
                    <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] flex gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickRemote(d, primaryRemote.tool);
                        }}
                        className="flex-1 h-10 rounded-xl text-[11px] font-medium btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {primaryRemote.label}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickPing(d.id);
                        }}
                        className="h-10 w-10 rounded-xl btn-secondary inline-flex items-center justify-center cursor-pointer"
                        title="Verificar ahora"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </DataCard>
              );
            })}
          </DataList>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:flex surface-card rounded-[var(--radius-panel)] overflow-hidden flex-1 min-h-0 flex-col">
        {filtered.length === 0 ? (
          emptyState
        ) : (
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                <tr className="border-b border-[var(--border-hairline)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4">Equipo</th>
                  <th className="py-3 px-4">IP / Tipo</th>
                  <th className="py-3 px-4 hidden md:table-cell">Sede / Área</th>
                  <th className="py-3 px-4">Latencia / Pérdida</th>
                  <th className="py-3 px-4 hidden lg:table-cell">Uptime 24h</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
                {filtered.map((d) => {
                  const primaryRemote = primaryRemoteFor(d);
                  return (
                    <tr
                      key={d.id}
                      onClick={() => onSelectDevice(d.id)}
                      className="hover:bg-[var(--bg-hover)]/60 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusBadge status={d.status} pulse />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[13px]">{d.display_name}</span>
                          {d.criticality !== 'normal' && (
                            <CriticalityBadge criticality={d.criticality} />
                          )}
                          {d.snmp_enabled && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 font-mono-num">
                              SNMP
                            </span>
                          )}
                          {d.has_agent_token && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 font-mono-num">
                              AGENT
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                          {d.asset_tag ? `${d.asset_tag} · ` : ''}
                          {d.hostname}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono-num text-[12px]">{d.ip_address}</div>
                        <div className="mt-0.5">
                          <DeviceTypeBadge type={d.device_type} />
                        </div>
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell">
                        <div>{d.site_name || d.department || '—'}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {d.assigned_user || d.location || ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono-num">
                        <div>
                          {d.last_latency_ms != null ? `${d.last_latency_ms.toFixed(1)} ms` : '—'}
                          {d.last_packet_loss_pct != null && d.last_packet_loss_pct > 0 && (
                            <span className="ml-1.5 text-amber-500">
                              ({d.last_packet_loss_pct.toFixed(0)}%)
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)]">
                          {formatRelativeTime(d.last_checked_at)}
                        </div>
                      </td>
                      <td className="py-3 px-4 hidden lg:table-cell whitespace-nowrap font-mono-num">
                        {d.uptime_24h_pct != null ? `${d.uptime_24h_pct.toFixed(1)}%` : '—'}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {canOperate && primaryRemote && (
                            <button
                              onClick={() => onQuickRemote(d, primaryRemote.tool)}
                              title={`Conectar vía ${primaryRemote.label}`}
                              className="h-7 px-2.5 rounded-md text-[11px] font-medium btn-secondary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {primaryRemote.label}
                            </button>
                          )}
                          {canOperate && (
                            <button
                              onClick={() => onQuickPing(d.id)}
                              title="Verificar ahora"
                              className="h-7 w-7 rounded-md btn-secondary inline-flex items-center justify-center cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <FilterSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros de equipos"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setTypeFilter('all');
                setStatusFilter('all');
              }}
              className="flex-1 h-11 rounded-xl btn-secondary text-xs cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="flex-1 h-11 rounded-xl btn-primary text-xs cursor-pointer"
            >
              Aplicar
            </button>
          </div>
        }
      >
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Tipo
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TYPE_FILTERS.map((f) => {
              const count =
                f.id === 'all'
                  ? devices.length
                  : devices.filter((d) => d.device_type === f.id).length;
              if (count === 0 && !['all', 'router', 'server', 'workstation'].includes(f.id)) {
                return null;
              }
              const active = typeFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTypeFilter(f.id)}
                  className={`h-10 px-3 rounded-xl text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                      : 'btn-secondary'
                  }`}
                >
                  {f.label} ({count})
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Estado
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | DeviceStatus)}
            className="w-full h-11 px-3 rounded-xl text-xs input-field"
          >
            <option value="all">Todos los estados</option>
            <option value="online">Online</option>
            <option value="degraded">Degradado</option>
            <option value="offline">Offline</option>
            <option value="unreachable">Inalcanzable</option>
            <option value="maintenance">Mantenimiento</option>
          </select>
        </div>
      </FilterSheet>

      {/* Mobile overflow actions */}
      <FilterSheet
        open={!!actionDevice}
        onClose={() => setActionDeviceId(null)}
        title={actionDevice?.display_name ?? 'Acciones'}
      >
        {actionDevice && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                onSelectDevice(actionDevice.id);
                setActionDeviceId(null);
              }}
              className="w-full h-11 rounded-xl btn-secondary text-xs font-medium cursor-pointer"
            >
              Ver ficha
            </button>
            <button
              type="button"
              onClick={() => {
                onQuickPing(actionDevice.id);
                setActionDeviceId(null);
              }}
              className="w-full h-11 rounded-xl btn-secondary text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Verificar ahora
            </button>
            {primaryRemoteFor(actionDevice) && (
              <button
                type="button"
                onClick={() => {
                  const r = primaryRemoteFor(actionDevice)!;
                  onQuickRemote(actionDevice, r.tool);
                  setActionDeviceId(null);
                }}
                className="w-full h-11 rounded-xl btn-primary text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {primaryRemoteFor(actionDevice)!.label}
              </button>
            )}
          </div>
        )}
      </FilterSheet>

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importación masiva de equipos (CSV)"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleImportCsv} className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            Sube un archivo <code className="font-mono-num">.csv</code> o pega filas directamente.
            Columnas soportadas:{' '}
            <code className="font-mono-num text-[11px]">
              display_name, hostname, ip_address, device_type, criticality, department, site_name,
              location, mac_address, notes
            </code>
          </p>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <input type="file" accept=".csv,text/csv" onChange={handleFileChange} className="text-xs" />
            <button
              type="button"
              onClick={() => setCsvText(SAMPLE_CSV)}
              className="text-xs text-[var(--text-secondary)] hover:underline cursor-pointer"
            >
              Cargar plantilla de ejemplo
            </button>
          </div>
          <textarea
            rows={8}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={SAMPLE_CSV}
            className="w-full p-3 rounded-lg text-xs font-mono-num input-field"
          />
          {importErrors.length > 0 && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-500 space-y-1 max-h-32 overflow-y-auto">
              {importErrors.map((e, i) => (
                <div key={i}>{e}</div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="h-11 md:h-9 px-4 rounded-xl md:rounded-lg text-xs btn-secondary cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={importing || !csvText.trim()}
              className="h-11 md:h-9 px-4 rounded-xl md:rounded-lg text-xs btn-primary cursor-pointer"
            >
              {importing ? 'Importando...' : 'Importar equipos'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
