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
import { Button, IconButton } from '../../components/ui/Button';
import { Field, TextInput } from '../../components/ui/Field';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatDateTime,
  Modal,
} from '../../components/ui/Primitives';
import { PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import {
  DataCard,
  DataList,
  DataRow,
  DataTableSurface,
  FilterSheet,
  FilterTriggerButton,
  KpiStat,
  OperateRow,
  PageHeader,
  PanelShell,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
import { WorkbenchGrid } from '../../components/ui/WorkbenchGrid';
import { SelectMenu } from '../../components/ui/SelectMenu';
import type { DeviceFormPrefill } from '../devices/DeviceFormModal';
import {
  clearLastScanResult,
  loadLastScanCidr,
  loadLastScanResult,
  loadOnlyUnregistered,
  loadScanTab,
  reconcileScanWithInventory,
  saveLastScanCidr,
  saveLastScanResult,
  saveOnlyUnregistered,
  saveScanTab,
} from './scanSession';

type Tab = 'manual' | 'findings' | 'schedules';

function initialScannerTab(): Tab {
  const savedResult = loadLastScanResult();
  const savedTab = loadScanTab('manual');
  // Prefer showing host list when a scan is still stored
  if (savedResult && savedResult.active_hosts.length > 0 && savedTab !== 'findings') {
    return 'manual';
  }
  return savedTab;
}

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
  const [tab, setTab] = useState<Tab>(() => initialScannerTab());
  const [cidr, setCidr] = useState(() => loadLastScanCidr('192.168.1.0/24'));
  const [defaults, setDefaults] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<ScanResponse | null>(() => loadLastScanResult());
  const [onlyUnregistered, setOnlyUnregistered] = useState(() => loadOnlyUnregistered());
  const [hostSearch, setHostSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<DeviceType | 'all'>('all');
  const [portFilter, setPortFilter] = useState('');
  const [scanFormExpanded, setScanFormExpanded] = useState(() => !loadLastScanResult());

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

  useEffect(() => {
    if (result) setScanFormExpanded(false);
  }, [result]);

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

  useEffect(() => {
    saveScanTab(tab);
  }, [tab]);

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
      setTab('manual');
      setScanFormExpanded(false);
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

  const fillManualWorkbench = tab === 'manual' && Boolean(result);
  const compactManualMode = tab === 'manual' && Boolean(result);

  function clearHostFilters() {
    setHostSearch('');
    setTypeFilter('all');
    setPortFilter('');
    setOnlyUnregistered(false);
    saveOnlyUnregistered(false);
  }

  return (
    <PageRoot>
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Auditoría y Descubrimiento de Red"
          titleMobile="Descubrimiento"
          subtitle="Escaneo de IP, CIDR o rango · OUI, banners, intrusos, cambios de MAC y puertos no autorizados."
        />
      </div>

      {!compactManualMode && (
        <PageSituation
          variant="strip"
          eyebrow="Descubrimiento"
          title={result ? 'Último escaneo' : 'Sin escaneos'}
          detail={
            result
              ? `${result.cidr} · ${result.active_hosts.length}/${result.scanned_hosts} activos · ${(result.duration_ms / 1000).toFixed(1)} s`
              : 'Introduce IP, CIDR o rango para auditar la red local.'
          }
          chips={[
            {
              label: 'Hallazgos',
              value: openFindingsCount,
              tone: openFindingsCount > 0 ? 'warn' : 'ok',
              onClick: openFindingsCount > 0 ? () => setTab('findings') : undefined,
            },
            {
              label: 'Sin registrar',
              value: unregisteredCount,
              tone: unregisteredCount > 0 ? 'warn' : 'neutral',
            },
            {
              label: 'Programadas',
              value: schedules.length,
              tone: 'neutral',
              onClick: schedules.length > 0 ? () => setTab('schedules') : undefined,
            },
          ]}
        />
      )}

      {/* Tabs + resumen compacto en línea cuando hay resultados */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5">
        <SegmentedTabs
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

        {compactManualMode && result && (
          <div className="hidden md:flex items-center gap-3 text-[length:var(--type-caption)] text-[var(--text-muted)]">
            <span>
              Último escaneo:{' '}
              <span className="font-mono-num font-medium text-[var(--text-primary)]">{result.cidr}</span>{' '}
              ({result.active_hosts.length}/{result.scanned_hosts} · {(result.duration_ms / 1000).toFixed(1)} s)
            </span>
            <button
              type="button"
              onClick={() => setTab('findings')}
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span>Hallazgos</span>
              <span className={`font-mono-num font-semibold ${openFindingsCount > 0 ? 'text-[var(--status-warn-fg)]' : 'text-[var(--status-ok-fg)]'}`}>
                {openFindingsCount}
              </span>
            </button>
            <span className="inline-flex items-center gap-1">
              <span>Sin registrar</span>
              <span className={`font-mono-num font-semibold ${unregisteredCount > 0 ? 'text-[var(--status-warn-fg)]' : 'text-[var(--text-primary)]'}`}>
                {unregisteredCount}
              </span>
            </span>
          </div>
        )}
      </div>

      {/* TAB 1: MANUAL SCAN */}
      {tab === 'manual' && (
        <WorkbenchGrid layout="full" fill={fillManualWorkbench}>
          <div
            className={`min-w-0 flex flex-col gap-2 ${
              fillManualWorkbench ? 'flex-1 min-h-0 md:flex-1 md:min-h-0' : ''
            }`}
          >
          <form
            onSubmit={handleScan}
            className={`shrink-0 surface-card rounded-[var(--radius-panel)] ${
              result && !scanFormExpanded ? 'px-2.5 py-2' : 'p-3 space-y-2'
            }`}
          >
            <div className="flex flex-wrap items-end gap-2">
              <Field
                label="IP, subred CIDR o rango"
                className={`flex-1 min-w-[180px] ${
                  result && !scanFormExpanded ? '[&_label]:sr-only' : '[&_label]:max-md:!sr-only'
                }`}
              >
                <TextInput
                  required
                  disabled={!canOperate || scanning}
                  value={cidr}
                  onChange={(e) => setCidr(e.target.value)}
                  placeholder="192.168.1.50 · 10.10.0.0/24 · 10.10.0.1-10.10.0.50"
                  aria-label="IP, subred CIDR o rango"
                  className="font-mono-num"
                />
              </Field>
              {result && !scanFormExpanded && defaults.length > 0 && (
                <div className="hidden xl:flex items-center gap-1">
                  {defaults.slice(0, 3).map((sub) => (
                    <Button
                      key={sub}
                      type="button"
                      variant={cidr === sub ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setCidr(sub)}
                      className="font-mono-num"
                      title={`Usar subred sugerida ${sub}`}
                    >
                      {sub}
                    </Button>
                  ))}
                </div>
              )}
              <Button type="submit" variant="primary" size="sm" disabled={!canOperate || scanning}>
                <Radar className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                {scanning ? 'Escaneando...' : 'Escanear'}
              </Button>
              {result && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-11 md:w-auto px-0 md:px-2"
                  onClick={() => setScanFormExpanded((v) => !v)}
                  title={scanFormExpanded ? 'Compactar barra de escaneo' : 'Mostrar sugeridas y ayuda'}
                  aria-label={scanFormExpanded ? 'Compactar barra de escaneo' : 'Mostrar sugeridas y ayuda'}
                  aria-expanded={scanFormExpanded}
                >
                  {scanFormExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span className="hidden md:inline text-[length:var(--type-caption)]">
                    {scanFormExpanded ? 'Menos' : 'Sugeridas'}
                  </span>
                </Button>
              )}
            </div>

            {(!result || scanFormExpanded) && (
              <>
                <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                  Para sondear un host concreto escribe solo su IP (ej.{' '}
                  <span className="font-mono-num">192.168.1.50</span>). También acepta CIDR y rangos{' '}
                  <span className="font-mono-num">IP_INICIO-IP_FIN</span>.
                </p>

                {defaults.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[length:var(--type-caption)] text-[var(--text-muted)] shrink-0">
                      Sugeridas:
                    </span>
                    {defaults.map((sub) => (
                      <Button
                        key={sub}
                        type="button"
                        variant={cidr === sub ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setCidr(sub)}
                        className="font-mono-num"
                      >
                        {sub}
                      </Button>
                    ))}
                  </div>
                )}
              </>
            )}
          </form>

          {result ? (
            <div className="surface-card rounded-[var(--radius-panel)] overflow-hidden flex-1 min-h-[300px] md:min-h-0 flex flex-col">
              <div className="shrink-0 px-3 py-1.5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[length:var(--type-caption)] flex-wrap min-w-0">
                  <span className="font-semibold font-mono-num truncate max-w-[40vw] md:max-w-none">
                    {result.cidr}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {result.active_hosts.length}/{result.scanned_hosts} activos ·{' '}
                    {(result.duration_ms / 1000).toFixed(1)}s
                  </span>
                  {unregisteredCount > 0 && (
                    <span className="status-chip status-chip-warn">
                      {unregisteredCount} sin registrar
                    </span>
                  )}
                  {(result.rogue_count > 0 || result.changes_detected > 0) && (
                    <span className="status-chip status-chip-danger">
                      {result.rogue_count} intruso(s) · {result.changes_detected} cambio(s)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="inline-flex items-center gap-2 text-[length:var(--type-label)] text-[var(--text-secondary)] cursor-pointer h-11 md:h-7">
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
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleClearResults}
                    title="Quita la lista de este escaneo. No borra hallazgos ni equipos del inventario."
                    className="hover:text-[var(--status-danger-fg)]"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Vaciar lista
                  </Button>
                </div>
              </div>

              <div className="shrink-0 px-3 py-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
                <div className="flex md:hidden items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <TextInput
                      value={hostSearch}
                      onChange={(e) => setHostSearch(e.target.value)}
                      placeholder="Buscar IP, host, MAC..."
                      aria-label="Buscar IP, host, MAC"
                      className="!pl-8 !pr-10"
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
                    iconOnly
                  />
                </div>
                <div className="hidden md:flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[140px]">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <TextInput
                      value={hostSearch}
                      onChange={(e) => setHostSearch(e.target.value)}
                      placeholder="Buscar IP, host, MAC..."
                      aria-label="Buscar IP, host, MAC"
                      className="!pl-8 !pr-8"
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
                  <SelectMenu
                    label="Tipo"
                    value={typeFilter}
                    onChange={(id) => setTypeFilter(id as DeviceType | 'all')}
                    options={[
                      { id: 'all', label: 'Todos los tipos' },
                      ...discoveredTypes.map((t) => ({ id: t, label: t })),
                    ]}
                  />
                  <TextInput
                    aria-label="Puerto"
                    inputMode="numeric"
                    value={portFilter}
                    onChange={(e) => setPortFilter(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
                    placeholder="Puerto (ej. 445)"
                    className="!w-28 font-mono-num"
                  />
                  <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">
                    Mostrando {hosts.length} de {result.active_hosts.length}
                  </span>
                </div>
              </div>

              {/* Phone: compact host cards */}
              <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain p-2">
                {hosts.length === 0 ? (
                  <div className="px-2 py-6 text-center space-y-2 text-[length:var(--type-caption)] text-[var(--text-muted)]">
                    <p>
                      {result.active_hosts.length === 0
                        ? `No se detectaron equipos activos en ${result.cidr} (0/${result.scanned_hosts} sondas).`
                        : 'Ningún equipo coincide con la búsqueda o filtros.'}
                    </p>
                    {result.active_hosts.length > 0 && (
                      <Button type="button" variant="secondary" size="sm" onClick={clearHostFilters}>
                        Limpiar filtros
                      </Button>
                    )}
                  </div>
                ) : (
                  <DataList>
                    {hosts.map((h) => (
                      <DataCard key={h.ip_address}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="font-mono-num font-semibold text-[length:var(--type-body)]">
                              {h.ip_address}
                            </div>
                            <div className="meta text-[length:var(--type-caption)] text-[var(--text-muted)] truncate">
                              {h.hostname || 'Sin DNS inverso'}
                              {' · '}
                              {h.latency_ms != null ? `${h.latency_ms.toFixed(1)} ms` : '—'}
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <DeviceTypeBadge type={h.guessed_type} />
                              <span className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)] truncate">
                                {h.mac_address || '—'}
                                {h.vendor ? ` · ${h.vendor}` : ''}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {h.open_ports.length > 0 ? (
                                h.open_ports.map((p) => (
                                  <span
                                    key={p}
                                    className="px-1.5 py-px rounded bg-[var(--bg-subtle)] font-mono-num text-[length:var(--type-caption)] text-[var(--text-secondary)]"
                                  >
                                    {p}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                                  ICMP
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="mt-1.5 pt-1.5 border-t border-[var(--border-hairline)]">
                          {h.already_registered && h.registered_device_id ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="w-full text-[var(--status-ok-fg)]"
                              onClick={() => onSelectDevice(h.registered_device_id!)}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              En inventario
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              className="w-full"
                              disabled={!canOperate}
                              onClick={() => adopt(h)}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Adoptar
                            </Button>
                          )}
                        </div>
                      </DataCard>
                    ))}
                  </DataList>
                )}
              </div>

              {/* Desktop: dense host table */}
              <div className="hidden md:block flex-1 min-h-0 overflow-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                    <tr className="border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="py-2 px-3">IP / Hostname</th>
                      <th className="py-2 px-3">MAC / Fabricante</th>
                      <th className="py-2 px-3">Puertos / Banners</th>
                      <th className="py-2 px-3">Tipo sugerido</th>
                      <th className="py-2 px-3">Latencia</th>
                      <th className="py-2 px-3 text-right">Inventario</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] text-[length:var(--type-label)]">
                    {hosts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-8 text-center text-[length:var(--type-caption)] text-[var(--text-muted)]"
                        >
                          <div className="flex flex-col items-center gap-2">
                            <span>
                              {result.active_hosts.length === 0
                                ? `No se detectaron equipos activos en ${result.cidr} (0/${result.scanned_hosts} sondas).`
                                : 'Ningún equipo coincide con la búsqueda o filtros.'}
                            </span>
                            {result.active_hosts.length > 0 && (
                              <Button type="button" variant="secondary" size="sm" onClick={clearHostFilters}>
                                Limpiar filtros
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                    {hosts.map((h) => (
                      <tr key={h.ip_address} className="hover:bg-[var(--bg-hover)]/50">
                        <td className="py-2 px-3">
                          <div className="font-mono-num font-semibold text-[length:var(--type-body)]">
                            {h.ip_address}
                          </div>
                          <div className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                            {h.hostname || 'Sin DNS inverso'}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-mono-num text-[length:var(--type-caption)]">
                            {h.mac_address || '—'}
                          </div>
                          <div className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                            {h.vendor || ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1">
                            {h.open_ports.length > 0 ? (
                              h.open_ports.map((p) => (
                                <span
                                  key={p}
                                  className="px-1.5 py-px rounded bg-[var(--bg-subtle)] font-mono-num text-[length:var(--type-caption)] text-[var(--text-secondary)]"
                                >
                                  {p}
                                </span>
                              ))
                            ) : (
                              <span className="text-[var(--text-muted)]">ICMP</span>
                            )}
                          </div>
                          {h.banner && (
                            <div className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)] truncate max-w-[260px] mt-0.5">
                              {h.banner}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <DeviceTypeBadge type={h.guessed_type} />
                        </td>
                        <td className="py-2 px-3 font-mono-num">
                          {h.latency_ms != null ? `${h.latency_ms.toFixed(1)} ms` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {h.already_registered && h.registered_device_id ? (
                            <button
                              type="button"
                              onClick={() => onSelectDevice(h.registered_device_id!)}
                              className="inline-flex items-center gap-1 text-[length:var(--type-caption)] text-[var(--status-ok-fg)] hover:underline cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              En inventario
                            </button>
                          ) : (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              disabled={!canOperate}
                              onClick={() => adopt(h)}
                            >
                              <Plus className="w-3 h-3" />
                              Adoptar
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : !scanning ? (
            <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)] flex-1 min-h-0">
              <p>Listo para auditar la red local.</p>
              <p className="mt-0.5">
                Introduce IP, CIDR (ej. <span className="font-mono-num">192.168.1.0/24</span>) o rango
                para detectar equipos, OUI, puertos, intrusos y cambios de MAC.
              </p>
            </div>
          ) : null}
          </div>
        </WorkbenchGrid>
      )}

      {/* TAB 2: SECURITY FINDINGS */}
      {tab === 'findings' && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 md:space-y-2.5 phone-tab-pad md:pb-0">
          <div className="shrink-0 grid grid-cols-2 gap-1.5 max-w-xs">
            <KpiStat label="Hallazgos" value={String(findings.length)} accent={findings.length > 0 ? 'warn' : 'ok'} />
            <KpiStat label="Vista" value={findingFilter === 'open' ? 'Abiertos' : findingFilter} />
          </div>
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

          {findings.length === 0 ? (
            <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Sin hallazgos de seguridad en esta vista.
            </div>
          ) : (
            <PanelShell
              title="Hallazgos de seguridad"
              count={findings.length}
              bodyClassName="divide-y divide-[var(--border-hairline)]"
            >
              {findings.map((f) => (
                <OperateRow
                  key={f.id}
                  title={<span className="line-clamp-2">{f.summary}</span>}
                  chips={
                    <>
                      <CriticalityBadge criticality={f.severity} />
                      <span className="status-chip status-chip-neutral font-mono-num uppercase">
                        {f.finding_type}
                      </span>
                    </>
                  }
                  meta={
                    <>
                      {f.details_json && (
                        <span className="font-mono-num line-clamp-2 text-[var(--text-secondary)] font-sans font-normal">
                          {f.details_json}
                        </span>
                      )}
                      {f.ip_address && <span>IP: {f.ip_address}</span>}
                      {f.mac_address && <span>MAC: {f.mac_address}</span>}
                      <span>{formatDateTime(f.detected_at)}</span>
                    </>
                  }
                  actions={
                    canOperate && f.status !== 'resolved' ? (
                      <>
                        {f.finding_type === 'rogue_host' && f.ip_address && (
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            onClick={() =>
                              onAdoptHost({
                                ip_address: f.ip_address!,
                                hostname: f.ip_address!,
                                display_name: `Equipo-${f.ip_address!.split('.').pop()}`,
                                mac_address: f.mac_address ?? undefined,
                              })
                            }
                          >
                            Adoptar
                          </Button>
                        )}
                        {f.status === 'open' && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => handleFindingStatus(f.id, 'acknowledged')}
                          >
                            Reconocer
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleFindingStatus(f.id, 'resolved')}
                        >
                          Resolver
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleFindingStatus(f.id, 'ignored')}
                        >
                          Ignorar
                        </Button>
                      </>
                    ) : undefined
                  }
                />
              ))}
            </PanelShell>
          )}
        </div>
      )}

      {/* TAB 3: SCHEDULED AUDITS */}
      {tab === 'schedules' && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 md:space-y-4 phone-tab-pad md:pb-0">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] min-w-0">
              Ejecuta escaneos silenciosos periódicos para detectar equipos intrusos, suplantación MAC o
              puertos nuevos.
            </p>
            {isAdmin && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="shrink-0"
                onClick={() => setSchedModal(true)}
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Programar auditoría</span>
                <span className="md:hidden">Programar</span>
              </Button>
            )}
          </div>

          {schedules.length === 0 ? (
            <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Sin auditorías programadas todavía.
            </div>
          ) : (
            <PanelShell
              title="Auditorías programadas"
              count={schedules.length}
              bodyClassName="divide-y divide-[var(--border-hairline)]"
            >
              {schedules.map((s) => (
                <OperateRow
                  key={s.id}
                  title={s.name}
                  meta={
                    <>
                      <span className="font-mono-num">
                        {s.cidr} · cada {s.interval_min} min
                      </span>
                      <span>Última ejecución: {formatDateTime(s.last_run_at)}</span>
                    </>
                  }
                  actions={
                    isAdmin ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="text-[var(--status-danger-fg)]"
                        onClick={() => handleDeleteSchedule(s.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Eliminar
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </PanelShell>
          )}

          {/* Snapshot History */}
          {snapshots.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[length:var(--type-caption)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Historial de Escaneos Recientes
              </h3>

              <DataList className="md:hidden">
                {snapshots.map((sn) => (
                  <DataCard key={sn.id}>
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="meta text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                            {formatDateTime(sn.created_at)}
                          </div>
                          <div className="font-mono-num text-[length:var(--type-body)] font-semibold break-all">
                            {sn.cidr}
                          </div>
                        </div>
                        <div className="text-right shrink-0 text-[length:var(--type-label)] font-mono-num">
                          <div>
                            {sn.active_hosts_count}/{sn.scanned_hosts}
                          </div>
                          <div className="text-[var(--text-muted)]">
                            {(sn.duration_ms / 1000).toFixed(1)}s
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
                        <span className="status-chip status-chip-warn font-mono-num">
                          {sn.rogue_count} no registrados
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant={diffA === sn.id ? 'primary' : 'secondary'}
                            className="min-w-11"
                            onClick={() => setDiffA(sn.id)}
                          >
                            A
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant={diffB === sn.id ? 'primary' : 'secondary'}
                            className="min-w-11"
                            onClick={() => setDiffB(sn.id)}
                          >
                            B
                          </Button>
                        </div>
                      </div>
                    </div>
                  </DataCard>
                ))}
              </DataList>

              <div className="hidden md:block surface-card rounded-[var(--radius-panel)] overflow-hidden">
                <table className="w-full text-left border-collapse text-[length:var(--type-label)]">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] uppercase text-[var(--text-muted)]">
                      <th className="py-2 px-3">Fecha</th>
                      <th className="py-2 px-3">Subred</th>
                      <th className="py-2 px-3">Activos</th>
                      <th className="py-2 px-3">No registrados</th>
                      <th className="py-2 px-3">Duración</th>
                      <th className="py-2 px-3">Comparar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] font-mono-num">
                    {snapshots.map((sn) => (
                      <tr key={sn.id} className="hover:bg-[var(--bg-hover)]/50">
                        <td className="py-2 px-3 text-[var(--text-muted)]">
                          {formatDateTime(sn.created_at)}
                        </td>
                        <td className="py-2 px-3">{sn.cidr}</td>
                        <td className="py-2 px-3">
                          {sn.active_hosts_count}/{sn.scanned_hosts}
                        </td>
                        <td className="py-2 px-3 text-[var(--status-warn-fg)]">{sn.rogue_count}</td>
                        <td className="py-2 px-3">{(sn.duration_ms / 1000).toFixed(1)}s</td>
                        <td className="py-2 px-3 space-x-2">
                          <button
                            type="button"
                            onClick={() => setDiffA(sn.id)}
                            className={`text-[length:var(--type-caption)] cursor-pointer ${
                              diffA === sn.id
                                ? 'text-[var(--accent-fg)] font-semibold'
                                : 'text-[var(--text-secondary)] hover:underline'
                            }`}
                          >
                            A
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiffB(sn.id)}
                            className={`text-[length:var(--type-caption)] cursor-pointer ${
                              diffB === sn.id
                                ? 'text-[var(--accent-fg)] font-semibold'
                                : 'text-[var(--text-secondary)] hover:underline'
                            }`}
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
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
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
                  >
                    {diffLoading ? 'Comparando…' : 'Ver diferencias'}
                  </Button>
                </div>
              )}
              {diff && (
                <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2 text-[length:var(--type-label)]">
                  <div className="font-semibold text-[length:var(--type-body)]">Cambios entre snapshots</div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono-num">
                    <div>
                      <DiffIpList
                        label="IPs nuevas"
                        items={diff.added_ips}
                        tone="text-[var(--status-ok-fg)]"
                      />
                    </div>
                    <div>
                      <DiffIpList
                        label="IPs ausentes"
                        items={diff.removed_ips}
                        tone="text-[var(--status-danger-fg)]"
                      />
                    </div>
                    <div>
                      <span className="text-[length:var(--type-caption)] text-[var(--text-muted)] uppercase">
                        Cambios de campo
                      </span>
                      <ul className="mt-1 space-y-0.5 max-h-32 overflow-auto">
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
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => {
                setTypeFilter('all');
                setPortFilter('');
                setOnlyUnregistered(false);
                saveOnlyUnregistered(false);
              }}
            >
              Limpiar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="flex-1"
              onClick={() => setHostFiltersOpen(false)}
            >
              Aplicar
            </Button>
          </div>
        }
      >
        <Field label="Tipo">
          <SelectMenu
            label="Tipo"
            className="w-full"
            value={typeFilter}
            onChange={(id) => setTypeFilter(id as DeviceType | 'all')}
            options={[
              { id: 'all', label: 'Todos los tipos' },
              ...discoveredTypes.map((t) => ({ id: t, label: t })),
            ]}
          />
        </Field>
        <Field label="Puerto">
          <TextInput
            inputMode="numeric"
            value={portFilter}
            onChange={(e) => setPortFilter(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
            placeholder="Ej. 445"
            className="font-mono-num"
          />
        </Field>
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
          <Field label="Nombre">
            <TextInput
              required
              value={sName}
              onChange={(e) => setSName(e.target.value)}
              placeholder="Ej. Auditoría VLAN Oficina"
            />
          </Field>
          <Field label="IP, subred CIDR o rango">
            <TextInput
              required
              value={sCidr}
              onChange={(e) => setSCidr(e.target.value)}
              placeholder="192.168.1.50 · 192.168.1.0/24 · 10.10.0.1-10.10.0.50"
              className="font-mono-num"
            />
          </Field>
          <Field label="Intervalo (minutos)">
            <TextInput
              type="number"
              min={5}
              max={1440}
              value={sInterval}
              onChange={(e) => setSInterval(Number(e.target.value))}
              className="font-mono-num"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setSchedModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Guardar
            </Button>
          </div>
        </form>
      </Modal>
    </PageRoot>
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
      <span className="text-[length:var(--type-caption)] text-[var(--text-muted)] uppercase">{label}</span>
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
