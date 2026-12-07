import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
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

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-2xl font-semibold tracking-tight">Inventario de Equipos</h1>
          <p className="hidden sm:block text-xs text-[var(--text-secondary)] mt-1">
            Supervisión continua, telemetría SNMP/Agente, ficha técnica y acceso remoto auditado.
          </p>
        </div>
        {canOperate && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setImportOpen(true)}
              className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Importar CSV
            </button>
            <button
              onClick={onNewDevice}
              className="h-8 px-3.5 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Registrar equipo
            </button>
          </div>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-1 flex-nowrap overflow-x-auto pb-0.5">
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
                <span className={`ml-1.5 font-mono-num text-[11px] ${active ? 'opacity-75' : 'text-[var(--text-muted)]'}`}>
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

      {/* Table */}
      <div className="surface-card rounded-xl sm:rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
            <Server className="w-6 h-6 mx-auto text-[var(--text-muted)] opacity-60" />
            <p className="text-sm font-medium">No hay equipos que coincidan</p>
            <p className="text-xs text-[var(--text-muted)]">
              Ajusta los filtros, importa un archivo CSV o registra nuevos equipos.
            </p>
          </div>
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
                  const primaryRemote = d.remote_access.teamviewer_id
                    ? { tool: 'teamviewer', label: 'TeamViewer' }
                    : d.remote_access.anydesk_id
                    ? { tool: 'anydesk', label: 'AnyDesk' }
                    : d.remote_access.rustdesk_id
                    ? { tool: 'rustdesk', label: 'RustDesk' }
                    : d.remote_access.rdp_enabled
                    ? { tool: 'rdp', label: 'RDP' }
                    : d.remote_access.ssh_enabled
                    ? { tool: 'ssh', label: 'SSH' }
                    : null;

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

      {/* Bulk CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importación masiva de equipos (CSV)"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleImportCsv} className="space-y-4">
          <p className="text-xs text-[var(--text-secondary)]">
            Sube un archivo <code className="font-mono-num">.csv</code> o pega filas directamente. Columnas soportadas:{' '}
            <code className="font-mono-num text-[11px]">
              display_name, hostname, ip_address, device_type, criticality, department, site_name, location, mac_address, notes
            </code>
          </p>
          <div className="flex items-center justify-between gap-2">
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
            <button type="button" onClick={() => setImportOpen(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">
              Cancelar
            </button>
            <button type="submit" disabled={importing || !csvText.trim()} className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">
              {importing ? 'Importando...' : 'Importar equipos'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
