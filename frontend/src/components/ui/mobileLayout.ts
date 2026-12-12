import type { AppEnv, NavSection } from '../CommandPalette';

/** Apple HIG default touch target (pt ≈ px on CSS). */
export const TOUCH_MIN = 44;

/** Minimum body text size on phone (px). */
export const BODY_MIN = 14;

/** Minimum input font-size on phone — prevents iOS auto-zoom. */
export const INPUT_MIN = 16;

/** Minimum metadata / secondary label size on phone (px). */
export const META_MIN = 12;

/** Minimum gap between adjacent touch targets (px). */
export const GAP_TOUCH = 8;

/** Tailwind `md` — phone shell below this. */
export const MOBILE_BREAKPOINT_PX = 768;

/** Max height for phone bottom sheets. */
export const SHEET_MAX_CLASS = 'max-h-[90dvh]';

/**
 * Document pages: main scrolls as one vertical flow (Apple: scroll, don't shrink).
 * Shell/list pages: fixed chrome + one nested scrollport.
 */
export const DOCUMENT_SECTIONS: ReadonlySet<NavSection> = new Set([
  'overview',
  'handoff',
  'notifications',
  'knowledge',
]);

export const SHELL_SECTIONS: ReadonlySet<NavSection> = new Set([
  'devices',
  'services',
  'syslog',
  'incidents',
  'scanner',
  'topology',
  'settings',
  'noc',
  'ticketsDashboard',
  'audit',
]);

export function isDocumentSection(section: NavSection): boolean {
  return DOCUMENT_SECTIONS.has(section);
}

export function isShellSection(section: NavSection): boolean {
  return SHELL_SECTIONS.has(section);
}

/** Primary bottom-tab destinations by app environment (Linear-style). */
export const NETWORK_TAB_SECTIONS: readonly NavSection[] = [
  'overview',
  'devices',
  'noc',
  'incidents',
];

export const TICKETS_TAB_SECTIONS: readonly NavSection[] = [
  'ticketsDashboard',
  'services',
  'knowledge',
];

export function primaryTabsForEnv(appEnv: AppEnv): readonly NavSection[] {
  return appEnv === 'tickets' ? TICKETS_TAB_SECTIONS : NETWORK_TAB_SECTIONS;
}

export type { AppEnv, NavSection };
