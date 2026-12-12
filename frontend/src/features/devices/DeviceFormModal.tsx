import React, { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type {
  CheckMethod,
  Criticality,
  DeviceDto,
  DeviceType,
  SnmpProfileRow,
  UpsertDevicePayload,
  DeviceTemplate,
} from '../../types';
import { DEVICE_TYPE_META, Modal } from '../../components/ui/Primitives';

export interface DeviceFormPrefill {
  ip_address?: string;
  hostname?: string;
  display_name?: string;
  mac_address?: string;
  vendor?: string;
  device_type?: DeviceType;
  tcp_ports?: number[];
}

export function DeviceFormModal({
  open,
  onClose,
  editingDevice,
  prefill,
  allDevices = [],
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editingDevice?: DeviceDto | null;
  prefill?: DeviceFormPrefill | null;
  allDevices?: DeviceDto[];
  onSaved: (device: DeviceDto) => void;
}) {
  const [displayName, setDisplayName] = useState('');
  const [hostname, setHostname] = useState('');
  const [assetTag, setAssetTag] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType>('workstation');
  const [ipAddress, setIpAddress] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [vendor, setVendor] = useState('');
  const [osInfo, setOsInfo] = useState('');
  const [department, setDepartment] = useState('');
  const [siteName, setSiteName] = useState('');
  const [location, setLocation] = useState('');
  const [assignedUser, setAssignedUser] = useState('');
  const [criticality, setCriticality] = useState<Criticality>('normal');
  const [parentDeviceId, setParentDeviceId] = useState('');
  const [checkMethod, setCheckMethod] = useState<CheckMethod>('icmp_and_tcp');
  const [tcpPortsStr, setTcpPortsStr] = useState('3389, 445, 22');
  const [expectedPortsStr, setExpectedPortsStr] = useState('');
  const [intervalSec, setIntervalSec] = useState(30);
  const [failThreshold, setFailThreshold] = useState(3);
  const [degradedLatencyMs, setDegradedLatencyMs] = useState(150);
  const [packetLossThreshold, setPacketLossThreshold] = useState(20);
  const [snmpEnabled, setSnmpEnabled] = useState(false);
  const [snmpProfileId, setSnmpProfileId] = useState('');
  const [snmpProfiles, setSnmpProfiles] = useState<SnmpProfileRow[]>([]);
  const [notes, setNotes] = useState('');

  // Remote access
  const [teamviewerId, setTeamviewerId] = useState('');
  const [anydeskId, setAnydeskId] = useState('');
  const [rustdeskId, setRustdeskId] = useState('');
  const [teamviewerPassword, setTeamviewerPassword] = useState('');
  const [anydeskPassword, setAnydeskPassword] = useState('');
  const [rustdeskPassword, setRustdeskPassword] = useState('');
  const [clearTeamviewerPassword, setClearTeamviewerPassword] = useState(false);
  const [clearAnydeskPassword, setClearAnydeskPassword] = useState(false);
  const [clearRustdeskPassword, setClearRustdeskPassword] = useState(false);
  const [hasTeamviewerPassword, setHasTeamviewerPassword] = useState(false);
  const [hasAnydeskPassword, setHasAnydeskPassword] = useState(false);
  const [hasRustdeskPassword, setHasRustdeskPassword] = useState(false);
  const [rdpEnabled, setRdpEnabled] = useState(true);
  const [rdpPort, setRdpPort] = useState(3389);
  const [rdpUsername, setRdpUsername] = useState('');
  const [sshEnabled, setSshEnabled] = useState(false);
  const [sshPort, setSshPort] = useState(22);
  const [sshUsername, setSshUsername] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<DeviceTemplate[]>([]);
  const [templateId, setTemplateId] = useState('');

  useEffect(() => {
    if (!open) return;
    api.listSnmpProfiles().then(setSnmpProfiles).catch(() => {});
    if (!editingDevice) {
      api
        .listDeviceTemplates()
        .then(setTemplates)
        .catch(() => setTemplates([]));
    }
    setError(null);
    if (editingDevice) {
      setDisplayName(editingDevice.display_name);
      setHostname(editingDevice.hostname);
      setAssetTag(editingDevice.asset_tag ?? '');
      setDeviceType(editingDevice.device_type);
      setIpAddress(editingDevice.ip_address);
      setMacAddress(editingDevice.mac_address ?? '');
      setVendor(editingDevice.vendor ?? '');
      setOsInfo(editingDevice.os_info ?? '');
      setDepartment(editingDevice.department ?? '');
      setSiteName(editingDevice.site_name ?? '');
      setLocation(editingDevice.location ?? '');
      setAssignedUser(editingDevice.assigned_user ?? '');
      setCriticality(editingDevice.criticality);
      setParentDeviceId(editingDevice.parent_device_id ?? '');
      setCheckMethod(editingDevice.check_method);
      setTcpPortsStr(editingDevice.tcp_ports.join(', '));
      setExpectedPortsStr((editingDevice.expected_ports ?? []).join(', '));
      setIntervalSec(editingDevice.check_interval_sec);
      setFailThreshold(editingDevice.fail_threshold);
      setDegradedLatencyMs(editingDevice.degraded_latency_ms ?? 150);
      setPacketLossThreshold(editingDevice.packet_loss_threshold_pct ?? 20);
      setSnmpEnabled(Boolean(editingDevice.snmp_enabled));
      setSnmpProfileId(editingDevice.snmp_profile_id ?? '');
      setNotes(editingDevice.notes ?? '');
      setTeamviewerId(editingDevice.remote_access.teamviewer_id ?? '');
      setAnydeskId(editingDevice.remote_access.anydesk_id ?? '');
      setRustdeskId(editingDevice.remote_access.rustdesk_id ?? '');
      setTeamviewerPassword('');
      setAnydeskPassword('');
      setRustdeskPassword('');
      setClearTeamviewerPassword(false);
      setClearAnydeskPassword(false);
      setClearRustdeskPassword(false);
      setHasTeamviewerPassword(Boolean(editingDevice.remote_access.has_teamviewer_password));
      setHasAnydeskPassword(Boolean(editingDevice.remote_access.has_anydesk_password));
      setHasRustdeskPassword(Boolean(editingDevice.remote_access.has_rustdesk_password));
      setRdpEnabled(editingDevice.remote_access.rdp_enabled);
      setRdpPort(editingDevice.remote_access.rdp_port);
      setRdpUsername(editingDevice.remote_access.rdp_username ?? '');
      setSshEnabled(editingDevice.remote_access.ssh_enabled);
      setSshPort(editingDevice.remote_access.ssh_port);
      setSshUsername(editingDevice.remote_access.ssh_username ?? '');
    } else {
      const t = prefill?.device_type ?? 'workstation';
      const isCore = ['server', 'router', 'switch', 'firewall'].includes(t);
      setDisplayName(prefill?.display_name ?? prefill?.hostname ?? '');
      setHostname(prefill?.hostname ?? prefill?.ip_address ?? '');
      setAssetTag('');
      setDeviceType(t);
      setIpAddress(prefill?.ip_address ?? '');
      setMacAddress(prefill?.mac_address ?? '');
      setVendor(prefill?.vendor ?? '');
      setOsInfo('');
      setDepartment('');
      setSiteName('');
      setLocation('');
      setAssignedUser('');
      setCriticality(isCore ? 'critical' : 'normal');
      setParentDeviceId('');
      setCheckMethod('icmp_and_tcp');
      setTcpPortsStr(
        prefill?.tcp_ports?.length
          ? prefill.tcp_ports.join(', ')
          : t === 'server'
          ? '3389, 22, 445, 443'
          : isCore
          ? '22, 80, 443'
          : '3389, 445'
      );
      setExpectedPortsStr(prefill?.tcp_ports?.length ? prefill.tcp_ports.join(', ') : '');
      setIntervalSec(isCore ? 20 : 45);
      setFailThreshold(3);
      setDegradedLatencyMs(150);
      setPacketLossThreshold(20);
      setSnmpEnabled(['router', 'switch', 'firewall', 'ap', 'ups', 'printer'].includes(t));
      setSnmpProfileId('');
      setNotes('');
      setTeamviewerId('');
      setAnydeskId('');
      setRustdeskId('');
      setTeamviewerPassword('');
      setAnydeskPassword('');
      setRustdeskPassword('');
      setClearTeamviewerPassword(false);
      setClearAnydeskPassword(false);
      setClearRustdeskPassword(false);
      setHasTeamviewerPassword(false);
      setHasAnydeskPassword(false);
      setHasRustdeskPassword(false);
      setRdpEnabled(t === 'server' || t === 'workstation');
      setRdpPort(3389);
      setRdpUsername('');
      setSshEnabled(isCore);
      setSshPort(22);
      setSshUsername('');
    }
  }, [open, editingDevice, prefill]);

  function parsePorts(str: string): number[] {
    return str
      .split(',')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !Number.isNaN(n) && n > 0 && n <= 65535);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload: UpsertDevicePayload = {
        asset_tag: assetTag || null,
        hostname: hostname.trim(),
        display_name: displayName.trim(),
        device_type: deviceType,
        ip_address: ipAddress.trim(),
        mac_address: macAddress || null,
        vendor: vendor || null,
        os_info: osInfo || null,
        department: department || null,
        site_name: siteName || null,
        location: location || null,
        assigned_user: assignedUser || null,
        criticality,
        parent_device_id: parentDeviceId || null,
        check_method: checkMethod,
        tcp_ports: parsePorts(tcpPortsStr),
        expected_ports: parsePorts(expectedPortsStr),
        check_interval_sec: Number(intervalSec) || 30,
        fail_threshold: Number(failThreshold) || 3,
        degraded_latency_ms: Number(degradedLatencyMs) || 150,
        packet_loss_threshold_pct: Number(packetLossThreshold) || 20,
        snmp_enabled: snmpEnabled,
        snmp_profile_id: snmpEnabled && snmpProfileId ? snmpProfileId : null,
        notes: notes || null,
        remote_access: {
          teamviewer_id: teamviewerId || null,
          anydesk_id: anydeskId || null,
          rustdesk_id: rustdeskId || null,
          teamviewer_password: teamviewerPassword.trim() || null,
          anydesk_password: anydeskPassword.trim() || null,
          rustdesk_password: rustdeskPassword.trim() || null,
          clear_teamviewer_password: clearTeamviewerPassword,
          clear_anydesk_password: clearAnydeskPassword,
          clear_rustdesk_password: clearRustdeskPassword,
          rdp_enabled: rdpEnabled,
          rdp_port: Number(rdpPort) || 3389,
          rdp_username: rdpUsername || null,
          ssh_enabled: sshEnabled,
          ssh_port: Number(sshPort) || 22,
          ssh_username: sshUsername || null,
        },
      };

      const saved = editingDevice
        ? await api.updateDevice(editingDevice.id, payload)
        : await api.createDevice(payload);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el equipo');
    } finally {
      setSaving(false);
    }
  }

  const parentCandidates = allDevices.filter((d) => d.id !== editingDevice?.id);

  function applyTemplate(id: string) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setDeviceType(t.device_type);
    if (t.check_method) setCheckMethod(t.check_method);
    if (t.tcp_ports?.length) setTcpPortsStr(t.tcp_ports.join(', '));
    if (t.expected_ports?.length) setExpectedPortsStr(t.expected_ports.join(', '));
    else if (t.expected_ports === null) setExpectedPortsStr('');
    if (t.criticality) setCriticality(t.criticality);
    if (t.notes) setNotes(t.notes);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingDevice ? `Editar equipo — ${editingDevice.display_name}` : 'Registrar nuevo equipo'}
      maxWidth="max-w-2xl"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 md:h-8 px-4 rounded-[var(--radius-panel)] md:rounded-lg text-xs font-medium btn-secondary cursor-pointer touch-manipulation"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="device-form-modal"
            disabled={saving}
            className="h-11 md:h-8 px-4 rounded-[var(--radius-panel)] md:rounded-lg text-xs font-medium btn-primary cursor-pointer touch-manipulation"
          >
            {saving ? 'Guardando...' : editingDevice ? 'Guardar cambios' : 'Registrar equipo'}
          </button>
        </div>
      }
    >
      <form id="device-form-modal" onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="text-xs px-3 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        {!editingDevice && templates.length > 0 && (
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-[var(--text-secondary)]">
              Plantilla de equipo
            </label>
            <select
              value={templateId}
              onChange={(e) => applyTemplate(e.target.value)}
              className="w-full h-9 px-3 rounded-lg text-xs input-field"
            >
              <option value="">Sin plantilla…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Section 1: Identity */}
        <div className="space-y-3">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Identificación, Topología e Inventario
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Nombre visible *">
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. RTR-Core o SRV-ERP-01"
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              />
            </Field>
            <Field label="Hostname *">
              <input
                required
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                placeholder="srv-erp-01.empresa.local"
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Dirección IP *">
              <input
                required
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                placeholder="192.168.1.1"
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Tipo de equipo *">
              <select
                value={deviceType}
                onChange={(e) => setDeviceType(e.target.value as DeviceType)}
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              >
                {(Object.keys(DEVICE_TYPE_META) as DeviceType[]).map((k) => (
                  <option key={k} value={k}>
                    {DEVICE_TYPE_META[k].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Nodo Padre (Topología / Anti-tormentas)">
              <select
                value={parentDeviceId}
                onChange={(e) => setParentDeviceId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              >
                <option value="">Ninguno (Nodo raíz / Core)</option>
                {parentCandidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.display_name} ({p.ip_address})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Criticidad">
              <select
                value={criticality}
                onChange={(e) => setCriticality(e.target.value as Criticality)}
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              >
                <option value="critical">Crítico (Core / Servidores)</option>
                <option value="high">Alto (Operación clave)</option>
                <option value="warning">Alerta (Seguimiento)</option>
                <option value="normal">Normal (Estándar)</option>
              </select>
            </Field>
            <Field label="Sede / Sucursal">
              <input
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="Casa Matriz, Sucursal Norte..."
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              />
            </Field>
            <Field label="Departamento / Área">
              <input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="TI, Data Center..."
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              />
            </Field>
            <Field label="Código de activo (Auditoría)">
              <input
                value={assetTag}
                onChange={(e) => setAssetTag(e.target.value)}
                placeholder="ACT-TI-0042"
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Usuario asignado / Responsable">
              <input
                value={assignedUser}
                onChange={(e) => setAssignedUser(e.target.value)}
                placeholder="Nombre del responsable"
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              />
            </Field>
            <Field label="Sistema Operativo / Firmware">
              <input
                value={osInfo}
                onChange={(e) => setOsInfo(e.target.value)}
                placeholder="RouterOS 7 / Windows / Ubuntu"
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              />
            </Field>
            <Field label="Ubicación física">
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Rack A · Piso 2"
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              />
            </Field>
            <Field label="Dirección MAC">
              <input
                value={macAddress}
                onChange={(e) => setMacAddress(e.target.value)}
                placeholder="AA:BB:CC:DD:EE:FF"
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Fabricante / Modelo">
              <input
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="MikroTik / Dell / Ubiquiti"
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              />
            </Field>
          </div>
        </div>

        {/* Section 2: Monitoring & SNMP */}
        <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Monitoreo, Umbrales y SNMP
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="Método">
              <select
                value={checkMethod}
                onChange={(e) => setCheckMethod(e.target.value as CheckMethod)}
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              >
                <option value="icmp_and_tcp">ICMP + TCP</option>
                <option value="icmp">Solo Ping ICMP</option>
                <option value="tcp">Solo Puertos TCP</option>
              </select>
            </Field>
            <Field label="Puertos TCP">
              <input
                value={tcpPortsStr}
                onChange={(e) => setTcpPortsStr(e.target.value)}
                placeholder="3389, 445, 22"
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Intervalo (seg)">
              <input
                type="number"
                min={10}
                max={3600}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Fallos p/ alerta">
              <input
                type="number"
                min={1}
                max={10}
                value={failThreshold}
                onChange={(e) => setFailThreshold(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Degradado > ms">
              <input
                type="number"
                min={10}
                max={5000}
                value={degradedLatencyMs}
                onChange={(e) => setDegradedLatencyMs(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Pérdida pqts > %">
              <input
                type="number"
                min={1}
                max={100}
                value={packetLossThreshold}
                onChange={(e) => setPacketLossThreshold(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
            <Field label="Puertos esperados (Auditoría)" className="col-span-2">
              <input
                value={expectedPortsStr}
                onChange={(e) => setExpectedPortsStr(e.target.value)}
                placeholder="Ej. 22, 80, 443"
                className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
              />
            </Field>
          </div>

          <div className="p-3 rounded-[var(--radius-panel)] bg-[var(--bg-subtle)] space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={snmpEnabled}
                onChange={(e) => setSnmpEnabled(e.target.checked)}
              />
              Habilitar telemetría SNMP v2c/v3 (interfaces, CPU, temperatura, tóner, UPS)
            </label>
            {snmpEnabled && (
              <select
                value={snmpProfileId}
                onChange={(e) => setSnmpProfileId(e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg text-xs input-field"
              >
                <option value="">Comunidad por defecto (public · UDP 161)</option>
                {snmpProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.version} · :{p.port})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Section 3: Remote Access */}
        <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Acceso Remoto (Auditado)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-2">
              <Field label="TeamViewer ID">
                <input
                  value={teamviewerId}
                  onChange={(e) => setTeamviewerId(e.target.value)}
                  placeholder="1234567890"
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
              </Field>
              <Field label="Contraseña TeamViewer">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={clearTeamviewerPassword ? '' : teamviewerPassword}
                  disabled={clearTeamviewerPassword}
                  onChange={(e) => {
                    setTeamviewerPassword(e.target.value);
                    setClearTeamviewerPassword(false);
                  }}
                  placeholder={
                    hasTeamviewerPassword && !clearTeamviewerPassword
                      ? '•••••••• (sin cambio)'
                      : 'Ctrl+V al conectar'
                  }
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
              </Field>
              {hasTeamviewerPassword && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearTeamviewerPassword}
                    onChange={(e) => {
                      setClearTeamviewerPassword(e.target.checked);
                      if (e.target.checked) setTeamviewerPassword('');
                    }}
                  />
                  Quitar contraseña guardada
                </label>
              )}
            </div>
            <div className="space-y-2">
              <Field label="AnyDesk ID / Alias">
                <input
                  value={anydeskId}
                  onChange={(e) => setAnydeskId(e.target.value)}
                  placeholder="987654321"
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
              </Field>
              <Field label="Contraseña AnyDesk">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={clearAnydeskPassword ? '' : anydeskPassword}
                  disabled={clearAnydeskPassword}
                  onChange={(e) => {
                    setAnydeskPassword(e.target.value);
                    setClearAnydeskPassword(false);
                  }}
                  placeholder={
                    hasAnydeskPassword && !clearAnydeskPassword
                      ? '•••••••• (sin cambio)'
                      : 'Ctrl+V al conectar'
                  }
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
              </Field>
              {hasAnydeskPassword && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearAnydeskPassword}
                    onChange={(e) => {
                      setClearAnydeskPassword(e.target.checked);
                      if (e.target.checked) setAnydeskPassword('');
                    }}
                  />
                  Quitar contraseña guardada
                </label>
              )}
            </div>
            <div className="space-y-2">
              <Field label="RustDesk ID">
                <input
                  value={rustdeskId}
                  onChange={(e) => setRustdeskId(e.target.value)}
                  placeholder="555123456"
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
              </Field>
              <Field label="Contraseña RustDesk">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={clearRustdeskPassword ? '' : rustdeskPassword}
                  disabled={clearRustdeskPassword}
                  onChange={(e) => {
                    setRustdeskPassword(e.target.value);
                    setClearRustdeskPassword(false);
                  }}
                  placeholder={
                    hasRustdeskPassword && !clearRustdeskPassword
                      ? '•••••••• (sin cambio)'
                      : 'Ctrl+V al conectar'
                  }
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
              </Field>
              {hasRustdeskPassword && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearRustdeskPassword}
                    onChange={(e) => {
                      setClearRustdeskPassword(e.target.checked);
                      if (e.target.checked) setRustdeskPassword('');
                    }}
                  />
                  Quitar contraseña guardada
                </label>
              )}
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            La contraseña queda cifrada en el servidor y no se envía al navegador al abrir la sesión.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-[var(--radius-panel)] bg-[var(--bg-subtle)] space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={rdpEnabled}
                  onChange={(e) => setRdpEnabled(e.target.checked)}
                />
                Habilitar Escritorio Remoto (RDP)
              </label>
              {rdpEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={rdpPort}
                    onChange={(e) => setRdpPort(Number(e.target.value))}
                    placeholder="3389"
                    className="h-11 md:h-8 px-2.5 rounded-lg text-xs font-mono-num input-field"
                  />
                  <input
                    value={rdpUsername}
                    onChange={(e) => setRdpUsername(e.target.value)}
                    placeholder="DOMINIO\usuario"
                    className="h-11 md:h-8 px-2.5 rounded-lg text-xs input-field"
                  />
                </div>
              )}
            </div>

            <div className="p-3 rounded-[var(--radius-panel)] bg-[var(--bg-subtle)] space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={sshEnabled}
                  onChange={(e) => setSshEnabled(e.target.checked)}
                />
                Habilitar SSH (Linux / Router / Switch)
              </label>
              {sshEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={sshPort}
                    onChange={(e) => setSshPort(Number(e.target.value))}
                    placeholder="22"
                    className="h-11 md:h-8 px-2.5 rounded-lg text-xs font-mono-num input-field"
                  />
                  <input
                    value={sshUsername}
                    onChange={(e) => setSshUsername(e.target.value)}
                    placeholder="root / admin"
                    className="h-8 px-2.5 rounded-lg text-xs input-field"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Notes */}
        <Field label="Notas de auditoría / observaciones">
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Garantía, servicios, criticidad..."
            className="w-full p-3 rounded-lg text-xs input-field resize-none"
          />
        </Field>
      </form>
    </Modal>
  );
}

function Field({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
        {label}
      </label>
      {children}
    </div>
  );
}
