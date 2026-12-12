import React, { useEffect } from 'react';
import { Command } from 'cmdk';
import {
  Activity,
  AlertTriangle,
  Bell,
  BookOpen,
  ClipboardList,
  FileText,
  GitBranch,
  LayoutDashboard,
  Monitor,
  Radar,
  RefreshCw,
  Search,
  Settings,
  Terminal,
  Tv,
  UserCheck,
} from 'lucide-react';
import type { DeviceDto } from '../types';
import { StatusBadge } from './ui/Primitives';

export type NavSection =
  | 'overview'
  | 'noc'
  | 'devices'
  | 'topology'
  | 'scanner'
  | 'incidents'
  | 'notifications'
  | 'handoff'
  | 'syslog'
  | 'ticketsDashboard'
  | 'services'
  | 'knowledge'
  | 'audit'
  | 'settings';

export type AppEnv = 'network' | 'tickets';

export const NETWORK_SECTIONS: NavSection[] = [
  'overview',
  'noc',
  'devices',
  'topology',
  'scanner',
  'incidents',
  'notifications',
  'handoff',
  'syslog',
  'knowledge',
  'audit',
  'settings',
];

export const TICKETS_SECTIONS: NavSection[] = [
  'ticketsDashboard',
  'services',
  'notifications',
  'knowledge',
  'audit',
  'settings',
];

export function sectionsForEnv(env: AppEnv): NavSection[] {
  return env === 'tickets' ? TICKETS_SECTIONS : NETWORK_SECTIONS;
}

export function defaultSectionForEnv(env: AppEnv): NavSection {
  return env === 'tickets' ? 'ticketsDashboard' : 'overview';
}

export function CommandPalette({
  open,
  onOpenChange,
  devices,
  appEnv,
  onNavigate,
  onSelectDevice,
  onQuickPing,
  onQuickRemote,
  canOperate,
  canViewSection,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  devices: DeviceDto[];
  appEnv: AppEnv;
  onNavigate: (tab: NavSection) => void;
  onSelectDevice: (id: string) => void;
  onQuickPing: (id: string) => void;
  onQuickRemote: (device: DeviceDto, tool: string) => void;
  canOperate: boolean;
  canViewSection?: (section: NavSection) => boolean;
}) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [open, onOpenChange]);

  if (!open) return null;

  const allowed = new Set(
    sectionsForEnv(appEnv).filter((section) => (canViewSection ? canViewSection(section) : true))
  );
  const showNetworkDevices = appEnv === 'network' && devices.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[max(1rem,env(safe-area-inset-top))] sm:pt-[min(14vh,6rem)] px-3 sm:px-4 pb-[env(safe-area-inset-bottom)] no-print overflow-y-auto">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[3px]"
        onClick={() => onOpenChange(false)}
      />
      <div className="relative z-10 w-full max-w-[580px] my-2 rounded-2xl surface-elevated overflow-hidden max-h-[min(85dvh,640px)] flex flex-col">
        <Command label="Paleta de comandos MON-RED" className="flex flex-col min-h-0 max-h-[min(85dvh,640px)]">
          <div className="shrink-0 flex items-center gap-2.5 px-4 border-b border-[var(--border-hairline)]">
            <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            <Command.Input
              autoFocus
              placeholder={
                appEnv === 'tickets'
                  ? 'Ir a una sección de tickets o reportes...'
                  : 'Buscar equipo por nombre, IP, sede o ir a una sección...'
              }
              className="w-full h-12 bg-transparent text-base sm:text-sm outline-none placeholder:text-[var(--text-muted)]"
            />
            <kbd className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-strong)] text-[var(--text-muted)] font-mono-num">
              ESC
            </kbd>
          </div>
          <Command.List className="flex-1 min-h-0 max-h-[min(60dvh,380px)] overflow-y-auto overscroll-contain p-2">
            <Command.Empty className="py-8 text-center text-xs text-[var(--text-muted)]">
              No se encontraron coincidencias.
            </Command.Empty>

            <Command.Group
              heading={appEnv === 'tickets' ? 'Navegación · Tickets' : 'Navegación · Redes'}
            >
              {allowed.has('overview') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('overview');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Activity className="w-4 h-4 text-[var(--text-muted)]" />
                    Inicio / Resumen de red
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Vista general</span>
                </Command.Item>
              )}
              {allowed.has('noc') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('noc');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Tv className="w-4 h-4 text-[var(--text-muted)]" />
                    NOC / Wallboard
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Pantalla TV</span>
                </Command.Item>
              )}
              {allowed.has('ticketsDashboard') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('ticketsDashboard');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <LayoutDashboard className="w-4 h-4 text-[var(--text-muted)]" />
                    Dashboard de tickets
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Mesa / TV</span>
                </Command.Item>
              )}
              {allowed.has('devices') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('devices');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Monitor className="w-4 h-4 text-[var(--text-muted)]" />
                    Inventario de equipos
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
                    {devices.length} equipos
                  </span>
                </Command.Item>
              )}
              {allowed.has('topology') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('topology');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <GitBranch className="w-4 h-4 text-[var(--text-muted)]" />
                    Mapa de Topología de Red
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Dependencias</span>
                </Command.Item>
              )}
              {allowed.has('scanner') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('scanner');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Radar className="w-4 h-4 text-[var(--text-muted)]" />
                    Escáner y Auditoría de Red
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Intrusos / CIDR</span>
                </Command.Item>
              )}
              {allowed.has('incidents') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('incidents');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[var(--text-muted)]" />
                    Incidentes, Alertas y Mantenimiento
                  </span>
                </Command.Item>
              )}
              {allowed.has('notifications') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('notifications');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Bell className="w-4 h-4 text-[var(--text-muted)]" />
                    Notificaciones (P1–P4 WhatsApp)
                  </span>
                </Command.Item>
              )}
              {allowed.has('handoff') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('handoff');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <UserCheck className="w-4 h-4 text-[var(--text-muted)]" />
                    Pase de turno
                  </span>
                </Command.Item>
              )}
              {allowed.has('syslog') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('syslog');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Terminal className="w-4 h-4 text-[var(--text-muted)]" />
                    Receptor Syslog en vivo
                  </span>
                </Command.Item>
              )}
              {allowed.has('services') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('services');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <ClipboardList className="w-4 h-4 text-[var(--text-muted)]" />
                    Mesa de servicio
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Cola de tickets</span>
                </Command.Item>
              )}
              {allowed.has('knowledge') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('knowledge');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-[var(--text-muted)]" />
                    Base de conocimiento
                  </span>
                </Command.Item>
              )}
              {allowed.has('audit') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('audit');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <FileText className="w-4 h-4 text-[var(--text-muted)]" />
                    Auditoría, SLA y Reportes
                  </span>
                </Command.Item>
              )}
              {allowed.has('settings') && (
                <Command.Item
                  onSelect={() => {
                    onNavigate('settings');
                    onOpenChange(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Settings className="w-4 h-4 text-[var(--text-muted)]" />
                    Configuración, SNMP y Usuarios
                  </span>
                </Command.Item>
              )}
            </Command.Group>

            {showNetworkDevices && (
              <Command.Group heading="Equipos registrados">
                {devices.slice(0, 25).map((d) => (
                  <Command.Item
                    key={d.id}
                    value={`${d.display_name} ${d.hostname} ${d.ip_address} ${d.asset_tag ?? ''} ${d.department ?? ''} ${d.site_name ?? ''}`}
                    onSelect={() => {
                      onSelectDevice(d.id);
                      onOpenChange(false);
                    }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StatusBadge status={d.status} />
                      <span className="font-medium truncate">{d.display_name}</span>
                      <span className="text-xs font-mono-num text-[var(--text-muted)]">
                        {d.ip_address}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canOperate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickPing(d.id);
                            onOpenChange(false);
                          }}
                          title="Verificar ahora"
                          className="p-1 rounded hover:bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canOperate && d.remote_access.teamviewer_id && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickRemote(d, 'teamviewer');
                            onOpenChange(false);
                          }}
                          title="Conectar vía TeamViewer"
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] flex items-center gap-1"
                        >
                          <Terminal className="w-3 h-3" />
                          TV
                        </button>
                      )}
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
