import type { ScanResponse } from '../../types';

const RESULT_KEY = 'mon-red-last-manual-scan';
const CIDR_KEY = 'mon-red-last-manual-cidr';
const FILTER_KEY = 'mon-red-scan-only-unregistered';

export function loadLastScanResult(): ScanResponse | null {
  try {
    const raw = sessionStorage.getItem(RESULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ScanResponse;
    if (!parsed || !Array.isArray(parsed.active_hosts)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLastScanResult(result: ScanResponse): void {
  try {
    sessionStorage.setItem(RESULT_KEY, JSON.stringify(result));
    sessionStorage.setItem(CIDR_KEY, result.cidr);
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
  try {
    sessionStorage.removeItem(RESULT_KEY);
  } catch {
    // ignore
  }
}

export function loadLastScanCidr(fallback: string): string {
  try {
    return sessionStorage.getItem(CIDR_KEY) || fallback;
  } catch {
    return fallback;
  }
}

export function saveLastScanCidr(cidr: string): void {
  try {
    sessionStorage.setItem(CIDR_KEY, cidr);
  } catch {
    // ignore
  }
}

export function loadOnlyUnregistered(): boolean {
  try {
    return sessionStorage.getItem(FILTER_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveOnlyUnregistered(value: boolean): void {
  try {
    sessionStorage.setItem(FILTER_KEY, value ? '1' : '0');
  } catch {
    // ignore
  }
}
