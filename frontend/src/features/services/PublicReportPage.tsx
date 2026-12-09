import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  LifeBuoy,
  Lock,
  MapPin,
  MessageSquareWarning,
  MinusCircle,
  Monitor,
  Paperclip,
  Plus,
  PlusCircle,
  Printer,
  Radar,
  Send,
  SlidersHorizontal,
  Terminal,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import type { ServiceCategory, ServicePriority } from '../../types';
import { SERVICE_DEPARTMENTS } from './departments';

type UrgencyUi = 'normal' | 'alta' | 'critica';

const URGENCY_TO_PRIORITY: Record<UrgencyUi, ServicePriority> = {
  normal: 'medium',
  alta: 'high',
  critica: 'critical',
};

const URGENCY_META: Record<
  UrgencyUi,
  { label: string; sla: string; dot: string; active: string }
> = {
  normal: {
    label: 'Normal',
    sla: '< 2h',
    dot: 'bg-sky-400',
    active: 'bg-sky-500/15 text-sky-200 border-sky-500/30',
  },
  alta: {
    label: 'Alta',
    sla: '< 45 min',
    dot: 'bg-amber-400',
    active: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
  },
  critica: {
    label: 'Crítica',
    sla: '< 15 min',
    dot: 'bg-rose-500',
    active: 'bg-rose-500/15 text-rose-200 border-rose-500/30',
  },
};

const CATEGORY_OPTIONS: { id: ServiceCategory; label: string }[] = [
  { id: 'red', label: 'Red / Wi-Fi' },
  { id: 'impresora', label: 'Impresoras' },
  { id: 'hardware', label: 'Hardware / PC' },
  { id: 'software', label: 'Software' },
  { id: 'facturacion', label: 'Facturación' },
  { id: 'caja', label: 'Caja / POS' },
  { id: 'camara', label: 'Cámara' },
  { id: 'otro', label: 'Otro' },
];

const QUICK_TEMPLATES: {
  title: string;
  cat: ServiceCategory;
  urg: UrgencyUi;
  icon: 'printer' | 'wifi' | 'monitor' | 'terminal';
  label: string;
}[] = [
  {
    title: 'No imprime la facturadora',
    cat: 'impresora',
    urg: 'alta',
    icon: 'printer',
    label: 'No imprime facturadora',
  },
  {
    title: 'Sin conexión a red / Wi-Fi',
    cat: 'red',
    urg: 'critica',
    icon: 'wifi',
    label: 'Sin red / Wi-Fi',
  },
  {
    title: 'PC lenta o congelada',
    cat: 'hardware',
    urg: 'normal',
    icon: 'monitor',
    label: 'PC lenta',
  },
  {
    title: 'Error en sistema de ventas',
    cat: 'software',
    urg: 'alta',
    icon: 'terminal',
    label: 'Error de sistema',
  },
];

function QuickIcon({ name }: { name: (typeof QUICK_TEMPLATES)[number]['icon'] }) {
  const cls = 'w-3.5 h-3.5 text-zinc-400';
  if (name === 'printer') return <Printer className={cls} />;
  if (name === 'wifi') return <WifiOff className={cls} />;
  if (name === 'monitor') return <Monitor className={cls} />;
  return <Terminal className={cls} />;
}

function setDynamicBrandingIcons(faviconUrl?: string | null, appleUrl?: string | null) {
  const head = document.head;
  const ensure = (rel: string, href: string, type?: string) => {
    let link = head.querySelector(`link[data-branding="${rel}"]`) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('data-branding', rel);
      link.rel = rel;
      head.appendChild(link);
    }
    link.href = href;
    if (type) link.type = type;
  };
  if (faviconUrl) {
    ensure('icon', faviconUrl);
    ensure('shortcut icon', faviconUrl);
  }
  if (appleUrl) {
    ensure('apple-touch-icon', appleUrl);
  }
}

function fieldClass(error?: boolean) {
  return `rounded-xl px-3 py-2.5 min-h-[44px] flex items-center gap-2 bg-white/[0.03] border transition-[border-color,box-shadow,background-color] duration-200 ease-out ${
    error
      ? 'border-rose-500/65 shadow-[0_0_0_3px_rgba(244,63,94,0.12)]'
      : 'border-white/[0.08] hover:border-white/[0.14] focus-within:border-emerald-500/55 focus-within:shadow-[0_0_0_3px_rgba(16,185,129,0.12)]'
  }`;
}

export function PublicReportPage() {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [orgName, setOrgName] = useState('MON-RED');
  const [markUrl, setMarkUrl] = useState<string | null>(null);

  const [pin, setPin] = useState('');
  const [pinVisible, setPinVisible] = useState(false);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('otro');
  const [urgency, setUrgency] = useState<UrgencyUi>('normal');
  const [department, setDepartment] = useState('');
  const [locationText, setLocationText] = useState('');
  const [hostname, setHostname] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [areaMenuOpen, setAreaMenuOpen] = useState(false);
  const [entered, setEntered] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ pin?: boolean; name?: boolean; title?: boolean }>(
    {}
  );
  const [toast, setToast] = useState<string | null>(null);
  const [done, setDone] = useState<{
    id: string;
    matched?: string | null;
    mac?: string | null;
    title: string;
    name: string;
    urgency: UrgencyUi;
    category: ServiceCategory;
    department: string;
    location: string;
    hostname: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    (async () => {
      try {
        const cfg = await api.publicReportConfig();
        setEnabled(cfg.enabled);
        setOrgName(cfg.org_name || 'MON-RED');
        setMarkUrl(cfg.mark_url || cfg.logo_url || null);
        if (cfg.org_name) {
          document.title = `${cfg.org_name} · Mesa IT`;
        }
        setDynamicBrandingIcons(cfg.favicon_url, cfg.apple_touch_url);
      } catch {
        setEnabled(false);
      } finally {
        setLoading(false);
        requestAnimationFrame(() => setEntered(true));
      }
    })();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    function onDocClick() {
      setAreaMenuOpen(false);
    }
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  useEffect(() => {
    if (!file) {
      setFilePreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const advancedSummary = useMemo(() => {
    const cat = CATEGORY_OPTIONS.find((c) => c.id === category)?.label ?? 'Otro';
    const parts = [cat];
    if (department) parts.push(department);
    if (hostname.trim()) parts.push(hostname.trim());
    return `· ${parts.join(' · ')}`;
  }, [category, department, hostname]);

  const sla = URGENCY_META[urgency];
  const reduceMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function resetFormKeepPin() {
    setTitle('');
    setDescription('');
    setCategory('otro');
    setUrgency('normal');
    setDepartment('');
    setLocationText('');
    setHostname('');
    setFile(null);
    setDetailOpen(false);
    setAdvancedOpen(false);
    setError(null);
    setFieldErrors({});
    setDone(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const nextErrs: typeof fieldErrors = {};
    if (pin.trim().length < 4) nextErrs.pin = true;
    if (!name.trim()) nextErrs.name = true;
    if (!title.trim()) nextErrs.title = true;
    setFieldErrors(nextErrs);
    if (Object.keys(nextErrs).length) {
      setError('Completa los campos obligatorios');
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
        priority: URGENCY_TO_PRIORITY[urgency],
        department: department || undefined,
        location_text: locationText.trim() || undefined,
        reported_hostname: hostname.trim() || undefined,
        file,
      });
      setDone({
        id: res.id,
        matched: res.matched_device_name,
        mac: res.matched_mac,
        title: title.trim(),
        name: name.trim(),
        urgency,
        category,
        department,
        location: locationText.trim(),
        hostname: hostname.trim(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo enviar el reporte';
      if (/PIN incorrecto/i.test(msg)) {
        setError('PIN incorrecto. Pide el PIN actualizado a TI e inténtalo de nuevo.');
        setFieldErrors((f) => ({ ...f, pin: true }));
      } else if (/desactivado/i.test(msg)) {
        setError('El portal está desactivado. Contacta a TI.');
      } else if (/Demasiados reportes/i.test(msg)) {
        setError('Demasiados reportes desde esta red. Espera un rato e inténtalo otra vez.');
      } else {
        setError(msg);
      }
    } finally {
      setSaving(false);
    }
  }

  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setToast('ID copiado al portapapeles');
    } catch {
      setToast(id);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center pb-[env(safe-area-inset-bottom)]">
        <div className="w-full max-w-xl px-4">
          <div className="h-[420px] rounded-2xl border border-white/[0.07] bg-[#121218] animate-pulse" />
        </div>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex items-center justify-center p-4 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-sm text-center space-y-3">
          <LifeBuoy className="w-8 h-8 mx-auto text-zinc-500" />
          <h1 className="text-lg font-semibold tracking-tight">Reportes públicos desactivados</h1>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Pide a TI que active el portal en Sistema → Reportes públicos.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 relative selection:bg-emerald-500/25 selection:text-emerald-200">
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 80% 50% at 50% -15%, rgba(16,185,129,0.14) 0%, rgba(16,185,129,0.03) 45%, transparent 75%), radial-gradient(ellipse 60% 45% at 85% 5%, rgba(59,130,246,0.05) 0%, transparent 65%)',
        }}
      />
      <div
        className="fixed inset-0 pointer-events-none opacity-80"
        style={{
          backgroundSize: '40px 40px',
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)',
          WebkitMaskImage:
            'radial-gradient(ellipse 75% 55% at 50% 15%, rgba(0,0,0,1) 20%, rgba(0,0,0,0) 100%)',
          maskImage:
            'radial-gradient(ellipse 75% 55% at 50% 15%, rgba(0,0,0,1) 20%, rgba(0,0,0,0) 100%)',
        }}
      />

      <header className="relative z-20 max-w-xl mx-auto px-4 pt-5 pb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs text-zinc-400">
          <span className="relative flex h-2 w-2">
            {!reduceMotion && (
              <span className="absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-40" />
            )}
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
          </span>
          <span className="font-medium text-zinc-300">Red operativa</span>
        </div>
      </header>

      <main className="relative z-10 max-w-xl mx-auto px-4 pt-2 pb-12">
        <section
          className={`relative rounded-2xl overflow-hidden border border-white/[0.08] shadow-[0_0_0_1px_rgba(255,255,255,0.06),0_24px_48px_-12px_rgba(0,0,0,0.72)] bg-gradient-to-b from-[#16161C] to-[#101014] ${
            reduceMotion
              ? ''
              : `transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  entered ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
                }`
          }`}
        >
          <div className="absolute top-0 left-[10%] right-[10%] h-px bg-gradient-to-r from-transparent via-white/22 to-transparent pointer-events-none" />

          <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="relative shrink-0">
                <div className="absolute -inset-1.5 rounded-[16px] bg-emerald-500/15 blur-md pointer-events-none" />
                <div className="relative w-11 h-11 rounded-[13px] overflow-hidden bg-[#0c0c0f] ring-1 ring-white/10 shadow-[0_4px_14px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center justify-center p-1.5">
                  {markUrl ? (
                    <img src={markUrl} alt="" className="w-full h-full object-contain" />
                  ) : (
                    <LifeBuoy className="w-5 h-5 text-emerald-400" />
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-[15px] sm:text-[16px] font-semibold tracking-[-0.01em] text-zinc-50 leading-snug break-words">
                    {orgName}
                  </h1>
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-medium uppercase tracking-wider rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                    Mesa IT
                  </span>
                </div>
                <p className="text-[12.5px] text-zinc-400 mt-0.5 leading-snug">
                  Reporta una falla en menos de 30 segundos
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/[0.03] border border-white/[0.07] text-[11px] shrink-0">
              <span className={`w-1.5 h-1.5 rounded-full ${sla.dot}`} />
              <span className="text-zinc-400 hidden sm:inline">Respuesta:</span>
              <span className="font-mono tabular-nums font-medium text-zinc-200">{sla.sla}</span>
            </div>
          </div>

          {done ? (
            <div
              className={`p-6 sm:p-8 text-center space-y-6 ${
                reduceMotion
                  ? ''
                  : 'animate-[fadeSlideUp_280ms_cubic-bezier(0.22,1,0.36,1)_forwards]'
              }`}
            >
              <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                  <span className="text-xs text-zinc-400">Ticket generado:</span>
                  <span className="text-xs font-mono font-semibold text-emerald-400">
                    #{done.id.slice(0, 8)}
                  </span>
                  <button
                    type="button"
                    title="Copiar ID"
                    onClick={() => copyId(done.id)}
                    className="text-zinc-400 hover:text-zinc-100 transition-colors duration-150 ease-out cursor-pointer p-1 min-w-[28px] min-h-[28px] inline-flex items-center justify-center"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-50 pt-1">
                  Reporte enviado al equipo técnico
                </h2>
                <p className="text-sm text-zinc-400 max-w-md mx-auto">
                  Prioridad asignada:{' '}
                  <span className="text-zinc-200 font-medium">
                    {URGENCY_META[done.urgency].label}
                  </span>
                  .
                </p>
              </div>

              <div className="text-left rounded-xl bg-black/35 border border-white/[0.07] p-4 space-y-2.5 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Solicitante</span>
                  <span className="text-zinc-200 font-medium text-right">{done.name}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Incidente</span>
                  <span className="text-zinc-200 font-medium text-right">{done.title}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Categoría · Área</span>
                  <span className="text-zinc-300 text-right">
                    {CATEGORY_OPTIONS.find((c) => c.id === done.category)?.label ?? done.category}
                    {done.department ? ` · ${done.department}` : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Ubicación / Equipo</span>
                  <span className="font-mono text-zinc-300 text-right">
                    {[done.location, done.hostname, done.matched].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={resetFormKeepPin}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl text-sm font-semibold bg-zinc-50 text-zinc-950 hover:bg-white active:scale-[0.97] transition-transform duration-150 ease-out cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Crear otro reporte
              </button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="p-5 sm:p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-zinc-300">
                      PIN <span className="text-rose-400">*</span>
                    </label>
                    <span className="text-[11px] text-zinc-500">4–6 dígitos</span>
                  </div>
                  <div className={fieldClass(fieldErrors.pin)}>
                    <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <input
                      type={pinVisible ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={12}
                      autoComplete="off"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                      placeholder="••••"
                      className="w-full bg-transparent text-sm font-mono tracking-[0.2em] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      title="Mostrar u ocultar PIN"
                      onClick={() => setPinVisible((v) => !v)}
                      className="text-zinc-500 hover:text-zinc-300 p-1.5 rounded-lg cursor-pointer min-w-[32px] min-h-[32px] inline-flex items-center justify-center"
                    >
                      {pinVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  {fieldErrors.pin && (
                    <p className="text-[11px] text-rose-400 mt-1">Ingresa mín. 4 dígitos.</p>
                  )}
                </div>

                <div className="sm:col-span-7">
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Tu nombre <span className="text-rose-400">*</span>
                  </label>
                  <div className={fieldClass(fieldErrors.name)}>
                    <User className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <input
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ej. Carlos Mendoza"
                      className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                  </div>
                  {fieldErrors.name && (
                    <p className="text-[11px] text-rose-400 mt-1">Indica quién reporta.</p>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-300">
                    ¿Qué ocurrió? <span className="text-rose-400">*</span>
                  </label>
                  <span className="text-[11px] text-zinc-500">Toca un atajo o escribe</span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => {
                        setTitle(tpl.title);
                        setCategory(tpl.cat);
                        setUrgency(tpl.urg);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 min-h-[36px] rounded-lg text-xs font-medium bg-white/[0.03] hover:bg-white/[0.08] active:scale-[0.98] text-zinc-300 border border-white/[0.07] cursor-pointer transition-[background-color,transform] duration-150 ease-out"
                    >
                      <QuickIcon name={tpl.icon} />
                      <span>{tpl.label}</span>
                    </button>
                  ))}
                </div>

                <div className={fieldClass(fieldErrors.title)}>
                  <MessageSquareWarning className="w-4 h-4 text-zinc-500 shrink-0" />
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ej. No imprime la facturadora en Caja 02"
                    className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
                {fieldErrors.title && (
                  <p className="text-[11px] text-rose-400">Describe brevemente qué está pasando.</p>
                )}

                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={() => setDetailOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-emerald-400 transition-colors duration-150 ease-out cursor-pointer min-h-[36px]"
                  >
                    {detailOpen ? (
                      <MinusCircle className="w-3.5 h-3.5" />
                    ) : (
                      <PlusCircle className="w-3.5 h-3.5" />
                    )}
                    <span>Agregar detalle o captura (opcional)</span>
                  </button>

                  {detailOpen && (
                    <div className="mt-2.5 space-y-2.5">
                      <div className="rounded-xl p-3 bg-white/[0.03] border border-white/[0.08]">
                        <textarea
                          rows={2}
                          maxLength={400}
                          value={description}
                          onChange={(e) => setDescription(e.target.value.slice(0, 400))}
                          placeholder="Código de error, desde qué hora ocurre o cualquier dato útil..."
                          className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none resize-none leading-relaxed"
                        />
                        <div className="pt-2 mt-1.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer transition-colors duration-150 min-h-[36px]"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                            <span>{file ? 'Cambiar captura' : 'Adjuntar captura'}</span>
                          </button>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0] ?? null;
                              setFile(f);
                              e.target.value = '';
                            }}
                          />
                          <span className="text-[11px] font-mono text-zinc-600">
                            {description.length} / 400
                          </span>
                        </div>
                      </div>

                      {filePreview && (
                        <div className="relative rounded-xl overflow-hidden border border-white/[0.1] bg-black/40">
                          <img
                            src={filePreview}
                            alt="Vista previa"
                            className="w-full max-h-48 object-contain bg-[#0a0a0c]"
                          />
                          <div className="absolute top-2 right-2 flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setFile(null)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] bg-black/70 border border-white/10 text-zinc-200 hover:text-white cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                              Quitar
                            </button>
                          </div>
                          <div className="px-3 py-1.5 text-[11px] text-zinc-400 truncate border-t border-white/[0.06] bg-black/50">
                            {file?.name}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end">
                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Urgencia</label>
                  <div className="grid grid-cols-3 p-1 rounded-xl bg-black/40 border border-white/[0.07] gap-1">
                    {(Object.keys(URGENCY_META) as UrgencyUi[]).map((u) => {
                      const meta = URGENCY_META[u];
                      const active = urgency === u;
                      return (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setUrgency(u)}
                          className={`flex items-center justify-center gap-1.5 py-2 px-2 min-h-[40px] rounded-lg text-xs font-medium border cursor-pointer transition-[background-color,color,transform] duration-150 ease-out ${
                            active
                              ? `${meta.active} shadow-[0_1px_3px_rgba(0,0,0,0.45)]`
                              : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04] active:scale-[0.98]'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    ¿Dónde estás? <span className="text-zinc-500 font-normal">(opcional)</span>
                  </label>
                  <div className={fieldClass()}>
                    <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <input
                      type="text"
                      value={locationText}
                      onChange={(e) => setLocationText(e.target.value)}
                      placeholder="Ej. Caja 02, Piso 1"
                      className="w-full bg-transparent text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.07] bg-white/[0.015] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="w-full px-3.5 py-3 min-h-[44px] flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors duration-150 ease-out cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span className="text-xs font-medium text-zinc-300">
                      Categoría, área y equipo
                    </span>
                    <span className="text-[11px] text-zinc-500 truncate">{advancedSummary}</span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform duration-200 ease-out ${
                      advancedOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {advancedOpen && (
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-white/[0.06] space-y-3.5">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                        Categoría
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {CATEGORY_OPTIONS.map((cat) => {
                          const active = category === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setCategory(cat.id)}
                              className={`flex items-center gap-2 px-2.5 py-2.5 min-h-[40px] rounded-xl text-xs font-medium border text-left cursor-pointer transition-colors duration-150 ease-out ${
                                active
                                  ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-300'
                                  : 'bg-white/[0.025] border-white/[0.07] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
                              }`}
                            >
                              <span className="truncate">{cat.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="relative">
                        <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                          Área
                        </label>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAreaMenuOpen((v) => !v);
                          }}
                          className="w-full rounded-xl px-3 py-2.5 min-h-[44px] flex items-center justify-between text-xs text-left bg-white/[0.03] border border-white/[0.08] cursor-pointer"
                        >
                          <span className={department ? 'text-zinc-100' : 'text-zinc-400'}>
                            {department || 'Seleccionar área...'}
                          </span>
                          <ChevronsUpDown className="w-3.5 h-3.5 text-zinc-500" />
                        </button>
                        {areaMenuOpen && (
                          <div
                            className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl bg-[#16161B] border border-white/10 shadow-2xl py-1 max-h-48 overflow-y-auto"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {SERVICE_DEPARTMENTS.map((area) => (
                              <button
                                key={area}
                                type="button"
                                onClick={() => {
                                  setDepartment(area);
                                  setAreaMenuOpen(false);
                                }}
                                className={`w-full px-3.5 py-2.5 min-h-[40px] text-left text-xs flex items-center justify-between hover:bg-white/[0.06] cursor-pointer ${
                                  department === area
                                    ? 'text-emerald-400 font-medium'
                                    : 'text-zinc-300'
                                }`}
                              >
                                <span>{area}</span>
                                {department === area && <Check className="w-3.5 h-3.5" />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[11px] font-medium text-zinc-400">
                            Equipo / PC
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const guessed =
                                typeof window !== 'undefined'
                                  ? window.location.hostname || ''
                                  : '';
                              if (guessed && guessed !== 'localhost') {
                                setHostname(guessed.toUpperCase());
                              } else {
                                setToast('Escribe el nombre del equipo manualmente');
                              }
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer min-h-[28px]"
                          >
                            <Radar className="w-3 h-3" />
                            <span>Detectar</span>
                          </button>
                        </div>
                        <div className={fieldClass()}>
                          <Cpu className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          <input
                            type="text"
                            value={hostname}
                            onChange={(e) => setHostname(e.target.value)}
                            placeholder="CAJA-03"
                            className="w-full bg-transparent text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {error && <p className="text-[11px] text-rose-400">{error}</p>}

              <div className="pt-2 border-t border-white/[0.07] flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
                <p className="text-[11px] text-zinc-600">Powered by MON-RED</p>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl text-sm font-semibold bg-gradient-to-b from-white to-zinc-200 text-zinc-950 hover:from-white hover:to-zinc-100 active:scale-[0.97] shadow-[0_1px_2px_rgba(0,0,0,0.5)] transition-transform duration-150 ease-out cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                  <span>{saving ? 'Enviando…' : 'Enviar reporte'}</span>
                </button>
              </div>
            </form>
          )}
        </section>
      </main>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#18181D] border border-white/10 shadow-2xl text-xs text-zinc-200">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      <style>{`
        @keyframes fadeSlideUp {
          from { opacity: 0; transform: translateY(8px) scale(0.99); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
        }
      `}</style>
    </div>
  );
}
