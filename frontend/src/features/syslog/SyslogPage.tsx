import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, RefreshCw, Search, Terminal, Trash2 } from 'lucide-react';
import { api, useRealtimeEvents } from '../../api/client';
import type { Criticality, RealtimeEvent, SyslogEventRow, SyslogRuleRow } from '../../types';
import { CriticalityBadge, formatDateTime, Modal } from '../../components/ui/Primitives';
import {
  DataCard,
  DataList,
  PageHeaderMobile,
} from '../../components/ui/ResponsiveData';

const SEV_COLOR: Record<number, string> = {
  0: 'bg-rose-600/20 text-rose-500 border-rose-500/30',
  1: 'bg-rose-500/20 text-rose-500 border-rose-500/30',
  2: 'bg-rose-500/15 text-rose-500 border-rose-500/30',
  3: 'bg-orange-500/15 text-orange-500 border-orange-500/30',
  4: 'bg-amber-500/15 text-amber-500 border-amber-500/30',
  5: 'bg-sky-500/10 text-sky-500 border-sky-500/20',
  6: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)]',
  7: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]',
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
    <div className="px-6 pt-12 pb-24 md:pb-12 text-center space-y-2 flex-1 flex flex-col items-center justify-center">
      <Terminal className="w-6 h-6 mx-auto text-[var(--text-muted)] opacity-60" />
      <p className="text-sm font-medium leading-relaxed">Esperando eventos Syslog</p>
      <p className="text-xs leading-relaxed text-[var(--text-muted)] max-w-md mx-auto">
        Apunta el Remote Logging de tu MikroTik, firewall o switch hacia la IP de MON-RED puerto UDP{' '}
        <code className="font-mono-num">5140</code> (o <code className="font-mono-num">514</code> en{' '}
        <code className="font-mono-num">mon-red.toml</code>).
      </p>
    </div>
  );

  function originLabel(e: SyslogEventRow) {
    return e.hostname || e.source_ip;
  }

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      <PageHeaderMobile
        title="Receptor Syslog de Red"
        titleMobile="Syslog de Red"
        subtitle="Recibe eventos en vivo (UDP) desde routers MikroTik, Cisco, switches, firewalls y servidores con reglas de alerta automática."
        actions={
          <>
            <button
              onClick={load}
              className="min-h-11 h-11 md:min-h-0 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            {isAdmin && (
              <button
                onClick={() => setRuleModal(true)}
                className="min-h-11 h-11 md:min-h-0 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nueva regla de alerta</span>
                <span className="sm:hidden">Regla</span>
              </button>
            )}
          </>
        }
      />

      {/* Syslog Alert Rules */}
      {rules.length > 0 ? (
        <div className="shrink-0 grid grid-cols-1 md:grid-cols-3 gap-3">
          {rules.map((r) => (
            <div key={r.id} className="surface-card rounded-xl p-3.5 flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold truncate">{r.name}</span>
                  <CriticalityBadge criticality={r.alert_criticality} />
                </div>
                <div className="text-xs font-mono-num text-[var(--text-muted)] break-all line-clamp-2">
                  Patrón: "{r.pattern || '*'}" · Sev ≤ {r.max_severity}
                </div>
              </div>
              {isAdmin && (
                <button
                  onClick={() => handleDeleteRule(r.id)}
                  className="min-h-11 min-w-11 h-11 w-11 md:min-h-0 md:min-w-0 md:h-auto md:w-auto md:p-1.5 rounded-xl md:rounded-md text-rose-500 hover:bg-[var(--bg-hover)] cursor-pointer inline-flex items-center justify-center shrink-0"
                  aria-label="Eliminar regla"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        isAdmin && (
          <div className="shrink-0 surface-card rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium">Sin reglas de alerta Syslog</p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Crea una regla para convertir mensajes coincidentes en alertas automáticas según severidad y criticidad.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRuleModal(true)}
              className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva regla de alerta
            </button>
          </div>
        )
      )}

      {/* Search & Severity Filter */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 sm:gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
          className="relative flex-1 min-w-0 sm:min-w-[240px] max-w-full sm:max-w-md"
        >
          <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar mensaje, IP origen o servicio..."
            className="w-full h-11 md:h-8 pl-8 pr-3 rounded-xl md:rounded-lg text-xs input-field"
          />
        </form>
        <select
          value={maxSev}
          onChange={(e) => setMaxSev(e.target.value)}
          className="h-11 md:h-8 px-2.5 rounded-xl md:rounded-lg text-xs input-field shrink-0"
        >
          <option value="">Todas las severidades</option>
          <option value="2">Solo Críticos (0-2)</option>
          <option value="3">Errores y superiores (0-3)</option>
          <option value="4">Warnings y superiores (0-4)</option>
        </select>
      </div>

      {/* Mobile card list */}
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain phone-island-pad">
        {events.length === 0 ? (
          emptyState
        ) : (
          <DataList>
            {events.map((e) => {
              const expanded = expandedId === e.id;
              return (
                <DataCard
                  key={e.id}
                  onClick={() => setExpandedId(expanded ? null : e.id)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] uppercase font-mono-num border ${
                            SEV_COLOR[e.severity] ?? SEV_COLOR[6]
                          }`}
                        >
                          {e.severity_label}
                        </span>
                        <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                          {formatDateTime(e.received_at)}
                        </span>
                      </div>
                      <div className="text-[13px] font-medium font-mono-num truncate">
                        {e.device_id ? (
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onSelectDevice(e.device_id!);
                            }}
                            className="hover:underline cursor-pointer"
                          >
                            {originLabel(e)}
                          </button>
                        ) : (
                          originLabel(e)
                        )}
                        {e.app_name ? (
                          <span className="text-[var(--text-muted)] font-normal"> · {e.app_name}</span>
                        ) : null}
                      </div>
                      <p
                        className={`text-[11px] font-mono-num text-[var(--text-secondary)] ${
                          expanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'
                        }`}
                      >
                        {e.message}
                      </p>
                    </div>
                    <span className="text-[var(--text-muted)] shrink-0 mt-0.5">
                      {expanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </span>
                  </div>
                </DataCard>
              );
            })}
          </DataList>
        )}
      </div>

      {/* Desktop Events Table */}
      <div className="hidden md:flex surface-card rounded-2xl overflow-hidden flex-1 min-h-0 flex-col">
        {events.length === 0 ? (
          emptyState
        ) : (
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--bg-surface)]">
                <tr className="border-b border-[var(--border-hairline)] text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-4">Fecha</th>
                  <th className="py-3 px-4">Sev</th>
                  <th className="py-3 px-4">Origen</th>
                  <th className="py-3 px-4">Servicio</th>
                  <th className="py-3 px-4">Mensaje</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {events.map((e) => (
                  <tr key={e.id} className="hover:bg-[var(--bg-hover)]/40">
                    <td className="py-2 px-4 whitespace-nowrap font-mono-num text-[11px] text-[var(--text-muted)]">
                      {formatDateTime(e.received_at)}
                    </td>
                    <td className="py-2 px-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] uppercase font-mono-num border ${
                          SEV_COLOR[e.severity] ?? SEV_COLOR[6]
                        }`}
                      >
                        {e.severity_label}
                      </span>
                    </td>
                    <td className="py-2 px-4 whitespace-nowrap font-mono-num">
                      {e.device_id ? (
                        <button
                          onClick={() => onSelectDevice(e.device_id!)}
                          className="hover:underline font-medium cursor-pointer"
                        >
                          {e.hostname || e.source_ip}
                        </button>
                      ) : (
                        <span>{e.source_ip}</span>
                      )}
                    </td>
                    <td className="py-2 px-4 whitespace-nowrap font-mono-num text-[var(--text-muted)]">
                      {e.app_name || '—'}
                    </td>
                    <td className="py-2 px-4 text-[var(--text-secondary)] font-mono-num text-[11px]">
                      {e.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={ruleModal} onClose={() => setRuleModal(false)} title="Nueva regla de alerta Syslog" maxWidth="max-w-md">
        <form onSubmit={handleCreateRule} className="space-y-4">
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Nombre</label>
            <input
              required
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              placeholder="Ej. Caída de enlace WAN MikroTik"
              className="w-full h-9 px-3 rounded-lg text-sm input-field"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
              Texto / patrón a detectar (insensible a mayúsculas)
            </label>
            <input
              required
              value={rPattern}
              onChange={(e) => setRPattern(e.target.value)}
              placeholder="Ej. link down, login failure, ether1"
              className="w-full h-9 px-3 rounded-lg text-sm font-mono-num input-field"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Severidad máx. Syslog</label>
              <select
                value={rMaxSev}
                onChange={(e) => setRMaxSev(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              >
                <option value={2}>0-2 (Crítico)</option>
                <option value={3}>0-3 (Error)</option>
                <option value={4}>0-4 (Warning)</option>
                <option value={6}>0-6 (Incluye Info)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">Criticidad de alerta</label>
              <select
                value={rCrit}
                onChange={(e) => setRCrit(e.target.value as Criticality)}
                className="w-full h-9 px-3 rounded-lg text-xs input-field"
              >
                <option value="critical">Crítico</option>
                <option value="high">Alto</option>
                <option value="warning">Alerta</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRuleModal(false)} className="h-9 px-4 rounded-lg text-xs btn-secondary cursor-pointer">
              Cancelar
            </button>
            <button type="submit" className="h-9 px-4 rounded-lg text-xs btn-primary cursor-pointer">
              Guardar regla
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
