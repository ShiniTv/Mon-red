import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Database,
  Download,
  ExternalLink,
  Gauge,
  HardDrive,
  KeyRound,
  Monitor,
  Network,
  Building2,
  ImagePlus,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Tv,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  AuthUser,
  SessionRow,
  MetricThresholdRow,
  ServiceSlaTargets,
  SlaTargets,
  SnmpProfileRow,
  SystemInfo,
  SystemHealth,
  PreflightReport,
  TotpSetupResponse,
  UserRole,
  UserRow,
} from '../../types';
import { formatDateTime, Modal } from '../../components/ui/Primitives';

const METRIC_LABELS: Record<string, string> = {
  cpu_pct: 'CPU',
  mem_pct: 'Memoria RAM',
  disk_max_pct: 'Disco',
  temp_c: 'Temperatura',
  toner_pct: 'Tóner',
  battery_pct: 'Batería UPS',
};

function metricLabel(key: string): string {
  return METRIC_LABELS[key] ?? key;
}

export function SettingsPage({
  currentUser,
  onToast,
}: {
  currentUser: AuthUser;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const isAdmin = currentUser.role === 'admin';
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [diskUsage, setDiskUsage] = useState<{
    db_bytes: number;
    backups_bytes: number;
    backups_manual_bytes: number;
    media_bytes: number;
  } | null>(null);
  const [pruneBusy, setPruneBusy] = useState(false);
  const [publicReportEnabled, setPublicReportEnabled] = useState(false);
  const [publicReportPin, setPublicReportPin] = useState('');
  const [publicReportConfigured, setPublicReportConfigured] = useState(false);
  const [publicReportSaving, setPublicReportSaving] = useState(false);
  const [brandingName, setBrandingName] = useState('');
  const [brandingHasLogo, setBrandingHasLogo] = useState(false);
  const [brandingLogoUrl, setBrandingLogoUrl] = useState<string | null>(null);
  const [brandingMarkUrl, setBrandingMarkUrl] = useState<string | null>(null);
  const [brandingSaving, setBrandingSaving] = useState(false);
  const [brandingLogoBusy, setBrandingLogoBusy] = useState(false);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [snmpProfiles, setSnmpProfiles] = useState<SnmpProfileRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [thresholds, setThresholds] = useState<MetricThresholdRow[]>([]);
  const [sla, setSla] = useState<SlaTargets>({ critical: 15, high: 60, warning: 240, normal: 480 });
  const [serviceSla, setServiceSla] = useState<ServiceSlaTargets>({
    critical: 60,
    high: 240,
    medium: 480,
    low: 1440,
  });
  const [savingLimits, setSavingLimits] = useState<string | null>(null);

  const [newUserModal, setNewUserModal] = useState(false);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('technician');
  const [saving, setSaving] = useState(false);

  // SNMP Profile modal
  const [snmpModal, setSnmpModal] = useState(false);
  const [snmpName, setSnmpName] = useState('');
  const [snmpVersion, setSnmpVersion] = useState<'v2c' | 'v3'>('v2c');
  const [snmpComm, setSnmpComm] = useState('');
  const [snmpV3User, setSnmpV3User] = useState('');
  const [snmpV3Proto, setSnmpV3Proto] = useState('sha1');
  const [snmpV3Pass, setSnmpV3Pass] = useState('');
  const [snmpV3Priv, setSnmpV3Priv] = useState(false);
  const [snmpV3PrivProto, setSnmpV3PrivProto] = useState<'aes128' | 'des'>('aes128');
  const [snmpV3PrivPass, setSnmpV3PrivPass] = useState('');

  // Password change
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [changingPw, setChangingPw] = useState(false);

  // MFA
  const [mfaEnabled, setMfaEnabled] = useState(!!currentUser.totp_enabled);
  const [mfaSetup, setMfaSetup] = useState<TotpSetupResponse | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  // Widget / Secondary Screen preferences
  const [widgetEnabled, setWidgetEnabled] = useState(
    () => localStorage.getItem('mon-red-widget-enabled') === '1'
  );
  const [widgetPreset, setWidgetPreset] = useState<'compact' | 'secondary'>(
    () => (localStorage.getItem('mon-red-widget-preset') as 'compact' | 'secondary') || 'compact'
  );

  // Scanner Subnets & Mask configuration
  const [subnets, setSubnets] = useState<string[]>([]);
  const [subnetMode, setSubnetMode] = useState<'cidr' | 'range'>('cidr');
  const [cidrBase, setCidrBase] = useState('10.10.0.0');
  const [cidrMask, setCidrMask] = useState('20');
  const [rangeStart, setRangeStart] = useState('10.10.0.0');
  const [rangeEnd, setRangeEnd] = useState('10.10.10.255');
  const [savingSubnets, setSavingSubnets] = useState(false);

  type SettingsTab =
    | 'instancia'
    | 'umbrales'
    | 'snmp'
    | 'subredes'
    | 'widget'
    | 'seguridad'
    | 'usuarios';
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('instancia');

  const settingsTabs = useMemo(
    () =>
      (
        [
          { id: 'instancia' as const, label: 'Instancia', icon: Database },
          { id: 'umbrales' as const, label: 'Umbrales / SLA', icon: Gauge },
          { id: 'snmp' as const, label: 'SNMP', icon: Network },
          ...(isAdmin
            ? [{ id: 'subredes' as const, label: 'Subredes', icon: Activity }]
            : []),
          { id: 'widget' as const, label: 'Widget / TV', icon: Monitor },
          { id: 'seguridad' as const, label: 'Seguridad', icon: ShieldCheck },
          { id: 'usuarios' as const, label: 'Usuarios', icon: Users },
        ] as const
      ),
    [isAdmin]
  );

  useEffect(() => {
    if (!isAdmin && settingsTab === 'subredes') setSettingsTab('instancia');
  }, [isAdmin, settingsTab]);

  function toggleWidgetEnabled(next: boolean) {
    setWidgetEnabled(next);
    localStorage.setItem('mon-red-widget-enabled', next ? '1' : '0');
    onToast(
      next ? 'Widget / Pantalla secundaria habilitado' : 'Widget deshabilitado',
      'info'
    );
  }

  function launchWidget(preset: 'compact' | 'secondary' = widgetPreset) {
    localStorage.setItem('mon-red-widget-preset', preset);
    const dims =
      preset === 'compact'
        ? 'width=400,height=560'
        : 'width=1280,height=800';
    const qs = preset === 'secondary' ? '/?mode=widget&fs=1' : '/?mode=widget';
    window.open(
      qs,
      'mon-red-widget',
      `popup=yes,${dims},menubar=no,toolbar=no,location=no,status=no`
    );
  }

  async function load() {
    try {
      const [sys, mySess, profiles, scanDef, limits, slaPolicy, ticketSla] = await Promise.all([
        api.systemInfo(),
        api.listMySessions(),
        api.listSnmpProfiles(),
        api.scannerDefaults(),
        api.listMetricThresholds(),
        api.getSla(),
        api.getServiceSla(),
      ]);
      setInfo(sys);
      try {
        setHealth(await api.getSystemHealth());
      } catch {
        setHealth(null);
      }
      setSessions(mySess);
      setSnmpProfiles(profiles);
      setSubnets(scanDef.default_subnets);
      setThresholds(limits);
      setSla(slaPolicy);
      setServiceSla(ticketSla);
      if (isAdmin) {
        setUsers(await api.listUsers());
        try {
          setDiskUsage(await api.diskUsage());
        } catch {
          setDiskUsage(null);
        }
        try {
          const pr = await api.getPublicReportAdmin();
          setPublicReportEnabled(pr.enabled);
          setPublicReportConfigured(pr.pin_configured);
        } catch {
          /* ignore */
        }
        try {
          const br = await api.getBranding();
          setBrandingName(br.display_name);
          setBrandingHasLogo(br.has_logo);
          setBrandingLogoUrl(br.logo_url ?? null);
          setBrandingMarkUrl(br.mark_url ?? br.logo_url ?? null);
        } catch {
          /* ignore */
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando configuración', 'error');
    }
  }

  useEffect(() => {
    load();
  }, [isAdmin]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createUser({
        username: username.trim(),
        full_name: fullName.trim(),
        email: email.trim() || undefined,
        password,
        role,
      });
      onToast('Usuario creado correctamente', 'success');
      setNewUserModal(false);
      setUsername('');
      setFullName('');
      setEmail('');
      setPassword('');
      setRole('technician');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error creando usuario', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRoleChange(u: UserRow, newRole: UserRole) {
    try {
      await api.updateUser(u.id, { role: newRole });
      onToast(`Rol actualizado para ${u.username}`, 'success');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error actualizando rol', 'error');
    }
  }

  async function handleToggleActive(u: UserRow) {
    try {
      await api.updateUser(u.id, { is_active: u.is_active === 0 });
      onToast(u.is_active ? 'Usuario desactivado' : 'Usuario reactivado', 'info');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error actualizando estado', 'error');
    }
  }

  async function handleDeleteUser(u: UserRow) {
    if (!window.confirm(`¿Eliminar al usuario '${u.username}'?`)) return;
    try {
      await api.deleteUser(u.id);
      onToast('Usuario eliminado', 'info');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando usuario', 'error');
    }
  }

  async function handleCreateSnmp(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createSnmpProfile(
        snmpVersion === 'v3'
          ? {
              name: snmpName.trim(),
              version: 'v3',
              v3_username: snmpV3User.trim(),
              v3_auth_protocol: snmpV3Proto,
              v3_auth_password: snmpV3Pass,
              ...(snmpV3Priv
                ? {
                    v3_priv_protocol: snmpV3PrivProto,
                    v3_priv_password: snmpV3PrivPass,
                  }
                : {}),
            }
          : {
              name: snmpName.trim(),
              version: 'v2c',
              community: snmpComm.trim(),
            }
      );
      onToast(
        snmpVersion === 'v3'
          ? snmpV3Priv
            ? `Perfil SNMPv3 authPriv (${snmpV3PrivProto.toUpperCase()}) creado`
            : 'Perfil SNMPv3 authNoPriv creado'
          : 'Perfil SNMP v2c creado (comunidad cifrada)',
        'success'
      );
      setSnmpModal(false);
      setSnmpName('');
      setSnmpComm('');
      setSnmpV3User('');
      setSnmpV3Pass('');
      setSnmpV3Priv(false);
      setSnmpV3PrivProto('aes128');
      setSnmpV3PrivPass('');
      setSnmpVersion('v2c');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error creando perfil SNMP', 'error');
    }
  }

  async function handleBeginMfa() {
    setMfaBusy(true);
    try {
      const setup = await api.beginMfaSetup();
      setMfaSetup(setup);
      setMfaCode('');
      onToast('Escanea el secreto con tu autenticador y confirma el código', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error iniciando MFA', 'error');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleConfirmMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaBusy(true);
    try {
      await api.confirmMfaSetup(mfaCode.trim());
      setMfaEnabled(true);
      setMfaSetup(null);
      setMfaCode('');
      onToast('MFA activado', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Código MFA inválido', 'error');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleDisableMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaBusy(true);
    try {
      await api.disableMfa(mfaCode.trim());
      setMfaEnabled(false);
      setMfaSetup(null);
      setMfaCode('');
      onToast('MFA desactivado', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo desactivar MFA', 'error');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleDeleteSnmp(id: string) {
    if (!window.confirm('¿Eliminar este perfil SNMP?')) return;
    try {
      await api.deleteSnmpProfile(id);
      onToast('Perfil SNMP eliminado', 'info');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando perfil', 'error');
    }
  }

  async function handleSaveSla(e: React.FormEvent) {
    e.preventDefault();
    setSavingLimits('sla');
    try {
      const saved = await api.updateSla({
        critical: Number(sla.critical),
        high: Number(sla.high),
        warning: Number(sla.warning),
        normal: Number(sla.normal),
      });
      setSla(saved);
      onToast('Plazos de atención actualizados', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudieron guardar los plazos', 'error');
    } finally {
      setSavingLimits(null);
    }
  }

  async function handleSaveServiceSla(e: React.FormEvent) {
    e.preventDefault();
    setSavingLimits('service-sla');
    try {
      const saved = await api.updateServiceSla({
        critical: Number(serviceSla.critical),
        high: Number(serviceSla.high),
        medium: Number(serviceSla.medium),
        low: Number(serviceSla.low),
      });
      setServiceSla(saved);
      onToast('SLA de tickets actualizado', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo guardar el SLA de tickets', 'error');
    } finally {
      setSavingLimits(null);
    }
  }

  async function handleSaveThreshold(row: MetricThresholdRow) {
    setSavingLimits(row.id);
    try {
      const saved = await api.updateMetricThreshold(row.id, {
        warn_value: Number(row.warn_value),
        crit_value: Number(row.crit_value),
        is_enabled: row.is_enabled === 1,
      });
      setThresholds((list) => list.map((item) => (item.id === saved.id ? saved : item)));
      onToast('Umbral actualizado', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo guardar el umbral', 'error');
    } finally {
      setSavingLimits(null);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setChangingPw(true);
    try {
      await api.changeMyPassword(curPw, newPw);
      onToast('Contraseña actualizada. Vuelve a iniciar sesión.', 'success');
      setCurPw('');
      setNewPw('');
      window.setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cambiando contraseña', 'error');
    } finally {
      setChangingPw(false);
    }
  }

  async function handleRevokeSession(id: string) {
    try {
      await api.revokeMySession(id);
      onToast('Sesión revocada', 'info');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error revocando sesión', 'error');
    }
  }

  function isValidIpv4(value: string): boolean {
    const parts = value.trim().split('.');
    if (parts.length !== 4) return false;
    return parts.every((p) => {
      if (!/^\d{1,3}$/.test(p)) return false;
      const n = Number(p);
      return n >= 0 && n <= 255;
    });
  }

  async function handleAddSubnet(e: React.FormEvent) {
    e.preventDefault();
    const entry =
      subnetMode === 'cidr'
        ? `${cidrBase.trim()}/${cidrMask}`
        : `${rangeStart.trim()}-${rangeEnd.trim()}`;

    if (subnetMode === 'cidr') {
      if (!isValidIpv4(cidrBase)) {
        onToast('IP de red inválida. Ejemplo: 10.10.0.0', 'error');
        return;
      }
    } else {
      if (!isValidIpv4(rangeStart) || !isValidIpv4(rangeEnd)) {
        onToast('IP inicial o final inválida. Ejemplo: 10.10.0.0 → 10.10.10.255', 'error');
        return;
      }
    }

    const next = Array.from(new Set([...subnets, entry]));
    setSavingSubnets(true);
    try {
      const res = await api.updateScannerDefaults(next);
      setSubnets(res.default_subnets);
      onToast(`Rango guardado: ${entry}`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Rango o máscara inválida';
      if (/failed to fetch|networkerror|load failed/i.test(msg)) {
        onToast(
          'No se pudo contactar al servidor. Recarga la página (Ctrl+F5) o abre http://localhost:8440 e inténtalo de nuevo.',
          'error'
        );
      } else {
        onToast(msg, 'error');
      }
    } finally {
      setSavingSubnets(false);
    }
  }

  async function handleRemoveSubnet(target: string) {
    const next = subnets.filter((s) => s !== target);
    if (next.length === 0) {
      onToast('Debe quedar al menos una subred configurada', 'error');
      return;
    }
    setSavingSubnets(true);
    try {
      const res = await api.updateScannerDefaults(next);
      setSubnets(res.default_subnets);
      onToast('Subred eliminada', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error guardando subredes', 'error');
    } finally {
      setSavingSubnets(false);
    }
  }

  return (
    <div className="h-full min-h-0 flex flex-col overflow-hidden gap-4">
      <div className="shrink-0">
        <h1 className="text-lg sm:text-2xl font-semibold tracking-tight">Configuración del Sistema</h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          Motor MON-RED 2.0, perfiles SNMP cifrados, respaldo en caliente SQLite (`VACUUM INTO`), RBAC y seguridad de cuenta.
        </p>
      </div>

      <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-3 md:gap-4 overflow-hidden">
        {/* Section rail */}
        <nav className="shrink-0 flex md:flex-col gap-1 overflow-x-auto md:overflow-visible md:w-44 lg:w-52 pb-1 md:pb-0">
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            const active = settingsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSettingsTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-2 h-9 px-3 rounded-lg text-xs font-medium text-left cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Active panel scrolls internally */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-5 pr-1 [scrollbar-gutter:stable]">
      {settingsTab === 'instancia' && (
      <div className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Instancia Local MON-RED</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Versión {info?.version ?? '2.0.0'} · {info?.organization_name ?? ''}
              </p>
            </div>
          </div>
          {isAdmin && (
            <a
              href="/api/system/backup"
              className="h-8 px-3.5 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar respaldo en caliente (.db)
            </a>
          )}
        </div>

        {health && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Gauge className="w-4 h-4 text-emerald-500" />
              Salud del sistema
              <span
                className={`text-[10px] font-mono-num px-1.5 py-0.5 rounded ${
                  health.ok
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/15 text-rose-600'
                }`}
              >
                {health.ok ? 'OK' : 'Atención'}
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              <InfoBox
                label="Ciclo monitor"
                value={`${health.monitor.cycle_sec}s`}
                mono
              />
              <InfoBox
                label="Cola alertas"
                value={`${health.alerts.queue_pending} pend. · ${health.alerts.queue_failed} fallidas`}
                mono
              />
              <InfoBox
                label="BD"
                value={`${(health.database.size_bytes / 1024 / 1024).toFixed(2)} MB`}
                mono
              />
              <InfoBox
                label="Respaldo"
                value={
                  health.backup?.auto_enabled
                    ? health.backup.last_success_at
                      ? `OK ${formatDateTime(health.backup.last_success_at)}`
                      : 'Auto · sin éxito reciente'
                    : 'Manual / desactivado'
                }
              />
            </div>
          </div>
        )}

        {isAdmin && (
          <div className="rounded-xl border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck className="w-4 h-4 text-sky-500" />
                  Verificación previa (preflight)
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Comprueba migraciones, columnas críticas e integridad SQLite antes de confiar en
                  producción. También: <span className="font-mono-num">mon-red.exe --preflight</span>
                </p>
              </div>
              <button
                type="button"
                disabled={preflightBusy}
                onClick={async () => {
                  setPreflightBusy(true);
                  try {
                    const report = await api.runSystemPreflight();
                    setPreflight(report);
                    onToast(
                      report.ok
                        ? 'Preflight OK — esquema y migraciones coherentes'
                        : 'Preflight con fallos — revisa el detalle',
                      report.ok ? 'success' : 'error'
                    );
                  } catch (err) {
                    onToast(
                      err instanceof Error ? err.message : 'No se pudo ejecutar el preflight',
                      'error'
                    );
                  } finally {
                    setPreflightBusy(false);
                  }
                }}
                className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {preflightBusy ? 'Verificando…' : 'Verificar ahora'}
              </button>
            </div>
            {preflight && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num text-[var(--text-muted)]">
                  <span
                    className={`px-1.5 py-0.5 rounded ${
                      preflight.ok
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-rose-500/15 text-rose-600'
                    }`}
                  >
                    {preflight.ok ? 'OK' : 'FALLÓ'}
                  </span>
                  <span>
                    migraciones v{preflight.migration_version ?? '—'} / esperado v
                    {preflight.expected_migration_version}
                  </span>
                  <span>· app {preflight.app_version}</span>
                  <span>· {formatDateTime(preflight.checked_at)}</span>
                </div>
                <ul className="max-h-48 overflow-auto rounded-lg border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] text-[11px]">
                  {preflight.checks.map((c) => (
                    <li
                      key={c.id}
                      className="px-3 py-1.5 flex gap-2 justify-between items-start"
                    >
                      <span
                        className={
                          c.ok
                            ? 'text-emerald-600 dark:text-emerald-400 shrink-0'
                            : 'text-rose-600 shrink-0'
                        }
                      >
                        {c.ok ? 'OK' : 'FAIL'}
                      </span>
                      <span className="text-[var(--text-secondary)] text-right break-all">
                        {c.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {isAdmin && (
          <div className="rounded-xl border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <HardDrive className="w-4 h-4 text-amber-500" />
              Disco / mantenimiento
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Poda respaldos viejos y aplica retención de métricas/syslog. Para cachés de
              compilación usa{' '}
              <span className="font-mono-num">.\scripts\prune-disk.ps1 -BuildArtifacts</span>.
            </p>
            {diskUsage && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <InfoBox
                  label="BD"
                  value={`${(diskUsage.db_bytes / 1024 / 1024).toFixed(1)} MB`}
                  mono
                />
                <InfoBox
                  label="Backups auto"
                  value={`${(diskUsage.backups_bytes / 1024 / 1024).toFixed(1)} MB`}
                  mono
                />
                <InfoBox
                  label="Backups manual"
                  value={`${(diskUsage.backups_manual_bytes / 1024 / 1024).toFixed(1)} MB`}
                  mono
                />
                <InfoBox
                  label="Media"
                  value={`${(diskUsage.media_bytes / 1024 / 1024).toFixed(1)} MB`}
                  mono
                />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pruneBusy}
                onClick={async () => {
                  setPruneBusy(true);
                  try {
                    const r = await api.systemPrune({
                      backups_manual_keep: 3,
                      run_retention: true,
                      prune_auto_backups: true,
                    });
                    setDiskUsage(await api.diskUsage());
                    onToast(
                      `Poda OK — manual ${r.manual_removed}, auto ${r.auto_removed}${
                        r.retention_ran ? ', retención aplicada' : ''
                      }`,
                      'success'
                    );
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Error al podar', 'error');
                  } finally {
                    setPruneBusy(false);
                  }
                }}
                className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary cursor-pointer"
              >
                {pruneBusy ? 'Podando…' : 'Podar ahora'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (
                    !window.confirm(
                      '¿Preparar factory reset? Se escribirá un flag, se apagará el servidor. Luego ejecuta scripts\\factory-reset.ps1 -ConfirmYes (o rearranca). Se borra DB/media/backups tras archivar.'
                    )
                  ) {
                    return;
                  }
                  try {
                    const r = await api.localFactoryReset();
                    onToast(r.message ?? 'Apagando para factory reset…', 'info');
                  } catch (err) {
                    onToast(
                      err instanceof Error
                        ? err.message
                        : 'Solo disponible desde el servidor (localhost)',
                      'error'
                    );
                  }
                }}
                className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary inline-flex items-center gap-1.5 cursor-pointer text-rose-500 border-rose-500/30"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Preparar para otra empresa
              </button>
            </div>
          </div>
        )}

        {isAdmin && (
          <div className="rounded-xl border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Building2 className="w-4 h-4 text-amber-500" />
              Empresa / marca
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Nombre y logo de la empresa que usa esta instancia. Se muestran en el portal
              público de tickets, reportes e impresión. No cambia el nombre del producto{' '}
              <span className="font-medium text-[var(--text-secondary)]">MON-RED</span>.
              Referencia Ferrebloquera:{' '}
              <span className="font-mono-num">/branding/ferrebloquera-san-juan.jpg</span>
            </p>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <div className="w-16 h-16 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-center overflow-hidden shrink-0">
                {brandingHasLogo && (brandingMarkUrl || brandingLogoUrl) ? (
                  <img
                    src={`${brandingMarkUrl || brandingLogoUrl}?t=${Date.now()}`}
                    alt="Logo empresa"
                    className="w-full h-full object-contain p-1.5"
                  />
                ) : (
                  <ImagePlus className="w-5 h-5 text-[var(--text-muted)]" />
                )}
              </div>
              <div className="flex-1 space-y-2 w-full min-w-0">
                <label className="block text-[11px] text-[var(--text-muted)]">
                  Nombre comercial
                </label>
                <input
                  value={brandingName}
                  onChange={(e) => setBrandingName(e.target.value)}
                  placeholder="Ej. FERREBLOQUERA SAN JUAN C.A."
                  className="h-9 w-full px-3 rounded-lg text-xs input-field"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={brandingSaving || !brandingName.trim()}
                    onClick={async () => {
                      setBrandingSaving(true);
                      try {
                        const br = await api.setBranding({
                          display_name: brandingName.trim(),
                        });
                        setBrandingName(br.display_name);
                        setBrandingHasLogo(br.has_logo);
                        setBrandingLogoUrl(br.logo_url ?? null);
                        setBrandingMarkUrl(br.mark_url ?? br.logo_url ?? null);
                        if (info) {
                          setInfo({ ...info, organization_name: br.display_name });
                        }
                        onToast('Marca de empresa guardada', 'success');
                      } catch (err) {
                        onToast(
                          err instanceof Error ? err.message : 'No se pudo guardar',
                          'error'
                        );
                      } finally {
                        setBrandingSaving(false);
                      }
                    }}
                    className="h-8 px-3 rounded-lg text-xs font-medium btn-primary cursor-pointer disabled:opacity-50"
                  >
                    {brandingSaving ? 'Guardando…' : 'Guardar nombre'}
                  </button>
                  <label className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary inline-flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {brandingLogoBusy ? 'Subiendo…' : 'Subir logo'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      disabled={brandingLogoBusy}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setBrandingLogoBusy(true);
                        try {
                          const br = await api.uploadBrandingLogo(file);
                          setBrandingName(br.display_name);
                          setBrandingHasLogo(br.has_logo);
                          setBrandingLogoUrl(br.logo_url ?? null);
                          setBrandingMarkUrl(br.mark_url ?? br.logo_url ?? null);
                          onToast('Logo actualizado (mark + favicon generados)', 'success');
                        } catch (err) {
                          onToast(
                            err instanceof Error ? err.message : 'No se pudo subir el logo',
                            'error'
                          );
                        } finally {
                          setBrandingLogoBusy(false);
                        }
                      }}
                    />
                  </label>
                  {brandingHasLogo && (
                    <button
                      type="button"
                      disabled={brandingLogoBusy}
                      onClick={async () => {
                        setBrandingLogoBusy(true);
                        try {
                          const br = await api.deleteBrandingLogo();
                          setBrandingHasLogo(br.has_logo);
                          setBrandingLogoUrl(br.logo_url ?? null);
                          setBrandingMarkUrl(br.mark_url ?? null);
                          onToast('Logo eliminado', 'success');
                        } catch (err) {
                          onToast(
                            err instanceof Error ? err.message : 'No se pudo eliminar',
                            'error'
                          );
                        } finally {
                          setBrandingLogoBusy(false);
                        }
                      }}
                      className="h-8 px-3 rounded-lg text-xs font-medium btn-secondary cursor-pointer text-rose-500"
                    >
                      Quitar logo
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {isAdmin && (
          <div className="rounded-xl border border-[var(--border-hairline)] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Users className="w-4 h-4 text-emerald-500" />
              Reportes públicos (sin usuario)
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              URL del personal:{' '}
              <span className="font-mono-num">
                {typeof window !== 'undefined'
                  ? `${window.location.origin}/?mode=report`
                  : 'http://IP:8440/?mode=report'}
              </span>
              . Entra con PIN compartido (sin cuenta). Se registra IP y cruce con inventario si la IP
              coincide. Para historial y fotos usa rol Reportero.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`px-2 py-0.5 rounded-md ${
                  publicReportEnabled
                    ? 'bg-emerald-500/10 text-emerald-500'
                    : 'bg-zinc-500/10 text-[var(--text-muted)]'
                }`}
              >
                {publicReportEnabled ? 'Portal activo' : 'Portal apagado'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md ${
                  publicReportConfigured
                    ? 'bg-emerald-500/10 text-emerald-500'
                    : 'bg-amber-500/10 text-amber-500'
                }`}
              >
                {publicReportConfigured ? 'PIN configurado' : 'Falta definir PIN'}
              </span>
            </div>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={publicReportEnabled}
                onChange={(e) => setPublicReportEnabled(e.target.checked)}
                disabled={!publicReportConfigured && !publicReportPin.trim()}
              />
              Portal público activo
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={publicReportPin}
                onChange={(e) => setPublicReportPin(e.target.value)}
                placeholder={
                  publicReportConfigured ? 'Nuevo PIN (dejar vacío para no cambiar)' : 'PIN de acceso'
                }
                className="h-9 flex-1 px-3 rounded-lg text-xs input-field"
              />
              <button
                type="button"
                disabled={publicReportSaving}
                onClick={async () => {
                  setPublicReportSaving(true);
                  try {
                    await api.setPublicReportAdmin({
                      enabled: publicReportEnabled,
                      pin: publicReportPin.trim() || undefined,
                    });
                    setPublicReportPin('');
                    const pr = await api.getPublicReportAdmin();
                    setPublicReportConfigured(pr.pin_configured);
                    setPublicReportEnabled(pr.enabled);
                    onToast('Reportes públicos actualizados', 'success');
                  } catch (err) {
                    onToast(
                      err instanceof Error ? err.message : 'No se pudo guardar',
                      'error'
                    );
                  } finally {
                    setPublicReportSaving(false);
                  }
                }}
                className="h-9 px-3 rounded-lg text-xs font-medium btn-primary cursor-pointer"
              >
                {publicReportSaving ? 'Guardando…' : 'Guardar'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const url = `${window.location.origin}/?mode=report`;
                  try {
                    await navigator.clipboard.writeText(url);
                    onToast('URL copiada', 'success');
                  } catch {
                    onToast(url, 'info');
                  }
                }}
                className="h-9 px-3 rounded-lg text-xs font-medium btn-secondary cursor-pointer"
              >
                Copiar URL
              </button>
            </div>
          </div>
        )}

        {info && (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <InfoBox label="Base de datos" value={info.db_path} mono />
            <InfoBox
              label="Tamaño en disco"
              value={`${(info.db_size_bytes / 1024).toFixed(1)} KB`}
              mono
            />
            <InfoBox
              label="Motor de Sondeo"
              value={`${info.monitoring.max_concurrent_checks} hilos · ${info.monitoring.ping_count} pings · SNMP ${info.monitoring.snmp_interval_sec}s`}
              mono
            />
            <InfoBox
              label="Receptor Syslog UDP"
              value={info.syslog?.enabled ? `UDP :${info.syslog.udp_port} (${info.syslog.retention_days}d)` : 'Deshabilitado'}
              mono
            />
            <InfoBox
              label="Respaldo Automático"
              value={
                info.backup?.auto_enabled
                  ? `Cada ${info.backup.interval_hours}h (retiene ${info.backup.keep_count})`
                  : 'Deshabilitado'
              }
            />
            <InfoBox
              label="Retención de Muestras"
              value={`${info.monitoring.raw_retention_days} días (+ resumen anual)`}
            />
          </div>
        )}
      </div>
      )}

      {/* Scanner Subnets & Subnet Mask Config */}
      {settingsTab === 'subredes' && isAdmin && (
        <div className="surface-card rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Subredes y Máscara del Escáner de Red</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Configura subredes CIDR (hasta /19) o rangos exactos. Para tu LAN usa{' '}
                <code className="font-mono-num">10.10.0.0</code> →{' '}
                <code className="font-mono-num">10.10.10.255</code> (modo rango) o máscara{' '}
                <code className="font-mono-num">/20</code>.
              </p>
            </div>
          </div>

          {/* Saved Subnets */}
          <div className="flex flex-wrap gap-2">
            {subnets.length === 0 ? (
              <span className="text-xs text-[var(--text-muted)]">
                Aún no hay rangos guardados. Agrega uno abajo (quedará disponible en Auditoría Red).
              </span>
            ) : (
              subnets.map((s) => (
                <span
                  key={s}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs font-mono-num"
                >
                  {s}
                  {subnets.length > 1 && (
                    <button
                      type="button"
                      disabled={savingSubnets}
                      onClick={() => handleRemoveSubnet(s)}
                      className="text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                      title="Eliminar"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))
            )}
          </div>

          {/* Add CIDR or Range */}
          <form onSubmit={handleAddSubnet} className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-end gap-2.5">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">Modo</label>
              <select
                value={subnetMode}
                onChange={(e) => setSubnetMode(e.target.value as 'cidr' | 'range')}
                className="h-8 px-2.5 rounded-lg text-xs input-field"
              >
                <option value="cidr">Red + Máscara CIDR</option>
                <option value="range">Rango IP inicio - fin</option>
              </select>
            </div>

            {subnetMode === 'cidr' ? (
              <>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">IP de Red</label>
                  <input
                    required
                    value={cidrBase}
                    onChange={(e) => setCidrBase(e.target.value)}
                    placeholder="10.10.0.0"
                    className="h-8 w-36 px-2.5 rounded-lg text-xs font-mono-num input-field"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">Máscara</label>
                  <select
                    value={cidrMask}
                    onChange={(e) => setCidrMask(e.target.value)}
                    className="h-8 px-2.5 rounded-lg text-xs font-mono-num input-field"
                  >
                    <option value="24">/24 (255.255.255.0 · 254 IPs)</option>
                    <option value="23">/23 (255.255.254.0 · 510 IPs)</option>
                    <option value="22">/22 (255.255.252.0 · 1,022 IPs)</option>
                    <option value="21">/21 (255.255.248.0 · 2,046 IPs)</option>
                    <option value="20">/20 (255.255.240.0 · 4,094 IPs)</option>
                    <option value="19">/19 (255.255.224.0 · 8,190 IPs)</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">IP Inicial</label>
                  <input
                    required
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    placeholder="10.10.0.0"
                    className="h-8 w-36 px-2.5 rounded-lg text-xs font-mono-num input-field"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-[var(--text-muted)] mb-1">IP Final</label>
                  <input
                    required
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    placeholder="10.10.10.255"
                    className="h-8 w-36 px-2.5 rounded-lg text-xs font-mono-num input-field"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={savingSubnets}
              className="h-8 px-3.5 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {savingSubnets ? 'Guardando...' : 'Agregar rango'}
            </button>
          </form>
        </div>
      )}

      {/* Widget / Secondary Screen */}
      {settingsTab === 'widget' && (
      <div className="space-y-5">
      <div className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center">
              <Monitor className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Widget / Pantalla de pared (TV)</h2>
              <p className="text-xs text-[var(--text-muted)]">
                Vista kiosk solo con el contenido. Usa pantalla completa del navegador para ocultar barras en un segundo monitor o televisor.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={widgetEnabled}
              onChange={(e) => toggleWidgetEnabled(e.target.checked)}
            />
            Habilitar Widget
          </label>
        </div>

        {widgetEnabled && (
          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--text-secondary)]">Formato:</span>
              <select
                value={widgetPreset}
                onChange={(e) => {
                  const next = e.target.value as 'compact' | 'secondary';
                  setWidgetPreset(next);
                  localStorage.setItem('mon-red-widget-preset', next);
                }}
                className="h-8 px-2.5 rounded-lg text-xs input-field"
              >
                <option value="compact">Widget Compacto (400 × 560)</option>
                <option value="secondary">TV / Monitor secundario (fullscreen)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => launchWidget(widgetPreset)}
              className="h-8 px-3.5 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {widgetPreset === 'secondary' ? 'Abrir en TV / fullscreen' : 'Abrir Widget en vivo'}
            </button>
          </div>
        )}
      </div>

      <div className="surface-card rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Tv className="w-4 h-4 text-[var(--text-secondary)]" />
          <h2 className="text-sm font-semibold">Modo NOC / TV (wallboard operativo)</h2>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          El <strong className="text-[var(--text-secondary)] font-medium">Widget</strong> es un resumen compacto para TV.
          El <strong className="text-[var(--text-secondary)] font-medium">Modo NOC</strong> es el muro operativo con atención de incidentes, sonido y rotación de paneles en pantalla completa.
        </p>
        <p className="text-[11px] text-[var(--text-muted)]">
          Tip: en Brave/Chrome arrastrá la ventana al televisor y pulsá el botón de pantalla completa (o F11). Esc para salir.
        </p>
      </div>
      </div>
      )}

      {settingsTab === 'umbrales' && (
      <>
      <form onSubmit={handleSaveSla} className="surface-card rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Plazos de atención</h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Minutos para atender un incidente según su criticidad. El reloj se ve en el NOC y en la consola.
          </p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {(
            [
              ['critical', 'Crítico'],
              ['high', 'Alto'],
              ['warning', 'Aviso'],
              ['normal', 'Normal'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">{label}</span>
              <input
                type="number"
                min={1}
                max={10080}
                disabled={!isAdmin}
                value={sla[key]}
                onChange={(e) => setSla({ ...sla, [key]: Number(e.target.value) })}
                className="h-9 w-full px-3 rounded-lg text-xs input-field font-mono-num"
              />
            </label>
          ))}
        </div>
        {isAdmin && (
          <button
            type="submit"
            disabled={savingLimits === 'sla'}
            className="h-8 px-3 rounded-lg text-xs font-medium btn-primary cursor-pointer"
          >
            {savingLimits === 'sla' ? 'Guardando…' : 'Guardar plazos'}
          </button>
        )}
      </form>

      <form onSubmit={handleSaveServiceSla} className="surface-card rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold">SLA de tickets (mesa de servicio)</h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Minutos para atender un ticket según prioridad. Se muestra en la cola como chip en tiempo /
            vencido.
          </p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {(
            [
              ['critical', 'Crítica'],
              ['high', 'Alta'],
              ['medium', 'Media'],
              ['low', 'Baja'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)]">{label}</span>
              <input
                type="number"
                min={1}
                max={10080}
                disabled={!isAdmin}
                value={serviceSla[key]}
                onChange={(e) => setServiceSla({ ...serviceSla, [key]: Number(e.target.value) })}
                className="h-9 w-full px-3 rounded-lg text-xs input-field font-mono-num"
              />
            </label>
          ))}
        </div>
        {isAdmin && (
          <button
            type="submit"
            disabled={savingLimits === 'service-sla'}
            className="h-8 px-3 rounded-lg text-xs font-medium btn-primary cursor-pointer"
          >
            {savingLimits === 'service-sla' ? 'Guardando…' : 'Guardar SLA tickets'}
          </button>
        )}
      </form>

      <div className="surface-card rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Umbrales de telemetría</h2>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            CPU, RAM, disco, temperatura, tóner y batería. Un aviso abre incidente; el crítico sube la severidad.
          </p>
        </div>
        <div className="space-y-2">
          {thresholds.map((row) => (
            <div key={row.id} className="grid grid-cols-1 md:grid-cols-[1.2fr_repeat(2,0.8fr)_auto_auto] gap-2 items-end">
              <div>
                <div className="text-sm font-medium">{metricLabel(row.metric_key)}</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {row.comparison === 'lt' ? 'Alerta cuando baja de estos valores' : 'Alerta cuando sube de estos valores'}
                  {row.device_id ? ' · solo este equipo' : ' · toda la flota'}
                </div>
              </div>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Aviso</span>
                <input
                  type="number"
                  disabled={!isAdmin}
                  value={row.warn_value}
                  onChange={(e) =>
                    setThresholds((list) =>
                      list.map((item) => (item.id === row.id ? { ...item, warn_value: Number(e.target.value) } : item))
                    )
                  }
                  className="h-9 w-full px-3 rounded-lg text-xs input-field font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-[var(--text-secondary)]">Crítico</span>
                <input
                  type="number"
                  disabled={!isAdmin}
                  value={row.crit_value}
                  onChange={(e) =>
                    setThresholds((list) =>
                      list.map((item) => (item.id === row.id ? { ...item, crit_value: Number(e.target.value) } : item))
                    )
                  }
                  className="h-9 w-full px-3 rounded-lg text-xs input-field font-mono-num"
                />
              </label>
              <label className="inline-flex items-center gap-2 text-xs h-9">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={row.is_enabled === 1}
                  onChange={(e) =>
                    setThresholds((list) =>
                      list.map((item) => (item.id === row.id ? { ...item, is_enabled: e.target.checked ? 1 : 0 } : item))
                    )
                  }
                />
                Activo
              </label>
              {isAdmin && (
                <button
                  type="button"
                  disabled={savingLimits === row.id}
                  onClick={() => handleSaveThreshold(row)}
                  className="h-9 px-3 rounded-lg text-xs font-medium btn-secondary cursor-pointer"
                >
                  {savingLimits === row.id ? '…' : 'Guardar'}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
      </>
      )}

      {/* SNMP Profiles */}
      {settingsTab === 'snmp' && (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-[var(--text-secondary)]" />
            <h2 className="text-base font-semibold">Perfiles de Credenciales SNMP</h2>
          </div>
          {isAdmin && (
            <button
              onClick={() => setSnmpModal(true)}
              className="h-8 px-3 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo perfil SNMP
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {snmpProfiles.length === 0 ? (
            <div className="md:col-span-3 surface-card rounded-2xl p-6 text-center text-xs text-[var(--text-muted)]">
              Sin perfiles SNMP. Asigna un perfil v2c o v3 antes de habilitar SNMP en un equipo (ya no hay fallback a &quot;public&quot;).
            </div>
          ) : (
            snmpProfiles.map((p) => (
              <div key={p.id} className="surface-card rounded-2xl p-4 flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-medium">{p.name}</div>
                  <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                    SNMP {p.version}
                    {p.version === 'v3'
                      ? ` · ${p.v3_username || 'user'} · ${(p.v3_auth_protocol || 'sha1').toUpperCase()}${
                          p.v3_priv_protocol ? ` · ${(p.v3_priv_protocol || '').toUpperCase()}` : ' · authNoPriv'
                        }`
                      : ' · Comunidad cifrada'}
                    {` · :${p.port}`}
                  </div>
                </div>
                {isAdmin && (
                  <button
                    onClick={() => handleDeleteSnmp(p.id)}
                    className="p-1.5 text-rose-500 hover:bg-[var(--bg-hover)] rounded-md cursor-pointer"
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

      {/* Account Security & Active Sessions */}
      {settingsTab === 'seguridad' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-4">
          <form onSubmit={handleChangePassword} className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[var(--text-secondary)]" />
              <h2 className="text-sm font-semibold">Cambiar mi contraseña</h2>
            </div>
            <input
              required
              type="password"
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Contraseña actual"
              className="w-full h-9 px-3 rounded-lg text-xs input-field"
            />
            <input
              required
              minLength={8}
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="Nueva contraseña (mín. 8 caracteres)"
              className="w-full h-9 px-3 rounded-lg text-xs input-field"
            />
            <button type="submit" disabled={changingPw} className="h-8 px-4 rounded-lg text-xs btn-primary cursor-pointer">
              {changingPw ? 'Actualizando...' : 'Actualizar contraseña'}
            </button>
          </form>

          <div className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--text-secondary)]" />
                <h2 className="text-sm font-semibold">Autenticación MFA (TOTP)</h2>
              </div>
              <span
                className={`text-[11px] ${
                  mfaEnabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--text-muted)]'
                }`}
              >
                {mfaEnabled ? 'Activo' : 'Inactivo'}
              </span>
            </div>
            {!mfaEnabled && !mfaSetup && (
              <button
                type="button"
                disabled={mfaBusy}
                onClick={handleBeginMfa}
                className="h-8 px-4 rounded-lg text-xs btn-primary cursor-pointer"
              >
                {mfaBusy ? 'Generando…' : 'Activar MFA'}
              </button>
            )}
            {mfaSetup && (
              <form onSubmit={handleConfirmMfa} className="space-y-2">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Añade este secreto en Google Authenticator / Authy y confirma un código.
                </p>
                <div className="p-2 rounded-lg bg-[var(--bg-subtle)] font-mono-num text-xs break-all select-all">
                  {mfaSetup.secret}
                </div>
                <a
                  href={mfaSetup.otpauth_url}
                  className="text-[11px] text-[var(--accent-fg)] hover:underline break-all"
                >
                  Abrir enlace otpauth
                </a>
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Código de 6 dígitos"
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMfaSetup(null);
                      setMfaCode('');
                    }}
                    className="h-8 px-3 rounded-lg text-xs btn-secondary cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={mfaBusy}
                    className="h-8 px-4 rounded-lg text-xs btn-primary cursor-pointer"
                  >
                    Confirmar MFA
                  </button>
                </div>
              </form>
            )}
            {mfaEnabled && !mfaSetup && (
              <form onSubmit={handleDisableMfa} className="space-y-2">
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Código actual para desactivar"
                  className="w-full h-9 px-3 rounded-lg text-xs font-mono-num input-field"
                />
                <button
                  type="submit"
                  disabled={mfaBusy}
                  className="h-8 px-4 rounded-lg text-xs btn-secondary text-rose-500 cursor-pointer"
                >
                  Desactivar MFA
                </button>
              </form>
            )}
          </div>
        </div>

        <div className="surface-card rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-semibold">Mis sesiones activas ({sessions.length})</h2>
          <div className="divide-y divide-[var(--border-hairline)] text-xs max-h-48 overflow-y-auto">
            {sessions.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono-num text-[11px] truncate">
                    {s.client_ip || 'IP local'} · {s.user_agent?.slice(0, 38) || 'Navegador'}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Inicio: {formatDateTime(s.created_at)}
                  </div>
                </div>
                <button
                  onClick={() => handleRevokeSession(s.id)}
                  className="text-[11px] text-rose-500 hover:underline shrink-0 cursor-pointer"
                >
                  Revocar
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
      )}

      {/* Users & RBAC */}
      {settingsTab === 'usuarios' && (isAdmin ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--text-secondary)]" />
              <h2 className="text-base font-semibold">Usuarios y Roles</h2>
            </div>
            <button
              onClick={() => setNewUserModal(true)}
              className="h-8 px-3 rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo usuario
            </button>
          </div>

          <div className="surface-card rounded-2xl overflow-hidden">
            {users.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                No hay usuarios registrados.
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                  <tr className="border-b border-[var(--border-hairline)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-3 px-4">Usuario</th>
                    <th className="py-3 px-4">Nombre</th>
                    <th className="py-3 px-4">Rol</th>
                    <th className="py-3 px-4">Estado</th>
                    <th className="py-3 px-4">Último acceso</th>
                    <th className="py-3 px-4 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-[var(--bg-hover)]/40">
                      <td className="py-3 px-4 font-mono-num font-medium">{u.username}</td>
                      <td className="py-3 px-4">
                        <div>{u.full_name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{u.email || ''}</div>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          disabled={u.id === currentUser.id}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                          className="h-7 px-2 rounded-md text-xs input-field"
                        >
                          <option value="admin">Administrador</option>
                          <option value="technician">Técnico</option>
                          <option value="auditor">Auditor (solo lectura)</option>
                          <option value="reporter">Reportero (portal de tickets)</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] ${
                            u.is_active ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              u.is_active ? 'bg-emerald-500' : 'bg-zinc-400'
                            }`}
                          />
                          {u.is_active ? 'Activo' : 'Suspendido'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-[11px] text-[var(--text-muted)]">
                        {formatDateTime(u.last_login_at)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {u.id !== currentUser.id && (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => handleToggleActive(u)}
                              className="h-7 px-2.5 rounded-md text-[11px] btn-secondary cursor-pointer"
                            >
                              {u.is_active ? 'Suspender' : 'Activar'}
                            </button>
                            <button
                              onClick={() => handleDeleteUser(u)}
                              className="h-7 w-7 rounded-md btn-secondary inline-flex items-center justify-center text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
        </div>
      ) : (
        <div className="surface-card rounded-2xl p-6 flex items-center gap-3 text-xs text-[var(--text-secondary)]">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          Tu rol actual es <strong className="uppercase">{currentUser.role}</strong>. La gestión de usuarios y respaldos requiere rol Administrador.
        </div>
      ))}

        </div>
      </div>

      {/* Modal: New User */}
      <Modal open={newUserModal} onClose={() => setNewUserModal(false)} title="Crear usuario" maxWidth="max-w-md">
        <form onSubmit={handleCreateUser} className="space-y-4">
          <input required minLength={3} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Usuario (ej. jperez)" className="w-full h-9 px-3 rounded-lg text-sm input-field" />
          <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nombre completo" className="w-full h-9 px-3 rounded-lg text-sm input-field" />
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Correo (opcional)" className="w-full h-9 px-3 rounded-lg text-sm input-field" />
          <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full h-9 px-3 rounded-lg text-sm input-field">
            <option value="technician">Técnico (gestiona equipos y acceso remoto)</option>
            <option value="auditor">Auditor (solo lectura y reportes)</option>
            <option value="reporter">Reportero (reporta fallas desde el portal)</option>
            <option value="admin">Administrador (control total)</option>
          </select>
          <input required minLength={8} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Contraseña temporal (mín. 8 caracteres)" className="w-full h-9 px-3 rounded-lg text-sm input-field" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewUserModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">Cancelar</button>
            <button type="submit" disabled={saving} className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">{saving ? 'Creando...' : 'Crear usuario'}</button>
          </div>
        </form>
      </Modal>

      {/* Modal: New SNMP Profile */}
      <Modal
        open={snmpModal}
        onClose={() => setSnmpModal(false)}
        title={snmpVersion === 'v3' ? 'Nuevo perfil SNMPv3' : 'Nuevo perfil SNMP v2c'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateSnmp} className="space-y-4">
          <input
            required
            value={snmpName}
            onChange={(e) => setSnmpName(e.target.value)}
            placeholder="Ej. Core MikroTik / Switches"
            className="w-full h-9 px-3 rounded-lg text-sm input-field"
          />
          <select
            value={snmpVersion}
            onChange={(e) => setSnmpVersion(e.target.value as 'v2c' | 'v3')}
            className="w-full h-9 px-3 rounded-lg text-sm input-field"
          >
            <option value="v2c">SNMP v2c (comunidad)</option>
            <option value="v3">SNMP v3 (USM)</option>
          </select>
          {snmpVersion === 'v2c' ? (
            <input
              required
              type="password"
              value={snmpComm}
              onChange={(e) => setSnmpComm(e.target.value)}
              placeholder="Comunidad SNMP (no uses public)"
              className="w-full h-9 px-3 rounded-lg text-sm font-mono-num input-field"
            />
          ) : (
            <>
              <input
                required
                value={snmpV3User}
                onChange={(e) => setSnmpV3User(e.target.value)}
                placeholder="Usuario USM"
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              />
              <select
                value={snmpV3Proto}
                onChange={(e) => setSnmpV3Proto(e.target.value)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              >
                <option value="sha1">Auth SHA-1</option>
                <option value="sha256">Auth SHA-256</option>
                <option value="md5">Auth MD5</option>
              </select>
              <input
                required
                minLength={8}
                type="password"
                value={snmpV3Pass}
                onChange={(e) => setSnmpV3Pass(e.target.value)}
                placeholder="Contraseña auth (mín. 8)"
                className="w-full h-9 px-3 rounded-lg text-sm font-mono-num input-field"
              />
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={snmpV3Priv}
                  onChange={(e) => setSnmpV3Priv(e.target.checked)}
                />
                Privacidad (authPriv)
              </label>
              {snmpV3Priv && (
                <>
                  <select
                    value={snmpV3PrivProto}
                    onChange={(e) => setSnmpV3PrivProto(e.target.value as 'aes128' | 'des')}
                    className="w-full h-9 px-3 rounded-lg text-sm input-field"
                  >
                    <option value="aes128">AES-128-CFB</option>
                    <option value="des">DES-CBC (legado)</option>
                  </select>
                  <input
                    required
                    minLength={8}
                    type="password"
                    value={snmpV3PrivPass}
                    onChange={(e) => setSnmpV3PrivPass(e.target.value)}
                    placeholder="Contraseña priv (mín. 8)"
                    className="w-full h-9 px-3 rounded-lg text-sm font-mono-num input-field"
                  />
                </>
              )}
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSnmpModal(false)}
              className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer"
            >
              Cancelar
            </button>
            <button type="submit" className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">
              Guardar perfil
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function InfoBox({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
      <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
      <div className={`mt-1 font-medium truncate ${mono ? 'font-mono-num' : ''}`} title={value}>
        {value}
      </div>
    </div>
  );
}
