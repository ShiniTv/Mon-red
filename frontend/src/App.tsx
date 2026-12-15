import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  ClipboardList,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Monitor,
  MoreHorizontal,
  Network,
  Radar,
  Search,
  Settings,
  Terminal,
  Ticket,
  Tv,
  UserCheck,
} from 'lucide-react';
import {
  Bell as BellIcon,
  BellOff as BellOffIcon,
  Moon as MoonIcon,
  Sun as SunIcon,
  Volume2 as Volume2Icon,
  VolumeX as VolumeXIcon,
  X as XIcon,
} from 'lucide';
import { BuhoMark } from './components/ui/BuhoMark';
import { Button, IconButton } from './components/ui/Button';
import { MorphIconToggle } from './components/ui/MorphIconToggle';
import {
  isDocumentSection,
  primaryTabsForEnv,
} from './components/ui/mobileLayout';
import { ToastStack } from './components/ui/Toast';
import type { ToastItem } from './components/ui/Toast';
import { notifyShellLayout } from './components/ui/anchoredMenu';
import { api, useRealtimeEvents } from './api/client';
import type {
  AuthUser,
  DeviceDto,
  FleetOverview,
  IncidentDto,
  RealtimeEvent,
} from './types';
import { hasPermission } from './types';

function sectionVisible(user: AuthUser | null, id: NavSection): boolean {
  switch (id) {
    case 'overview':
      return hasPermission(user, 'overview.view');
    case 'noc':
      return hasPermission(user, 'noc.view');
    case 'devices':
      return hasPermission(user, 'devices.view');
    case 'topology':
      return hasPermission(user, 'topology.view');
    case 'scanner':
      return hasPermission(user, 'scanner.view');
    case 'incidents':
      return hasPermission(user, 'incidents.view');
    case 'notifications':
      return hasPermission(user, 'notifications.view');
    case 'handoff':
      return hasPermission(user, 'handoff.view');
    case 'syslog':
      return hasPermission(user, 'syslog.view');
    case 'ticketsDashboard':
    case 'services':
      return hasPermission(user, 'tickets.view');
    case 'knowledge':
      return hasPermission(user, 'knowledge.view');
    case 'audit':
      return hasPermission(user, 'audit.view');
    case 'settings':
      return (
        hasPermission(user, 'settings.view') ||
        hasPermission(user, 'users.manage') ||
        hasPermission(user, 'roles.manage')
      );
    default:
      return false;
  }
}
import {
  playAlertSound,
  requestDesktopNotifications,
  showDesktopNotification,
} from './utils/alerts';
import {
  defaultSectionForEnv,
  sectionAllowedByLicense,
  sectionsForEnv,
  type AppEnv,
  type NavSection,
} from './nav';
import type { DeviceFormPrefill } from './features/devices/DeviceFormModal';
import type { LicensePublicView } from './types';

const AuthScreen = lazy(() =>
  import('./features/auth/AuthScreen').then((m) => ({ default: m.AuthScreen }))
);
const NetworkWidget = lazy(() =>
  import('./features/widget/NetworkWidget').then((m) => ({ default: m.NetworkWidget }))
);
const ControlPanel = lazy(() =>
  import('./features/control/ControlPanel').then((m) => ({ default: m.ControlPanel }))
);
const PublicReportPage = lazy(() =>
  import('./features/services/PublicReportPage').then((m) => ({
    default: m.PublicReportPage,
  }))
);
const DeviceDrawer = lazy(() =>
  import('./features/devices/DeviceDrawer').then((m) => ({ default: m.DeviceDrawer }))
);
const DeviceFormModal = lazy(() =>
  import('./features/devices/DeviceFormModal').then((m) => ({
    default: m.DeviceFormModal,
  }))
);
const IncidentDrawer = lazy(() =>
  import('./features/incidents/IncidentDrawer').then((m) => ({
    default: m.IncidentDrawer,
  }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);

const OverviewPage = lazy(() =>
  import('./features/overview/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const NocPage = lazy(() =>
  import('./features/noc/NocPage').then((m) => ({ default: m.NocPage }))
);
const DevicesPage = lazy(() =>
  import('./features/devices/DevicesPage').then((m) => ({ default: m.DevicesPage }))
);
const TopologyPage = lazy(() =>
  import('./features/topology/TopologyPage').then((m) => ({ default: m.TopologyPage }))
);
const ScannerPage = lazy(() =>
  import('./features/scanner/ScannerPage').then((m) => ({ default: m.ScannerPage }))
);
const IncidentsPage = lazy(() =>
  import('./features/incidents/IncidentsPage').then((m) => ({ default: m.IncidentsPage }))
);
const NotificationsPage = lazy(() =>
  import('./features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  }))
);
const SyslogPage = lazy(() =>
  import('./features/syslog/SyslogPage').then((m) => ({ default: m.SyslogPage }))
);
const KnowledgePage = lazy(() =>
  import('./features/knowledge/KnowledgePage').then((m) => ({ default: m.KnowledgePage }))
);
const ServicesPage = lazy(() =>
  import('./features/services/ServicesPage').then((m) => ({ default: m.ServicesPage }))
);
const TicketsDashboardPage = lazy(() =>
  import('./features/services/TicketsDashboardPage').then((m) => ({
    default: m.TicketsDashboardPage,
  }))
);
const PortalPage = lazy(() =>
  import('./features/services/PortalPage').then((m) => ({ default: m.PortalPage }))
);
const AuditPage = lazy(() =>
  import('./features/audit/AuditPage').then((m) => ({ default: m.AuditPage }))
);
const SettingsPage = lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const HandoffPage = lazy(() =>
  import('./features/handoff/HandoffPage').then((m) => ({ default: m.HandoffPage }))
);

function SectionFallback() {
  return (
    <div className="h-full min-h-0 flex items-center justify-center text-base text-[var(--text-muted)]">
      Cargando…
    </div>
  );
}

const HASH_SECTIONS: NavSection[] = [
  'overview',
  'noc',
  'devices',
  'topology',
  'scanner',
  'incidents',
  'notifications',
  'handoff',
  'syslog',
  'ticketsDashboard',
  'services',
  'knowledge',
  'audit',
  'settings',
];

const TICKETS_ONLY_SECTIONS = new Set<NavSection>(['ticketsDashboard', 'services']);
const NETWORK_ONLY_SECTIONS = new Set<NavSection>([
  'overview',
  'noc',
  'devices',
  'topology',
  'scanner',
  'incidents',
  'handoff',
  'syslog',
]);

function envForSection(section: NavSection, current: AppEnv): AppEnv {
  if (TICKETS_ONLY_SECTIONS.has(section)) return 'tickets';
  if (NETWORK_ONLY_SECTIONS.has(section)) return 'network';
  return current;
}

function readStoredAppEnv(): AppEnv {
  const saved = localStorage.getItem('mon-red-env');
  return saved === 'tickets' ? 'tickets' : 'network';
}

function parseAppHash(hash: string): {
  incident?: string;
  device?: string;
  section?: NavSection;
} {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return {};
  const params = new URLSearchParams(raw);
  const sectionRaw = params.get('section');
  const section =
    sectionRaw && HASH_SECTIONS.includes(sectionRaw as NavSection)
      ? (sectionRaw as NavSection)
      : undefined;
  return {
    incident: params.get('incident') ?? undefined,
    device: params.get('device') ?? undefined,
    section,
  };
}

function buildAppHash(opts: {
  incident: string | null;
  device: string | null;
  section: NavSection;
}): string {
  const p = new URLSearchParams();
  if (opts.incident) p.set('incident', opts.incident);
  if (opts.device) p.set('device', opts.device);
  p.set('section', opts.section);
  return `#${p.toString()}`;
}

export function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [orgName, setOrgName] = useState('Organización');
  const [productName, setProductName] = useState('MON-RED');
  const [hasSystemLogo, setHasSystemLogo] = useState(false);
  const [systemLogoVer, setSystemLogoVer] = useState<string | null>(null);
  const [license, setLicense] = useState<LicensePublicView | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [appEnv, setAppEnv] = useState<AppEnv>(() => readStoredAppEnv());
  const [section, setSection] = useState<NavSection>(() =>
    defaultSectionForEnv(readStoredAppEnv())
  );
  const [servicesDeviceFilter, setServicesDeviceFilter] = useState<string | null>(null);
  const [servicesTicketFocus, setServicesTicketFocus] = useState<string | null>(null);
  const [openTicketsCount, setOpenTicketsCount] = useState(0);
  const [scannerMounted, setScannerMounted] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('mon-red-theme');
    if (saved) return saved === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });
  const [soundEnabled, setSoundEnabled] = useState(() => {
    const saved = localStorage.getItem('mon-red-sound');
    return saved == null ? true : saved === '1';
  });
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'denied'
  );
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const [overview, setOverview] = useState<FleetOverview | null>(null);
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [incidents, setIncidents] = useState<IncidentDto[]>([]);

  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [incidentsInitialSubTab, setIncidentsInitialSubTab] = useState<
    'channels' | 'templates' | 'deliveries' | 'rules' | undefined
  >(undefined);
  const [formOpen, setFormOpen] = useState(false);
  const [editingDevice, setEditingDevice] = useState<DeviceDto | null>(null);
  const [prefill, setPrefill] = useState<DeviceFormPrefill | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdMounted, setCmdMounted] = useState(false);
  const [tvMode, setTvMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('mon-red-sidebar');
    if (saved === 'collapsed') return true;
    if (saved === 'expanded') return false;
    return typeof window !== 'undefined' && window.innerWidth < 1440;
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [syslogFilterIp, setSyslogFilterIp] = useState<string | undefined>(undefined);

  const overviewDebounceRef = useRef<number | null>(null);
  const skipHashSyncRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('mon-red-theme', dark ? 'dark' : 'light');
  }, [dark]);

  const openCommandPalette = useCallback(() => {
    setCmdMounted(true);
    setCmdOpen(true);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdMounted(true);
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  useEffect(() => {
    localStorage.setItem('mon-red-sound', soundEnabled ? '1' : '0');
  }, [soundEnabled]);

  useEffect(() => {
    localStorage.setItem('mon-red-env', appEnv);
  }, [appEnv]);

  useEffect(() => {
    localStorage.setItem('mon-red-sidebar', sidebarCollapsed ? 'collapsed' : 'expanded');
    notifyShellLayout();
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'b') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      setSidebarCollapsed((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (section === 'scanner') setScannerMounted(true);
  }, [section]);

  const switchAppEnv = useCallback((next: AppEnv) => {
    setAppEnv(next);
    setSection((prev) => {
      const allowed = sectionsForEnv(next);
      return allowed.includes(prev) ? prev : defaultSectionForEnv(next);
    });
  }, []);

  useEffect(() => {
    if (!user || !hasPermission(user, 'app.staff')) return;
    if (sectionVisible(user, section)) return;
    const next = (['network', 'tickets'] as const)
      .flatMap((env) => sectionsForEnv(env))
      .find((id) => sectionVisible(user, id));
    if (next) setSection(next);
  }, [user, section]);

  const navigateSection = useCallback((next: NavSection) => {
    setAppEnv((prevEnv) => {
      const targetEnv = envForSection(next, prevEnv);
      if (targetEnv !== prevEnv) {
        localStorage.setItem('mon-red-env', targetEnv);
      }
      return targetEnv;
    });
    setSection(next);
  }, []);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [section]);

  useEffect(() => {
    if (tvMode) setMobileNavOpen(false);
  }, [tvMode]);

  const pushToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'error' = 'info') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const refreshData = useCallback(async () => {
    try {
      const [ov, devs, incs] = await Promise.all([
        api.overview(),
        api.listDevices(),
        api.listIncidents(),
      ]);
      setOverview(ov);
      setDevices(devs);
      setIncidents(incs);
    } catch {
      // ignore transient errors
    }
  }, []);

  const scheduleOverviewRefresh = useCallback(() => {
    if (overviewDebounceRef.current != null) return;
    overviewDebounceRef.current = window.setTimeout(() => {
      overviewDebounceRef.current = null;
      api.overview().then(setOverview).catch(() => {});
    }, 1500);
  }, []);

  useEffect(() => {
    api
      .authStatus()
      .then((res) => {
        setNeedsSetup(res.needs_setup);
        setOrgName(res.organization_name);
        setProductName(res.product_name?.trim() || 'MON-RED');
        setHasSystemLogo(Boolean(res.has_system_logo));
        setUser(res.user);
        if (res.license) setLicense(res.license);
      })
      .finally(() => setAuthLoading(false));
  }, []);

  const systemMarkSrc = hasSystemLogo
    ? api.systemLogoUrl(systemLogoVer)
    : api.engineLogoUrl();

  useEffect(() => {
    const org =
      orgName && orgName !== 'Organización' ? ` · ${orgName}` : '';
    document.title = `${productName} — Auditoría, gestión y atención${org}`;
  }, [productName, orgName]);

  const refreshTicketBadge = useCallback(async () => {
    try {
      const rows = await api.listServiceRecords({ limit: 300 });
      const open = rows.filter(
        (r) => r.status === 'open' || r.status === 'in_progress' || r.status === 'scheduled'
      ).length;
      setOpenTicketsCount(open);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (user && hasPermission(user, 'app.staff')) {
      refreshData();
      refreshTicketBadge();
    }
  }, [user, refreshData, refreshTicketBadge]);

  useEffect(() => {
    if (!user || !hasPermission(user, 'app.staff')) return;
    const t = setInterval(refreshTicketBadge, 60_000);
    return () => clearInterval(t);
  }, [user, refreshTicketBadge]);

  useEffect(() => {
    if (!user) return;
    const applyHash = (hash: string) => {
      const parsed = parseAppHash(hash);
      skipHashSyncRef.current = true;
      if (parsed.section) {
        setAppEnv((prev) => envForSection(parsed.section!, prev));
        setSection(parsed.section);
      }
      if (parsed.device) setSelectedDeviceId(parsed.device);
      if (parsed.incident) setSelectedIncidentId(parsed.incident);
      window.setTimeout(() => {
        skipHashSyncRef.current = false;
      }, 0);
    };
    applyHash(window.location.hash);
    const onHashChange = () => applyHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user]);

  useEffect(() => {
    if (!user || skipHashSyncRef.current) return;
    const next = buildAppHash({
      incident: selectedIncidentId,
      device: selectedDeviceId,
      section,
    });
    if (window.location.hash !== next) {
      const path = `${window.location.pathname}${window.location.search}${next}`;
      window.history.replaceState(null, '', path);
    }
  }, [user, section, selectedDeviceId, selectedIncidentId]);

  const handleRealtime = useCallback(
    (ev: RealtimeEvent) => {
      if (ev.type === 'device_check') {
        const p = ev.payload;
        setDevices((prev) =>
          prev.map((d) =>
            d.id === p.device_id
              ? {
                  ...d,
                  status: p.status,
                  last_latency_ms: p.latency_ms,
                  last_packet_loss_pct: p.packet_loss_pct ?? d.last_packet_loss_pct,
                  last_method_used: p.method_used,
                  last_checked_at: p.checked_at,
                  last_seen_at:
                    p.status === 'online' || p.status === 'degraded'
                      ? p.checked_at
                      : d.last_seen_at,
                }
              : d
          )
        );
        scheduleOverviewRefresh();
      } else if (ev.type === 'incident_created') {
        setBannerDismissed(false);
        pushToast(`Alerta: ${ev.payload.title}`, 'error');
        if (soundEnabled) {
          playAlertSound(ev.payload.severity);
        }
        showDesktopNotification(
          `${productName} · ${ev.payload.severity.toUpperCase()}`,
          `${ev.payload.device_name}: ${ev.payload.title}`,
          () => setSelectedDeviceId(ev.payload.device_id)
        );
        refreshData();
      } else if (ev.type === 'finding_created') {
        pushToast(`Seguridad de red: ${ev.payload.summary}`, 'error');
        if (soundEnabled) playAlertSound(ev.payload.severity);
        showDesktopNotification(
          `${productName} · Hallazgo de Red`,
          `${ev.payload.summary} (${ev.payload.ip_address})`,
          () => navigateSection('scanner')
        );
        scheduleOverviewRefresh();
      } else if (ev.type === 'syslog_alert') {
        pushToast(`Syslog [${ev.payload.source_ip}]: ${ev.payload.message}`, 'error');
        if (soundEnabled) playAlertSound(ev.payload.severity);
        showDesktopNotification(
          `${productName} · Syslog (${ev.payload.source_ip})`,
          ev.payload.message,
          () => navigateSection('syslog')
        );
      } else if (
        ev.type === 'incident_updated' ||
        ev.type === 'inventory_updated' ||
        ev.type === 'metrics_updated'
      ) {
        refreshData();
      } else if (ev.type === 'resync_required') {
        refreshData();
      }
    },
    [navigateSection, productName, pushToast, refreshData, scheduleOverviewRefresh, soundEnabled]
  );

  const sseConnected = useRealtimeEvents(
    Boolean(user) && hasPermission(user, 'app.staff'),
    handleRealtime
  );

  const canOperate = hasPermission(user, 'devices.operate');
  const canRemote = hasPermission(user, 'devices.remote');
  const selectedIncident = incidents.find((i) => i.id === selectedIncidentId);
  const incidentSyncKey = selectedIncident
    ? `${selectedIncident.status}:${selectedIncident.acknowledged_at ?? ''}:${selectedIncident.resolved_at ?? ''}:${selectedIncident.assigned_to ?? ''}`
    : '';
  const isAdmin = hasPermission(user, 'settings.manage') || hasPermission(user, 'incidents.manage');
  const openIncidents = incidents.filter((i) => i.status !== 'resolved');
  const openIncidentsCount = openIncidents.length;
  const criticalOpen = openIncidents.filter(
    (i) => i.severity === 'critical' || i.severity === 'high'
  );

  async function handleEnableNotifications() {
    const res = await requestDesktopNotifications();
    setNotifPermission(res);
    if (res === 'granted') {
      pushToast('Notificaciones de escritorio activadas', 'success');
      showDesktopNotification(productName, 'Las alertas de escritorio están activas.');
    } else {
      pushToast('Permiso de notificaciones denegado o no soportado', 'error');
    }
  }

  async function acknowledgeIncident(id: string) {
    try {
      await api.updateIncident(id, 'acknowledge');
      pushToast('Recibo acusado', 'success');
      await refreshData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'No se pudo acusar el recibo', 'error');
    }
  }

  async function claimIncident(id: string) {
    try {
      await api.updateIncident(id, 'claim');
      pushToast('Incidente asignado a ti', 'success');
      await refreshData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'No se pudo tomar el incidente', 'error');
    }
  }

  async function handleQuickPing(id: string) {
    try {
      await api.checkDeviceNow(id);
      pushToast('Sonda de verificación en cola', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Error al sondear', 'error');
    }
  }

  async function handleCheckAll() {
    try {
      await api.checkAllDevices();
      pushToast('Verificación global iniciada', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Error verificando flota', 'error');
    }
  }

  async function handleQuickRemote(device: DeviceDto, tool: string) {
    try {
      const res = await api.launchRemote(device.id, tool);
      if (res.launch_uri) {
        window.location.href = res.launch_uri;
      } else if (res.download_url) {
        const a = document.createElement('a');
        a.href = res.download_url;
        a.download = `${device.hostname}.rdp`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      pushToast(`Conexión ${res.target_label} iniciada y auditada`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Error lanzando acceso remoto', 'error');
    }
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    setUser(null);
    setSelectedDeviceId(null);
  }

  const appMode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('mode')
      : null;

  if (appMode === 'control') {
    return (
      <Suspense fallback={<SectionFallback />}>
        <ControlPanel />
      </Suspense>
    );
  }

  if (appMode === 'report') {
    return (
      <Suspense fallback={<SectionFallback />}>
        <PublicReportPage />
      </Suspense>
    );
  }

  if (authLoading) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
        Iniciando {productName}...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mobile-document-scroll bg-[var(--bg-canvas)]">
        <Suspense fallback={<SectionFallback />}>
          <AuthScreen
            needsSetup={needsSetup}
            organizationName={orgName}
            productName={productName}
            systemMarkSrc={systemMarkSrc}
            onAuthenticated={(u) => {
              setNeedsSetup(false);
              setUser(u);
            }}
          />
        </Suspense>
      </div>
    );
  }

  const isWidgetMode = appMode === 'widget';

  if (isWidgetMode) {
    return (
      <Suspense fallback={<SectionFallback />}>
        <NetworkWidget
          orgName={orgName}
          overview={overview}
          devices={devices}
          incidents={incidents}
          sseConnected={sseConnected}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
        />
      </Suspense>
    );
  }

  if (user && !hasPermission(user, 'app.staff')) {
    return (
      <div className="h-dvh max-h-dvh overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <Suspense fallback={<SectionFallback />}>
          <PortalPage
            userName={user.full_name}
            orgName={orgName}
            dark={dark}
            onToggleDark={() => setDark((d) => !d)}
            onLogout={handleLogout}
            onToast={pushToast}
          />
        </Suspense>
        <ToastStack toasts={toasts} clearance="flush" />
      </div>
    );
  }

  const allNavItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Inicio', icon: LayoutDashboard },
    { id: 'noc', label: 'NOC / Wallboard', icon: Tv },
    { id: 'devices', label: 'Equipos', icon: Monitor, badge: devices.length || undefined },
    { id: 'topology', label: 'Topología', icon: GitBranch },
    {
      id: 'scanner',
      label: 'Auditoría Red',
      icon: Radar,
      badge: overview?.open_findings || undefined,
    },
    {
      id: 'incidents',
      label: 'Incidentes',
      icon: AlertTriangle,
      badge: openIncidentsCount || undefined,
    },
    { id: 'notifications', label: 'Notificaciones', icon: Bell },
    { id: 'handoff', label: 'Turno', icon: UserCheck },
    { id: 'syslog', label: 'Syslog', icon: Terminal },
    {
      id: 'ticketsDashboard',
      label: 'Dashboard Tickets',
      icon: LayoutDashboard,
      badge: openTicketsCount || undefined,
    },
    {
      id: 'services',
      label: 'Mesa de servicio',
      icon: ClipboardList,
      badge: openTicketsCount || undefined,
    },
    { id: 'knowledge', label: 'Conocimiento', icon: BookOpen },
    { id: 'audit', label: 'Reportes / SLA', icon: FileText },
    { id: 'settings', label: 'Sistema', icon: Settings },
  ];

  const canSeeSection = (id: NavSection) =>
    sectionVisible(user, id) && sectionAllowedByLicense(id, license?.features);
  const allowedSections = sectionsForEnv(appEnv).filter(canSeeSection);
  const navItems = allNavItems.filter(
    (item) => allowedSections.includes(item.id) && canSeeSection(item.id)
  );
  const licenseBanner =
    license &&
    (license.status === 'grace' ||
      license.status === 'expired' ||
      license.status === 'missing' ||
      license.status === 'invalid' ||
      license.status === 'clock_skew')
      ? license.message
      : null;

  function EnvSwitcher({ variant = 'full' }: { variant?: 'full' | 'rail' }) {
    if (variant === 'rail') {
      return (
        <div className="flex flex-col items-center gap-0.5 py-1">
          <button
            type="button"
            onClick={() => switchAppEnv('network')}
            title="Modo Redes"
            aria-label="Modo Redes"
            aria-pressed={appEnv === 'network'}
            className={`h-8 w-8 rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
              appEnv === 'network'
                ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => switchAppEnv('tickets')}
            title="Modo Tickets"
            aria-label="Modo Tickets"
            aria-pressed={appEnv === 'tickets'}
            className={`h-8 w-8 rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
              appEnv === 'tickets'
                ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
            }`}
          >
            <Ticket className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5">
        <button
          type="button"
          onClick={() => switchAppEnv('network')}
          className={`h-7 rounded-md text-xs font-medium transition-colors cursor-pointer ${
            appEnv === 'network'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
          }`}
        >
          Redes
        </button>
        <button
          type="button"
          onClick={() => switchAppEnv('tickets')}
          className={`h-7 rounded-md text-xs font-medium transition-colors cursor-pointer ${
            appEnv === 'tickets'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
          }`}
        >
          Tickets
        </button>
      </div>
    );
  }

  function formatNavBadge(n: number): string {
    return n > 99 ? '99+' : String(n);
  }

  const documentMode = isDocumentSection(section);
  const primaryTabs = primaryTabsForEnv(appEnv).filter((id) =>
    navItems.some((item) => item.id === id)
  );
  const tabMeta: Partial<
    Record<NavSection, { label: string; icon: React.ComponentType<{ className?: string }> }>
  > = {
    overview: { label: 'Inicio', icon: LayoutDashboard },
    devices: { label: 'Equipos', icon: Monitor },
    noc: { label: 'NOC', icon: Tv },
    incidents: { label: 'Incidentes', icon: AlertTriangle },
    ticketsDashboard: { label: 'Inicio', icon: LayoutDashboard },
    services: { label: 'Mesa', icon: ClipboardList },
    knowledge: { label: 'Guías', icon: BookOpen },
  };

  return (
    <div className="h-dvh max-h-dvh overflow-hidden flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Left Sidebar — single DOM; width + label clip/fade stay correlated */}
      <aside
        data-collapsed={sidebarCollapsed ? '' : undefined}
        className={`sidebar-shell ${
          sidebarCollapsed ? 'w-14' : 'w-[220px] lg:w-[232px]'
        } h-full shrink-0 overflow-hidden transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          tvMode ? 'hidden' : 'hidden md:flex'
        } flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] no-print`}
      >
        <div className="sidebar-header h-12 border-b border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="sidebar-icon-slot hover:opacity-90 cursor-pointer overflow-hidden"
            title={sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú (Ctrl+B)'}
            aria-label={sidebarCollapsed ? 'Expandir menú lateral' : 'Colapsar menú lateral'}
            aria-expanded={!sidebarCollapsed}
          >
            <BuhoMark
              size={32}
              animated={false}
              title={productName}
              src={systemMarkSrc}
              className="rounded-[var(--radius-control)]"
            />
            <span
              title={sseConnected ? 'Conectado (SSE)' : 'Reconectando…'}
              className={`sidebar-rail-only absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ${
                sseConnected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed(true)}
            className="sidebar-fade-flex flex-1 text-left cursor-pointer rounded-md hover:bg-[var(--bg-hover)]/60 px-1 py-0.5 min-w-0"
            title="Colapsar menú (Ctrl+B)"
            tabIndex={sidebarCollapsed ? -1 : 0}
            aria-hidden={sidebarCollapsed}
          >
            <div className="text-base font-semibold tracking-tight leading-none truncate">{productName}</div>
            <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">{orgName}</div>
            {license?.licensed_to && license.licensed_to !== orgName && (
              <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                Licenciado a: {license.licensed_to}
              </div>
            )}
          </button>
          <span
            title={sseConnected ? 'Conectado en tiempo real (SSE)' : 'Reconectando...'}
            className={`sidebar-fade w-2 h-2 rounded-full shrink-0 ${
              sseConnected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
            }`}
            aria-hidden={sidebarCollapsed}
          />
        </div>

        <div className="sidebar-tools shrink-0 border-b border-[var(--border-hairline)] py-2 space-y-2 flex flex-col">
          <div
            className="sidebar-crossfade w-full"
            style={{ height: sidebarCollapsed ? '4.25rem' : '2rem' }}
          >
            <div className="sidebar-crossfade-panel" data-active={sidebarCollapsed ? 'false' : 'true'}>
              <EnvSwitcher variant="full" />
            </div>
            <div className="sidebar-crossfade-panel" data-active={sidebarCollapsed ? 'true' : 'false'}>
              <EnvSwitcher variant="rail" />
            </div>
          </div>
          <button
            type="button"
            onClick={openCommandPalette}
            className="sidebar-search w-full h-8 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] flex items-center gap-1.5 text-xs text-[var(--text-muted)] transition-colors cursor-pointer"
            title="Buscar (Ctrl K)"
            aria-label="Buscar"
          >
            <span className="sidebar-icon-slot">
              <Search className="w-3.5 h-3.5" />
            </span>
            <span className="sidebar-fade flex-1 text-left">Buscar...</span>
            <kbd className="sidebar-fade text-xs font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] shrink-0 mr-1.5">
              Ctrl K
            </kbd>
          </button>
        </div>

        <nav className="sidebar-nav flex-1 overflow-y-auto overflow-x-hidden space-y-0.5 py-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const badge =
              item.badge != null && item.badge > 0 ? formatNavBadge(item.badge) : null;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => {
                  if (item.id === 'services' || item.id === 'ticketsDashboard') {
                    setServicesDeviceFilter(null);
                  }
                  navigateSection(item.id);
                }}
                className={`sidebar-nav-item w-full h-8 rounded-md text-sm font-medium flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="sidebar-icon-slot">
                  <Icon className="w-3.5 h-3.5 opacity-90" />
                  {badge != null && (
                    <span className="sidebar-rail-only absolute -top-0.5 -right-0.5 z-10 min-w-[1.125rem] h-4 px-1 rounded-full bg-[var(--status-danger-fg)] text-white text-[9px] font-mono-num font-semibold leading-none inline-flex items-center justify-center ring-2 ring-[var(--bg-surface)]">
                      {badge}
                    </span>
                  )}
                </span>
                <span className="sidebar-fade flex-1 min-w-0 truncate text-left">{item.label}</span>
                {badge != null && (
                  <span
                    className={`sidebar-fade text-xs font-mono-num px-1.5 py-0.5 rounded-full shrink-0 ${
                      item.id === 'incidents' || item.id === 'scanner'
                        ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer border-t border-[var(--border-hairline)] py-1.5 space-y-1 flex flex-col">
          <div className="sidebar-expanded-only space-y-2 px-0.5 pt-1">
            <div className="flex items-center justify-between gap-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="flex-1"
                onClick={() => setSoundEnabled((s) => !s)}
                title={
                  soundEnabled
                    ? 'Alarma sonora activa (clic para silenciar)'
                    : 'Alarma sonora silenciada'
                }
              >
                <MorphIconToggle
                  icon={soundEnabled ? Volume2Icon : VolumeXIcon}
                  size={12}
                  className={soundEnabled ? 'text-emerald-500' : 'text-[var(--text-muted)]'}
                />
                {soundEnabled ? 'Audio ON' : 'Silencio'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="flex-1"
                onClick={handleEnableNotifications}
                title="Notificaciones de escritorio"
              >
                <MorphIconToggle
                  icon={notifPermission === 'granted' ? BellIcon : BellOffIcon}
                  size={12}
                  className={
                    notifPermission === 'granted'
                      ? 'text-emerald-500'
                      : 'text-[var(--text-muted)]'
                  }
                />
                {notifPermission === 'granted' ? 'Notif ON' : 'Alertas PC'}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2 px-1 min-w-0">
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="text-xs font-medium truncate" title={user.full_name}>
                  {user.full_name}
                </div>
                <div className="text-xs uppercase tracking-wider text-[var(--text-muted)] truncate">
                  {user.role}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <IconButton
                  label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
                  onClick={() => setDark((d) => !d)}
                >
                  <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={14} />
                </IconButton>
                <IconButton
                  label="Cerrar sesión"
                  onClick={handleLogout}
                  className="hover:text-[var(--status-danger-fg)]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </IconButton>
              </div>
            </div>
          </div>

          <div
            className={`flex flex-col items-center gap-0.5 ${
              sidebarCollapsed ? 'opacity-100' : 'opacity-0 max-h-0 overflow-hidden pointer-events-none'
            } transition-[opacity,max-height] duration-200`}
            aria-hidden={!sidebarCollapsed}
          >
            <IconButton
              label={soundEnabled ? 'Silenciar alarma' : 'Activar alarma'}
              onClick={() => setSoundEnabled((s) => !s)}
              tabIndex={sidebarCollapsed ? 0 : -1}
            >
              <MorphIconToggle
                icon={soundEnabled ? Volume2Icon : VolumeXIcon}
                size={14}
                className={soundEnabled ? 'text-[var(--status-ok-fg)]' : 'text-[var(--text-muted)]'}
              />
            </IconButton>
            <IconButton
              label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              onClick={() => setDark((d) => !d)}
              tabIndex={sidebarCollapsed ? 0 : -1}
            >
              <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={14} />
            </IconButton>
            <IconButton
              label="Cerrar sesión"
              onClick={handleLogout}
              tabIndex={sidebarCollapsed ? 0 : -1}
              className="hover:text-[var(--status-danger-fg)]"
            >
              <LogOut className="w-3.5 h-3.5" />
            </IconButton>
          </div>
        </div>
      </aside>

      {/* Main Content — relative so the phone dock can float over scroll content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">
        {licenseBanner && (
          <div className="bg-[var(--status-warn-bg)] border-b border-[var(--status-warn-border)] text-[var(--text-primary)] px-3 py-1.5 md:px-4 text-[length:var(--type-label)] no-print">
            <span className="font-medium">Licencia:</span> {licenseBanner}
            {license?.status !== 'valid' && (
              <span className="text-[var(--text-muted)]"> · Configuración → Licencia</span>
            )}
          </div>
        )}
        {/* Persistent Critical Alert Banner — status tokens; one compact phone row */}
        {criticalOpen.length > 0 && !bannerDismissed && section !== 'noc' && (
          <div className="bg-[var(--status-danger-bg)] border-b border-[var(--status-danger-border)] text-[var(--text-primary)] px-3 py-1.5 md:px-4 text-[length:var(--type-label)] flex items-center justify-between gap-2 no-print">
            <div className="flex items-center gap-2 font-medium min-w-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-danger-fg)] animate-pulse shrink-0" />
              <span className="min-w-0 truncate">
                {criticalOpen.length} crítico{criticalOpen.length === 1 ? '' : 's'}
                <span className="hidden md:inline">
                  {' '}
                  · {criticalOpen[0].device_name} — {criticalOpen[0].title}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => navigateSection('incidents')}
              >
                Atender
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="hidden md:inline-flex"
                onClick={() => navigateSection('noc')}
              >
                Abrir NOC
              </Button>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                className="phone-icon-btn shrink-0 md:h-7 md:w-7 md:min-h-7 md:min-w-7"
                aria-label="Ocultar aviso"
                title="Ocultar"
              >
                <MorphIconToggle icon={XIcon} size={16} label="Ocultar" />
              </button>
            </div>
          </div>
        )}

        {/* Phone top bar — section label (pages must hide PageHeader on phone) */}
        {!tvMode && (
          <header className="md:hidden phone-topbar shrink-0 no-print flex items-center justify-between gap-2 px-3 h-11 min-h-11 pt-[max(0px,env(safe-area-inset-top))]">
            <button
              type="button"
              onClick={() => navigateSection(defaultSectionForEnv(appEnv))}
              className="flex items-center gap-2 min-w-0 min-h-11 text-left cursor-pointer rounded-[var(--radius-control)] touch-manipulation"
              title="Ir al inicio"
              aria-label="Ir al inicio"
            >
              <BuhoMark
                size={32}
                animated={false}
                title={productName}
                src={systemMarkSrc}
                className="shrink-0 rounded-[var(--radius-control)]"
              />
              <span className="min-w-0 text-[length:var(--type-label)] font-semibold tracking-tight truncate leading-none">
                {navItems.find((i) => i.id === section)?.label ?? productName}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="phone-icon-btn shrink-0"
              title="Tema"
              aria-label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            >
              <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={18} />
            </button>
          </header>
        )}

        {/* Mobile nav sheet */}
        {mobileNavOpen && (
          <div className="md:hidden fixed inset-0 z-40 no-print">
            <div
              className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="absolute inset-y-0 left-0 w-[min(280px,86vw)] bg-[var(--bg-surface)] border-r border-[var(--border-hairline)] flex flex-col shadow-xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
              {/* Header — same density as phone topbar */}
              <div className="h-12 px-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <BuhoMark
                    size={32}
                    animated={false}
                    title={productName}
                    src={systemMarkSrc}
                    className="shrink-0 rounded-[var(--radius-control)]"
                  />
                  <div className="min-w-0 leading-none">
                    <div className="text-[length:var(--type-label)] font-semibold truncate">{productName}</div>
                    <div className="text-[length:var(--type-caption)] text-[var(--text-muted)] truncate mt-0.5">
                      {orgName}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="phone-icon-btn shrink-0"
                  aria-label="Cerrar menú"
                >
                  <MorphIconToggle icon={XIcon} size={18} label="Cerrar" />
                </button>
              </div>

              {/* Env + search — compact chrome, shared 36–40px controls */}
              <div className="px-2.5 py-2 space-y-1.5 shrink-0 border-b border-[var(--border-hairline)]">
                <EnvSwitcher variant="full" />
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    openCommandPalette();
                  }}
                  className="w-full h-9 min-h-9 px-2.5 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center gap-2 text-[length:var(--type-caption)] text-[var(--text-muted)] cursor-pointer touch-manipulation"
                >
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Buscar equipos / secciones…</span>
                </button>
              </div>

              <nav className="flex-1 min-h-0 px-2 py-1.5 space-y-px overflow-y-auto overscroll-contain">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  const criticalBadge = item.id === 'incidents' || item.id === 'scanner';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'services' || item.id === 'ticketsDashboard') {
                          setServicesDeviceFilter(null);
                        }
                        navigateSection(item.id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full h-10 min-h-10 px-2.5 rounded-[var(--radius-control)] text-[length:var(--type-label)] font-medium flex items-center justify-between gap-2 cursor-pointer touch-manipulation ${
                        active
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Icon className="w-3.5 h-3.5 opacity-80 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge != null && (
                        <span
                          className={`text-[length:var(--type-caption)] font-mono-num px-1.5 py-px rounded-md shrink-0 ${
                            criticalBadge
                              ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              {/* Footer — one dense band, no oversized pills */}
              <div className="px-2.5 py-2 border-t border-[var(--border-hairline)] space-y-1.5 shrink-0">
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={() => setSoundEnabled((s) => !s)}
                  >
                    <MorphIconToggle
                      icon={soundEnabled ? Volume2Icon : VolumeXIcon}
                      size={14}
                      className={soundEnabled ? 'text-[var(--status-ok-fg)]' : 'text-[var(--text-muted)]'}
                    />
                    {soundEnabled ? 'Audio' : 'Mute'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={handleEnableNotifications}
                  >
                    <MorphIconToggle
                      icon={notifPermission === 'granted' ? BellIcon : BellOffIcon}
                      size={14}
                      className={
                        notifPermission === 'granted'
                          ? 'text-[var(--status-ok-fg)]'
                          : 'text-[var(--text-muted)]'
                      }
                    />
                    {notifPermission === 'granted' ? 'Notif' : 'Alertas'}
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-2 min-h-9">
                  <div className="min-w-0 leading-none">
                    <div className="text-[length:var(--type-label)] font-medium truncate">{user.full_name}</div>
                    <div className="text-[length:var(--type-caption)] uppercase tracking-wide text-[var(--text-muted)] mt-0.5">
                      {user.role}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      handleLogout();
                    }}
                    title="Cerrar sesión"
                    className="phone-icon-btn shrink-0 hover:text-[var(--status-danger-fg)]"
                    aria-label="Cerrar sesión"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </aside>
          </div>
        )}

        <main
          className={`apple-content-scope flex-1 min-h-0 w-full mx-auto ${
            tvMode
              ? 'max-w-none px-4 sm:px-6'
              : sidebarCollapsed
                ? 'max-w-[1480px] px-3 md:px-5'
                : 'max-w-[1320px] px-3 md:px-6'
          } ${
            documentMode
              ? `overflow-y-auto overscroll-contain flex flex-col ${tvMode ? 'py-2.5' : 'py-2 md:py-3'}`
              : section === 'scanner'
                ? 'overflow-hidden flex flex-col py-2 md:py-3'
                : `overflow-hidden flex flex-col ${tvMode ? 'py-2.5' : 'py-2 md:py-3'}`
          }`}
        >
          <Suspense fallback={<SectionFallback />}>
          {section === 'overview' && (
            <div className="h-full min-h-0 flex flex-col">
              <OverviewPage
                overview={overview}
                devices={devices}
                incidents={incidents}
                canOperate={canOperate}
                onCheckAll={handleCheckAll}
                onOpenNewDevice={() => {
                  setEditingDevice(null);
                  setPrefill(null);
                  setFormOpen(true);
                }}
                onOpenScanner={() => navigateSection('scanner')}
                onSelectDevice={setSelectedDeviceId}
                onSelectIncident={setSelectedIncidentId}
                onOpenIncidents={() => navigateSection('incidents')}
              />
            </div>
          )}

          {section === 'noc' && (
            <div className="h-full min-h-0 flex flex-col">
              <NocPage
                orgName={orgName}
                overview={overview}
                devices={devices}
                incidents={incidents}
                sseConnected={sseConnected}
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((s) => !s)}
                onSelectDevice={setSelectedDeviceId}
                onSelectIncident={setSelectedIncidentId}
                onAcknowledge={acknowledgeIncident}
                onClaim={claimIncident}
                currentUserId={user.id}
                canOperate={canOperate}
                onTvModeChange={setTvMode}
              />
            </div>
          )}

          {section === 'devices' && (
            <div className="h-full min-h-0 flex flex-col">
              <DevicesPage
                devices={devices}
                canOperate={canOperate}
                onSelectDevice={setSelectedDeviceId}
                onNewDevice={() => {
                  setEditingDevice(null);
                  setPrefill(null);
                  setFormOpen(true);
                }}
                onQuickPing={handleQuickPing}
                onQuickRemote={handleQuickRemote}
                onImported={refreshData}
                onToast={pushToast}
              />
            </div>
          )}

          {section === 'topology' && (
            <div className="h-full min-h-0 flex flex-col">
              <TopologyPage
                onSelectDevice={setSelectedDeviceId}
                onSelectIncident={setSelectedIncidentId}
                onToast={pushToast}
              />
            </div>
          )}

          {(section === 'scanner' || scannerMounted) && (
            <div
              className={
                section === 'scanner' ? 'h-full min-h-0 flex flex-col' : 'hidden'
              }
              aria-hidden={section !== 'scanner'}
            >
              <ScannerPage
                devices={devices}
                canOperate={hasPermission(user, 'scanner.operate')}
                isAdmin={hasPermission(user, 'scanner.operate')}
                onAdoptHost={(pf) => {
                  setEditingDevice(null);
                  setPrefill(pf);
                  setFormOpen(true);
                }}
                onSelectDevice={setSelectedDeviceId}
                onToast={pushToast}
              />
            </div>
          )}

          {section === 'incidents' && (
            <div className="h-full min-h-0 flex flex-col">
              <IncidentsPage
                incidents={incidents}
                devices={devices}
                canOperate={hasPermission(user, 'incidents.operate')}
                isAdmin={hasPermission(user, 'incidents.manage')}
                currentUserId={user.id}
                initialSubTab={incidentsInitialSubTab}
                onRefreshIncidents={refreshData}
                onSelectDevice={setSelectedDeviceId}
                onSelectIncident={setSelectedIncidentId}
                onToast={pushToast}
              />
            </div>
          )}

          {section === 'notifications' && (
            <div className="h-full min-h-0 flex flex-col">
              <NotificationsPage
                devices={devices}
                canOperate={hasPermission(user, 'notifications.operate')}
                isAdmin={hasPermission(user, 'incidents.manage')}
                onToast={pushToast}
                onOpenIncidentsTab={(tab) => {
                  setIncidentsInitialSubTab(tab);
                  navigateSection('incidents');
                }}
              />
            </div>
          )}

          {section === 'handoff' && (
            <div className="h-full min-h-0 flex flex-col">
              <HandoffPage
                incidents={incidents}
                onSelectIncident={setSelectedIncidentId}
                onSelectDevice={setSelectedDeviceId}
                onToast={pushToast}
              />
            </div>
          )}

          {section === 'syslog' && (
            <div className="h-full min-h-0 flex flex-col">
              <SyslogPage
                isAdmin={hasPermission(user, 'syslog.manage')}
                filterIp={syslogFilterIp}
                onSelectDevice={setSelectedDeviceId}
                onToast={pushToast}
              />
            </div>
          )}

          {section === 'ticketsDashboard' && (
            <div className="h-full min-h-0 flex flex-col">
              <TicketsDashboardPage
                orgName={orgName}
                currentUserId={user.id}
                onSelectTicket={(id) => {
                  setServicesTicketFocus(id);
                  navigateSection('services');
                }}
                onOpenQueue={() => {
                  setServicesTicketFocus(null);
                  navigateSection('services');
                }}
                onTvModeChange={setTvMode}
              />
            </div>
          )}

          {section === 'services' && (
            <div className="h-full min-h-0 flex flex-col">
              <ServicesPage
                devices={devices}
                canOperate={hasPermission(user, 'tickets.operate')}
                initialDeviceId={servicesDeviceFilter}
                initialTicketId={servicesTicketFocus}
                onInitialTicketConsumed={() => {
                  setServicesTicketFocus(null);
                  refreshTicketBadge();
                }}
                onToast={pushToast}
                onSelectDevice={setSelectedDeviceId}
              />
            </div>
          )}

          {section === 'knowledge' && (
            <div className="h-full min-h-0 flex flex-col">
              <KnowledgePage canOperate={hasPermission(user, 'knowledge.operate')} onToast={pushToast} />
            </div>
          )}

          {section === 'audit' && (
            <div className="h-full min-h-0 flex flex-col">
              <AuditPage
                isAdmin={hasPermission(user, 'settings.manage')}
                onToast={pushToast}
                productName={productName}
              />
            </div>
          )}

          {section === 'settings' && (
            <div className="h-full min-h-0 flex flex-col">
              <SettingsPage
                currentUser={user}
                onToast={pushToast}
                onOrganizationChange={setOrgName}
                onProductNameChange={setProductName}
                onSystemLogoChange={(has, ver) => {
                  setHasSystemLogo(has);
                  setSystemLogoVer(ver);
                }}
                onLicenseChange={setLicense}
                licensedTo={license?.licensed_to ?? null}
              />
            </div>
          )}
          </Suspense>
        </main>

        {/* Phone dock — overlays content (absolute); Más opens sections drawer */}
        {!tvMode && (
          <div className="md:hidden phone-dock no-print">
            <nav className="phone-tabbar flex items-stretch" aria-label="Navegación principal">
              {primaryTabs.map((id) => {
                const meta = tabMeta[id];
                if (!meta) return null;
                const Icon = meta.icon;
                const active = section === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-active={active}
                    onClick={() => {
                      if (id === 'services' || id === 'ticketsDashboard') {
                        setServicesDeviceFilter(null);
                      }
                      navigateSection(id);
                    }}
                    className="phone-tab flex-1 min-h-[2.75rem] flex flex-col items-center justify-center gap-0.5 cursor-pointer touch-manipulation py-0.5"
                  >
                    <Icon
                      className={`w-4 h-4 ${active ? 'opacity-100' : 'opacity-80'}`}
                    />
                    <span className="phone-tab-label">{meta.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                data-active={mobileNavOpen || !primaryTabs.includes(section)}
                onClick={() => setMobileNavOpen(true)}
                className="phone-tab flex-1 min-h-[2.75rem] flex flex-col items-center justify-center gap-0.5 cursor-pointer touch-manipulation py-0.5"
                aria-label="Más secciones"
              >
                <MoreHorizontal className="w-[1.125rem] h-[1.125rem]" />
                <span className="phone-tab-label">Más</span>
              </button>
            </nav>
          </div>
        )}
      </div>

      {/* Slide-over inspectors — load only when opened */}
      {selectedIncidentId != null && (
        <Suspense fallback={null}>
          <IncidentDrawer
            incidentId={selectedIncidentId}
            syncKey={incidentSyncKey}
            canOperate={hasPermission(user, 'incidents.operate')}
            isAdmin={hasPermission(user, 'incidents.manage')}
            currentUserId={user.id}
            onClose={() => setSelectedIncidentId(null)}
            onOpenDevice={setSelectedDeviceId}
            onOpenSyslog={(deviceIp) => {
              setSyslogFilterIp(deviceIp);
              navigateSection('syslog');
            }}
            onOpenRootIncident={setSelectedIncidentId}
            onChanged={refreshData}
            onToast={pushToast}
          />
        </Suspense>
      )}

      {selectedDeviceId != null && (
        <Suspense fallback={null}>
          <DeviceDrawer
            deviceId={selectedDeviceId}
            onClose={() => setSelectedDeviceId(null)}
            canOperate={canOperate}
            canRemote={canRemote}
            onEdit={(dev) => {
              setEditingDevice(dev);
              setPrefill(null);
              setFormOpen(true);
            }}
            onDeleted={() => refreshData()}
            onUpdated={() => refreshData()}
            onToast={pushToast}
            onOpenServices={(id) => {
              setServicesDeviceFilter(id);
              setSelectedDeviceId(null);
              navigateSection('services');
            }}
          />
        </Suspense>
      )}

      {formOpen && (
        <Suspense fallback={null}>
          <DeviceFormModal
            open={formOpen}
            onClose={() => setFormOpen(false)}
            editingDevice={editingDevice}
            prefill={prefill}
            allDevices={devices}
            onSaved={(dev) => {
              pushToast(
                editingDevice
                  ? `Ficha actualizada: ${dev.display_name}`
                  : `Equipo registrado: ${dev.display_name}`,
                'success'
              );
              refreshData();
            }}
          />
        </Suspense>
      )}

      {cmdMounted && (
        <Suspense fallback={null}>
          <CommandPalette
            open={cmdOpen}
            onOpenChange={setCmdOpen}
            devices={devices}
            appEnv={appEnv}
            onNavigate={navigateSection}
            onSelectDevice={setSelectedDeviceId}
            onQuickPing={handleQuickPing}
            onQuickRemote={handleQuickRemote}
            canOperate={canOperate || canRemote}
            canViewSection={canSeeSection}
          />
        </Suspense>
      )}

      <ToastStack toasts={toasts} clearance="tabs" />
    </div>
  );
}
export default App;
