import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api, useRealtimeEvents } from '../../api/client';
import type { Criticality, RealtimeEvent, SyslogEventRow, SyslogRuleRow } from '../../types';
import { Button } from '../../components/ui/Button';
import { Field, TextInput } from '../../components/ui/Field';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { CriticalityBadge, formatDateTime, Modal } from '../../components/ui/Primitives';
import { PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import {
  DataCard,
  DataList,
  OperateRow,
  PageHeader,
  PanelShell,
} from '../../components/ui/ResponsiveData';
import { WorkbenchGrid } from '../../components/ui/WorkbenchGrid';

const SEV_COLOR: Record<number, string> = {
  0: 'status-chip status-chip-danger',
  1: 'status-chip status-chip-danger',
  2: 'status-chip status-chip-danger',
  3: 'status-chip status-chip-warn',
  4: 'status-chip status-chip-warn',
  5: 'status-chip status-chip-info',
  6: 'status-chip status-chip-neutral',
  7: 'status-chip status-chip-neutral',
};

export function SyslogPage({
  isAdmin,
  filterIp,
  onSelectDevice,
  onToast,
}: {
  isAdmin: boolean;
  filterIp?: string;
  onSelectDevice: (id: string) => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [events, setEvents] = useState<SyslogEventRow[]>([]);
  const liveIds = useRef(new Set<number>());
  const [rules, setRules] = useState<SyslogRuleRow[]>([]);
  const [search, setSearch] = useState('');
  const [maxSev, setMaxSev] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [ruleModal, setRuleModal] = useState(false);
  const [rName, setRName] = useState('');
  const [rPattern, setRPattern] = useState('');
  const [rMaxSev, setRMaxSev] = useState(3);
  const [rCrit, setRCrit] = useState<Criticality>('high');

  async function load() {
    setLoading(true);
    try {
      const [ev, rl] = await Promise.all([
        api.listSyslog({
          search: search.trim() || undefined,
          max_severity: maxSev !== '' ? Number(maxSev) : undefined,
          limit: 200,
        }),
        api.listSyslogRules(),
      ]);
      setEvents(ev);
      setRules(rl);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando syslog', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [maxSev]);

  useEffect(() => {
    if (!filterIp) return;
    setSearch(filterIp);
    setLoading(true);
    api
      .listSyslog({
        search: filterIp,
        max_severity: maxSev !== '' ? Number(maxSev) : undefined,
        limit: 200,
      })
      .then(setEvents)
      .catch((err) =>
        onToast(err instanceof Error ? err.message : 'Error cargando syslog', 'error')
      )
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterIp]);

  useRealtimeEvents(true, (ev: RealtimeEvent) => {
    if (ev.type === 'syslog_event') {
      const row = ev.payload;
      if (liveIds.current.has(row.id)) return;
      liveIds.current.add(row.id);
      setEvents((prev) => {
        if (prev.some((e) => e.id === row.id)) return prev;
        return [row, ...prev].slice(0, 250);
      });
    }
  });

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createSyslogRule({
        name: rName.trim(),
        pattern: rPattern.trim(),
        max_severity: rMaxSev,
        alert_criticality: rCrit,
      });
      onToast('Regla Syslog creada', 'success');
      setRuleModal(false);
      setRName('');
      setRPattern('');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error creando regla', 'error');
    }
  }

  async function handleDeleteRule(id: string) {
    try {
      await api.deleteSyslogRule(id);
      onToast('Regla eliminada', 'info');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando regla', 'error');
    }
  }

  const emptyState = (
    <div className="px-1 py-2 text-left text-[length:var(--type-caption)] text-[var(--text-muted)]">
      Esperando eventos Syslog. Apunta Remote Logging a UDP{' '}
      <code className="font-mono-num">5140</code> (o <code className="font-mono-num">514</code> en{' '}
      <code className="font-mono-num">mon-red.toml</code>).
    </div>
  );

  function originLabel(e: SyslogEventRow) {
    return e.hostname || e.source_ip;
  }

  const errorCount = events.filter((e) => e.severity <= 3).length;
  const fillWorkbench = events.length > 0;

  return (
    <PageRoot>
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Receptor Syslog de Red"
          titleMobile="Syslog de Red"
          subtitle="Recibe eventos en vivo (UDP) desde routers MikroTik, Cisco, switches, firewalls y servidores con reglas de alerta automática."
          actions={
            <>
              <Button type="button" variant="secondary" size="sm" onClick={load}>
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Actualizar
              </Button>
              {isAdmin && (
                <Button type="button" variant="primary" size="sm" onClick={() => setRuleModal(true)}>
                  <Plus className="w-3.5 h-3.5" />
                  Nueva regla de alerta
                </Button>
              )}
            </>
          }
        />
      </div>

      <div className="md:hidden shrink-0 flex items-center justify-end gap-1.5">
        <Button type="button" variant="secondary" size="sm" className="!px-0 w-11" onClick={load} aria-label="Actualizar">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </Button>
        {isAdmin && (
          <Button type="button" variant="primary" size="sm" onClick={() => setRuleModal(true)}>
            <Plus className="w-3.5 h-3.5" />
            Regla
          </Button>
        )}
      </div>

      <PageSituation
        variant="strip"
        eyebrow="Syslog en vivo"
        title={errorCount > 0 ? `${errorCount} errores recientes` : 'Sin errores críticos'}
        detail={`${events.length} eventos cargados · ${rules.length} reglas de alerta`}
        chips={[
          {
            label: 'Eventos',
            value: events.length,
            tone: 'neutral',
          },
          {
            label: 'Sev ≤ 3',
            value: errorCount,
            tone: errorCount > 0 ? 'danger' : 'ok',
          },
          {
            label: 'Reglas',
            value: rules.length,
            tone: rules.length > 0 ? 'ok' : 'neutral',
          },
        ]}
      />

      {/* Syslog Alert Rules */}
      {rules.length > 0 ? (
        <PanelShell
          className="shrink-0"
          title="Reglas de alerta Syslog"
          count={rules.length}
          bodyClassName="divide-y divide-[var(--border-hairline)]"
        >
          {rules.map((r) => (
            <OperateRow
              key={r.id}
              title={r.name}
              chips={<CriticalityBadge criticality={r.alert_criticality} />}
              meta={
                <span className="break-all line-clamp-2">
                  Patrón: &quot;{r.pattern || '*'}&quot; · Sev ≤ {r.max_severity}
                </span>
              }
              actions={
                isAdmin ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="text-[var(--status-danger-fg)]"
                    onClick={() => handleDeleteRule(r.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </Button>
                ) : undefined
              }
            />
          ))}
        </PanelShell>
      ) : (
        isAdmin && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-1 py-1">
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Sin reglas de alerta Syslog. Crea una para convertir mensajes coincidentes en alertas.
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="shrink-0"
              onClick={() => setRuleModal(true)}
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva regla
            </Button>
          </div>
        )
      )}

      <WorkbenchGrid layout="full" fill={fillWorkbench}>
        <div
          className={`min-w-0 flex flex-col gap-2 md:gap-2.5 ${
            fillWorkbench ? 'md:flex-1 md:min-h-0' : ''
          }`}
        >
      {/* Search & Severity Filter */}
      <div className="shrink-0 flex flex-col md:flex-row md:flex-wrap items-stretch md:items-center gap-1.5 md:gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
          className="relative flex-1 min-w-0 md:max-w-sm"
        >
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <TextInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar mensaje, IP origen o servicio..."
            aria-label="Filtrar mensaje, IP origen o servicio..."
            className="!pl-8"
          />
        </form>
        <SelectMenu
          label="Severidad"
          value={maxSev || 'all'}
          onChange={(id) => setMaxSev(id === 'all' ? '' : id)}
          className="shrink-0"
          options={[
            { id: 'all', label: 'Todas las severidades' },
            { id: '2', label: 'Solo críticos (0-2)' },
            { id: '3', label: 'Errores y superiores (0-3)' },
            { id: '4', label: 'Warnings y superiores (0-4)' },
          ]}
        />
      </div>

      {/* Phone card list */}
      <div className={`md:hidden ${fillWorkbench ? 'flex-1 min-h-0' : ''} overflow-y-auto overscroll-contain`}>
        {events.length === 0 ? (
          emptyState
        ) : (
          <PanelShell
            className="h-full min-h-0"
            fill
            title="Eventos en vivo"
            count={events.length}
            bodyClassName="divide-y divide-[var(--border-hairline)]"
          >
            {events.map((e) => {
              const expanded = expandedId === e.id;
              return (
                <DataCard key={e.id} className="!p-0 !rounded-none border-0 shadow-none">
                  <OperateRow
                    onClick={() => setExpandedId(expanded ? null : e.id)}
                    title={
                      e.device_id ? (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onSelectDevice(e.device_id!);
                          }}
                          className="font-mono-num hover:underline cursor-pointer text-left truncate max-w-full"
                        >
                          {originLabel(e)}
                        </button>
                      ) : (
                        <span className="font-mono-num truncate">{originLabel(e)}</span>
                      )
                    }
                    chips={
                      <span
                        className={`px-1.5 py-px rounded text-[length:var(--type-caption)] uppercase font-mono-num border ${
                          SEV_COLOR[e.severity] ?? SEV_COLOR[6]
                        }`}
                      >
                        {e.severity_label}
                      </span>
                    }
                    meta={
                      <>
                        <span>{formatDateTime(e.received_at)}</span>
                        {e.app_name && <span>{e.app_name}</span>}
                        <span
                          className={`w-full basis-full font-mono-num text-[var(--text-secondary)] font-sans font-normal ${
                            expanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'
                          }`}
                        >
                          {e.message}
                        </span>
                      </>
                    }
                    metric={
                      expanded ? (
                        <ChevronUp className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      )
                    }
                  />
                </DataCard>
              );
            })}
          </PanelShell>
        )}
      </div>

      {/* Desktop Events Table */}
      <div className={`hidden md:flex surface-card overflow-hidden flex-col rounded-[var(--radius-panel)] ${fillWorkbench ? 'flex-1 min-h-0' : ''}`}>
        {events.length === 0 ? (
          emptyState
        ) : (
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-left border-collapse text-[length:var(--type-label)]">
              <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                <tr className="border-b border-[var(--border-hairline)] text-[length:var(--type-caption)] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-2 px-3">Fecha</th>
                  <th className="py-2 px-3">Sev</th>
                  <th className="py-2 px-3">Origen</th>
                  <th className="py-2 px-3">Servicio</th>
                  <th className="py-2 px-3">Mensaje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {events.map((e) => (
                  <tr key={e.id} className="hover:bg-[var(--bg-hover)]/40">
                    <td className="py-1.5 px-3 whitespace-nowrap font-mono-num text-[length:var(--type-caption)] text-[var(--text-muted)]">
                      {formatDateTime(e.received_at)}
                    </td>
                    <td className="py-1.5 px-3 whitespace-nowrap">
                      <span
                        className={`px-1.5 py-px rounded text-[length:var(--type-caption)] uppercase font-mono-num border ${
                          SEV_COLOR[e.severity] ?? SEV_COLOR[6]
                        }`}
                      >
                        {e.severity_label}
                      </span>
                    </td>
                    <td className="py-1.5 px-3 whitespace-nowrap font-mono-num">
                      {e.device_id ? (
                        <button
                          type="button"
                          onClick={() => onSelectDevice(e.device_id!)}
                          className="hover:underline font-medium cursor-pointer"
                        >
                          {e.hostname || e.source_ip}
                        </button>
                      ) : (
                        <span>{e.source_ip}</span>
                      )}
                    </td>
                    <td className="py-1.5 px-3 whitespace-nowrap font-mono-num text-[var(--text-muted)]">
                      {e.app_name || '—'}
                    </td>
                    <td className="py-1.5 px-3 text-[var(--text-secondary)] font-mono-num text-[length:var(--type-caption)]">
                      {e.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </div>
      </WorkbenchGrid>

      <Modal open={ruleModal} onClose={() => setRuleModal(false)} title="Nueva regla de alerta Syslog" maxWidth="max-w-md">
        <form onSubmit={handleCreateRule} className="space-y-3">
          <Field label="Nombre">
            <TextInput
              required
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              placeholder="Ej. Caída de enlace WAN MikroTik"
            />
          </Field>
          <Field label="Texto / patrón a detectar (insensible a mayúsculas)">
            <TextInput
              required
              value={rPattern}
              onChange={(e) => setRPattern(e.target.value)}
              placeholder="Ej. link down, login failure, ether1"
              className="font-mono-num"
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Severidad máx. Syslog">
              <SelectMenu
                label="Severidad máx. Syslog"
                className="w-full"
                value={String(rMaxSev)}
                onChange={(id) => setRMaxSev(Number(id))}
                options={[
                  { id: '2', label: '0-2 (Crítico)' },
                  { id: '3', label: '0-3 (Error)' },
                  { id: '4', label: '0-4 (Warning)' },
                  { id: '6', label: '0-6 (Incluye Info)' },
                ]}
              />
            </Field>
            <Field label="Criticidad de alerta">
              <SelectMenu
                label="Criticidad de alerta"
                className="w-full"
                value={rCrit}
                onChange={(id) => setRCrit(id as Criticality)}
                options={[
                  { id: 'critical', label: 'Crítico' },
                  { id: 'high', label: 'Alto' },
                  { id: 'warning', label: 'Alerta' },
                ]}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setRuleModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Guardar regla
            </Button>
          </div>
        </form>
      </Modal>
    </PageRoot>
  );
}
