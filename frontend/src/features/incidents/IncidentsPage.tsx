import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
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
import { Button, IconButton } from '../../components/ui/Button';
import { Field, TextInput, TextTextarea } from '../../components/ui/Field';
import {
  CriticalityBadge,
  formatDateTime,
  formatRelativeTime,
  Modal,
} from '../../components/ui/Primitives';
import { EmptyWorkbench, PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import { SignalStrip } from '../../components/ui/SignalStrip';
import {
  ActiveFilterChips,
  DataCard,
  DataList,
  DataRow,
  DataTableSurface,
  FilterSheet,
  FilterTriggerButton,
  OperateRow,
  PageHeader,
  SegmentedTabs,
} from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { WorkbenchGrid } from '../../components/ui/WorkbenchGrid';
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

const ALERT_EVENT_TYPE_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'service_ticket', label: 'Tickets de servicio' },
  { id: 'maintenance_start', label: 'Inicio de mantenimiento' },
  { id: 'maintenance_end', label: 'Fin de mantenimiento' },
  { id: 'device_down', label: 'Equipo caído' },
  { id: 'device_degraded', label: 'Equipo degradado' },
  { id: 'recovery', label: 'Recuperación' },
  { id: 'interface_down', label: 'Interfaz caída' },
  { id: 'service_down', label: 'Servicio caído' },
  { id: 'snmp_alert', label: 'UPS / SNMP crítico' },
  { id: 'metric_threshold', label: 'Umbral de métrica' },
  { id: 'agent_stale', label: 'Agente sin reportar' },
  { id: 'ssl_expiring', label: 'SSL por vencer' },
  { id: 'rogue_host', label: 'Host desconocido' },
  { id: 'mac_change', label: 'Cambio de MAC' },
  { id: 'port_drift', label: 'Drift de puertos' },
  { id: 'syslog_alert', label: 'Alerta syslog' },
];

const RULE_EVENT_TYPE_OPTIONS = [
  { id: 'none', label: 'Todos los eventos' },
  ...ALERT_EVENT_TYPE_OPTIONS,
];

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
  const [waDestKind, setWaDestKind] = useState<'phone' | 'group'>('group');
  const [waManualDest, setWaManualDest] = useState(false);
  const [waSetup, setWaSetup] = useState<{
    bridge_url: string;
    has_local_key: boolean;
    bridge_ready: boolean;
    message: string;
    groups: Array<{ id: string; name: string }>;
  } | null>(null);
  const [waSetupBusy, setWaSetupBusy] = useState(false);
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
    setWaDestKind('group');
    setWaManualDest(false);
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

  async function loadWhatsAppSetup() {
    setWaSetupBusy(true);
    try {
      const setup = await api.getWhatsAppSetup();
      setWaSetup(setup);
      setWaApiUrl((prev) => prev.trim() || setup.bridge_url);
    } catch (err) {
      const fallback = 'http://127.0.0.1:3001/message/sendText/monred';
      setWaApiUrl((prev) => prev.trim() || fallback);
      setWaSetup({
        bridge_url: fallback,
        has_local_key: false,
        bridge_ready: false,
        message: err instanceof Error ? err.message : 'No se pudo leer el puente de WhatsApp',
        groups: [],
      });
    } finally {
      setWaSetupBusy(false);
    }
  }

  useEffect(() => {
    if (channelModal && chType === 'whatsapp') {
      void loadWhatsAppSetup();
    }
  }, [channelModal, chType]);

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

  const incidentStats = useMemo(() => {
    const open = incidents.filter((i) => i.status !== 'resolved');
    const openCount = open.length;
    let slaBreached = 0;
    let unassigned = 0;
    let critical = 0;
    const now = Date.now();
    for (const inc of open) {
      if (!inc.assigned_to) unassigned += 1;
      if (inc.severity === 'critical') critical += 1;
      const targetMinutes = minutesFor(inc.severity, slaTargets);
      const start = Date.parse(inc.started_at);
      if (Number.isFinite(start) && targetMinutes > 0) {
        const elapsedSec = (now - start) / 1000;
        if (elapsedSec > targetMinutes * 60) slaBreached += 1;
      }
    }
    return { openCount, slaBreached, unassigned, critical };
  }, [incidents, slaTargets]);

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
    if (chType === 'whatsapp' && !waTo.trim()) {
      onToast(waDestKind === 'group' ? 'Elige el grupo de WhatsApp' : 'Indica el teléfono de WhatsApp', 'error');
      return;
    }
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
    if (!rChannelId) {
      onToast('Selecciona un canal', 'error');
      return;
    }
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
    if (mwScope === 'device' && !mwDeviceId) {
      onToast('Selecciona un equipo', 'error');
      return;
    }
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
    <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
      Sin incidentes en esta vista.
    </div>
  );

  const emptyCaption = (msg: string) => (
    <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
      {msg}
    </div>
  );

  function renderIncidentActions(inc: IncidentDto) {
    if (!canOperate || inc.status === 'resolved') return null;
    return (
      <div className="flex flex-wrap items-center gap-1.5 justify-end">
        {!inc.assigned_to && (
          <Button variant="primary" size="sm" onClick={() => handleAction(inc, 'claim')}>
            Me lo llevo
          </Button>
        )}
        {(inc.assigned_to === currentUserId || isAdmin) && inc.assigned_to && (
          <Button variant="secondary" size="sm" onClick={() => handleAction(inc, 'unassign')}>
            Soltar
          </Button>
        )}
        {inc.status === 'open' && (
          <Button variant="secondary" size="sm" onClick={() => handleAction(inc, 'acknowledge')}>
            Acusar recibo
          </Button>
        )}
        <Button variant="primary" size="sm" onClick={() => handleAction(inc, 'resolve')}>
          <Check className="w-3.5 h-3.5" />
          Resolver
        </Button>
      </div>
    );
  }


  const incidentsFillWorkbench = subTab === 'incidents' && incidents.length > 0;

  return (
    <PageRoot>
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Incidentes, Alertas y Mantenimiento"
          titleMobile="Incidentes"
          subtitle="Correlación padre-hijo anti-tormentas, escalamiento automático, canales externos cifrados y ventanas de mantenimiento."
        />
      </div>

      {/* Sub-tabs: SelectMenu on phone, segmented on md+ */}
      <div className="shrink-0">
        <div className="md:hidden flex items-center gap-1.5">
          <SelectMenu
            label="Sección"
            value={subTab}
            onChange={setSubTab}
            className="flex-1 min-w-0 [&>button]:w-full"
            options={incidentTabs}
          />
          {subTab === 'incidents' && (
            <FilterTriggerButton
              label="Filtros"
              onClick={() => setFiltersSheetOpen(true)}
              activeCount={(filter !== 'active' ? 1 : 0) + (ownerFilter !== 'all' ? 1 : 0)}
              iconOnly
            />
          )}
        </div>
        <div className="hidden md:block">
          <SegmentedTabs tabs={incidentTabs} value={subTab} onChange={setSubTab} />
        </div>
      </div>

      {/* TAB 1: INCIDENTS */}
      {subTab === 'incidents' && (
        <>
          <PageSituation
            variant="strip"
            eyebrow="Cola operativa"
            title={incidentStats.openCount > 0 ? `${incidentStats.openCount} abiertos` : 'Cola estable'}
            detail={
              incidentStats.openCount > 0
                ? `${incidentStats.slaBreached} SLA vencido · ${incidentStats.unassigned} sin asignar · ${incidentStats.critical} críticos`
                : 'Sin incidentes abiertos en este momento.'
            }
            chips={[
              {
                label: 'SLA vencido',
                value: incidentStats.slaBreached,
                tone: incidentStats.slaBreached > 0 ? 'danger' : 'ok',
              },
              {
                label: 'Sin asignar',
                value: incidentStats.unassigned,
                tone: incidentStats.unassigned > 0 ? 'warn' : 'neutral',
                onClick:
                  incidentStats.unassigned > 0
                    ? () => setOwnerFilter(ownerFilter === 'unassigned' ? 'all' : 'unassigned')
                    : undefined,
              },
              {
                label: 'Críticos',
                value: incidentStats.critical,
                tone: incidentStats.critical > 0 ? 'danger' : 'ok',
              },
            ]}
          />

          {incidents.length > 0 && (
            <SignalStrip
              items={[
                {
                  id: 'inc-open',
                  kind: 'kpi',
                  label: 'Abiertos',
                  value: String(incidentStats.openCount),
                  accent: incidentStats.openCount > 0 ? 'warn' : 'ok',
                },
                {
                  id: 'inc-sla',
                  kind: 'kpi',
                  label: 'SLA vencido',
                  value: String(incidentStats.slaBreached),
                  accent: incidentStats.slaBreached > 0 ? 'danger' : 'ok',
                },
                {
                  id: 'inc-unassigned',
                  kind: 'kpi',
                  label: 'Sin asignar',
                  value: String(incidentStats.unassigned),
                  accent: incidentStats.unassigned > 0 ? 'warn' : 'neutral',
                },
              ]}
            />
          )}

          <WorkbenchGrid layout="full" fill={incidentsFillWorkbench}>
            <div
              className={`min-w-0 flex flex-col gap-2 md:gap-2.5 overflow-hidden ${
                incidentsFillWorkbench ? 'md:flex-1 md:min-h-0' : ''
              }`}
            >
          <div className="shrink-0 flex flex-col gap-1.5">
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
            <div className="hidden md:flex flex-wrap items-center gap-2">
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

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0 md:overflow-hidden">
            {filtered.length === 0 ? (
              incidentStats.openCount === 0 && filter === 'active' && ownerFilter === 'all' ? (
                <EmptyWorkbench
                  icon={<Check className="w-4 h-4 text-[var(--status-ok-fg)]" />}
                  title="Cola estable"
                  detail="No hay incidentes abiertos. Los nuevos eventos aparecerán aquí automáticamente."
                />
              ) : (
                emptyIncidents
              )
            ) : (
              <div className="md:h-full md:min-h-0 md:overflow-y-auto overscroll-contain md:[scrollbar-gutter:stable]">
                <DataList className="md:hidden">
                  {filtered.map((inc) => {
                    const owner = inc.assigned_to_name
                      ? inc.assigned_to === currentUserId
                        ? 'tú'
                        : inc.assigned_to_name
                      : 'sin asignar';
                    return (
                      <DataCard key={inc.id} className="!p-0 overflow-hidden">
                        <OperateRow
                          onClick={() => onSelectIncident(inc.id)}
                          leading={
                            <AlertTriangle
                              className={`w-3.5 h-3.5 ${
                                inc.status === 'resolved'
                                  ? 'text-[var(--status-ok-fg)]'
                                  : inc.status === 'acknowledged'
                                    ? 'text-[var(--status-warn-fg)]'
                                    : 'text-[var(--status-danger-fg)]'
                              }`}
                            />
                          }
                          title={<span className="line-clamp-2">{inc.title}</span>}
                          chips={
                            <>
                              <CriticalityBadge criticality={inc.severity} />
                              <SlaBadge
                                startedAt={inc.started_at}
                                resolvedAt={inc.resolved_at}
                                status={inc.status}
                                targetMinutes={minutesFor(inc.severity, slaTargets)}
                              />
                              {inc.escalation_level > 1 && (
                                <span className="status-chip status-chip-danger font-semibold">
                                  ESCALADO L{inc.escalation_level}
                                </span>
                              )}
                            </>
                          }
                          meta={
                            <span>
                              {inc.device_ip} · {owner} · {formatRelativeTime(inc.started_at)}
                              {inc.incident_type ? ` · ${inc.incident_type}` : ''}
                            </span>
                          }
                          actions={renderIncidentActions(inc)}
                        />
                      </DataCard>
                    );
                  })}
                </DataList>

                <DataTableSurface className="hidden md:block">
                  {filtered.map((inc) => {
                    const owner = inc.assigned_to_name
                      ? inc.assigned_to === currentUserId
                        ? 'tú'
                        : inc.assigned_to_name
                      : 'sin asignar';
                    return (
                      <OperateRow
                        key={inc.id}
                        onClick={() => onSelectIncident(inc.id)}
                        leading={
                          <AlertTriangle
                            className={`w-3.5 h-3.5 ${
                              inc.status === 'resolved'
                                ? 'text-[var(--status-ok-fg)]'
                                : inc.status === 'acknowledged'
                                  ? 'text-[var(--status-warn-fg)]'
                                  : 'text-[var(--status-danger-fg)]'
                            }`}
                          />
                        }
                        title={<span className="line-clamp-2">{inc.title}</span>}
                        chips={
                          <>
                            <CriticalityBadge criticality={inc.severity} />
                            <SlaBadge
                              startedAt={inc.started_at}
                              resolvedAt={inc.resolved_at}
                              status={inc.status}
                              targetMinutes={minutesFor(inc.severity, slaTargets)}
                            />
                            <span className="text-[length:var(--type-caption)] font-mono-num uppercase px-1.5 py-px rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                              {inc.incident_type}
                            </span>
                            {inc.escalation_level > 1 && (
                              <span className="status-chip status-chip-danger font-semibold">
                                ESCALADO L{inc.escalation_level}
                              </span>
                            )}
                            {inc.suppressed_children_count > 0 && (
                              <span className="text-[length:var(--type-caption)] px-1.5 py-px rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                                Causa raíz · {inc.suppressed_children_count} hijos
                              </span>
                            )}
                          </>
                        }
                        meta={
                          <>
                            <span>IP: {inc.device_ip}</span>
                            <span>Dueño: {owner}</span>
                            <span>
                              Inicio: {formatDateTime(inc.started_at)} (
                              {formatRelativeTime(inc.started_at)})
                            </span>
                            {inc.resolved_at && (
                              <span>Resuelto: {formatDateTime(inc.resolved_at)}</span>
                            )}
                          </>
                        }
                        actions={renderIncidentActions(inc)}
                      />
                    );
                  })}
                </DataTableSurface>
              </div>
            )}
          </div>
            </div>
          </WorkbenchGrid>
        </>
      )}

      {subTab === 'runbooks' && canOperate && (
        <RunbooksPanel isAdmin={isAdmin} onToast={onToast} />
      )}

      {/* TAB 2: CHANNELS */}
      {subTab === 'channels' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] line-clamp-2">
              Credenciales cifradas AES-256-GCM. WhatsApp vía whatsapp-web.js (puente local), Telegram, webhooks y SMTP HTML.
            </p>
            {isAdmin && (
              <Button variant="primary" size="sm" onClick={openCreateChannel} className="shrink-0">
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Añadir canal</span>
              </Button>
            )}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0">
            {channels.length === 0 ? (
              emptyCaption('Sin canales externos configurados.')
            ) : (
              <>
                <DataList className="md:hidden">
                  {channels.map((ch) => {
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
                      <DataCard key={ch.id}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <h2 className="text-[length:var(--type-body)] font-semibold truncate">{ch.name}</h2>
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  ch.is_enabled
                                    ? 'bg-[var(--status-ok-fg)]'
                                    : 'bg-[var(--text-muted)]'
                                }`}
                              />
                            </div>
                            <div className="meta text-[length:var(--type-caption)] text-[var(--text-muted)]">
                              {ch.channel_type} · Min: {ch.min_criticality} · L{ch.escalation_level}
                              {destKind ? ` · ${destKind}` : ''}
                              {dest ? ` · ${dest}` : ''}
                            </div>
                          </div>
                          {isAdmin && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <IconButton label="Editar canal" onClick={() => openEditChannel(ch)}>
                                <Pencil className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton
                                label="Eliminar canal"
                                onClick={() => handleDeleteChannel(ch.id)}
                                className="hover:text-[var(--status-danger-fg)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </IconButton>
                            </div>
                          )}
                        </div>
                      </DataCard>
                    );
                  })}
                </DataList>

                <DataTableSurface className="hidden md:block">
                  {channels.map((ch) => {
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
                      <DataRow key={ch.id}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <h2 className="text-[length:var(--type-body)] font-semibold truncate">{ch.name}</h2>
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  ch.is_enabled
                                    ? 'bg-[var(--status-ok-fg)]'
                                    : 'bg-[var(--text-muted)]'
                                }`}
                              />
                            </div>
                            <div className="meta text-[length:var(--type-caption)] text-[var(--text-muted)]">
                              {ch.channel_type} · Min: {ch.min_criticality} · L{ch.escalation_level}
                              {destKind ? ` · ${destKind}` : ''}
                              {dest ? ` · ${dest}` : ''}
                            </div>
                          </div>
                          {isAdmin && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <IconButton label="Editar canal" size="sm" onClick={() => openEditChannel(ch)}>
                                <Pencil className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton
                                label={ch.is_enabled ? 'Pausar' : 'Activar'}
                                size="sm"
                                onClick={() => handleToggleChannel(ch)}
                              >
                                {ch.is_enabled ? (
                                  <Pause className="w-3.5 h-3.5" />
                                ) : (
                                  <Play className="w-3.5 h-3.5" />
                                )}
                              </IconButton>
                              <IconButton label="Probar" size="sm" onClick={() => handleTestChannel(ch.id)}>
                                <Send className="w-3.5 h-3.5" />
                              </IconButton>
                              <IconButton
                                label="Eliminar canal"
                                size="sm"
                                onClick={() => handleDeleteChannel(ch.id)}
                                className="hover:text-[var(--status-danger-fg)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </IconButton>
                            </div>
                          )}
                        </div>
                      </DataRow>
                    );
                  })}
                </DataTableSurface>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB: TEMPLATES */}
      {subTab === 'templates' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] line-clamp-2">
              Plantillas cortas y accionables. WhatsApp solo envía lo cubierto por reglas (anti-abuso).
            </p>
            {isAdmin && (
              <Button
                variant="primary"
                size="sm"
                className="shrink-0"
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
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Nueva / editar</span>
              </Button>
            )}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0">
            {templates.length === 0 ? (
              emptyCaption('Sin plantillas (se usarán textos por defecto).')
            ) : (
              <DataTableSurface>
                {templates.map((t) => (
                  <DataRow key={t.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[length:var(--type-body)] font-semibold">
                          {t.event_type}
                          {t.category ? (
                            <span className="text-[var(--text-muted)] font-normal"> · cat. {t.category}</span>
                          ) : (
                            <span className="text-[var(--text-muted)] font-normal"> · genérica</span>
                          )}
                          {t.is_enabled !== 1 && (
                            <span className="ml-2 text-[var(--status-warn-fg)] font-normal">pausada</span>
                          )}
                        </div>
                        <div className="text-[length:var(--type-label)] text-[var(--text-secondary)] truncate">
                          {t.subject_template}
                        </div>
                        <pre className="text-[length:var(--type-caption)] text-[var(--text-muted)] whitespace-pre-wrap line-clamp-2 font-mono-num">
                          {t.body_template}
                        </pre>
                      </div>
                      {isAdmin && (
                        <IconButton
                          label="Editar plantilla"
                          size="sm"
                          className="shrink-0"
                          onClick={() => openEditTemplate(t)}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </IconButton>
                      )}
                    </div>
                  </DataRow>
                ))}
              </DataTableSurface>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ROUTING RULES */}
      {subTab === 'rules' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] line-clamp-2">
              Base anti-abuso: fallas high+, seguridad high+, tickets/mantenimiento. WhatsApp = canal de acción, no espejo de toda la UI.
            </p>
            {isAdmin && (
              <Button
                variant="primary"
                size="sm"
                className="shrink-0"
                disabled={channels.length === 0}
                onClick={() => {
                  setRChannelId(channels[0]?.id ?? '');
                  setRuleModal(true);
                }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Nueva regla</span>
              </Button>
            )}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0">
            {rules.length === 0 ? (
              emptyCaption('Sin reglas personalizadas (se usa la criticidad mínima de cada canal).')
            ) : (
              <DataTableSurface>
                {rules.map((r) => (
                  <DataRow key={r.id}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[length:var(--type-body)] font-semibold">{r.name}</div>
                        <div className="meta text-[length:var(--type-caption)] text-[var(--text-muted)] font-mono-num">
                          Min: {r.min_criticality} · Tipos: {r.device_types_json || '*'} · Áreas:{' '}
                          {r.departments_json || '*'} · Eventos: {r.event_types_json || '*'}
                        </div>
                      </div>
                      {isAdmin && (
                        <IconButton
                          label="Eliminar regla"
                          size="sm"
                          onClick={() => handleDeleteRule(r.id)}
                          className="hover:text-[var(--status-danger-fg)] shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </IconButton>
                      )}
                    </div>
                  </DataRow>
                ))}
              </DataTableSurface>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DELIVERIES QUEUE */}
      {subTab === 'deliveries' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 flex justify-end">
            <Button variant="secondary" size="sm" onClick={loadExtras}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Actualizar cola</span>
            </Button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0">
            {deliveries.length === 0 ? (
              emptyCaption('Sin envíos registrados en la cola.')
            ) : (
              <>
                <DataList className="md:hidden">
                  {deliveries.map((d) => (
                    <DataCard key={d.id}>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-[length:var(--type-body)] font-semibold truncate">
                            {d.channel_name}
                          </h2>
                          <span
                            className={
                              d.status === 'sent'
                                ? 'status-chip status-chip-ok uppercase'
                                : d.status === 'failed'
                                  ? 'status-chip status-chip-danger uppercase'
                                  : 'status-chip status-chip-warn uppercase'
                            }
                          >
                            {d.status}
                          </span>
                        </div>
                        <p className="text-[length:var(--type-label)] text-[var(--text-secondary)] line-clamp-2">
                          {d.subject}
                        </p>
                        <div className="meta text-[length:var(--type-caption)] text-[var(--text-muted)] font-mono-num">
                          {formatDateTime(d.created_at)} · Intentos: {d.attempts}
                        </div>
                        {d.last_error ? (
                          <p className="text-[length:var(--type-caption)] text-[var(--status-danger-fg)] line-clamp-2">
                            {d.last_error}
                          </p>
                        ) : null}
                      </div>
                    </DataCard>
                  ))}
                </DataList>

                <DataTableSurface className="hidden md:block">
                  <div className="overflow-auto">
                    <table className="w-full text-left border-collapse text-[length:var(--type-label)]">
                      <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                        <tr className="border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] uppercase text-[var(--text-muted)]">
                          <th className="py-2 px-3">Fecha</th>
                          <th className="py-2 px-3">Canal</th>
                          <th className="py-2 px-3">Asunto</th>
                          <th className="py-2 px-3">Estado</th>
                          <th className="py-2 px-3">Intentos</th>
                          <th className="py-2 px-3">Error</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {deliveries.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2 px-3 font-mono-num text-[length:var(--type-caption)] text-[var(--text-muted)] whitespace-nowrap">
                              {formatDateTime(d.created_at)}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">{d.channel_name}</td>
                            <td className="py-2 px-3 max-w-xs truncate">{d.subject}</td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              <span
                                className={
                                  d.status === 'sent'
                                    ? 'status-chip status-chip-ok uppercase'
                                    : d.status === 'failed'
                                      ? 'status-chip status-chip-danger uppercase'
                                      : 'status-chip status-chip-warn uppercase'
                                }
                              >
                                {d.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 font-mono-num">{d.attempts}</td>
                            <td className="py-2 px-3 text-[var(--status-danger-fg)] text-[length:var(--type-caption)] max-w-xs truncate">
                              {d.last_error || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </DataTableSurface>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: MAINTENANCE WINDOWS */}
      {subTab === 'shifts' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Aquí se programa quién está de guardia. Pase de turno solo muestra el relevo; no se
                configura en Sistema.
              </p>
              <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Guardia activa:{' '}
                {onDuty.length === 0
                  ? 'nadie en turno ahora'
                  : onDuty.map((o) => `${o.full_name} (${o.shift_label})`).join(' · ')}
              </p>
            </div>
            {isAdmin && (
              <Button variant="primary" size="sm" onClick={() => setShiftModal(true)} className="shrink-0">
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Nuevo turno</span>
              </Button>
            )}
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0">
            {shifts.length === 0 ? (
              emptyCaption('Sin turnos programados.')
            ) : (
              <DataTableSurface>
                {shifts.map((s) => (
                  <DataRow key={s.id}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[length:var(--type-body)] font-semibold">
                          {s.label} · {s.user_name}
                        </div>
                        <div className="meta text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                          {s.recurrence}
                          {s.recurrence === 'once'
                            ? ` · ${formatDateTime(s.start_at)} → ${formatDateTime(s.end_at)}`
                            : ` · ${s.start_time || '?'}–${s.end_time || '?'}`}
                          {s.recurrence === 'weekly' && s.weekday != null ? ` · día ${s.weekday}` : ''}
                          {s.site_scope ? ` · sede ${s.site_scope}` : ''}
                        </div>
                      </div>
                      {isAdmin && (
                        <IconButton
                          label="Eliminar turno"
                          size="sm"
                          className="hover:text-[var(--status-danger-fg)] shrink-0"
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
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </IconButton>
                      )}
                    </div>
                  </DataRow>
                ))}
              </DataTableSurface>
            )}
          </div>
        </div>
      )}

      {subTab === 'maintenance' && canOperate && (
        <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] line-clamp-2">
              Silencia sondas durante la ventana y, si está activado, avisa a los canales al iniciar y al terminar.
            </p>
            <Button variant="primary" size="sm" onClick={() => setMwModal(true)} className="shrink-0">
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Programar ventana</span>
            </Button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain phone-tab-pad md:pb-0">
            {windows.length === 0 ? (
              emptyCaption('Sin ventanas de mantenimiento programadas.')
            ) : (
              <DataTableSurface>
                {windows.map((w) => (
                  <DataRow key={w.id}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[length:var(--type-body)] font-semibold">{w.name}</div>
                        <div className="meta text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                          {formatDateTime(w.start_at)} → {formatDateTime(w.end_at)} · {w.recurrence} ·
                          Alcance: {w.device_id ? 'Equipo específico' : 'Global'}
                          {(w.notify_on_transition ?? 1) === 1 ? ' · notifica canales' : ' · sin aviso'}
                        </div>
                      </div>
                      <IconButton
                        label="Eliminar ventana"
                        size="sm"
                        onClick={() => handleDeleteMw(w.id)}
                        className="hover:text-[var(--status-danger-fg)] shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconButton>
                    </div>
                  </DataRow>
                ))}
              </DataTableSurface>
            )}
          </div>
        </div>
      )}

      <FilterSheet
        open={filtersSheetOpen}
        onClose={() => setFiltersSheetOpen(false)}
        title="Filtros"
        footer={
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => {
                setFilter('active');
                setOwnerFilter('all');
              }}
            >
              Limpiar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="flex-1"
              onClick={() => setFiltersSheetOpen(false)}
            >
              Aplicar
            </Button>
          </div>
        }
      >
        <div>
          <div className="text-[length:var(--type-caption)] font-medium uppercase tracking-wide text-[var(--text-muted)] mb-1.5">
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
              <Button
                key={opt.id}
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setFilter(opt.id)}
                className={`w-full !justify-start ${
                  filter === opt.id
                    ? '!bg-[var(--bg-surface)] shadow-[var(--shadow-subtle)] ring-1 ring-[var(--border-strong)]'
                    : ''
                }`}
              >
                {opt.label}
              </Button>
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
              <Button
                key={opt.id}
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setOwnerFilter(opt.id)}
                className={`w-full !justify-start ${
                  ownerFilter === opt.id
                    ? '!bg-[var(--bg-surface)] shadow-[var(--shadow-subtle)] ring-1 ring-[var(--border-strong)]'
                    : ''
                }`}
              >
                {opt.label}
              </Button>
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
          <Field label="Nombre del canal">
            <TextInput required value={chName} onChange={(e) => setChName(e.target.value)} placeholder="Ej. Grupo TI WhatsApp / Guardia Telegram" />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field label="Tipo">
              <SelectMenu
                label="Tipo"
                className="w-full"
                value={chType}
                disabled={!!editingChannelId}
                onChange={(id) => setChType(id as typeof chType)}
                options={[
                  { id: 'telegram', label: 'Telegram Bot' },
                  { id: 'whatsapp', label: 'WhatsApp (whatsapp-web.js)' },
                  { id: 'webhook', label: 'Webhook (Teams/Slack)' },
                  { id: 'email', label: 'Correo SMTP HTML' },
                ]}
              />
            </Field>
            <Field label="Criticidad mín.">
              <SelectMenu
                label="Criticidad mín."
                className="w-full"
                value={chCrit}
                onChange={(id) => setChCrit(id as Criticality)}
                options={[
                  { id: 'critical', label: 'Crítico' },
                  { id: 'high', label: 'Alto+' },
                  { id: 'warning', label: 'Alerta+' },
                  { id: 'normal', label: 'Todos' },
                ]}
              />
            </Field>
            <Field label="Escalamiento">
              <SelectMenu
                label="Escalamiento"
                className="w-full"
                value={String(chEsc)}
                onChange={(id) => setChEsc(Number(id))}
                options={[
                  { id: '1', label: 'Nivel 1 (Inmediato)' },
                  { id: '2', label: 'Nivel 2 (Tras 10m)' },
                ]}
              />
            </Field>
          </div>

          {chType === 'telegram' && (
            <div className="space-y-3">
              <TextInput required value={botToken} onChange={(e) => setBotToken(e.target.value)} placeholder="Bot Token (123456:ABC...)" className="font-mono-num" aria-label="Bot Token" />
              <TextInput required value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="Chat ID (-1001234567890)" className="font-mono-num" aria-label="Chat ID" />
            </div>
          )}

          {chType === 'whatsapp' && (
            <div className="space-y-3">
              <div className="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                <p>{waSetupBusy ? 'Leyendo el puente de WhatsApp…' : waSetup?.message || 'Preparando el puente local…'}</p>
                <button
                  type="button"
                  onClick={() => void loadWhatsAppSetup()}
                  className="mt-1 text-[var(--text-primary)] underline-offset-2 hover:underline min-h-11 md:min-h-0"
                >
                  Actualizar grupos
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <SelectMenu
                  label="Tipo de destino"
                  className="w-full"
                  value={waDestKind}
                  onChange={(id) => {
                    setWaDestKind(id as 'phone' | 'group');
                    setWaManualDest(id !== 'group');
                    setWaTo('');
                  }}
                  options={[
                    { id: 'group', label: 'Grupo' },
                    { id: 'phone', label: 'Número' },
                  ]}
                />
                {waDestKind === 'group' && !waManualDest && (waSetup?.groups.length ?? 0) > 0 ? (
                  <SelectMenu
                    label="Grupo de WhatsApp"
                    className="sm:col-span-2 w-full"
                    value={waSetup?.groups.some((g) => g.id === waTo) ? waTo : ''}
                    onChange={(id) => {
                      if (id === '__manual__') {
                        setWaManualDest(true);
                        setWaTo('');
                        return;
                      }
                      setWaTo(id);
                      if (!chName.trim()) {
                        const group = waSetup?.groups.find((g) => g.id === id);
                        if (group) setChName(group.name);
                      }
                    }}
                    options={[
                      { id: '', label: 'Elige un grupo' },
                      ...(waSetup?.groups.map((g) => ({ id: g.id, label: g.name })) ?? []),
                      { id: '__manual__', label: 'Escribir ID a mano' },
                    ]}
                  />
                ) : (
                  <TextInput
                    required
                    value={waTo}
                    onChange={(e) => setWaTo(e.target.value)}
                    placeholder={
                      waDestKind === 'group'
                        ? 'ID del grupo, termina en @g.us'
                        : 'Teléfono, ej. 584141234567'
                    }
                    className="sm:col-span-2 font-mono-num"
                    aria-label="Destino WhatsApp"
                  />
                )}
              </div>
              {waDestKind === 'group' && !waTo && (
                <p className="text-xs text-[var(--status-warn-fg)]">Elige el grupo al que se enviarán los avisos.</p>
              )}
              <details className="text-xs text-[var(--text-secondary)]">
                <summary className="cursor-pointer min-h-11 md:min-h-0 flex items-center">Ajustes avanzados del puente</summary>
                <div className="space-y-2 pt-2">
                  <TextInput
                    required
                    value={waApiUrl}
                    onChange={(e) => setWaApiUrl(e.target.value)}
                    placeholder="http://127.0.0.1:3001/message/sendText/monred"
                    className="font-mono-num"
                    aria-label="URL del puente WhatsApp"
                  />
                  <TextInput
                    required={!editingChannelId && !waSetup?.has_local_key}
                    value={waToken}
                    onChange={(e) => setWaToken(e.target.value)}
                    placeholder={
                      waSetup?.has_local_key
                        ? 'Se usa la clave del puente local'
                        : editingChannelId
                          ? 'API Key (dejar •••• para no cambiar)'
                          : 'API Key del puente (.env)'
                    }
                    className="font-mono-num"
                    aria-label="API Key"
                  />
                </div>
              </details>
            </div>
          )}

          {chType === 'webhook' && (
            <TextInput required type="url" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="https://hooks.slack.com/services/..." className="font-mono-num" aria-label="URL del webhook" />
          )}

          {chType === 'email' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <TextInput required value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} placeholder="smtp.office365.com" aria-label="Servidor SMTP" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <TextInput type="number" value={smtpPort} onChange={(e) => setSmtpPort(Number(e.target.value))} placeholder="587" className="font-mono-num" aria-label="Puerto SMTP" />
                <SelectMenu
                  label="Cifrado SMTP"
                  className="w-full"
                  value={smtpTls}
                  onChange={(id) => setSmtpTls(id as typeof smtpTls)}
                  options={[
                    { id: 'starttls', label: 'STARTTLS' },
                    { id: 'tls', label: 'SMTPS (465)' },
                    { id: 'none', label: 'Relay LAN' },
                  ]}
                />
              </div>
              <TextInput value={smtpUser} onChange={(e) => setSmtpUser(e.target.value)} placeholder="Usuario SMTP" aria-label="Usuario SMTP" />
              <TextInput type="password" value={smtpPass} onChange={(e) => setSmtpPass(e.target.value)} placeholder="Contraseña SMTP" aria-label="Contraseña SMTP" />
              <TextInput required type="email" value={emailFrom} onChange={(e) => setEmailFrom(e.target.value)} placeholder="Remitente (From)" aria-label="Remitente (From)" />
              <TextInput required value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="Destinatarios (coma separados)" aria-label="Destinatarios (coma separados)" />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setChannelModal(false);
                resetChannelForm();
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={savingCh}>
              {savingCh ? 'Guardando...' : editingChannelId ? 'Guardar cambios' : 'Guardar canal'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NEW RULE */}
      <Modal open={ruleModal} onClose={() => setRuleModal(false)} title="Nueva regla de enrutamiento" maxWidth="max-w-md">
        <form onSubmit={handleCreateRule} className="space-y-3">
          <TextInput required value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Nombre de la regla" aria-label="Nombre de la regla" />
          <SelectMenu
            label="Canal"
            value={rChannelId || 'none'}
            onChange={(id) => setRChannelId(id === 'none' ? '' : id)}
            options={[
              { id: 'none', label: 'Selecciona canal…' },
              ...channels.map((c) => ({
                id: c.id,
                label: `${c.name} (${c.channel_type})`,
              })),
            ]}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <SelectMenu
              label="Criticidad"
              className="w-full"
              value={rCrit}
              onChange={(id) => setRCrit(id as Criticality)}
              options={[
                { id: 'critical', label: 'Solo Crítico' },
                { id: 'high', label: 'Alto+' },
                { id: 'warning', label: 'Alerta+' },
                { id: 'normal', label: 'Todos' },
              ]}
            />
            <TextInput value={rDeviceType} onChange={(e) => setRDeviceType(e.target.value)} placeholder="Tipo equipo (ej. router)" aria-label="Tipo equipo (ej. router)" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <TextInput value={rSite} onChange={(e) => setRSite(e.target.value)} placeholder="Sede / área (opcional)" aria-label="Sede / área (opcional)" />
            <SelectMenu
              label="Tipo de evento"
              className="w-full"
              value={rIncType || 'none'}
              onChange={(id) => setRIncType(id === 'none' ? '' : id)}
              options={RULE_EVENT_TYPE_OPTIONS}
            />
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Recomendado WhatsApp: fallas operativas (high+) · seguridad (high+) · tickets+mantenimiento (todos).
            Usa renotify vía API/script base; evita reglas que dupliquen los mismos eventos.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setRuleModal(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" size="sm">Guardar</Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NEW MAINTENANCE WINDOW */}
      <Modal open={mwModal} onClose={() => setMwModal(false)} title="Programar ventana de mantenimiento" maxWidth="max-w-md">
        <form onSubmit={handleCreateMw} className="space-y-3">
          <TextInput required value={mwName} onChange={(e) => setMwName(e.target.value)} placeholder="Ej. Actualización Firewall Domingo" aria-label="Nombre de la ventana" />
          <SelectMenu
            label="Alcance"
            value={mwScope}
            onChange={(id) => setMwScope(id as 'global' | 'device')}
            options={[
              { id: 'global', label: 'Toda la red (Global)' },
              { id: 'device', label: 'Un equipo específico' },
            ]}
          />
          {mwScope === 'device' && (
            <SelectMenu
              label="Equipo"
              value={mwDeviceId || 'none'}
              onChange={(id) => setMwDeviceId(id === 'none' ? '' : id)}
              options={[
                { id: 'none', label: 'Selecciona equipo...' },
                ...devices.map((d) => ({
                  id: d.id,
                  label: `${d.display_name} (${d.ip_address})`,
                })),
              ]}
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Inicio">
              <TextInput required type="datetime-local" value={mwStart} onChange={(e) => setMwStart(e.target.value)} />
            </Field>
            <Field label="Fin">
              <TextInput required type="datetime-local" value={mwEnd} onChange={(e) => setMwEnd(e.target.value)} />
            </Field>
          </div>
          <SelectMenu
            label="Recurrencia"
            value={mwRecurrence}
            onChange={(id) => setMwRecurrence(id as 'once' | 'daily' | 'weekly')}
            options={[
              { id: 'once', label: 'Una sola vez' },
              { id: 'daily', label: 'Recurrente diario' },
              { id: 'weekly', label: 'Recurrente semanal' },
            ]}
          />
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={mwNotify} onChange={(e) => setMwNotify(e.target.checked)} />
            Avisar a canales al iniciar y al terminar (WhatsApp/Telegram/email según reglas)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setMwModal(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" size="sm">Programar</Button>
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
            <SelectMenu
              label="Evento"
              className="w-full"
              value={tplEvent}
              onChange={setTplEvent}
              options={ALERT_EVENT_TYPE_OPTIONS}
            />
            <TextInput
              value={tplCategory}
              onChange={(e) => setTplCategory(e.target.value)}
              placeholder="Categoría ticket (opcional, ej. caja)" aria-label="Categoría ticket (opcional, ej. caja)" />
          </div>
          <TextInput
            required
            value={tplSubject}
            onChange={(e) => setTplSubject(e.target.value)}
            placeholder="Asunto / título" aria-label="Asunto / título" />
          <TextTextarea
            required
            value={tplBody}
            onChange={(e) => setTplBody(e.target.value)}
            rows={8}
            className="font-mono-num"
            placeholder="Cuerpo con {{variables}}" aria-label="Cuerpo con {{variables}}"
          />
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={tplEnabled} onChange={(e) => setTplEnabled(e.target.checked)} />
            Plantilla activa
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setTemplateModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={savingTpl}>
              {savingTpl ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={shiftModal} onClose={() => setShiftModal(false)} title="Nuevo turno de guardia" maxWidth="max-w-md">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!shUserId) {
              onToast('Selecciona un operador', 'error');
              return;
            }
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
          <TextInput
            required
            value={shLabel}
            onChange={(e) => setShLabel(e.target.value)}
            placeholder="Etiqueta (ej. NOC mañana)" aria-label="Etiqueta (ej. NOC mañana)" />
          <SelectMenu
            label="Operador"
            value={shUserId || 'none'}
            onChange={(id) => setShUserId(id === 'none' ? '' : id)}
            options={[
              { id: 'none', label: 'Operador…' },
              ...operators.map((op) => ({
                id: op.id,
                label: `${op.full_name} (${op.role})`,
              })),
            ]}
          />
          <SelectMenu
            label="Recurrencia del turno"
            value={shRecurrence}
            onChange={(id) => setShRecurrence(id as typeof shRecurrence)}
            options={[
              { id: 'once', label: 'Una sola vez' },
              { id: 'daily', label: 'Diario' },
              { id: 'weekly', label: 'Semanal' },
            ]}
          />
          {shRecurrence === 'once' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <TextInput
                required
                type="datetime-local"
                value={shStart}
                onChange={(e) => setShStart(e.target.value)} aria-label="Inicio" />
              <TextInput
                required
                type="datetime-local"
                value={shEnd}
                onChange={(e) => setShEnd(e.target.value)} aria-label="Fin" />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <TextInput
                required
                type="time"
                value={shStartTime}
                onChange={(e) => setShStartTime(e.target.value)} aria-label="Hora de inicio" />
              <TextInput
                required
                type="time"
                value={shEndTime}
                onChange={(e) => setShEndTime(e.target.value)} aria-label="Hora de fin" />
            </div>
          )}
          {shRecurrence === 'weekly' && (
            <SelectMenu
              label="Día de la semana"
              value={String(shWeekday)}
              onChange={(id) => setShWeekday(Number(id))}
              options={[
                { id: '0', label: 'Domingo' },
                { id: '1', label: 'Lunes' },
                { id: '2', label: 'Martes' },
                { id: '3', label: 'Miércoles' },
                { id: '4', label: 'Jueves' },
                { id: '5', label: 'Viernes' },
                { id: '6', label: 'Sábado' },
              ]}
            />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setShiftModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Guardar turno
            </Button>
          </div>
        </form>
      </Modal>
    </PageRoot>
  );
}
