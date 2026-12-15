import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
import { api } from '../../api/client';
import type { AlertPolicyRow, DeviceDto } from '../../types';
import { Button } from '../../components/ui/Button';
import { Callout } from '../../components/ui/Callout';
import { EmptyWorkbench, PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import {
  OperateRow,
  PageHeader,
  PanelShell,
} from '../../components/ui/ResponsiveData';
import { WorkbenchGrid } from '../../components/ui/WorkbenchGrid';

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
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());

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

  const activeCount = policies.filter((p) => p.is_enabled === 1).length;
  const unreadPolicies = policies.filter(
    (p) => p.is_enabled === 0 && p.relevance_rank <= 2 && !readIds.has(p.id)
  );
  const unreadCount = unreadPolicies.length;
  const fillWorkbench = !loading && policies.length > 0;

  function markPolicyRead(id: string) {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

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
      markPolicyRead(p.id);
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

  function PolicyToggle({ p, on }: { p: AlertPolicyRow; on: boolean }) {
    const busy = busyId === p.id;
    return (
      <label
        className={`shrink-0 min-h-11 md:min-h-0 inline-flex items-center gap-2 text-[length:var(--type-caption)] select-none px-1 ${
          isAdmin && !busy ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
        }`}
        onClick={(e) => e.stopPropagation()}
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
    );
  }

  function PolicyRow({ p }: { p: AlertPolicyRow }) {
    const events = parseJsonList(p.event_types_json);
    const types = parseJsonList(p.device_types_json);
    const on = p.is_enabled === 1;
    const unread = !on && p.relevance_rank <= 2 && !readIds.has(p.id);
    return (
      <OperateRow
        onClick={() => markPolicyRead(p.id)}
        title={
          <span className={`line-clamp-2 ${unread ? 'font-semibold' : ''}`}>
            {unread && (
              <span
                className="inline-block w-2 h-2 rounded-full bg-[var(--accent-primary)] mr-1.5 align-middle shrink-0"
                aria-hidden
              />
            )}
            {p.name}
          </span>
        }
        chips={
          <>
            <span className="status-chip status-chip-neutral font-mono-num">
              Relev. {p.relevance_rank}
            </span>
            {on ? (
              <span className="status-chip status-chip-ok">Activa</span>
            ) : (
              <span className="status-chip status-chip-neutral">Apagada</span>
            )}
            {unread && <span className="status-chip status-chip-warn">Sin revisar</span>}
          </>
        }
        meta={
          <>
            <span className="line-clamp-2 text-[var(--text-secondary)] font-sans font-normal">
              {p.description}
            </span>
            {!on && p.relevance_rank > 1 && (
              <span>Desactivado — activar solo si el grupo aguanta el volumen.</span>
            )}
            <span>
              Eventos: <span className="font-mono-num">{events.join(', ') || '—'}</span>
            </span>
            <span>
              Tipos:{' '}
              <span className="font-mono-num">{types.length ? types.join(', ') : 'cualquiera'}</span>
              {' · '}
              Umbral {p.min_severity} · Renotify {p.renotify_interval_min} min
            </span>
          </>
        }
        actions={<PolicyToggle p={p} on={on} />}
      />
    );
  }

  if (!canOperate) {
    return (
      <div className="px-1 py-2 text-[length:var(--type-caption)] text-[var(--text-muted)]">
        Se requiere rol técnico o administrador para ver políticas de notificación.
      </div>
    );
  }

  const channelActions = (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={() => onOpenIncidentsTab('channels')}>
        Canales <ExternalLink className="w-3 h-3" />
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={() => onOpenIncidentsTab('templates')}>
        Plantillas <ExternalLink className="w-3 h-3" />
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={() => onOpenIncidentsTab('deliveries')}>
        Entregas <ExternalLink className="w-3 h-3" />
      </Button>
    </>
  );

  return (
    <PageRoot>
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Notificaciones"
          subtitle="WhatsApp es canal de acción: por defecto solo P1 envía. Activa más rangos solo si el grupo aguanta el volumen."
          actions={channelActions}
        />
      </div>

      <div className="md:hidden shrink-0 flex flex-wrap gap-1.5">{channelActions}</div>

      <PageSituation
        variant="strip"
        eyebrow="Políticas WhatsApp"
        title={unreadCount > 0 ? `${unreadCount} sin leer` : 'Bandeja al día'}
        detail={
          loading
            ? 'Cargando políticas…'
            : `${activeCount} activas · ${policies.length} total · toca una fila para marcar revisada`
        }
        chips={[
          {
            label: 'Activas',
            value: loading ? '—' : activeCount,
            tone: activeCount > 0 ? 'ok' : 'warn',
          },
          {
            label: 'Sin leer',
            value: loading ? '—' : unreadCount,
            tone: unreadCount > 0 ? 'warn' : 'neutral',
          },
          {
            label: 'Uplinks crít.',
            value: criticalUplinkCount,
            tone: criticalUplinkCount === 0 ? 'warn' : 'ok',
          },
        ]}
      />

      {criticalUplinkCount === 0 && (
        <Callout tone="warning" icon={ShieldAlert}>
          No hay router/firewall marcado como <strong>critical</strong>. Para que P1 cubra bien la
          caída de Internet, marca el gateway como criticidad crítica (y padre en topología si
          aplica).
        </Callout>
      )}

      <WorkbenchGrid layout="full" fill={fillWorkbench}>
        <div
          className={`min-w-0 flex flex-col ${
            fillWorkbench ? 'md:flex-1 md:min-h-0' : ''
          }`}
        >
          {loading ? (
            <div className="px-1 py-2 text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Cargando políticas…
            </div>
          ) : policies.length === 0 ? (
            <EmptyWorkbench
              title="No hay políticas configuradas"
              detail="Define rangos de alerta para WhatsApp desde Incidentes → reglas."
            />
          ) : (
            <PanelShell
              className={fillWorkbench ? 'md:flex-1 md:min-h-0' : ''}
              fill={fillWorkbench}
              title="Políticas de alerta WhatsApp"
              count={policies.length}
              bodyClassName="divide-y divide-[var(--border-hairline)]"
            >
              {policies.map((p) => (
                <PolicyRow key={p.id} p={p} />
              ))}
            </PanelShell>
          )}
        </div>
      </WorkbenchGrid>
    </PageRoot>
  );
}