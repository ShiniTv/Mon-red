import type { NavSection } from './nav';

/** Path slug ↔ NavSection (Fase 3 URLs canónicas). */
const SECTION_TO_SLUG: Record<NavSection, string> = {
  overview: 'overview',
  noc: 'noc',
  devices: 'devices',
  topology: 'topology',
  scanner: 'scanner',
  incidents: 'incidents',
  notifications: 'notifications',
  handoff: 'handoff',
  syslog: 'syslog',
  ticketsDashboard: 'tickets',
  services: 'services',
  knowledge: 'knowledge',
  audit: 'audit',
  settings: 'settings',
};

const SLUG_TO_SECTION: Record<string, NavSection> = Object.fromEntries(
  (Object.entries(SECTION_TO_SLUG) as [NavSection, string][]).map(([section, slug]) => [
    slug,
    section,
  ])
) as Record<string, NavSection>;

export type AppSurface = 'app' | 'report' | 'control' | 'widget';

export type ParsedLocation = {
  surface: AppSurface;
  section?: NavSection;
  device?: string;
  incident?: string;
  /** Widget fullscreen preset (`fs=1`). */
  fs?: boolean;
};

export function sectionToSlug(section: NavSection): string {
  return SECTION_TO_SLUG[section];
}

export function slugToSection(slug: string): NavSection | undefined {
  return SLUG_TO_SECTION[slug];
}

function parseSectionToken(raw: string | null): NavSection | undefined {
  if (!raw) return undefined;
  if (raw in SECTION_TO_SLUG) return raw as NavSection;
  return SLUG_TO_SECTION[raw];
}

/** Parse pathname + search (+ optional legacy hash). */
export function parseLocation(
  pathname: string,
  search: string,
  hash = ''
): ParsedLocation {
  const path = pathname.replace(/\/+$/, '') || '/';
  const qs = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (path === '/report') return { surface: 'report' };
  if (path === '/control') return { surface: 'control' };
  if (path === '/widget') {
    return { surface: 'widget', fs: qs.get('fs') === '1' };
  }

  const appMatch = path.match(/^\/app\/([^/]+)$/);
  if (appMatch) {
    return {
      surface: 'app',
      section: parseSectionToken(appMatch[1]),
      device: qs.get('device') ?? undefined,
      incident: qs.get('incident') ?? undefined,
    };
  }

  // Legacy `#section=` while still on `/`
  if (hash && path === '/') {
    const raw = hash.startsWith('#') ? hash.slice(1) : hash;
    const hp = new URLSearchParams(raw);
    return {
      surface: 'app',
      section: parseSectionToken(hp.get('section')),
      device: hp.get('device') ?? qs.get('device') ?? undefined,
      incident: hp.get('incident') ?? qs.get('incident') ?? undefined,
    };
  }

  return {
    surface: 'app',
    device: qs.get('device') ?? undefined,
    incident: qs.get('incident') ?? undefined,
  };
}

export function buildAppPath(opts: {
  section: NavSection;
  device?: string | null;
  incident?: string | null;
}): string {
  const p = new URLSearchParams();
  if (opts.device) p.set('device', opts.device);
  if (opts.incident) p.set('incident', opts.incident);
  const qs = p.toString();
  const base = `/app/${sectionToSlug(opts.section)}`;
  return qs ? `${base}?${qs}` : base;
}

export function buildWidgetPath(fs = false): string {
  return fs ? '/widget?fs=1' : '/widget';
}

/**
 * One-shot migrate of legacy `?mode=` / `#section=` bookmarks to path URLs.
 * Returns the new href if a redirect is needed, else null.
 */
export function legacyRedirectHref(
  pathname: string,
  search: string,
  hash: string
): string | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  const qs = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const mode = qs.get('mode');

  if (mode === 'report' || mode === 'control' || mode === 'widget') {
    qs.delete('mode');
    const rest = qs.toString();
    const target =
      mode === 'report' ? '/report' : mode === 'control' ? '/control' : '/widget';
    return rest ? `${target}?${rest}` : target;
  }

  if (hash.startsWith('#') && hash.length > 1 && path === '/') {
    const hp = new URLSearchParams(hash.slice(1));
    const section = parseSectionToken(hp.get('section'));
    if (section) {
      return buildAppPath({
        section,
        device: hp.get('device'),
        incident: hp.get('incident'),
      });
    }
  }

  return null;
}

/** Apply legacy redirect via replaceState (keeps history clean). */
export function migrateLegacyUrl(): ParsedLocation {
  if (typeof window === 'undefined') {
    return { surface: 'app' };
  }
  const { pathname, search, hash } = window.location;
  const dest = legacyRedirectHref(pathname, search, hash);
  if (dest) {
    window.history.replaceState(null, '', dest);
  }
  const loc = window.location;
  return parseLocation(loc.pathname, loc.search, loc.hash);
}
