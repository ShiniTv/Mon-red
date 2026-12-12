import React, { useCallback, useEffect, useState } from 'react';
import { Bell, ExternalLink, ShieldAlert } from 'lucide-react';
import { api } from '../../api/client';
import type { AlertPolicyRow, DeviceDto } from '../../types';

type IncidentsDeepTab = 'channels' | 'templates' | 'deliveries' | 'rules';

export function NotificationsPage({
  devices,
  canOperate,
  isAdmin,
  onToast,
  onOpenIncidentsTab,
}: {
  devices: DeviceDto[];
  canOperate: boolean;
  isAdmin: boolean;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onOpenIncidentsTab: (tab: IncidentsDeepTab) => void;
}) {
  const [policies, setPolicies] = useState<AlertPolicyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canOperate) {
      setPolicies([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setPolicies(await api.listAlertPolicies());
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando políticas', 'error');
    } finally {
      setLoading(false);
    }
  }, [canOperate, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const criticalUplinkCount = devices.filter(
    (d) =>
      d.criticality === 'critical' &&
      (d.device_type === 'router' || d.device_type === 'firewall')
  ).length;

  async function togglePolicy(p: AlertPolicyRow, next: boolean) {
    if (!isAdmin) return;
    if (next && p.relevance_rank > 1) {
      const ok = window.confirm(
        `Activar «${p.name}» enviará más mensajes a WhatsApp.\n` +
          'Más volumen aumenta el riesgo de bloqueo del número.\n\n¿Continuar?'
      );
      if (!ok) return;
    }
    try {
      setBusyId(p.id);
      const updated = await api.patchAlertPolicy(p.id, { is_enabled: next });
      setPolicies((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      onToast(
        next ? `Activada: ${p.name}` : `Desactivada: ${p.name}`,
        next ? 'success' : 'info'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo actualizar', 'error');
    } finally {
      setBusyId(null);
    }
  }

  function parseJsonList(raw: string): string[] {
    try {
      const v = JSON.parse(raw) as unknown;
      return Array.isArray(v) ? v.map(String) : [];
    } catch {
      return [];
    }
  }

  if (!canOperate) {
    return (
      <div className="p-6 text-sm text-[var(--text-muted)]">
        Se requiere rol técnico o administrador para ver políticas de notificación.
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-4 overflow-y-auto overscroll-contain phone-island-pad">
      <div className="shrink-0 space-y-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Bell className="w-5 h-5 text-[var(--text-secondary)] shrink-0" />
              <h1 className="text-lg sm:text-2xl font-semibold tracking-tight">Notificaciones</h1>
            </div>
            <p className="sm:hidden text-xs text-[var(--text-secondary)]">
              WhatsApp es canal de acción — solo P1 por defecto.
            </p>
            <p className="hidden sm:block text-sm text-[var(--text-secondary)] max-w-3xl">
              WhatsApp es un canal de acción. Por defecto solo <strong>P1 (crítico de negocio)</strong>{' '}
              envía mensajes. Activar más opciones satura el grupo y puede poner en riesgo el número —
              hazlo solo a mano cuando haga falta.
            </p>
          </div>
          <div className="flex flex-col gap-2 w-full sm:w-auto sm:flex-row sm:flex-wrap text-xs">
            <button
              type="button"
              onClick={() => onOpenIncidentsTab('channels')}
              className="min-h-11 h-11 md:h-8 w-full sm:w-auto px-3 rounded-xl md:rounded-lg btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
            >
              Canales <ExternalLink className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onOpenIncidentsTab('templates')}
              className="min-h-11 h-11 md:h-8 w-full sm:w-auto px-3 rounded-xl md:rounded-lg btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
            >
              Plantillas <ExternalLink className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onOpenIncidentsTab('deliveries')}
              className="min-h-11 h-11 md:h-8 w-full sm:w-auto px-3 rounded-xl md:rounded-lg btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
            >
              Entregas <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {criticalUplinkCount === 0 && (
        <div className="shrink-0 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-xs text-amber-950 dark:text-amber-100 flex gap-2 items-start">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            No hay router/firewall marcado como <strong>critical</strong>. Para que P1 cubra bien la
            caída de Internet, marca el gateway como criticidad crítica (y padre en topología si
            aplica).
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-[var(--text-muted)]">Cargando políticas…</div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {policies.map((p) => {
            const events = parseJsonList(p.event_types_json);
            const types = parseJsonList(p.device_types_json);
            const on = p.is_enabled === 1;
            return (
              <div
                key={p.id}
                className={`surface-card rounded-2xl p-4 flex flex-col gap-3 border ${
                  on
                    ? 'border-emerald-500/30'
                    : 'border-[var(--border-hairline)] opacity-95'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs uppercase tracking-wide text-[var(--text-muted)]">
                      Relevancia {p.relevance_rank}
                    </div>
                    <h2 className="text-sm font-semibold">{p.name}</h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {p.description}
                    </p>
                  </div>
                  <label className="shrink-0 min-h-11 inline-flex items-center gap-2 text-xs cursor-pointer select-none px-1">
                    <span className="text-[var(--text-muted)]">
                      {on ? 'Activa' : 'Apagada'}
                    </span>
                    <input
                      type="checkbox"
                      className="accent-emerald-500 h-5 w-5 md:h-4 md:w-4"
                      checked={on}
                      disabled={!isAdmin || busyId === p.id}
                      onChange={(e) => togglePolicy(p, e.target.checked)}
                    />
                  </label>
                </div>

                {!on && p.relevance_rank > 1 && (
                  <div className="text-xs text-[var(--text-muted)]">
                    Desactivado — activar manualmente solo si el grupo puede absorber el volumen.
                  </div>
                )}

                <div className="text-xs text-[var(--text-muted)] space-y-1">
                  <div>
                    Eventos:{' '}
                    <span className="font-mono-num text-[var(--text-secondary)]">
                      {events.join(', ') || '—'}
                    </span>
                  </div>
                  <div>
                    Tipos equipo:{' '}
                    <span className="font-mono-num text-[var(--text-secondary)]">
                      {types.length ? types.join(', ') : 'cualquiera'}
                    </span>
                  </div>
                  <div>
                    Umbral: {p.min_severity} · Renotify: {p.renotify_interval_min} min
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
