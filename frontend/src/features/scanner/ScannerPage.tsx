import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eraser,
  Plus,
  Radar,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  DeviceDto,
  DeviceType,
  DiscoveredHost,
  NetworkFindingRow,
  ScanResponse,
  ScanScheduleRow,
  ScanSnapshotRow,
  SnapshotDiff,
} from '../../types';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatDateTime,
  Modal,
} from '../../components/ui/Primitives';
import {
  DataCard,
  DataList,
  FilterSheet,
  FilterTriggerButton,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
import type { DeviceFormPrefill } from '../devices/DeviceFormModal';
import {
  clearLastScanResult,
  loadLastScanCidr,
  loadLastScanResult,
  loadOnlyUnregistered,
  reconcileScanWithInventory,
  saveLastScanCidr,
  saveLastScanResult,
  saveOnlyUnregistered,
} from './scanSession';

type Tab = 'manual' | 'findings' | 'schedules';

export function ScannerPage({
  devices,
  canOperate,
  isAdmin,
  onAdoptHost,
  onSelectDevice,
  onToast,
}: {
  devices: DeviceDto[];
  canOperate: boolean;
  isAdmin: boolean;
  onAdoptHost: (prefill: DeviceFormPrefill) => void;
  onSelectDevice: (id: string) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [tab, setTab] = useState<Tab>('manual');
  const [cidr, setCidr] = useState(() => loadLastScanCidr('192.168.1.0/24'));
  const [defaults, setDefaults] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResponse | null>(() => loadLastScanResult());
  const [onlyUnregistered, setOnlyUnregistered] = useState(() => loadOnlyUnregistered());
  const [hostSearch, setHostSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<DeviceType | 'all'>('all');
  const [portFilter, setPortFilter] = useState('');
  const [scanFormExpanded, setScanFormExpanded] = useState(true);

  const [findings, setFindings] = useState<NetworkFindingRow[]>([]);
  const [findingFilter, setFindingFilter] = useState<'open' | 'acknowledged' | 'resolved' | 'all'>(
    'open'
  );
  const [schedules, setSchedules] = useState<ScanScheduleRow[]>([]);
  const [snapshots, setSnapshots] = useState<ScanSnapshotRow[]>([]);
  const [diffA, setDiffA] = useState<string>('');
  const [diffB, setDiffB] = useState<string>('');
  const [diff, setDiff] = useState<SnapshotDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);

  const [schedModal, setSchedModal] = useState(false);
  const [sName, setSName] = useState('');
  const [sCidr, setSCidr] = useState('192.168.1.0/24');
  const [sInterval, setSInterval] = useState(60);
  const [hostFiltersOpen, setHostFiltersOpen] = useState(false);

  useEffect(() => {
    api
      .scannerDefaults()
      .then((res) => {
        setDefaults(res.default_subnets);
        if (res.default_subnets[0]) {
          setSCidr(res.default_subnets[0]);
          // No pisar el CIDR si ya hay un resultado o un valor guardado de sesión.
          setCidr((prev) => {
            const saved = loadLastScanCidr('');
            if (saved) return saved;
            if (prev && prev !== '192.168.1.0/24') return prev;
            return res.default_subnets[0];
          });
        }
      })
      .catch(() => {});
  }, []);

  // Tras adoptar (o alta desde otra pestaña), marcar "En inventario" sin re-escanear.
  useEffect(() => {
    if (devices.length === 0) return;
    const byIp = new Map(devices.map((d) => [d.ip_address, d.id]));
    setResult((prev) => {
      if (!prev) return prev;
      const next = reconcileScanWithInventory(prev, byIp);
      if (!next) return prev;
      saveLastScanResult(next);
      return next;
    });
  }, [devices]);

  // Si se adoptó un rogue_host, cerrar el hallazgo abierto de esa IP.
  useEffect(() => {
    if (!canOperate || devices.length === 0) return;
    const ips = new Set(devices.map((d) => d.ip_address));
    let cancelled = false;
    (async () => {
      let current: NetworkFindingRow[] = [];
      try {
        current = await api.listFindings('open');
      } catch {
        return;
      }
      const toResolve = current.filter(
        (f) =>
          f.finding_type === 'rogue_host' &&
          f.ip_address != null &&
          ips.has(f.ip_address)
      );
      if (toResolve.length === 0 || cancelled) return;
      for (const f of toResolve) {
        try {
          await api.updateFinding(f.id, 'resolved');
        } catch {
          // ignore individual failures
        }
      }
      if (!cancelled) loadAuditData();
    })();
    return () => {
      cancelled = true;
    };
    // loadAuditData lee findingFilter actual; no hace falta en deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices, canOperate]);

  async function loadAuditData() {
    try {
      const [f, sch, sn] = await Promise.all([
        api.listFindings(findingFilter === 'all' ? undefined : findingFilter),
        api.listScanSchedules(),
        api.listScanSnapshots(),
      ]);
      setFindings(f);
      setSchedules(sch);
      setSnapshots(sn);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadAuditData();
  }, [tab, findingFilter]);

  async function handleScan(e: React.FormEvent) {
    e.preventDefault();
    if (!canOperate) return;
    const target = cidr.trim();
    if (!isValidScanTarget(target)) {
      onToast(
        'Destino inválido. Usa una IP (192.168.1.50), CIDR (10.10.0.0/24) o rango (10.10.0.1-10.10.0.50)',
        'error'
      );
      return;
    }
    setScanning(true);
    try {
      const res = await api.runScan(target);
      setResult(res);
      saveLastScanResult(res);
      saveLastScanCidr(target);
      onToast(
        `Escaneo completado: ${res.active_hosts.length} activos · ${res.rogue_count} intruso(s) · ${res.changes_detected} cambio(s)`,
        res.rogue_count > 0 || res.changes_detected > 0 ? 'error' : 'success'
      );
      loadAuditData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error durante el escaneo', 'error');
    } finally {
      setScanning(false);
    }
  }

  function handleClearResults() {
    setResult(null);
    clearLastScanResult();
    onToast('Lista de resultados vaciada (hallazgos e inventario intactos)', 'info');
  }

  function adopt(host: DiscoveredHost) {
    onAdoptHost({
      ip_address: host.ip_address,
      hostname: host.hostname ?? host.ip_address,
      display_name: host.hostname ?? `Equipo-${host.ip_address.split('.').pop()}`,
      mac_address: host.mac_address ?? undefined,
      vendor: host.vendor ?? undefined,
      device_type: host.guessed_type,
      tcp_ports: host.open_ports.length ? host.open_ports : [3389, 445, 22],
    });
  }

  async function handleFindingStatus(id: string, status: 'acknowledged' | 'resolved' | 'ignored') {
    try {
      await api.updateFinding(id, status);
      onToast(`Hallazgo marcado como ${status}`, 'success');
      loadAuditData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error actualizando hallazgo', 'error');
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    const target = sCidr.trim();
    if (!isValidScanTarget(target)) {
      onToast(
        'Destino inválido. Usa una IP (192.168.1.50), CIDR (10.10.0.0/24) o rango (10.10.0.1-10.10.0.50)',
        'error'
      );
      return;
    }
    try {
      await api.createScanSchedule({
        name: sName.trim(),
        cidr: target,
        interval_min: Number(sInterval) || 60,
        alert_on_rogue: true,
        alert_on_mac_change: true,
        alert_on_port_drift: true,
      });
      onToast('Auditoría programada creada', 'success');
      setSchedModal(false);
      setSName('');
      loadAuditData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error creando programación', 'error');
    }
  }

  async function handleDeleteSchedule(id: string) {
    try {
      await api.deleteScanSchedule(id);
      onToast('Auditoría programada eliminada', 'info');
      loadAuditData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando', 'error');
    }
  }

  const unregisteredCount = (result?.active_hosts ?? []).filter((h) => !h.already_registered).length;
  const openFindingsCount = findings.filter((f) => f.status === 'open').length;

  const discoveredTypes = useMemo(() => {
    const set = new Set<DeviceType>();
    for (const h of result?.active_hosts ?? []) set.add(h.guessed_type);
    return Array.from(set).sort();
  }, [result]);

  const hosts = useMemo(() => {
    const q = hostSearch.trim().toLowerCase();
    const portQ = portFilter.trim();
    const portNum = portQ ? Number(portQ) : NaN;
    return (result?.active_hosts ?? []).filter((h) => {
      if (onlyUnregistered && h.already_registered) return false;
      if (typeFilter !== 'all' && h.guessed_type !== typeFilter) return false;
      if (Number.isFinite(portNum) && !h.open_ports.includes(portNum)) return false;
      if (!q) return true;
      const hay = [
        h.ip_address,
        h.hostname ?? '',
        h.mac_address ?? '',
        h.vendor ?? '',
        h.banner ?? '',
        h.guessed_type,
        h.open_ports.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [result, onlyUnregistered, hostSearch, typeFilter, portFilter]);

  return (
    <div className="h-full min-h-0 flex flex-col gap-2.5 sm:gap-3">
      <div className="shrink-0">
        <h1 className="text-lg sm:text-2xl font-semibold tracking-tight">Auditoría y Descubrimiento de Red</h1>
        <p className="hidden sm:block text-xs text-[var(--text-secondary)] mt-1">
          Escaneo de IP, CIDR o rango · OUI, banners, intrusos, cambios de MAC y puertos no autorizados.
        </p>
      </div>

      {/* Tabs */}
      <SegmentedTabs
        className="shrink-0 border-b border-[var(--border-hairline)] pb-1.5"
        tabs={[
          { id: 'manual', label: 'Escaneo' },
          {
            id: 'findings',
            label: 'Hallazgos',
            badge: openFindingsCount > 0 ? openFindingsCount : null,
          },
          {
            id: 'schedules',
            label: 'Programadas',
            badge: schedules.length > 0 ? schedules.length : null,
          },
        ]}
        value={tab}
        onChange={setTab}
      />

      {/* TAB 1: MANUAL SCAN */}
      {tab === 'manual' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2.5 sm:gap-3">
          <form onSubmit={handleScan} className="shrink-0 surface-card rounded-xl sm:rounded-2xl p-3 sm:p-4 space-y-2.5">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[160px]">
                <label className="hidden sm:block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  IP, subred CIDR o rango
                </label>
                <input
                  required
                  disabled={!canOperate || scanning}
                  value={cidr}
                  onChange={(e) => setCidr(e.target.value)}
                  placeholder="192.168.1.50 · 10.10.0.0/24 · 10.10.0.1-10.10.0.50"
                  className="w-full h-11 sm:h-9 px-2.5 rounded-xl sm:rounded-lg text-xs font-mono-num input-field"
                />
              </div>
              <button
                type="submit"
                disabled={!canOperate || scanning}
                className="h-11 sm:h-9 px-3 rounded-xl sm:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Radar className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                {scanning ? 'Escaneando...' : 'Escanear'}
              </button>
              <button
                type="button"
                onClick={() => setScanFormExpanded((v) => !v)}
                className="h-11 w-11 rounded-xl btn-secondary inline-flex items-center justify-center cursor-pointer sm:hidden"
                title={scanFormExpanded ? 'Ocultar opciones' : 'Más opciones'}
              >
                {scanFormExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            <p
              className={`text-[10px] sm:text-[11px] text-[var(--text-muted)] ${
                scanFormExpanded ? 'block' : 'hidden'
              } sm:block`}
            >
              Para sondear un host concreto escribe solo su IP (ej. <span className="font-mono-num">192.168.1.50</span>).
              También acepta CIDR y rangos <span className="font-mono-num">IP_INICIO-IP_FIN</span>.
            </p>

            {defaults.length > 0 && (
              <div
                className={`items-center gap-2 flex-wrap ${
                  scanFormExpanded ? 'flex' : 'hidden'
                } sm:flex`}
              >
                <span className="text-[10px] sm:text-[11px] text-[var(--text-muted)]">Sugeridas:</span>
                {defaults.map((sub) => (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => setCidr(sub)}
                    className="text-[10px] sm:text-[11px] font-mono-num px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    {sub}
                  </button>
                ))}
              </div>
            )}
          </form>

          {result ? (
            <div className="surface-card rounded-xl sm:rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
              <div className="shrink-0 px-3 sm:px-5 py-2 sm:py-3 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 sm:gap-3 text-[11px] sm:text-xs flex-wrap min-w-0">
                  <span className="font-semibold font-mono-num truncate max-w-[40vw] sm:max-w-none">{result.cidr}</span>
                  <span className="text-[var(--text-muted)]">
                    {result.active_hosts.length}/{result.scanned_hosts} · {(result.duration_ms / 1000).toFixed(1)}s
                  </span>
                  {unregisteredCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                      {unregisteredCount} sin registrar
                    </span>
                  )}
                  {(result.rogue_count > 0 || result.changes_detected > 0) && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/10 text-rose-500 border border-rose-500/20">
                      {result.rogue_count} intruso(s) · {result.changes_detected} cambio(s)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyUnregistered}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setOnlyUnregistered(next);
                        saveOnlyUnregistered(next);
                      }}
                    />
                    Solo no registrados
                  </label>
                  <button
                    type="button"
                    onClick={handleClearResults}
                    className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-rose-500 border border-[var(--border-hairline)] cursor-pointer"
                    title="Quita la lista de este escaneo. No borra hallazgos ni equipos del inventario."
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Vaciar lista
                  </button>
                </div>
              </div>

              <div className="shrink-0 px-3 sm:px-5 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
                <div className="flex md:hidden items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      value={hostSearch}
                      onChange={(e) => setHostSearch(e.target.value)}
                      placeholder="Buscar IP, host, MAC..."
                      className="w-full h-11 pl-8 pr-8 rounded-xl text-xs input-field"
                    />
                    {hostSearch && (
                      <button
                        type="button"
                        onClick={() => setHostSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="Limpiar búsqueda"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <FilterTriggerButton
                    onClick={() => setHostFiltersOpen(true)}
                    activeCount={
                      (typeFilter !== 'all' ? 1 : 0) +
                      (portFilter ? 1 : 0) +
                      (onlyUnregistered ? 1 : 0)
                    }
                  />
                </div>
                <div className="hidden md:flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[140px]">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      value={hostSearch}
                      onChange={(e) => setHostSearch(e.target.value)}
                      placeholder="Buscar IP, host, MAC..."
                      className="w-full h-8 pl-8 pr-8 rounded-lg text-xs input-field"
                    />
                    {hostSearch && (
                      <button
                        type="button"
                        onClick={() => setHostSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        title="Limpiar búsqueda"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as DeviceType | 'all')}
                    className="h-8 px-2.5 rounded-lg text-xs input-field min-w-[140px]"
                  >
                    <option value="all">Todos los tipos</option>
                    {discoveredTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input
                    value={portFilter}
                    onChange={(e) => setPortFilter(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
                    placeholder="Puerto (ej. 445)"
                    className="h-8 w-28 px-2.5 rounded-lg text-xs font-mono-num input-field"
                  />
                  <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                    Mostrando {hosts.length} de {result.active_hosts.length}
                  </span>
                </div>
              </div>

              {/* Mobile host cards */}
              <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
                {hosts.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                    Ningún equipo coincide con la búsqueda o filtros.
                  </div>
                ) : (
                  <DataList>
                    {hosts.map((h) => (
                      <DataCard key={h.ip_address}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-mono-num font-medium text-[13px]">{h.ip_address}</div>
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              {h.hostname || 'Sin DNS inverso'}
                            </div>
                            <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                              <DeviceTypeBadge type={h.guessed_type} />
                              <span className="text-[11px] font-mono-num text-[var(--text-secondary)]">
                                {h.latency_ms != null ? `${h.latency_ms.toFixed(1)} ms` : '—'}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] font-mono-num text-[var(--text-muted)] truncate">
                              {h.mac_address || '—'}
                              {h.vendor ? ` · ${h.vendor}` : ''}
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {h.open_ports.length > 0 ? (
                                h.open_ports.map((p) => (
                                  <span
                                    key={p}
                                    className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] font-mono-num text-[10px] text-[var(--text-secondary)]"
                                  >
                                    {p}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[10px] text-[var(--text-muted)]">ICMP</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 pt-2 border-t border-[var(--border-hairline)]">
                          {h.already_registered && h.registered_device_id ? (
                            <button
                              type="button"
                              onClick={() => onSelectDevice(h.registered_device_id!)}
                              className="w-full h-11 rounded-xl text-[11px] font-medium btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer text-emerald-600 dark:text-emerald-400"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              En inventario
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!canOperate}
                              onClick={() => adopt(h)}
                              className="w-full h-11 rounded-xl text-[11px] font-medium btn-primary inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Adoptar
                            </button>
                          )}
                        </div>
                      </DataCard>
                    ))}
                  </DataList>
                )}
              </div>

              {/* Desktop host table */}
              <div className="hidden md:block flex-1 min-h-0 overflow-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                    <tr className="border-b border-[var(--border-hairline)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="py-3 px-4">IP / Hostname</th>
                      <th className="py-3 px-4">MAC / Fabricante</th>
                      <th className="py-3 px-4">Puertos / Banners</th>
                      <th className="py-3 px-4">Tipo sugerido</th>
                      <th className="py-3 px-4">Latencia</th>
                      <th className="py-3 px-4 text-right">Inventario</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
                    {hosts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 px-4 text-center text-[var(--text-muted)]">
                          Ningún equipo coincide con la búsqueda o filtros.
                        </td>
                      </tr>
                    ) : null}
                    {hosts.map((h) => (
                      <tr key={h.ip_address} className="hover:bg-[var(--bg-hover)]/50">
                        <td className="py-3 px-4">
                          <div className="font-mono-num font-medium">{h.ip_address}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {h.hostname || 'Sin DNS inverso'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono-num text-[11px]">{h.mac_address || '—'}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{h.vendor || ''}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1">
                            {h.open_ports.length > 0 ? (
                              h.open_ports.map((p) => (
                                <span
                                  key={p}
                                  className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] font-mono-num text-[10px] text-[var(--text-secondary)]"
                                >
                                  {p}
                                </span>
                              ))
                            ) : (
                              <span className="text-[var(--text-muted)]">ICMP</span>
                            )}
                          </div>
                          {h.banner && (
                            <div className="text-[10px] font-mono-num text-[var(--text-muted)] truncate max-w-[260px] mt-1">
                              {h.banner}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <DeviceTypeBadge type={h.guessed_type} />
                        </td>
                        <td className="py-3 px-4 font-mono-num">
                          {h.latency_ms != null ? `${h.latency_ms.toFixed(1)} ms` : '—'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {h.already_registered && h.registered_device_id ? (
                            <button
                              onClick={() => onSelectDevice(h.registered_device_id!)}
                              className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              En inventario
                            </button>
                          ) : (
                            <button
                              disabled={!canOperate}
                              onClick={() => adopt(h)}
                              className="h-7 px-2.5 rounded-md text-[11px] font-medium btn-primary inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Adoptar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : !scanning ? (
            <div className="surface-card rounded-2xl p-12 text-center space-y-2 flex-1 min-h-0 flex flex-col items-center justify-center">
              <Search className="w-6 h-6 mx-auto text-[var(--text-muted)] opacity-60" />
              <p className="text-sm font-medium">Listo para auditar la red local</p>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                Introduce el rango CIDR (ej. <code className="font-mono-num">192.168.1.0/24</code>) para detectar equipos, fabricantes OUI, puertos, intrusos y cambios de MAC.
              </p>
            </div>
          ) : null}
        </div>
      )}

      {/* TAB 2: SECURITY FINDINGS */}
      {tab === 'findings' && (
        <div className="flex-1 min-h-0 overflow-y-auto space-y-3 sm:space-y-4">
          <SegmentedTabs
            tabs={[
              { id: 'open', label: 'Abiertos' },
              { id: 'acknowledged', label: 'Reconocidos' },
              { id: 'resolved', label: 'Resueltos' },
              { id: 'all', label: 'Todos' },
            ]}
            value={findingFilter}
            onChange={setFindingFilter}
          />

          {/* Mobile finding cards */}
          <div className="md:hidden">
            {findings.length === 0 ? (
              <div className="p-10 text-center text-xs text-[var(--text-muted)]">
                Sin hallazgos de seguridad en esta vista.
              </div>
            ) : (
              <DataList>
                {findings.map((f) => (
                  <DataCard key={f.id}>
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CriticalityBadge criticality={f.severity} />
                        <span className="text-[10px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                          {f.finding_type}
                        </span>
                      </div>
                      <div className="text-[13px] font-medium">{f.summary}</div>
                      {f.details_json && (
                        <p className="text-[11px] font-mono-num text-[var(--text-secondary)] line-clamp-2">
                          {f.details_json}
                        </p>
                      )}
                      <div className="text-[11px] font-mono-num text-[var(--text-muted)] flex gap-3 flex-wrap">
                        {f.ip_address && <span>IP: {f.ip_address}</span>}
                        {f.mac_address && <span>MAC: {f.mac_address}</span>}
                        <span>{formatDateTime(f.detected_at)}</span>
                      </div>
                    </div>
                    {canOperate && f.status !== 'resolved' && (
                      <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] flex flex-col gap-2">
                        {f.finding_type === 'rogue_host' && f.ip_address && (
                          <button
                            type="button"
                            onClick={() =>
                              onAdoptHost({
                                ip_address: f.ip_address!,
                                mac_address: f.mac_address ?? undefined,
                              })
                            }
                            className="w-full h-11 rounded-xl text-[11px] font-medium btn-primary cursor-pointer"
                          >
                            Adoptar
                          </button>
                        )}
                        <div className="flex gap-2">
                          {f.status === 'open' && (
                            <button
                              type="button"
                              onClick={() => handleFindingStatus(f.id, 'acknowledged')}
                              className="flex-1 h-11 rounded-xl text-[11px] btn-secondary cursor-pointer"
                            >
                              Reconocer
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleFindingStatus(f.id, 'resolved')}
                            className="flex-1 h-11 rounded-xl text-[11px] btn-secondary cursor-pointer"
                          >
                            Resolver
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFindingStatus(f.id, 'ignored')}
                            className="h-11 px-3 rounded-xl text-[11px] text-[var(--text-muted)] btn-secondary cursor-pointer"
                          >
                            Ignorar
                          </button>
                        </div>
                      </div>
                    )}
                  </DataCard>
                ))}
              </DataList>
            )}
          </div>

          {/* Desktop findings list */}
          <div className="hidden md:block surface-card rounded-2xl divide-y divide-[var(--border-hairline)]">
            {findings.length === 0 ? (
              <div className="p-10 text-center text-xs text-[var(--text-muted)]">
                Sin hallazgos de seguridad en esta vista.
              </div>
            ) : (
              findings.map((f) => (
                <div key={f.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CriticalityBadge criticality={f.severity} />
                      <span className="text-[10px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                        {f.finding_type}
                      </span>
                      <span className="text-sm font-medium">{f.summary}</span>
                    </div>
                    {f.details_json && <p className="text-xs font-mono-num text-[var(--text-secondary)] truncate max-w-2xl">{f.details_json}</p>}
                    <div className="text-[11px] font-mono-num text-[var(--text-muted)] flex gap-3 flex-wrap">
                      {f.ip_address && <span>IP: {f.ip_address}</span>}
                      {f.mac_address && <span>MAC: {f.mac_address}</span>}
                      <span>Detectado: {formatDateTime(f.detected_at)}</span>
                    </div>
                  </div>
                  {canOperate && f.status !== 'resolved' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {f.finding_type === 'rogue_host' && f.ip_address && (
                        <button
                          onClick={() =>
                            onAdoptHost({
                              ip_address: f.ip_address!,
                              mac_address: f.mac_address ?? undefined,
                            })
                          }
                          className="h-7 px-2.5 rounded-md text-[11px] btn-primary cursor-pointer"
                        >
                          Adoptar
                        </button>
                      )}
                      {f.status === 'open' && (
                        <button
                          onClick={() => handleFindingStatus(f.id, 'acknowledged')}
                          className="h-7 px-2.5 rounded-md text-[11px] btn-secondary cursor-pointer"
                        >
                          Reconocer
                        </button>
                      )}
                      <button
                        onClick={() => handleFindingStatus(f.id, 'resolved')}
                        className="h-7 px-2.5 rounded-md text-[11px] btn-secondary cursor-pointer"
                      >
                        Resolver
                      </button>
                      <button
                        onClick={() => handleFindingStatus(f.id, 'ignored')}
                        className="h-7 px-2 rounded-md text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        Ignorar
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SCHEDULED AUDITS */}
      {tab === 'schedules' && (
        <div className="flex-1 min-h-0 overflow-y-auto space-y-6">
          <div className="flex items-center justify-between">
            <p className="text-xs text-[var(--text-muted)]">
              Ejecuta escaneos silenciosos periódicos para detectar equipos intrusos, suplantación MAC o puertos nuevos.
            </p>
            {isAdmin && (
              <button
                onClick={() => setSchedModal(true)}
                className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Programar auditoría</span>
                <span className="sm:hidden">Programar</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {schedules.length === 0 ? (
              <div className="md:col-span-2 surface-card rounded-2xl p-8 text-center text-xs text-[var(--text-muted)]">
                Sin auditorías programadas todavía.
              </div>
            ) : (
              schedules.map((s) => (
                <div key={s.id} className="surface-card rounded-2xl p-4 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-medium">{s.name}</div>
                    <div className="text-xs font-mono-num text-[var(--text-secondary)]">
                      {s.cidr} · cada {s.interval_min} min
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Última ejecución: {formatDateTime(s.last_run_at)}
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSchedule(s.id)}
                      className="h-11 w-11 md:h-auto md:w-auto md:p-1.5 rounded-xl md:rounded-md text-rose-500 inline-flex items-center justify-center cursor-pointer shrink-0"
                      aria-label="Eliminar programación"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Snapshot History */}
          {snapshots.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Historial de Escaneos Recientes
              </h3>

              {/* Mobile snapshot cards */}
              <div className="md:hidden">
                <DataList>
                  {snapshots.map((sn) => (
                    <DataCard key={sn.id}>
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-mono-num text-[var(--text-muted)]">
                              {formatDateTime(sn.created_at)}
                            </div>
                            <div className="font-mono-num text-[13px] font-medium break-all">
                              {sn.cidr}
                            </div>
                          </div>
                          <div className="text-right shrink-0 text-xs font-mono-num">
                            <div>
                              {sn.active_hosts_count}/{sn.scanned_hosts}
                            </div>
                            <div className="text-[var(--text-muted)]">
                              {(sn.duration_ms / 1000).toFixed(1)}s
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
                          <span className="text-xs text-amber-600 dark:text-amber-400 font-mono-num">
                            {sn.rogue_count} no registrados
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDiffA(sn.id)}
                              className={`min-h-11 min-w-11 rounded-xl text-xs font-medium inline-flex items-center justify-center cursor-pointer ${
                                diffA === sn.id
                                  ? 'btn-primary'
                                  : 'btn-secondary text-[var(--text-secondary)]'
                              }`}
                            >
                              A
                            </button>
                            <button
                              type="button"
                              onClick={() => setDiffB(sn.id)}
                              className={`min-h-11 min-w-11 rounded-xl text-xs font-medium inline-flex items-center justify-center cursor-pointer ${
                                diffB === sn.id
                                  ? 'btn-primary'
                                  : 'btn-secondary text-[var(--text-secondary)]'
                              }`}
                            >
                              B
                            </button>
                          </div>
                        </div>
                      </div>
                    </DataCard>
                  ))}
                </DataList>
              </div>

              {/* Desktop snapshot table */}
              <div className="hidden md:block surface-card rounded-2xl overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[11px] uppercase text-[var(--text-muted)]">
                      <th className="py-2.5 px-4">Fecha</th>
                      <th className="py-2.5 px-4">Subred</th>
                      <th className="py-2.5 px-4">Activos</th>
                      <th className="py-2.5 px-4">No registrados</th>
                      <th className="py-2.5 px-4">Duración</th>
                      <th className="py-2.5 px-4">Comparar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] font-mono-num">
                    {snapshots.map((sn) => (
                      <tr key={sn.id}>
                        <td className="py-2 px-4 text-[var(--text-muted)]">{formatDateTime(sn.created_at)}</td>
                        <td className="py-2 px-4">{sn.cidr}</td>
                        <td className="py-2 px-4">{sn.active_hosts_count}/{sn.scanned_hosts}</td>
                        <td className="py-2 px-4 text-amber-500">{sn.rogue_count}</td>
                        <td className="py-2 px-4">{(sn.duration_ms / 1000).toFixed(1)}s</td>
                        <td className="py-2 px-4 space-x-2">
                          <button
                            type="button"
                            onClick={() => setDiffA(sn.id)}
                            className={`text-[11px] cursor-pointer ${diffA === sn.id ? 'text-[var(--accent-fg)] font-semibold' : 'text-[var(--text-secondary)] hover:underline'}`}
                          >
                            A
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiffB(sn.id)}
                            className={`text-[11px] cursor-pointer ${diffB === sn.id ? 'text-[var(--accent-fg)] font-semibold' : 'text-[var(--text-secondary)] hover:underline'}`}
                          >
                            B
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {diffA && diffB && diffA !== diffB && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={diffLoading}
                    onClick={async () => {
                      setDiffLoading(true);
                      setDiff(null);
                      try {
                        const d = await api.getSnapshotDiff(diffA, diffB);
                        setDiff(d);
                      } catch (err) {
                        onToast(
                          err instanceof Error ? err.message : 'No se pudo comparar snapshots',
                          'error'
                        );
                      } finally {
                        setDiffLoading(false);
                      }
                    }}
                    className="min-h-11 h-11 md:min-h-0 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary cursor-pointer"
                  >
                    {diffLoading ? 'Comparando…' : 'Ver diferencias'}
                  </button>
                </div>
              )}
              {diff && (
                <div className="surface-card rounded-2xl p-4 space-y-3 text-xs">
                  <div className="font-semibold">Cambios entre snapshots</div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono-num">
                    <div>
                      <DiffIpList label="IPs nuevas" items={diff.added_ips} tone="text-emerald-600" />
                    </div>
                    <div>
                      <DiffIpList label="IPs ausentes" items={diff.removed_ips} tone="text-rose-600" />
                    </div>
                    <div>
                      <span className="text-[11px] text-[var(--text-muted)] uppercase">Cambios de campo</span>
                      <ul className="mt-1 space-y-1 max-h-32 overflow-auto">
                        {diff.changed.length === 0 ? (
                          <li className="text-[var(--text-muted)]">—</li>
                        ) : (
                          diff.changed.map((c, i) => (
                            <li key={`${c.ip_address}-${c.field}-${i}`}>
                              {c.ip_address} · {c.field}: {c.before ?? '—'} → {c.after ?? '—'}
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <FilterSheet
        open={hostFiltersOpen}
        onClose={() => setHostFiltersOpen(false)}
        title="Filtros de hosts"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setTypeFilter('all');
                setPortFilter('');
                setOnlyUnregistered(false);
                saveOnlyUnregistered(false);
              }}
              className="flex-1 h-11 rounded-xl btn-secondary text-xs cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => setHostFiltersOpen(false)}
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
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as DeviceType | 'all')}
            className="w-full h-11 px-3 rounded-xl text-xs input-field"
          >
            <option value="all">Todos los tipos</option>
            {discoveredTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Puerto
          </div>
          <input
            value={portFilter}
            onChange={(e) => setPortFilter(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
            placeholder="Ej. 445"
            className="w-full h-11 px-3 rounded-xl text-xs font-mono-num input-field"
          />
        </div>
        <label className="flex items-center gap-3 h-11 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={onlyUnregistered}
            onChange={(e) => {
              const next = e.target.checked;
              setOnlyUnregistered(next);
              saveOnlyUnregistered(next);
            }}
            className="h-4 w-4"
          />
          Solo no registrados
        </label>
      </FilterSheet>

      <Modal open={schedModal} onClose={() => setSchedModal(false)} title="Nueva auditoría programada" maxWidth="max-w-md">
        <form onSubmit={handleCreateSchedule} className="space-y-3">
          <input required value={sName} onChange={(e) => setSName(e.target.value)} placeholder="Ej. Auditoría VLAN Oficina" className="w-full h-9 px-3 rounded-lg text-xs input-field" />
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">IP, subred CIDR o rango</label>
            <input
              required
              value={sCidr}
              onChange={(e) => setSCidr(e.target.value)}
              placeholder="192.168.1.50 · 192.168.1.0/24 · 10.10.0.1-10.10.0.50"
              className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Intervalo (minutos)</label>
            <input type="number" min={5} max={1440} value={sInterval} onChange={(e) => setSInterval(Number(e.target.value))} className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSchedModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">Cancelar</button>
            <button type="submit" className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">Guardar</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function isValidIpv4(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

/** Acepta IP única, CIDR (/0–/32) o rango IP_INICIO-IP_FIN. */
function isValidScanTarget(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;

  if (trimmed.includes('-') && !trimmed.includes('/')) {
    const [start, end] = trimmed.split('-').map((s) => s.trim());
    return Boolean(start && end && isValidIpv4(start) && isValidIpv4(end));
  }

  if (trimmed.includes('/')) {
    const [base, mask] = trimmed.split('/');
    if (!base || mask === undefined || !isValidIpv4(base.trim())) return false;
    if (!/^\d{1,2}$/.test(mask.trim())) return false;
    const prefix = Number(mask.trim());
    return prefix >= 0 && prefix <= 32;
  }

  return isValidIpv4(trimmed);
}

function DiffIpList({
  label,
  items,
  tone,
}: {
  label: string;
  items: string[];
  tone: string;
}) {
  return (
    <>
      <span className="text-[11px] text-[var(--text-muted)] uppercase">{label}</span>
      <ul className={`mt-1 space-y-0.5 max-h-32 overflow-auto ${tone}`}>
        {items.length === 0 ? (
          <li className="text-[var(--text-muted)]">—</li>
        ) : (
          items.map((ip) => <li key={ip}>{ip}</li>)
        )}
      </ul>
    </>
  );
}
