import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CircleHelp,
  Copy,
  Eye,
  EyeOff,
  ImagePlus,
  LifeBuoy,
  Lock,
  Monitor,
  Plus,
  Printer,
  Receipt,
  Terminal,
  User,
  WifiOff,
  X,
  ZoomIn,
} from 'lucide-react';
import { api } from '../../api/client';
import { BuhoMark } from '../../components/ui/BuhoMark';
import { ThemeToggleButton } from '../../components/ui/ThemeToggleButton';
import { Modal } from '../../components/ui/Primitives';
import type { ServiceCategory, ServicePriority } from '../../types';

type UrgencyUi = 'normal' | 'alta' | 'critica';

const URGENCY_TO_PRIORITY: Record<UrgencyUi, ServicePriority> = {
  normal: 'medium',
  alta: 'high',
  critica: 'critical',
};

const URGENCY_META: Record<UrgencyUi, { label: string; sla: string; hint: string }> = {
  normal: {
    label: 'Normal',
    sla: '< 2h',
    hint: 'Hasta 2 h',
  },
  alta: {
    label: 'Alta',
    sla: '< 45 min',
    hint: 'Hasta 45 min',
  },
  critica: {
    label: 'Crítica',
    sla: '< 15 min',
    hint: 'Hasta 15 min',
  },
};

const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  red: 'Red / Wi-Fi',
  impresora: 'Impresoras',
  hardware: 'Hardware / PC',
  software: 'Software',
  facturacion: 'Facturación',
  caja: 'Caja / POS',
  camara: 'Cámara',
  otro: 'Otro',
};

type QuickIconName = 'printer' | 'wifi' | 'monitor' | 'terminal' | 'receipt' | 'help';

const QUICK_TEMPLATES: {
  id: string;
  title: string;
  cat: ServiceCategory;
  urg: UrgencyUi;
  icon: QuickIconName;
  label: string;
}[] = [
  {
    id: 'facturadora',
    title: 'No imprime la facturadora',
    cat: 'impresora',
    urg: 'alta',
    icon: 'printer',
    label: 'No imprime facturadora',
  },
  {
    id: 'red',
    title: 'Sin conexión a red / Wi-Fi',
    cat: 'red',
    urg: 'critica',
    icon: 'wifi',
    label: 'Sin red / Wi-Fi',
  },
  {
    id: 'pc',
    title: 'PC lenta o no enciende',
    cat: 'hardware',
    urg: 'normal',
    icon: 'monitor',
    label: 'PC lenta/no enciende',
  },
  {
    id: 'sistema',
    title: 'Error en sistema de ventas',
    cat: 'software',
    urg: 'alta',
    icon: 'terminal',
    label: 'Error de sistema',
  },
  {
    id: 'impresora',
    title: 'Error de impresora',
    cat: 'impresora',
    urg: 'alta',
    icon: 'printer',
    label: 'Error de impresora',
  },
  {
    id: 'facturacion',
    title: 'Error de facturación',
    cat: 'facturacion',
    urg: 'alta',
    icon: 'receipt',
    label: 'Error de facturación',
  },
  {
    id: 'otros',
    title: 'Otros',
    cat: 'otro',
    urg: 'normal',
    icon: 'help',
    label: 'Otros',
  },
];

function QuickIcon({ name }: { name: QuickIconName }) {
  const cls = 'report-choice-icon';
  if (name === 'printer') return <Printer className={cls} />;
  if (name === 'wifi') return <WifiOff className={cls} />;
  if (name === 'monitor') return <Monitor className={cls} />;
  if (name === 'receipt') return <Receipt className={cls} />;
  if (name === 'help') return <CircleHelp className={cls} />;
  return <Terminal className={cls} />;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PublicReportPage({
  dark,
  onToggleDark,
  productName = 'B.U.H.O',
  systemMarkSrc,
}: {
  dark: boolean;
  onToggleDark: () => void;
  productName?: string;
  systemMarkSrc?: string;
}) {
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(false);
  const [orgName, setOrgName] = useState('MON-RED');

  const [pin, setPin] = useState('');
  const [pinVisible, setPinVisible] = useState(false);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('otro');
  const [urgency, setUrgency] = useState<UrgencyUi>('normal');
  const [selectedShortcut, setSelectedShortcut] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<'none' | 'preview' | 'confirm'>('none');
  const [returnToConfirm, setReturnToConfirm] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    pin?: boolean;
    name?: boolean;
    title?: boolean;
    detail?: boolean;
  }>({});
  const [toast, setToast] = useState<string | null>(null);
  const [done, setDone] = useState<{
    id: string;
    matched?: string | null;
    title: string;
    name: string;
    urgency: UrgencyUi;
    category: ServiceCategory;
    hasFile: boolean;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLTextAreaElement>(null);
  const otrosSelected = selectedShortcut === 'otros';

  useEffect(() => {
    (async () => {
      try {
        const cfg = await api.publicReportConfig();
        setEnabled(cfg.enabled);
        setOrgName(cfg.org_name || productName);
        document.title = `${productName} · Reportar una falla`;
      } catch {
        setEnabled(false);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!file) {
      setFilePreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!otrosSelected) return;
    const id = window.setTimeout(() => detailRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [otrosSelected]);

  const sla = URGENCY_META[urgency];

  function resetFormKeepPin() {
    setTitle('');
    setDescription('');
    setCategory('otro');
    setUrgency('normal');
    setSelectedShortcut(null);
    setFile(null);
    setModalMode('none');
    setReturnToConfirm(false);
    setError(null);
    setFieldErrors({});
    setDone(null);
  }

  function openPreviewModal(fromConfirm = false) {
    if (!file || !filePreview) return;
    setReturnToConfirm(fromConfirm);
    setModalMode('preview');
  }

  function closePreviewModal() {
    setModalMode(returnToConfirm ? 'confirm' : 'none');
    setReturnToConfirm(false);
  }

  function validationMessage(errs: typeof fieldErrors) {
    const missing: string[] = [];
    if (errs.name) missing.push('tu nombre');
    if (errs.pin) missing.push('tu PIN de acceso');
    if (errs.title) missing.push('qué ocurrió');
    if (errs.detail) missing.push('la descripción del problema');
    if (!missing.length) return null;
    if (missing.length === 1) return `Falta ${missing[0]}.`;
    return `Faltan ${missing.slice(0, -1).join(', ')} y ${missing[missing.length - 1]}.`;
  }

  function clearFieldError(key: keyof typeof fieldErrors) {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev, [key]: false };
      setError((current) => {
        if (!current || !(current.startsWith('Falta ') || current.startsWith('Faltan '))) return current;
        return validationMessage(next);
      });
      return next;
    });
  }

  function chooseShortcut(tpl: (typeof QUICK_TEMPLATES)[number]) {
    setSelectedShortcut(tpl.id);
    setTitle(tpl.title);
    setCategory(tpl.cat);
    setUrgency(tpl.urg);
    if (tpl.id !== 'otros') setDescription('');
    setFieldErrors((prev) => {
      const next = { ...prev, title: false, detail: false };
      setError((current) => {
        if (!current || !(current.startsWith('Falta ') || current.startsWith('Faltan '))) return current;
        return validationMessage(next);
      });
      return next;
    });
  }

  function onPickFile(next: File | null) {
    if (!next) {
      setFile(null);
      return;
    }
    if (!next.type.startsWith('image/')) {
      setModalMode('none');
      setReturnToConfirm(false);
      setError('Adjunta una captura o foto del problema (imagen).');
      return;
    }
    setError(null);
    setFile(next);
  }

  function resolvedSubmitTitle(): string {
    const detail = description.trim();
    const trimmed = title.trim();
    if (otrosSelected && (!trimmed || trimmed === 'Otros')) {
      return detail.slice(0, 200);
    }
    return trimmed;
  }

  function handlePreSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const nextErrs: typeof fieldErrors = {};
    if (pin.trim().length < 4) nextErrs.pin = true;
    if (!name.trim()) nextErrs.name = true;

    const detail = description.trim();
    const submitTitle = resolvedSubmitTitle();
    if (otrosSelected && !detail) nextErrs.detail = true;
    if (!submitTitle && !nextErrs.detail) nextErrs.title = true;

    setFieldErrors(nextErrs);
    if (Object.keys(nextErrs).length) {
      setError(validationMessage(nextErrs));
      if (nextErrs.name) nameRef.current?.focus();
      else if (nextErrs.pin) pinRef.current?.focus();
      else if (nextErrs.title) titleRef.current?.focus();
      else if (nextErrs.detail) detailRef.current?.focus();
      return;
    }

    setReturnToConfirm(false);
    setModalMode('confirm');
  }

  async function confirmAndSend() {
    if (saving) return;
    const detail = description.trim();
    const submitTitle = resolvedSubmitTitle();

    setSaving(true);
    setError(null);
    try {
      const res = await api.createPublicTicket({
        pin: pin.trim(),
        requester_name: name.trim(),
        title: submitTitle,
        description: otrosSelected ? detail || undefined : undefined,
        category,
        priority: URGENCY_TO_PRIORITY[urgency],
        issue_key: selectedShortcut || undefined,
        file,
      });
      setModalMode('none');
      setReturnToConfirm(false);
      setDone({
        id: res.id,
        matched: res.matched_device_name,
        title: submitTitle,
        name: name.trim(),
        urgency,
        category,
        hasFile: !!file,
      });
    } catch (err) {
      setModalMode('none');
      setReturnToConfirm(false);
      const msg = err instanceof Error ? err.message : 'No se pudo enviar el reporte';
      if (/PIN incorrecto/i.test(msg)) {
        setError('PIN incorrecto. Pide el PIN actualizado a TI e inténtalo de nuevo.');
        setFieldErrors((f) => ({ ...f, pin: true }));
        window.setTimeout(() => pinRef.current?.focus(), 0);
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
      <div className="report-shell relative h-dvh overflow-y-auto flex items-center justify-center pb-[env(safe-area-inset-bottom)]">
        <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))]">
          <ThemeToggleButton dark={dark} onToggle={onToggleDark} />
        </div>
        <div className="w-full max-w-[680px] px-4">
          <div className="report-card h-[280px] animate-pulse" />
        </div>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="report-shell relative h-dvh overflow-y-auto flex items-center justify-center p-6 pb-[env(safe-area-inset-bottom)]">
        <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))]">
          <ThemeToggleButton dark={dark} onToggle={onToggleDark} />
        </div>
        <div className="max-w-sm text-center space-y-3">
          <div className="mx-auto inline-flex">
            <BuhoMark size={48} animated={false} title={productName} src={systemMarkSrc} />
          </div>
          <h1 className="report-disabled-title">Reportes públicos desactivados</h1>
          <p className="report-group-footer">
            Pide a TI que active el portal en Sistema → Reportes públicos.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="report-shell h-dvh overflow-y-auto pb-[env(safe-area-inset-bottom)]">
      <div className="report-stage min-h-full flex items-center justify-center px-4 py-3 sm:px-6">
        <div className="w-full max-w-[680px]">
          <header className="report-top">
            <div className="report-brand">
              <BuhoMark size={36} animated={false} title={productName} src={systemMarkSrc} />
              <div className="min-w-0">
                <p className="report-brand-name">{productName}</p>
                <p className="report-brand-org">{orgName} · Mesa de servicio</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!done && <p className="report-sla">Respuesta {sla.sla}</p>}
              <ThemeToggleButton dark={dark} onToggle={onToggleDark} />
            </div>
          </header>

          <div className="report-card">
            {done ? (
              <div className="report-done">
                <div className="report-done-mark" aria-hidden="true">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h1>Reporte enviado</h1>
                <p className="report-done-copy">
                  Guarda el número de ticket. El equipo técnico ya recibió el reporte.
                </p>

                <div className="report-ticket">
                  <span className="report-help">Ticket</span>
                  <span className="report-ticket-id">#{done.id.slice(0, 8)}</span>
                  <button
                    type="button"
                    title="Copiar ID"
                    onClick={() => copyId(done.id)}
                    className="report-icon-btn"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>

                <div className="report-group report-summary apple-table-frame">
                  <div className="report-summary-row">
                    <span>Solicitante</span>
                    <span>{done.name}</span>
                  </div>
                  <div className="report-summary-row">
                    <span>Incidente</span>
                    <span>{done.title}</span>
                  </div>
                  <div className="report-summary-row">
                    <span>Tipo</span>
                    <span>{CATEGORY_LABELS[done.category] ?? done.category}</span>
                  </div>
                  <div className="report-summary-row">
                    <span>Urgencia</span>
                    <span>{URGENCY_META[done.urgency].label}</span>
                  </div>
                  {done.hasFile && (
                    <div className="report-summary-row">
                      <span>Adjunto</span>
                      <span>Captura o foto</span>
                    </div>
                  )}
                  {done.matched && (
                    <div className="report-summary-row">
                      <span>Equipo</span>
                      <span className="font-mono">{done.matched}</span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={resetFormKeepPin}
                  className="report-secondary"
                >
                  <Plus className="w-4 h-4" />
                  Crear otro reporte
                </button>
              </div>
            ) : (
              <form onSubmit={handlePreSubmit} noValidate className="report-form">
                <div className="report-intro">
                  <h1>Reportar una falla</h1>
                  <p>Completa tu nombre, el PIN y elige qué ocurrió.</p>
                </div>

                <section className="report-block" aria-labelledby="report-who-label">
                  <h2 id="report-who-label" className="report-block-title">Quién reporta</h2>
                  <div className="report-group report-identity">
                    <div className={`report-identity-field ${fieldErrors.name ? 'is-invalid' : ''}`}>
                      <label htmlFor="report-name" className="report-label">
                        Tu nombre <span className="report-required">*</span>
                      </label>
                      <div className="report-field">
                        <User className="report-field-icon" />
                        <input
                          ref={nameRef}
                          id="report-name"
                          type="text"
                          autoComplete="name"
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            if (e.target.value.trim()) clearFieldError('name');
                          }}
                          placeholder="Carlos Mendoza"
                          aria-invalid={fieldErrors.name || undefined}
                          aria-describedby={fieldErrors.name ? 'report-name-error' : undefined}
                        />
                      </div>
                      {fieldErrors.name && (
                        <p id="report-name-error" className="report-error">
                          Indica quién reporta.
                        </p>
                      )}
                    </div>

                    <div className={`report-identity-field ${fieldErrors.pin ? 'is-invalid' : ''}`}>
                      <label htmlFor="report-pin" className="report-label">
                        Tu PIN de acceso <span className="report-required">*</span>
                      </label>
                      <div className="report-field">
                        <Lock className="report-field-icon" />
                        <input
                          ref={pinRef}
                          id="report-pin"
                          type={pinVisible ? 'text' : 'password'}
                          inputMode="numeric"
                          maxLength={12}
                          autoComplete="off"
                          value={pin}
                          onChange={(e) => {
                            const next = e.target.value.replace(/\D/g, '').slice(0, 12);
                            setPin(next);
                            if (next.trim().length >= 4) clearFieldError('pin');
                          }}
                          placeholder="4–6 dígitos"
                          className="report-pin-input"
                          aria-invalid={fieldErrors.pin || undefined}
                          aria-describedby={fieldErrors.pin ? 'report-pin-error' : undefined}
                        />
                        <button
                          type="button"
                          title="Mostrar u ocultar PIN"
                          aria-label="Mostrar u ocultar PIN"
                          onClick={() => setPinVisible((v) => !v)}
                          className="report-icon-btn shrink-0"
                        >
                          {pinVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {fieldErrors.pin && pin.trim().length < 4 && (
                        <p id="report-pin-error" className="report-error">
                          Ingresa al menos 4 dígitos.
                        </p>
                      )}
                    </div>
                  </div>
                </section>

                <section className="report-block" aria-labelledby="report-issue-label">
                  <div className="report-block-head">
                    <h2 id="report-issue-label" className="report-block-title">
                      Qué ocurrió <span className="report-required">*</span>
                    </h2>
                    <span className="report-block-meta">{otrosSelected ? 'Describe el caso' : 'Elige una opción o escribe'}</span>
                  </div>

                  <div className="report-group report-choices" role="list">
                    {QUICK_TEMPLATES.map((tpl) => {
                      const active = selectedShortcut === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => chooseShortcut(tpl)}
                          className="report-shortcut"
                        >
                          <QuickIcon name={tpl.icon} />
                          <span className="report-choice-label">{tpl.label}</span>
                          {active && <Check className="report-choice-check" />}
                        </button>
                      );
                    })}
                  </div>

                  {!otrosSelected && (
                    <div className={`report-group report-title-group ${fieldErrors.title ? 'is-invalid' : ''}`}>
                      <label htmlFor="report-title" className="report-label report-inset-label">
                        Descripción
                      </label>
                      <div className="report-field report-field-plain">
                        <input
                          ref={titleRef}
                          id="report-title"
                          type="text"
                          value={title}
                          onChange={(e) => {
                            setTitle(e.target.value);
                            if (e.target.value.trim()) clearFieldError('title');
                          }}
                          placeholder="No imprime la facturadora en Caja 02"
                          aria-invalid={fieldErrors.title || undefined}
                          aria-describedby={fieldErrors.title ? 'report-title-error' : undefined}
                        />
                      </div>
                    </div>
                  )}
                  {fieldErrors.title && (
                    <p id="report-title-error" className="report-error report-group-footer">
                      Describe brevemente qué está pasando.
                    </p>
                  )}

                  {otrosSelected && (
                    <div className={`report-group report-area ${fieldErrors.detail ? 'is-invalid' : ''}`}>
                      <label htmlFor="report-detail" className="report-label report-inset-label">
                        Describe el problema <span className="report-required">*</span>
                      </label>
                      <textarea
                        ref={detailRef}
                        id="report-detail"
                        rows={2}
                        maxLength={400}
                        value={description}
                        onChange={(e) => {
                          const next = e.target.value.slice(0, 400);
                          setDescription(next);
                          if (next.trim()) clearFieldError('detail');
                        }}
                        placeholder="Qué está pasando, desde cuándo y cualquier dato útil"
                        aria-invalid={fieldErrors.detail || undefined}
                        aria-describedby={fieldErrors.detail ? 'report-detail-error' : undefined}
                      />
                      <div className="report-area-count">
                        <span>{description.length} / 400</span>
                      </div>
                      {fieldErrors.detail && (
                        <p id="report-detail-error" className="report-error">
                          Detalla el problema para continuar.
                        </p>
                      )}
                    </div>
                  )}
                </section>

                <section className="report-block" aria-label="Captura o foto">
                  <h2 className="report-block-title">Evidencia</h2>
                  <div className="report-group">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="report-attach"
                    >
                      <ImagePlus className="report-choice-icon" />
                      <span className="report-attach-copy">
                        <span className="report-attach-title">
                          {file ? 'Cambiar captura o foto del problema' : 'Adjuntar captura o foto del problema'}
                        </span>
                        <span className="report-attach-meta">Opcional · imagen del problema</span>
                      </span>
                      <span className="report-attach-action">{file ? 'Cambiar' : 'Adjuntar'}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        onPickFile(e.target.files?.[0] ?? null);
                        e.target.value = '';
                      }}
                    />

                    {filePreview && file && (
                      <div className="report-preview">
                        <button
                          type="button"
                          onClick={() => openPreviewModal(false)}
                          className="report-preview-trigger"
                          aria-label="Ver imagen adjunta en detalle"
                        >
                          <img
                            src={filePreview}
                            alt="Vista previa de la captura o foto"
                          />
                          <span className="report-preview-zoom">
                            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ver en detalle</span>
                          </span>
                        </button>
                        <div className="report-preview-bar">
                          <span className="truncate">
                            {file.name} · {formatFileSize(file.size)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setFile(null)}
                            className="report-preview-remove"
                          >
                            <X className="w-3.5 h-3.5" />
                            Quitar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <fieldset className="report-block">
                  <div className="report-block-head">
                    <legend className="report-block-title">Urgencia</legend>
                    <span className="report-block-meta">Tiempo de respuesta</span>
                  </div>
                  <div className="report-urgency-track" role="radiogroup" aria-label="Urgencia">
                    {(Object.keys(URGENCY_META) as UrgencyUi[]).map((u) => {
                      const meta = URGENCY_META[u];
                      const active = urgency === u;
                      return (
                        <button
                          key={u}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setUrgency(u)}
                          className={`report-urgency report-urgency-${u}`}
                        >
                          <span className="report-urgency-name">
                            <span className="report-urgency-dot" aria-hidden="true" />
                            {meta.label}
                          </span>
                          <span className="report-urgency-hint">{meta.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {error && (
                  <div role="alert" className="report-alert">
                    {error}
                  </div>
                )}

                <button type="submit" disabled={saving} className="report-submit">
                  {saving ? 'Enviando…' : 'Enviar reporte'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      <Modal
        open={modalMode === 'preview' && !!file && !!filePreview}
        onClose={closePreviewModal}
        title="Vista previa de la imagen"
        maxWidth="max-w-3xl"
        footer={
          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setFile(null);
                  closePreviewModal();
                }}
                className="flex-1 sm:flex-initial min-h-11 px-3.5 rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] text-[length:var(--type-label)] font-medium cursor-pointer inline-flex items-center justify-center gap-1.5 touch-manipulation"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                Quitar
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 sm:flex-initial min-h-11 px-3.5 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] text-[length:var(--type-label)] font-medium cursor-pointer inline-flex items-center justify-center gap-1.5 touch-manipulation"
              >
                <ImagePlus className="w-4 h-4" aria-hidden="true" />
                Cambiar
              </button>
            </div>
            <button
              type="button"
              onClick={closePreviewModal}
              className="w-full sm:w-auto min-h-11 px-4 rounded-[var(--radius-control)] bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:opacity-90 text-[length:var(--type-label)] font-medium cursor-pointer inline-flex items-center justify-center gap-1.5 touch-manipulation"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              {returnToConfirm ? 'Volver al resumen' : 'Imagen correcta'}
            </button>
          </div>
        }
      >
        {file && filePreview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[length:var(--type-caption)] text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text-primary)] truncate max-w-full">
                {file.name}
              </span>
              <span className="font-mono-num shrink-0">{formatFileSize(file.size)}</span>
            </div>
            <div className="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2 flex items-center justify-center">
              <img
                src={filePreview}
                alt="Vista detallada de la captura o foto adjunta"
                className="max-h-[58dvh] w-auto max-w-full object-contain rounded-[calc(var(--radius-panel)-4px)]"
              />
            </div>
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
              Confirma que la imagen corresponda a la falla reportada antes de enviarla al equipo técnico.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={modalMode === 'confirm'}
        onClose={() => {
          if (!saving) {
            setModalMode('none');
            setReturnToConfirm(false);
          }
        }}
        title="Confirmar envío de reporte"
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setModalMode('none');
                setReturnToConfirm(false);
              }}
              className="w-full sm:w-auto min-h-11 px-4 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-[var(--text-primary)] text-[length:var(--type-label)] font-medium cursor-pointer touch-manipulation"
            >
              Volver y corregir
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={confirmAndSend}
              className="w-full sm:w-auto min-h-11 px-5 rounded-[var(--radius-control)] bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:opacity-90 disabled:opacity-50 text-[length:var(--type-label)] font-medium cursor-pointer inline-flex items-center justify-center gap-1.5 touch-manipulation"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              {saving ? 'Enviando…' : 'Confirmar y enviar'}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[length:var(--type-body)] text-[var(--text-secondary)]">
            Verifica los datos del ticket antes de enviarlo. ¿Estás seguro de que deseas proceder?
          </p>

          <div className="report-group report-summary apple-table-frame">
            <div className="report-summary-row">
              <span>Solicitante</span>
              <span className="font-medium break-words">{name.trim()}</span>
            </div>
            <div className="report-summary-row">
              <span>Incidente</span>
              <span className="font-medium break-words">{resolvedSubmitTitle()}</span>
            </div>
            {otrosSelected && description.trim() && description.trim() !== resolvedSubmitTitle() && (
              <div className="report-summary-row">
                <span>Detalle</span>
                <span className="break-words">{description.trim()}</span>
              </div>
            )}
            <div className="report-summary-row">
              <span>Tipo</span>
              <span>{CATEGORY_LABELS[category] ?? category}</span>
            </div>
            <div className="report-summary-row">
              <span>Urgencia</span>
              <span>
                {URGENCY_META[urgency].label} ({URGENCY_META[urgency].hint})
              </span>
            </div>
            <div className="report-summary-row items-center">
              <span>Evidencia</span>
              {file && filePreview ? (
                <button
                  type="button"
                  onClick={() => openPreviewModal(true)}
                  className="inline-flex items-center gap-2 min-h-11 px-2 -mr-2 rounded-[var(--radius-control)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer touch-manipulation"
                >
                  <img
                    src={filePreview}
                    alt=""
                    className="w-8 h-8 rounded object-cover border border-[var(--border-hairline)] shrink-0"
                  />
                  <span className="truncate max-w-[150px] sm:max-w-[200px]">{file.name}</span>
                  <ZoomIn className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                </button>
              ) : (
                <span className="text-[var(--text-muted)]">Sin captura adjunta</span>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-[var(--radius-panel)] surface-card border border-[var(--status-ok-border)] shadow-lg text-[length:var(--type-body)] status-chip status-chip-ok"
        >
          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
