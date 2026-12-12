import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, UserCheck, Users } from 'lucide-react';
import { api } from '../../api/client';
import type { HandoffSummary, IncidentDto, OnDutyOperator, SlaTargets } from '../../types';
import {
  CriticalityBadge,
  formatDateTime,
  formatRelativeTime,
} from '../../components/ui/Primitives';
import { DataCard, DataList, PageHeaderMobile } from '../../components/ui/ResponsiveData';
import { SlaBadge } from '../incidents/SlaBadge';

function buildFallbackSummary(
  incidents: IncidentDto[],
  onDuty: OnDutyOperator[],
  sla: SlaTargets
): HandoffSummary {
  const open = incidents.filter((i) => i.status !== 'resolved');
  const now = Date.now();
  let slaAtRisk = 0;
  for (const inc of open) {
    const targetMin = sla[inc.severity] ?? sla.normal;
    const due = new Date(inc.started_at).getTime() + targetMin * 60_000;
    if (due <= now + 30 * 60_000) slaAtRisk += 1;
  }
  return {
    generated_at: new Date().toISOString(),
    on_duty: onDuty,
    open_incidents: open.length,
    critical_open: open.filter((i) => i.severity === 'critical').length,
    high_open: open.filter((i) => i.severity === 'high').length,
    unassigned_open: open.filter((i) => !i.assigned_to).length,
    sla_at_risk: slaAtRisk,
    notes: null,
  };
}

export function HandoffPage({
  incidents,
  onSelectIncident,
  onSelectDevice,
  onToast,
}: {
  incidents: IncidentDto[];
  onSelectIncident: (id: string) => void;
  onSelectDevice: (id: string) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [summary, setSummary] = useState<HandoffSummary | null>(null);
  const [sla, setSla] = useState<SlaTargets>({ critical: 15, high: 60, warning: 240, normal: 480 });
  const [loading, setLoading] = useState(true);

  const openIncidents = useMemo(
    () => incidents.filter((i) => i.status !== 'resolved'),
    [incidents]
  );

  const sortedOpen = useMemo(() => {
    const order = { critical: 0, high: 1, warning: 2, normal: 3 } as const;
    return [...openIncidents].sort((a, b) => {
      const sa = order[a.severity] ?? 9;
      const sb = order[b.severity] ?? 9;
      if (sa !== sb) return sa - sb;
      return new Date(a.started_at).getTime() - new Date(b.started_at).getTime();
    });
  }, [openIncidents]);

  async function load() {
    setLoading(true);
    try {
      const [slaPolicy, onDuty] = await Promise.all([api.getSla(), api.listOnDuty()]);
      setSla(slaPolicy);
      try {
        const handoff = await api.getHandoff();
        setSummary(handoff);
      } catch {
        setSummary(buildFallbackSummary(openIncidents, onDuty, slaPolicy));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando turno', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidents.length]);

  const s =
    summary ??
    buildFallbackSummary(openIncidents, [], sla);

  return (
    <div className="h-full min-h-0 flex flex-col gap-4 overflow-y-auto md:overflow-hidden overscroll-contain">
      <PageHeaderMobile
        title="Pase de turno"
        subtitle="Resumen operativo para relevo: incidentes abiertos, riesgo SLA y operadores de guardia."
        actions={
          <p className="text-[11px] font-mono-num text-[var(--text-muted)]">
            {loading ? 'Actualizando…' : `Generado ${formatRelativeTime(s.generated_at)}`}
          </p>
        }
      />

      <div className="shrink-0 grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard
          label="Abiertos"
          value={String(s.open_incidents)}
          icon={<AlertTriangle className="w-4 h-4 text-rose-500" />}
        />
        <StatCard
          label="Críticos / altos"
          value={`${s.critical_open} / ${s.high_open}`}
          icon={<AlertTriangle className="w-4 h-4 text-amber-500" />}
        />
        <StatCard
          label="Sin dueño"
          value={String(s.unassigned_open)}
          icon={<Users className="w-4 h-4 text-[var(--text-muted)]" />}
        />
        <StatCard
          label="Riesgo SLA (30 min)"
          value={String(s.sla_at_risk)}
          icon={<Clock className="w-4 h-4 text-orange-500" />}
        />
      </div>

      <div className="shrink-0 surface-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-emerald-500" />
          <h2 className="text-sm font-semibold">De guardia</h2>
        </div>
        {s.on_duty.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No hay turno activo registrado ahora.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {s.on_duty.map((op) => (
              <li
                key={`${op.shift_id}-${op.user_id}`}
                className="text-xs px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
              >
                <span className="font-medium">{op.full_name}</span>
                <span className="text-[var(--text-muted)]"> · {op.shift_label}</span>
                {op.site_scope ? (
                  <span className="text-[10px] text-[var(--text-muted)]"> ({op.site_scope})</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {s.notes ? (
          <p className="text-xs text-[var(--text-secondary)] border-t border-[var(--border-hairline)] pt-3">
            {s.notes}
          </p>
        ) : null}
      </div>

      <div className="md:flex-1 md:min-h-0 flex flex-col gap-2 md:overflow-hidden">
        <div className="shrink-0 px-1">
          <h2 className="text-sm font-semibold">Incidentes por atender</h2>
        </div>
        {sortedOpen.length === 0 ? (
          <div className="md:flex-1 surface-card rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
            Sin incidentes abiertos — red estable.
          </div>
        ) : (
          <div className="md:flex-1 md:min-h-0 md:overflow-y-auto">
            <DataList>
              {sortedOpen.map((inc) => (
                <DataCard key={inc.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CriticalityBadge criticality={inc.severity} />
                        <span className="text-xs font-medium truncate">{inc.title}</span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {inc.device_name} · <span className="font-mono-num">{inc.device_ip}</span>
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)] font-mono-num">
                        {formatDateTime(inc.started_at)} ·{' '}
                        {inc.assigned_to_name ? `Dueño: ${inc.assigned_to_name}` : 'Sin dueño'}
                      </p>
                      <SlaBadge
                        startedAt={inc.started_at}
                        resolvedAt={inc.resolved_at}
                        status={inc.status}
                        targetMinutes={sla[inc.severity] ?? sla.normal}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onSelectIncident(inc.id)}
                        className="h-11 md:h-8 px-3 md:px-2.5 rounded-xl md:rounded-lg text-xs font-medium btn-primary cursor-pointer"
                      >
                        Abrir incidente
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectDevice(inc.device_id)}
                        className="h-11 md:h-8 px-3 md:px-2.5 rounded-xl md:rounded-lg text-xs font-medium btn-secondary cursor-pointer"
                      >
                        Ficha equipo
                      </button>
                    </div>
                  </div>
                </DataCard>
              ))}
            </DataList>
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="surface-card rounded-2xl p-4 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[var(--text-muted)] uppercase tracking-wider">
          {label}
        </span>
        {icon}
      </div>
      <div className="text-2xl font-semibold font-mono-num">{value}</div>
    </div>
  );
}