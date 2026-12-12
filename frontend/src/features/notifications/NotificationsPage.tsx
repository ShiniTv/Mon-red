import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
import { api } from '../../api/client';
import type { AlertPolicyRow, DeviceDto } from '../../types';
import { Button } from '../../components/ui/Button';
import { Callout } from '../../components/ui/Callout';
import { PageHeader } from '../../components/ui/ResponsiveData';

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
      <div className="p-6 text-sm text-[var(--text-secondary)]">
        Se requiere rol técnico o administrador para ver políticas de notificación.
      </div>
    );
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-4 overflow-y-auto overscroll-contain">
      <PageHeader
        title="Notificaciones"
        subtitle="WhatsApp es canal de acción: por defecto solo P1 envía. Activa más rangos solo si el grupo aguanta el volumen."
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => onOpenIncidentsTab('channels')}>
              Canales <ExternalLink className="w-3 h-3" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenIncidentsTab('templates')}
            >
              Plantillas <ExternalLink className="w-3 h-3" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenIncidentsTab('deliveries')}
            >
              Entregas <ExternalLink className="w-3 h-3" />
            </Button>
          </>
        }
      />

      {criticalUplinkCount === 0 && (
        <Callout tone="warning" icon={ShieldAlert}>
          No hay router/firewall marcado como <strong>critical</strong>. Para que P1 cubra bien la
          caída de Internet, marca el gateway como criticidad crítica (y padre en topología si
          aplica).
        </Callout>
      )}

      {loading ? (
        <div className="text-xs text-[var(--text-secondary)]">Cargando políticas…</div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {policies.map((p) => {
            const events = parseJsonList(p.event_types_json);
            const types = parseJsonList(p.device_types_json);
            const on = p.is_enabled === 1;
            const busy = busyId === p.id;
            return (
              <div
                key={p.id}
                className={`surface-card rounded-[var(--radius-panel)] p-3 flex flex-col gap-3 border ${
                  on ? 'border-emerald-500/30' : 'border-[var(--border-hairline)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs uppercase tracking-wide text-[var(--text-secondary)]">
                      Relevancia {p.relevance_rank}
                    </div>
                    <h2 className="text-sm font-semibold">{p.name}</h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {p.description}
                    </p>
                  </div>
                  <label
                    className={`shrink-0 min-h-11 inline-flex items-center gap-2 text-xs select-none px-1 ${
                      isAdmin && !busy ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                    }`}
                  >
                    <span className="text-[var(--text-secondary)]">{on ? 'Activa' : 'Apagada'}</span>
                    <span className="switch-track" data-on={on ? 'true' : 'false'} aria-hidden>
                      <span className="switch-thumb" />
                    </span>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      disabled={!isAdmin || busy}
                      onChange={(e) => togglePolicy(p, e.target.checked)}
                      aria-label={on ? 'Desactivar política' : 'Activar política'}
                    />
                  </label>
                </div>

                {!on && p.relevance_rank > 1 && (
                  <div className="text-xs text-[var(--text-secondary)]">
                    Desactivado — activar manualmente solo si el grupo puede absorber el volumen.
                  </div>
                )}

                <div className="text-xs text-[var(--text-secondary)] space-y-1">
                  <div>
                    Eventos:{' '}
                    <span className="font-mono-num">{events.join(', ') || '—'}</span>
                  </div>
                  <div>
                    Tipos equipo:{' '}
                    <span className="font-mono-num">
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
