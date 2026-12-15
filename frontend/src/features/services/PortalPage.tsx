import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  LogOut,
  Plus,
} from 'lucide-react';
import { Moon as MoonIcon, Sun as SunIcon } from 'lucide';
import { api } from '../../api/client';
import type {
  ServiceCategory,
  ServiceMediaDto,
  ServicePriority,
  ServiceRecordDetail,
  ServiceRecordDto,
  ServiceStatus,
} from '../../types';
import { Button } from '../../components/ui/Button';
import { Field, TextInput, TextTextarea } from '../../components/ui/Field';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { formatDateTime, Modal } from '../../components/ui/Primitives';
import { PageSituation } from '../../components/ui/PageSituation';
import { MorphIconToggle } from '../../components/ui/MorphIconToggle';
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

const STATUS_LABELS: Record<ServiceStatus, string> = {
  scheduled: 'Programado',
  open: 'Recibido',
  in_progress: 'En atención',
  closed: 'Resuelto',
  cancelled: 'Cancelado',
};

const PRIORITY_LABELS: Record<ServicePriority, string> = {
  low: 'Baja',
  medium: 'Normal',
  high: 'Alta',
  critical: 'Urgente',
};

export function PortalPage({
  userName,
  orgName,
  dark,
  onToggleDark,
  onLogout,
  onToast,
}: {
  userName: string;
  orgName: string;
  dark: boolean;
  onToggleDark: () => void;
  onLogout: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [rows, setRows] = useState<ServiceRecordDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ServiceCategory>('otro');
  const [priority, setPriority] = useState<ServicePriority>('medium');
  const [department, setDepartment] = useState('');
  const [locationText, setLocationText] = useState('');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [detail, setDetail] = useState<ServiceRecordDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [commentSaving, setCommentSaving] = useState(false);
  const [lightbox, setLightbox] = useState<ServiceMediaDto | null>(null);

  async function load() {
    setLoading(true);
    try {
      const data = await api.listServiceRecords({ mine: true, limit: 100 });
      setRows(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudieron cargar tus reportes', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openForm() {
    setTitle('');
    setDescription('');
    setCategory('otro');
    setPriority('medium');
    setDepartment('');
    setLocationText('');
    setPendingFile(null);
    setFormOpen(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const created = await api.createServiceRecord({
        title: title.trim(),
        description: description.trim(),
        category,
        priority,
        department: department.trim(),
        location_text: locationText.trim(),
        service_type: 'other',
        status: 'open',
      });
      if (pendingFile) {
        try {
          await api.uploadServiceMedia(created.id, pendingFile, { kind: 'other' });
        } catch {
          onToast('Ticket creado, pero la foto no se pudo subir', 'info');
        }
      }
      onToast('Reporte enviado. El equipo técnico ya fue notificado.', 'success');
      setFormOpen(false);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo enviar el reporte', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function openDetail(id: string) {
    try {
      const d = await api.getServiceRecord(id);
      setDetail(d);
      setCommentBody('');
      setDetailOpen(true);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error al abrir el ticket', 'error');
    }
  }

  async function handleComment(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !commentBody.trim()) return;
    setCommentSaving(true);
    try {
      await api.createServiceComment(detail.id, commentBody.trim());
      setCommentBody('');
      const d = await api.getServiceRecord(detail.id);
      setDetail(d);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo comentar', 'error');
    } finally {
      setCommentSaving(false);
    }
  }

  const active = rows.filter((r) => r.status === 'open' || r.status === 'in_progress');

  return (
    <div className="h-full min-h-0 flex flex-col portal-shell bg-[var(--bg-canvas)] p-4 md:p-6">
      <div className="max-w-3xl mx-auto w-full flex flex-col gap-3 md:gap-3.5 flex-1 min-h-0">
        <div className="flex items-start justify-end gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleDark}
            className="h-11 w-11 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer inline-flex items-center justify-center"
            title="Tema"
            aria-label={dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          >
            <MorphIconToggle icon={dark ? SunIcon : MoonIcon} size={16} />
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="h-11 w-11 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer inline-flex items-center justify-center"
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        <PageSituation
          variant="strip"
          eyebrow={`Portal · ${orgName}`}
          title="Centro de ayuda"
          detail={`Hola ${userName.split(' ')[0]}. Reporta una falla y el equipo técnico la atenderá desde aquí.`}
          chips={[
            {
              label: 'Activos',
              value: active.length,
              tone: active.length > 0 ? 'warn' : 'ok',
            },
          ]}
        />

      <main className="flex-1 min-h-0 overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="space-y-6 md:space-y-8">
          <button
            type="button"
            onClick={openForm}
            className="w-full group rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-7 text-left shadow-[var(--shadow-subtle)] hover:border-[var(--border-strong)] transition-all cursor-pointer"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-[var(--radius-panel)] bg-[var(--bg-subtle)] flex items-center justify-center group-hover:scale-[1.03] transition-transform">
                <Plus className="w-5 h-5 text-[var(--text-primary)]" />
              </div>
              <div>
                <div className="text-[17px] font-semibold tracking-tight">Reportar una falla</div>
                <div className="text-sm text-[var(--text-secondary)] mt-0.5">
                  Cámara, impresora, facturación, red, equipo… en menos de un minuto.
                </div>
              </div>
            </div>
          </button>

          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]">
                Mis reportes
              </h2>
              <span className="text-xs text-[var(--text-muted)]">
                {active.length} activo{active.length === 1 ? '' : 's'}
              </span>
            </div>

            {loading && (
              <div className="text-sm text-[var(--text-muted)] py-8 text-center">Cargando…</div>
            )}
            {!loading && rows.length === 0 && (
              <div className="rounded-[var(--radius-panel)] border border-dashed border-[var(--border-strong)] px-4 py-6 text-center">
                <CheckCircle2 className="w-8 h-8 mx-auto text-[var(--text-muted)] mb-3 opacity-60" />
                <p className="text-sm text-[var(--text-secondary)]">
                  Aún no has reportado nada. Cuando algo falle, pulsa «Reportar una falla».
                </p>
              </div>
            )}

            <div className="space-y-2">
              {rows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => openDetail(row.id)}
                  className="w-full text-left rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5 hover:bg-[var(--bg-hover)]/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium tracking-tight truncate">{row.title}</div>
                      <div className="text-sm text-[var(--text-muted)] mt-1 flex flex-wrap gap-x-2">
                        <span>{CATEGORY_LABELS[row.category] || row.category}</span>
                        <span>·</span>
                        <span>{PRIORITY_LABELS[row.priority] || row.priority}</span>
                        {row.location_text && (
                          <>
                            <span>·</span>
                            <span>{row.location_text}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-medium px-2 py-0.5 rounded-[var(--radius-control)] status-chip ${
                        row.status === 'closed'
                          ? 'status-chip-ok'
                          : row.status === 'in_progress'
                            ? 'status-chip-warn'
                            : row.status === 'scheduled'
                              ? 'status-chip-info'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {STATUS_LABELS[row.status]}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      </main>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Reportar falla"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label="¿Qué está fallando?">
            <TextInput
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. La cámara del lobby no enfoca"
            />
          </Field>
          <Field label="Detalle">
            <TextTextarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder="Cuéntanos qué ves, desde cuándo y si afecta el trabajo…"
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Categoría">
              <SelectMenu
                label="Categoría"
                className="w-full"
                value={category}
                onChange={(id) => setCategory(id as ServiceCategory)}
                options={(Object.keys(CATEGORY_LABELS) as ServiceCategory[]).map((c) => ({
                  id: c,
                  label: CATEGORY_LABELS[c],
                }))}
              />
            </Field>
            <Field label="Urgencia">
              <SelectMenu
                label="Urgencia"
                className="w-full"
                value={priority}
                onChange={(id) => setPriority(id as ServicePriority)}
                options={(Object.keys(PRIORITY_LABELS) as ServicePriority[]).map((p) => ({
                  id: p,
                  label: PRIORITY_LABELS[p],
                }))}
              />
            </Field>
            <Field label="Área">
              <SelectMenu
                label="Área"
                className="w-full"
                value={department || 'none'}
                onChange={(id) => setDepartment(id === 'none' ? '' : id)}
                options={[
                  { id: 'none', label: 'Seleccionar…' },
                  ...SERVICE_DEPARTMENTS.map((d) => ({ id: d, label: d })),
                ]}
              />
            </Field>
            <Field label="Ubicación">
              <TextInput
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="Piso, torre, oficina…"
              />
            </Field>
          </div>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => setPendingFile(e.target.files?.[0] || null)}
            />
            <Button type="button" variant="secondary" size="md" onClick={() => fileRef.current?.click()}>
              <ImagePlus className="w-4 h-4" />
              {pendingFile ? pendingFile.name : 'Adjuntar foto (opcional)'}
            </Button>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="md" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="md" disabled={saving}>
              {saving ? 'Enviando…' : 'Enviar reporte'}
            </Button>
          </div>
        </form>
      </Modal>

      {detail && (
        <Modal
          open={detailOpen}
          onClose={() => setDetailOpen(false)}
          title={detail.title}
          maxWidth="max-w-lg"
          footer={
            detail.status !== 'closed' && detail.status !== 'cancelled' ? (
              <form onSubmit={handleComment} className="flex gap-2 w-full">
                <TextInput
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Añadir un comentario…"
                  aria-label="Añadir un comentario"
                  className="flex-1 min-w-0"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={commentSaving || !commentBody.trim()}
                >
                  Enviar
                </Button>
              </form>
            ) : undefined
          }
        >
          <div className="text-[length:var(--type-caption)] uppercase tracking-[0.12em] text-[var(--text-muted)] mb-2">
            {STATUS_LABELS[detail.status]} · {CATEGORY_LABELS[detail.category]}
          </div>
          <p className="text-[length:var(--type-body)] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed mb-4">
            {detail.description || 'Sin detalle adicional.'}
          </p>
          <div className="text-[length:var(--type-caption)] text-[var(--text-muted)] mb-4 font-mono-num">
            Actualizado {formatDateTime(detail.updated_at)}
            {detail.assigned_to_name ? ` · Atiende: ${detail.assigned_to_name}` : ''}
          </div>

          {(detail.media || []).length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {detail.media.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLightbox(m)}
                  className="min-h-11 min-w-11 w-16 h-16 rounded-[var(--radius-control)] overflow-hidden border border-[var(--border-hairline)] cursor-pointer"
                >
                  <img
                    src={api.mediaThumbUrl(m.id)}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          <div className="space-y-2">
            {(detail.comments || []).map((c) => (
              <div
                key={c.id}
                className="rounded-[var(--radius-panel)] bg-[var(--bg-subtle)] px-3 py-2.5 border border-[var(--border-hairline)]"
              >
                <div className="flex justify-between gap-2 text-[length:var(--type-caption)] text-[var(--text-muted)] mb-1">
                  <span className="font-medium text-[var(--text-secondary)]">{c.author_name}</span>
                  <span className="font-mono-num">{formatDateTime(c.created_at)}</span>
                </div>
                <p className="text-[length:var(--type-body)] whitespace-pre-wrap">{c.body}</p>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6 cursor-pointer"
          onClick={() => setLightbox(null)}
        >
          <img
            src={api.mediaUrl(lightbox.id)}
            alt=""
            className="max-w-full max-h-full rounded-[var(--radius-panel)]"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
      </div>
    </div>
  );
}
