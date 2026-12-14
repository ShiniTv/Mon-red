import React, { useEffect, useState } from 'react';
import { Check, RefreshCw, Server } from 'lucide-react';
import { api } from '../../api/client';
import type {
  DeviceStatus,
  DiagnoseResult,
  DiagnoseTool,
  IncidentContext,
  OperatorRow,
} from '../../types';
import { Button } from '../../components/ui/Button';
import { Field, Select, TextTextarea } from '../../components/ui/Field';
import { Sparkline } from '../../components/ui/Sparkline';
import { KnowledgeHints } from '../knowledge/KnowledgeHints';
import { SlaBadge } from './SlaBadge';
import {
  CriticalityBadge,
  formatDateTime,
  formatRelativeTime,
  SlideDrawer,
  StatusBadge,
} from '../../components/ui/Primitives';
const DETAIL_LABELS: Record<string, string> = {
  failures: 'Fallos seguidos',
  flapping: 'Inestable',
  error: 'Error',
  latency_ms: 'Latencia (ms)',
  packet_loss_pct: 'Pérdida (%)',
  failed_ports: 'Puertos sin respuesta',
  rule: 'Regla',
  message: 'Mensaje',
  severity_label: 'Severidad syslog',
  source_ip: 'IP de origen',
  app_name: 'Aplicación',
  if_index: 'Índice de puerto',
  name: 'Interfaz',
  admin_status: 'Estado admin',
  oper_status: 'Estado operativo',
  speed_bps: 'Velocidad (bps)',
};

export function IncidentDrawer({
  incidentId,
  syncKey,
  canOperate,
  isAdmin,
  currentUserId,
  onClose,
  onOpenDevice,
  onOpenSyslog,
  onOpenRootIncident,
  onChanged,
  onToast,
}: {
  incidentId: string | null;
  syncKey?: string;
  canOperate: boolean;
  isAdmin: boolean;
  currentUserId: string;
  onClose: () => void;
  onOpenDevice: (deviceId: string) => void;
  onOpenSyslog?: (deviceIp?: string) => void;
  onOpenRootIncident?: (id: string) => void;
  onChanged: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [ctx, setCtx] = useState<IncidentContext | null>(null);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [diag, setDiag] = useState<DiagnoseResult | null>(null);
  const [operators, setOperators] = useState<OperatorRow[]>([]);
  const [assignTo, setAssignTo] = useState('');

  async function load(id: string) {
    setLoading(true);
    try {
      const data = await api.getIncidentContext(id);
      setCtx(data);
      setNote(data.incident.resolution_note ?? '');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo abrir el incidente', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!incidentId) {
      setCtx(null);
      setDiag(null);
      return;
    }
    setDiag(null);
    load(incidentId);
  }, [incidentId, syncKey]);

  useEffect(() => {
    if (!canOperate) return;
    api.listOperators().then(setOperators).catch(() => setOperators([]));
  }, [canOperate]);

  const inc = ctx?.incident;

  async function act(action: 'acknowledge' | 'resolve' | 'claim' | 'assign' | 'unassign') {
    if (!inc) return;
    if (action === 'resolve') {
      if (
        (inc.severity === 'critical' || inc.severity === 'high') &&
        !note.trim()
      ) {
        onToast('Para críticos/altos, la nota de resolución es obligatoria', 'error');
        return;
      }
      if (inc.severity === 'critical' && ctx?.runbook) {
        const total = ctx.runbook.steps.length;
        const done = ctx.runbook.checks.length;
        if (total > 0 && done < total) {
          const ok = window.confirm(
            'El procedimiento no está completo. ¿Resolver el incidente crítico de todas formas?'
          );
          if (!ok) return;
        }
      }
    }
    setBusy(action);
    try {
      await api.updateIncident(
        inc.id,
        action,
        note.trim() || undefined,
        action === 'assign' ? assignTo || undefined : undefined
      );
      onToast(
        action === 'acknowledge'
          ? 'Recibo acusado'
          : action === 'resolve'
            ? 'Incidente resuelto'
            : action === 'claim'
              ? 'Te lo asignaste'
              : action === 'assign'
                ? 'Incidente reasignado'
                : 'Incidente sin dueño',
        'success'
      );
      onChanged();
      await load(inc.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo actualizar el incidente', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function toggleStep(index: number, checked: boolean) {
    if (!inc) return;
    setBusy(`step-${index}`);
    try {
      await api.toggleIncidentStep(inc.id, index, checked);
      await load(inc.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo marcar el paso', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function diagnose(tool: DiagnoseTool, opts?: { port?: number; url?: string }) {
    if (!inc) return;
    setBusy(tool);
    setDiag(null);
    try {
      const res = await api.diagnoseDevice(inc.device_id, tool, opts);
      setDiag(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'El diagnóstico no se pudo ejecutar', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function exportForensic() {
    if (!inc) return;
    setBusy('export');
    try {
      const blob = await api.exportIncident(inc.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `incidente-${inc.id.slice(0, 8)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Export forense descargado', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo exportar', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function runStepAction(action: string) {
    if (!inc) return;
    const raw = action.trim().toLowerCase();
    if (raw === 'check-now' || raw === 'probe') {
      await probe();
      return;
    }
    if (raw === 'open-syslog' || raw.startsWith('syslog')) {
      onOpenSyslog?.(inc.device_ip);
      return;
    }
    if (raw.startsWith('diagnose:')) {
      const tool = raw.slice('diagnose:'.length) as DiagnoseTool;
      await diagnose(tool);
      return;
    }
    if (raw.startsWith('remote:')) {
      await remote(raw.slice('remote:'.length));
      return;
    }
    if (
      raw === 'ping' ||
      raw === 'traceroute' ||
      raw === 'dns' ||
      raw === 'tcp' ||
      raw === 'http' ||
      raw === 'compare-neighbors'
    ) {
      await diagnose(raw as DiagnoseTool);
      return;
    }
    onToast(`Acción no reconocida: ${action}`, 'info');
  }

  async function probe() {
    if (!inc) return;
    setBusy('probe');
    try {
      await api.checkDeviceNow(inc.device_id);
      onToast('Sonda enviada', 'info');
      setTimeout(() => load(inc.id), 1800);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo sondear', 'error');
    } finally {
      setBusy(null);
    }
  }

  async function remote(tool: string) {
    if (!inc) return;
    setBusy(tool);
    try {
      const res = await api.launchRemote(inc.device_id, tool, 'Atención desde la consola de incidente');
      if (res.launch_uri) {
        window.location.href = res.launch_uri;
      } else if (res.download_url) {
        const a = document.createElement('a');
        a.href = res.download_url;
        a.download = `${inc.device_name}.rdp`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      onToast(`Conexión ${res.target_label} iniciada y auditada`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo abrir la sesión remota', 'error');
    } finally {
      setBusy(null);
    }
  }

  const checked = new Set((ctx?.runbook?.checks ?? []).map((c) => c.step_index));
  const autoChecked = new Set(ctx?.auto_checked_steps ?? []);
  const hints = [...(ctx?.root_cause_hints ?? [])].sort(
    (a, b) => b.confidence - a.confidence
  );
  const timeline = ctx?.timeline ?? [];
  const detailEntries = detailRows(ctx?.details);

  return (
    <SlideDrawer
      open={Boolean(incidentId)}
      onClose={onClose}
      title={inc?.title ?? 'Incidente'}
      subtitle={inc ? `${inc.device_name} · ${inc.device_ip}` : undefined}
    >
      {loading && !inc ? (
        <div className="py-16 text-center text-xs text-[var(--text-muted)]">Abriendo consola…</div>
      ) : inc && ctx ? (
        <div className="space-y-4 md:space-y-6 pb-24 md:pb-0">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CriticalityBadge criticality={inc.severity} />
              <StatusBadge status={ctx.device_status as DeviceStatus} />
              <span className="text-[10px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                {inc.incident_type}
              </span>
              <span className="text-[10px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                {inc.status === 'open' ? 'abierto' : inc.status === 'acknowledged' ? 'acusado' : 'resuelto'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SlaBadge
                startedAt={inc.started_at}
                resolvedAt={inc.resolved_at}
                status={inc.status}
                targetMinutes={ctx.sla.target_minutes}
              />
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Abierto {formatRelativeTime(inc.started_at)} · {formatDateTime(inc.started_at)}
              {ctx.sla.target_minutes ? ` · plazo ${ctx.sla.target_minutes} min` : ''}
              {inc.assigned_to_name
                ? ` · Dueño: ${inc.assigned_to === currentUserId ? 'tú' : inc.assigned_to_name}`
                : ' · Sin dueño'}
              {inc.acknowledged_by_name
                ? ` · Acusado por ${inc.acknowledged_by_name} (${formatDateTime(inc.acknowledged_at)})`
                : ''}
            </p>
            {inc.suppressed_children_count > 0 && (
              <p className="text-[11px] px-2 py-1 rounded bg-orange-500/10 text-orange-600 dark:text-orange-400 inline-block">
                Causa raíz · {inc.suppressed_children_count} equipos dependientes no generaron su propio aviso
              </p>
            )}
            {inc.root_incident_id && onOpenRootIncident && (
              <button
                type="button"
                onClick={() => onOpenRootIncident(inc.root_incident_id!)}
                className="text-[11px] text-[var(--accent-fg)] hover:underline cursor-pointer"
              >
                Ver incidente raíz
              </button>
            )}
          </div>

          {hints.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold">Causa probable</h3>
              <div className="space-y-2">
                {hints.slice(0, 4).map((h) => (
                  <div
                    key={h.code}
                    className="rounded-xl surface-card p-3 space-y-2 border border-[var(--border-hairline)]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium">{h.title}</span>
                      <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                        {Math.round(h.confidence * 100)}% confianza
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">{h.detail}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {h.suggested_action ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => runStepAction(h.suggested_action!)}
                        >
                          {h.suggested_action}
                        </Button>
                      ) : null}
                      {h.target_device_id ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onOpenDevice(h.target_device_id!)}
                        >
                          Abrir equipo
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {timeline.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold">Línea de tiempo</h3>
              <ol className="relative border-l border-[var(--border-hairline)] ml-2 space-y-3 pl-4">
                {timeline.map((ev, idx) => (
                  <li key={`${ev.at}-${ev.kind}-${idx}`} className="relative text-xs">
                    <span className="absolute -left-[21px] mt-1.5 w-2 h-2 rounded-full bg-[var(--text-muted)]" />
                    <TimelineEntry at={ev.at} kind={ev.kind} title={ev.title} detail={ev.detail} />
                  </li>
                ))}
              </ol>
            </section>
          )}

          {canOperate && inc.status !== 'resolved' && (
            <section className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Asignación
              </div>
              <div className="flex flex-wrap gap-1.5 items-center">
                {!inc.assigned_to && (
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={() => act('claim')}
                    disabled={busy !== null}
                  >
                    Me lo llevo
                  </Button>
                )}
                {(inc.assigned_to === currentUserId || isAdmin) && inc.assigned_to && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={() => act('unassign')}
                    disabled={busy !== null}
                  >
                    Soltar
                  </Button>
                )}
                {(isAdmin || !inc.assigned_to || inc.assigned_to === currentUserId) && (
                  <>
                    <Select
                      value={assignTo}
                      onChange={(e) => setAssignTo(e.target.value)}
                      className="min-w-0 flex-1 sm:min-w-[10rem] sm:flex-none sm:!w-auto" aria-label="Pasar a"
                    >
                      <option value="">Pasar a…</option>
                      {operators
                        .filter((op) => op.id !== inc.assigned_to)
                        .map((op) => (
                          <option key={op.id} value={op.id}>
                            {op.full_name}
                          </option>
                        ))}
                    </Select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      disabled={busy !== null || !assignTo}
                      onClick={() => act('assign')}
                    >
                      Asignar
                    </Button>
                  </>
                )}
              </div>
            </section>
          )}

          {canOperate && inc.status !== 'resolved' && (
            <div className="flex flex-wrap gap-1.5">
              <Button type="button" variant="secondary" size="md" onClick={probe} disabled={busy !== null}>
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'probe' ? 'animate-spin' : ''}`} />
                Sondear ahora
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => diagnose('ping')}
                disabled={busy !== null}
              >
                {busy === 'ping' ? 'Ping…' : 'Ping'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => diagnose('traceroute')}
                disabled={busy !== null}
              >
                {busy === 'traceroute' ? 'Ruta…' : 'Traceroute'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => diagnose('dns')}
                disabled={busy !== null}
              >
                {busy === 'dns' ? 'DNS…' : 'DNS'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => diagnose('tcp')}
                disabled={busy !== null}
              >
                {busy === 'tcp' ? 'TCP…' : 'TCP'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => diagnose('http')}
                disabled={busy !== null}
              >
                {busy === 'http' ? 'HTTP…' : 'HTTP'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => diagnose('compare-neighbors')}
                disabled={busy !== null}
              >
                {busy === 'compare-neighbors' ? 'Vecinos…' : 'Comparar vecinos'}
              </Button>
              {onOpenSyslog && (
                <Button type="button" variant="secondary" size="md" onClick={() => onOpenSyslog(inc.device_ip)}>
                  Syslog en vivo
                </Button>
              )}
              <Button type="button" variant="secondary" size="md" onClick={() => onOpenDevice(inc.device_id)}>
                <Server className="w-3.5 h-3.5" />
                Ficha
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => exportForensic()}
                disabled={busy !== null}
              >
                {busy === 'export' ? 'Exportando…' : 'Export forense'}
              </Button>
            </div>
          )}

          {diag && (
            <pre className="text-[11px] font-mono-num whitespace-pre-wrap break-all p-3 rounded-xl surface-card max-h-48 overflow-auto">
              {diag.timed_out ? 'Tiempo agotado\n' : ''}
              {diag.output}
            </pre>
          )}

          <RemoteRow remote={ctx.remote} canOperate={canOperate} busy={busy} onLaunch={remote} />

          <KnowledgeHints deviceId={inc.device_id} deviceType={inc.device_type} />

          {detailEntries.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold">Qué detectó el sistema</h3>
              <dl className="rounded-xl surface-card divide-y divide-[var(--border-hairline)] text-xs">
                {detailEntries.map(([key, value]) => (
                  <div key={key} className="px-3.5 py-2 flex gap-3 justify-between">
                    <dt className="text-[var(--text-muted)] shrink-0">{DETAIL_LABELS[key] ?? key}</dt>
                    <dd className="font-mono-num text-right break-all">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section className="space-y-3">
            <h3 className="text-xs font-semibold">Gráficas</h3>
            <div className="p-3.5 rounded-xl surface-card space-y-3">
              <Sparkline
                label="Latencia"
                unit=" ms"
                strokeClass="text-emerald-500"
                empty="Sin latencia desde que empezó el incidente"
                points={ctx.checks.map((c) => (c.status === 'offline' ? null : c.latency_ms))}
              />
              <Sparkline
                label="CPU"
                unit="%"
                empty="Sin serie de CPU. Llega con el agente o SNMP."
                points={ctx.metrics.map((m) => m.cpu_pct)}
              />
              <Sparkline
                label="Memoria"
                unit="%"
                strokeClass="text-violet-500"
                empty="Sin serie de memoria. Llega con el agente o SNMP."
                points={ctx.metrics.map((m) => m.mem_pct)}
              />
              <Sparkline
                label="Disco"
                unit="%"
                strokeClass="text-amber-500"
                empty="Sin serie de disco. Llega con el agente o SNMP."
                points={ctx.metrics.map((m) => m.disk_max_pct)}
              />
            </div>
          </section>

          {ctx.services.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold">Servicios</h3>
              <div className="rounded-xl surface-card divide-y divide-[var(--border-hairline)] text-xs">
                {ctx.services.map((svc) => (
                  <div key={svc.id} className="px-3.5 py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{svc.name}</div>
                      <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
                        {svc.service_type} {svc.target}
                        {svc.last_error ? ` · ${svc.last_error}` : ''}
                      </div>
                    </div>
                    <StatusBadge status={svc.status} />
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-semibold">Syslog del equipo</h3>
            {ctx.syslog.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No hay syslog de este equipo desde unos minutos antes del incidente.
              </p>
            ) : (
              <div className="rounded-xl surface-card divide-y divide-[var(--border-hairline)] max-h-48 overflow-auto">
                {ctx.syslog.map((ev) => (
                  <div key={ev.id} className="px-3.5 py-2 text-[11px]">
                    <div className="font-mono-num text-[var(--text-muted)]">
                      {formatDateTime(ev.received_at)} · {ev.severity_label}
                      {ev.app_name ? ` · ${ev.app_name}` : ''}
                    </div>
                    <p className="text-[var(--text-secondary)] break-all">{ev.message}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {ctx.unreachable_children.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold">Hijos inalcanzables por este equipo</h3>
              <div className="rounded-xl surface-card divide-y divide-[var(--border-hairline)]">
                {ctx.unreachable_children.map((child) => (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => onOpenDevice(child.id)}
                    className="w-full px-3.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="font-medium">{child.display_name}</span>
                    <span className="font-mono-num text-[var(--text-muted)]"> · {child.ip_address}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-xs font-semibold">{ctx.runbook ? ctx.runbook.name : 'Procedimiento'}</h3>
            {!ctx.runbook ? (
              <p className="text-xs text-[var(--text-muted)]">No hay un procedimiento activo para este caso.</p>
            ) : (
              <ol className="space-y-2">
                {ctx.runbook.steps.map((step, index) => {
                  const done = checked.has(index);
                  const autoDone = autoChecked.has(index);
                  const who = ctx.runbook?.checks.find((c) => c.step_index === index);
                  return (
                    <li
                      key={`${ctx.runbook?.id}-${index}`}
                      className={`rounded-xl surface-card p-3 flex gap-3 ${
                        autoDone ? 'ring-1 ring-emerald-500/40 bg-emerald-500/5' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={done}
                        disabled={!canOperate || inc.status === 'resolved' || busy !== null}
                        onChange={(e) => toggleStep(index, e.target.checked)}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="text-xs font-medium">{step.title}</div>
                          {autoDone && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              Auto-verificado
                            </span>
                          )}
                        </div>
                        {step.detail && (
                          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{step.detail}</p>
                        )}
                        {step.action && canOperate && inc.status !== 'resolved' && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="mt-2"
                            disabled={busy !== null}
                            onClick={() => runStepAction(step.action!)}
                          >
                            Ejecutar
                          </Button>
                        )}
                        {who && (
                          <p className="text-[10px] font-mono-num text-[var(--text-muted)] mt-1">
                            {who.checked_by_name ?? 'Técnico'} · {formatRelativeTime(who.checked_at)}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {canOperate && inc.status !== 'resolved' && (
            <section className="space-y-2">
              <Field label="Nota">
                <TextTextarea
                  id="incident-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  placeholder="Qué se hizo para dejar constancia"
                />
              </Field>
              {/* Desktop CTAs (inline) */}
              <div className="hidden md:flex flex-wrap gap-2">
                {inc.status === 'open' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => act('acknowledge')}
                    disabled={busy !== null}
                  >
                    Acusar recibo
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => act('resolve')}
                  disabled={busy !== null}
                >
                  <Check className="w-3.5 h-3.5" />
                  Resolver
                </Button>
              </div>
            </section>
          )}
          {inc.resolution_note && inc.status === 'resolved' && (
            <p className="text-xs text-[var(--text-secondary)]">{inc.resolution_note}</p>
          )}

          {/* Mobile sticky primary CTAs */}
          {canOperate && inc.status !== 'resolved' && (
            <div className="md:hidden sticky bottom-0 z-10 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm">
              <div className="flex gap-2">
                {inc.status === 'open' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    className="flex-1"
                    onClick={() => act('acknowledge')}
                    disabled={busy !== null}
                  >
                    Acusar recibo
                  </Button>
                )}
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  className="flex-1"
                  onClick={() => act('resolve')}
                  disabled={busy !== null}
                >
                  <Check className="w-3.5 h-3.5" />
                  Resolver
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </SlideDrawer>
  );
}

function RemoteRow({
  remote,
  canOperate,
  busy,
  onLaunch,
}: {
  remote: IncidentContext['remote'];
  canOperate: boolean;
  busy: string | null;
  onLaunch: (tool: string) => void;
}) {
  if (!canOperate) return null;
  const tools = [
    remote.teamviewer ? 'teamviewer' : null,
    remote.anydesk ? 'anydesk' : null,
    remote.rustdesk ? 'rustdesk' : null,
    remote.rdp ? 'rdp' : null,
    remote.ssh ? 'ssh' : null,
  ].filter((t): t is string => Boolean(t));
  if (!tools.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {tools.map((tool) => (
        <Button
          key={tool}
          type="button"
          variant="secondary"
          size="md"
          className="uppercase"
          disabled={busy !== null}
          onClick={() => onLaunch(tool)}
        >
          {tool}
        </Button>
      ))}
    </div>
  );
}

function detailRows(details: unknown): Array<[string, string]> {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return [];
  return Object.entries(details as Record<string, unknown>)
    .filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => [key, formatDetail(value)]);
}

function formatDetail(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

function TimelineEntry({
  at,
  kind,
  title,
  detail,
}: {
  at: string;
  kind: string;
  title: string;
  detail?: string | null;
}) {
  return (
    <>
      <div className="text-[10px] font-mono-num text-[var(--text-muted)] mb-0.5">
        {formatDateTime(at)} · {kind}
      </div>
      <div className="font-medium text-[var(--text-primary)]">{title}</div>
      {detail ? <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{detail}</p> : null}
    </>
  );
}
