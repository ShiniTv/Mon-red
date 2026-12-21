import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardList,
  Maximize2,
  Minimize2,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  IssueSummaryRow,
  OperatorRow,
  ServicePriority,
  ServiceRecordDto,
  ServiceStatus,
} from '../../types';
import {
  AssignTicketButtons,
  AssignTicketModal,
} from './AssignTicketControls';
import { Button, IconButton } from '../../components/ui/Button';
import { formatRelativeTime } from '../../components/ui/Primitives';
import { EmptyWorkbench, PageRoot } from '../../components/ui/EmptyWorkbench';
import type { HealthRingTone } from '../../components/ui/HealthRing';
import { PageSituation } from '../../components/ui/PageSituation';
import { SignalStrip } from '../../components/ui/SignalStrip';
import {
  DataCard,
  DataList,
  DataTableSurface,
  OperateRow,
  PageHeader,
  PanelShell,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';
import {
  WorkbenchGrid,
  WorkbenchMain,
  WorkbenchRail,
} from '../../components/ui/WorkbenchGrid';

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
      ? 'status-chip status-chip-danger'
      : s.tone === 'soon'
        ? 'status-chip status-chip-warn'
        : 'status-chip status-chip-ok';
  return (
    <span className={`text-xs font-medium font-mono-num px-1.5 py-0.5 rounded-md ${tone}`}>
      {s.label}
    </span>
  );
}

function PriorityDot({ priority }: { priority: ServicePriority }) {
  const tone =
    priority === 'critical'
      ? 'bg-[var(--status-danger-fg)]'
      : priority === 'high'
        ? 'bg-[var(--status-warn-fg)]'
        : priority === 'medium'
          ? 'bg-[var(--status-warn-border)]'
          : 'bg-[var(--text-muted)]';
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
      ? 'status-chip status-chip-warn'
      : status === 'scheduled'
        ? 'status-chip status-chip-info'
        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
  return (
    <span className={`text-xs font-medium tracking-wide px-1.5 py-0.5 rounded-md ${tone}`}>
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
  canOperate = false,
  onToast,
  onSelectTicket,
  onOpenQueue,
  onTvModeChange,
}: {
  orgName: string;
  currentUserId: string;
  canOperate?: boolean;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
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
  const [operators, setOperators] = useState<OperatorRow[]>([]);
  const [assignTarget, setAssignTarget] = useState<ServiceRecordDto | null>(null);
  const [assignBusy, setAssignBusy] = useState(false);
  const [openHistory, setOpenHistory] = useState<number[]>([]);
  const [breachedHistory, setBreachedHistory] = useState<number[]>([]);
  const [inProgressHistory, setInProgressHistory] = useState<number[]>([]);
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
    if (!canOperate) return;
    api.listOperators().then(setOperators).catch(() => setOperators([]));
  }, [canOperate]);

  async function handleAssign(id: string, userId: string | null) {
    setAssignBusy(true);
    try {
      await api.updateServiceRecord(id, {
        assigned_to_user_id: userId,
        clear_assignee: !userId,
      });
      const name = userId
        ? operators.find((op) => op.id === userId)?.full_name || 'técnico'
        : null;
      onToast?.(name ? `Ticket asignado a ${name}` : 'Ticket sin asignar', 'success');
      setAssignTarget(null);
      await load(true);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'No se pudo asignar el ticket', 'error');
    } finally {
      setAssignBusy(false);
    }
  }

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

  useEffect(() => {
    setOpenHistory((prev) => [...prev.slice(-31), openCount]);
    setBreachedHistory((prev) => [...prev.slice(-31), breachedCount]);
    setInProgressHistory((prev) => [...prev.slice(-31), inProgressCount]);
  }, [openCount, breachedCount, inProgressCount]);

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

  const queueTone: HealthRingTone =
    breachedCount > 0 ? 'danger' : highPriorityCount > 0 ? 'warn' : 'ok';

  const queueTitle =
    breachedCount > 0
      ? 'SLA vencidos en cola'
      : highPriorityCount > 0
        ? 'Prioridad alta pendiente'
        : active.length > 0
          ? 'Cola activa'
          : 'Sin tickets activos';

  const slaOkPct =
    active.length > 0
      ? Math.round(((active.length - breachedCount) / active.length) * 100)
      : 100;

  const filters: Array<{ id: QueueFilter; label: string }> = [
    { id: 'all', label: 'Todos' },
    { id: 'mine', label: 'Míos' },
    { id: 'unassigned', label: 'Sin asignar' },
    { id: 'breached', label: 'SLA vencido' },
  ];

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2 justify-end">
      <span className="font-mono-num text-[length:var(--type-caption)] md:text-[length:var(--type-body)] font-semibold tabular-nums text-[var(--text-secondary)] hidden sm:inline">
        {clock.toLocaleTimeString('es-ES', {
          hour: '2-digit',
          minute: '2-digit',
          second: tvMode ? '2-digit' : undefined,
        })}
      </span>
      {!tvMode && (
        <>
          <Button type="button" variant="secondary" size="sm" onClick={() => load()} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">Actualizar</span>
          </Button>
          <Button type="button" variant="secondary" size="sm" onClick={onOpenQueue}>
            Ir a cola
          </Button>
        </>
      )}
      <Button
        type="button"
        variant={tvMode ? 'primary' : 'secondary'}
        size="sm"
        onClick={toggleFullscreen}
      >
        {tvMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        {tvMode ? 'Salir TV' : 'Pantalla TV'}
      </Button>
    </div>
  );

  function renderIssueSummaryBody(compact: boolean) {
    if (issueSummary.length === 0) return null;
    return (
      <div
        className={
          compact
            ? 'grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5 md:gap-2'
            : 'flex gap-1.5 overflow-x-auto overscroll-contain pb-0.5 -mx-0.5 px-0.5 md:grid md:overflow-visible md:grid-cols-2 md:gap-2'
        }
      >
        {issueSummary.map((item) => {
          const selected = issueFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setIssueFilter((prev) => (prev === item.key ? null : item.key))}
              className={`text-left cursor-pointer min-h-11 touch-manipulation ${
                compact || tvMode
                  ? `surface-card rounded-[var(--radius-panel)] ${tvMode ? 'p-2' : 'px-2.5 py-2'}`
                  : `shrink-0 inline-flex items-center gap-1 min-h-11 px-2 rounded-[var(--radius-control)] border text-[length:var(--type-caption)] font-medium ${
                      selected
                        ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`
              } ${(compact || tvMode) && selected ? 'ring-1 ring-[var(--text-primary)]' : ''}`}
            >
              {compact || tvMode ? (
                <>
                  <div className="font-medium truncate text-[length:var(--type-caption)]">{item.label}</div>
                  <div
                    className={`font-mono-num font-semibold tabular-nums ${tvMode ? 'text-sm' : 'text-[length:var(--type-title)]'}`}
                  >
                    {item.total}
                  </div>
                  <div
                    className={`text-[var(--text-muted)] ${tvMode ? 'text-[9px]' : 'text-[length:var(--type-caption)]'}`}
                  >
                    {item.active} activos · {item.critical_active} críticos
                  </div>
                </>
              ) : (
                <>
                  <span className="truncate max-w-[6.5rem]">{item.label}</span>
                  <span className="font-mono-num tabular-nums text-[var(--text-secondary)]">
                    {item.total}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  function renderOperateQueueRow(row: ServiceRecordDto) {
    const breached = isSlaBreached(row);
    return (
      <OperateRow
        key={row.id}
        onClick={() => onSelectTicket(row.id)}
        leading={<PriorityDot priority={row.priority} />}
        title={row.title}
        chips={
          <>
            <SlaChip row={row} />
            <StatusChip status={row.status} />
            {breached && (
              <span className="status-chip status-chip-danger font-semibold uppercase">SLA</span>
            )}
          </>
        }
        meta={
          <>
            <span>{CATEGORY_LABELS[row.category] ?? row.category}</span>
            <span>{PRIORITY_LABELS[row.priority]}</span>
            {row.department ? <span className="truncate max-w-[140px]">{row.department}</span> : null}
            {row.assigned_to_name ? (
              <span className="truncate max-w-[120px]">{row.assigned_to_name}</span>
            ) : (
              <span className="text-[var(--status-warn-fg)]">Sin asignar</span>
            )}
            <span className="ml-auto md:ml-0 font-mono-num">{formatRelativeTime(row.updated_at)}</span>
          </>
        }
        className={
          breached
            ? 'border-l-2 border-l-[var(--status-danger-border)]'
            : row.priority === 'critical' || row.priority === 'high'
              ? 'border-l-2 border-l-[var(--status-warn-border)]'
              : ''
        }
        actions={
          canOperate && !tvMode ? (
            <AssignTicketButtons
              row={row}
              currentUserId={currentUserId}
              busy={assignBusy}
              onTake={() => handleAssign(row.id, currentUserId)}
              onOpenAssign={() => setAssignTarget(row)}
            />
          ) : undefined
        }
      />
    );
  }

  function queueCardClass(row: ServiceRecordDto) {
    const breached = isSlaBreached(row);
    if (breached) return 'ring-1 ring-[var(--status-danger-border)]';
    if (row.priority === 'critical' || row.priority === 'high') {
      return 'ring-1 ring-[var(--status-warn-border)]';
    }
    return '';
  }

  const fillWorkbench = active.length > 0 || issueSummary.length > 0;

  return (
    <PageRoot className={tvMode ? '!overflow-hidden' : ''}>
      {!tvMode && (
        <div className="hidden md:block shrink-0">
          <PageHeader
            title="Mesa de tickets"
            subtitle={`${orgName} · mesa de servicio en tiempo real`}
            actions={headerActions}
          />
        </div>
      )}

      {!tvMode && (
        <div className="md:hidden shrink-0 flex items-center justify-between gap-2">
          <span className="font-mono-num text-[length:var(--type-caption)] font-semibold tabular-nums">
            {clock.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
          </span>
          <div className="flex items-center gap-1">
            <IconButton label="Actualizar" onClick={() => load()} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </IconButton>
            <Button type="button" variant="secondary" size="sm" onClick={onOpenQueue}>
              Cola
            </Button>
            <IconButton label="Pantalla TV" onClick={toggleFullscreen}>
              <Maximize2 className="w-3.5 h-3.5" />
            </IconButton>
          </div>
        </div>
      )}

      {tvMode && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 surface-card rounded-[var(--radius-panel)] p-4 md:p-5">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-12 h-12 rounded-[var(--radius-control)] flex items-center justify-center shrink-0 ${
                breachedCount > 0
                  ? 'status-chip status-chip-danger border'
                  : highPriorityCount > 0
                    ? 'status-chip status-chip-warn border'
                    : 'status-chip status-chip-ok border'
              }`}
            >
              {breachedCount > 0 ? (
                <AlertTriangle className="w-6 h-6" />
              ) : (
                <ClipboardList className="w-6 h-6" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[length:var(--type-caption)] uppercase tracking-wide text-[var(--text-muted)] font-medium">
                Mesa de servicio · {orgName}
              </p>
              <h1 className="text-2xl md:text-3xl font-semibold tracking-tight line-clamp-2">
                {queueTitle}
              </h1>
            </div>
          </div>
          {headerActions}
        </div>
      )}

      <PageSituation
        variant={tvMode ? 'hero' : 'strip'}
        className={tvMode ? '!p-4 md:!p-5' : '!p-2 md:!p-2.5'}
        eyebrow={tvMode ? undefined : `Mesa de servicio · ${orgName}`}
        title={queueTitle}
        detail={`${openCount} abiertos · ${inProgressCount} en progreso · ${breachedCount} SLA vencido · ${scheduledCount} programados`}
        ring={{ pct: slaOkPct, tone: queueTone }}
        ringLabel="SLA OK"
        chips={[
          {
            label: 'Abiertos',
            value: openCount,
            tone: openCount > 0 ? 'warn' : 'neutral',
            onClick: () => setFilter('all'),
          },
          {
            label: 'SLA vencido',
            value: breachedCount,
            tone: breachedCount > 0 ? 'danger' : 'ok',
            onClick: () => setFilter('breached'),
          },
          {
            label: 'Alta / crítica',
            value: highPriorityCount,
            tone: highPriorityCount > 0 ? 'warn' : 'neutral',
          },
        ]}
      />

      {tvMode && (
        <SignalStrip
          items={[
            {
              id: 'open',
              kind: 'kpi',
              label: 'Abiertos',
              value: String(openCount),
              accent: openCount > 0 ? 'warn' : 'neutral',
            },
            {
              id: 'progress',
              kind: 'kpi',
              label: 'En progreso',
              value: String(inProgressCount),
              accent: inProgressCount > 0 ? 'warn' : 'neutral',
            },
            {
              id: 'breached',
              kind: 'kpi',
              label: 'SLA vencido',
              value: String(breachedCount),
              accent: breachedCount > 0 ? 'danger' : 'neutral',
            },
          ]}
        />
      )}

      <WorkbenchGrid layout="main-rail" fill={fillWorkbench} className={tvMode ? 'md:flex-1' : ''}>
        <WorkbenchMain className="flex flex-col gap-3 min-h-0 md:h-full">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <div className="md:hidden w-full min-w-0">
              <SelectMenu
                label="Cola"
                value={filter}
                onChange={setFilter}
                className="w-full [&>button]:w-full"
                options={filters.map((f) => ({ id: f.id, label: f.label }))}
              />
            </div>
            <div className="hidden md:block">
              <SegmentedTabs
                tabs={filters.map((f) => ({ id: f.id, label: f.label }))}
                value={filter}
                onChange={setFilter}
              />
            </div>
            <div className="text-[length:var(--type-caption)] text-[var(--text-muted)] font-mono-num">
              {filtered.length} en cola
              {tvMode && pageCount > 1 ? ` · pág. ${page + 1}/${pageCount}` : ''}
              {lastRefresh && !tvMode
                ? ` · act. ${formatRelativeTime(lastRefresh.toISOString())}`
                : ''}
            </div>
          </div>

          {tvMode ? (
            <div className="flex-1 min-h-0 overflow-y-auto">
              {loading && rows.length === 0 ? (
                <div className="flex items-center justify-center text-sm text-[var(--text-muted)] py-10">
                  Cargando tickets…
                </div>
              ) : visible.length === 0 ? (
                <EmptyWorkbench
                  title="Cola limpia"
                  detail="Sin tickets en esta vista o el filtro no tiene coincidencias."
                />
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {visible.map((row) => {
                    const breached = isSlaBreached(row);
                    return (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => onSelectTicket(row.id)}
                        className={`text-left surface-card rounded-[var(--radius-panel)] border transition-colors hover:bg-[var(--bg-hover)] p-3 min-h-11 ${
                          breached
                            ? 'border-[var(--status-danger-border)]'
                            : row.priority === 'critical' || row.priority === 'high'
                              ? 'border-[var(--status-warn-border)]'
                              : 'border-[var(--border-hairline)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <PriorityDot priority={row.priority} />
                            <span className="font-semibold truncate text-[length:var(--type-title)]">
                              {row.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <SlaChip row={row} />
                            <StatusChip status={row.status} />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--text-muted)] text-[length:var(--type-caption)]">
                          <span>{CATEGORY_LABELS[row.category] ?? row.category}</span>
                          <span>·</span>
                          <span>{PRIORITY_LABELS[row.priority]}</span>
                          {row.assigned_to_name ? (
                            <span className="truncate max-w-[120px]">{row.assigned_to_name}</span>
                          ) : (
                            <span className="text-[var(--status-warn-fg)]">Sin asignar</span>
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
          ) : (
            <PanelShell
              className="flex-1 min-h-0 md:flex md:flex-col"
              fill
              title="Cola activa"
              subtitle={
                lastRefresh
                  ? `Actualizado ${formatRelativeTime(lastRefresh.toISOString())}`
                  : undefined
              }
              count={filtered.length}
              bodyClassName="divide-y divide-[var(--border-hairline)] md:divide-y-0"
            >
              {loading && rows.length === 0 ? (
                <div className="px-3 py-10 text-sm text-[var(--text-muted)]">Cargando tickets…</div>
              ) : visible.length === 0 ? (
                <EmptyWorkbench
                  title="Cola limpia"
                  detail="Sin tickets en esta vista. La cola está limpia o el filtro no tiene coincidencias."
                />
              ) : (
                <>
                  <DataList className="md:hidden">
                    {visible.map((row) => (
                      <DataCard key={row.id} className={`!p-0 overflow-hidden ${queueCardClass(row)}`}>
                        {renderOperateQueueRow(row)}
                      </DataCard>
                    ))}
                  </DataList>
                  <DataTableSurface className="hidden md:block border-0 rounded-none shadow-none">
                    {visible.map((row) => renderOperateQueueRow(row))}
                  </DataTableSurface>
                </>
              )}
            </PanelShell>
          )}
        </WorkbenchMain>

        <WorkbenchRail className={`min-h-0 ${tvMode ? 'lg:col-span-1' : 'md:h-full flex flex-col'}`}>
          {issueSummary.length > 0 ? (
            <PanelShell
              className={fillWorkbench ? 'md:flex-1 md:min-h-0' : ''}
              fill={fillWorkbench}
              title="Qué ocurrió"
              subtitle="Filtro por tipo de falla"
              bodyClassName="p-2 md:p-3"
            >
              {renderIssueSummaryBody(tvMode)}
            </PanelShell>
          ) : (
            !tvMode && (
              <PanelShell title="Qué ocurrió" subtitle="Sin datos de resumen">
                <EmptyWorkbench title="Sin patrones aún" detail="Aparecerán al acumular tickets." />
              </PanelShell>
            )
          )}
        </WorkbenchRail>
      </WorkbenchGrid>
      <AssignTicketModal
        open={Boolean(assignTarget)}
        title={assignTarget?.title ?? ''}
        operators={operators}
        currentUserId={currentUserId}
        assignedToId={assignTarget?.assigned_to_user_id}
        busy={assignBusy}
        onClose={() => setAssignTarget(null)}
        onAssign={(userId) => {
          if (!assignTarget) return;
          return handleAssign(assignTarget.id, userId);
        }}
      />
    </PageRoot>
  );
}
