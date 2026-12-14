import React, { useEffect, useState } from 'react';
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
import { Button } from '../../components/ui/Button';
import { DropdownMenu } from '../../components/ui/DropdownMenu';
import { Select, TextInput } from '../../components/ui/Field';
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
  PageHeader,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';

type AuditTab = 'logs' | 'report' | 'scheduled';

export function AuditPage({
  isAdmin,
  onToast,
}: {
  isAdmin: boolean;
  onToast?: (msg: string, tone?: 'info' | 'success' | 'error') => void;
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

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      <div className="no-print">
        <PageHeader
          title="Auditoría, SLA y Reportes"
          titleMobile="Auditoría"
          subtitle="Bitácora inmutable encadenada SHA-256 con IP de origen y diffs, reportes ejecutivos SLA/MTTR y exportación Excel/PDF."
          actions={
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <div className="md:hidden">
                <DropdownMenu
                  label="Exportar"
                  trigger={
                    <Button type="button" variant="secondary" size="md">
                      <Download className="w-3.5 h-3.5" />
                      Exportar
                    </Button>
                  }
                  items={[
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
                            onSelect: () => window.print(),
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
              <a
                href="/api/reports/inventory.csv"
                className="hidden md:inline-flex h-8 px-3 rounded-lg text-xs font-medium btn-secondary items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Inventario CSV
              </a>
              <a
                href="/api/reports/audit.csv"
                className="hidden md:inline-flex h-8 px-3 rounded-lg text-xs font-medium btn-secondary items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Bitácora CSV
              </a>
              <a
                href={`/api/reports/executive.xlsx?days=${reportDays}`}
                className="hidden md:inline-flex h-8 px-3 rounded-lg text-xs font-medium btn-secondary items-center gap-1.5"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                Excel (.xlsx)
              </a>
              {tab === 'report' && (
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  className="hidden md:inline-flex"
                  onClick={() => window.print()}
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
      <div className="shrink-0 border-b border-[var(--border-hairline)] pb-2 no-print">
        <div className="md:hidden">
          <SelectMenu
            label="Vista"
            value={tab}
            onChange={setTab}
            className="w-full [&>button]:w-full"
            options={[
              { id: 'logs', label: 'Bitácora SHA-256' },
              { id: 'report', label: 'Reporte SLA / MTTR' },
              { id: 'scheduled', label: 'Programados' },
            ]}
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

      {/* TAB 1: AUDIT LOGS */}
      {tab === 'logs' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          <div className="shrink-0 flex flex-col md:flex-row md:flex-wrap items-stretch md:items-center justify-between gap-2 md:gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadLogs();
              }}
              className="relative flex-1 min-w-0 md:max-w-80"
            >
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <TextInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar usuario, equipo, IP o acción..."
                aria-label="Buscar usuario, equipo, IP o acción..."
                className="!pl-8"
              />
            </form>
            <div className="flex items-center gap-2 md:gap-3 flex-wrap">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer h-11 md:h-8">
                <input
                  type="checkbox"
                  checked={onlyRemote}
                  onChange={(e) => setOnlyRemote(e.target.checked)}
                />
                Solo remotas
              </label>
              <Button type="button" variant="secondary" size="md" onClick={handleVerifyChain}>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span className="hidden md:inline">Verificar integridad SHA-256</span>
                <span className="md:hidden">Verificar</span>
              </Button>
            </div>
          </div>

          {chainResult && (
            <div
              className={`shrink-0 p-3 rounded-xl text-xs flex items-center gap-2 border ${
                chainResult.valid
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
              }`}
            >
              {chainResult.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0" />
              )}
              {chainResult.valid
                ? `Cadena criptográfica SHA-256 verificada sin alteraciones (${chainResult.verified_chained_entries} encadenados de ${chainResult.total_entries} totales).`
                : `Alteración detectada en el registro ID ${chainResult.first_broken_id}.`}
            </div>
          )}

          {/* Mobile card list */}
          <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {logsEmpty ? (
              <div className="py-10 text-center text-xs text-[var(--text-muted)]">{logsEmpty}</div>
            ) : (
              <DataList>
                {displayedLogs.map((entry) => {
                  const hasDiff = Boolean(entry.before_json || entry.after_json);
                  const expanded = expandedLogId === entry.id;
                  return (
                    <DataCard
                      key={entry.id}
                      onClick={hasDiff ? () => setExpandedLogId(expanded ? null : entry.id) : undefined}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono-num text-[var(--text-muted)]">
                            {formatDateTime(entry.created_at)}
                          </span>
                          <span className="font-mono-num text-xs text-[var(--text-muted)]">
                            {entry.entry_hash ? entry.entry_hash.slice(0, 10) : '—'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium">{entry.actor_username}</span>
                          {entry.client_ip && (
                            <span className="text-xs font-mono-num text-[var(--text-muted)]">
                              {entry.client_ip}
                            </span>
                          )}
                        </div>
                        <span className="inline-block px-2 py-0.5 rounded bg-[var(--bg-subtle)] font-mono-num text-xs text-[var(--text-secondary)]">
                          {entry.action}
                        </span>
                        <p
                          className={`text-xs text-[var(--text-secondary)] ${
                            expanded ? '' : 'line-clamp-2'
                          }`}
                        >
                          {entry.summary}
                        </p>
                        {hasDiff && (
                          <span className="text-xs text-sky-500">
                            {expanded ? 'ocultar diff' : 'ver diff'}
                          </span>
                        )}
                        {expanded && (
                          <div className="grid grid-cols-1 gap-2 text-xs font-mono-num pt-1">
                            {entry.before_json && (
                              <div>
                                <div className="text-xs uppercase text-[var(--text-muted)] mb-1">Antes</div>
                                <pre className="p-2 rounded bg-[var(--bg-subtle)] overflow-x-auto max-h-40 whitespace-pre-wrap break-words">
                                  {entry.before_json}
                                </pre>
                              </div>
                            )}
                            {entry.after_json && (
                              <div>
                                <div className="text-xs uppercase text-[var(--text-muted)] mb-1">Después</div>
                                <pre className="p-2 rounded bg-[var(--bg-subtle)] overflow-x-auto max-h-40 whitespace-pre-wrap break-words">
                                  {entry.after_json}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </DataCard>
                  );
                })}
              </DataList>
            )}
          </div>

          {/* Desktop table */}
          <div className="hidden md:flex surface-card overflow-hidden flex-1 min-h-0 flex-col">
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                  <tr className="border-b border-[var(--border-hairline)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Usuario / IP</th>
                    <th className="py-3 px-4">Acción</th>
                    <th className="py-3 px-4">Detalle</th>
                    <th className="py-3 px-4 text-right">Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
                  {logsEmpty ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-[var(--text-muted)]">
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
                            <td className="py-2.5 px-4 whitespace-nowrap font-mono-num text-[11px] text-[var(--text-muted)]">
                              {formatDateTime(entry.created_at)}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <div className="font-medium">{entry.actor_username}</div>
                              {entry.client_ip && (
                                <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                                  {entry.client_ip}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] font-mono-num text-[11px] text-[var(--text-secondary)]">
                                {entry.action}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-[var(--text-secondary)]">
                              {entry.summary}
                              {hasDiff && (
                                <span className="ml-2 text-[10px] text-sky-500 underline">
                                  {expanded ? 'ocultar diff' : 'ver diff'}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono-num text-[10px] text-[var(--text-muted)]">
                              {entry.entry_hash ? entry.entry_hash.slice(0, 10) : '—'}
                            </td>
                          </tr>
                          {expanded && (
                            <tr className="bg-[var(--bg-subtle)]/60">
                              <td colSpan={5} className="p-3">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono-num">
                                  {entry.before_json && (
                                    <div>
                                      <div className="text-[10px] uppercase text-[var(--text-muted)] mb-1">Antes</div>
                                      <pre className="p-2 rounded bg-[var(--bg-surface)] overflow-x-auto max-h-40">
                                        {entry.before_json}
                                      </pre>
                                    </div>
                                  )}
                                  {entry.after_json && (
                                    <div>
                                      <div className="text-[10px] uppercase text-[var(--text-muted)] mb-1">Después</div>
                                      <pre className="p-2 rounded bg-[var(--bg-surface)] overflow-x-auto max-h-40">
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
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 no-print">
            <span className="text-xs text-[var(--text-muted)] w-full sm:w-auto">Período de análisis:</span>
            {[7, 30, 90].map((d) => (
              <Button
                key={d}
                type="button"
                variant={reportDays === d ? 'primary' : 'secondary'}
                size="md"
                onClick={() => setReportDays(d)}
              >
                {d} días
              </Button>
            ))}
          </div>

          <div className="surface-card p-8 space-y-8 print-container flex-1 min-h-0 overflow-auto">
            {!report ? (
              <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                Generando reporte ejecutivo...
              </div>
            ) : (
              <>
                {/* Report Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
                  <div className="min-w-0">
                    <div className="text-[11px] uppercase tracking-widest text-[var(--text-muted)] font-semibold">
                      Reporte Ejecutivo de Auditoría y SLA ({report.period_days} días)
                    </div>
                    <h2 className="text-xl font-semibold tracking-tight mt-1">
                      {report.organization_name}
                    </h2>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Generado con MON-RED
                    </div>
                  </div>
                  <div className="text-right text-xs text-[var(--text-secondary)] font-mono-num">
                    <div>Generado: {formatDateTime(report.generated_at)}</div>
                    <div>Emitido por: {report.generated_by}</div>
                  </div>
                </div>

                {/* Totals + SLA + MTTR */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                  <SummaryCell label="Equipos" value={String(report.totals.total_devices)} />
                  <SummaryCell label="Online" value={String(report.totals.online)} />
                  <SummaryCell label="Offline" value={String(report.totals.offline)} />
                  <SummaryCell
                    label={`SLA ${report.period_days}d`}
                    value={report.sla_metrics.fleet_sla_pct != null ? `${report.sla_metrics.fleet_sla_pct.toFixed(2)}%` : '—'}
                  />
                  <SummaryCell
                    label="MTTR Medio"
                    value={report.sla_metrics.mttr_minutes != null ? `${report.sla_metrics.mttr_minutes.toFixed(1)}m` : '—'}
                  />
                  <SummaryCell label="Inc. Abiertos" value={String(report.totals.open_incidents)} />
                  <SummaryCell label="Hallazgos Seg." value={String(report.totals.open_findings)} />
                </div>

                {/* Inventory: DataCard list on phone, table on md+ */}
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold">
                    1. Inventario y Disponibilidad SLA ({report.period_days} días)
                  </h3>
                  <div className="md:hidden">
                    <DataList>
                      {report.devices.map((d) => (
                        <DataCard key={d.id}>
                          <div className="space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium truncate">{d.display_name}</div>
                                <div className="text-xs font-mono-num text-[var(--text-muted)]">
                                  {d.asset_tag || '—'} · {d.ip_address}
                                </div>
                              </div>
                              <StatusBadge status={d.status} />
                            </div>
                            <div className="text-xs text-[var(--text-secondary)]">
                              {DEVICE_TYPE_META[d.device_type]?.label ?? d.device_type}
                              {' · '}
                              {[d.site_name, d.department].filter(Boolean).join(' · ') || '—'}
                            </div>
                            <div className="text-xs font-mono-num text-[var(--text-muted)]">
                              SLA:{' '}
                              {d.uptime_30d_pct != null ? `${d.uptime_30d_pct.toFixed(2)}%` : '—'}
                            </div>
                          </div>
                        </DataCard>
                      ))}
                    </DataList>
                  </div>
                  <div className="hidden md:block overflow-x-auto border border-[var(--border-hairline)] rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-hairline)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
                          <th className="py-2.5 px-3">Código</th>
                          <th className="py-2.5 px-3">Equipo</th>
                          <th className="py-2.5 px-3">Tipo</th>
                          <th className="py-2.5 px-3">IP</th>
                          <th className="py-2.5 px-3">Sede / Área</th>
                          <th className="py-2.5 px-3">Estado</th>
                          <th className="py-2.5 px-3 text-right">SLA</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {report.devices.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2 px-3 font-mono-num">{d.asset_tag || '—'}</td>
                            <td className="py-2 px-3 font-medium">{d.display_name}</td>
                            <td className="py-2 px-3">
                              {DEVICE_TYPE_META[d.device_type]?.label ?? d.device_type}
                            </td>
                            <td className="py-2 px-3 font-mono-num">{d.ip_address}</td>
                            <td className="py-2 px-3 text-[var(--text-secondary)]">
                              {[d.site_name, d.department].filter(Boolean).join(' · ') || '—'}
                            </td>
                            <td className="py-2 px-3">
                              <StatusBadge status={d.status} />
                            </td>
                            <td className="py-2 px-3 text-right font-mono-num">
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
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-semibold">
                      2. Certificados TLS / SSL Próximos a Vencer
                    </h3>
                    <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-xl text-xs">
                      {report.expiring_certs.map((c, idx) => (
                        <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                          <div>
                            <span className="font-medium">{c.device_name}</span> · {c.service_name}{' '}
                            <span className="font-mono-num text-[var(--text-muted)]">({c.target})</span>
                          </div>
                          <span className="font-mono-num font-semibold text-rose-500">
                            {c.ssl_days_remaining != null ? `${c.ssl_days_remaining} días` : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Open Security Findings */}
                {report.security_findings.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-semibold">
                      3. Hallazgos de Seguridad de Red Abiertos
                    </h3>
                    <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-xl text-xs">
                      {report.security_findings.map((f) => (
                        <div key={f.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <CriticalityBadge criticality={f.severity} />
                            <span className="font-medium">{f.summary}</span>
                          </div>
                          <span className="font-mono-num text-[var(--text-muted)]">{f.ip_address || '—'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Remote Sessions */}
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold">
                    4. Últimas Conexiones Remotas Auditadas
                  </h3>
                  {report.recent_remote_sessions.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No se han registrado conexiones remotas todavía.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-xl text-xs">
                      {report.recent_remote_sessions.map((s) => (
                        <div
                          key={s.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-4"
                        >
                          <div>
                            <span className="font-medium">{s.actor_username}</span>
                            <span className="text-[var(--text-secondary)]"> — {s.summary}</span>
                          </div>
                          <span className="font-mono-num text-[11px] text-[var(--text-muted)] shrink-0">
                            {formatDateTime(s.created_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SCHEDULED REPORTS */}
      {tab === 'scheduled' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between">
            <p className="text-xs text-[var(--text-muted)]">
              Envía automáticamente resúmenes ejecutivos de SLA, incidentes y hallazgos a gerencia por correo SMTP (requiere canal de correo activo).
            </p>
            {isAdmin && (
              <Button type="button" variant="primary" size="md" onClick={() => setSchedModal(true)}>
                <Plus className="w-3.5 h-3.5" />
                Programar reporte
              </Button>
            )}
          </div>
          <div className="surface-card divide-y divide-[var(--border-hairline)] flex-1 min-h-0 overflow-auto">
            {scheduled.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Sin reportes programados.
              </div>
            ) : (
              scheduled.map((s) => (
                <div key={s.id} className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium">{s.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                      Tipo: {s.report_type} · Frecuencia: {s.frequency} · Último envío: {formatDateTime(s.last_sent_at)}
                    </div>
                  </div>
                  {isAdmin && (
                    <button onClick={() => handleDeleteScheduled(s.id)} className="p-1.5 text-rose-500 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <Modal open={schedModal} onClose={() => setSchedModal(false)} title="Programar envío de reporte ejecutivo" maxWidth="max-w-md">
        <form onSubmit={handleCreateScheduled} className="space-y-3">
          <TextInput
            required
            value={srName}
            onChange={(e) => setSrName(e.target.value)}
            placeholder="Ej. Reporte Semanal de SLA Gerencia"
            aria-label="Nombre del reporte"
          />
          <Select
            value={srFreq}
            onChange={(e) => setSrFreq(e.target.value as 'daily' | 'weekly')}
            aria-label="Frecuencia"
          >
            <option value="daily">Diario (últimas 24h)</option>
            <option value="weekly">Semanal (últimos 7 días)</option>
          </Select>
          <Select
            required
            value={srChannelId}
            onChange={(e) => setSrChannelId(e.target.value)}
            aria-label="Canal de destino"
          >
            <option value="">Selecciona canal de destino...</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.channel_type})
              </option>
            ))}
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="md" onClick={() => setSchedModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="md">
              Guardar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
      <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
      <div className="text-xl font-semibold font-mono-num mt-1">{value}</div>
    </div>
  );
}
