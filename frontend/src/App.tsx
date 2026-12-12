import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellOff,
  BookOpen,
  ClipboardList,
  FileText,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Monitor,
  ChevronUp,
  MoreHorizontal,
  Radar,
  Search,
  Settings,
  Terminal,
  Tv,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Moon as MoonIcon, Sun as SunIcon, X as XIcon } from 'lucide';
import { MorphIconToggle } from './components/ui/MorphIconToggle';
import {
  isDocumentSection,
  primaryTabsForEnv,
} from './components/ui/mobileLayout';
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
import { AuthScreen } from './features/auth/AuthScreen';
import {
  CommandPalette,
  defaultSectionForEnv,
  sectionsForEnv,
  type AppEnv,
  type NavSection,
} from './components/CommandPalette';
import { OverviewPage } from './features/overview/OverviewPage';
import { NocPage } from './features/noc/NocPage';
import { NetworkWidget } from './features/widget/NetworkWidget';
import { ControlPanel } from './features/control/ControlPanel';
import { PublicReportPage } from './features/services/PublicReportPage';
import { DevicesPage } from './features/devices/DevicesPage';
import { TopologyPage } from './features/topology/TopologyPage';
import { DeviceDrawer } from './features/devices/DeviceDrawer';
import {
  DeviceFormModal,
  type DeviceFormPrefill,
} from './features/devices/DeviceFormModal';
import { ScannerPage } from './features/scanner/ScannerPage';
import { IncidentsPage } from './features/incidents/IncidentsPage';
import { IncidentDrawer } from './features/incidents/IncidentDrawer';
import { NotificationsPage } from './features/notifications/NotificationsPage';
import { SyslogPage } from './features/syslog/SyslogPage';
import { KnowledgePage } from './features/knowledge/KnowledgePage';
import { ServicesPage } from './features/services/ServicesPage';
import { TicketsDashboardPage } from './features/services/TicketsDashboardPage';
import { PortalPage } from './features/services/PortalPage';
import { AuditPage } from './features/audit/AuditPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { HandoffPage } from './features/handoff/HandoffPage';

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

interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export function App() {
  const [authLoading, setAuthLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [orgName, setOrgName] = useState('MON-RED');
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
  const [headerMoreOpen, setHeaderMoreOpen] = useState(false);
  const [islandExpanded, setIslandExpanded] = useState(false);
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
  const [tvMode, setTvMode] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [syslogFilterIp, setSyslogFilterIp] = useState<string | undefined>(undefined);

  const overviewDebounceRef = useRef<number | null>(null);
  const skipHashSyncRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('mon-red-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    localStorage.setItem('mon-red-sound', soundEnabled ? '1' : '0');
  }, [soundEnabled]);

  useEffect(() => {
    localStorage.setItem('mon-red-env', appEnv);
  }, [appEnv]);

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
        setUser(res.user);
      })
      .finally(() => setAuthLoading(false));
  }, []);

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
          `MON-RED · ${ev.payload.severity.toUpperCase()}`,
          `${ev.payload.device_name}: ${ev.payload.title}`,
          () => setSelectedDeviceId(ev.payload.device_id)
        );
        refreshData();
      } else if (ev.type === 'finding_created') {
        pushToast(`Seguridad de red: ${ev.payload.summary}`, 'error');
        if (soundEnabled) playAlertSound(ev.payload.severity);
        showDesktopNotification(
          'MON-RED · Hallazgo de Red',
          `${ev.payload.summary} (${ev.payload.ip_address})`,
          () => navigateSection('scanner')
        );
        scheduleOverviewRefresh();
      } else if (ev.type === 'syslog_alert') {
        pushToast(`Syslog [${ev.payload.source_ip}]: ${ev.payload.message}`, 'error');
        if (soundEnabled) playAlertSound(ev.payload.severity);
        showDesktopNotification(
          `MON-RED · Syslog (${ev.payload.source_ip})`,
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
    [navigateSection, pushToast, refreshData, scheduleOverviewRefresh, soundEnabled]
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
      showDesktopNotification('MON-RED 2.0', 'Las alertas de escritorio están activas.');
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
    return <ControlPanel />;
  }

  if (appMode === 'report') {
    return <PublicReportPage />;
  }

  if (authLoading) {
    return (
      <div className="h-dvh flex items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
        Iniciando MON-RED 2.0...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mobile-document-scroll bg-[var(--bg-canvas)]">
        <AuthScreen
          needsSetup={needsSetup}
          organizationName={orgName}
          onAuthenticated={(u) => {
            setNeedsSetup(false);
            setUser(u);
          }}
        />
      </div>
    );
  }

  const isWidgetMode = appMode === 'widget';

  if (isWidgetMode) {
    return (
      <NetworkWidget
        orgName={orgName}
        overview={overview}
        devices={devices}
        incidents={incidents}
        sseConnected={sseConnected}
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
      />
    );
  }

  if (user && !hasPermission(user, 'app.staff')) {
    return (
      <div className="h-dvh max-h-dvh overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <PortalPage
          userName={user.full_name}
          orgName={orgName}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
          onLogout={handleLogout}
          onToast={pushToast}
        />
        <div className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-3 sm:right-5 z-50 flex flex-col gap-2 max-w-[min(24rem,calc(100vw-1.5rem))]">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-medium surface-elevated flex items-center gap-2 ${
                t.tone === 'error'
                  ? 'border-rose-500/40 text-rose-600 dark:text-rose-400'
                  : t.tone === 'success'
                    ? 'border-emerald-500/40'
                    : ''
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  t.tone === 'error'
                    ? 'bg-rose-500'
                    : t.tone === 'success'
                      ? 'bg-emerald-500'
                      : 'bg-[var(--text-primary)]'
                }`}
              />
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const allNavItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Inicio', icon: Activity },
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

  const canSeeSection = (id: NavSection) => sectionVisible(user, id);
  const allowedSections = sectionsForEnv(appEnv).filter(canSeeSection);
  const navItems = allNavItems.filter(
    (item) => allowedSections.includes(item.id) && canSeeSection(item.id)
  );

  function EnvSwitcher({ compact = false }: { compact?: boolean }) {
    return (
      <div
        className={`grid grid-cols-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 ${
          compact ? '' : ''
        }`}
      >
        <button
          type="button"
          onClick={() => switchAppEnv('network')}
          className={`h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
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
          className={`h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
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
      {/* Left Sidebar — fija; el perfil no se va al hacer scroll del contenido */}
      <aside
        className={`w-[232px] h-full shrink-0 ${
          tvMode ? 'hidden' : 'hidden md:flex'
        } flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] no-print`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-[var(--accent-bg)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold tracking-tight leading-none">MON-RED 2.0</div>
              <div className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">{orgName}</div>
            </div>
          </div>
          <span
            title={sseConnected ? 'Conectado en tiempo real (SSE)' : 'Reconectando...'}
            className={`w-2 h-2 rounded-full shrink-0 ${
              sseConnected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
            }`}
          />
        </div>

        {/* Command Palette Trigger + entorno */}
        <div className="p-3 space-y-2">
          <EnvSwitcher />
          <button
            onClick={() => setCmdOpen(true)}
            className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-muted)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              Buscar...
            </span>
            <kbd className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
              Ctrl K
            </kbd>
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-2.5 space-y-0.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (item.id === 'services' || item.id === 'ticketsDashboard') {
                    setServicesDeviceFilter(null);
                  }
                  navigateSection(item.id);
                }}
                className={`w-full h-9 px-2.5 rounded-lg text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 opacity-80" />
                  {item.label}
                </span>
                {item.badge != null && (
                  <span
                    className={`text-[10px] font-mono-num px-1.5 py-0.5 rounded-full ${
                      item.id === 'incidents' || item.id === 'scanner'
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer Controls & Profile */}
        <div className="p-3 border-t border-[var(--border-hairline)] space-y-2">
          <div className="flex items-center justify-between gap-1 px-1">
            <button
              onClick={() => setSoundEnabled((s) => !s)}
              title={soundEnabled ? 'Alarma sonora activa (clic para silenciar)' : 'Alarma sonora silenciada'}
              className="flex-1 h-7 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[10px] flex items-center justify-center gap-1 cursor-pointer"
            >
              {soundEnabled ? (
                <Volume2 className="w-3 h-3 text-emerald-500" />
              ) : (
                <VolumeX className="w-3 h-3 text-[var(--text-muted)]" />
              )}
              {soundEnabled ? 'Audio ON' : 'Silencio'}
            </button>
            <button
              onClick={handleEnableNotifications}
              title="Notificaciones de escritorio"
              className="flex-1 h-7 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[10px] flex items-center justify-center gap-1 cursor-pointer"
            >
              {notifPermission === 'granted' ? (
                <Bell className="w-3 h-3 text-emerald-500" />
              ) : (
                <BellOff className="w-3 h-3 text-[var(--text-muted)]" />
              )}
              {notifPermission === 'granted' ? 'Notif ON' : 'Alertas PC'}
            </button>
          </div>
          <div className="flex items-center justify-between px-1.5">
            <div className="min-w-0">
              <div className="text-xs font-medium truncate">{user.full_name}</div>
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                {user.role}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => setDark((d) => !d)}
                title="Cambiar tema claro / oscuro"
                className="h-8 w-8 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer inline-flex items-center justify-center"
                aria-label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              >
                <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={14} />
              </button>
              <button
                onClick={handleLogout}
                title="Cerrar sesión"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Persistent Critical Alert Banner */}
        {criticalOpen.length > 0 && !bannerDismissed && section !== 'noc' && (
          <div className="bg-rose-500/10 border-b border-rose-500/25 text-rose-700 dark:text-rose-300 px-3 sm:px-4 py-2 text-xs flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 no-print">
            <div className="flex items-start gap-2 font-medium min-w-0">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0 mt-1" />
              <span className="min-w-0 break-words">
                {criticalOpen.length} incidente(s) crítico(s) activo(s)
                <span className="hidden sm:inline">
                  : {criticalOpen[0].device_name} — {criticalOpen[0].title}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap pl-4 sm:pl-0">
              <button
                onClick={() => navigateSection('incidents')}
                className="min-h-11 sm:min-h-0 sm:h-7 px-3 sm:px-2.5 rounded-xl sm:rounded-md bg-rose-500 text-white hover:bg-rose-600 text-xs sm:text-[11px] font-medium cursor-pointer touch-manipulation"
              >
                Atender ahora
              </button>
              <button
                onClick={() => navigateSection('noc')}
                className="min-h-11 sm:min-h-0 sm:h-7 px-3 sm:px-2.5 rounded-xl sm:rounded-md btn-secondary text-xs sm:text-[11px] cursor-pointer touch-manipulation"
              >
                Abrir NOC
              </button>
              <button
                onClick={() => setBannerDismissed(true)}
                className="min-h-11 sm:min-h-0 sm:h-7 px-3 sm:px-2 rounded-xl sm:rounded-md text-xs sm:text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer touch-manipulation"
              >
                Ocultar
              </button>
            </div>
          </div>
        )}

        {/* Mobile Header — actions only; brand + section live in the island */}
        <header
          className={`${
            tvMode ? 'hidden' : 'md:hidden'
          } phone-header min-h-[3rem] px-3 flex items-center justify-end gap-2 no-print shrink-0 pt-[env(safe-area-inset-top)]`}
        >
          <div className="relative flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setHeaderMoreOpen((o) => !o)}
              className="phone-header-btn"
              title="Más acciones"
              aria-label="Más acciones del encabezado"
              aria-expanded={headerMoreOpen}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="phone-header-btn"
              title="Tema"
              aria-label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            >
              <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={16} />
            </button>
            {headerMoreOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setHeaderMoreOpen(false)}
                  aria-hidden
                />
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-2 z-50 w-56 rounded-2xl surface-elevated py-1.5 overflow-hidden"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      switchAppEnv(appEnv === 'network' ? 'tickets' : 'network');
                      setHeaderMoreOpen(false);
                    }}
                    className="w-full min-h-11 px-3.5 text-left text-[13px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer touch-manipulation"
                  >
                    Cambiar a {appEnv === 'tickets' ? 'Redes' : 'Tickets'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMoreOpen(false);
                      setCmdOpen(true);
                    }}
                    className="w-full min-h-11 px-3.5 text-left text-[13px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer inline-flex items-center gap-2 touch-manipulation"
                  >
                    <Search className="w-3.5 h-3.5" />
                    Buscar
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHeaderMoreOpen(false);
                      setIslandExpanded(false);
                      setMobileNavOpen(true);
                    }}
                    className="w-full min-h-11 px-3.5 text-left text-[13px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer touch-manipulation"
                  >
                    Todas las secciones
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        {/* Mobile nav sheet */}
        {mobileNavOpen && (
          <div className="md:hidden fixed inset-0 z-40 no-print">
            <div
              className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="absolute inset-y-0 left-0 w-[min(288px,86vw)] bg-[var(--bg-surface)] border-r border-[var(--border-hairline)] flex flex-col shadow-xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
              <div className="min-h-12 px-3 flex items-center justify-between border-b border-[var(--border-hairline)]">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[var(--accent-bg)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
                    <Activity className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">MON-RED 2.0</div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate">{orgName}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="h-11 w-11 rounded-xl hover:bg-[var(--bg-hover)] flex items-center justify-center cursor-pointer"
                  aria-label="Cerrar menú"
                >
                  <MorphIconToggle icon={XIcon} size={18} label="Cerrar" />
                </button>
              </div>
              <div className="p-2.5 space-y-2">
                <EnvSwitcher compact />
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    setCmdOpen(true);
                  }}
                  className="w-full h-11 px-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex items-center gap-2 text-xs text-[var(--text-muted)] cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  Buscar equipos / secciones...
                </button>
              </div>
              <nav className="flex-1 px-2.5 space-y-0.5 overflow-y-auto overscroll-contain">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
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
                      className={`w-full min-h-11 px-3 rounded-xl text-xs font-medium flex items-center justify-between cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/60'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 opacity-80" />
                        {item.label}
                      </span>
                      {item.badge != null && (
                        <span
                          className={`text-[10px] font-mono-num px-1.5 py-0.5 rounded-full ${
                            item.id === 'incidents' || item.id === 'scanner'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
              <div className="p-3 border-t border-[var(--border-hairline)] space-y-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((s) => !s)}
                    className="flex-1 h-11 rounded-xl bg-[var(--bg-subtle)] text-[10px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {soundEnabled ? (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    )}
                    {soundEnabled ? 'Audio ON' : 'Silencio'}
                  </button>
                  <button
                    type="button"
                    onClick={handleEnableNotifications}
                    className="flex-1 h-11 rounded-xl bg-[var(--bg-subtle)] text-[10px] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {notifPermission === 'granted' ? (
                      <Bell className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <BellOff className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    )}
                    {notifPermission === 'granted' ? 'Notif ON' : 'Alertas PC'}
                  </button>
                </div>
                <div className="flex items-center justify-between px-1">
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{user.full_name}</div>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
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
                    className="h-11 w-11 rounded-xl text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-hover)] cursor-pointer inline-flex items-center justify-center"
                    aria-label="Cerrar sesión"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </aside>
          </div>
        )}

        <main
          className={`flex-1 min-h-0 w-full mx-auto ${
            tvMode ? 'max-w-none px-4 sm:px-6' : 'max-w-[1320px] px-3 sm:px-8'
          } ${tvMode ? '' : 'pb-mobile-tab md:pb-0'} ${
            documentMode
              ? `overflow-y-auto overscroll-contain flex flex-col ${tvMode ? 'py-3' : 'py-3 sm:py-5'}`
              : section === 'scanner'
                ? 'overflow-hidden flex flex-col py-3 sm:py-4'
                : `overflow-hidden flex flex-col ${tvMode ? 'py-3' : 'py-3 sm:py-5'}`
          }`}
        >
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
              <AuditPage isAdmin={hasPermission(user, 'settings.manage')} onToast={pushToast} />
            </div>
          )}

          {section === 'settings' && (
            <div className="h-full min-h-0 flex flex-col">
              <SettingsPage currentUser={user} onToast={pushToast} />
            </div>
          )}
        </main>

        {/* Dynamic island — floating; brand + section; icon → dashboard */}
        {!tvMode && (
          <div className="md:hidden phone-island-dock no-print" aria-label="Navegación">
            {islandExpanded && (
              <>
                <button
                  type="button"
                  className="fixed inset-0 z-0 bg-transparent"
                  style={{ pointerEvents: 'auto' }}
                  aria-label="Cerrar atajos"
                  onClick={() => setIslandExpanded(false)}
                />
                <nav className="phone-island-rail relative z-10" aria-label="Atajos">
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
                        className="phone-island-rail-btn"
                        onClick={() => {
                          if (id === 'services' || id === 'ticketsDashboard') {
                            setServicesDeviceFilter(null);
                          }
                          navigateSection(id);
                          setIslandExpanded(false);
                        }}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="phone-island-rail-btn"
                    data-active={mobileNavOpen || !primaryTabs.includes(section)}
                    onClick={() => {
                      setIslandExpanded(false);
                      setMobileNavOpen(true);
                    }}
                  >
                    <MoreHorizontal className="w-4 h-4" />
                    <span>Más</span>
                  </button>
                </nav>
              </>
            )}
            <div className="phone-island relative z-10" role="navigation">
              <button
                type="button"
                className="phone-island-home"
                title="Ir al inicio"
                aria-label="Ir al dashboard de inicio"
                onClick={() => {
                  const home = appEnv === 'tickets' ? 'ticketsDashboard' : 'overview';
                  setServicesDeviceFilter(null);
                  setIslandExpanded(false);
                  navigateSection(home);
                }}
              >
                <Activity className="w-4 h-4" />
              </button>
              <button
                type="button"
                className="phone-island-meta"
                aria-expanded={islandExpanded}
                aria-label={`MON-RED, ${navItems.find((i) => i.id === section)?.label ?? 'sección'}. Abrir atajos`}
                onClick={() => setIslandExpanded((v) => !v)}
              >
                <span className="phone-island-brand">MON-RED</span>
                <span className="phone-island-section">
                  {navItems.find((i) => i.id === section)?.label ?? '—'}
                </span>
              </button>
              <button
                type="button"
                className="phone-island-more"
                data-open={islandExpanded || mobileNavOpen}
                aria-label={islandExpanded ? 'Cerrar atajos' : 'Abrir atajos de navegación'}
                onClick={() => setIslandExpanded((v) => !v)}
              >
                <ChevronUp
                  className={`w-4 h-4 transition-transform duration-200 ${
                    islandExpanded ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Slide-over Device Inspector */}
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

      {/* Create / Edit Device Modal */}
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

      {/* Command Palette */}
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

      {/* Minimalist Toasts */}
      <div className="fixed bottom-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom)))] md:bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-3 sm:right-5 z-50 flex flex-col gap-2 max-w-[min(24rem,calc(100vw-1.5rem))] no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-medium surface-elevated flex items-center gap-2 ${
              t.tone === 'error'
                ? 'border-rose-500/40 text-rose-600 dark:text-rose-400'
                : t.tone === 'success'
                ? 'border-emerald-500/40'
                : ''
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                t.tone === 'error'
                  ? 'bg-rose-500'
                  : t.tone === 'success'
                  ? 'bg-emerald-500'
                  : 'bg-[var(--text-primary)]'
              }`}
            />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
export default App;
