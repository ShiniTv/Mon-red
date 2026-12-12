import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  AlertChannelRow,
  AlertDeliveryRow,
  AlertMessageTemplateRow,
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
import {
  ActiveFilterChips,
  DataCard,
  DataList,
  FilterSheet,
  FilterTriggerButton,
  PageHeaderMobile,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
import { RunbooksPanel } from './RunbooksPanel';
import { minutesFor, SlaBadge, useSlaTargets } from './SlaBadge';

type SubTab =
  | 'incidents'
  | 'channels'
  | 'rules'
  | 'templates'
  | 'deliveries'
  | 'maintenance'
  | 'shifts'
  | 'runbooks';

function parseChannelConfig(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function IncidentsPage({
  incidents,
  devices,
  canOperate,
  isAdmin,
  currentUserId,
  initialSubTab,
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
  initialSubTab?: SubTab;
  onRefreshIncidents: () => void;
  onSelectDevice: (id: string) => void;
  onSelectIncident: (id: string) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>(initialSubTab ?? 'incidents');

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [filter, setFilter] = useState<'active' | 'all' | 'resolved'>('active');
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine' | 'unassigned'>('all');
  const [sectionSheetOpen, setSectionSheetOpen] = useState(false);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const slaTargets = useSlaTargets();

  const [channels, setChannels] = useState<AlertChannelRow[]>([]);
  const [rules, setRules] = useState<AlertRuleRow[]>([]);
  const [templates, setTemplates] = useState<AlertMessageTemplateRow[]>([]);
  const [deliveries, setDeliveries] = useState<AlertDeliveryRow[]>([]);
  const [windows, setWindows] = useState<MaintenanceWindowRow[]>([]);
  const [shifts, setShifts] = useState<DutyShiftRow[]>([]);
  const [onDuty, setOnDuty] = useState<OnDutyOperator[]>([]);
  const [operators, setOperators] = useState<OperatorRow[]>([]);

  const [channelModal, setChannelModal] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [ruleModal, setRuleModal] = useState(false);
  const [templateModal, setTemplateModal] = useState(false);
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
  const [waDestKind, setWaDestKind] = useState<'phone' | 'group'>('phone');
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
  const [mwNotify, setMwNotify] = useState(true);

  // Template form
  const [tplEvent, setTplEvent] = useState('service_ticket');
  const [tplCategory, setTplCategory] = useState('');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplEnabled, setTplEnabled] = useState(true);
  const [savingTpl, setSavingTpl] = useState(false);

  function resetChannelForm() {
    setEditingChannelId(null);
    setChName('');
    setChType('telegram');
    setChCrit('high');
    setChEsc(1);
    setBotToken('');
    setChatId('');
    setWebhookUrl('');
    setWaApiUrl('');
    setWaToken('');
    setWaTo('');
    setWaDestKind('phone');
    setSmtpHost('');
    setSmtpPort(587);
    setSmtpTls('starttls');
    setSmtpUser('');
    setSmtpPass('');
    setEmailFrom('');
    setEmailTo('');
  }

  function openCreateChannel() {
    resetChannelForm();
    setChannelModal(true);
  }

  function openEditChannel(ch: AlertChannelRow) {
    const cfg = parseChannelConfig(ch.config_json);
    setEditingChannelId(ch.id);
    setChName(ch.name);
    setChType(ch.channel_type);
    setChCrit(ch.min_criticality);
    setChEsc(ch.escalation_level);
    setBotToken(String(cfg.bot_token ?? ''));
    setChatId(String(cfg.chat_id ?? ''));
    setWebhookUrl(String(cfg.url ?? ''));
    setWaApiUrl(String(cfg.api_url ?? ''));
    setWaToken(String(cfg.api_key ?? cfg.bearer_token ?? ''));
    setWaTo(String(cfg.phone ?? cfg.to ?? ''));
    setWaDestKind(cfg.dest_kind === 'group' ? 'group' : 'phone');
    setSmtpHost(String(cfg.smtp_host ?? ''));
    setSmtpPort(Number(cfg.smtp_port) || 587);
    setSmtpTls((cfg.tls_mode as 'starttls' | 'tls' | 'none') || 'starttls');
    setSmtpUser(String(cfg.smtp_user ?? ''));
    setSmtpPass(String(cfg.smtp_pass ?? ''));
    setEmailFrom(String(cfg.from ?? ''));
    setEmailTo(String(cfg.to ?? ''));
    setChannelModal(true);
  }

  function openEditTemplate(t: AlertMessageTemplateRow) {
    setTplEvent(t.event_type);
    setTplCategory(t.category || '');
    setTplSubject(t.subject_template);
    setTplBody(t.body_template);
    setTplEnabled(t.is_enabled === 1);
    setTemplateModal(true);
  }

  async function loadExtras() {
    try {
      const [chs, rls, tpls, dels, mws, sh, duty, ops] = await Promise.all([
        canOperate ? api.listAlertChannels() : Promise.resolve([]),
        canOperate ? api.listAlertRules() : Promise.resolve([]),
        canOperate ? api.listAlertTemplates() : Promise.resolve([]),
        canOperate ? api.listAlertDeliveries() : Promise.resolve([]),
        canOperate ? api.listMaintenanceWindows() : Promise.resolve([]),
        api.listDutyShifts(),
        api.listOnDuty(),
        canOperate || isAdmin ? api.listOperators() : Promise.resolve([]),
      ]);
      setChannels(chs);
      setRules(rls);
      setTemplates(tpls);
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

  async function handleSaveChannel(e: React.FormEvent) {
    e.preventDefault();
    setSavingCh(true);
    try {
      const config =
        chType === 'telegram'
          ? { bot_token: botToken.trim(), chat_id: chatId.trim() }
          : chType === 'webhook'
            ? { url: webhookUrl.trim() }
            : chType === 'whatsapp'
              ? {
                  api_url: waApiUrl.trim(),
                  api_key: waToken.trim(),
                  phone: waTo.trim(),
                  dest_kind: waDestKind,
                }
              : {
                  smtp_host: smtpHost.trim(),
                  smtp_port: Number(smtpPort) || 587,
                  tls_mode: smtpTls,
                  smtp_user: smtpUser.trim(),
                  smtp_pass: smtpPass,
                  from: emailFrom.trim(),
                  to: emailTo.trim(),
                };
      if (editingChannelId) {
        await api.updateAlertChannel(editingChannelId, {
          name: chName.trim(),
          config,
          min_criticality: chCrit,
          escalation_level: chEsc,
        });
        onToast('Canal actualizado', 'success');
      } else {
        await api.createAlertChannel({
          name: chName.trim(),
          channel_type: chType,
          config,
          min_criticality: chCrit,
          escalation_level: chEsc,
          is_enabled: true,
        });
        onToast('Canal de alertas creado y credenciales cifradas', 'success');
      }
      setChannelModal(false);
      resetChannelForm();
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error guardando canal', 'error');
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
        notify_on_transition: mwNotify,
      });
      onToast('Ventana de mantenimiento programada', 'success');
      setMwModal(false);
      setMwName('');
      setMwNotify(true);
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error programando mantenimiento', 'error');
    }
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    setSavingTpl(true);
    try {
      await api.upsertAlertTemplate({
        event_type: tplEvent,
        category: tplCategory.trim() || undefined,
        subject_template: tplSubject,
        body_template: tplBody,
        is_enabled: tplEnabled,
      });
      onToast('Plantilla guardada', 'success');
      setTemplateModal(false);
      loadExtras();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error guardando plantilla', 'error');
    } finally {
      setSavingTpl(false);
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

  const incidentTabs: Array<{ id: SubTab; label: string; badge?: number | string | null }> = [
    { id: 'incidents', label: 'Incidentes' },
    { id: 'shifts', label: 'Turnos', badge: onDuty.length || null },
    ...(canOperate
      ? ([
          { id: 'runbooks', label: 'Procedimientos' },
          { id: 'channels', label: 'Canales', badge: channels.length || null },
          { id: 'rules', label: 'Reglas', badge: rules.length || null },
          { id: 'templates', label: 'Plantillas', badge: templates.length || null },
          { id: 'deliveries', label: 'Cola / Envíos' },
          { id: 'maintenance', label: 'Mantenimiento', badge: windows.length || null },
        ] as Array<{ id: SubTab; label: string; badge?: number | string | null }>)
      : []),
  ];

  const emptyIncidents = (
    <div className="p-12 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
      <CheckCircle2 className="w-6 h-6 mx-auto text-emerald-500" />
      <p className="text-sm font-medium">Sin incidentes en esta vista</p>
    </div>
  );

  function renderIncidentActions(inc: IncidentDto, mobile: boolean) {
    if (!canOperate || inc.status === 'resolved') return null;
    const btn = mobile
      ? 'h-11 px-3 rounded-xl text-xs font-medium cursor-pointer'
      : 'h-8 px-3 rounded-lg text-xs font-medium cursor-pointer';
    return (
      <div className={`flex flex-wrap items-center gap-2 ${mobile ? '' : 'justify-end'}`}>
        {!inc.assigned_to && (
          <button onClick={() => handleAction(inc, 'claim')} className={`${btn} btn-primary`}>
            Me lo llevo
          </button>
        )}
        {(inc.assigned_to === currentUserId || isAdmin) && inc.assigned_to && (
          <button onClick={() => handleAction(inc, 'unassign')} className={`${btn} btn-secondary`}>
            Soltar
          </button>
        )}
        {inc.status === 'open' && (
          <button onClick={() => handleAction(inc, 'acknowledge')} className={`${btn} btn-secondary`}>
            Acusar recibo
          </button>
        )}
        <button
          onClick={() => handleAction(inc, 'resolve')}
          className={`${btn} btn-primary inline-flex items-center gap-1`}
        >
          <Check className="w-3.5 h-3.5" />
          Resolver
        </button>
      </div>
    );
  }

  function renderIncidentBody(inc: IncidentDto, compact: boolean) {
    return (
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
              <span className="text-xs font-mono-num uppercase px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                {inc.incident_type}
              </span>
              {inc.escalation_level > 1 && (
                <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500">
                  ESCALADO L{inc.escalation_level}
                </span>
              )}
              {inc.suppressed_children_count > 0 && (
                <span className="text-xs px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 dark:text-orange-400">
                  Causa raíz · {inc.suppressed_children_count} hijos suprimidos
                </span>
              )}
            </div>
          </div>
        </div>
        <div
          className={`text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-num ${
            compact ? 'pl-0' : 'pl-6'
          }`}
        >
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
            Inicio: {formatDateTime(inc.started_at)} ({formatRelativeTime(inc.started_at)})
          </span>
          {inc.resolved_at && <span>Resuelto: {formatDateTime(inc.resolved_at)}</span>}
        </div>
        {inc.resolution_note && (
          <p className={`text-xs text-[var(--text-secondary)] line-clamp-2 ${compact ? '' : 'pl-6'}`}>
            {inc.resolution_note}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      <PageHeaderMobile
        title="Incidentes, Alertas y Mantenimiento"
        titleMobile="Incidentes"
        subtitle="Correlación padre-hijo anti-tormentas, escalamiento automático, canales externos cifrados y ventanas de mantenimiento."
      />

      {/* Sub-tabs: sheet on phone, segmented on md+ */}
      <div className="shrink-0 border-b border-[var(--border-hairline)] pb-2">
        <div className="md:hidden">
          <FilterTriggerButton
            label="Sección"
            onClick={() => setSectionSheetOpen(true)}
            activeCount={0}
          />
          <div className="mt-1.5 text-xs text-[var(--text-muted)]">
            {incidentTabs.find((t) => t.id === subTab)?.label ?? subTab}
          </div>
        </div>
        <div className="hidden md:block">
          <SegmentedTabs tabs={incidentTabs} value={subTab} onChange={setSubTab} />
        </div>
      </div>

      {/* TAB 1: INCIDENTS */}
      {subTab === 'incidents' && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex flex-col gap-2">
            <div className="md:hidden flex items-center gap-2">
              <FilterTriggerButton
                label="Filtros"
                onClick={() => setFiltersSheetOpen(true)}
                activeCount={(filter !== 'active' ? 1 : 0) + (ownerFilter !== 'all' ? 1 : 0)}
              />
            </div>
            <ActiveFilterChips
              chips={[
                ...(filter !== 'active'
                  ? [
                      {
                        id: 'status',
                        label:
                          filter === 'all' ? 'Todos' : filter === 'resolved' ? 'Resueltos' : filter,
                        onClear: () => setFilter('active'),
                      },
                    ]
                  : []),
                ...(ownerFilter !== 'all'
                  ? [
                      {
                        id: 'owner',
                        label: ownerFilter === 'mine' ? 'Míos' : 'Sin dueño',
                        onClear: () => setOwnerFilter('all'),
                      },
                    ]
                  : []),
              ]}
              onClearAll={() => {
                setFilter('active');
                setOwnerFilter('all');
              }}
            />
            <div className="hidden md:flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <SegmentedTabs
                tabs={[
                  { id: 'active', label: 'Activos' },
                  { id: 'all', label: 'Todos' },
                  { id: 'resolved', label: 'Resueltos' },
                ]}
                value={filter}
                onChange={setFilter}
              />
              <SegmentedTabs
                tabs={[
                  { id: 'all', label: 'Cualquiera' },
                  { id: 'mine', label: 'Míos' },
                  { id: 'unassigned', label: 'Sin dueño' },
                ]}
                value={ownerFilter}
                onChange={setOwnerFilter}
              />
            </div>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {filtered.length === 0 ? (
              emptyIncidents
            ) : (
              <DataList>
                {filtered.map((inc) => (
                  <DataCard key={inc.id}>
                    <div className="space-y-3">
                      {renderIncidentBody(inc, true)}
                      {renderIncidentActions(inc, true)}
                    </div>
                  </DataCard>
                ))}
              </DataList>
            )}
          </div>

          {/* Desktop list */}
          <div className="hidden md:flex surface-card rounded-2xl overflow-hidden flex-1 min-h-0 flex-col">
            {filtered.length === 0 ? (
              emptyIncidents
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] flex-1 min-h-0 overflow-auto">
                {filtered.map((inc) => (
                  <div key={inc.id} className="px-5 py-4 space-y-3 hover:bg-[var(--bg-hover)]/40">
                    {renderIncidentBody(inc, false)}
                    {renderIncidentActions(inc, false)}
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
              Credenciales cifradas AES-256-GCM. WhatsApp vía whatsapp-web.js (puente local), Telegram, webhooks y SMTP HTML.
            </p>
            {isAdmin && (
              <button
                onClick={openCreateChannel}
                className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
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
              channels.map((ch) => {
                const cfg = parseChannelConfig(ch.config_json);
                const dest =
                  ch.channel_type === 'whatsapp'
                    ? String(cfg.phone ?? cfg.to ?? '')
                    : ch.channel_type === 'telegram'
                      ? String(cfg.chat_id ?? '')
                      : '';
                const destKind =
                  ch.channel_type === 'whatsapp' && cfg.dest_kind === 'group' ? 'grupo' : null;
                return (
                  <div key={ch.id} className="surface-card rounded-2xl p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium">{ch.name}</div>
                        <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] mt-0.5">
                          {ch.channel_type} · Min: {ch.min_criticality} · L{ch.escalation_level}
                          {destKind ? ` · ${destKind}` : ''}
                        </div>
                        {dest && (
                          <div className="text-[10px] font-mono-num text-[var(--text-muted)] mt-1 truncate">
                            {dest}
                          </div>
                        )}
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
                          onClick={() => openEditChannel(ch)}
                          className="h-7 px-2 rounded-md text-[11px] btn-secondary inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Editar
                        </button>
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
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB: TEMPLATES */}
      {subTab === 'templates' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-muted)]">
              Plantillas cortas y accionables. WhatsApp solo envía lo cubierto por reglas (anti-abuso).
              Variables ticket:{' '}
              <span className="font-mono-num">
                {'{{title}} {{priority}} {{status}} {{requester}} {{department}} {{location}} {{category}} {{event}} {{description}}'}
              </span>
              {' · '}monitoreo:{' '}
              <span className="font-mono-num">
                {'{{device}} {{ip}} {{type}} {{criticality}} {{detail}} {{service}} {{target}} {{interface}} {{metric}} …'}
              </span>
            </p>
            {isAdmin && (
              <button
                onClick={() => {
                  setTplEvent('service_ticket');
                  setTplCategory('');
                  setTplSubject('[{{priority}}] Ticket: {{title}}');
                  setTplBody(
                    'Evento: {{event}}\nCategoría: {{category}}\nPrioridad: {{priority}}\nEstado: {{status}}\nSolicitante: {{requester}}\nÁrea: {{department}}\nUbicación: {{location}}\n\n{{description}}'
                  );
                  setTplEnabled(true);
                  setTemplateModal(true);
                }}
                className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0 touch-manipulation"
              >
                <Plus className="w-3.5 h-3.5" />
                Nueva / editar
              </button>
            )}
          </div>
          <div className="surface-card rounded-2xl divide-y divide-[var(--border-hairline)] flex-1 min-h-0 overflow-auto">
            {templates.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                Sin plantillas (se usarán textos por defecto).
              </div>
            ) : (
              templates.map((t) => (
                <div key={t.id} className="px-4 py-3 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-1">
                    <div className="font-medium">
                      {t.event_type}
                      {t.category ? (
                        <span className="text-[var(--text-muted)]"> · cat. {t.category}</span>
                      ) : (
                        <span className="text-[var(--text-muted)]"> · genérica</span>
                      )}
                      {t.is_enabled !== 1 && (
                        <span className="ml-2 text-amber-500">pausada</span>
                      )}
                    </div>
                    <div className="text-[var(--text-secondary)] truncate">{t.subject_template}</div>
                    <pre className="text-[10px] text-[var(--text-muted)] whitespace-pre-wrap max-h-24 overflow-auto font-mono-num">
                      {t.body_template}
                    </pre>
                  </div>
                  {isAdmin && (
                    <button
                      onClick={() => openEditTemplate(t)}
                      className="h-7 px-2 rounded-md text-[11px] btn-secondary inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                      Editar
                    </button>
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
              Base anti-abuso: fallas high+, seguridad high+, tickets/mantenimiento. WhatsApp = canal de acción, no espejo de toda la UI.
            </p>
            {isAdmin && (
              <button
                onClick={() => {
                  setRChannelId(channels[0]?.id ?? '');
                  setRuleModal(true);
                }}
                disabled={channels.length === 0}
                className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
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
            <button
              onClick={loadExtras}
              className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Actualizar cola
            </button>
          </div>

          <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {deliveries.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                Sin envíos registrados en la cola.
              </div>
            ) : (
              <DataList>
                {deliveries.map((d) => (
                  <DataCard key={d.id}>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono-num text-[var(--text-muted)]">
                          {formatDateTime(d.created_at)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-xs uppercase font-medium ${
                            d.status === 'sent'
                              ? 'bg-emerald-500/10 text-emerald-500'
                              : d.status === 'failed'
                                ? 'bg-rose-500/10 text-rose-500'
                                : 'bg-amber-500/10 text-amber-500'
                          }`}
                        >
                          {d.status}
                        </span>
                      </div>
                      <div className="text-sm font-medium truncate">{d.channel_name}</div>
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{d.subject}</p>
                      <div className="text-xs font-mono-num text-[var(--text-muted)]">
                        Intentos: {d.attempts}
                      </div>
                      {d.last_error ? (
                        <p className="text-xs text-rose-500 line-clamp-2">{d.last_error}</p>
                      ) : null}
                    </div>
                  </DataCard>
                ))}
              </DataList>
            )}
          </div>

          <div className="hidden md:flex surface-card rounded-2xl overflow-hidden flex-1 min-h-0 flex-col">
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
                className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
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
              Silencia sondas durante la ventana y, si está activado, avisa a los canales al iniciar y al terminar.
            </p>
            <button
              onClick={() => setMwModal(true)}
              className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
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
                      {(w.notify_on_transition ?? 1) === 1 ? ' · notifica canales' : ' · sin aviso'}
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

      <FilterSheet
        open={sectionSheetOpen}
        onClose={() => setSectionSheetOpen(false)}
        title="Sección"
      >
        <div className="flex flex-col gap-1.5">
          {incidentTabs.map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSubTab(tab.id);
                  setSectionSheetOpen(false);
                }}
                className={`min-h-11 px-3 rounded-xl text-xs font-medium text-left cursor-pointer inline-flex items-center justify-between gap-2 ${
                  active
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                    : 'btn-secondary'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge != null && tab.badge !== '' && (
                  <span className="font-mono-num text-xs opacity-80">{tab.badge}</span>
                )}
              </button>
            );
          })}
        </div>
      </FilterSheet>

      <FilterSheet
        open={filtersSheetOpen}
        onClose={() => setFiltersSheetOpen(false)}
        title="Filtros"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setFilter('active');
                setOwnerFilter('all');
              }}
              className="flex-1 h-11 rounded-xl btn-secondary text-xs cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => setFiltersSheetOpen(false)}
              className="flex-1 h-11 rounded-xl btn-primary text-xs cursor-pointer"
            >
              Aplicar
            </button>
          </div>
        }
      >
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Estado
          </div>
          <div className="flex flex-col gap-1.5">
            {(
              [
                { id: 'active' as const, label: 'Activos' },
                { id: 'all' as const, label: 'Todos' },
                { id: 'resolved' as const, label: 'Resueltos' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`min-h-11 px-3 rounded-xl text-xs font-medium text-left cursor-pointer ${
                  filter === opt.id
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                    : 'btn-secondary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Dueño
          </div>
          <div className="flex flex-col gap-1.5">
            {(
              [
                { id: 'all' as const, label: 'Cualquiera' },
                { id: 'mine' as const, label: 'Míos' },
                { id: 'unassigned' as const, label: 'Sin dueño' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOwnerFilter(opt.id)}
                className={`min-h-11 px-3 rounded-xl text-xs font-medium text-left cursor-pointer ${
                  ownerFilter === opt.id
                    ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                    : 'btn-secondary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </FilterSheet>

      {/* MODAL: CHANNEL CREATE / EDIT */}
      <Modal
        open={channelModal}
        onClose={() => {
          setChannelModal(false);
          resetChannelForm();
        }}
        title={editingChannelId ? 'Editar canal de notificaciones' : 'Nuevo canal de notificaciones'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveChannel} className="space-y-4">
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Nombre del canal</label>
            <input required value={chName} onChange={(e) => setChName(e.target.value)} placeholder="Ej. Grupo TI WhatsApp / Guardia Telegram" className="w-full h-9 px-3 rounded-lg text-sm input-field" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Tipo</label>
              <select
                value={chType}
                disabled={!!editingChannelId}
                onChange={(e) => setChType(e.target.value as typeof chType)}
                className="w-full h-9 px-2 rounded-lg text-xs input-field disabled:opacity-60"
              >
                <option value="telegram">Telegram Bot</option>
                <option value="whatsapp">WhatsApp (whatsapp-web.js)</option>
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
              <p className="text-[10px] text-[var(--text-muted)] leading-relaxed">
                Usa el puente <span className="font-mono-num">integrations/whatsapp-webjs</span>. URL típica:{' '}
                <span className="font-mono-num">http://127.0.0.1:3001/message/sendText/monred</span>.
                Un canal por grupo (ej. «TI Guardia»).
              </p>
              <input
                required
                value={waApiUrl}
                onChange={(e) => setWaApiUrl(e.target.value)}
                placeholder="http://127.0.0.1:3001/message/sendText/monred"
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
              <input
                required={!editingChannelId}
                value={waToken}
                onChange={(e) => setWaToken(e.target.value)}
                placeholder={editingChannelId ? 'API Key (dejar •••• para no cambiar)' : 'API Key del puente (.env)'}
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={waDestKind}
                  onChange={(e) => setWaDestKind(e.target.value as 'phone' | 'group')}
                  className="h-9 px-2 rounded-lg text-xs input-field"
                >
                  <option value="phone">Número</option>
                  <option value="group">Grupo</option>
                </select>
                <input
                  required
                  value={waTo}
                  onChange={(e) => setWaTo(e.target.value)}
                  placeholder={
                    waDestKind === 'group'
                      ? 'JID grupo (ej. 120363...@g.us)'
                      : 'Teléfono E.164 (ej. 584141234567)'
                  }
                  className="sm:col-span-2 h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
              </div>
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
            <button
              type="button"
              onClick={() => {
                setChannelModal(false);
                resetChannelForm();
              }}
              className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer"
            >
              Cancelar
            </button>
            <button type="submit" disabled={savingCh} className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">
              {savingCh ? 'Guardando...' : editingChannelId ? 'Guardar cambios' : 'Guardar canal'}
            </button>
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
              <option value="service_ticket">Tickets de servicio</option>
              <option value="maintenance_start">Inicio de mantenimiento</option>
              <option value="maintenance_end">Fin de mantenimiento</option>
              <option value="device_down">Equipo caído</option>
              <option value="device_degraded">Equipo degradado</option>
              <option value="recovery">Recuperación</option>
              <option value="interface_down">Interfaz caída</option>
              <option value="service_down">Servicio caído</option>
              <option value="snmp_alert">UPS / SNMP crítico</option>
              <option value="metric_threshold">Umbral de métrica</option>
              <option value="agent_stale">Agente sin reportar</option>
              <option value="ssl_expiring">SSL por vencer</option>
              <option value="rogue_host">Host desconocido</option>
              <option value="mac_change">Cambio de MAC</option>
              <option value="port_drift">Drift de puertos</option>
              <option value="syslog_alert">Alerta syslog</option>
            </select>
          </div>
          <p className="text-[10px] text-[var(--text-muted)]">
            Recomendado WhatsApp: fallas operativas (high+) · seguridad (high+) · tickets+mantenimiento (todos).
            Usa renotify vía API/script base; evita reglas que dupliquen los mismos eventos.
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
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={mwNotify} onChange={(e) => setMwNotify(e.target.checked)} />
            Avisar a canales al iniciar y al terminar (WhatsApp/Telegram/email según reglas)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMwModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">Cancelar</button>
            <button type="submit" className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">Programar</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={templateModal}
        onClose={() => setTemplateModal(false)}
        title="Plantilla de mensaje"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveTemplate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={tplEvent}
              onChange={(e) => setTplEvent(e.target.value)}
              className="h-9 px-2 rounded-lg text-xs input-field"
            >
              <option value="service_ticket">Tickets de servicio</option>
              <option value="maintenance_start">Inicio mantenimiento</option>
              <option value="maintenance_end">Fin mantenimiento</option>
              <option value="device_down">Equipo caído</option>
              <option value="device_degraded">Equipo degradado</option>
              <option value="recovery">Recuperación</option>
              <option value="interface_down">Interfaz caída</option>
              <option value="service_down">Servicio caído</option>
              <option value="snmp_alert">UPS / SNMP crítico</option>
              <option value="metric_threshold">Umbral de métrica</option>
              <option value="agent_stale">Agente sin reportar</option>
              <option value="ssl_expiring">SSL por vencer</option>
              <option value="rogue_host">Host desconocido</option>
              <option value="mac_change">Cambio de MAC</option>
              <option value="port_drift">Drift de puertos</option>
              <option value="syslog_alert">Alerta syslog</option>
            </select>
            <input
              value={tplCategory}
              onChange={(e) => setTplCategory(e.target.value)}
              placeholder="Categoría ticket (opcional, ej. caja)"
              className="h-9 px-3 rounded-lg text-xs input-field"
            />
          </div>
          <input
            required
            value={tplSubject}
            onChange={(e) => setTplSubject(e.target.value)}
            placeholder="Asunto / título"
            className="w-full h-9 px-3 rounded-lg text-xs input-field"
          />
          <textarea
            required
            value={tplBody}
            onChange={(e) => setTplBody(e.target.value)}
            rows={8}
            className="w-full px-3 py-2 rounded-lg text-xs font-mono-num input-field resize-y"
            placeholder="Cuerpo con {{variables}}"
          />
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={tplEnabled} onChange={(e) => setTplEnabled(e.target.checked)} />
            Plantilla activa
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setTemplateModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">
              Cancelar
            </button>
            <button type="submit" disabled={savingTpl} className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">
              {savingTpl ? 'Guardando…' : 'Guardar'}
            </button>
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
