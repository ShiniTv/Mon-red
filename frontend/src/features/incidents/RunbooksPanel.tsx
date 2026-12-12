import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import type { DeviceType, RunbookDto, RunbookStep } from '../../types';
import { Modal } from '../../components/ui/Primitives';

const INCIDENT_TYPES = [
  { id: '', label: 'Cualquier incidente' },
  { id: 'device_down', label: 'Equipo caído' },
  { id: 'device_degraded', label: 'Degradado' },
  { id: 'service_down', label: 'Servicio caído' },
  { id: 'ssl_expiring', label: 'Certificado' },
  { id: 'metric_threshold', label: 'Umbral' },
  { id: 'syslog_alert', label: 'Syslog' },
  { id: 'agent_service_down', label: 'Servicio Windows' },
  { id: 'snmp_alert', label: 'SNMP' },
  { id: 'interface_down', label: 'Puerto caído' },
];

const DEVICE_TYPES: Array<{ id: '' | DeviceType; label: string }> = [
  { id: '', label: 'Cualquier equipo' },
  { id: 'server', label: 'Servidor' },
  { id: 'workstation', label: 'PC' },
  { id: 'router', label: 'Router' },
  { id: 'switch', label: 'Switch' },
  { id: 'firewall', label: 'Firewall' },
  { id: 'printer', label: 'Impresora' },
  { id: 'fiscal_printer', label: 'Fiscal' },
  { id: 'camera', label: 'Cámara' },
  { id: 'dvr', label: 'DVR' },
  { id: 'pos', label: 'POS' },
  { id: 'ups', label: 'UPS' },
  { id: 'nas', label: 'NAS' },
  { id: 'ap', label: 'Access point' },
  { id: 'other', label: 'Otro' },
];

const emptyStep = (): RunbookStep => ({ title: '', detail: '' });

export function RunbooksPanel({
  isAdmin,
  onToast,
}: {
  isAdmin: boolean;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [rows, setRows] = useState<RunbookDto[]>([]);
  const [editing, setEditing] = useState<RunbookDto | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [incidentType, setIncidentType] = useState('');
  const [deviceType, setDeviceType] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [steps, setSteps] = useState<RunbookStep[]>([emptyStep()]);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      setRows(await api.listRunbooks());
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudieron cargar los procedimientos', 'error');
    }
  }

  useEffect(() => {
    load();
  }, []);

  function startCreate() {
    setEditing(null);
    setName('');
    setIncidentType('');
    setDeviceType('');
    setEnabled(true);
    setSteps([emptyStep()]);
    setOpen(true);
  }

  function startEdit(row: RunbookDto) {
    setEditing(row);
    setName(row.name);
    setIncidentType(row.incident_type);
    setDeviceType(row.device_type);
    setEnabled(row.is_enabled);
    setSteps(row.steps.length ? row.steps.map((s) => ({ ...s })) : [emptyStep()]);
    setOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const clean = steps
      .map((s) => ({ title: s.title.trim(), detail: s.detail.trim() }))
      .filter((s) => s.title);
    if (!name.trim() || !clean.length) {
      onToast('Hace falta un nombre y al menos un paso con título', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        incident_type: incidentType,
        device_type: deviceType,
        steps: clean,
        is_enabled: enabled,
      };
      if (editing) await api.updateRunbook(editing.id, payload);
      else await api.createRunbook(payload);
      onToast(editing ? 'Procedimiento actualizado' : 'Procedimiento creado', 'success');
      setOpen(false);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo guardar', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: RunbookDto) {
    if (!window.confirm(`¿Eliminar el procedimiento "${row.name}"?`)) return;
    try {
      await api.deleteRunbook(row.id);
      onToast('Procedimiento eliminado', 'info');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo eliminar', 'error');
    }
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
      <div className="shrink-0 flex items-center justify-between gap-3">
        <p className="text-xs text-[var(--text-muted)]">
          El más específico gana: tipo de incidente y de equipo, luego solo el incidente, luego solo el equipo, luego la guía general.
        </p>
        {isAdmin && (
          <button
            type="button"
            onClick={startCreate}
            className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer shrink-0 touch-manipulation"
          >
            <Plus className="w-3.5 h-3.5" />
            Nuevo
          </button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-auto space-y-2">
        {rows.map((row) => (
          <article key={row.id} className="surface-card rounded-2xl p-4 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-medium">{row.name}</h3>
                <p className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5">
                  {labelOf(INCIDENT_TYPES, row.incident_type)} · {labelOf(DEVICE_TYPES, row.device_type)}
                  {row.is_builtin ? ' · de fábrica' : ''}
                  {row.is_enabled ? '' : ' · desactivado'}
                </p>
              </div>
              {isAdmin && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(row)}
                    className="h-11 md:h-8 px-2.5 rounded-xl md:rounded-lg text-xs font-medium btn-secondary cursor-pointer touch-manipulation"
                  >
                    Editar
                  </button>
                  {!row.is_builtin && (
                    <button
                      type="button"
                      onClick={() => remove(row)}
                      className="h-11 w-11 md:h-8 md:w-8 rounded-xl md:rounded-lg btn-secondary inline-flex items-center justify-center cursor-pointer touch-manipulation"
                      aria-label="Eliminar procedimiento"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
            <ol className="text-xs text-[var(--text-secondary)] list-decimal pl-4 space-y-1">
              {row.steps.map((step, i) => (
                <li key={`${row.id}-${i}`}>
                  <span className="text-[var(--text-primary)]">{step.title}</span>
                  {step.detail ? ` — ${step.detail}` : ''}
                </li>
              ))}
            </ol>
          </article>
        ))}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Editar procedimiento' : 'Nuevo procedimiento'}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="h-8 px-3 rounded-lg text-xs btn-secondary cursor-pointer">
              Cancelar
            </button>
            <button
              type="submit"
              form="runbook-form"
              disabled={saving}
              className="h-8 px-3 rounded-lg text-xs btn-primary cursor-pointer"
            >
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        }
      >
        <form id="runbook-form" onSubmit={save} className="space-y-3">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre"
            className="w-full h-9 px-3 rounded-lg text-sm input-field"
          />
          <div className="grid grid-cols-2 gap-2">
            <select value={incidentType} onChange={(e) => setIncidentType(e.target.value)} className="h-9 px-2 rounded-lg text-xs input-field">
              {INCIDENT_TYPES.map((t) => (
                <option key={t.id || 'any-inc'} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <select value={deviceType} onChange={(e) => setDeviceType(e.target.value)} className="h-9 px-2 rounded-lg text-xs input-field">
              {DEVICE_TYPES.map((t) => (
                <option key={t.id || 'any-dev'} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Activo
          </label>
          <div className="space-y-2">
            {steps.map((step, index) => (
              <div key={index} className="space-y-1.5 p-2 rounded-lg border border-[var(--border-hairline)]">
                <input
                  value={step.title}
                  onChange={(e) =>
                    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, title: e.target.value } : s)))
                  }
                  placeholder={`Paso ${index + 1}`}
                  className="w-full h-8 px-2 rounded-lg text-xs input-field"
                />
                <textarea
                  value={step.detail}
                  onChange={(e) =>
                    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, detail: e.target.value } : s)))
                  }
                  rows={2}
                  placeholder="Qué mirar y qué hacer"
                  className="w-full px-2 py-1.5 rounded-lg text-xs input-field"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() => setSteps((prev) => [...prev, emptyStep()])}
              className="text-xs text-[var(--text-secondary)] cursor-pointer"
            >
              Añadir paso
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function labelOf(options: Array<{ id: string; label: string }>, id: string) {
  return options.find((o) => o.id === id)?.label ?? (id || 'Cualquiera');
}
