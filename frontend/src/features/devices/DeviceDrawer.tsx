import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  ClipboardList,
  Copy,
  Cpu,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { api } from '../../api/client';
import { Button } from '../../components/ui/Button';
import { TextInput, TextTextarea } from '../../components/ui/Field';
import { SelectMenu } from '../../components/ui/SelectMenu';
import type {
  AuditLogEntry,
  DeviceDetailResponse,
  DeviceDto,
  DeviceServiceRow,
  DiagnoseResult,
  RemoteCommandJobRow,
  ServiceRecordDto,
  ServiceType,
} from '../../types';
import { Sparkline } from '../../components/ui/Sparkline';
import { KnowledgeHints } from '../knowledge/KnowledgeHints';
import {
  CriticalityBadge,
  DeviceTypeBadge,
  formatBps,
  formatDateTime,
  formatRelativeTime,
  LatencySparkline,
  MetricProgressBar,
  SlideDrawer,
  StatusBadge,
  UptimeBarStrip,
} from '../../components/ui/Primitives';
import { copyToClipboard } from '../../utils/clipboard';
const SERVICE_TYPE_SHORT: Record<ServiceType, string> = {
  repair: 'Reparación',
  maintenance: 'Mantenimiento',
  inspection: 'Inspección',
  upgrade: 'Actualización',
  other: 'Otro',
};

export function DeviceDrawer({
  deviceId,
  onClose,
  canOperate,
  canRemote,
  onEdit,
  onDeleted,
  onUpdated,
  onToast,
  onOpenServices,
}: {
  deviceId: string | null;
  onClose: () => void;
  canOperate: boolean;
  canRemote?: boolean;
  onEdit: (device: DeviceDto) => void;
  onDeleted: (id: string) => void;
  onUpdated: (device: DeviceDto) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onOpenServices?: (deviceId: string) => void;
}) {
  const [detail, setDetail] = useState<DeviceDetailResponse | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [serviceRows, setServiceRows] = useState<ServiceRecordDto[]>([]);
  const [svcFormOpen, setSvcFormOpen] = useState(false);
  const [svcTitle, setSvcTitle] = useState('');
  const [recordType, setRecordType] = useState<ServiceType>('maintenance');
  const [svcDesc, setSvcDesc] = useState('');
  const [svcSchedule, setSvcSchedule] = useState(false);
  const [svcScheduledAt, setSvcScheduledAt] = useState('');
  const [svcSaving, setSvcSaving] = useState(false);
  const [svcUploadId, setSvcUploadId] = useState<string | null>(null);

  function toLocalInputValue(iso?: string | null): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const [loading, setLoading] = useState(false);
  const [remoteReason, setRemoteReason] = useState('');
  const [lastCli, setLastCli] = useState<string | null>(null);
  const [copiedCli, setCopiedCli] = useState(false);
  const [checking, setChecking] = useState(false);
  const [diagTool, setDiagTool] = useState<'ping' | 'traceroute' | null>(null);
  const [diag, setDiag] = useState<DiagnoseResult | null>(null);

  // Add service inline form
  const [showAddSvc, setShowAddSvc] = useState(false);
  const [svcName, setSvcName] = useState('');
  const [svcType, setSvcType] = useState<DeviceServiceRow['service_type']>('https');
  const [svcTarget, setSvcTarget] = useState('');

  // Agent token generated
  const [agentCmd, setAgentCmd] = useState<string | null>(null);
  const [agentToken, setAgentToken] = useState<string | null>(null);
  const [agentServerUrl, setAgentServerUrl] = useState<string | null>(null);
  const [agentCopying, setAgentCopying] = useState(false);
  const [remoteJobs, setRemoteJobs] = useState<RemoteCommandJobRow[]>([]);
  const [cmdKey, setCmdKey] = useState('system_info');
  const [cmdService, setCmdService] = useState('');
  const [cmdReason, setCmdReason] = useState('');
  const [cmdBusy, setCmdBusy] = useState(false);

  async function load(id: string) {
    setLoading(true);
    try {
      const [det, audit, services] = await Promise.all([
        api.getDeviceDetail(id),
        api.listAuditLogs({ entity_type: 'device', entity_id: id, limit: 15 }),
        api.listServiceRecords({ device_id: id, limit: 12 }),
      ]);
      setDetail(det);
      setLogs(audit);
      setServiceRows(services);
      if (canOperate && det.device.has_agent_token) {
        api.listRemoteCommands(id).then(setRemoteJobs).catch(() => setRemoteJobs([]));
      } else {
        setRemoteJobs([]);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando ficha', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (deviceId) {
      setLastCli(null);
      setRemoteReason('');
      setAgentCmd(null);
      setAgentToken(null);
      setShowAddSvc(false);
      api
        .getAgentRuntime()
        .then((runtime) => setAgentServerUrl(runtime.server_url))
        .catch(() => setAgentServerUrl(null));
      setDiag(null);
      load(deviceId);
    } else {
      setDetail(null);
    }
  }, [deviceId]);

  const dev = detail?.device;

  async function handleDiagnose(tool: 'ping' | 'traceroute') {
    if (!deviceId) return;
    setDiagTool(tool);
    setDiag(null);
    try {
      setDiag(await api.diagnoseDevice(deviceId, tool));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'El diagnóstico no se pudo ejecutar', 'error');
    } finally {
      setDiagTool(null);
    }
  }

  async function handlePingNow() {
    if (!dev) return;
    setChecking(true);
    try {
      await api.checkDeviceNow(dev.id);
      onToast(`Sonda enviada a ${dev.display_name}`, 'info');
      setTimeout(() => load(dev.id), 1800);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error al sondear', 'error');
    } finally {
      setChecking(false);
    }
  }

  async function handleAddService(e: React.FormEvent) {
    e.preventDefault();
    if (!dev) return;
    try {
      await api.createDeviceService(dev.id, {
        name: svcName.trim(),
        service_type: svcType,
        target: svcTarget.trim() || dev.ip_address,
      });
      onToast('Servicio agregado al monitoreo', 'success');
      setShowAddSvc(false);
      setSvcName('');
      setSvcTarget('');
      load(dev.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error agregando servicio', 'error');
    }
  }

  async function handleDeleteService(serviceId: string) {
    if (!dev) return;
    try {
      await api.deleteDeviceService(dev.id, serviceId);
      onToast('Servicio eliminado', 'info');
      load(dev.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando servicio', 'error');
    }
  }

  async function handleGenerateAgentToken() {
    if (!dev) return;
    try {
      const res = await api.generateAgentToken(dev.id);
      setAgentToken(res.agent_token);
      setAgentCmd(
        res.install_cmd_windows ||
          `mon-red-agent.exe --server ${res.server_url || window.location.origin} --token ${res.agent_token}`
      );
      if (res.server_url) setAgentServerUrl(res.server_url);
      onToast('Comando listo. Cópialo y pégalo en PowerShell.', 'success');
      load(dev.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error generando token', 'error');
    }
  }

  async function handleCopyAgentCmd() {
    if (!agentCmd) return;
    setAgentCopying(true);
    try {
      let command = agentCmd;
      if (agentToken) {
        const fresh = await api.buildAgentCommand(agentToken, dev?.agent_interval_sec ?? 30);
        command = fresh.command;
        setAgentCmd(command);
        setAgentServerUrl(fresh.server_url);
      }
      const ok = await copyToClipboard(command);
      onToast(ok ? 'Comando copiado. Pégalo en PowerShell.' : 'No se pudo copiar el comando', ok ? 'success' : 'error');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo actualizar el comando', 'error');
    } finally {
      setAgentCopying(false);
    }
  }

  async function handleRemoteLaunch(tool: string) {
    if (!dev) return;
    try {
      const res = await api.launchRemote(dev.id, tool, remoteReason || undefined);
      setLastCli(res.cli_command ?? null);
      if (res.launch_uri) {
        window.location.href = res.launch_uri;
      } else if (res.download_url) {
        const a = document.createElement('a');
        a.href = res.download_url;
        a.download = `${dev.hostname}.rdp`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      onToast(`Conexión ${res.target_label} iniciada y auditada`, 'success');
      load(dev.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error al iniciar conexión remota', 'error');
    }
  }

  async function handleToggleMaintenance() {
    if (!dev) return;
    const entering = dev.status !== 'maintenance';
    try {
      const updated = await api.updateDevice(dev.id, {
        asset_tag: dev.asset_tag,
        hostname: dev.hostname,
        display_name: dev.display_name,
        device_type: dev.device_type,
        ip_address: dev.ip_address,
        mac_address: dev.mac_address,
        vendor: dev.vendor,
        os_info: dev.os_info,
        department: dev.department,
        site_name: dev.site_name,
        location: dev.location,
        assigned_user: dev.assigned_user,
        criticality: dev.criticality,
        parent_device_id: dev.parent_device_id,
        check_method: dev.check_method,
        tcp_ports: dev.tcp_ports,
        expected_ports: dev.expected_ports,
        check_interval_sec: dev.check_interval_sec,
        agent_interval_sec: dev.agent_interval_sec,
        fail_threshold: dev.fail_threshold,
        degraded_latency_ms: dev.degraded_latency_ms,
        packet_loss_threshold_pct: dev.packet_loss_threshold_pct,
        snmp_enabled: dev.snmp_enabled,
        snmp_profile_id: dev.snmp_profile_id,
        notes: dev.notes,
        maintenance_mode: entering,
      });
      onUpdated(updated);
      onToast(
        entering ? 'Equipo puesto en modo mantenimiento' : 'Monitoreo reanudado',
        'success'
      );
      load(dev.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error actualizando modo', 'error');
    }
  }

  async function handleDelete() {
    if (!dev) return;
    if (!window.confirm(`¿Eliminar permanentemente '${dev.display_name}' (${dev.ip_address})?`)) {
      return;
    }
    try {
      await api.deleteDevice(dev.id);
      onToast('Equipo eliminado del inventario', 'info');
      onDeleted(dev.id);
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando equipo', 'error');
    }
  }

  function copyCli() {
    if (!lastCli) return;
    navigator.clipboard.writeText(lastCli);
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 1800);
  }

  const ra = dev?.remote_access;
  const hasAnyRemote =
    Boolean(ra?.teamviewer_id) ||
    Boolean(ra?.anydesk_id) ||
    Boolean(ra?.rustdesk_id) ||
    Boolean(ra?.rdp_enabled) ||
    Boolean(ra?.ssh_enabled);

  const latestMetric = detail?.latest_metric;

  return (
    <SlideDrawer
      open={Boolean(deviceId)}
      onClose={onClose}
      title={dev?.display_name ?? 'Cargando...'}
      subtitle={dev ? `${dev.ip_address} · ${dev.hostname}` : undefined}
    >
      {loading && !dev ? (
        <div className="py-16 text-center text-xs text-[var(--text-muted)]">
          Cargando telemetría del equipo...
        </div>
      ) : dev ? (
        <div className="space-y-6">
          {/* Status & Quick Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <StatusBadge status={dev.status} pulse />
              <CriticalityBadge criticality={dev.criticality} />
              <DeviceTypeBadge type={dev.device_type} />
            </div>
            {canOperate && (
              <div className="grid grid-cols-2 md:flex md:flex-wrap md:items-center gap-2 w-full md:w-auto">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={handlePingNow}
                  disabled={checking}
                  title="Ejecutar ping / servicios / SNMP ahora"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                  Sondear
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => handleDiagnose('ping')}
                  disabled={diagTool !== null}
                >
                  {diagTool === 'ping' ? 'Ping…' : 'Ping'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => handleDiagnose('traceroute')}
                  disabled={diagTool !== null}
                >
                  {diagTool === 'traceroute' ? 'Ruta…' : 'Ruta'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="md:w-7 md:px-0"
                  onClick={handleToggleMaintenance}
                  title={
                    dev.status === 'maintenance'
                      ? 'Reanudar monitoreo'
                      : 'Pausar en modo mantenimiento'
                  }
                >
                  {dev.status === 'maintenance' ? (
                    <PlayCircle className="w-3.5 h-3.5 text-[var(--status-ok-fg)]" />
                  ) : (
                    <PauseCircle className="w-3.5 h-3.5" />
                  )}
                  <span className="md:hidden">
                    {dev.status === 'maintenance' ? 'Reanudar' : 'Pausar'}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="md:w-7 md:px-0"
                  onClick={() => onEdit(dev)}
                  title="Editar ficha"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span className="md:hidden">Editar</span>
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="md"
                  className="md:w-7 md:px-0"
                  onClick={handleDelete}
                  title="Eliminar equipo"
                  aria-label="Eliminar equipo"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="md:hidden">Eliminar</span>
                </Button>
              </div>
            )}
          </div>

          {diag && (
            <pre className="text-xs font-mono-num whitespace-pre-wrap break-all p-3 rounded-[var(--radius-panel)] surface-card max-h-48 overflow-auto">
              {diag.timed_out ? 'Tiempo agotado\n' : ''}
              {diag.output}
            </pre>
          )}

          {/* Live Metrics — 1 col on phone */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <MetricMini
              label="Latencia / Jitter"
              value={dev.last_latency_ms != null ? `${dev.last_latency_ms.toFixed(1)} ms` : '—'}
              sub={
                dev.last_jitter_ms != null
                  ? `jitter ${dev.last_jitter_ms.toFixed(1)} ms`
                  : dev.last_method_used ?? 'sin sonda'
              }
            />
            <MetricMini
              label="Pérdida / Uptime"
              value={
                dev.last_packet_loss_pct != null
                  ? `${dev.last_packet_loss_pct.toFixed(0)}% loss`
                  : dev.uptime_24h_pct != null
                  ? `${dev.uptime_24h_pct.toFixed(1)}%`
                  : '—'
              }
              sub={
                dev.uptime_24h_pct != null
                  ? `uptime 24h: ${dev.uptime_24h_pct.toFixed(1)}%`
                  : `cada ${dev.check_interval_sec}s`
              }
            />
            <MetricMini
              label="Última vez activo"
              value={formatRelativeTime(dev.last_seen_at)}
              sub={dev.consecutive_failures > 0 ? `${dev.consecutive_failures} fallos` : 'estable'}
            />
          </div>

          {/* Monitored Services (TCP / HTTP / HTTPS-TLS / DNS) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                Servicios y Certificados SSL ({detail?.services?.length ?? 0})
              </h3>
              {canOperate && (
                <button
                  onClick={() => setShowAddSvc((v) => !v)}
                  className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Agregar servicio
                </button>
              )}
            </div>

            {showAddSvc && (
              <form onSubmit={handleAddService} className="p-3 rounded-[var(--radius-panel)] bg-[var(--bg-subtle)] space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <TextInput
                    required
                    value={svcName}
                    onChange={(e) => setSvcName(e.target.value)}
                    placeholder="Nombre (ej. Portal Web HTTPS)" aria-label="Nombre (ej. Portal Web HTTPS)" />
                  <SelectMenu
                    label="Tipo de servicio"
                    className="w-full"
                    value={svcType}
                    onChange={(id) => setSvcType(id as DeviceServiceRow['service_type'])}
                    options={[
                      { id: 'https', label: 'HTTPS + SSL' },
                      { id: 'http', label: 'HTTP' },
                      { id: 'tls', label: 'Certificado TLS/SSL' },
                      { id: 'tcp', label: 'Puerto TCP' },
                      { id: 'dns', label: 'Servidor DNS' },
                      { id: 'rtsp', label: 'RTSP (cámaras / DVR)' },
                    ]}
                  />
                </div>
                <TextInput
                  value={svcTarget}
                  onChange={(e) => setSvcTarget(e.target.value)}
                  placeholder={
                    svcType === 'https'
                      ? 'https://mi-sistema.local'
                      : svcType === 'tcp'
                      ? '443 (puerto TCP)'
                      : svcType === 'dns'
                      ? 'empresa.local'
                      : svcType === 'rtsp'
                      ? '554 o rtsp://host/stream'
                      : dev.ip_address
                  }
                  className="font-mono-num" aria-label="Destino del servicio"
                />
                <div className="flex justify-end gap-1.5">
                  <Button type="button" variant="secondary" size="sm" onClick={() => setShowAddSvc(false)}>
                    Cancelar
                  </Button>
                  <Button type="submit" variant="primary" size="sm">
                    Guardar
                  </Button>
                </div>
              </form>
            )}

            {(detail?.services?.length ?? 0) > 0 && (
              <div className="rounded-[var(--radius-panel)] surface-card divide-y divide-[var(--border-hairline)] text-xs">
                {detail!.services.map((s) => (
                  <div key={s.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            s.status === 'online'
                              ? 'bg-[var(--status-ok-fg)]'
                              : s.status === 'offline'
                              ? 'bg-[var(--status-danger-fg)]'
                              : s.status === 'degraded'
                              ? 'bg-[var(--status-warn-fg)]'
                              : 'bg-[var(--text-muted)]'
                          }`}
                        />
                        <span className="font-medium truncate">{s.name}</span>
                        <span className="text-xs uppercase font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                          {s.service_type}
                        </span>
                      </div>
                      <div className="text-xs font-mono-num text-[var(--text-muted)] truncate mt-0.5">
                        {s.target}
                        {s.last_latency_ms != null ? ` · ${s.last_latency_ms.toFixed(0)}ms` : ''}
                        {s.ssl_days_remaining != null && (
                          <span
                            className={`ml-1.5 ${
                              s.ssl_days_remaining <= 15
                                ? 'text-[var(--status-danger-fg)] font-semibold'
                                : 'text-[var(--status-ok-fg)]'
                            }`}
                          >
                            · SSL {s.ssl_days_remaining}d
                          </span>
                        )}
                      </div>
                    </div>
                    {canOperate && (
                      <button
                        onClick={() => handleDeleteService(s.id)}
                        className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--status-danger-fg)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Deep Telemetry (SNMP / Agent) */}
          <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    Telemetría Interna (SNMP / Agente)
                  </h3>
                  <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                    Agente cada {dev.agent_interval_sec ?? 30}s
                    {agentServerUrl ? ` · servidor ${agentServerUrl}` : ''}
                    {' · '}umbrales CPU/RAM en Ajustes → Umbrales
                  </p>
                </div>
                {canOperate && (
                  <button
                    onClick={handleGenerateAgentToken}
                    className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1 cursor-pointer shrink-0 min-h-[44px]"
                  >
                    <KeyRound className="w-3 h-3" />
                    {dev.has_agent_token ? 'Rotar token agente' : 'Generar token agente'}
                  </button>
                )}
              </div>

              {agentCmd && (
                <div className="p-3 rounded-[var(--radius-panel)] bg-violet-500/10 border border-violet-500/30 space-y-1.5 text-xs">
                  <div className="font-semibold text-violet-600 dark:text-violet-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Comando listo para PowerShell
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Ya incluye la carpeta del agente, la IP actual de este servidor y el token. Cópialo y pégalo en PowerShell. Si la IP del servidor cambia, vuelve a copiar: el comando se actualiza.
                  </p>
                  <code className="block p-2 rounded bg-[var(--bg-surface)] font-mono-num text-xs break-all select-all">
                    {agentCmd}
                  </code>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={agentCopying}
                    onClick={() => void handleCopyAgentCmd()}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {agentCopying ? 'Actualizando…' : 'Copiar comando'}
                  </Button>
                </div>
              )}

              {latestMetric && (
                <div className="p-3 rounded-[var(--radius-panel)] surface-card space-y-2.5">
                  {latestMetric.cpu_pct != null && (
                    <MetricProgressBar label="CPU" value={latestMetric.cpu_pct} />
                  )}
                  {latestMetric.mem_pct != null && (
                    <MetricProgressBar label="Memoria RAM" value={latestMetric.mem_pct} />
                  )}
                  {latestMetric.disk_max_pct != null && (
                    <MetricProgressBar label="Disco (máximo)" value={latestMetric.disk_max_pct} />
                  )}
                  {latestMetric.toner_pct != null && (
                    <MetricProgressBar label="Nivel de Tóner" value={latestMetric.toner_pct} invert />
                  )}
                  {latestMetric.battery_pct != null && (
                    <MetricProgressBar label="Batería UPS" value={latestMetric.battery_pct} invert />
                  )}
                  {latestMetric.temp_c != null && (
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--text-secondary)]">Temperatura</span>
                      <span className="font-mono-num font-medium">
                        {latestMetric.temp_c.toFixed(1)} °C
                      </span>
                    </div>
                  )}
                  {latestMetric.power_status && (
                    <div className="flex justify-between text-xs">
                      <span className="text-[var(--text-secondary)]">Estado Eléctrico UPS</span>
                      <span className="font-mono-num font-medium uppercase">
                        {latestMetric.power_status}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="p-3 rounded-[var(--radius-panel)] surface-card space-y-3">
                <Sparkline
                  label="CPU"
                  unit="%"
                  tone="info"
                  empty="Sin serie de CPU. Llega con el agente o SNMP."
                  points={(detail?.metrics_history ?? []).map((m) => m.cpu_pct)}
                />
                <Sparkline
                  label="Memoria"
                  unit="%"
                  tone="neutral"
                  empty="Sin serie de memoria. Llega con el agente o SNMP."
                  points={(detail?.metrics_history ?? []).map((m) => m.mem_pct)}
                />
                <Sparkline
                  label="Disco"
                  unit="%"
                  tone="warn"
                  empty="Sin serie de disco. Llega con el agente o SNMP."
                  points={(detail?.metrics_history ?? []).map((m) => m.disk_max_pct)}
                />
              </div>

              {(detail?.interfaces?.length ?? 0) > 0 && (
                <div className="rounded-[var(--radius-panel)] surface-card overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
                    Interfaces SNMP ({detail!.interfaces.length})
                  </div>
                  <div className="divide-y divide-[var(--border-hairline)] text-xs max-h-48 overflow-y-auto">
                    {detail!.interfaces.map((iface) => (
                      <div key={iface.if_index} className="px-3.5 py-2 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              iface.oper_status === 'up'
                                ? 'bg-[var(--status-ok-fg)]'
                                : 'bg-[var(--status-danger-fg)]'
                            }`}
                          />
                          <span className="font-mono-num truncate">{iface.name}</span>
                        </div>
                        <div className="font-mono-num text-xs text-[var(--text-secondary)] shrink-0">
                          ↓ {formatBps(iface.in_bps)} · ↑ {formatBps(iface.out_bps)}
                          {iface.in_errors + iface.out_errors > 0 && (
                            <span className="ml-1.5 text-[var(--status-danger-fg)]">
                              err:{iface.in_errors + iface.out_errors}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

          {/* Remote Access Hub */}
          <div className="p-3 rounded-[var(--radius-panel)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <h3 className="text-xs font-semibold">Conexión Remota Auditada</h3>
              </div>
              <span className="text-xs text-[var(--text-muted)]">
                Queda registrada en bitácora
              </span>
            </div>

            {(canRemote ?? canOperate) && hasAnyRemote && (
              <TextInput
                value={remoteReason}
                onChange={(e) => setRemoteReason(e.target.value)}
                placeholder="Motivo / ticket opcional (ej. Revisión de servicio ERP)" aria-label="Motivo / ticket opcional (ej. Revisión de servicio ERP)" />
            )}

            {hasAnyRemote ? (
              <div className="flex flex-wrap gap-2">
                {ra?.teamviewer_id && (
                  <RemoteButton
                    label={`TeamViewer (${ra.teamviewer_id})`}
                    disabled={!(canRemote ?? canOperate)}
                    onClick={() => handleRemoteLaunch('teamviewer')}
                    icon={<ExternalLink className="w-3 h-3" />}
                  />
                )}
                {ra?.anydesk_id && (
                  <RemoteButton
                    label={`AnyDesk (${ra.anydesk_id})`}
                    disabled={!(canRemote ?? canOperate)}
                    onClick={() => handleRemoteLaunch('anydesk')}
                    icon={<ExternalLink className="w-3 h-3" />}
                  />
                )}
                {ra?.rustdesk_id && (
                  <RemoteButton
                    label={`RustDesk (${ra.rustdesk_id})`}
                    disabled={!(canRemote ?? canOperate)}
                    onClick={() => handleRemoteLaunch('rustdesk')}
                    icon={<ExternalLink className="w-3 h-3" />}
                  />
                )}
                {ra?.rdp_enabled && (
                  <RemoteButton
                    label={`Descargar .RDP (:${ra.rdp_port})`}
                    disabled={!(canRemote ?? canOperate)}
                    onClick={() => handleRemoteLaunch('rdp')}
                    icon={<Download className="w-3 h-3" />}
                  />
                )}
                {ra?.ssh_enabled && (
                  <RemoteButton
                    label={`SSH (:${ra.ssh_port})`}
                    disabled={!(canRemote ?? canOperate)}
                    onClick={() => handleRemoteLaunch('ssh')}
                    icon={<Terminal className="w-3 h-3" />}
                  />
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                No hay herramientas de conexión remota configuradas. Edita el equipo para añadir TeamViewer, AnyDesk, RustDesk, RDP o SSH.
              </p>
            )}

            {lastCli && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                <code className="text-xs font-mono-num truncate text-[var(--text-secondary)]">
                  {lastCli}
                </code>
                <button
                  onClick={copyCli}
                  className="text-xs inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0 cursor-pointer"
                >
                  {copiedCli ? (
                    <Check className="w-3 h-3 text-[var(--status-ok-fg)]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copiedCli ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            )}
          </div>

          {/* Latency Chart */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold">Latencia reciente</h3>
            <div className="p-3 rounded-[var(--radius-panel)] surface-card">
              <LatencySparkline samples={detail?.recent_checks ?? []} />
            </div>
          </div>

          {/* 30-day Uptime */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold">Historial diario (últimos 30 días)</h3>
            <div className="p-3 rounded-[var(--radius-panel)] surface-card">
              <UptimeBarStrip stats={detail?.daily_stats ?? []} />
            </div>
          </div>

          {/* Service records / evidence timeline */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold flex items-center gap-1.5">
                <ClipboardList className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                Servicios y evidencias
              </h3>
              <div className="flex items-center gap-1">
                {onOpenServices && (
                  <button
                    type="button"
                    onClick={() => onOpenServices(dev.id)}
                    className="text-xs text-[var(--accent-fg)] hover:underline cursor-pointer"
                  >
                    Ver todos
                  </button>
                )}
                {canOperate && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSvcFormOpen((v) => !v);
                      setSvcTitle('');
                      setSvcDesc('');
                      setRecordType('maintenance');
                      setSvcSchedule(false);
                      setSvcScheduledAt('');
                    }}
                  >
                    <Plus className="w-3 h-3" />
                    Nuevo
                  </Button>
                )}
              </div>
            </div>

            {svcFormOpen && canOperate && (
              <form
                className="p-3 rounded-[var(--radius-panel)] surface-card space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (svcSchedule && !svcScheduledAt.trim()) {
                    onToast('Indica fecha/hora de la cita', 'error');
                    return;
                  }
                  setSvcSaving(true);
                  try {
                    const scheduledIso = svcSchedule
                      ? new Date(svcScheduledAt).toISOString()
                      : undefined;
                    const created = await api.createServiceRecord({
                      device_id: dev.id,
                      title: svcTitle.trim(),
                      description: svcDesc.trim() || undefined,
                      service_type: recordType,
                      status: svcSchedule ? 'scheduled' : 'open',
                      scheduled_at: scheduledIso,
                    });
                    onToast(svcSchedule ? 'Servicio programado' : 'Servicio registrado', 'success');
                    setSvcFormOpen(false);
                    setSvcUploadId(created.id);
                    const refreshed = await api.listServiceRecords({
                      device_id: dev.id,
                      limit: 12,
                    });
                    setServiceRows(refreshed);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Error creando servicio', 'error');
                  } finally {
                    setSvcSaving(false);
                  }
                }}
              >
                <TextInput
                  required
                  value={svcTitle}
                  onChange={(e) => setSvcTitle(e.target.value)}
                  placeholder="Título del servicio" aria-label="Título del servicio" />
                <SelectMenu
                  label="Tipo de registro"
                  className="w-full"
                  value={recordType}
                  onChange={(id) => setRecordType(id as ServiceType)}
                  options={(Object.keys(SERVICE_TYPE_SHORT) as ServiceType[]).map((t) => ({
                    id: t,
                    label: SERVICE_TYPE_SHORT[t],
                  }))}
                />
                <TextTextarea
                  value={svcDesc}
                  onChange={(e) => setSvcDesc(e.target.value)}
                  rows={2}
                  placeholder="Descripción (opcional)" aria-label="Descripción (opcional)" />
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={svcSchedule}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setSvcSchedule(on);
                      if (on && !svcScheduledAt) {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        d.setHours(9, 0, 0, 0);
                        setSvcScheduledAt(toLocalInputValue(d.toISOString()));
                      }
                    }}
                  />
                  Programar para una fecha
                </label>
                {svcSchedule && (
                  <TextInput
                    type="datetime-local"
                    required
                    value={svcScheduledAt}
                    onChange={(e) => setSvcScheduledAt(e.target.value)} aria-label="Fecha y hora" />
                )}
                <Button type="submit" variant="primary" size="sm" disabled={svcSaving}>
                  {svcSaving ? 'Guardando…' : svcSchedule ? 'Programar servicio' : 'Registrar servicio'}
                </Button>
              </form>
            )}

            {serviceRows.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Sin intervenciones documentadas para este equipo.
              </p>
            ) : (
              <div className="relative pl-3 space-y-0">
                <div className="absolute left-[5px] top-2 bottom-2 w-px bg-[var(--border-hairline)]" />
                {serviceRows.map((s) => (
                  <div key={s.id} className="relative pl-4 pb-3 last:pb-0">
                    <div className="absolute left-0 top-1.5 w-2.5 h-2.5 rounded-full bg-[var(--bg-surface)] border-2 border-[var(--accent)]" />
                    <div className="rounded-[var(--radius-panel)] surface-card p-2.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{s.title}</div>
                          <div className="text-xs text-[var(--text-muted)]">
                            {SERVICE_TYPE_SHORT[s.service_type] ?? s.service_type}
                            {s.status === 'scheduled' ? ' · Programado' : ''} ·{' '}
                            {formatDateTime(
                              s.status === 'scheduled' && s.scheduled_at
                                ? s.scheduled_at
                                : s.performed_at
                            )}
                          </div>
                        </div>
                        <span className="text-xs text-[var(--text-muted)] inline-flex items-center gap-0.5 shrink-0">
                          <Camera className="w-3 h-3" />
                          {s.media_count}
                        </span>
                      </div>
                      {s.performed_by_name ? (
                        <div className="text-xs text-[var(--text-secondary)]">
                          {s.performed_by_name}
                        </div>
                      ) : null}
                      {canOperate && (
                        <div className="flex items-center gap-2 pt-0.5">
                          <label className="text-xs text-[var(--accent-fg)] hover:underline cursor-pointer">
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                try {
                                  await api.uploadServiceMedia(s.id, file, { kind: 'during' });
                                  onToast('Evidencia adjuntada', 'success');
                                  const refreshed = await api.listServiceRecords({
                                    device_id: dev.id,
                                    limit: 12,
                                  });
                                  setServiceRows(refreshed);
                                } catch (err) {
                                  onToast(
                                    err instanceof Error ? err.message : 'Error subiendo',
                                    'error'
                                  );
                                }
                              }}
                            />
                            Adjuntar foto
                          </label>
                          {svcUploadId === s.id && (
                            <span className="text-xs text-[var(--status-ok-fg)]">
                              Listo para evidencias
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <KnowledgeHints deviceId={dev.id} deviceType={dev.device_type} />

          {canOperate && !!dev.has_agent_token && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold">Comandos remotos (agente)</h3>
              <form
                className="p-3 rounded-[var(--radius-panel)] surface-card space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCmdBusy(true);
                  try {
                    await api.createRemoteCommand(dev.id, {
                      command_key: cmdKey,
                      reason: cmdReason.trim(),
                      args:
                        cmdKey === 'service_restart'
                          ? { name: cmdService.trim() }
                          : undefined,
                    });
                    onToast('Comando encolado; el agente lo tomará en el próximo ciclo', 'success');
                    setCmdReason('');
                    const jobs = await api.listRemoteCommands(dev.id);
                    setRemoteJobs(jobs);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Error encolando comando', 'error');
                  } finally {
                    setCmdBusy(false);
                  }
                }}
              >
                <SelectMenu
                  label="Comando"
                  className="w-full"
                  value={cmdKey}
                  onChange={setCmdKey}
                  options={[
                    { id: 'system_info', label: 'system_info' },
                    { id: 'flush_dns', label: 'flush_dns' },
                    { id: 'service_restart', label: 'service_restart' },
                  ]}
                />
                {cmdKey === 'service_restart' && (
                  <TextInput
                    required
                    value={cmdService}
                    onChange={(e) => setCmdService(e.target.value)}
                    placeholder="Nombre del servicio (ej. Spooler)"
                    className="font-mono-num" aria-label="Nombre del servicio (ej. Spooler)"
                  />
                )}
                <TextInput
                  required
                  minLength={3}
                  value={cmdReason}
                  onChange={(e) => setCmdReason(e.target.value)}
                  placeholder="Motivo (auditoría)" aria-label="Motivo (auditoría)" />
                <Button type="submit" variant="primary" size="sm" disabled={cmdBusy}>
                  {cmdBusy ? 'Encolando…' : 'Encolar comando'}
                </Button>
              </form>
              {remoteJobs.length > 0 && (
                <div className="rounded-[var(--radius-panel)] surface-card divide-y divide-[var(--border-hairline)] max-h-40 overflow-auto text-xs">
                  {remoteJobs.slice(0, 8).map((j) => (
                    <div key={j.id} className="px-3 py-2">
                      <div className="font-mono-num">
                        {j.command_key} · {j.status}
                        {j.exit_code != null ? ` · exit ${j.exit_code}` : ''}
                      </div>
                      <div className="text-[var(--text-muted)] truncate">{j.reason}</div>
                      {j.stdout_text && (
                        <pre className="mt-1 whitespace-pre-wrap break-all text-xs text-[var(--text-secondary)] max-h-16 overflow-auto">
                          {j.stdout_text}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Asset Metadata */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold">Ficha Técnica y Auditoría</h3>
            <div className="rounded-[var(--radius-panel)] surface-card divide-y divide-[var(--border-hairline)] text-xs">
              <MetaRow label="Código de activo" value={dev.asset_tag} mono />
              <MetaRow label="Dirección IP" value={dev.ip_address} mono />
              <MetaRow label="MAC" value={dev.mac_address} mono />
              <MetaRow label="Fabricante" value={dev.vendor} />
              <MetaRow label="Sistema Operativo" value={dev.os_info} />
              <MetaRow label="Sede / Sucursal" value={dev.site_name} />
              <MetaRow label="Departamento" value={dev.department} />
              <MetaRow label="Ubicación" value={dev.location} />
              <MetaRow label="Responsable" value={dev.assigned_user} />
              <MetaRow
                label="Puertos monitoreados"
                value={dev.tcp_ports.length ? dev.tcp_ports.join(', ') : 'Solo ICMP'}
                mono
              />
              {dev.expected_ports?.length ? (
                <MetaRow
                  label="Puertos autorizados"
                  value={dev.expected_ports.join(', ')}
                  mono
                />
              ) : null}
              {dev.notes && <MetaRow label="Notas" value={dev.notes} />}
            </div>
          </div>

          {/* Device Audit History */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold">Actividad reciente del equipo</h3>
            {logs.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">Sin eventos registrados.</p>
            ) : (
              <div className="space-y-2">
                {logs.map((l) => (
                  <div
                    key={l.id}
                    className="p-3 rounded-[var(--radius-panel)] surface-card text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{l.actor_username}</span>
                      <span className="text-xs font-mono-num text-[var(--text-muted)]">
                        {formatDateTime(l.created_at)}
                      </span>
                    </div>
                    <p className="text-[var(--text-secondary)]">{l.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </SlideDrawer>
  );
}

function MetricMini({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="p-3 rounded-[var(--radius-panel)] surface-card">
      <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
      <div className="text-base font-semibold font-mono-num mt-1">{value}</div>
      <div className="text-xs text-[var(--text-muted)] line-clamp-2 mt-0.5">{sub}</div>
    </div>
  );
}

function RemoteButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button type="button" variant="primary" size="sm" disabled={disabled} onClick={onClick}>
      {icon}
      <span>{label}</span>
    </Button>
  );
}

function MetaRow({
  label,
  value,
  mono,
}: {
  label: string;
  value?: string | null;
  mono?: boolean;
}) {
  return (
    <div className="px-3.5 py-2.5 flex items-center justify-between gap-4">
      <span className="text-[var(--text-muted)] shrink-0">{label}</span>
      <span className={`text-right truncate ${mono ? 'font-mono-num' : ''}`}>
        {value || '—'}
      </span>
    </div>
  );
}
