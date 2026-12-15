/** Shared navigation types — kept free of UI deps so the shell can import without cmdk. */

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

/** @deprecated Licensing removed — kept for call-site compatibility. */
export function featureForSection(_section: NavSection): string | null {
  return null;
}

/** Licensing removed: sections are gated only by permissions. */
export function sectionAllowedByLicense(
  _section: NavSection,
  _features?: string[] | null
): boolean {
  return true;
}
