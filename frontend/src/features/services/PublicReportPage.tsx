import React, { useEffect, useState } from 'react';
import { CheckCircle2, LifeBuoy, Lock, Send } from 'lucide-react';
import { api } from '../../api/client';
import type { ServiceCategory, ServicePriority } from '../../types';
import { SERVICE_DEPARTMENTS } from './departments';

const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  hardware: 'Equipo / hardware',
  red: 'Red / internet',
  impresora: 'Impresora',
  camara: 'Cámara',
  facturacion: 'Facturación',
  caja: 'Caja / POS',
  software: 'Software',
  otro: 'Otro',
};

const PRIORITY_LABELS: Record<ServicePriority, string> = {
  low: 'Baja',
  medium: 'Normal',
  high: 'Alta',
  critical: 'Urgente',
};

export function PublicReportPage() {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [orgName, setOrgName] = useState('MON-RED');
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('otro');
  const [priority, setPriority] = useState<ServicePriority>('medium');
  const [department, setDepartment] = useState('');
  const [locationText, setLocationText] = useState('');
  const [hostname, setHostname] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{
    id: string;
    matched?: string | null;
    mac?: string | null;
  } | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    (async () => {
      try {
        const cfg = await api.publicReportConfig();
        setEnabled(cfg.enabled);
        setOrgName(cfg.org_name || 'MON-RED');
      } catch {
        setEnabled(false);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!pin.trim()) {
      setError('Ingresa el PIN');
      return;
    }
    if (!name.trim() || !title.trim()) {
      setError('Nombre y título son obligatorios');
      return;
    }
    setSaving(true);
    try {
      const res = await api.createPublicTicket({
        pin: pin.trim(),
        requester_name: name.trim(),
        title: title.trim(),
        description: description.trim() || undefined,
        category,
        priority,
        department: department || undefined,
        location_text: locationText.trim() || undefined,
        reported_hostname: hostname.trim() || undefined,
      });
      setUnlocked(true);
      setDone({
        id: res.id,
        matched: res.matched_device_name,
        mac: res.matched_mac,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el reporte');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen dark bg-[var(--bg-canvas)] flex items-center justify-center text-xs text-[var(--text-muted)] pb-[env(safe-area-inset-bottom)]">
        Cargando portal…
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="min-h-screen dark bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-sm text-center space-y-3">
          <LifeBuoy className="w-8 h-8 mx-auto text-[var(--text-muted)]" />
          <h1 className="text-lg font-semibold">Reportes públicos desactivados</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Pide a TI que active el portal en Sistema → Reportes públicos.
          </p>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen dark bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4 pb-[env(safe-area-inset-bottom)]">
        <div className="w-full max-w-md surface-elevated rounded-2xl p-6 space-y-4 text-center">
          <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-400" />
          <h1 className="text-lg font-semibold">Reporte enviado</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Ticket <span className="font-mono-num">{done.id.slice(0, 8)}…</span>
          </p>
          {(done.matched || done.mac) && (
            <p className="text-[11px] text-[var(--text-muted)]">
              Equipo detectado: {done.matched ?? '—'}
              {done.mac ? ` · MAC ${done.mac}` : ''}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setDone(null);
              setTitle('');
              setDescription('');
              setHostname('');
              setLocationText('');
            }}
            className="h-10 w-full rounded-xl text-sm font-medium btn-secondary cursor-pointer"
          >
            Enviar otro reporte
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen dark bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-start sm:items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <form
        onSubmit={submit}
        className="w-full max-w-md surface-elevated rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-center">
            <LifeBuoy className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold tracking-tight truncate">{orgName}</h1>
            <p className="text-[11px] text-[var(--text-muted)]">Reportar falla / solicitud</p>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1">
            <Lock className="w-3 h-3" /> PIN de acceso
          </label>
          <input
            type="password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="h-11 w-full px-3 rounded-xl text-sm input-field"
            autoComplete="off"
            required
          />
          {unlocked && (
            <p className="text-[10px] text-emerald-400">PIN aceptado en el último envío</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] text-[var(--text-muted)]">Tu nombre</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11 w-full px-3 rounded-xl text-sm input-field"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] text-[var(--text-muted)]">¿Qué ocurrió?</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-11 w-full px-3 rounded-xl text-sm input-field"
            placeholder="Ej. No imprime la facturadora"
            required
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] text-[var(--text-muted)]">Detalle (opcional)</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="w-full px-3 py-2 rounded-xl text-sm input-field resize-y min-h-[80px]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="text-[11px] text-[var(--text-muted)]">Categoría</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ServiceCategory)}
              className="h-11 w-full px-3 rounded-xl text-sm input-field"
            >
              {(Object.keys(CATEGORY_LABELS) as ServiceCategory[]).map((k) => (
                <option key={k} value={k}>
                  {CATEGORY_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] text-[var(--text-muted)]">Urgencia</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as ServicePriority)}
              className="h-11 w-full px-3 rounded-xl text-sm input-field"
            >
              {(Object.keys(PRIORITY_LABELS) as ServicePriority[]).map((k) => (
                <option key={k} value={k}>
                  {PRIORITY_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] text-[var(--text-muted)]">Área</label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="h-11 w-full px-3 rounded-xl text-sm input-field"
            >
              <option value="">—</option>
              {SERVICE_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-[11px] text-[var(--text-muted)]">Ubicación</label>
            <input
              value={locationText}
              onChange={(e) => setLocationText(e.target.value)}
              className="h-11 w-full px-3 rounded-xl text-sm input-field"
              placeholder="Piso / caja / oficina"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] text-[var(--text-muted)]">
            Nombre del equipo / PC (opcional)
          </label>
          <input
            value={hostname}
            onChange={(e) => setHostname(e.target.value)}
            className="h-11 w-full px-3 rounded-xl text-sm input-field"
            placeholder="Ej. CAJA-03 o DESKTOP-XXXX"
          />
        </div>

        {error && <p className="text-[11px] text-rose-400">{error}</p>}

        <button
          type="submit"
          disabled={saving}
          className="h-11 w-full rounded-xl text-sm font-medium btn-primary inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          {saving ? 'Enviando…' : 'Enviar reporte'}
        </button>
      </form>
    </div>
  );
}
