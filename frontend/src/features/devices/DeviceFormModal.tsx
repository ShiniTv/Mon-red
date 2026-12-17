import React, { useEffect, useRef, useState } from 'react';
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
import { Button } from '../../components/ui/Button';
import { Field, TextInput, TextTextarea } from '../../components/ui/Field';
import { SelectMenu } from '../../components/ui/SelectMenu';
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
  const [agentIntervalSec, setAgentIntervalSec] = useState(30);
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
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [error]);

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
      setAgentIntervalSec(editingDevice.agent_interval_sec ?? 30);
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
      setAgentIntervalSec(t === 'server' ? 15 : 30);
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
        agent_interval_sec: Math.min(600, Math.max(10, Number(agentIntervalSec) || 30)),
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
          <Button type="button" variant="secondary" size="md" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="device-form-modal" variant="primary" size="md" disabled={saving}>
            {saving ? 'Guardando...' : editingDevice ? 'Guardar cambios' : 'Registrar equipo'}
          </Button>
        </div>
      }
    >
      <form id="device-form-modal" onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div ref={errorRef} role="alert" className="callout callout-danger">
            {error}
          </div>
        )}

        {!editingDevice && templates.length > 0 && (
          <Field label="Plantilla de equipo">
            <SelectMenu
              label="Plantilla de equipo"
              className="w-full"
              value={templateId || 'none'}
              onChange={(id) => applyTemplate(id === 'none' ? '' : id)}
              options={[
                { id: 'none', label: 'Sin plantilla…' },
                ...templates.map((t) => ({ id: t.id, label: t.name })),
              ]}
            />
          </Field>
        )}

        {/* Section 1: Identity */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Identificación, Topología e Inventario
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Nombre visible *">
              <TextInput
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Ej. RTR-Core o SRV-ERP-01" />
            </Field>
            <Field label="Hostname *">
              <TextInput
                required
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                placeholder="srv-erp-01.empresa.local"
                className="font-mono-num"
              />
            </Field>
            <Field label="Dirección IP *">
              <TextInput
                required
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                placeholder="192.168.1.1"
                className="font-mono-num"
              />
            </Field>
            <Field label="Tipo de equipo *">
              <SelectMenu
                label="Tipo de equipo"
                className="w-full"
                value={deviceType}
                onChange={(id) => setDeviceType(id as DeviceType)}
                options={(Object.keys(DEVICE_TYPE_META) as DeviceType[]).map((k) => ({
                  id: k,
                  label: DEVICE_TYPE_META[k].label,
                }))}
              />
            </Field>
            <Field label="Nodo Padre (Topología / Anti-tormentas)">
              <SelectMenu
                label="Nodo Padre (Topología / Anti-tormentas)"
                className="w-full"
                value={parentDeviceId || 'none'}
                onChange={(id) => setParentDeviceId(id === 'none' ? '' : id)}
                options={[
                  { id: 'none', label: 'Ninguno (Nodo raíz / Core)' },
                  ...parentCandidates.map((p) => ({
                    id: p.id,
                    label: `${p.display_name} (${p.ip_address})`,
                  })),
                ]}
              />
            </Field>
            <Field label="Criticidad">
              <SelectMenu
                label="Criticidad"
                className="w-full"
                value={criticality}
                onChange={(id) => setCriticality(id as Criticality)}
                options={[
                  { id: 'critical', label: 'Crítico (Core / Servidores)' },
                  { id: 'high', label: 'Alto (Operación clave)' },
                  { id: 'normal', label: 'Normal (Estándar)' },
                ]}
              />
            </Field>
            <Field label="Sede / Sucursal">
              <TextInput
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="Casa Matriz, Sucursal Norte..." />
            </Field>
            <Field label="Departamento / Área">
              <TextInput
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="TI, Data Center..." />
            </Field>
            <Field label="Código de activo (Auditoría)">
              <TextInput
                value={assetTag}
                onChange={(e) => setAssetTag(e.target.value)}
                placeholder="ACT-TI-0042"
                className="font-mono-num"
              />
            </Field>
            <Field label="Usuario asignado / Responsable">
              <TextInput
                value={assignedUser}
                onChange={(e) => setAssignedUser(e.target.value)}
                placeholder="Nombre del responsable" />
            </Field>
            <Field label="Sistema Operativo / Firmware">
              <TextInput
                value={osInfo}
                onChange={(e) => setOsInfo(e.target.value)}
                placeholder="RouterOS 7 / Windows / Ubuntu" />
            </Field>
            <Field label="Ubicación física">
              <TextInput
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Rack A · Piso 2" />
            </Field>
            <Field label="Dirección MAC">
              <TextInput
                value={macAddress}
                onChange={(e) => setMacAddress(e.target.value)}
                placeholder="AA:BB:CC:DD:EE:FF"
                className="font-mono-num"
              />
            </Field>
            <Field label="Fabricante / Modelo">
              <TextInput
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="MikroTik / Dell / Ubiquiti" />
            </Field>
          </div>
        </div>

        {/* Section 2: Monitoring & SNMP */}
        <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Monitoreo, Umbrales y SNMP
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="Método">
              <SelectMenu
                label="Método"
                className="w-full"
                value={checkMethod}
                onChange={(id) => setCheckMethod(id as CheckMethod)}
                options={[
                  { id: 'icmp_and_tcp', label: 'ICMP + TCP' },
                  { id: 'icmp', label: 'Solo Ping ICMP' },
                  { id: 'tcp', label: 'Solo Puertos TCP' },
                ]}
              />
            </Field>
            <Field label="Puertos TCP">
              <TextInput
                value={tcpPortsStr}
                onChange={(e) => setTcpPortsStr(e.target.value)}
                placeholder="3389, 445, 22"
                className="font-mono-num"
              />
            </Field>
            <Field label="Intervalo ping (seg)">
              <TextInput
                type="number"
                min={10}
                max={3600}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                className="font-mono-num"
              />
            </Field>
            <Field label="Intervalo agente (seg)">
              <TextInput
                type="number"
                min={10}
                max={600}
                value={agentIntervalSec}
                onChange={(e) => setAgentIntervalSec(Number(e.target.value))}
                className="font-mono-num"
                title="CPU/RAM vía mon-red-agent. El agente toma este valor en cada telemetría."
              />
            </Field>
            <Field label="Fallos p/ alerta">
              <TextInput
                type="number"
                min={1}
                max={10}
                value={failThreshold}
                onChange={(e) => setFailThreshold(Number(e.target.value))}
                className="font-mono-num"
              />
            </Field>
            <Field label="Degradado > ms">
              <TextInput
                type="number"
                min={10}
                max={5000}
                value={degradedLatencyMs}
                onChange={(e) => setDegradedLatencyMs(Number(e.target.value))}
                className="font-mono-num"
              />
            </Field>
            <Field label="Pérdida pqts > %">
              <TextInput
                type="number"
                min={1}
                max={100}
                value={packetLossThreshold}
                onChange={(e) => setPacketLossThreshold(Number(e.target.value))}
                className="font-mono-num"
              />
            </Field>
            <Field label="Puertos esperados (Auditoría)" className="sm:col-span-2">
              <TextInput
                value={expectedPortsStr}
                onChange={(e) => setExpectedPortsStr(e.target.value)}
                placeholder="Ej. 22, 80, 443"
                className="font-mono-num"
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
              <SelectMenu
                label="Perfil SNMP"
                className="w-full"
                value={snmpProfileId || 'none'}
                onChange={(id) => setSnmpProfileId(id === 'none' ? '' : id)}
                options={[
                  { id: 'none', label: 'Comunidad por defecto (public · UDP 161)' },
                  ...snmpProfiles.map((p) => ({
                    id: p.id,
                    label: `${p.name} (${p.version} · :${p.port})`,
                  })),
                ]}
              />
            )}
          </div>
        </div>

        {/* Section 3: Remote Access */}
        <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Acceso Remoto (Auditado)
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-2">
              <Field label="TeamViewer ID">
                <TextInput
                  value={teamviewerId}
                  onChange={(e) => setTeamviewerId(e.target.value)}
                  placeholder="1234567890"
                  className="font-mono-num"
                />
              </Field>
              <Field label="Contraseña TeamViewer">
                <TextInput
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
                  className="font-mono-num"
                />
              </Field>
              {hasTeamviewerPassword && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer">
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
                <TextInput
                  value={anydeskId}
                  onChange={(e) => setAnydeskId(e.target.value)}
                  placeholder="987654321"
                  className="font-mono-num"
                />
              </Field>
              <Field label="Contraseña AnyDesk">
                <TextInput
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
                  className="font-mono-num"
                />
              </Field>
              {hasAnydeskPassword && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer">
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
                <TextInput
                  value={rustdeskId}
                  onChange={(e) => setRustdeskId(e.target.value)}
                  placeholder="555123456"
                  className="font-mono-num"
                />
              </Field>
              <Field label="Contraseña RustDesk">
                <TextInput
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
                  className="font-mono-num"
                />
              </Field>
              {hasRustdeskPassword && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] cursor-pointer">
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
          <p className="text-xs text-[var(--text-muted)]">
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
                  <TextInput
                    type="number"
                    value={rdpPort}
                    onChange={(e) => setRdpPort(Number(e.target.value))}
                    placeholder="3389"
                    className="font-mono-num"
                    aria-label="Puerto RDP"
                  />
                  <TextInput
                    value={rdpUsername}
                    onChange={(e) => setRdpUsername(e.target.value)}
                    placeholder="DOMINIO\usuario"
                    aria-label="Usuario RDP" />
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
                  <TextInput
                    type="number"
                    value={sshPort}
                    onChange={(e) => setSshPort(Number(e.target.value))}
                    placeholder="22"
                    className="font-mono-num"
                    aria-label="Puerto SSH"
                  />
                  <TextInput
                    value={sshUsername}
                    onChange={(e) => setSshUsername(e.target.value)}
                    placeholder="root / admin"
                    aria-label="Usuario SSH" />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Notes */}
        <Field label="Notas de auditoría / observaciones">
          <TextTextarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Garantía, servicios, criticidad..."
            className="!resize-none"
          />
        </Field>
      </form>
    </Modal>
  );
}

