import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Building2,
  Database,
  Download,
  ExternalLink,
  Gauge,
  HardDrive,
  KeyRound,
  Monitor,
  Network,
  Plus,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Tv,
  Upload,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  AuthUser,
  CompanyProfile,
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
  RoleDto,
  PermissionDef,
} from '../../types';
import { hasPermission } from '../../types';
import { Button, IconButton } from '../../components/ui/Button';
import { Field, TextInput } from '../../components/ui/Field';
import { formatDateTime, Modal } from '../../components/ui/Primitives';
import {
  DataCard,
  DataList,
  DataRow,
  DataTableSurface,
  OperateRow,
  PageHeader,
  PanelShell,
} from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import { RolesPermissionsPanel } from './RolesPermissionsPanel';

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
  onOrganizationChange,
  onProductNameChange,
  onSystemLogoChange,
}: {
  currentUser: AuthUser;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onOrganizationChange?: (name: string) => void;
  onProductNameChange?: (name: string) => void;
  onSystemLogoChange?: (has: boolean, version: string | null) => void;
}) {
  const isAdmin = hasPermission(currentUser, 'settings.manage');
  const canManageUsers = hasPermission(currentUser, 'users.manage');
  const canManageRoles = hasPermission(currentUser, 'roles.manage');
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
  const [criticalIpLimit, setCriticalIpLimit] = useState(3);
  const [criticalMacLimit, setCriticalMacLimit] = useState(3);
  const [criticalWindowHours, setCriticalWindowHours] = useState(24);
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [permissionUser, setPermissionUser] = useState<UserRow | null>(null);
  const [permissionCatalog, setPermissionCatalog] = useState<PermissionDef[]>([]);
  const [permissionEffects, setPermissionEffects] = useState<Record<string, 'inherit' | 'grant' | 'deny'>>({});
  const [permissionSaving, setPermissionSaving] = useState(false);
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

  // Política de sesiones (admin): al login cerrar otras sesiones del mismo usuario
  const [singleSessionOnLogin, setSingleSessionOnLogin] = useState(false);
  const [sessionPolicySaving, setSessionPolicySaving] = useState(false);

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
  const [cidrMask, setCidrMask] = useState('22');
  const [rangeStart, setRangeStart] = useState('10.10.1.0');
  const [rangeEnd, setRangeEnd] = useState('10.10.4.255');
  const [savingSubnets, setSavingSubnets] = useState(false);

  type SettingsTab =
    | 'instancia'
    | 'empresa'
    | 'umbrales'
    | 'snmp'
    | 'subredes'
    | 'widget'
    | 'seguridad'
    | 'usuarios'
    | 'reportes'
    | 'roles';
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('instancia');

  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [companyDraft, setCompanyDraft] = useState({
    name: 'Organización',
    product_name: '',
    legal_name: '',
    tax_id: '',
    address: '',
    city: '',
    phone: '',
    email: '',
    website: '',
    report_footer: '',
  });
  const [companySaving, setCompanySaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [systemLogoBusy, setSystemLogoBusy] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const systemLogoInputRef = useRef<HTMLInputElement>(null);

  const settingsTabs = useMemo(
    () =>
      (
        [
          { id: 'instancia' as const, label: 'Instancia', icon: Database },
          { id: 'empresa' as const, label: 'Empresa', icon: Building2 },
          { id: 'umbrales' as const, label: 'Umbrales / SLA', icon: Gauge },
          { id: 'snmp' as const, label: 'SNMP', icon: Network },
          ...(isAdmin
            ? [{ id: 'subredes' as const, label: 'Subredes', icon: Activity }]
            : []),
          { id: 'widget' as const, label: 'Widget / TV', icon: Monitor },
          { id: 'seguridad' as const, label: 'Seguridad', icon: ShieldCheck },
          ...(isAdmin
            ? [{ id: 'reportes' as const, label: 'Reportes', icon: ShieldAlert }]
            : []),
          ...(canManageUsers
            ? [{ id: 'usuarios' as const, label: 'Usuarios', icon: Users }]
            : []),
          ...(canManageRoles
            ? [{ id: 'roles' as const, label: 'Roles y permisos', icon: Shield }]
            : []),
        ] as const
      ),
    [isAdmin, canManageUsers, canManageRoles]
  );

  useEffect(() => {
    if (!isAdmin && settingsTab === 'subredes') setSettingsTab('instancia');
  }, [isAdmin, settingsTab]);

  useEffect(() => {
    if (settingsTab !== 'usuarios' || !canManageUsers) return;
    api.listRoles()
      .then(setRoles)
      .catch(() => undefined);
  }, [settingsTab, canManageUsers]);

  useEffect(() => {
    if (settingsTab !== 'empresa') return;
    api
      .getCompanyProfile()
      .then((profile) => {
        setCompany(profile);
        setCompanyDraft({
          name: profile.name || 'Organización',
          product_name: profile.product_name || '',
          legal_name: profile.legal_name || '',
          tax_id: profile.tax_id || '',
          address: profile.address || '',
          city: profile.city || '',
          phone: profile.phone || '',
          email: profile.email || '',
          website: profile.website || '',
          report_footer: profile.report_footer || '',
        });
        if (profile.name) onOrganizationChange?.(profile.name);
        onProductNameChange?.(profile.product_name?.trim() || 'MON-RED');
        onSystemLogoChange?.(
          Boolean(profile.has_system_logo),
          profile.updated_at ?? null
        );
      })
      .catch(() => undefined);
  }, [settingsTab, onOrganizationChange, onProductNameChange, onSystemLogoChange]);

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
    const qs = preset === 'secondary' ? '/widget?fs=1' : '/widget';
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
      if (canManageUsers) {
        setUsers(await api.listUsers());
        try {
          setRoles(await api.listRoles());
        } catch {
          setRoles([]);
        }
      }
      if (isAdmin) {
        try {
          setDiskUsage(await api.diskUsage());
        } catch {
          setDiskUsage(null);
        }
        try {
          const pr = await api.getPublicReportAdmin();
          setPublicReportEnabled(pr.enabled);
          setPublicReportConfigured(pr.pin_configured);
          setCriticalIpLimit(pr.critical_ip_limit ?? 3);
          setCriticalMacLimit(pr.critical_mac_limit ?? 3);
          setCriticalWindowHours(pr.critical_window_hours ?? 24);
        } catch {
          /* ignore */
        }
        try {
          const pol = await api.getSessionPolicy();
          setSingleSessionOnLogin(!!pol.single_session_on_login);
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
  }, [isAdmin, canManageUsers]);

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
        onToast('IP inicial o final inválida. Ejemplo: 10.10.1.0 → 10.10.4.255', 'error');
        return;
      }
      const toInt = (ip: string) =>
        ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
      const count = toInt(rangeEnd.trim()) - toInt(rangeStart.trim()) + 1;
      if (count < 1) {
        onToast('La IP final debe ser mayor o igual a la inicial', 'error');
        return;
      }
      if (count > 1024) {
        onToast(
          `Máximo 1024 IPs por destino (${count} en este rango). Parte p. ej. 10.10.1.0-10.10.4.255 y 10.10.5.0-10.10.8.255.`,
          'error'
        );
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

  async function handleSaveCompany() {
    if (!isAdmin || !companyDraft.name.trim()) return;
    setCompanySaving(true);
    try {
      const saved = await api.updateCompanyProfile({
        name: companyDraft.name.trim(),
        product_name: companyDraft.product_name.trim(),
        legal_name: companyDraft.legal_name.trim(),
        tax_id: companyDraft.tax_id.trim(),
        address: companyDraft.address.trim(),
        city: companyDraft.city.trim(),
        phone: companyDraft.phone.trim(),
        email: companyDraft.email.trim(),
        website: companyDraft.website.trim(),
        report_footer: companyDraft.report_footer.trim(),
      });
      setCompany(saved);
      onOrganizationChange?.(saved.name);
      onProductNameChange?.(saved.product_name?.trim() || 'MON-RED');
      onToast('Datos de empresa guardados', 'success');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'No se pudo guardar la empresa',
        'error'
      );
    } finally {
      setCompanySaving(false);
    }
  }

  const activeTabLabel =
    settingsTabs.find((t) => t.id === settingsTab)?.label ?? 'Configuración';

  return (
    <PageRoot>
      {/* Desktop only — phone topbar already shows «Sistema» */}
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Configuración del Sistema"
          subtitle="Motor MON-RED 2.0, PostgreSQL, respaldos cifrados (pg_dump), perfiles SNMP cifrados, RBAC y seguridad de cuenta."
        />
      </div>

      <PageSituation
        variant="strip"
        eyebrow={activeTabLabel}
        title={
          health
            ? health.ok
              ? 'Instancia operativa'
              : 'Revisar salud del motor'
            : info?.organization_name ?? 'Configuración'
        }
        detail={
          info
            ? `v${info.version}${info.organization_name ? ` · ${info.organization_name}` : ''}`
            : 'Cargando instancia local…'
        }
      />

      <div className="md:flex-1 md:min-h-0 min-w-0 flex flex-col md:flex-row gap-3 md:gap-3.5 md:overflow-hidden">
        {/* Section: SelectMenu on phone, scroll rail on md+ */}
        <div className="md:hidden shrink-0">
          <SelectMenu
            label="Sección"
            value={settingsTab}
            onChange={setSettingsTab}
            className="w-full [&>button]:w-full"
            options={settingsTabs.map((tab) => ({ id: tab.id, label: tab.label }))}
          />
        </div>
        <nav className="hidden md:flex shrink-0 flex-col gap-1 overflow-visible md:w-44 lg:w-52">
          {settingsTabs.map((tab) => {
            const Icon = tab.icon;
            const active = settingsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSettingsTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-2 h-9 px-3 rounded-[var(--radius-control)] text-[length:var(--type-caption)] font-medium text-left cursor-pointer transition-colors ${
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
        <div className="md:flex-1 md:min-h-0 min-w-0 md:overflow-y-auto overscroll-contain space-y-3 md:pr-1 md:[scrollbar-gutter:stable] phone-tab-pad md:pb-0">
      {settingsTab === 'instancia' && (
      <div className="surface-card rounded-[var(--radius-panel)] overflow-hidden divide-y divide-[var(--border-hairline)]">
        <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <div className="min-w-0 leading-none">
              <h2 className="text-[length:var(--type-body)] font-semibold truncate">Instancia local</h2>
              <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5 truncate">
                v{info?.version ?? '2.0.0'}
                {info?.organization_name ? ` · ${info.organization_name}` : ''}
              </p>
            </div>
          </div>
          {isAdmin && (
            <Button href="/api/system/backup" variant="primary" size="sm" className="shrink-0">
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Descargar respaldo</span>
              <span className="sm:hidden">Respaldo</span>
            </Button>
          )}
        </div>

        {health && (
          <div className="px-3 py-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[length:var(--type-label)] font-semibold">
              <Gauge className="w-3.5 h-3.5 text-[var(--status-ok-fg)]" />
              Salud
              <span className={`status-chip ${health.ok ? 'status-chip-ok' : 'status-chip-danger'}`}>
                {health.ok ? 'OK' : 'Atención'}
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
              <InfoBox label="Ciclo monitor" value={`${health.monitor.cycle_sec}s`} mono />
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
          <div className="px-3 py-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[length:var(--type-label)] font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-info-fg)]" />
                  Preflight
                </div>
                <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
                  Migraciones e integridad PostgreSQL · <span className="font-mono-num">mon-red.exe --preflight</span>
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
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
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {preflightBusy ? 'Verificando…' : 'Verificar'}
              </Button>
            </div>
            {preflight && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                  <span className={`status-chip ${preflight.ok ? 'status-chip-ok' : 'status-chip-danger'}`}>
                    {preflight.ok ? 'OK' : 'FALLÓ'}
                  </span>
                  <span>
                    v{preflight.migration_version ?? '—'}/{preflight.expected_migration_version}
                  </span>
                  <span>· {preflight.app_version}</span>
                  <span>· {formatDateTime(preflight.checked_at)}</span>
                </div>
                <ul className="max-h-40 overflow-auto rounded-[var(--radius-control)] bg-[var(--bg-subtle)] divide-y divide-[var(--border-hairline)] text-[length:var(--type-caption)]">
                  {preflight.checks.map((c) => (
                    <li key={c.id} className="px-2.5 py-1 flex gap-2 justify-between items-start">
                      <span
                        className={
                          c.ok
                            ? 'text-[var(--status-ok-fg)] shrink-0'
                            : 'text-[var(--status-danger-fg)] shrink-0'
                        }
                      >
                        {c.ok ? 'OK' : 'FAIL'}
                      </span>
                      <span className="text-[var(--text-secondary)] text-right break-all">{c.detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {isAdmin && (
          <div className="px-3 py-2.5 space-y-1.5">
            <div className="flex items-center gap-1.5 text-[length:var(--type-label)] font-semibold">
              <HardDrive className="w-3.5 h-3.5 text-[var(--status-warn-fg)]" />
              Disco / mantenimiento
            </div>
            <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)]">
              «Podar ahora» = respaldos/retención. Caches de compilación (GB): doble clic{' '}
              <span className="font-mono-num">Limpiar-caches-MON-RED.cmd</span> · guía{' '}
              <span className="font-mono-num">docs/ARRANQUE-Y-LIMPIEZA.md</span>.
            </p>
            {diskUsage && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <InfoBox label="BD" value={`${(diskUsage.db_bytes / 1024 / 1024).toFixed(1)} MB`} mono />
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
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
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
              >
                {pruneBusy ? 'Podando…' : 'Podar ahora'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-[var(--status-danger-fg)] hover:text-[var(--status-danger-fg)]"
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
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Factory reset…
              </Button>
            </div>
          </div>
        )}

        {info && (
          <div className="px-3 py-2.5 grid grid-cols-2 lg:grid-cols-3 gap-1.5">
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
        <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[length:var(--type-body)] font-semibold">
                Subredes y Máscara del Escáner de Red
              </h2>
              <p className="md:hidden text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Subredes CIDR o rangos IP para el escáner.
              </p>
              <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Máximo <strong>1024 IPs por destino</strong> (anti-saturación de red/CPU). CIDR hasta{' '}
                <code className="font-mono-num">/22</code>. LAN grande: varios rangos, p. ej.{' '}
                <code className="font-mono-num">10.10.1.0-10.10.4.255</code>,{' '}
                <code className="font-mono-num">10.10.5.0-10.10.8.255</code>,{' '}
                <code className="font-mono-num">10.10.9.0-10.10.10.255</code>.
              </p>
            </div>
          </div>

          {/* Saved Subnets */}
          <div className="flex flex-wrap gap-1.5">
            {subnets.length === 0 ? (
              <span className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Aún no hay rangos guardados. Agrega uno abajo (quedará disponible en Auditoría Red).
              </span>
            ) : (
              subnets.map((s) => (
                <div
                  key={s}
                  className="inline-flex items-center gap-1 pl-2.5 pr-0.5 h-11 md:h-7 rounded-[var(--radius-control)] md:rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[length:var(--type-label)] md:text-[length:var(--type-caption)] font-mono-num"
                >
                  <span className="truncate max-w-[14rem]">{s}</span>
                  {subnets.length > 1 && (
                    <IconButton
                      label={`Eliminar ${s}`}
                      size="sm"
                      disabled={savingSubnets}
                      onClick={() => handleRemoveSubnet(s)}
                      className="!h-9 !w-9 md:!h-6 md:!w-6 hover:text-[var(--status-danger-fg)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Add CIDR or Range */}
          <form
            onSubmit={handleAddSubnet}
            className="pt-3 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3"
          >
            <Field label="Modo" className="w-full sm:w-auto">
              <SelectMenu
                label="Modo de subred"
                value={subnetMode}
                onChange={(id) => setSubnetMode(id as 'cidr' | 'range')}
                className="w-full sm:w-auto"
                options={[
                  { id: 'cidr', label: 'Red + Máscara CIDR' },
                  { id: 'range', label: 'Rango IP inicio - fin' },
                ]}
              />
            </Field>

            {subnetMode === 'cidr' ? (
              <>
                <Field label="IP de Red" className="w-full sm:w-36">
                  <TextInput
                    required
                    value={cidrBase}
                    onChange={(e) => setCidrBase(e.target.value)}
                    placeholder="10.10.0.0"
                    className="font-mono-num"
                  />
                </Field>
                <Field label="Máscara" className="w-full sm:w-auto">
                  <SelectMenu
                    label="Máscara CIDR"
                    value={cidrMask}
                    onChange={setCidrMask}
                    className="w-full sm:w-auto font-mono-num"
                    options={[
                      { id: '24', label: '/24 · 254 IPs' },
                      { id: '23', label: '/23 · 510 IPs' },
                      { id: '22', label: '/22 · 1.022 IPs (máx.)' },
                    ]}
                  />
                </Field>
              </>
            ) : (
              <>
                <Field label="IP Inicial" className="w-full sm:w-36">
                  <TextInput
                    required
                    value={rangeStart}
                    onChange={(e) => setRangeStart(e.target.value)}
                    placeholder="10.10.0.0"
                    className="font-mono-num"
                  />
                </Field>
                <Field label="IP Final" className="w-full sm:w-36">
                  <TextInput
                    required
                    value={rangeEnd}
                    onChange={(e) => setRangeEnd(e.target.value)}
                    placeholder="10.10.10.255"
                    className="font-mono-num"
                  />
                </Field>
              </>
            )}

            <Button type="submit" variant="primary" size="sm" disabled={savingSubnets}>
              <Plus className="w-3.5 h-3.5" />
              {savingSubnets ? 'Guardando...' : 'Agregar rango'}
            </Button>
          </form>
        </div>
      )}

      {/* Widget / Secondary Screen */}
      {settingsTab === 'widget' && (
      <div className="space-y-3">
      <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Monitor className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <div className="min-w-0 leading-none">
              <h2 className="text-[length:var(--type-body)] font-semibold">Widget / TV</h2>
              <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
                Vista kiosk solo con el contenido. Usa pantalla completa del navegador para ocultar barras en un segundo monitor o televisor.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-[length:var(--type-label)] font-medium cursor-pointer h-11 md:h-7">
            <input
              type="checkbox"
              checked={widgetEnabled}
              onChange={(e) => toggleWidgetEnabled(e.target.checked)}
            />
            Habilitar Widget
          </label>
        </div>

        {widgetEnabled && (
          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:flex-wrap sm:items-end justify-between gap-3">
            <Field label="Formato" className="w-full sm:w-auto min-w-0">
              <SelectMenu
                label="Formato del widget"
                value={widgetPreset}
                onChange={(id) => {
                  const next = id as 'compact' | 'secondary';
                  setWidgetPreset(next);
                  localStorage.setItem('mon-red-widget-preset', next);
                }}
                className="w-full sm:w-auto max-w-full"
                options={[
                  { id: 'compact', label: 'Widget compacto (400 × 560)' },
                  { id: 'secondary', label: 'TV / monitor secundario' },
                ]}
              />
            </Field>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => launchWidget(widgetPreset)}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {widgetPreset === 'secondary' ? 'Abrir en TV / fullscreen' : 'Abrir Widget en vivo'}
            </Button>
          </div>
        )}
      </div>

      <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-1.5">
        <div className="flex items-center gap-2">
          <Tv className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <h2 className="text-[length:var(--type-body)] font-semibold">Modo NOC / TV</h2>
        </div>
        <p className="md:hidden text-[length:var(--type-caption)] text-[var(--text-muted)]">
          Widget = resumen TV · NOC = muro operativo a pantalla completa.
        </p>
        <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)]">
          El <strong className="text-[var(--text-secondary)] font-medium">Widget</strong> es un resumen compacto para TV.
          El <strong className="text-[var(--text-secondary)] font-medium">Modo NOC</strong> es el muro operativo con atención de incidentes, sonido y rotación de paneles en pantalla completa.
        </p>
        <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)]">
          Tip: en Brave/Chrome arrastrá la ventana al televisor y pulsá el botón de pantalla completa (o F11). Esc para salir.
        </p>
      </div>
      </div>
      )}

      {settingsTab === 'empresa' && (
        <div className="surface-card rounded-[var(--radius-panel)] overflow-hidden divide-y divide-[var(--border-hairline)]">
          <div className="px-3 py-2.5 flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <div className="min-w-0 leading-none">
                <h2 className="text-[length:var(--type-body)] font-semibold truncate">
                  Datos de la empresa
                </h2>
                <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
                  Motor: MON-RED. Aquí defines la empresa cliente y el nombre del sistema
                  en esta instalación (nombre comercial; el motor sigue siendo MON-RED).
                </p>
              </div>
            </div>
            {isAdmin && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="shrink-0 hidden md:inline-flex"
                disabled={companySaving || !companyDraft.name.trim()}
                onClick={() => void handleSaveCompany()}
              >
                {companySaving ? 'Guardando…' : 'Guardar empresa'}
              </Button>
            )}
          </div>

          <div className="px-3 py-3 pb-24 md:pb-3 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
              {/* Logo empresa (cliente) */}
              <div className="space-y-2">
                <div className="text-[length:var(--type-label)] font-semibold">Logo de la empresa</div>
                <div className="aspect-square w-full max-w-[140px] rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-muted)] flex items-center justify-center overflow-hidden">
                  {company?.has_logo ? (
                    <img
                      src={api.companyLogoUrl(company.updated_at)}
                      alt={`Logo ${companyDraft.name || 'empresa'}`}
                      className="max-w-full max-h-full object-contain p-2"
                    />
                  ) : (
                    <span className="text-[length:var(--type-caption)] text-[var(--text-muted)] px-2 text-center">
                      Sin logo
                    </span>
                  )}
                </div>
                {isAdmin && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      disabled={logoBusy}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setLogoBusy(true);
                        try {
                          if (file.size > 10 * 1024 * 1024) {
                            throw new Error('La imagen supera 10 MB. Comprime o usa otra más liviana.');
                          }
                          const saved = await api.uploadCompanyLogo(file);
                          setCompany(saved);
                          onToast('Logo de empresa actualizado', 'success');
                        } catch (err) {
                          const raw = err instanceof Error ? err.message : 'No se pudo subir el logo';
                          const msg =
                            /failed to fetch|networkerror|load failed/i.test(raw)
                              ? 'No se pudo subir el logo (conexión o archivo demasiado grande). Prueba PNG/JPG bajo 5 MB.'
                              : raw;
                          onToast(msg, 'error');
                        } finally {
                          setLogoBusy(false);
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={logoBusy}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {logoBusy ? 'Subiendo…' : 'Subir'}
                    </Button>
                    {company?.has_logo && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={logoBusy}
                        onClick={async () => {
                          setLogoBusy(true);
                          try {
                            const saved = await api.deleteCompanyLogo();
                            setCompany(saved);
                            onToast('Logo de empresa eliminado', 'success');
                          } catch (err) {
                            onToast(
                              err instanceof Error ? err.message : 'No se pudo eliminar el logo',
                              'error'
                            );
                          } finally {
                            setLogoBusy(false);
                          }
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Quitar
                      </Button>
                    )}
                  </div>
                )}
                <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                  Cliente / informes (RIF, portada).
                </p>
              </div>

              {/* Logo sistema / departamento */}
              <div className="space-y-2">
                <div className="text-[length:var(--type-label)] font-semibold">Logo del sistema</div>
                <div className="aspect-square w-full max-w-[140px] rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-muted)] flex items-center justify-center overflow-hidden">
                  <img
                    src={
                      company?.has_system_logo
                        ? api.systemLogoUrl(company.updated_at)
                        : api.engineLogoUrl()
                    }
                    alt={companyDraft.product_name.trim() || 'MON-RED'}
                    className="max-w-[80%] max-h-[80%] object-contain"
                  />
                </div>
                {isAdmin && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={systemLogoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      disabled={systemLogoBusy}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setSystemLogoBusy(true);
                        try {
                          if (file.size > 10 * 1024 * 1024) {
                            throw new Error('La imagen supera 10 MB. Comprime o usa otra más liviana.');
                          }
                          const saved = await api.uploadSystemLogo(file);
                          setCompany(saved);
                          onSystemLogoChange?.(true, saved.updated_at ?? null);
                          onToast('Logo del sistema actualizado', 'success');
                        } catch (err) {
                          const raw = err instanceof Error ? err.message : 'No se pudo subir el logo';
                          const msg =
                            /failed to fetch|networkerror|load failed/i.test(raw)
                              ? 'No se pudo subir el logo (conexión o archivo demasiado grande). Prueba PNG/JPG bajo 5 MB.'
                              : raw;
                          onToast(msg, 'error');
                        } finally {
                          setSystemLogoBusy(false);
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={systemLogoBusy}
                      onClick={() => systemLogoInputRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {systemLogoBusy ? 'Subiendo…' : 'Subir'}
                    </Button>
                    {company?.has_system_logo && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={systemLogoBusy}
                        onClick={async () => {
                          setSystemLogoBusy(true);
                          try {
                            const saved = await api.deleteSystemLogo();
                            setCompany(saved);
                            onSystemLogoChange?.(false, saved.updated_at ?? null);
                            onToast('Logo del sistema quitado (vuelve MON-RED)', 'success');
                          } catch (err) {
                            onToast(
                              err instanceof Error ? err.message : 'No se pudo eliminar el logo',
                              'error'
                            );
                          } finally {
                            setSystemLogoBusy(false);
                          }
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Quitar
                      </Button>
                    )}
                  </div>
                )}
                <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                  Departamento / panel. Sin cargar = motor MON-RED.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
              <Field
                label="Nombre del sistema"
                className="md:col-span-2"
                hint="Nombre visible en pantalla e informes. Motor siempre MON-RED. Vacío = MON-RED."
              >
                <TextInput
                  value={companyDraft.product_name}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, product_name: e.target.value }))
                  }
                  placeholder="Nombre de la instalación"
                />
              </Field>
              <Field label="Nombre de la empresa (informes)" className="md:col-span-2">
                <TextInput
                  value={companyDraft.name}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, name: e.target.value }))
                  }
                  placeholder="Grupo San Juan C.A."
                />
              </Field>
              <Field label="Razón social">
                <TextInput
                  value={companyDraft.legal_name}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, legal_name: e.target.value }))
                  }
                  placeholder="Razón social completa"
                />
              </Field>
              <Field label="RIF / NIT">
                <TextInput
                  value={companyDraft.tax_id}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, tax_id: e.target.value }))
                  }
                  placeholder="J-XXXXXXXX-X"
                />
              </Field>
              <Field label="Dirección" className="sm:col-span-2">
                <TextInput
                  value={companyDraft.address}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, address: e.target.value }))
                  }
                  placeholder="Av. Principal, Edificio…"
                />
              </Field>
              <Field label="Ciudad / Sede">
                <TextInput
                  value={companyDraft.city}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, city: e.target.value }))
                  }
                />
              </Field>
              <Field label="Teléfono">
                <TextInput
                  type="tel"
                  inputMode="tel"
                  value={companyDraft.phone}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, phone: e.target.value }))
                  }
                />
              </Field>
              <Field label="Correo">
                <TextInput
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={companyDraft.email}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, email: e.target.value }))
                  }
                />
              </Field>
              <Field label="Sitio web">
                <TextInput
                  value={companyDraft.website}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, website: e.target.value }))
                  }
                  placeholder="https://"
                />
              </Field>
              <Field label="Pie de informe" className="md:col-span-2">
                <TextInput
                  value={companyDraft.report_footer}
                  disabled={!isAdmin}
                  onChange={(e) =>
                    setCompanyDraft((d) => ({ ...d, report_footer: e.target.value }))
                  }
                  placeholder="Documento confidencial — uso interno"
                />
              </Field>
            </div>
          </div>
          {isAdmin && (
            <div className="md:hidden sticky bottom-0 z-10 -mx-3 px-3 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[var(--shadow-elevated)] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <Button
                type="button"
                variant="primary"
                size="md"
                className="w-full"
                disabled={companySaving || !companyDraft.name.trim()}
                onClick={() => void handleSaveCompany()}
              >
                {companySaving ? 'Guardando…' : 'Guardar empresa'}
              </Button>
            </div>
          )}
        </div>
      )}

      {settingsTab === 'umbrales' && (
      <>
      <form
        onSubmit={handleSaveSla}
        className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5"
      >
        <div>
          <h2 className="text-[length:var(--type-body)] font-semibold">Plazos de atención</h2>
          <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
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
            <Field key={key} label={label}>
              <TextInput
                type="number"
                min={1}
                max={10080}
                disabled={!isAdmin}
                value={sla[key]}
                onChange={(e) => setSla({ ...sla, [key]: Number(e.target.value) })}
                className="font-mono-num"
              />
            </Field>
          ))}
        </div>
        {isAdmin && (
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={savingLimits === 'sla'}
          >
            {savingLimits === 'sla' ? 'Guardando…' : 'Guardar plazos'}
          </Button>
        )}
      </form>

      <form
        onSubmit={handleSaveServiceSla}
        className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5"
      >
        <div>
          <h2 className="text-[length:var(--type-body)] font-semibold">SLA de tickets (mesa de servicio)</h2>
          <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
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
            <Field key={key} label={label}>
              <TextInput
                type="number"
                min={1}
                max={10080}
                disabled={!isAdmin}
                value={serviceSla[key]}
                onChange={(e) => setServiceSla({ ...serviceSla, [key]: Number(e.target.value) })}
                className="font-mono-num"
              />
            </Field>
          ))}
        </div>
        {isAdmin && (
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={savingLimits === 'service-sla'}
          >
            {savingLimits === 'service-sla' ? 'Guardando…' : 'Guardar SLA tickets'}
          </Button>
        )}
      </form>

      <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5">
        <div>
          <h2 className="text-[length:var(--type-body)] font-semibold">Umbrales de telemetría</h2>
          <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
            CPU, RAM, disco, temperatura, tóner y batería (agente y SNMP). Un aviso abre incidente; el crítico
            sube la severidad. El intervalo de envío del agente se configura por equipo (editar dispositivo).
          </p>
        </div>
        <div className="space-y-2">
          {thresholds.map((row) => (
            <div key={row.id} className="grid grid-cols-1 md:grid-cols-[1.2fr_repeat(2,0.8fr)_auto_auto] gap-2 items-end">
              <div>
                <div className="text-[length:var(--type-body)] font-semibold">{metricLabel(row.metric_key)}</div>
                <div className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                  {row.comparison === 'lt' ? 'Alerta cuando baja de estos valores' : 'Alerta cuando sube de estos valores'}
                  {row.device_id ? ' · solo este equipo' : ' · toda la flota'}
                </div>
              </div>
              <Field label="Aviso">
                <TextInput
                  type="number"
                  disabled={!isAdmin}
                  value={row.warn_value}
                  onChange={(e) =>
                    setThresholds((list) =>
                      list.map((item) => (item.id === row.id ? { ...item, warn_value: Number(e.target.value) } : item))
                    )
                  }
                  className="font-mono-num"
                />
              </Field>
              <Field label="Crítico">
                <TextInput
                  type="number"
                  disabled={!isAdmin}
                  value={row.crit_value}
                  onChange={(e) =>
                    setThresholds((list) =>
                      list.map((item) => (item.id === row.id ? { ...item, crit_value: Number(e.target.value) } : item))
                    )
                  }
                  className="font-mono-num"
                />
              </Field>
              <label className="inline-flex items-center gap-2 text-[length:var(--type-caption)] h-9">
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
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={savingLimits === row.id}
                  onClick={() => handleSaveThreshold(row)}
                >
                  {savingLimits === row.id ? '…' : 'Guardar'}
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>
      </>
      )}

      {/* SNMP Profiles */}
      {settingsTab === 'snmp' && (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Network className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
            <h2 className="text-[length:var(--type-body)] font-semibold">Perfiles de Credenciales SNMP</h2>
          </div>
          {isAdmin && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="shrink-0"
              onClick={() => setSnmpModal(true)}
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nuevo perfil SNMP</span>
              <span className="sm:hidden">Nuevo</span>
            </Button>
          )}
        </div>
        {snmpProfiles.length === 0 ? (
          <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
            Sin perfiles SNMP. Asigna un perfil v2c o v3 antes de habilitar SNMP (sin fallback a
            &quot;public&quot;).
          </div>
        ) : (
          <PanelShell
            title="Perfiles SNMP"
            count={snmpProfiles.length}
            bodyClassName="divide-y divide-[var(--border-hairline)]"
          >
            {snmpProfiles.map((p) => (
              <OperateRow
                key={p.id}
                title={p.name}
                chips={
                  <span className="status-chip status-chip-neutral font-mono-num uppercase">
                    SNMP {p.version}
                  </span>
                }
                meta={
                  <span className="font-mono-num">
                    {p.version === 'v3'
                      ? `${p.v3_username || 'user'} · ${(p.v3_auth_protocol || 'sha1').toUpperCase()}${
                          p.v3_priv_protocol
                            ? ` · ${(p.v3_priv_protocol || '').toUpperCase()}`
                            : ' · authNoPriv'
                        }`
                      : 'Comunidad cifrada'}
                    {` · :${p.port}`}
                  </span>
                }
                actions={
                  isAdmin ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="text-[var(--status-danger-fg)]"
                      onClick={() => handleDeleteSnmp(p.id)}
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

      {/* Account Security & Active Sessions */}
      {settingsTab === 'seguridad' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="space-y-3">
          <form
            onSubmit={handleChangePassword}
            className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[var(--text-secondary)]" />
              <h2 className="text-[length:var(--type-body)] font-semibold">Cambiar mi contraseña</h2>
            </div>
            <Field label="Contraseña actual">
              <TextInput
                required
                type="password"
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                autoComplete="current-password"
              />
            </Field>
            <Field label="Nueva contraseña">
              <TextInput
                required
                minLength={8}
                type="password"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                placeholder="Mín. 8 caracteres"
                autoComplete="new-password"
              />
            </Field>
            <Button type="submit" variant="primary" size="sm" disabled={changingPw}>
              {changingPw ? 'Actualizando...' : 'Actualizar contraseña'}
            </Button>
          </form>

          <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--text-secondary)]" />
                <h2 className="text-[length:var(--type-body)] font-semibold">Autenticación MFA (TOTP)</h2>
              </div>
              <span
                className={`status-chip ${mfaEnabled ? 'status-chip-ok' : 'status-chip-neutral'}`}
              >
                {mfaEnabled ? 'Activo' : 'Inactivo'}
              </span>
            </div>
            {!mfaEnabled && !mfaSetup && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={mfaBusy}
                onClick={handleBeginMfa}
              >
                {mfaBusy ? 'Generando…' : 'Activar MFA'}
              </Button>
            )}
            {mfaSetup && (
              <form onSubmit={handleConfirmMfa} className="space-y-2">
                <p className="text-[length:var(--type-caption)] text-[var(--text-secondary)]">
                  Añade este secreto en Google Authenticator / Authy y confirma un código.
                </p>
                <div className="p-2 rounded-lg bg-[var(--bg-subtle)] font-mono-num text-[length:var(--type-caption)] break-all select-all">
                  {mfaSetup.secret}
                </div>
                <a
                  href={mfaSetup.otpauth_url}
                  className="text-[length:var(--type-caption)] text-[var(--accent-fg)] hover:underline break-all"
                >
                  Abrir enlace otpauth
                </a>
                <Field label="Código de 6 dígitos">
                  <TextInput
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    autoComplete="one-time-code"
                    className="font-mono-num"
                  />
                </Field>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setMfaSetup(null);
                      setMfaCode('');
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={mfaBusy}
                  >
                    Confirmar MFA
                  </Button>
                </div>
              </form>
            )}
            {mfaEnabled && !mfaSetup && (
              <form onSubmit={handleDisableMfa} className="space-y-2">
                <Field label="Código actual">
                  <TextInput
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Para desactivar MFA"
                    autoComplete="one-time-code"
                    className="font-mono-num"
                  />
                </Field>
                <Button
                  type="submit"
                  variant="danger"
                  size="sm"
                  disabled={mfaBusy}
                >
                  Desactivar MFA
                </Button>
              </form>
            )}
          </div>
        </div>

        {isAdmin && (
          <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5">
            <h2 className="text-[length:var(--type-body)] font-semibold">Sesiones concurrentes</h2>
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Por defecto un usuario puede estar en varios equipos a la vez (PC + teléfono). Si activas
              la opción estricta, cada nuevo inicio de sesión cierra las demás sesiones de esa cuenta.
            </p>
            <label className="flex items-start gap-2 text-[length:var(--type-caption)] cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={singleSessionOnLogin}
                disabled={sessionPolicySaving}
                onChange={async (e) => {
                  const next = e.target.checked;
                  setSessionPolicySaving(true);
                  try {
                    const pol = await api.setSessionPolicy(next);
                    setSingleSessionOnLogin(!!pol.single_session_on_login);
                    onToast(
                      next
                        ? 'Modo estricto: al entrar se cierran las otras sesiones'
                        : 'Varias sesiones permitidas',
                      'success'
                    );
                  } catch (err) {
                    onToast(
                      err instanceof Error ? err.message : 'No se pudo guardar la política',
                      'error'
                    );
                  } finally {
                    setSessionPolicySaving(false);
                  }
                }}
              />
              <span>
                Al iniciar sesión, cerrar las demás sesiones del mismo usuario
                {sessionPolicySaving ? '…' : ''}
              </span>
            </label>
          </div>
        )}

        <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2">
          <h2 className="text-[length:var(--type-body)] font-semibold">
            Mis sesiones activas ({sessions.length})
          </h2>
          {sessions.length === 0 ? (
            <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Sin sesiones activas.
            </div>
          ) : (
            <DataTableSurface className="max-h-48 overflow-y-auto">
              {sessions.map((s) => (
                <DataRow key={s.id}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono-num text-[length:var(--type-caption)] truncate">
                        {s.client_ip || 'IP local'} · {s.user_agent?.slice(0, 38) || 'Navegador'}
                      </div>
                      <div className="meta text-[length:var(--type-caption)] text-[var(--text-muted)]">
                        Inicio: {formatDateTime(s.created_at)}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleRevokeSession(s.id)}
                      className="shrink-0 hover:text-[var(--status-danger-fg)]"
                    >
                      Revocar
                    </Button>
                  </div>
                </DataRow>
              ))}
            </DataTableSurface>
          )}
        </div>
      </div>
      )}

      {settingsTab === 'reportes' && isAdmin && (
        <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-2.5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <div className="min-w-0 leading-none">
              <h2 className="text-[length:var(--type-body)] font-semibold">Portal público de tickets</h2>
              <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
                URL con PIN para que el personal abra tickets (no es el menú Reportes / SLA).
              </p>
            </div>
          </div>
          <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
            Comparte solo esta URL canónica:{' '}
            <span className="font-mono-num break-all text-[var(--text-primary)]">
              {typeof window !== 'undefined'
                ? `${window.location.origin}/report`
                : 'http://IP:8440/report'}
            </span>
            . Debe abrir la pantalla de PIN + formulario de ticket. Si ves el panel de administración,
            la URL es incorrecta (p. ej. legacy <span className="font-mono-num">/?mode=report</span> sin
            redirección) o estás en la misma pestaña de sesión staff: ábrela en ventana privada o
            «Abrir portal».
          </p>
          <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)]">
            Límite por MAC: cuando la IP coincide con un equipo del inventario con MAC. Valor 0 = sin
            tope. Sigue aplicando el máximo de 20 reportes por hora e IP.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`status-chip ${
                publicReportEnabled ? 'status-chip-ok' : 'status-chip-neutral'
              }`}
            >
              {publicReportEnabled ? 'Portal activo' : 'Portal apagado'}
            </span>
            <span
              className={`status-chip ${
                publicReportConfigured ? 'status-chip-ok' : 'status-chip-warn'
              }`}
            >
              {publicReportConfigured ? 'PIN configurado' : 'Falta definir PIN'}
            </span>
          </div>
          <label className="flex items-center gap-2 text-[length:var(--type-caption)] cursor-pointer">
            <input
              type="checkbox"
              checked={publicReportEnabled}
              onChange={(e) => setPublicReportEnabled(e.target.checked)}
              disabled={!publicReportConfigured && !publicReportPin.trim()}
            />
            Portal público activo
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Críticos por IP">
              <TextInput
                type="number"
                min={0}
                max={1000}
                value={criticalIpLimit}
                onChange={(e) => setCriticalIpLimit(Number(e.target.value))}
                className="font-mono-num"
              />
            </Field>
            <Field label="Críticos por MAC">
              <TextInput
                type="number"
                min={0}
                max={1000}
                value={criticalMacLimit}
                onChange={(e) => setCriticalMacLimit(Number(e.target.value))}
                className="font-mono-num"
              />
            </Field>
            <Field label="Ventana (horas)">
              <TextInput
                type="number"
                min={1}
                max={720}
                value={criticalWindowHours}
                onChange={(e) => setCriticalWindowHours(Number(e.target.value))}
                className="font-mono-num"
              />
            </Field>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <Field label="PIN de acceso" className="flex-1 min-w-0">
              <TextInput
                type="password"
                value={publicReportPin}
                onChange={(e) => setPublicReportPin(e.target.value)}
                placeholder={
                  publicReportConfigured ? 'Nuevo PIN (dejar vacío para no cambiar)' : 'PIN de acceso'
                }
                autoComplete="new-password"
              />
            </Field>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={publicReportSaving}
              onClick={async () => {
                setPublicReportSaving(true);
                try {
                  await api.setPublicReportAdmin({
                    enabled: publicReportEnabled,
                    pin: publicReportPin.trim() || undefined,
                    critical_ip_limit: criticalIpLimit,
                    critical_mac_limit: criticalMacLimit,
                    critical_window_hours: criticalWindowHours,
                  });
                  setPublicReportPin('');
                  const pr = await api.getPublicReportAdmin();
                  setPublicReportConfigured(pr.pin_configured);
                  setPublicReportEnabled(pr.enabled);
                  setCriticalIpLimit(pr.critical_ip_limit ?? 3);
                  setCriticalMacLimit(pr.critical_mac_limit ?? 3);
                  setCriticalWindowHours(pr.critical_window_hours ?? 24);
                  onToast('Reportes actualizados', 'success');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'No se pudo guardar', 'error');
                } finally {
                  setPublicReportSaving(false);
                }
              }}
            >
              {publicReportSaving ? 'Guardando…' : 'Guardar'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={async () => {
                const url = `${window.location.origin}/report`;
                try {
                  await navigator.clipboard.writeText(url);
                  onToast('URL del portal copiada (/report)', 'success');
                } catch {
                  onToast(url, 'info');
                }
              }}
            >
              Copiar URL
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                window.open(`${window.location.origin}/report`, 'mon-red-public-report', 'noopener,noreferrer');
              }}
            >
              Abrir portal
            </Button>
          </div>
        </div>
      )}

      {settingsTab === 'roles' && canManageRoles && (
        <RolesPermissionsPanel onToast={onToast} />
      )}

      {/* Users & RBAC */}
      {settingsTab === 'usuarios' && (canManageUsers ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--text-secondary)]" />
              <h2 className="text-[length:var(--type-body)] font-semibold">Usuarios y Roles</h2>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setNewUserModal(true)}
            >
              <Plus className="w-3.5 h-3.5" />
              Nuevo usuario
            </Button>
          </div>

          {users.length === 0 ? (
            <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
              No hay usuarios registrados.
            </div>
          ) : (
            <>
              <div className="md:hidden">
                <DataList>
                  {users.map((u) => (
                    <DataCard key={u.id}>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-semibold text-[length:var(--type-body)] truncate min-w-0">
                            {u.full_name}
                          </div>
                          <span
                            className={`status-chip shrink-0 ${
                              u.is_active ? 'status-chip-ok' : 'status-chip-neutral'
                            }`}
                          >
                            {u.is_active ? 'Activo' : 'Suspendido'}
                          </span>
                        </div>
                        <div className="meta text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)] truncate">
                          @{u.username}
                          {u.email ? ` · ${u.email}` : ''}
                          {' · '}
                          {formatDateTime(u.last_login_at)}
                        </div>
                      </div>
                      <div className="mt-1.5 space-y-1.5">
                        <Field label="Rol">
                          <SelectMenu
                            label="Rol"
                            className="w-full"
                            disabled={u.id === currentUser.id}
                            value={u.role}
                            onChange={(id) => handleRoleChange(u, id as UserRole)}
                            options={(roles.length
                              ? roles
                              : [
                                  { key: 'admin', name: 'Administrador' },
                                  { key: 'technician', name: 'Técnico' },
                                  { key: 'auditor', name: 'Auditor' },
                                  { key: 'reporter', name: 'Reportero' },
                                ]
                            ).map((role) => ({ id: role.key, label: role.name }))}
                          />
                        </Field>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canManageRoles && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={async () => {
                                try {
                                  const [state, catalog] = await Promise.all([
                                    api.getUserPermissions(u.id),
                                    api.listPermissionCatalog(),
                                  ]);
                                  const next: Record<string, 'inherit' | 'grant' | 'deny'> = {};
                                  for (const item of catalog) next[item.key] = 'inherit';
                                  for (const item of state.overrides) {
                                    next[item.permission] = item.effect === 'deny' ? 'deny' : 'grant';
                                  }
                                  setPermissionCatalog(catalog);
                                  setPermissionEffects(next);
                                  setPermissionUser(u);
                                } catch (err) {
                                  onToast(
                                    err instanceof Error
                                      ? err.message
                                      : 'No se pudieron cargar los permisos',
                                    'error'
                                  );
                                }
                              }}
                            >
                              Permisos
                            </Button>
                          )}
                          {u.id !== currentUser.id && (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => handleToggleActive(u)}
                              >
                                {u.is_active ? 'Suspender' : 'Activar'}
                              </Button>
                              <IconButton
                                label="Eliminar usuario"
                                onClick={() => handleDeleteUser(u)}
                                className="hover:text-[var(--status-danger-fg)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </IconButton>
                            </>
                          )}
                        </div>
                      </div>
                    </DataCard>
                  ))}
                </DataList>
              </div>

              <div className="hidden md:block surface-card rounded-[var(--radius-panel)] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[length:var(--type-label)]">
                    <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                      <tr className="border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] uppercase tracking-wider text-[var(--text-muted)]">
                        <th className="py-2 px-3">Usuario</th>
                        <th className="py-2 px-3">Nombre</th>
                        <th className="py-2 px-3">Rol</th>
                        <th className="py-2 px-3">Estado</th>
                        <th className="py-2 px-3">Último acceso</th>
                        <th className="py-2 px-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {users.map((u) => (
                        <tr key={u.id} className="hover:bg-[var(--bg-hover)]/40">
                          <td className="py-2 px-3 font-mono-num font-semibold">{u.username}</td>
                          <td className="py-2 px-3">
                            <div className="text-[length:var(--type-body)]">{u.full_name}</div>
                            <div className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                              {u.email || ''}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            <SelectMenu
                              label={`Rol de ${u.username}`}
                              disabled={u.id === currentUser.id}
                              value={u.role}
                              onChange={(id) => handleRoleChange(u, id as UserRole)}
                              className="!w-auto"
                              options={(roles.length
                                ? roles
                                : [
                                    { key: 'admin', name: 'Administrador' },
                                    { key: 'technician', name: 'Técnico' },
                                    { key: 'auditor', name: 'Auditor' },
                                    { key: 'reporter', name: 'Reportero' },
                                  ]
                              ).map((role) => ({ id: role.key, label: role.name }))}
                            />
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`status-chip ${
                                u.is_active ? 'status-chip-ok' : 'status-chip-neutral'
                              }`}
                            >
                              {u.is_active ? 'Activo' : 'Suspendido'}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-mono-num text-[length:var(--type-caption)] text-[var(--text-muted)]">
                            {formatDateTime(u.last_login_at)}
                          </td>
                          <td className="py-2 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canManageRoles && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  onClick={async () => {
                                    try {
                                      const [state, catalog] = await Promise.all([
                                        api.getUserPermissions(u.id),
                                        api.listPermissionCatalog(),
                                      ]);
                                      const next: Record<string, 'inherit' | 'grant' | 'deny'> = {};
                                      for (const item of catalog) next[item.key] = 'inherit';
                                      for (const item of state.overrides) {
                                        next[item.permission] =
                                          item.effect === 'deny' ? 'deny' : 'grant';
                                      }
                                      setPermissionCatalog(catalog);
                                      setPermissionEffects(next);
                                      setPermissionUser(u);
                                    } catch (err) {
                                      onToast(
                                        err instanceof Error
                                          ? err.message
                                          : 'No se pudieron cargar los permisos',
                                        'error'
                                      );
                                    }
                                  }}
                                >
                                  Permisos
                                </Button>
                              )}
                              {u.id !== currentUser.id && (
                                <>
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => handleToggleActive(u)}
                                  >
                                    {u.is_active ? 'Suspender' : 'Activar'}
                                  </Button>
                                  <IconButton
                                    label="Eliminar usuario"
                                    onClick={() => handleDeleteUser(u)}
                                    className="hover:text-[var(--status-danger-fg)]"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </IconButton>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="surface-card rounded-[var(--radius-panel)] p-3 flex items-center gap-2 text-[length:var(--type-label)] text-[var(--text-secondary)]">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          Tu rol actual es <strong className="uppercase">{currentUser.role}</strong>. La gestión de
          usuarios y respaldos requiere rol Administrador.
        </div>
      ))}

        </div>
      </div>

      {/* Modal: New User */}
      <Modal open={newUserModal} onClose={() => setNewUserModal(false)} title="Crear usuario" maxWidth="max-w-md">
        <form
          onSubmit={handleCreateUser}
          className="space-y-4"
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
        >
          {/* Honeypot: desvía autofill / «correo oculto» del navegador fuera de los campos reales */}
          <div className="sr-only" aria-hidden="true">
            <label>
              email
              <input type="email" name="email" tabIndex={-1} autoComplete="email" />
            </label>
          </div>
          <Field label="Usuario">
            <TextInput
              required
              minLength={3}
              name="mon_red_new_username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ej. jperez"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              data-1p-ignore
              data-lpignore="true"
            />
          </Field>
          <Field label="Nombre completo">
            <TextInput
              required
              name="mon_red_new_fullname"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
            />
          </Field>
          <Field label="Correo" optional>
            <TextInput
              type="text"
              name="mon_red_new_email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
            />
          </Field>
          <Field label="Rol">
            <SelectMenu
              label="Rol"
              className="w-full"
              value={role}
              onChange={(id) => setRole(id as UserRole)}
              options={(roles.length
                ? roles
                : [
                    { key: 'technician', name: 'Técnico' },
                    { key: 'auditor', name: 'Auditor' },
                    { key: 'reporter', name: 'Reportero' },
                    { key: 'admin', name: 'Administrador' },
                  ]
              ).map((item) => ({ id: item.key, label: item.name }))}
            />
          </Field>
          <Field label="Contraseña temporal">
            <TextInput
              required
              minLength={8}
              type="password"
              name="mon_red_new_password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mín. 8 caracteres"
              autoComplete="new-password"
              data-1p-ignore
              data-lpignore="true"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setNewUserModal(false)}>Cancelar</Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>{saving ? 'Creando...' : 'Crear usuario'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!permissionUser}
        onClose={() => setPermissionUser(null)}
        title={permissionUser ? `Permisos de ${permissionUser.username}` : 'Permisos'}
        maxWidth="max-w-lg"
      >
        <div className="space-y-3">
          <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
            Las excepciones se suman al rol. Una denegación gana sobre el permiso del rol.
          </p>
          <div className="max-h-80 overflow-y-auto space-y-1.5">
            {permissionCatalog.map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 text-[length:var(--type-caption)] min-w-0">
                <span className="min-w-0">{item.label}</span>
                <SelectMenu
                  label={`Permiso ${item.label}`}
                  value={permissionEffects[item.key] || 'inherit'}
                  onChange={(id) =>
                    setPermissionEffects((prev) => ({
                      ...prev,
                      [item.key]: id as 'inherit' | 'grant' | 'deny',
                    }))
                  }
                  className="!w-auto shrink-0"
                  options={[
                    { id: 'inherit', label: 'Según el rol' },
                    { id: 'grant', label: 'Conceder' },
                    { id: 'deny', label: 'Denegar' },
                  ]}
                />
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setPermissionUser(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={permissionSaving || !permissionUser}
              onClick={async () => {
                if (!permissionUser) return;
                setPermissionSaving(true);
                try {
                  const overrides = Object.entries(permissionEffects)
                    .filter(([, effect]) => effect === 'grant' || effect === 'deny')
                    .map(([permission, effect]) => ({
                      permission,
                      effect: effect as 'grant' | 'deny',
                    }));
                  await api.setUserPermissions(permissionUser.id, overrides);
                  onToast('Permisos del usuario actualizados', 'success');
                  setPermissionUser(null);
                } catch (err) {
                  onToast(
                    err instanceof Error ? err.message : 'No se pudieron guardar los permisos',
                    'error'
                  );
                } finally {
                  setPermissionSaving(false);
                }
              }}
            >
              {permissionSaving ? 'Guardando…' : 'Guardar excepciones'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: New SNMP Profile */}
      <Modal
        open={snmpModal}
        onClose={() => setSnmpModal(false)}
        title={snmpVersion === 'v3' ? 'Nuevo perfil SNMPv3' : 'Nuevo perfil SNMP v2c'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateSnmp} className="space-y-4">
          <Field label="Nombre">
            <TextInput
              required
              value={snmpName}
              onChange={(e) => setSnmpName(e.target.value)}
              placeholder="Ej. Core MikroTik / Switches"
            />
          </Field>
          <Field label="Versión">
            <SelectMenu
              label="Versión"
              className="w-full"
              value={snmpVersion}
              onChange={(id) => setSnmpVersion(id as 'v2c' | 'v3')}
              options={[
                { id: 'v2c', label: 'SNMP v2c (comunidad)' },
                { id: 'v3', label: 'SNMP v3 (USM)' },
              ]}
            />
          </Field>
          {snmpVersion === 'v2c' ? (
            <Field label="Comunidad">
              <TextInput
                required
                type="password"
                value={snmpComm}
                onChange={(e) => setSnmpComm(e.target.value)}
                placeholder="No uses public"
                autoComplete="off"
                className="font-mono-num"
              />
            </Field>
          ) : (
            <>
              <Field label="Usuario USM">
                <TextInput
                  required
                  value={snmpV3User}
                  onChange={(e) => setSnmpV3User(e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field label="Protocolo de autenticación">
                <SelectMenu
                  label="Protocolo de autenticación"
                  className="w-full"
                  value={snmpV3Proto}
                  onChange={setSnmpV3Proto}
                  options={[
                    { id: 'sha1', label: 'Auth SHA-1' },
                    { id: 'sha256', label: 'Auth SHA-256' },
                    { id: 'md5', label: 'Auth MD5' },
                  ]}
                />
              </Field>
              <Field label="Contraseña de autenticación">
                <TextInput
                  required
                  minLength={8}
                  type="password"
                  value={snmpV3Pass}
                  onChange={(e) => setSnmpV3Pass(e.target.value)}
                  placeholder="Mín. 8 caracteres"
                  autoComplete="new-password"
                  className="font-mono-num"
                />
              </Field>
              <label className="flex items-center gap-2 text-[length:var(--type-caption)] text-[var(--text-secondary)] cursor-pointer min-h-11">
                <input
                  type="checkbox"
                  checked={snmpV3Priv}
                  onChange={(e) => setSnmpV3Priv(e.target.checked)}
                />
                Privacidad (authPriv)
              </label>
              {snmpV3Priv && (
                <>
                  <Field label="Protocolo de privacidad">
                    <SelectMenu
                      label="Protocolo de privacidad"
                      className="w-full"
                      value={snmpV3PrivProto}
                      onChange={(id) => setSnmpV3PrivProto(id as 'aes128' | 'des')}
                      options={[
                        { id: 'aes128', label: 'AES-128-CFB' },
                        { id: 'des', label: 'DES-CBC (legado)' },
                      ]}
                    />
                  </Field>
                  <Field label="Contraseña de privacidad">
                    <TextInput
                      required
                      minLength={8}
                      type="password"
                      value={snmpV3PrivPass}
                      onChange={(e) => setSnmpV3PrivPass(e.target.value)}
                      placeholder="Mín. 8 caracteres"
                      autoComplete="new-password"
                      className="font-mono-num"
                    />
                  </Field>
                </>
              )}
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setSnmpModal(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Guardar perfil
            </Button>
          </div>
        </form>
      </Modal>
    </PageRoot>
  );
}

function InfoBox({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="px-2 py-1.5 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] min-w-0">
      <div className="text-[length:var(--type-caption)] text-[var(--text-muted)] leading-none">
        {label}
      </div>
      <div
        className={`mt-0.5 font-medium truncate text-[length:var(--type-body)] leading-snug ${mono ? 'font-mono-num' : ''}`}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}
