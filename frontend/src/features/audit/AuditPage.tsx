import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  AlertChannelRow,
  AuditChainVerification,
  AuditLogEntry,
  AuditSummaryReport,
  ScheduledReportRow,
} from '../../types';
import { Button, IconButton } from '../../components/ui/Button';
import { Callout } from '../../components/ui/Callout';
import { Checkbox } from '../../components/ui/Checkbox';
import { DropdownMenu } from '../../components/ui/DropdownMenu';
import { TextInput } from '../../components/ui/Field';
import {
  CriticalityBadge,
  DEVICE_TYPE_META,
  formatDateTime,
  Modal,
  StatusBadge,
} from '../../components/ui/Primitives';
import {
  DataCard,
  DataList,
  DataRow,
  DataTableSurface,
  KpiStat,
  OperateRow,
  PageHeader,
  PanelShell,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import { WorkbenchGrid } from '../../components/ui/WorkbenchGrid';

type AuditTab = 'logs' | 'report' | 'scheduled';

export function AuditPage({
  isAdmin,
  onToast,
  productName = 'MON-RED',
}: {
  isAdmin: boolean;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  productName?: string;
}) {
  const [tab, setTab] = useState<AuditTab>('logs');
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState('');
  const [onlyRemote, setOnlyRemote] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);
  const [chainResult, setChainResult] = useState<AuditChainVerification | null>(null);

  const [reportDays, setReportDays] = useState(30);
  const [report, setReport] = useState<AuditSummaryReport | null>(null);
  const [loading, setLoading] = useState(false);

  const [scheduled, setScheduled] = useState<ScheduledReportRow[]>([]);
  const [channels, setChannels] = useState<AlertChannelRow[]>([]);
  const [schedModal, setSchedModal] = useState(false);
  const [srName, setSrName] = useState('');
  const [srFreq, setSrFreq] = useState<'daily' | 'weekly'>('weekly');
  const [srChannelId, setSrChannelId] = useState('');

  async function loadLogs() {
    setLoading(true);
    try {
      const data = await api.listAuditLogs({
        search: search.trim() || undefined,
        limit: 200,
      });
      setLogs(data);
    } finally {
      setLoading(false);
    }
  }

  async function loadReport(days = reportDays) {
    setLoading(true);
    try {
      setReport(await api.executiveReport(days));
    } finally {
      setLoading(false);
    }
  }

  async function loadScheduled() {
    try {
      const [sr, ch] = await Promise.all([
        api.listScheduledReports(),
        api.listAlertChannels().catch(() => []),
      ]);
      setScheduled(sr);
      setChannels(ch);
      if (!srChannelId && ch[0]) setSrChannelId(ch[0].id);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (tab === 'logs') loadLogs();
    else if (tab === 'report') loadReport(reportDays);
    else loadScheduled();
  }, [tab, reportDays]);

  async function handleVerifyChain() {
    try {
      const res = await api.verifyAuditChain();
      setChainResult(res);
      onToast?.(
        res.valid
          ? `Cadena SHA-256 íntegra (${res.verified_chained_entries} registros verificados)`
          : `¡Alerta! Inconsistencia detectada en bitácora`,
        res.valid ? 'success' : 'error'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Error verificando cadena', 'error');
    }
  }

  async function handleCreateScheduled(e: React.FormEvent) {
    e.preventDefault();
    if (!srChannelId) {
      onToast?.('Selecciona un canal de destino', 'error');
      return;
    }
    try {
      await api.createScheduledReport({
        name: srName.trim(),
        frequency: srFreq,
        channel_id: srChannelId,
        report_type: 'executive',
      });
      onToast?.('Reporte programado guardado', 'success');
      setSchedModal(false);
      setSrName('');
      loadScheduled();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Error creando reporte programado', 'error');
    }
  }

  async function handleDeleteScheduled(id: string) {
    try {
      await api.deleteScheduledReport(id);
      onToast?.('Reporte programado eliminado', 'info');
      loadScheduled();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Error eliminando', 'error');
    }
  }

  const displayedLogs = onlyRemote
    ? logs.filter((l) => l.action.startsWith('remote.'))
    : logs;

  const logsEmpty =
    loading && displayedLogs.length === 0
      ? 'Cargando bitácora...'
      : displayedLogs.length === 0
        ? 'No hay registros de auditoría para este filtro.'
        : null;

  const remoteInLogs = useMemo(
    () => logs.filter((l) => l.action.startsWith('remote.')).length,
    [logs]
  );

  const fillWorkbench =
    tab === 'logs'
      ? displayedLogs.length > 0
      : tab === 'report'
        ? Boolean(report)
        : scheduled.length > 0;

  const exportItems = [
    {
      id: 'inventory',
      label: 'Inventario CSV',
      href: '/api/reports/inventory.csv',
    },
    {
      id: 'xlsx',
      label: 'Excel (.xlsx)',
      href: `/api/reports/executive.xlsx?days=${reportDays}`,
    },
    ...(tab === 'report'
      ? [
          {
            id: 'pdf',
            label: 'Imprimir / PDF',
            onSelect: () => {
              window.open(
                `/api/reports/executive.html?days=${reportDays}`,
                '_blank',
                'noopener,noreferrer',
              );
            },
          },
        ]
      : []),
  ];

  return (
    <PageRoot>
      <div className="hidden md:block no-print">
        <PageHeader
          title="Auditoría, SLA y Reportes"
          titleMobile="Auditoría"
          subtitle="Bitácora inmutable encadenada SHA-256 con IP de origen y diffs, reportes ejecutivos SLA/MTTR y exportación Excel/PDF."
          actions={
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <Button href="/api/reports/inventory.csv" variant="secondary" size="sm">
                <Download className="w-3.5 h-3.5" />
                Inventario CSV
              </Button>
              <Button href="/api/reports/audit.csv" variant="secondary" size="sm">
                <Download className="w-3.5 h-3.5" />
                Bitácora CSV
              </Button>
              <Button
                href={`/api/reports/executive.xlsx?days=${reportDays}`}
                variant="secondary"
                size="sm"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--status-ok-fg)]" />
                Excel (.xlsx)
              </Button>
              {tab === 'report' && (
                <Button
                  href={`/api/reports/executive.html?days=${reportDays}`}
                  variant="primary"
                  size="sm"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir / PDF
                </Button>
              )}
            </div>
          }
        />
      </div>

      {/* Tabs: SelectMenu on phone, segmented on md+ */}
      <div className="shrink-0 border-b border-[var(--border-hairline)] pb-1.5 no-print">
        <div className="md:hidden flex items-center gap-1.5">
          <SelectMenu
            label="Vista"
            value={tab}
            onChange={setTab}
            className="flex-1 min-w-0 [&>button]:w-full"
            options={[
              { id: 'logs', label: 'Bitácora SHA-256' },
              { id: 'report', label: 'Reporte SLA / MTTR' },
              { id: 'scheduled', label: 'Programados' },
            ]}
          />
          <DropdownMenu
            label="Exportar"
            trigger={
              <IconButton label="Exportar">
                <Download className="w-3.5 h-3.5" />
              </IconButton>
            }
            items={exportItems}
          />
        </div>
        <div className="hidden md:block">
          <SegmentedTabs
            tabs={[
              { id: 'logs', label: 'Bitácora SHA-256' },
              { id: 'report', label: 'Reporte SLA / MTTR' },
              { id: 'scheduled', label: 'Programados' },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
      </div>

      <PageSituation
        variant="strip"
        eyebrow="Actividad reciente"
        title={
          tab === 'logs'
            ? loading && logs.length === 0
              ? 'Cargando bitácora…'
              : `${displayedLogs.length} registros`
            : tab === 'report'
              ? report
                ? `Reporte · ${report.period_days} días`
                : 'Generando reporte…'
              : scheduled.length > 0
                ? `${scheduled.length} programados`
                : 'Sin envíos programados'
        }
        detail={
          tab === 'logs'
            ? onlyRemote
              ? 'Filtro: solo acciones remotas'
              : search.trim()
                ? `Búsqueda: «${search.trim()}»`
                : 'Hasta 200 eventos encadenados SHA-256'
            : tab === 'report'
              ? report
                ? `${report.organization_name} · ${formatDateTime(report.generated_at)}`
                : `Período de análisis: ${reportDays} días`
              : 'Resúmenes ejecutivos por correo SMTP'
        }
        chips={
          tab === 'logs'
            ? [
                { label: 'Visibles', value: displayedLogs.length, tone: 'neutral' as const },
                {
                  label: 'Remotas',
                  value: remoteInLogs,
                  tone: remoteInLogs > 0 ? ('warn' as const) : ('neutral' as const),
                },
                {
                  label: 'Cadena',
                  value: chainResult ? (chainResult.valid ? 'Íntegra' : 'Rota') : '—',
                  tone: chainResult
                    ? chainResult.valid
                      ? ('ok' as const)
                      : ('danger' as const)
                    : ('neutral' as const),
                },
              ]
            : tab === 'report' && report
              ? [
                  { label: 'Equipos', value: report.totals.total_devices, tone: 'neutral' as const },
                  {
                    label: 'Offline',
                    value: report.totals.offline,
                    tone: report.totals.offline > 0 ? ('danger' as const) : ('ok' as const),
                  },
                  {
                    label: 'Inc. abiertos',
                    value: report.totals.open_incidents,
                    tone: report.totals.open_incidents > 0 ? ('warn' as const) : ('neutral' as const),
                  },
                ]
              : [
                  { label: 'Programados', value: scheduled.length, tone: 'neutral' as const },
                  {
                    label: 'Canales',
                    value: channels.length,
                    tone: channels.length > 0 ? ('ok' as const) : ('neutral' as const),
                  },
                ]
        }
      />

      <WorkbenchGrid layout="full" fill={fillWorkbench}>
      {/* TAB 1: AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="min-w-0 flex flex-col gap-3 md:gap-3.5 md:flex-1 md:min-h-0">
          {/* Phone: one compact filters band */}
          <div className="md:hidden shrink-0 flex items-center gap-1.5 no-print">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadLogs();
              }}
              className="relative flex-1 min-w-0"
            >
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <TextInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar…"
                aria-label="Buscar usuario, equipo, IP o acción..."
                className="!pl-8"
              />
            </form>
            <Checkbox
              label="Solo remotas"
              checked={onlyRemote}
              onChange={setOnlyRemote}
              className="shrink-0 !gap-1.5 !min-h-11"
            />
            <Button type="button" variant="secondary" size="sm" onClick={handleVerifyChain} className="shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-ok-fg)]" />
              Verificar
            </Button>
          </div>

          {/* Desktop filters */}
          <div className="hidden md:flex shrink-0 flex-row flex-wrap items-center justify-between gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadLogs();
              }}
              className="relative flex-1 min-w-0 max-w-sm"
            >
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <TextInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar usuario, equipo, IP o acción..."
                aria-label="Buscar usuario, equipo, IP o acción..."
                className="!pl-8"
              />
            </form>
            <div className="flex items-center gap-2 flex-wrap">
              <Checkbox label="Solo remotas" checked={onlyRemote} onChange={setOnlyRemote} />
              <Button type="button" variant="secondary" size="sm" onClick={handleVerifyChain}>
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-ok-fg)]" />
                Verificar integridad SHA-256
              </Button>
            </div>
          </div>

          {chainResult && (
            <Callout
              tone={chainResult.valid ? 'info' : 'danger'}
              icon={chainResult.valid ? CheckCircle2 : ShieldAlert}
              className="shrink-0"
            >
              {chainResult.valid
                ? `Cadena criptográfica SHA-256 verificada sin alteraciones (${chainResult.verified_chained_entries} encadenados de ${chainResult.total_entries} totales).`
                : `Alteración detectada en el registro ID ${chainResult.first_broken_id}.`}
            </Callout>
          )}

          {/* Phone: compact cards */}
          <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad">
            {logsEmpty ? (
              <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
                {logsEmpty}
              </div>
            ) : (
              <DataList>
                {displayedLogs.map((entry) => {
                  const hasDiff = Boolean(entry.before_json || entry.after_json);
                  const expanded = expandedLogId === entry.id;
                  return (
                    <DataCard
                      key={entry.id}
                      className="!p-0 overflow-hidden"
                      onClick={hasDiff ? () => setExpandedLogId(expanded ? null : entry.id) : undefined}
                    >
                      <OperateRow
                        title={entry.actor_username}
                        chips={
                          <span className="status-chip status-chip-neutral font-mono-num text-[length:var(--type-caption)]">
                            {entry.action}
                          </span>
                        }
                        meta={
                          <>
                            <span>{formatDateTime(entry.created_at)}</span>
                            {entry.client_ip && <span>{entry.client_ip}</span>}
                            <span>{entry.entry_hash ? entry.entry_hash.slice(0, 10) : '—'}</span>
                            <span
                              className={`w-full basis-full text-[var(--text-secondary)] font-sans font-normal ${
                                expanded ? '' : 'line-clamp-2'
                              }`}
                            >
                              {entry.summary}
                            </span>
                            {hasDiff && (
                              <span className="text-[var(--status-info-fg)]">
                                {expanded ? 'Ocultar diff' : 'Ver diff'}
                              </span>
                            )}
                          </>
                        }
                      />
                      {expanded && (
                        <div className="grid grid-cols-1 gap-2 text-[length:var(--type-caption)] font-mono-num px-3 pb-2">
                          {entry.before_json && (
                            <div>
                              <div className="uppercase text-[var(--text-muted)] mb-0.5">Antes</div>
                              <pre className="p-2 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] overflow-x-auto max-h-40 whitespace-pre-wrap break-words">
                                {entry.before_json}
                              </pre>
                            </div>
                          )}
                          {entry.after_json && (
                            <div>
                              <div className="uppercase text-[var(--text-muted)] mb-0.5">Después</div>
                              <pre className="p-2 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] overflow-x-auto max-h-40 whitespace-pre-wrap break-words">
                                {entry.after_json}
                              </pre>
                            </div>
                          )}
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
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                  <tr className="border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-2 px-3">Fecha</th>
                    <th className="py-2 px-3">Usuario / IP</th>
                    <th className="py-2 px-3">Acción</th>
                    <th className="py-2 px-3">Detalle</th>
                    <th className="py-2 px-3 text-right">Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] text-[length:var(--type-label)]">
                  {logsEmpty ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-3 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]"
                      >
                        {logsEmpty}
                      </td>
                    </tr>
                  ) : (
                    displayedLogs.map((entry) => {
                      const hasDiff = Boolean(entry.before_json || entry.after_json);
                      const expanded = expandedLogId === entry.id;
                      return (
                        <React.Fragment key={entry.id}>
                          <tr
                            onClick={() => hasDiff && setExpandedLogId(expanded ? null : entry.id)}
                            className={`hover:bg-[var(--bg-hover)]/40 ${hasDiff ? 'cursor-pointer' : ''}`}
                          >
                            <td className="py-2 px-3 whitespace-nowrap font-mono-num text-[length:var(--type-caption)] text-[var(--text-muted)]">
                              {formatDateTime(entry.created_at)}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <div className="font-semibold text-[length:var(--type-body)]">
                                {entry.actor_username}
                              </div>
                              {entry.client_ip && (
                                <div className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                                  {entry.client_ip}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span className="px-1.5 py-px rounded bg-[var(--bg-subtle)] font-mono-num text-[length:var(--type-caption)] text-[var(--text-secondary)]">
                                {entry.action}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-[var(--text-secondary)]">
                              {entry.summary}
                              {hasDiff && (
                                <span className="ml-2 text-[length:var(--type-caption)] text-[var(--status-info-fg)] underline">
                                  {expanded ? 'ocultar diff' : 'ver diff'}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono-num text-[length:var(--type-caption)] text-[var(--text-muted)]">
                              {entry.entry_hash ? entry.entry_hash.slice(0, 10) : '—'}
                            </td>
                          </tr>
                          {expanded && (
                            <tr className="bg-[var(--bg-subtle)]/60">
                              <td colSpan={5} className="p-2.5">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[length:var(--type-caption)] font-mono-num">
                                  {entry.before_json && (
                                    <div>
                                      <div className="uppercase text-[var(--text-muted)] mb-0.5">Antes</div>
                                      <pre className="p-2 rounded-[var(--radius-control)] bg-[var(--bg-surface)] overflow-x-auto max-h-40">
                                        {entry.before_json}
                                      </pre>
                                    </div>
                                  )}
                                  {entry.after_json && (
                                    <div>
                                      <div className="uppercase text-[var(--text-muted)] mb-0.5">Después</div>
                                      <pre className="p-2 rounded-[var(--radius-control)] bg-[var(--bg-surface)] overflow-x-auto max-h-40">
                                        {entry.after_json}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: EXECUTIVE REPORT */}
      {tab === 'report' && (
        <div className="min-w-0 flex flex-col gap-3 md:gap-3.5 md:flex-1 md:min-h-0 overflow-hidden">
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 no-print">
            <span className="text-[length:var(--type-caption)] text-[var(--text-muted)] w-full md:w-auto">
              Período de análisis:
            </span>
            {[7, 30, 90].map((d) => (
              <Button
                key={d}
                type="button"
                variant={reportDays === d ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setReportDays(d)}
              >
                {d} días
              </Button>
            ))}
          </div>

          <div className="surface-card rounded-[var(--radius-panel)] p-3 md:p-4 space-y-4 print-container flex-1 min-h-0 overflow-auto">
            {!report ? (
              <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Generando reporte ejecutivo...
              </div>
            ) : (
              <>
                {/* Report Header — cabecera corporativa */}
                <div className="border-b border-[var(--border-hairline)] pb-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="shrink-0 w-14 h-14 md:w-16 md:h-16 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-muted)] flex items-center justify-center overflow-hidden print:border-black/20">
                        <img
                          src={
                            report.company?.has_logo
                              ? api.companyLogoUrl(report.company.updated_at)
                              : report.company?.has_system_logo
                                ? api.systemLogoUrl(report.company.updated_at)
                                : api.engineLogoUrl()
                          }
                          alt=""
                          className="max-w-[85%] max-h-[85%] object-contain"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[length:var(--type-caption)] uppercase tracking-[0.14em] text-[var(--text-muted)] font-semibold">
                          Reporte ejecutivo de auditoría y SLA
                        </div>
                        <h2 className="text-[length:var(--type-title)] font-semibold tracking-tight mt-0.5">
                          {report.organization_name}
                        </h2>
                        {(report.company?.legal_name || report.company?.tax_id) && (
                          <div className="text-[length:var(--type-caption)] text-[var(--text-secondary)] mt-0.5">
                            {[report.company.legal_name, report.company.tax_id]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                        {(report.company?.address ||
                          report.company?.city ||
                          report.company?.phone ||
                          report.company?.email) && (
                          <div className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-1 space-y-0.5">
                            {(report.company.address || report.company.city) && (
                              <div>
                                {[report.company.address, report.company.city]
                                  .filter(Boolean)
                                  .join(', ')}
                              </div>
                            )}
                            {(report.company.phone || report.company.email) && (
                              <div>
                                {[report.company.phone, report.company.email]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-left md:text-right text-[length:var(--type-label)] text-[var(--text-secondary)] space-y-1 min-w-[11rem]">
                      <div className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] px-2 py-1 text-[length:var(--type-caption)] font-semibold tracking-wide">
                        <img
                          src={
                            report.company?.has_system_logo
                              ? api.systemLogoUrl(report.company.updated_at)
                              : api.engineLogoUrl()
                          }
                          alt=""
                          className="w-4 h-4 object-contain"
                        />
                        {report.company?.product_name?.trim() || productName}
                      </div>
                      <div className="font-mono-num">
                        Período: {report.period_days} días
                      </div>
                      <div className="font-mono-num">
                        Generado: {formatDateTime(report.generated_at)}
                      </div>
                      <div>Emitido por: {report.generated_by}</div>
                    </div>
                  </div>
                </div>

                {/* Totals + SLA + MTTR */}
                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2">
                  <KpiStat label="Equipos" value={String(report.totals.total_devices)} />
                  <KpiStat label="Online" value={String(report.totals.online)} accent="ok" />
                  <KpiStat
                    label="Offline"
                    value={String(report.totals.offline)}
                    accent={report.totals.offline > 0 ? 'danger' : 'neutral'}
                  />
                  <KpiStat
                    label={`SLA ${report.period_days}d`}
                    value={
                      report.sla_metrics.fleet_sla_pct != null
                        ? `${report.sla_metrics.fleet_sla_pct.toFixed(2)}%`
                        : '—'
                    }
                  />
                  <KpiStat
                    label="MTTR Medio"
                    value={
                      report.sla_metrics.mttr_minutes != null
                        ? `${report.sla_metrics.mttr_minutes.toFixed(1)}m`
                        : '—'
                    }
                  />
                  <KpiStat
                    label="Inc. Abiertos"
                    value={String(report.totals.open_incidents)}
                    accent={report.totals.open_incidents > 0 ? 'warn' : 'neutral'}
                  />
                  <KpiStat
                    label="Hallazgos Seg."
                    value={String(report.totals.open_findings)}
                    accent={report.totals.open_findings > 0 ? 'warn' : 'neutral'}
                  />
                </div>

                {/* Inventory: DataCard list on phone, table on md+ */}
                <div className="space-y-2">
                  <h3 className="text-[length:var(--type-body)] font-semibold">
                    1. Inventario y Disponibilidad SLA ({report.period_days} días)
                  </h3>
                  <div className="md:hidden">
                    <DataList>
                      {report.devices.map((d) => (
                        <DataCard key={d.id}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <div className="text-[length:var(--type-body)] font-semibold truncate">
                                {d.display_name}
                              </div>
                              <div className="meta text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                                {d.asset_tag || '—'} · {d.ip_address}
                                {' · '}
                                SLA{' '}
                                {d.uptime_30d_pct != null ? `${d.uptime_30d_pct.toFixed(2)}%` : '—'}
                              </div>
                              <p className="text-[length:var(--type-label)] text-[var(--text-secondary)] line-clamp-2">
                                {DEVICE_TYPE_META[d.device_type]?.label ?? d.device_type}
                                {' · '}
                                {[d.site_name, d.department].filter(Boolean).join(' · ') || '—'}
                              </p>
                            </div>
                            <StatusBadge status={d.status} />
                          </div>
                        </DataCard>
                      ))}
                    </DataList>
                  </div>
                  <div className="hidden md:block overflow-x-auto border border-[var(--border-hairline)] rounded-[var(--radius-panel)]">
                    <table className="w-full text-left border-collapse text-[length:var(--type-label)]">
                      <thead>
                        <tr className="border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] uppercase tracking-wider text-[var(--text-muted)]">
                          <th className="py-2 px-3">Código</th>
                          <th className="py-2 px-3">Equipo</th>
                          <th className="py-2 px-3">Tipo</th>
                          <th className="py-2 px-3">IP</th>
                          <th className="py-2 px-3">Sede / Área</th>
                          <th className="py-2 px-3">Estado</th>
                          <th className="py-2 px-3 text-right">SLA</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {report.devices.map((d) => (
                          <tr key={d.id}>
                            <td className="py-1.5 px-3 font-mono-num">{d.asset_tag || '—'}</td>
                            <td className="py-1.5 px-3 font-semibold">{d.display_name}</td>
                            <td className="py-1.5 px-3">
                              {DEVICE_TYPE_META[d.device_type]?.label ?? d.device_type}
                            </td>
                            <td className="py-1.5 px-3 font-mono-num">{d.ip_address}</td>
                            <td className="py-1.5 px-3 text-[var(--text-secondary)]">
                              {[d.site_name, d.department].filter(Boolean).join(' · ') || '—'}
                            </td>
                            <td className="py-1.5 px-3">
                              <StatusBadge status={d.status} />
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono-num">
                              {d.uptime_30d_pct != null ? `${d.uptime_30d_pct.toFixed(2)}%` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Expiring SSL Certificates */}
                {report.expiring_certs.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[length:var(--type-body)] font-semibold">
                      2. Certificados TLS / SSL Próximos a Vencer
                    </h3>
                    <DataTableSurface>
                      {report.expiring_certs.map((c, idx) => (
                        <OperateRow
                          key={idx}
                          title={c.device_name}
                          meta={
                            <>
                              <span>{c.service_name}</span>
                              <span className="font-mono-num">({c.target})</span>
                            </>
                          }
                          metric={
                            <span className="font-mono-num font-semibold text-[var(--status-danger-fg)]">
                              {c.ssl_days_remaining != null ? `${c.ssl_days_remaining} días` : '—'}
                            </span>
                          }
                        />
                      ))}
                    </DataTableSurface>
                  </div>
                )}

                {/* Open Security Findings */}
                {report.security_findings.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[length:var(--type-body)] font-semibold">
                      3. Hallazgos de Seguridad de Red Abiertos
                    </h3>
                    <DataTableSurface>
                      {report.security_findings.map((f) => (
                        <OperateRow
                          key={f.id}
                          title={<span className="line-clamp-2">{f.summary}</span>}
                          chips={<CriticalityBadge criticality={f.severity} />}
                          metric={
                            <span className="font-mono-num text-[var(--text-muted)]">
                              {f.ip_address || '—'}
                            </span>
                          }
                        />
                      ))}
                    </DataTableSurface>
                  </div>
                )}

                {/* Remote Sessions */}
                <div className="space-y-2">
                  <h3 className="text-[length:var(--type-body)] font-semibold">
                    4. Últimas Conexiones Remotas Auditadas
                  </h3>
                  {report.recent_remote_sessions.length === 0 ? (
                    <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                      No se han registrado conexiones remotas todavía.
                    </p>
                  ) : (
                    <DataTableSurface>
                      {report.recent_remote_sessions.map((s) => (
                        <OperateRow
                          key={s.id}
                          title={s.actor_username}
                          meta={
                            <span className="line-clamp-2 text-[var(--text-secondary)] font-sans font-normal">
                              {s.summary}
                            </span>
                          }
                          metric={
                            <span className="font-mono-num text-[length:var(--type-caption)] text-[var(--text-muted)]">
                              {formatDateTime(s.created_at)}
                            </span>
                          }
                        />
                      ))}
                    </DataTableSurface>
                  )}
                </div>

                <div className="pt-3 mt-2 border-t border-[var(--border-hairline)] flex flex-wrap items-end justify-between gap-2 text-[length:var(--type-caption)] text-[var(--text-muted)]">
                  <div className="min-w-0">
                    {report.company?.report_footer?.trim()
                      ? report.company.report_footer
                      : `Documento generado por ${report.company?.product_name?.trim() || productName} para ${report.organization_name}. Uso interno.`}
                  </div>
                  <div className="shrink-0 font-mono-num">
                    {report.company?.website ||
                      `${report.company?.product_name?.trim() || productName} · Auditoría y gestión`}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SCHEDULED REPORTS */}
      {tab === 'scheduled' && (
        <div className="min-w-0 flex flex-col gap-3 md:gap-3.5 md:flex-1 md:min-h-0 overflow-hidden">
          <div className="shrink-0 flex items-start justify-between gap-2">
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] min-w-0">
              Envía automáticamente resúmenes ejecutivos de SLA, incidentes y hallazgos a gerencia por
              correo SMTP (requiere canal de correo activo).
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
                Programar reporte
              </Button>
            )}
          </div>
          {scheduled.length === 0 ? (
            <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Sin reportes programados.
            </div>
          ) : (
            <PanelShell
              className="flex-1 min-h-0"
              fill
              title="Reportes programados"
              count={scheduled.length}
              bodyClassName="divide-y divide-[var(--border-hairline)]"
            >
              {scheduled.map((s) => (
                <OperateRow
                  key={s.id}
                  title={s.name}
                  chips={
                    <span className="status-chip status-chip-neutral font-mono-num uppercase">
                      {s.frequency}
                    </span>
                  }
                  meta={
                    <>
                      <span>Tipo: {s.report_type}</span>
                      <span>Último envío: {formatDateTime(s.last_sent_at)}</span>
                    </>
                  }
                  actions={
                    isAdmin ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="text-[var(--status-danger-fg)]"
                        onClick={() => handleDeleteScheduled(s.id)}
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
        </div>
      )}
      </WorkbenchGrid>

      <Modal open={schedModal} onClose={() => setSchedModal(false)} title="Programar envío de reporte ejecutivo" maxWidth="max-w-md">
        <form onSubmit={handleCreateScheduled} className="space-y-3">
          <TextInput
            required
            value={srName}
            onChange={(e) => setSrName(e.target.value)}
            placeholder="Ej. Reporte Semanal de SLA Gerencia"
            aria-label="Nombre del reporte"
          />
          <SelectMenu
            label="Frecuencia"
            value={srFreq}
            onChange={(id) => setSrFreq(id as 'daily' | 'weekly')}
            options={[
              { id: 'daily', label: 'Diario (últimas 24h)' },
              { id: 'weekly', label: 'Semanal (últimos 7 días)' },
            ]}
          />
          <SelectMenu
            label="Canal de destino"
            value={srChannelId || 'none'}
            onChange={(id) => setSrChannelId(id === 'none' ? '' : id)}
            options={[
              { id: 'none', label: 'Selecciona canal de destino...' },
              ...channels.map((c) => ({
                id: c.id,
                label: `${c.name} (${c.channel_type})`,
              })),
            ]}
          />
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

