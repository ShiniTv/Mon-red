import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardList,
  Maximize2,
  Minimize2,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../api/client';
import type { IssueSummaryRow, ServicePriority, ServiceRecordDto, ServiceStatus } from '../../types';
import { formatRelativeTime } from '../../components/ui/Primitives';
import { SegmentedTabs } from '../../components/ui/ResponsiveData';

const POLL_MS = 18_000;
const TV_ROTATE_MS = 10_000;
const TV_PAGE_SIZE = 10;

const STATUS_LABELS: Record<ServiceStatus, string> = {
  scheduled: 'Programado',
  open: 'Abierto',
  in_progress: 'En progreso',
  closed: 'Cerrado',
  cancelled: 'Cancelado',
};

const PRIORITY_LABELS: Record<ServicePriority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  critical: 'Crítica',
};

const CATEGORY_LABELS: Record<string, string> = {
  hardware: 'Hardware',
  red: 'Red',
  impresora: 'Impresora',
  camara: 'Cámara',
  facturacion: 'Facturación',
  caja: 'Caja',
  software: 'Software',
  otro: 'Otro',
};

function slaState(row: { status: ServiceStatus; sla_due_at?: string | null }) {
  if (!row.sla_due_at || row.status === 'closed' || row.status === 'cancelled') {
    return null;
  }
  const due = new Date(row.sla_due_at).getTime();
  if (Number.isNaN(due)) return null;
  const mins = Math.round((due - Date.now()) / 60000);
  if (mins < 0) return { tone: 'breached' as const, label: `SLA +${Math.abs(mins)}m` };
  if (mins <= 30) return { tone: 'soon' as const, label: `SLA ${mins}m` };
  if (mins < 60) return { tone: 'ok' as const, label: `SLA ${mins}m` };
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return { tone: 'ok' as const, label: m ? `SLA ${h}h ${m}m` : `SLA ${h}h` };
}

function isSlaBreached(row: ServiceRecordDto) {
  const s = slaState(row);
  return s?.tone === 'breached';
}

function SlaChip({ row }: { row: ServiceRecordDto }) {
  const s = slaState(row);
  if (!s) return null;
  const tone =
    s.tone === 'breached'
      ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
      : s.tone === 'soon'
        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';
  return (
    <span className={`text-[10px] font-medium font-mono-num px-1.5 py-0.5 rounded-md ${tone}`}>
      {s.label}
    </span>
  );
}

function PriorityDot({ priority }: { priority: ServicePriority }) {
  const tone =
    priority === 'critical'
      ? 'bg-rose-500'
      : priority === 'high'
        ? 'bg-orange-500'
        : priority === 'medium'
          ? 'bg-amber-400'
          : 'bg-zinc-400';
  return (
    <span
      className={`inline-block w-1.5 h-1.5 rounded-full ${tone}`}
      title={PRIORITY_LABELS[priority]}
    />
  );
}

function StatusChip({ status }: { status: ServiceStatus }) {
  const tone =
    status === 'in_progress'
      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
      : status === 'scheduled'
        ? 'bg-sky-500/12 text-sky-700 dark:text-sky-400'
        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
  return (
    <span className={`text-[10px] font-medium tracking-wide px-1.5 py-0.5 rounded-md ${tone}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

type QueueFilter = 'all' | 'mine' | 'unassigned' | 'breached';

function inferIssueKey(row: ServiceRecordDto): string {
  const stored = row.issue_key?.trim();
  if (
    stored === 'facturadora' ||
    stored === 'red' ||
    stored === 'pc' ||
    stored === 'sistema' ||
    stored === 'impresora' ||
    stored === 'facturacion' ||
    stored === 'otros'
  ) {
    return stored;
  }
  switch (row.title.trim()) {
    case 'No imprime la facturadora':
    case 'No imprime facturadora':
      return 'facturadora';
    case 'Sin conexión a red / Wi-Fi':
    case 'Sin red / Wi-Fi':
      return 'red';
    case 'PC lenta o no enciende':
    case 'PC lenta/no enciende':
      return 'pc';
    case 'Error en sistema de ventas':
    case 'Error de sistema':
      return 'sistema';
    case 'Error de impresora':
      return 'impresora';
    case 'Error de facturación':
      return 'facturacion';
    default:
      return 'otros';
  }
}

export function TicketsDashboardPage({
  orgName,
  currentUserId,
  onSelectTicket,
  onOpenQueue,
  onTvModeChange,
}: {
  orgName: string;
  currentUserId: string;
  onSelectTicket: (id: string) => void;
  onOpenQueue: () => void;
  onTvModeChange?: (active: boolean) => void;
}) {
  const [rows, setRows] = useState<ServiceRecordDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [clock, setClock] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [issueFilter, setIssueFilter] = useState<string | null>(null);
  const [issueSummary, setIssueSummary] = useState<IssueSummaryRow[]>([]);
  const [page, setPage] = useState(0);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const tvMode = isFullscreen;

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [data, summary] = await Promise.all([
        api.listServiceRecords({ limit: 300 }),
        api.issueSummary().catch(() => [] as IssueSummaryRow[]),
      ]);
      setRows(data);
      setIssueSummary(summary);
      setLastRefresh(new Date());
    } catch {
      // keep previous rows on poll failure
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => load(true), POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  const active = useMemo(
    () =>
      rows.filter(
        (r) => r.status === 'open' || r.status === 'in_progress' || r.status === 'scheduled'
      ),
    [rows]
  );

  const openCount = active.filter((r) => r.status === 'open').length;
  const inProgressCount = active.filter((r) => r.status === 'in_progress').length;
  const scheduledCount = active.filter((r) => r.status === 'scheduled').length;
  const breachedCount = active.filter(isSlaBreached).length;
  const highPriorityCount = active.filter(
    (r) => r.priority === 'critical' || r.priority === 'high'
  ).length;

  const filtered = useMemo(() => {
    let list = active;
    if (filter === 'mine') {
      list = list.filter((r) => r.assigned_to_user_id === currentUserId);
    } else if (filter === 'unassigned') {
      list = list.filter((r) => !r.assigned_to_user_id);
    } else if (filter === 'breached') {
      list = list.filter(isSlaBreached);
    }
    if (issueFilter) {
      list = list.filter((r) => inferIssueKey(r) === issueFilter);
    }
    return [...list].sort((a, b) => {
      const pa = a.priority === 'critical' ? 0 : a.priority === 'high' ? 1 : a.priority === 'medium' ? 2 : 3;
      const pb = b.priority === 'critical' ? 0 : b.priority === 'high' ? 1 : b.priority === 'medium' ? 2 : 3;
      if (pa !== pb) return pa - pb;
      const sa = isSlaBreached(a) ? 0 : 1;
      const sb = isSlaBreached(b) ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [active, filter, currentUserId, issueFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / TV_PAGE_SIZE));

  useEffect(() => {
    setPage(0);
  }, [filter, issueFilter, filtered.length]);

  useEffect(() => {
    if (!tvMode || pageCount <= 1) return;
    const t = setInterval(() => setPage((p) => (p + 1) % pageCount), TV_ROTATE_MS);
    return () => clearInterval(t);
  }, [tvMode, pageCount]);

  const visible = tvMode
    ? filtered.slice(page * TV_PAGE_SIZE, page * TV_PAGE_SIZE + TV_PAGE_SIZE)
    : filtered;

  const headline =
    breachedCount > 0
      ? `${breachedCount} ticket(s) con SLA vencido`
      : highPriorityCount > 0
        ? `${highPriorityCount} ticket(s) de alta prioridad`
        : active.length > 0
          ? `${active.length} ticket(s) activos en mesa`
          : 'Cola de tickets en orden';

  const headlineTone =
    breachedCount > 0
      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25'
      : highPriorityCount > 0
        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25'
        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25';

  const filters: Array<{ id: QueueFilter; label: string }> = [
    { id: 'all', label: 'Todos' },
    { id: 'mine', label: 'Míos' },
    { id: 'unassigned', label: 'Sin asignar' },
    { id: 'breached', label: 'SLA vencido' },
  ];

  const kpis = [
    { label: 'Abiertos', value: openCount, tone: 'text-[var(--text-primary)]' },
    { label: 'En progreso', value: inProgressCount, tone: 'text-amber-600 dark:text-amber-400' },
    { label: 'Programados', value: scheduledCount, tone: 'text-sky-600 dark:text-sky-400' },
    {
      label: 'SLA vencido',
      value: breachedCount,
      tone: breachedCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text-primary)]',
    },
    {
      label: 'Críticos / Altos',
      value: highPriorityCount,
      tone: highPriorityCount > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-[var(--text-primary)]',
    },
  ];

  return (
    <div
      className={`h-full min-h-0 flex flex-col ${
        tvMode
          ? 'overflow-hidden gap-5'
          : 'overflow-y-auto md:overflow-hidden overscroll-contain gap-4'
      }`}
    >
      <div
        className={`shrink-0 surface-card rounded-[var(--radius-panel)] flex flex-col gap-3 ${
          tvMode ? 'p-5 md:p-6' : 'p-3 md:p-4'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div
              className={`${tvMode ? 'w-14 h-14' : 'w-10 h-10'} rounded-[var(--radius-panel)] flex items-center justify-center shrink-0 ${headlineTone}`}
            >
              {breachedCount > 0 ? (
                <AlertTriangle className={tvMode ? 'w-7 h-7' : 'w-5 h-5'} />
              ) : (
                <ClipboardList className={tvMode ? 'w-7 h-7' : 'w-5 h-5'} />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-wider text-[var(--text-muted)] font-medium line-clamp-1">
                Mesa de servicio · {orgName}
              </div>
              <h1
                className={`${
                  tvMode
                    ? 'text-2xl md:text-3xl'
                    : 'text-[var(--text-display)] md:text-[var(--text-xl,1.25rem)]'
                } font-semibold tracking-tight line-clamp-2`}
              >
                {headline}
              </h1>
            </div>
          </div>

          {/* Phone: clock + actions on one compact row */}
          {!tvMode && (
            <div className="flex md:hidden w-full items-center gap-2">
              <div className="font-mono-num text-lg font-semibold leading-none tabular-nums">
                {clock.toLocaleTimeString('es-ES', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </div>
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  onClick={() => load()}
                  className="min-h-11 min-w-11 h-11 w-11 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center cursor-pointer"
                  title="Actualizar"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={onOpenQueue}
                  className="min-h-11 h-11 px-3 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Cola
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="min-h-11 h-11 px-3 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  TV
                </button>
              </div>
            </div>
          )}

          <div className={`${tvMode ? 'flex' : 'hidden md:flex'} flex-wrap items-center gap-2 sm:gap-3`}>
            <div
              className={`font-mono-num tabular-nums ${
                tvMode ? 'text-2xl' : 'text-lg'
              } font-semibold tracking-tight`}
            >
              {clock.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            {!tvMode && (
              <button
                type="button"
                onClick={() => load()}
                className="min-h-11 h-11 md:min-h-0 md:h-8 px-3 md:px-2.5 rounded-[var(--radius-panel)] md:rounded-lg border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 cursor-pointer"
                title="Actualizar"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Actualizar</span>
              </button>
            )}
            {!tvMode && (
              <button
                type="button"
                onClick={onOpenQueue}
                className="min-h-11 h-11 md:min-h-0 md:h-8 px-3 md:px-2.5 rounded-[var(--radius-panel)] md:rounded-lg border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Ir a cola
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              className={`${
                tvMode ? 'h-10 px-3' : 'min-h-11 h-11 md:min-h-0 md:h-8 px-3 md:px-2.5'
              } rounded-[var(--radius-panel)] md:rounded-lg border border-[var(--border-hairline)] text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                tvMode
                  ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)] border-transparent'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {tvMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {tvMode ? 'Salir TV' : 'Pantalla TV'}
            </button>
          </div>
        </div>
      </div>

      <div className={`shrink-0 grid grid-cols-2 sm:grid-cols-5 gap-2 ${tvMode ? 'sm:gap-3' : ''}`}>
        {kpis.map((k) => (
          <div
            key={k.label}
            className={`surface-card rounded-[var(--radius-panel)] ${tvMode ? 'p-4' : 'p-3'} flex flex-col gap-1`}
          >
            <div className="text-xs uppercase tracking-wider text-[var(--text-muted)] font-medium">
              {k.label}
            </div>
            <div className={`font-mono-num font-semibold tabular-nums ${tvMode ? 'text-3xl' : 'text-2xl'} ${k.tone}`}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {issueSummary.length > 0 && (
        <div className="shrink-0">
          {!tvMode && (
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium mb-1.5">
              Qué ocurrió
            </div>
          )}
          <div className={`grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 ${tvMode ? 'gap-1.5' : 'gap-2'}`}>
            {issueSummary.map((item) => {
              const selected = issueFilter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setIssueFilter((prev) => (prev === item.key ? null : item.key))}
                  className={`surface-card rounded-[var(--radius-panel)] text-left cursor-pointer min-h-11 md:min-h-0 ${
                    tvMode ? 'p-2' : 'p-2.5'
                  } ${selected ? 'ring-1 ring-[var(--text-primary)]' : ''}`}
                >
                  <div className={`font-medium truncate ${tvMode ? 'text-[10px]' : 'text-[11px]'}`}>
                    {item.label}
                  </div>
                  <div className={`font-mono-num font-semibold tabular-nums ${tvMode ? 'text-sm' : 'text-lg'}`}>
                    {item.total}
                  </div>
                  <div className={`text-[var(--text-muted)] ${tvMode ? 'text-[9px]' : 'text-[10px]'}`}>
                    {item.active} activos · {item.critical_active} críticos
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="md:flex-1 md:min-h-0 flex flex-col gap-3">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            tabs={filters.map((f) => ({ id: f.id, label: f.label }))}
            value={filter}
            onChange={setFilter}
          />
          <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
            {filtered.length} en cola
            {tvMode && pageCount > 1 ? ` · pág. ${page + 1}/${pageCount}` : ''}
            {lastRefresh && !tvMode
              ? ` · act. ${formatRelativeTime(lastRefresh.toISOString())}`
              : ''}
          </div>
        </div>

        <div className="md:flex-1 md:min-h-0 md:overflow-y-auto">
          {loading && rows.length === 0 ? (
            <div className="md:h-full flex items-center justify-center text-sm text-[var(--text-muted)] py-10">
              Cargando tickets…
            </div>
          ) : visible.length === 0 ? (
            <div className="md:h-full flex flex-col items-center justify-center gap-2 text-center px-4 py-10">
              <ClipboardList className="w-8 h-8 text-[var(--text-muted)] opacity-50" />
              <div className="text-sm font-medium">Sin tickets en esta vista</div>
              <div className="text-xs text-[var(--text-muted)]">
                La cola está limpia o el filtro no tiene coincidencias.
              </div>
            </div>
          ) : (
            <div className={`grid gap-2 ${tvMode ? 'sm:grid-cols-2' : 'sm:grid-cols-1 lg:grid-cols-2'}`}>
              {visible.map((row) => {
                const breached = isSlaBreached(row);
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => onSelectTicket(row.id)}
                    className={`text-left surface-card rounded-[var(--radius-panel)] border transition-colors hover:bg-[var(--bg-hover)] ${
                      tvMode ? 'p-4' : 'p-3'
                    } ${
                      breached
                        ? 'border-rose-500/35'
                        : row.priority === 'critical' || row.priority === 'high'
                          ? 'border-orange-500/30'
                          : 'border-[var(--border-hairline)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <PriorityDot priority={row.priority} />
                        <span
                          className={`font-medium truncate ${tvMode ? 'text-base' : 'text-sm'}`}
                        >
                          {row.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <SlaChip row={row} />
                        <StatusChip status={row.status} />
                      </div>
                    </div>
                    <div
                      className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--text-muted)] ${
                        tvMode ? 'text-xs' : 'text-[11px]'
                      }`}
                    >
                      <span>{CATEGORY_LABELS[row.category] ?? row.category}</span>
                      <span>·</span>
                      <span>{PRIORITY_LABELS[row.priority]}</span>
                      {row.department ? (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[140px]">{row.department}</span>
                        </>
                      ) : null}
                      {row.assigned_to_name ? (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[120px]">{row.assigned_to_name}</span>
                        </>
                      ) : (
                        <>
                          <span>·</span>
                          <span className="text-amber-600 dark:text-amber-400">Sin asignar</span>
                        </>
                      )}
                      <span className="ml-auto font-mono-num">
                        {formatRelativeTime(row.updated_at)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
