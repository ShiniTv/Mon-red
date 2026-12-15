import type { ScanResponse } from '../../types';

const RESULT_KEY = 'mon-red-last-manual-scan';
const CIDR_KEY = 'mon-red-last-manual-cidr';
const FILTER_KEY = 'mon-red-scan-only-unregistered';
const TAB_KEY = 'mon-red-scan-tab';

type ScanTab = 'manual' | 'findings' | 'schedules';

function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** Migrate once from sessionStorage if local is empty (upgrade path). */
function readWithMigrate(key: string): string | null {
  const ls = storage();
  if (!ls) return null;
  try {
    const local = ls.getItem(key);
    if (local != null) return local;
    const session = sessionStorage.getItem(key);
    if (session != null) {
      ls.setItem(key, session);
      sessionStorage.removeItem(key);
      return session;
    }
  } catch {
    // ignore
  }
  return null;
}

export function loadLastScanResult(): ScanResponse | null {
  try {
    const raw = readWithMigrate(RESULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ScanResponse;
    if (!parsed || !Array.isArray(parsed.active_hosts)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLastScanResult(result: ScanResponse): void {
  const ls = storage();
  if (!ls) return;
  try {
    ls.setItem(RESULT_KEY, JSON.stringify(result));
    ls.setItem(CIDR_KEY, result.cidr);
  } catch {
    // quota / private mode
  }
}

/** Mark hosts as in-inventory by IP map without waiting for a re-scan. */
export function reconcileScanWithInventory(
  result: ScanResponse,
  inventoryByIp: Map<string, string>
): ScanResponse | null {
  let changed = false;
  const active_hosts = result.active_hosts.map((h) => {
    const deviceId = inventoryByIp.get(h.ip_address);
    if (!deviceId) return h;
    if (h.already_registered && h.registered_device_id === deviceId) return h;
    changed = true;
    return {
      ...h,
      already_registered: true,
      registered_device_id: deviceId,
    };
  });
  if (!changed) return null;
  const rogue_count = active_hosts.filter((h) => !h.already_registered).length;
  return { ...result, active_hosts, rogue_count };
}

export function clearLastScanResult(): void {
  const ls = storage();
  try {
    ls?.removeItem(RESULT_KEY);
    sessionStorage.removeItem(RESULT_KEY);
  } catch {
    // ignore
  }
}

export function loadLastScanCidr(fallback: string): string {
  try {
    return readWithMigrate(CIDR_KEY) || fallback;
  } catch {
    return fallback;
  }
}

export function saveLastScanCidr(cidr: string): void {
  const ls = storage();
  if (!ls) return;
  try {
    ls.setItem(CIDR_KEY, cidr);
  } catch {
    // ignore
  }
}

export function loadOnlyUnregistered(): boolean {
  try {
    return readWithMigrate(FILTER_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveOnlyUnregistered(value: boolean): void {
  const ls = storage();
  if (!ls) return;
  try {
    ls.setItem(FILTER_KEY, value ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadScanTab(fallback: ScanTab = 'manual'): ScanTab {
  try {
    const raw = readWithMigrate(TAB_KEY);
    if (raw === 'manual' || raw === 'findings' || raw === 'schedules') return raw;
  } catch {
    // ignore
  }
  return fallback;
}

export function saveScanTab(tab: ScanTab): void {
  const ls = storage();
  if (!ls) return;
  try {
    ls.setItem(TAB_KEY, tab);
  } catch {
    // ignore
  }
}
