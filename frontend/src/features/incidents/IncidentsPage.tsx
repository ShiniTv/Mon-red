import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  GitFork,
  ListChecks,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  AlertChannelRow,
  AlertDeliveryRow,
  AlertRuleRow,
  Criticality,
  DeviceDto,
  DutyShiftRow,
  IncidentDto,
  MaintenanceWindowRow,
  OnDutyOperator,
  OperatorRow,
} from '../../types';
import {
  CriticalityBadge,
  formatDateTime,
  formatRelativeTime,
  Modal,
} from '../../components/ui/Primitives';
import { RunbooksPanel } from './RunbooksPanel';
import { minutesFor, SlaBadge, useSlaTargets } from './SlaBadge';

type SubTab =
  | 'incidents'
  | 'channels'
  | 'rules'
  | 'deliveries'
  | 'maintenance'
  | 'shifts'
  | 'runbooks';

export function IncidentsPage({
  incidents,
  devices,
  canOperate,
  isAdmin,
  currentUserId,
  onRefreshIncidents,
  onSelectDevice,
  onSelectIncident,
  onToast,
}: {
  incidents: IncidentDto[];
  devices: DeviceDto[];
  canOperate: boolean;
  isAdmin: boolean;
  currentUserId: string;
  onRefreshIncidents: () => void;
  onSelectDevice: (id: string) => void;
  onSelectIncident: (id: string) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>('incidents');
  const [filter, setFilter] = useState<'active' | 'all' | 'resolved'>('active');
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine' | 'unassigned'>('all');
  const slaTargets = useSlaTargets();

  const [channels, setChannels] = useState<AlertChannelRow[]>([]);
  const [rules, setRules] = useState<AlertRuleRow[]>([]);
  const [deliveries, setDeliveries] = useState<AlertDeliveryRow[]>([]);
  const [windows, setWindows] = useState<MaintenanceWindowRow[]>([]);
  const [shifts, setShifts] = useState<DutyShiftRow[]>([]);
  const [onDuty, setOnDuty] = useState<OnDutyOperator[]>([]);
  const [operators, setOperators] = useState<OperatorRow[]>([]);

  const [channelModal, setChannelModal] = useState(false);
  const [ruleModal, setRuleModal] = useState(false);
  const [mwModal, setMwModal] = useState(false);
  const [shiftModal, setShiftModal] = useState(false);
  const [shLabel, setShLabel] = useState('');
  const [shUserId, setShUserId] = useState('');
  const [shRecurrence, setShRecurrence] = useState<'once' | 'daily' | 'weekly'>('daily');
  const [shStart, setShStart] = useState('');
  const [shEnd, setShEnd] = useState('');
  const [shStartTime, setShStartTime] = useState('08:00');
  const [shEndTime, setShEndTime] = useState('17:00');
  const [shWeekday, setShWeekday] = useState(1);

  // Channel form
  const [chName, setChName] = useState('');
  const [chType, setChType] = useState<'telegram' | 'webhook' | 'email' | 'whatsapp'>('telegram');
  const [chCrit, setChCrit] = useState<Criticality>('high');
  const [chEsc, setChEsc] = useState(1);
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [waApiUrl, setWaApiUrl] = useState('');
  const [waToken, setWaToken] = useState('');
  const [waTo, setWaTo] = useState('');
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpTls, setSmtpTls] = useState<'starttls' | 'tls' | 'none'>('starttls');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [emailFrom, setEmailFrom] = useState('');
  const [emailTo, setEmailTo] = useState('');
  const [savingCh, setSavingCh] = useState(false);

  // Rule form
  const [rName, setRName] = useState('');
  const [rChannelId, setRChannelId] = useState('');
  const [rCrit, setRCrit] = useState<Criticality>('high');
  const [rDeviceType, setRDeviceType] = useState('');
  const [rSite, setRSite] = useState('');
  const [rIncType, setRIncType] = useState('');

  // Maintenance window form
  const [mwName, setMwName] = useState('');
  const [mwScope, setMwScope] = useState<'global' | 'device'>('global');
  const [mwDeviceId, setMwDeviceId] = useState('');
  const [mwRecurrence, setMwRecurrence] = useState<'once' | 'daily' | 'weekly'>('once');
  const [mwStart, setMwStart] = useState('');
  const [mwEnd, setMwEnd] = useState('');

  async function loadExtras() {
    try {
      const [chs, rls, dels, mws, sh, duty, ops] = await Promise.all([
        canOperate ? api.listAlertChannels() : Promise.resolve([]),
        canOperate ? api.listAlertRules() : Promise.resolve([]),
        canOperate ? api.listAlertDeliveries() : Promise.resolve([]),
        canOperate ? api.listMaintenanceWindows() : Promise.resolve([]),
        api.listDutyShifts(),
        api.listOnDuty(),
        canOperate || isAdmin ? api.listOperators() : Promise.resolve([]),
      ]);
      setChannels(chs);
      setRules(rls);
      setDeliveries(dels);
      setWindows(mws);
      setShifts(sh);
      setOnDuty(duty);
      setOperators(ops);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadExtras();
  }, [canOperate, subTab]);

  const filtered = incidents.filter((i) => {
    if (filter === 'active' && i.status === 'resolved') return false;
    if (filter === 'resolved' && i.status !== 'resolved') return false;
    if (ownerFilter === 'mine' && i.assigned_to !== currentUserId) return false;
    if (ownerFilter === 'unassigned' && i.assigned_to) return false;
    return true;
  });

  async function handleAction(inc: IncidentDto, action: 'acknowledge' | 'resolve' | 'claim' | 'unassign') {
    const note =
      action === 'resolve'
        ? window.prompt('Nota de resolución (opcional):', inc.resolution_note ?? '') ?? undefined
        : undefined;
    try {
      await api.updateIncident(inc.id, action, note);
      onToast(
        action === 'acknowledge'
          ? 'Incidente reconocido'
          : action === 'resolve'
            ? 'Incidente marcado como resuelto'
            : action === 'claim'
              ? 'Incidente asignado a ti'
              : 'Incidente sin dueño',
        'success'
      );
      onRefreshIncidents();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error actualizando incidente', 'error');
    }
  }

  async function handleCreateChannel(e: React.FormEvent) {
    e.preventDefault();
    setSavingCh(true);
    try {
      const config =
        chType === 'telegram'
          ? { bot_token: botToken.trim(), chat_id: chatId.trim() }
          : chType === 'webhook'
          ? { url: webhookUrl.trim() }
          : chType === 'whatsapp'
          ? { api_url: waApiUrl.trim(), bearer_token: waToken.trim(), to: waTo.trim() }
          : {
              smtp_host: smtpHost.trim(),
              smtp_port: Number(smtpPort) || 587,
              tls_mode: smtpTls,
              smtp_user: smtpUser.trim(),
              smtp_pass: smtpPass,
              from: emailFrom.trim(),
              to: emailTo.trim(),
            };
      await api.createAlertChannel({
        name: chName.trim(),
        channel_type: chType,
        config,
        min_criticality: chCrit,
        escalation_level: chEsc,
        is_enabled: true,
      });
      onToast('Canal de alertas creado y credenciales cifradas', 'success');
      setChannelModal(false);
      setChName('');
      setBotToken('');
      setChatId('');
      setWebhookUrl('');
      setWaToken('');
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error creando canal', 'error');
    } finally {
      setSavingCh(false);
    }
  }

  async function handleToggleChannel(ch: AlertChannelRow) {
    try {
      await api.updateAlertChannel(ch.id, { is_enabled: ch.is_enabled === 0 });
      onToast(ch.is_enabled ? 'Canal pausado' : 'Canal activado', 'info');
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error actualizando canal', 'error');
    }
  }

  async function handleTestChannel(id: string) {
    try {
      await api.testAlertChannel(id);
      onToast('Notificación de prueba enviada correctamente', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Falló el envío de prueba', 'error');
    }
  }

  async function handleDeleteChannel(id: string) {
    if (!window.confirm('¿Eliminar este canal de alertas?')) return;
    try {
      await api.deleteAlertChannel(id);
      onToast('Canal eliminado', 'info');
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando canal', 'error');
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createAlertRule({
        name: rName.trim(),
        channel_id: rChannelId,
        min_criticality: rCrit,
        device_types: rDeviceType.trim() ? [rDeviceType.trim()] : [],
        departments: rSite.trim() ? [rSite.trim()] : [],
        event_types: rIncType.trim() ? [rIncType.trim()] : [],
      });
      onToast('Regla de enrutamiento creada', 'success');
      setRuleModal(false);
      setRName('');
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error creando regla', 'error');
    }
  }

  async function handleDeleteRule(id: string) {
    try {
      await api.deleteAlertRule(id);
      onToast('Regla eliminada', 'info');
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando regla', 'error');
    }
  }

  async function handleCreateMw(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createMaintenanceWindow({
        name: mwName.trim(),
        device_id: mwScope === 'device' ? mwDeviceId || null : null,
        start_at: new Date(mwStart).toISOString(),
        end_at: new Date(mwEnd).toISOString(),
        recurrence: mwRecurrence,
      });
      onToast('Ventana de mantenimiento programada', 'success');
      setMwModal(false);
      setMwName('');
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error programando mantenimiento', 'error');
    }
  }

  async function handleDeleteMw(id: string) {
    try {
      await api.deleteMaintenanceWindow(id);
      onToast('Ventana eliminada', 'info');
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando ventana', 'error');
    }
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      <div className="shrink-0 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Incidentes, Alertas y Mantenimiento</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Correlación padre-hijo anti-tormentas, escalamiento automático, canales externos cifrados y ventanas de mantenimiento.
          </p>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="shrink-0 flex flex-nowrap items-center gap-1 border-b border-[var(--border-hairline)] pb-2 overflow-x-auto [scrollbar-width:thin]">
        {(
          [
            { id: 'incidents', label: 'Incidentes', icon: AlertTriangle },
            { id: 'shifts', label: `Turnos (${onDuty.length})`, icon: Users },
            ...(canOperate
              ? [
                  { id: 'runbooks', label: 'Procedimientos', icon: BookOpen },
                  { id: 'channels', label: `Canales (${channels.length})`, icon: Bell },
                  { id: 'rules', label: `Reglas (${rules.length})`, icon: GitFork },
                  { id: 'deliveries', label: 'Cola / Envíos', icon: ListChecks },
                  { id: 'maintenance', label: `Mantenimiento (${windows.length})`, icon: CalendarClock },
                ]
              : []),
          ] as Array<{ id: SubTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                active
                  ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: INCIDENTS */}
      {subTab === 'incidents' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {(['active', 'all', 'resolved'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setFilter(tab)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                    filter === tab
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50'
                  }`}
                >
                  {tab === 'active' ? 'Activos' : tab === 'resolved' ? 'Resueltos' : 'Todos'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              {(
                [
                  ['all', 'Cualquiera'],
                  ['mine', 'Míos'],
                  ['unassigned', 'Sin dueño'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setOwnerFilter(id)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                    ownerFilter === id
                      ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="surface-card rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
            {filtered.length === 0 ? (
              <div className="p-12 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
                <CheckCircle2 className="w-6 h-6 mx-auto text-emerald-500" />
                <p className="text-sm font-medium">Sin incidentes en esta vista</p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] flex-1 min-h-0 overflow-auto">
                {filtered.map((inc) => (
                  <div
                    key={inc.id}
                    className="px-5 py-4 space-y-3 hover:bg-[var(--bg-hover)]/40"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            inc.status === 'resolved'
                              ? 'text-emerald-500'
                              : inc.status === 'acknowledged'
                              ? 'text-amber-500'
                              : 'text-rose-500'
                          }`}
                        />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <button
                            onClick={() => onSelectIncident(inc.id)}
                            className="text-sm font-medium hover:underline cursor-pointer text-left line-clamp-2 break-words w-full"
                            title={inc.title}
                          >
                            {inc.title}
                          </button>
                          <div className="flex items-center gap-2 flex-wrap">
                            <CriticalityBadge criticality={inc.severity} />
                            <SlaBadge
                              startedAt={inc.started_at}
                              resolvedAt={inc.resolved_at}
                              status={inc.status}
                              targetMinutes={minutesFor(inc.severity, slaTargets)}
                            />
                            <span className="text-[10px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                              {inc.incident_type}
                            </span>
                            {inc.escalation_level > 1 && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500">
                                ESCALADO L{inc.escalation_level}
                              </span>
                            )}
                            {inc.suppressed_children_count > 0 && (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 dark:text-orange-400">
                                Causa raíz · {inc.suppressed_children_count} hijos
                                suprimidos
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-3 font-mono-num pl-6">
                        <span>IP: {inc.device_ip}</span>
                        <span>
                          Dueño:{' '}
                          {inc.assigned_to_name
                            ? inc.assigned_to === currentUserId
                              ? 'tú'
                              : inc.assigned_to_name
                            : 'sin asignar'}
                        </span>
                        <span>
                          Inicio: {formatDateTime(inc.started_at)} (
                          {formatRelativeTime(inc.started_at)})
                        </span>
                        {inc.resolved_at && (
                          <span>Resuelto: {formatDateTime(inc.resolved_at)}</span>
                        )}
                      </div>
                      {inc.resolution_note && (
                        <p className="text-xs text-[var(--text-secondary)] pl-6 line-clamp-2">
                          {inc.resolution_note}
                        </p>
                      )}
                    </div>

                    {canOperate && inc.status !== 'resolved' && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {!inc.assigned_to && (
                          <button
                            onClick={() => handleAction(inc, 'claim')}
                            className="h-8 px-3 rounded-lg text-xs font-medium btn-primary cursor-pointer"
                          >
                            Me lo llevo
                          </button>
                        )}
                        {(inc.assigned_to === currentUserId || isAdmin) && inc.assigned_to && (
                          <button
                            onClick={() => handleAction(inc, 'unassign')}
                            className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary cursor-pointer"
                          >
                            Soltar
                          </button>
                        )}
                        {inc.status === 'open' && (
                          <button
                            onClick={() => handleAction(inc, 'acknowledge')}
                            className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary cursor-pointer"
                          >
                            Acusar recibo
                          </button>
                        )}
                        <button
                          onClick={() => handleAction(inc, 'resolve')}
                          className="h-8 px-3 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Resolver
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'runbooks' && canOperate && (
        <RunbooksPanel isAdmin={isAdmin} onToast={onToast} />
      )}

      {/* TAB 2: CHANNELS */}
      {subTab === 'channels' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between">
            <p className="text-xs text-[var(--text-muted)]">
              Credenciales almacenadas con cifrado AES-256-GCM. Soporta Telegram, WhatsApp Cloud/Evolution API, Webhooks (Slack/Teams/Discord) y SMTP HTML.
            </p>
            {isAdmin && (
              <button
                onClick={() => setChannelModal(true)}
                className="h-8 px-3 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Añadir canal
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 flex-1 min-h-0 overflow-auto content-start">
            {channels.length === 0 ? (
              <div className="md:col-span-3 surface-card rounded-2xl p-8 text-center text-xs text-[var(--text-muted)]">
                Sin canales externos configurados.
              </div>
            ) : (
              channels.map((ch) => (
                <div key={ch.id} className="surface-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium">{ch.name}</div>
                      <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] mt-0.5">
                        {ch.channel_type} · Min: {ch.min_criticality} · L{ch.escalation_level}
                      </div>
                    </div>
                    <span
                      className={`w-2 h-2 rounded-full mt-1.5 ${
                        ch.is_enabled ? 'bg-emerald-500' : 'bg-zinc-400'
                      }`}
                    />
                  </div>
                  {isAdmin && (
                    <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[var(--border-hairline)]">
                      <button
                        onClick={() => handleToggleChannel(ch)}
                        className="h-7 px-2 rounded-md text-[11px] btn-secondary inline-flex items-center gap-1 cursor-pointer"
                      >
                        {ch.is_enabled ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {ch.is_enabled ? 'Pausar' : 'Activar'}
                      </button>
                      <button
                        onClick={() => handleTestChannel(ch.id)}
                        className="h-7 px-2.5 rounded-md text-[11px] btn-secondary inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                        Probar
                      </button>
                      <button
                        onClick={() => handleDeleteChannel(ch.id)}
                        className="h-7 w-7 rounded-md btn-secondary inline-flex items-center justify-center text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ROUTING RULES */}
      {subTab === 'rules' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between">
            <p className="text-xs text-[var(--text-muted)]">
              Enruta tipos específicos de incidentes o sedes hacia canales dedicados (ej. incidentes de routers a guardia de red).
            </p>
            {isAdmin && (
              <button
                onClick={() => {
                  setRChannelId(channels[0]?.id ?? '');
                  setRuleModal(true);
                }}
                disabled={channels.length === 0}
                className="h-8 px-3 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nueva regla
              </button>
            )}
          </div>
          <div className="surface-card rounded-2xl divide-y divide-[var(--border-hairline)] flex-1 min-h-0 overflow-auto">
            {rules.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Sin reglas personalizadas (se usa la criticidad mínima de cada canal).
              </div>
            ) : (
              rules.map((r) => (
                <div key={r.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium">{r.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-num">
                      Min: {r.min_criticality} · Tipos: {r.device_types_json || '*'} · Áreas: {r.departments_json || '*'} · Eventos: {r.event_types_json || '*'}
                    </div>
                  </div>
                  {isAdmin && (
                    <button onClick={() => handleDeleteRule(r.id)} className="p-1.5 text-rose-500 cursor-pointer">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DELIVERIES QUEUE */}
      {subTab === 'deliveries' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex justify-end">
            <button onClick={loadExtras} className="h-8 px-3 rounded-lg text-xs btn-secondary inline-flex items-center gap-1.5 cursor-pointer">
              <RefreshCw className="w-3.5 h-3.5" />
              Actualizar cola
            </button>
          </div>
          <div className="surface-card rounded-2xl overflow-hidden flex-1 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                  <tr className="border-b border-[var(--border-hairline)] text-[11px] uppercase text-[var(--text-muted)]">
                    <th className="py-2.5 px-4">Fecha</th>
                    <th className="py-2.5 px-4">Canal</th>
                    <th className="py-2.5 px-4">Asunto</th>
                    <th className="py-2.5 px-4">Estado</th>
                    <th className="py-2.5 px-4">Intentos</th>
                    <th className="py-2.5 px-4">Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {deliveries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                        Sin envíos registrados en la cola.
                      </td>
                    </tr>
                  ) : (
                    deliveries.map((d) => (
                      <tr key={d.id}>
                        <td className="py-2 px-4 font-mono-num text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                          {formatDateTime(d.created_at)}
                        </td>
                        <td className="py-2 px-4 whitespace-nowrap">{d.channel_name}</td>
                        <td className="py-2 px-4 max-w-xs truncate">{d.subject}</td>
                        <td className="py-2 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] uppercase font-medium ${
                              d.status === 'sent'
                                ? 'bg-emerald-500/10 text-emerald-500'
                                : d.status === 'failed'
                                ? 'bg-rose-500/10 text-rose-500'
                                : 'bg-amber-500/10 text-amber-500'
                            }`}
                          >
                            {d.status}
                          </span>
                        </td>
                        <td className="py-2 px-4 font-mono-num">{d.attempts}</td>
                        <td className="py-2 px-4 text-rose-500 text-[11px] max-w-xs truncate">
                          {d.last_error || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: MAINTENANCE WINDOWS */}
      {subTab === 'shifts' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--text-muted)]">
              Guardia activa:{' '}
              {onDuty.length === 0
                ? 'nadie en turno ahora'
                : onDuty.map((o) => `${o.full_name} (${o.shift_label})`).join(' · ')}
            </p>
            {isAdmin && (
              <button
                onClick={() => setShiftModal(true)}
                className="h-8 px-3 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nuevo turno
              </button>
            )}
          </div>
          <div className="surface-card rounded-2xl divide-y divide-[var(--border-hairline)] flex-1 min-h-0 overflow-auto">
            {shifts.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Sin turnos programados.
              </div>
            ) : (
              shifts.map((s) => (
                <div key={s.id} className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium">
                      {s.label} · {s.user_name}
                    </div>
                    <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                      {s.recurrence}
                      {s.recurrence === 'once'
                        ? ` · ${formatDateTime(s.start_at)} → ${formatDateTime(s.end_at)}`
                        : ` · ${s.start_time || '?'}–${s.end_time || '?'}`}
                      {s.recurrence === 'weekly' && s.weekday != null ? ` · día ${s.weekday}` : ''}
                      {s.site_scope ? ` · sede ${s.site_scope}` : ''}
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={async () => {
                        if (!window.confirm('¿Eliminar este turno?')) return;
                        try {
                          await api.deleteDutyShift(s.id);
                          onToast('Turno eliminado', 'info');
                          loadExtras();
                        } catch (err) {
                          onToast(err instanceof Error ? err.message : 'Error', 'error');
                        }
                      }}
                      className="p-1.5 text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'maintenance' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between">
            <p className="text-xs text-[var(--text-muted)]">
              Silencia alertas e incidentes automáticamente durante mantenimientos programados (global, por sede o por equipo).
            </p>
            <button
              onClick={() => setMwModal(true)}
              className="h-8 px-3 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Programar ventana
            </button>
          </div>
          <div className="surface-card rounded-2xl divide-y divide-[var(--border-hairline)] flex-1 min-h-0 overflow-auto">
            {windows.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Sin ventanas de mantenimiento programadas.
              </div>
            ) : (
              windows.map((w) => (
                <div key={w.id} className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-medium">{w.name}</div>
                    <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                      {formatDateTime(w.start_at)} → {formatDateTime(w.end_at)} · {w.recurrence} · Alcance:{' '}
                      {w.device_id ? 'Equipo específico' : 'Global'}
                    </div>
                  </div>
                  <button onClick={() => handleDeleteMw(w.id)} className="p-1.5 text-rose-500 cursor-pointer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MODAL: NEW CHANNEL */}
      <Modal open={channelModal} onClose={() => setChannelModal(false)} title="Nuevo canal de notificaciones" maxWidth="max-w-lg">
        <form onSubmit={handleCreateChannel} className="space-y-4">
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Nombre del canal</label>
            <input required value={chName} onChange={(e) => setChName(e.target.value)} placeholder="Ej. Guardia TI WhatsApp / Telegram" className="w-full h-9 px-3 rounded-lg text-sm input-field" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Tipo</label>
              <select value={chType} onChange={(e) => setChType(e.target.value as typeof chType)} className="w-full h-9 px-2 rounded-lg text-xs input-field">
                <option value="telegram">Telegram Bot</option>
                <option value="whatsapp">WhatsApp API</option>
                <option value="webhook">Webhook (Teams/Slack)</option>
                <option value="email">Correo SMTP HTML</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Criticidad mín.</label>
              <select value={chCrit} onChange={(e) => setChCrit(e.target.value as Criticality)} className="w-full h-9 px-2 rounded-lg text-xs input-field">
                <option value="critical">Crítico</option>
                <option value="high">Alto+</option>
                <option value="warning">Alerta+</option>
                <option value="normal">Todos</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Escalamiento</label>
              <select value={chEsc} onChange={(e) => setChEsc(Number(e.target.value))} className="w-full h-9 px-2 rounded-lg text-xs input-field">
                <option value={1}>Nivel 1 (Inmediato)</option>
                <option value={2}>Nivel 2 (Tras 10m)</option>
              </select>
            </div>
          </div>

          {chType === 'telegram' && (
            <div className="space-y-3">
              <input required value={botToken} onChange={(e) => setBotToken(e.target.value)} placeholder="Bot Token (123456:ABC...)" className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field" />
              <input required value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="Chat ID (-1001234567890)" className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field" />
            </div>
          )}

          {chType === 'whatsapp' && (
            <div className="space-y-3">
              <input required value={waApiUrl} onChange={(e) => setWaApiUrl(e.target.value)} placeholder="URL API (Meta Cloud / Evolution / WAHA)" className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field" />
              <input required value={waToken} onChange={(e) => setWaToken(e.target.value)} placeholder="Bearer Token / API Key" className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field" />
              <input required value={waTo} onChange={(e) => setWaTo(e.target.value)} placeholder="Teléfono destino (ej. 584141234567)" className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field" />
            </div>
          )}

          {chType === 'webhook' && (
            <input required type="url" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://hooks.slack.com/services/..." className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field" />
          )}

          {chType === 'email' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.office365.com" className="h-9 px-3 rounded-lg text-xs input-field" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input type="number" value={smtpPort} onChange={(e) => setSmtpPort(Number(e.target.value))} placeholder="587" className="h-9 px-2.5 rounded-lg text-xs font-mono-num input-field" />
                <select value={smtpTls} onChange={(e) => setSmtpTls(e.target.value as typeof smtpTls)} className="h-9 px-2 rounded-lg text-xs input-field">
                  <option value="starttls">STARTTLS</option>
                  <option value="tls">SMTPS (465)</option>
                  <option value="none">Relay LAN</option>
                </select>
              </div>
              <input value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} placeholder="Usuario SMTP" className="h-9 px-3 rounded-lg text-xs input-field" />
              <input type="password" value={smtpPass} onChange={(e) => setSmtpPass(e.target.value)} placeholder="Contraseña SMTP" className="h-9 px-3 rounded-lg text-xs input-field" />
              <input required type="email" value={emailFrom} onChange={(e) => setEmailFrom(e.target.value)} placeholder="Remitente (From)" className="h-9 px-3 rounded-lg text-xs input-field" />
              <input required value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="Destinatarios (coma separados)" className="h-9 px-3 rounded-lg text-xs input-field" />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setChannelModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">Cancelar</button>
            <button type="submit" disabled={savingCh} className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">{savingCh ? 'Guardando...' : 'Guardar canal'}</button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NEW RULE */}
      <Modal open={ruleModal} onClose={() => setRuleModal(false)} title="Nueva regla de enrutamiento" maxWidth="max-w-md">
        <form onSubmit={handleCreateRule} className="space-y-3">
          <input required value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Nombre de la regla" className="w-full h-9 px-3 rounded-lg text-xs input-field" />
          <select required value={rChannelId} onChange={(e) => setRChannelId(e.target.value)} className="w-full h-9 px-3 rounded-lg text-xs input-field">
            {channels.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.channel_type})</option>)}
          </select>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={rCrit} onChange={(e) => setRCrit(e.target.value as Criticality)} className="h-9 px-2 rounded-lg text-xs input-field">
              <option value="critical">Solo Crítico</option>
              <option value="high">Alto+</option>
              <option value="warning">Alerta+</option>
              <option value="normal">Todos</option>
            </select>
            <input value={rDeviceType} onChange={(e) => setRDeviceType(e.target.value)} placeholder="Tipo equipo (ej. router)" className="h-9 px-3 rounded-lg text-xs input-field" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input value={rSite} onChange={(e) => setRSite(e.target.value)} placeholder="Sede / área (opcional)" className="h-9 px-3 rounded-lg text-xs input-field" />
            <select value={rIncType} onChange={(e) => setRIncType(e.target.value)} className="h-9 px-2 rounded-lg text-xs input-field">
              <option value="">Todos los eventos</option>
              <option value="service_ticket">Tickets de servicio (helpdesk)</option>
              <option value="device_down">Equipo caído</option>
              <option value="interface_down">Interfaz caída</option>
              <option value="service_down">Servicio caído</option>
              <option value="metric_threshold">Umbral de métrica</option>
              <option value="rogue_host">Host desconocido</option>
              <option value="mac_change">Cambio de MAC</option>
              <option value="ssl_expiring">SSL por vencer</option>
            </select>
          </div>
          <p className="text-[10px] text-[var(--text-muted)]">
            Para avisar a técnicos de nuevos tickets, elige el evento «Tickets de servicio» y un canal Telegram/email.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRuleModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">Cancelar</button>
            <button type="submit" className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">Guardar</button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NEW MAINTENANCE WINDOW */}
      <Modal open={mwModal} onClose={() => setMwModal(false)} title="Programar ventana de mantenimiento" maxWidth="max-w-md">
        <form onSubmit={handleCreateMw} className="space-y-3">
          <input required value={mwName} onChange={(e) => setMwName(e.target.value)} placeholder="Ej. Actualización Firewall Domingo" className="w-full h-9 px-3 rounded-lg text-xs input-field" />
          <select value={mwScope} onChange={(e) => setMwScope(e.target.value as 'global' | 'device')} className="w-full h-9 px-3 rounded-lg text-xs input-field">
            <option value="global">Toda la red (Global)</option>
            <option value="device">Un equipo específico</option>
          </select>
          {mwScope === 'device' && (
            <select required value={mwDeviceId} onChange={(e) => setMwDeviceId(e.target.value)} className="w-full h-9 px-3 rounded-lg text-xs input-field">
              <option value="">Selecciona equipo...</option>
              {devices.map((d) => <option key={d.id} value={d.id}>{d.display_name} ({d.ip_address})</option>)}
            </select>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Inicio</label>
              <input required type="datetime-local" value={mwStart} onChange={(e) => setMwStart(e.target.value)} className="w-full h-9 px-2 rounded-lg text-xs input-field" />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Fin</label>
              <input required type="datetime-local" value={mwEnd} onChange={(e) => setMwEnd(e.target.value)} className="w-full h-9 px-2 rounded-lg text-xs input-field" />
            </div>
          </div>
          <select value={mwRecurrence} onChange={(e) => setMwRecurrence(e.target.value as 'once' | 'daily' | 'weekly')} className="w-full h-9 px-3 rounded-lg text-xs input-field">
            <option value="once">Una sola vez</option>
            <option value="daily">Recurrente diario</option>
            <option value="weekly">Recurrente semanal</option>
          </select>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMwModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">Cancelar</button>
            <button type="submit" className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">Programar</button>
          </div>
        </form>
      </Modal>

      <Modal open={shiftModal} onClose={() => setShiftModal(false)} title="Nuevo turno de guardia" maxWidth="max-w-md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.createDutyShift({
                label: shLabel.trim(),
                user_id: shUserId,
                start_at: shRecurrence === 'once' ? new Date(shStart).toISOString() : new Date().toISOString(),
                end_at:
                  shRecurrence === 'once'
                    ? new Date(shEnd).toISOString()
                    : new Date(Date.now() + 86400000 * 365).toISOString(),
                recurrence: shRecurrence,
                weekday: shRecurrence === 'weekly' ? shWeekday : undefined,
                start_time: shRecurrence === 'once' ? undefined : shStartTime,
                end_time: shRecurrence === 'once' ? undefined : shEndTime,
              });
              onToast('Turno creado', 'success');
              setShiftModal(false);
              setShLabel('');
              loadExtras();
            } catch (err) {
              onToast(err instanceof Error ? err.message : 'Error creando turno', 'error');
            }
          }}
          className="space-y-3"
        >
          <input
            required
            value={shLabel}
            onChange={(e) => setShLabel(e.target.value)}
            placeholder="Etiqueta (ej. NOC mañana)"
            className="w-full h-9 px-3 rounded-lg text-xs input-field"
          />
          <select
            required
            value={shUserId}
            onChange={(e) => setShUserId(e.target.value)}
            className="w-full h-9 px-3 rounded-lg text-xs input-field"
          >
            <option value="">Operador…</option>
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.full_name} ({op.role})
              </option>
            ))}
          </select>
          <select
            value={shRecurrence}
            onChange={(e) => setShRecurrence(e.target.value as typeof shRecurrence)}
            className="w-full h-9 px-3 rounded-lg text-xs input-field"
          >
            <option value="once">Una sola vez</option>
            <option value="daily">Diario</option>
            <option value="weekly">Semanal</option>
          </select>
          {shRecurrence === 'once' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                required
                type="datetime-local"
                value={shStart}
                onChange={(e) => setShStart(e.target.value)}
                className="h-9 px-2 rounded-lg text-xs input-field"
              />
              <input
                required
                type="datetime-local"
                value={shEnd}
                onChange={(e) => setShEnd(e.target.value)}
                className="h-9 px-2 rounded-lg text-xs input-field"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                required
                type="time"
                value={shStartTime}
                onChange={(e) => setShStartTime(e.target.value)}
                className="h-9 px-2 rounded-lg text-xs input-field"
              />
              <input
                required
                type="time"
                value={shEndTime}
                onChange={(e) => setShEndTime(e.target.value)}
                className="h-9 px-2 rounded-lg text-xs input-field"
              />
            </div>
          )}
          {shRecurrence === 'weekly' && (
            <select
              value={shWeekday}
              onChange={(e) => setShWeekday(Number(e.target.value))}
              className="w-full h-9 px-3 rounded-lg text-xs input-field"
            >
              <option value={0}>Domingo</option>
              <option value={1}>Lunes</option>
              <option value={2}>Martes</option>
              <option value={3}>Miércoles</option>
              <option value={4}>Jueves</option>
              <option value={5}>Viernes</option>
              <option value={6}>Sábado</option>
            </select>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShiftModal(false)}
              className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer"
            >
              Cancelar
            </button>
            <button type="submit" className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">
              Guardar turno
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
