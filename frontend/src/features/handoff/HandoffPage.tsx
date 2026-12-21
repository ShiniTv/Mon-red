import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, UserCheck, Users } from 'lucide-react';
import { api } from '../../api/client';
import type { HandoffSummary, IncidentDto, OnDutyOperator, SlaTargets } from '../../types';
import {
  CriticalityBadge,
  formatDateTime,
  formatRelativeTime,
} from '../../components/ui/Primitives';
import { Button } from '../../components/ui/Button';
import { PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import {
  OperateRow,
  PageHeader,
  PanelShell,
} from '../../components/ui/ResponsiveData';
import {
  WorkbenchGrid,
  WorkbenchMain,
  WorkbenchRail,
} from '../../components/ui/WorkbenchGrid';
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
  onOpenShifts,
}: {
  incidents: IncidentDto[];
  onSelectIncident: (id: string) => void;
  onSelectDevice: (id: string) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onOpenShifts?: () => void;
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

  const guardiaTitle =
    s.on_duty.length > 0
      ? s.on_duty.map((o) => o.full_name).join(' · ')
      : 'Sin turno activo';

  const fillWorkbench = sortedOpen.length > 0 || s.on_duty.length > 0;

  return (
    <PageRoot>
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Pase de turno"
          subtitle="Resumen operativo para relevo: incidentes abiertos, riesgo SLA y operadores de guardia."
          actions={
            <div className="flex items-center gap-2 justify-end">
              {onOpenShifts && (
                <Button type="button" variant="secondary" size="sm" onClick={onOpenShifts}>
                  Programar turno
                </Button>
              )}
              <p className="text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
                {loading ? 'Actualizando…' : `Generado ${formatRelativeTime(s.generated_at)}`}
              </p>
            </div>
          }
        />
      </div>
      <p className="md:hidden shrink-0 text-[length:var(--type-caption)] font-mono-num text-[var(--text-muted)]">
        {loading ? 'Actualizando…' : `Generado ${formatRelativeTime(s.generated_at)}`}
      </p>

      <PageSituation
        variant="strip"
        eyebrow="Guardia actual"
        title={guardiaTitle}
        detail={
          s.on_duty.length > 0
            ? s.on_duty.map((o) => `${o.shift_label}${o.site_scope ? ` · ${o.site_scope}` : ''}`).join(' · ')
            : 'Nadie está de guardia ahora. El turno se programa en Incidentes → Turnos.'
        }
        chips={[
          {
            label: 'Abiertos',
            value: s.open_incidents,
            tone: s.open_incidents > 0 ? 'danger' : 'ok',
          },
          {
            label: 'Crít. / altos',
            value: `${s.critical_open}/${s.high_open}`,
            tone: s.critical_open > 0 ? 'danger' : s.high_open > 0 ? 'warn' : 'neutral',
          },
          {
            label: 'Riesgo SLA',
            value: s.sla_at_risk,
            tone: s.sla_at_risk > 0 ? 'warn' : 'ok',
          },
        ]}
      />

      <WorkbenchGrid layout="main-rail" fill={fillWorkbench}>
        <WorkbenchMain
          className={fillWorkbench ? 'md:flex md:flex-col md:min-h-0 md:h-full' : ''}
        >
          <PanelShell
            className={fillWorkbench ? 'md:flex-1 md:min-h-0' : ''}
            fill={sortedOpen.length > 0}
            title="Incidentes por atender"
            count={sortedOpen.length}
            bodyClassName={sortedOpen.length > 0 ? 'divide-y divide-[var(--border-hairline)]' : ''}
          >
            {sortedOpen.length === 0 ? (
              <div className="px-3 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Sin incidentes abiertos — red estable.
              </div>
            ) : (
              sortedOpen.map((inc) => (
                <HandoffIncidentRow
                  key={inc.id}
                  inc={inc}
                  sla={sla}
                  onSelectIncident={onSelectIncident}
                  onSelectDevice={onSelectDevice}
                />
              ))
            )}
          </PanelShell>
        </WorkbenchMain>

        <WorkbenchRail className={fillWorkbench ? 'md:flex md:flex-col md:min-h-0' : ''}>
          <PanelShell
            title={
              <span className="inline-flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-[var(--status-ok-fg)]" />
                De guardia
              </span>
            }
            count={s.on_duty.length}
            bodyClassName="px-3 py-2 space-y-1.5"
          >
            {s.on_duty.length === 0 ? (
              <div className="space-y-2">
                <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                  No hay turno activo registrado ahora. Esta pantalla solo muestra quién está de
                  guardia; no se configura en Sistema.
                </p>
                {onOpenShifts && (
                  <Button type="button" variant="secondary" size="sm" onClick={onOpenShifts}>
                    Programar turno
                  </Button>
                )}
              </div>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {s.on_duty.map((op) => (
                  <li
                    key={`${op.shift_id}-${op.user_id}`}
                    className="text-[length:var(--type-caption)] px-2 py-1 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
                  >
                    <span className="font-medium">{op.full_name}</span>
                    <span className="text-[var(--text-muted)]"> · {op.shift_label}</span>
                    {op.site_scope ? (
                      <span className="text-[var(--text-muted)]"> ({op.site_scope})</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {s.notes ? (
              <p className="text-[length:var(--type-label)] text-[var(--text-secondary)] border-t border-[var(--border-hairline)] pt-1.5">
                {s.notes}
              </p>
            ) : null}
            <div className="border-t border-[var(--border-hairline)] pt-2.5 flex flex-col gap-2 text-[length:var(--type-caption)] text-[var(--text-secondary)]">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Users className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <span className="truncate">Sin dueño</span>
                </span>
                <span className="font-mono-num font-semibold text-[var(--text-primary)] tabular-nums shrink-0">
                  {s.unassigned_open}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <span className="truncate">SLA en 30 min</span>
                </span>
                <span className="font-mono-num font-semibold text-[var(--text-primary)] tabular-nums shrink-0">
                  {s.sla_at_risk}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-[var(--status-warn-fg)] shrink-0" />
                  <span className="truncate">Abiertos</span>
                </span>
                <span className="font-mono-num font-semibold text-[var(--text-primary)] tabular-nums shrink-0">
                  {s.open_incidents}
                </span>
              </div>
            </div>
          </PanelShell>
        </WorkbenchRail>
      </WorkbenchGrid>
    </PageRoot>
  );
}

function HandoffIncidentRow({
  inc,
  sla,
  onSelectIncident,
  onSelectDevice,
}: {
  inc: IncidentDto;
  sla: SlaTargets;
  onSelectIncident: (id: string) => void;
  onSelectDevice: (id: string) => void;
}) {
  return (
    <OperateRow
      onClick={() => onSelectIncident(inc.id)}
      title={<span className="line-clamp-2">{inc.title}</span>}
      chips={
        <>
          <CriticalityBadge criticality={inc.severity} />
          <SlaBadge
            startedAt={inc.started_at}
            resolvedAt={inc.resolved_at}
            status={inc.status}
            targetMinutes={sla[inc.severity] ?? sla.normal}
          />
        </>
      }
      meta={
        <>
          <span>
            {inc.device_name} · <span className="font-mono-num">{inc.device_ip}</span>
          </span>
          <span>
            {formatDateTime(inc.started_at)} ·{' '}
            {inc.assigned_to_name ? `Dueño: ${inc.assigned_to_name}` : 'Sin dueño'}
          </span>
        </>
      }
      actions={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={() => onSelectIncident(inc.id)}>
            Abrir incidente
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => onSelectDevice(inc.device_id)}>
            Ficha equipo
          </Button>
        </>
      }
    />
  );
}