import React, { useMemo, useState } from 'react';
import { ExternalLink, Plus, RefreshCw, Search, Upload } from 'lucide-react';
import { api } from '../../api/client';
import type { DeviceDto, DeviceStatus, DeviceType } from '../../types';
import { Button } from '../../components/ui/Button';
import { Field, TextInput, TextTextarea } from '../../components/ui/Field';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatRelativeTime,
  Modal,
  StatusBadge,
} from '../../components/ui/Primitives';
import { EmptyWorkbench, PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import { SignalStrip } from '../../components/ui/SignalStrip';
import {
  ActiveFilterChips,
  DataCard,
  DataList,
  DataTableSurface,
  FilterSheet,
  FilterTriggerButton,
  OperateRow,
  PageHeader,
} from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { WorkbenchGrid } from '../../components/ui/WorkbenchGrid';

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

  const statusCounts = useMemo(() => {
    let online = 0;
    let offline = 0;
    let degraded = 0;
    for (const d of devices) {
      if (d.status === 'online') online += 1;
      else if (d.status === 'degraded') degraded += 1;
      else if (d.status === 'offline' || d.status === 'unreachable') offline += 1;
    }
    return { online, offline, degraded, total: devices.length };
  }, [devices]);

  const situationTitle = useMemo(() => {
    if (statusFilter === 'offline') {
      return `${devices.filter((d) => d.status === 'offline' || d.status === 'unreachable').length} offline`;
    }
    if (statusFilter === 'online') return `${statusCounts.online} online`;
    if (statusFilter === 'degraded') return `${statusCounts.degraded} degradados`;
    if (statusFilter !== 'all') return `${filtered.length} equipos`;
    if (statusCounts.offline > 0) return `${statusCounts.offline} offline`;
    return 'Todos los equipos';
  }, [statusFilter, statusCounts, devices, filtered.length]);

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) + (statusFilter !== 'all' ? 1 : 0);

  function renderDeviceActions(d: DeviceDto) {
    if (!canOperate) return null;
    const primaryRemote = primaryRemoteFor(d);
    return (
      <>
        <Button type="button" variant="secondary" size="sm" onClick={() => onQuickPing(d.id)}>
          <RefreshCw className="w-3.5 h-3.5" />
          Verificar
        </Button>
        {primaryRemote && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onQuickRemote(d, primaryRemote.tool)}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {primaryRemote.label}
          </Button>
        )}
      </>
    );
  }

  function renderDeviceRow(d: DeviceDto) {
    const loss = d.last_packet_loss_pct;
    return (
      <OperateRow
        key={d.id}
        onClick={() => onSelectDevice(d.id)}
        leading={<StatusBadge status={d.status} pulse />}
        title={
          <span className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className="truncate">{d.display_name}</span>
            {d.criticality !== 'normal' && <CriticalityBadge criticality={d.criticality} />}
          </span>
        }
        chips={
          <>
            <DeviceTypeBadge type={d.device_type} />
            {d.snmp_enabled && (
              <span className="text-[length:var(--type-caption)] px-1.5 py-px rounded bg-[var(--bg-subtle)] text-[var(--text-muted)] font-mono-num">
                SNMP
              </span>
            )}
            {d.has_agent_token && (
              <span className="text-[length:var(--type-caption)] px-1.5 py-px rounded bg-[var(--bg-subtle)] text-[var(--text-muted)] font-mono-num">
                AGENT
              </span>
            )}
          </>
        }
        meta={
          <>
            <span className="font-mono-num">{d.ip_address}</span>
            {d.hostname ? <span>{d.hostname}</span> : null}
            {(d.site_name || d.department) && (
              <span className="hidden sm:inline">{d.site_name || d.department}</span>
            )}
            {d.asset_tag ? <span className="hidden lg:inline">{d.asset_tag}</span> : null}
          </>
        }
        metric={
          <div>
            <div
              className={`text-[length:var(--type-caption)] font-mono-num font-medium ${
                loss != null && loss > 0 ? 'text-[var(--status-warn-fg)]' : ''
              }`}
            >
              {d.last_latency_ms != null ? `${d.last_latency_ms.toFixed(1)} ms` : '—'}
              {loss != null && loss > 0 ? ` · ${loss.toFixed(0)}% pérdida` : ''}
            </div>
            <div className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
              {formatRelativeTime(d.last_checked_at)}
              {d.uptime_24h_pct != null ? ` · ${d.uptime_24h_pct.toFixed(1)}% 24h` : ''}
            </div>
          </div>
        }
        actions={renderDeviceActions(d)}
      />
    );
  }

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

  const emptyFiltered = (
    <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
      No hay equipos que coincidan. Ajusta los filtros, importa un CSV o registra nuevos equipos.
    </div>
  );

  const inventoryEmpty = devices.length === 0;
  const fillWorkbench = !inventoryEmpty;

  return (
    <PageRoot>
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Inventario de Equipos"
          subtitle="Supervisión continua, telemetría SNMP/Agente, ficha técnica y acceso remoto auditado."
          actions={
            canOperate ? (
              <div className="flex items-center gap-2 justify-end flex-wrap">
                <Button type="button" variant="secondary" size="md" onClick={() => setImportOpen(true)}>
                  <Upload className="w-3.5 h-3.5" />
                  Importar CSV
                </Button>
                <Button type="button" variant="primary" size="md" onClick={onNewDevice}>
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo
                </Button>
              </div>
            ) : undefined
          }
        />
      </div>

      <PageSituation
        variant="strip"
        eyebrow="Inventario"
        title={situationTitle}
        detail={
          inventoryEmpty
            ? 'Registra equipos o importa un CSV para comenzar la supervisión.'
            : `${statusCounts.online} online · ${statusCounts.degraded} degr. · ${statusCounts.offline} offline · ${statusCounts.total} total`
        }
        chips={[
          {
            label: 'Online',
            value: statusCounts.online,
            tone: statusCounts.online > 0 ? 'ok' : 'neutral',
            onClick: () => setStatusFilter(statusFilter === 'online' ? 'all' : 'online'),
          },
          {
            label: 'Offline',
            value: statusCounts.offline,
            tone: statusCounts.offline > 0 ? 'danger' : 'ok',
            onClick: () => setStatusFilter(statusFilter === 'offline' ? 'all' : 'offline'),
          },
          {
            label: 'Degradados',
            value: statusCounts.degraded,
            tone: statusCounts.degraded > 0 ? 'warn' : 'neutral',
            onClick: () => setStatusFilter(statusFilter === 'degraded' ? 'all' : 'degraded'),
          },
        ]}
      />

      {!inventoryEmpty && (
        <SignalStrip
          items={[
            {
              id: 'inv-total',
              kind: 'kpi',
              label: 'Equipos',
              value: String(statusCounts.total),
              accent: 'neutral',
            },
            {
              id: 'inv-online',
              kind: 'kpi',
              label: 'Online',
              value: String(statusCounts.online),
              accent: 'ok',
            },
            {
              id: 'inv-offline',
              kind: 'kpi',
              label: 'Offline / inalcanzables',
              value: String(statusCounts.offline),
              accent: statusCounts.offline > 0 ? 'danger' : 'ok',
            },
          ]}
        />
      )}

      <WorkbenchGrid layout="full" fill={fillWorkbench}>
        <div
          className={`min-w-0 flex flex-col gap-2 md:gap-2.5 ${
            fillWorkbench ? 'md:flex-1 md:min-h-0' : ''
          }`}
        >
      {/* Phone: search + filter + create on one band */}
      <div className="shrink-0 flex md:hidden items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <TextInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar…"
            className="!pl-8 w-full"
            aria-label="Buscar nombre, IP, sede..."
          />
        </div>
        <FilterTriggerButton
          onClick={() => setFiltersOpen(true)}
          activeCount={activeFilterCount}
          iconOnly
        />
        {canOperate && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onNewDevice}
            className="shrink-0 !px-0 w-11"
            aria-label="Registrar equipo"
          >
            <Plus className="w-3.5 h-3.5" />
          </Button>
        )}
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
      <div className="shrink-0 hidden md:flex flex-col gap-2">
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
              <Button
                key={f.id}
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setTypeFilter(f.id)}
                className={`shrink-0 ${
                  active
                    ? '!bg-[var(--bg-surface)] !text-[var(--text-primary)] shadow-[var(--shadow-subtle)] ring-1 ring-[var(--border-strong)]'
                    : ''
                }`}
              >
                {f.label}
                <span
                  className={`font-mono-num text-[length:var(--type-caption)] ${
                    active ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {count}
                </span>
              </Button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-full max-w-sm">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar nombre, IP, sede, área..."
              className="!pl-8"
              aria-label="Filtrar nombre, IP, sede, área..."
            />
          </div>
          <SelectMenu
            label="Estado"
            value={statusFilter}
            onChange={(id) => setStatusFilter(id as 'all' | DeviceStatus)}
            options={[
              { id: 'all', label: 'Todos los estados' },
              { id: 'online', label: 'Online' },
              { id: 'degraded', label: 'Degradado' },
              { id: 'offline', label: 'Offline' },
              { id: 'unreachable', label: 'Inalcanzable' },
              { id: 'maintenance', label: 'Mantenimiento' },
            ]}
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0 md:overflow-hidden">
        {inventoryEmpty ? (
          <EmptyWorkbench
            icon={<Plus className="w-4 h-4 text-[var(--text-muted)]" />}
            title="Sin equipos en inventario"
            detail="Añade el primer equipo manualmente o importa un lote desde CSV."
            actions={
              canOperate ? (
                <>
                  <Button type="button" variant="primary" size="md" onClick={onNewDevice}>
                    <Plus className="w-3.5 h-3.5" />
                    Añadir equipo
                  </Button>
                  <Button type="button" variant="secondary" size="md" onClick={() => setImportOpen(true)}>
                    <Upload className="w-3.5 h-3.5" />
                    Importar CSV
                  </Button>
                </>
              ) : undefined
            }
          />
        ) : filtered.length === 0 ? (
          emptyFiltered
        ) : (
          <div className="md:h-full md:min-h-0 md:overflow-y-auto overscroll-contain md:[scrollbar-gutter:stable]">
            <DataList className="md:hidden">
              {filtered.map((d) => (
                <DataCard key={d.id} className="!p-0 overflow-hidden">
                  {renderDeviceRow(d)}
                </DataCard>
              ))}
            </DataList>

            <DataTableSurface className="hidden md:block">
              {filtered.map((d) => renderDeviceRow(d))}
            </DataTableSurface>
          </div>
        )}
      </div>
        </div>
      </WorkbenchGrid>

      <FilterSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros de equipos"
        footer={
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => {
                setTypeFilter('all');
                setStatusFilter('all');
              }}
            >
              Limpiar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="flex-1"
              onClick={() => setFiltersOpen(false)}
            >
              Aplicar
            </Button>
          </div>
        }
      >
        <div>
          <div className="text-[length:var(--type-caption)] font-medium uppercase tracking-wide text-[var(--text-muted)] mb-1.5">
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
                <Button
                  key={f.id}
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setTypeFilter(f.id)}
                  className={
                    active
                      ? '!bg-[var(--bg-surface)] !text-[var(--text-primary)] shadow-[var(--shadow-subtle)] ring-1 ring-[var(--border-strong)]'
                      : ''
                  }
                >
                  {f.label} ({count})
                </Button>
              );
            })}
          </div>
        </div>
        <Field label="Estado">
          <SelectMenu
            label="Estado"
            className="w-full"
            value={statusFilter}
            onChange={(id) => setStatusFilter(id as 'all' | DeviceStatus)}
            options={[
              { id: 'all', label: 'Todos los estados' },
              { id: 'online', label: 'Online' },
              { id: 'degraded', label: 'Degradado' },
              { id: 'offline', label: 'Offline' },
              { id: 'unreachable', label: 'Inalcanzable' },
              { id: 'maintenance', label: 'Mantenimiento' },
            ]}
          />
        </Field>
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
            <code className="font-mono-num text-xs">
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
          <TextTextarea
            rows={8}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={SAMPLE_CSV}
            className="font-mono-num" aria-label="Contenido CSV"
          />
          {importErrors.length > 0 && (
            <div className="callout callout-danger text-xs space-y-1 max-h-32 overflow-y-auto">
              {importErrors.map((e, i) => (
                <div key={i}>{e}</div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setImportOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={importing || !csvText.trim()}>
              {importing ? 'Importando...' : 'Importar equipos'}
            </Button>
          </div>
        </form>
      </Modal>
    </PageRoot>
  );
}
