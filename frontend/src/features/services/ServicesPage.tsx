import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Camera,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  ImagePlus,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { api } from '../../api/client';
import type {
  DeviceDto,
  OperatorRow,
  ServiceAgendaFilter,
  ServiceCategory,
  ServiceCommentDto,
  ServiceMediaDto,
  ServiceMediaKind,
  ServicePriority,
  ServiceRecordDetail,
  ServiceRecordDto,
  ServiceStatus,
  ServiceType,
} from '../../types';
import { Button } from '../../components/ui/Button';
import { Field, Select, TextInput, TextTextarea } from '../../components/ui/Field';
import { formatDateTime, Modal } from '../../components/ui/Primitives';
import {
  ActiveFilterChips,
  DataCard,
  DataList,
  FilterSheet,
  FilterTriggerButton,
  TOUCH_TARGET,
} from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';
import { SERVICE_DEPARTMENTS } from './departments';

function slaState(row: { status: ServiceStatus; sla_due_at?: string | null }) {
  if (!row.sla_due_at || row.status === 'closed' || row.status === 'cancelled') {
    return null;
  }
  const due = new Date(row.sla_due_at).getTime();
  if (Number.isNaN(due)) return null;
  const mins = Math.round((due - Date.now()) / 60000);
  if (mins < 0) return { tone: 'breached' as const, label: `SLA +${Math.abs(mins)}m` };
  if (mins <= 30) return { tone: 'soon' as const, label: `SLA ${mins}m` };
  if (mins < 60) return { tone: 'ok' as const, label: `SLA ${mins}m` };
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return { tone: 'ok' as const, label: m ? `SLA ${h}h ${m}m` : `SLA ${h}h` };
}

function SlaChip({ row }: { row: { status: ServiceStatus; sla_due_at?: string | null } }) {
  const s = slaState(row);
  if (!s) return null;
  const tone =
    s.tone === 'breached'
      ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
      : s.tone === 'soon'
        ? 'status-chip status-chip-warn'
        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';
  return (
    <span className={`text-[10px] font-medium font-mono-num px-1.5 py-0.5 rounded-md ${tone}`}>
      {s.label}
    </span>
  );
}

const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  repair: 'Reparación',
  maintenance: 'Mantenimiento',
  inspection: 'Inspección',
  upgrade: 'Actualización',
  other: 'Otro',
};

const STATUS_LABELS: Record<ServiceStatus, string> = {
  scheduled: 'Programado',
  open: 'Abierto',
  in_progress: 'En progreso',
  closed: 'Cerrado',
  cancelled: 'Cancelado',
};

const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  hardware: 'Hardware',
  red: 'Red',
  impresora: 'Impresora',
  camara: 'Cámara',
  facturacion: 'Facturación',
  caja: 'Caja',
  software: 'Software',
  otro: 'Otro',
};

const PRIORITY_LABELS: Record<ServicePriority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  critical: 'Crítica',
};

const KIND_LABELS: Record<ServiceMediaKind, string> = {
  before: 'Antes',
  during: 'Durante',
  after: 'Después',
  other: 'Otro',
};

const CATEGORIES = Object.keys(CATEGORY_LABELS) as ServiceCategory[];
const PRIORITIES = Object.keys(PRIORITY_LABELS) as ServicePriority[];

function toLocalInputValue(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInputValue(local: string): string | undefined {
  if (!local.trim()) return undefined;
  const d = new Date(local);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}

function PriorityDot({ priority }: { priority: ServicePriority }) {
  const tone =
    priority === 'critical'
      ? 'bg-rose-500'
      : priority === 'high'
        ? 'bg-orange-500'
        : priority === 'medium'
          ? 'bg-amber-400'
          : 'bg-zinc-400';
  return <span className={`inline-block w-1.5 h-1.5 rounded-full ${tone}`} title={PRIORITY_LABELS[priority]} />;
}

function StatusChip({ status }: { status: ServiceStatus }) {
  const tone =
    status === 'closed'
      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
      : status === 'in_progress'
        ? 'status-chip status-chip-warn'
        : status === 'scheduled'
          ? 'bg-sky-500/12 text-sky-700 dark:text-sky-400'
          : status === 'cancelled'
            ? 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
  return (
    <span className={`text-[10px] font-medium tracking-wide px-1.5 py-0.5 rounded-md ${tone}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function isOverdue(row: { status: ServiceStatus; scheduled_at?: string | null }) {
  if (row.status !== 'scheduled' || !row.scheduled_at) return false;
  return new Date(row.scheduled_at).getTime() < Date.now();
}

export function ServicesPage({
  devices,
  canOperate,
  initialDeviceId,
  initialTicketId,
  onInitialTicketConsumed,
  onToast,
  onSelectDevice,
}: {
  devices: DeviceDto[];
  canOperate: boolean;
  initialDeviceId?: string | null;
  initialTicketId?: string | null;
  onInitialTicketConsumed?: () => void;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onSelectDevice?: (id: string) => void;
}) {
  const [rows, setRows] = useState<ServiceRecordDto[]>([]);
  const [operators, setOperators] = useState<OperatorRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterDevice, setFilterDevice] = useState(initialDeviceId ?? '');
  const [filterType, setFilterType] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterPriority, setFilterPriority] = useState('all');
  const [filterAssignee, setFilterAssignee] = useState('all');
  const [agenda, setAgenda] = useState<'' | ServiceAgendaFilter>('');
  const [slaOnlyBreached, setSlaOnlyBreached] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceRecordDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [serviceType, setServiceType] = useState<ServiceType>('other');
  const [status, setStatus] = useState<ServiceStatus>('open');
  const [category, setCategory] = useState<ServiceCategory>('otro');
  const [priority, setPriority] = useState<ServicePriority>('medium');
  const [department, setDepartment] = useState('');
  const [locationText, setLocationText] = useState('');
  const [requesterName, setRequesterName] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [performedAt, setPerformedAt] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [performedBy, setPerformedBy] = useState('');

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ServiceRecordDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [commentBody, setCommentBody] = useState('');
  const [commentSaving, setCommentSaving] = useState(false);
  const [uploadKind, setUploadKind] = useState<ServiceMediaKind>('during');
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const detailMedia = detail?.media || [];
  const lightboxItem =
    lightboxIndex != null && detailMedia[lightboxIndex]
      ? detailMedia[lightboxIndex]
      : null;

  useEffect(() => {
    if (lightboxIndex == null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
        setLightboxZoom(1);
      } else if (e.key === 'ArrowLeft' && detailMedia.length > 1) {
        setLightboxIndex((i) =>
          i == null ? null : (i - 1 + detailMedia.length) % detailMedia.length
        );
        setLightboxZoom(1);
      } else if (e.key === 'ArrowRight' && detailMedia.length > 1) {
        setLightboxIndex((i) => (i == null ? null : (i + 1) % detailMedia.length));
        setLightboxZoom(1);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIndex, detailMedia.length]);

  async function load(overrides?: { agenda?: '' | ServiceAgendaFilter }) {
    const agendaVal = overrides?.agenda !== undefined ? overrides.agenda : agenda;
    setLoading(true);
    try {
      const data = await api.listServiceRecords({
        device_id: filterDevice || undefined,
        status: agendaVal || filterStatus === 'all' ? undefined : filterStatus,
        service_type: filterType !== 'all' ? filterType : undefined,
        category: filterCategory !== 'all' ? filterCategory : undefined,
        priority: filterPriority !== 'all' ? filterPriority : undefined,
        assigned_to: filterAssignee !== 'all' ? filterAssignee : undefined,
        from: agendaVal || !fromDate ? undefined : new Date(fromDate).toISOString(),
        to:
          agendaVal || !toDate
            ? undefined
            : new Date(`${toDate}T23:59:59`).toISOString(),
        agenda: agendaVal || undefined,
        search: search.trim() || undefined,
        limit: 300,
      });
      setRows(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando tickets', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    if (canOperate) {
      api.listOperators().then(setOperators).catch(() => setOperators([]));
    }
  }, []);

  useEffect(() => {
    if (initialDeviceId) {
      setFilterDevice(initialDeviceId);
      (async () => {
        setLoading(true);
        try {
          const data = await api.listServiceRecords({
            device_id: initialDeviceId,
            limit: 300,
          });
          setRows(data);
        } catch (err) {
          onToast(err instanceof Error ? err.message : 'Error cargando tickets', 'error');
        } finally {
          setLoading(false);
        }
      })();
    }
  }, [initialDeviceId]);

  useEffect(() => {
    if (!initialTicketId) return;
    void openDetail(initialTicketId).finally(() => onInitialTicketConsumed?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTicketId]);

  async function openDetail(id: string) {
    setDetailId(id);
    setDetailLoading(true);
    try {
      const d = await api.getServiceRecord(id);
      setDetail(d);
      setCommentBody('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando detalle', 'error');
      setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  }

  function openCreate(prefillDevice?: string, asScheduled = false) {
    setEditing(null);
    setTitle('');
    setDescription('');
    setDeviceId(prefillDevice || filterDevice || '');
    setServiceType('other');
    setStatus(asScheduled ? 'scheduled' : 'open');
    setCategory('otro');
    setPriority('medium');
    setDepartment('');
    setLocationText('');
    setRequesterName('');
    setAssigneeId('');
    setPerformedAt(toLocalInputValue(new Date().toISOString()));
    const defSched = new Date();
    defSched.setDate(defSched.getDate() + 1);
    defSched.setHours(9, 0, 0, 0);
    setScheduledAt(asScheduled ? toLocalInputValue(defSched.toISOString()) : '');
    setPerformedBy('');
    setFormOpen(true);
  }

  function openEdit(row: ServiceRecordDto) {
    setEditing(row);
    setTitle(row.title);
    setDescription(row.description || '');
    setDeviceId(row.device_id || '');
    setServiceType(row.service_type);
    setStatus(row.status);
    setCategory(row.category || 'otro');
    setPriority(row.priority || 'medium');
    setDepartment(row.department || '');
    setLocationText(row.location_text || '');
    setRequesterName(row.requester_name || '');
    setAssigneeId(row.assigned_to_user_id || '');
    setPerformedAt(toLocalInputValue(row.performed_at));
    setScheduledAt(toLocalInputValue(row.scheduled_at));
    setPerformedBy(row.performed_by_name || '');
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (status === 'scheduled' && !scheduledAt.trim()) {
      onToast('Indica fecha y hora de la programación', 'error');
      return;
    }
    setSaving(true);
    try {
      const scheduledIso = fromLocalInputValue(scheduledAt);
      const payloadBase = {
        title: title.trim(),
        description: description.trim(),
        service_type: serviceType,
        status,
        category,
        priority,
        department: department.trim(),
        location_text: locationText.trim(),
        requester_name: requesterName.trim() || undefined,
        performed_at: fromLocalInputValue(performedAt),
        scheduled_at: scheduledIso ?? null,
        performed_by_name: performedBy.trim() || undefined,
      };
      if (editing) {
        await api.updateServiceRecord(editing.id, {
          ...payloadBase,
          device_id: deviceId || null,
          clear_device: !deviceId,
          assigned_to_user_id: assigneeId || null,
          clear_assignee: !assigneeId,
        });
        onToast('Ticket actualizado', 'success');
      } else {
        const created = await api.createServiceRecord({
          ...payloadBase,
          device_id: deviceId || undefined,
          assigned_to_user_id: assigneeId || undefined,
          scheduled_at: scheduledIso,
        });
        onToast(status === 'scheduled' ? 'Servicio programado' : 'Ticket creado', 'success');
        setFormOpen(false);
        await load();
        openDetail(created.id);
        setSaving(false);
        return;
      }
      setFormOpen(false);
      await load();
      if (detailId === editing?.id) openDetail(editing.id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error guardando', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('¿Eliminar este ticket y sus evidencias?')) return;
    try {
      await api.deleteServiceRecord(id);
      onToast('Ticket eliminado', 'info');
      if (detailId === id) {
        setDetailId(null);
        setDetail(null);
      }
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando', 'error');
    }
  }

  async function handleQuickStatus(id: string, next: ServiceStatus) {
    try {
      await api.updateServiceRecord(id, { status: next });
      onToast(`Estado → ${STATUS_LABELS[next]}`, 'success');
      load();
      if (detailId === id) openDetail(id);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo cambiar estado', 'error');
    }
  }

  async function handleComment(e: React.FormEvent) {
    e.preventDefault();
    if (!detailId || !commentBody.trim()) return;
    setCommentSaving(true);
    try {
      await api.createServiceComment(detailId, commentBody.trim());
      setCommentBody('');
      await openDetail(detailId);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error al comentar', 'error');
    } finally {
      setCommentSaving(false);
    }
  }

  async function handleUpload(files: FileList | File[] | null) {
    if (!detailId || !files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        await api.uploadServiceMedia(detailId, file, {
          kind: uploadKind,
          caption: uploadCaption.trim() || undefined,
        });
      }
      setUploadCaption('');
      onToast('Evidencia(s) subida(s)', 'success');
      await openDetail(detailId);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error subiendo imagen', 'error');
    } finally {
      setUploading(false);
    }
  }

  const openCount = useMemo(
    () => rows.filter((r) => r.status === 'open' || r.status === 'in_progress').length,
    [rows]
  );

  const visibleRows = useMemo(() => {
    if (!slaOnlyBreached) return rows;
    return rows.filter((r) => slaState(r)?.tone === 'breached');
  }, [rows, slaOnlyBreached]);

  const activeFilterCount =
    (filterCategory !== 'all' ? 1 : 0) +
    (filterPriority !== 'all' ? 1 : 0) +
    (filterStatus !== 'all' ? 1 : 0) +
    (filterAssignee !== 'all' ? 1 : 0) +
    (filterDevice ? 1 : 0) +
    (fromDate ? 1 : 0) +
    (toDate ? 1 : 0);

  function clearListFilters() {
    setFilterCategory('all');
    setFilterPriority('all');
    setFilterStatus('all');
    setFilterAssignee('all');
    setFilterDevice('');
    setFromDate('');
    setToDate('');
  }

  const emptyTickets = (
    <div className="py-16 text-center text-[var(--text-muted)] text-sm">
      No hay tickets con estos filtros.
    </div>
  );

  type AgendaTab = 'all' | ServiceAgendaFilter | 'sla';
  const agendaTabValue: AgendaTab = slaOnlyBreached ? 'sla' : agenda || 'all';

  function applyAgendaTab(id: AgendaTab) {
    if (id === 'sla') {
      setSlaOnlyBreached(true);
      setAgenda('');
      load({ agenda: '' });
      return;
    }
    const next = (id === 'all' ? '' : id) as '' | ServiceAgendaFilter;
    setAgenda(next);
    setSlaOnlyBreached(false);
    load({ agenda: next });
  }

  return (
    <div className="h-full min-h-0 flex flex-col helpdesk-shell">
      <header className="shrink-0 px-4 sm:px-5 pt-4 sm:pt-5 pb-3 border-b border-[var(--border-hairline)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[var(--text-muted)] text-[11px] uppercase tracking-[0.14em] mb-1">
              <ClipboardList className="w-3.5 h-3.5" />
              Mesa de servicio
            </div>
            <h1 className="text-lg sm:text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
              Registro de Servicios
            </h1>
            <p className="hidden sm:block text-sm text-[var(--text-secondary)] mt-1 max-w-xl">
              Cola de tickets de la empresa: fallas, mantenimientos y solicitudes. {openCount} activos.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button type="button" variant="secondary" size="md" onClick={() => load()}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </Button>
            {canOperate && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => openCreate(undefined, true)}
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Programar</span>
                </Button>
                <Button type="button" variant="primary" size="md" onClick={() => openCreate()}>
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="mt-4 hidden md:flex flex-wrap gap-1.5">
          {(
            [
              ['', 'Todos'],
              ['due', 'Citas vencidas'],
              ['upcoming', 'Próximos 7 días'],
              ['scheduled', 'Programados'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id || 'all'}
              type="button"
              onClick={() => {
                const next = id as '' | ServiceAgendaFilter;
                setAgenda(next);
                setSlaOnlyBreached(false);
                load({ agenda: next });
              }}
              className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                agenda === id && !slaOnlyBreached
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70'
              }`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSlaOnlyBreached(true);
              setAgenda('');
              load({ agenda: '' });
            }}
            className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
              slaOnlyBreached
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70'
            }`}
          >
            SLA vencidos
          </button>
        </div>

        {/* Mobile: agenda SelectMenu + search + filter icon (one band) */}
        <div className="mt-3 flex md:hidden items-center gap-2">
          <SelectMenu
            label="Agenda"
            value={agendaTabValue}
            onChange={applyAgendaTab}
            className="shrink-0 max-w-[42%]"
            options={[
              { id: 'all', label: 'Todos' },
              { id: 'due', label: 'Vencidas' },
              { id: 'upcoming', label: '7 días' },
              { id: 'scheduled', label: 'Programados' },
              { id: 'sla', label: 'SLA' },
            ]}
          />
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder="Buscar…"
              aria-label="Buscar título, solicitante"
              className="!pl-8"
            />
          </div>
          <FilterTriggerButton
            onClick={() => setFiltersOpen(true)}
            activeCount={activeFilterCount}
            iconOnly
          />
        </div>

        <ActiveFilterChips
          chips={[
            ...(filterCategory !== 'all'
              ? [
                  {
                    id: 'category',
                    label: CATEGORY_LABELS[filterCategory as ServiceCategory] ?? filterCategory,
                    onClear: () => setFilterCategory('all'),
                  },
                ]
              : []),
            ...(filterPriority !== 'all'
              ? [
                  {
                    id: 'priority',
                    label: PRIORITY_LABELS[filterPriority as ServicePriority] ?? filterPriority,
                    onClear: () => setFilterPriority('all'),
                  },
                ]
              : []),
            ...(filterStatus !== 'all'
              ? [
                  {
                    id: 'status',
                    label: STATUS_LABELS[filterStatus as ServiceStatus] ?? filterStatus,
                    onClear: () => setFilterStatus('all'),
                  },
                ]
              : []),
            ...(filterAssignee !== 'all'
              ? [
                  {
                    id: 'assignee',
                    label:
                      operators.find((o) => o.id === filterAssignee)?.full_name ?? 'Asignado',
                    onClear: () => setFilterAssignee('all'),
                  },
                ]
              : []),
            ...(filterDevice
              ? [
                  {
                    id: 'device',
                    label:
                      devices.find((d) => d.id === filterDevice)?.display_name ||
                      devices.find((d) => d.id === filterDevice)?.hostname ||
                      'Equipo',
                    onClear: () => setFilterDevice(''),
                  },
                ]
              : []),
            ...(fromDate
              ? [{ id: 'from', label: `Desde ${fromDate}`, onClear: () => setFromDate('') }]
              : []),
            ...(toDate
              ? [{ id: 'to', label: `Hasta ${toDate}`, onClear: () => setToDate('') }]
              : []),
          ]}
          onClearAll={clearListFilters}
        />

        {/* Desktop filters */}
        <div className="mt-3 hidden md:flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder="Buscar título, solicitante, área…"
              aria-label="Buscar título, solicitante, área"
              className="!pl-8"
            />
          </div>
          <Select
            aria-label="Categoría"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="!w-fit"
          >
            <option value="all">Categoría</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Prioridad"
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className="!w-fit"
          >
            <option value="all">Prioridad</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Estado"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="!w-fit"
          >
            <option value="all">Estado</option>
            {(Object.keys(STATUS_LABELS) as ServiceStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Asignado"
            value={filterAssignee}
            onChange={(e) => setFilterAssignee(e.target.value)}
            className="!w-fit"
          >
            <option value="all">Asignado</option>
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.full_name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Equipo"
            value={filterDevice}
            onChange={(e) => setFilterDevice(e.target.value)}
            className="!w-fit max-w-[180px]"
          >
            <option value="">Equipo (opc.)</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.display_name || d.hostname}
              </option>
            ))}
          </Select>
          <TextInput
            type="date"
            aria-label="Desde"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="!w-auto"
          />
          <TextInput
            type="date"
            aria-label="Hasta"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="!w-auto"
          />
          <Button type="button" variant="secondary" size="sm" onClick={() => load()}>
            Filtrar
          </Button>
        </div>
      </header>

      {/* Mobile ticket cards */}
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3">
        {visibleRows.length === 0 && !loading ? (
          emptyTickets
        ) : (
          <DataList>
            {visibleRows.map((row) => (
              <DataCard key={row.id} onClick={() => openDetail(row.id)}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <PriorityDot priority={row.priority || 'medium'} />
                      <StatusChip status={row.status} />
                      <SlaChip row={row} />
                    </div>
                    <div className="mt-1.5 font-medium text-[13px] text-[var(--text-primary)] line-clamp-2">
                      {row.title}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-muted)] flex flex-wrap gap-x-2 items-center">
                      <span>{PRIORITY_LABELS[row.priority] || row.priority}</span>
                      <span>· {CATEGORY_LABELS[row.category] || row.category}</span>
                      {row.requester_name && <span>· {row.requester_name}</span>}
                      {isOverdue(row) && <span className="text-rose-500">Cita vencida</span>}
                    </div>
                    {(row.comment_count > 0 || row.media_count > 0) && (
                      <div className="mt-1.5 text-[10px] text-[var(--text-muted)] inline-flex items-center gap-2">
                        {row.comment_count > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <MessageSquare className="w-3 h-3" />
                            {row.comment_count}
                          </span>
                        )}
                        {row.media_count > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md status-chip status-chip-info font-medium">
                            <Camera className="w-3 h-3" />
                            {row.media_count}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                {canOperate && (
                  <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] flex gap-2">
                    {row.status === 'open' && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        className="flex-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickStatus(row.id, 'in_progress');
                        }}
                      >
                        <Play className="w-3.5 h-3.5" />
                        Iniciar
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="danger"
                      size="md"
                      className={row.status === 'open' ? 'w-11 shrink-0' : 'flex-1'}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(row.id);
                      }}
                      aria-label="Eliminar"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {row.status !== 'open' && <span>Eliminar</span>}
                    </Button>
                  </div>
                )}
              </DataCard>
            ))}
          </DataList>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block flex-1 min-h-0 overflow-auto">
        <table className="w-full text-sm helpdesk-table">
          <thead className="sticky top-0 z-10 bg-[var(--bg-canvas)]/95 backdrop-blur-sm">
            <tr className="text-left text-[10px] uppercase tracking-[0.12em] text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
              <th className="py-2.5 pl-5 pr-2 font-medium w-8" />
              <th className="py-2.5 px-2 font-medium">Ticket</th>
              <th className="py-2.5 px-2 font-medium">Categoría</th>
              <th className="py-2.5 px-2 font-medium">Estado</th>
              <th className="py-2.5 px-2 font-medium hidden lg:table-cell">Solicitante</th>
              <th className="py-2.5 px-2 font-medium hidden lg:table-cell">Asignado</th>
              <th className="py-2.5 px-2 font-medium hidden xl:table-cell">Actualizado</th>
              <th className="py-2.5 pr-5 pl-2 font-medium w-20" />
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 && !loading && (
              <tr>
                <td colSpan={8} className="py-16 text-center text-[var(--text-muted)] text-sm">
                  No hay tickets con estos filtros.
                </td>
              </tr>
            )}
            {visibleRows.map((row) => (
              <tr
                key={row.id}
                onClick={() => openDetail(row.id)}
                className="border-b border-[var(--border-hairline)] hover:bg-[var(--bg-hover)]/50 cursor-pointer transition-colors group"
              >
                <td className="py-3 pl-5 pr-2 align-middle">
                  <PriorityDot priority={row.priority || 'medium'} />
                </td>
                <td className="py-3 px-2 align-middle">
                  <div className="font-medium text-[var(--text-primary)] tracking-tight group-hover:underline decoration-[var(--border-strong)] underline-offset-2 flex flex-wrap items-center gap-2">
                    <span>{row.title}</span>
                    {(row.description || '').includes('[Portal público]') && (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded status-chip status-chip-info">
                        Portal público
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 flex flex-wrap gap-x-2 items-center">
                    <span>{PRIORITY_LABELS[row.priority] || row.priority}</span>
                    {row.location_text && <span>· {row.location_text}</span>}
                    {row.device_name && <span>· {row.device_name}</span>}
                    {isOverdue(row) && <span className="text-rose-500">Cita vencida</span>}
                  </div>
                </td>
                <td className="py-3 px-2 align-middle text-[var(--text-secondary)] text-xs">
                  {CATEGORY_LABELS[row.category] || row.category}
                </td>
                <td className="py-3 px-2 align-middle">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusChip status={row.status} />
                    <SlaChip row={row} />
                  </div>
                </td>
                <td className="py-3 px-2 align-middle hidden lg:table-cell text-xs text-[var(--text-secondary)]">
                  {row.requester_name || '—'}
                  {row.department ? (
                    <div className="text-[10px] text-[var(--text-muted)]">{row.department}</div>
                  ) : null}
                </td>
                <td className="py-3 px-2 align-middle hidden lg:table-cell text-xs text-[var(--text-secondary)]">
                  {row.assigned_to_name || 'Sin asignar'}
                </td>
                <td className="py-3 px-2 align-middle hidden xl:table-cell text-[11px] text-[var(--text-muted)] font-mono-num">
                  {formatDateTime(row.updated_at)}
                </td>
                <td className="py-3 pr-5 pl-2 align-middle" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {(row.comment_count > 0 || row.media_count > 0) && (
                      <span className="text-[10px] text-[var(--text-muted)] mr-1 inline-flex items-center gap-1">
                        {row.comment_count > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <MessageSquare className="w-3 h-3" />
                            {row.comment_count}
                          </span>
                        )}
                        {row.media_count > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md status-chip status-chip-info font-medium">
                            <Camera className="w-3 h-3" />
                            {row.media_count} foto{row.media_count === 1 ? '' : 's'}
                          </span>
                        )}
                      </span>
                    )}
                    {canOperate && row.status === 'open' && (
                      <button
                        type="button"
                        title="Iniciar"
                        onClick={() => handleQuickStatus(row.id, 'in_progress')}
                        className="p-1.5 rounded-md hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      </button>
                    )}
                    {canOperate && (
                      <button
                        type="button"
                        title="Eliminar"
                        onClick={() => handleDelete(row.id)}
                        className="p-1.5 rounded-md hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-500/80" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <FilterSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros de tickets"
        footer={
          <div className="flex gap-2">
            <Button type="button" variant="secondary" size="md" className="flex-1" onClick={clearListFilters}>
              Limpiar
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              className="flex-1"
              onClick={() => {
                load();
                setFiltersOpen(false);
              }}
            >
              Aplicar
            </Button>
          </div>
        }
      >
        <Field label="Categoría">
          <Select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
          >
            <option value="all">Todas</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prioridad">
          <Select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
          >
            <option value="all">Todas</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Estado">
          <Select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="all">Todos</option>
            {(Object.keys(STATUS_LABELS) as ServiceStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Asignado">
          <Select
            value={filterAssignee}
            onChange={(e) => setFilterAssignee(e.target.value)}
          >
            <option value="all">Todos</option>
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.full_name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Equipo">
          <Select value={filterDevice} onChange={(e) => setFilterDevice(e.target.value)}>
            <option value="">Cualquiera</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.display_name || d.hostname}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Desde">
            <TextInput
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </Field>
          <Field label="Hasta">
            <TextInput
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </Field>
        </div>
      </FilterSheet>

      {/* Detail drawer — bottom sheet on phone, side drawer on md+ */}
      {detailId && (
        <div className="fixed inset-0 z-40 flex items-end md:items-stretch md:justify-end">
          <button
            type="button"
            className="absolute inset-0 bg-black/30 backdrop-blur-[2px] cursor-pointer"
            aria-label="Cerrar"
            onClick={() => {
              setDetailId(null);
              setDetail(null);
              setLightboxIndex(null);
              setLightboxZoom(1);
            }}
          />
          <aside className="relative w-full md:max-w-xl max-h-[90dvh] md:max-h-[100dvh] md:h-full bg-[var(--bg-surface)] border-t md:border-t-0 md:border-l border-[var(--border-hairline)] shadow-[var(--shadow-elevated)] flex flex-col helpdesk-drawer animate-in rounded-t-2xl md:rounded-none pb-[env(safe-area-inset-bottom)]">
            <div className="md:hidden shrink-0 flex justify-center pt-2 pb-1" aria-hidden>
              <span className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
            </div>
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border-hairline)]">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <PriorityDot priority={detail?.priority || 'medium'} />
                  <StatusChip status={detail?.status || 'open'} />
                  <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-wide">
                    {CATEGORY_LABELS[detail?.category || 'otro']}
                  </span>
                </div>
                <h2 className="text-lg font-semibold tracking-tight truncate">
                  {detail?.title || 'Cargando…'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailId(null);
                  setDetail(null);
                  setLightboxIndex(null);
                  setLightboxZoom(1);
                }}
                className={`${TOUCH_TARGET} h-11 w-11 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer`}
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {detailLoading && (
                <div className="text-sm text-[var(--text-muted)]">Cargando detalle…</div>
              )}
              {detail && (
                <>
                  {(detail.description || '').includes('[Portal público]') && (
                    <span className="inline-flex text-[10px] font-semibold px-2 py-0.5 rounded status-chip status-chip-info">
                      Origen: portal público (IP / inventario en la descripción)
                    </span>
                  )}
                  <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                    {detail.description || 'Sin descripción.'}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <Meta label="Solicitante" value={detail.requester_name || '—'} />
                    <Meta label="Área" value={detail.department || '—'} />
                    <Meta label="Ubicación" value={detail.location_text || '—'} />
                    <Meta
                      label="Asignado"
                      value={detail.assigned_to_name || 'Sin asignar'}
                    />
                    <Meta
                      label="Equipo"
                      value={
                        detail.device_id
                          ? detail.device_name || detail.device_hostname
                          : 'Sin vincular'
                      }
                    />
                    <Meta label="Prioridad" value={PRIORITY_LABELS[detail.priority]} />
                    <Meta
                      label="SLA"
                      value={
                        detail.sla_due_at
                          ? `${formatDateTime(detail.sla_due_at)}${
                              slaState(detail)?.tone === 'breached' ? ' · vencido' : ''
                            }`
                          : '—'
                      }
                    />
                    <Meta label="Creado" value={formatDateTime(detail.created_at)} />
                    <Meta label="Actualizado" value={formatDateTime(detail.updated_at)} />
                  </div>

                  {canOperate && (
                    <div className="grid grid-cols-2 md:flex md:flex-wrap gap-2">
                      <Button type="button" variant="secondary" size="md" onClick={() => openEdit(detail)}>
                        Editar
                      </Button>
                      {detail.status !== 'in_progress' && detail.status !== 'closed' && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          onClick={() => handleQuickStatus(detail.id, 'in_progress')}
                        >
                          En progreso
                        </Button>
                      )}
                      {detail.status !== 'closed' && (
                        <Button
                          type="button"
                          variant="primary"
                          size="md"
                          onClick={() => handleQuickStatus(detail.id, 'closed')}
                        >
                          Cerrar
                        </Button>
                      )}
                      {detail.device_id && onSelectDevice && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          onClick={() => onSelectDevice(detail.device_id!)}
                        >
                          Ver equipo
                        </Button>
                      )}
                    </div>
                  )}

                  <section>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-[11px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
                        Evidencias
                      </h3>
                      {detailMedia.length > 0 && (
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {detailMedia.length} captura{detailMedia.length === 1 ? '' : 's'} · clic
                          para ampliar
                        </span>
                      )}
                    </div>

                    {detailMedia.length > 0 && (
                      <div className="space-y-3 mb-3">
                        <button
                          type="button"
                          onClick={() => {
                            setLightboxIndex(0);
                            setLightboxZoom(1);
                          }}
                          className="relative w-full rounded-xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-subtle)] cursor-pointer group text-left"
                        >
                          <img
                            src={api.mediaUrl(detailMedia[0].id)}
                            alt={detailMedia[0].caption || detailMedia[0].original_filename}
                            className="w-full max-h-64 object-contain bg-zinc-950/40"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                            <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/70 text-white text-xs">
                              <ZoomIn className="w-3.5 h-3.5" />
                              Ampliar
                            </span>
                          </div>
                          <div className="absolute bottom-0 inset-x-0 px-3 py-1.5 bg-gradient-to-t from-black/70 to-transparent text-[11px] text-white truncate">
                            {detailMedia[0].caption ||
                              detailMedia[0].original_filename ||
                              KIND_LABELS[detailMedia[0].kind] ||
                              'Captura'}
                          </div>
                        </button>

                        {detailMedia.length > 1 && (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {detailMedia.slice(1).map((m, idx) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  setLightboxIndex(idx + 1);
                                  setLightboxZoom(1);
                                }}
                                className="relative aspect-video rounded-xl overflow-hidden border border-[var(--border-hairline)] cursor-pointer group"
                              >
                                <img
                                  src={api.mediaThumbUrl(m.id)}
                                  alt={m.caption || m.original_filename}
                                  className="w-full h-full object-cover"
                                />
                                <span className="absolute bottom-0 inset-x-0 bg-black/55 text-[9px] text-white px-1.5 py-0.5 truncate">
                                  {KIND_LABELS[m.kind] || m.kind}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {detailMedia.length === 0 && (
                      <p className="text-xs text-[var(--text-muted)] mb-3">Sin fotos.</p>
                    )}

                    {canOperate && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          aria-label="Tipo de evidencia"
                          value={uploadKind}
                          onChange={(e) => setUploadKind(e.target.value as ServiceMediaKind)}
                          className="!w-fit"
                        >
                          {(Object.keys(KIND_LABELS) as ServiceMediaKind[]).map((k) => (
                            <option key={k} value={k}>
                              {KIND_LABELS[k]}
                            </option>
                          ))}
                        </Select>
                        <TextInput
                          value={uploadCaption}
                          onChange={(e) => setUploadCaption(e.target.value)}
                          placeholder="Leyenda"
                          aria-label="Leyenda"
                          className="!w-auto flex-1 min-w-[120px]"
                        />
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => handleUpload(e.target.files)}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="md"
                          disabled={uploading}
                          onClick={() => fileRef.current?.click()}
                        >
                          {uploading ? (
                            <Upload className="w-3.5 h-3.5 animate-pulse" />
                          ) : (
                            <ImagePlus className="w-3.5 h-3.5" />
                          )}
                          Subir
                        </Button>
                      </div>
                    )}
                  </section>

                  <section>
                    <h3 className="text-[11px] uppercase tracking-[0.12em] text-[var(--text-muted)] mb-2">
                      Actividad
                    </h3>
                    <div className="space-y-3">
                      {(detail.comments || []).length === 0 && (
                        <p className="text-xs text-[var(--text-muted)]">Sin comentarios aún.</p>
                      )}
                      {(detail.comments || []).map((c: ServiceCommentDto) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-medium">{c.author_name}</span>
                            <span className="text-[10px] text-[var(--text-muted)] font-mono-num">
                              {formatDateTime(c.created_at)}
                            </span>
                          </div>
                          <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap">
                            {c.body}
                          </p>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleComment} className="mt-3 flex gap-2">
                      <TextInput
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Escribe una actualización…"
                        aria-label="Escribe una actualización"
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
                  </section>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? 'Editar ticket' : 'Nuevo ticket de servicio'}
      >
        <form onSubmit={handleSave} className="space-y-3">
          <Field label="Título">
            <TextInput
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Impresora de caja no conecta"
            />
          </Field>
          <Field label="Descripción">
            <TextTextarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
            />
          </Field>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Categoría">
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value as ServiceCategory)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Prioridad">
              <Select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ServicePriority)}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Estado">
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as ServiceStatus)}
              >
                {(Object.keys(STATUS_LABELS) as ServiceStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Tipo técnico">
              <Select
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value as ServiceType)}
              >
                {(Object.keys(SERVICE_TYPE_LABELS) as ServiceType[]).map((t) => (
                  <option key={t} value={t}>
                    {SERVICE_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="min-w-0">
              <Field label="Área / departamento">
                <TextInput
                  list="service-departments"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="Caja, Contabilidad…"
                />
              </Field>
              <datalist id="service-departments">
                {SERVICE_DEPARTMENTS.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>
            <Field label="Ubicación">
              <TextInput
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="Piso 2, torre…"
              />
            </Field>
            <Field label="Solicitante">
              <TextInput
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                placeholder="Nombre"
              />
            </Field>
            <Field label="Asignar a">
              <Select value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">Sin asignar</option>
                {operators.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.full_name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Equipo" optional>
              <Select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
                <option value="">Sin vincular</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.display_name || d.hostname}
                    {d.ip_address ? ` (${d.ip_address})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Técnico / realizador">
              <TextInput
                value={performedBy}
                onChange={(e) => setPerformedBy(e.target.value)}
                placeholder="Nombre"
              />
            </Field>
            <Field label="Fecha / hora">
              <TextInput
                type="datetime-local"
                value={performedAt}
                onChange={(e) => setPerformedAt(e.target.value)}
              />
            </Field>
            {status === 'scheduled' && (
              <Field label="Programado para">
                <TextInput
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                />
              </Field>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="md" onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="md" disabled={saving}>
              {saving ? 'Guardando…' : editing ? 'Guardar' : 'Crear'}
            </Button>
          </div>
        </form>
      </Modal>

      {lightboxItem && lightboxIndex != null && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex flex-col cursor-pointer"
          onClick={() => {
            setLightboxIndex(null);
            setLightboxZoom(1);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Vista de evidencia"
        >
          <div
            className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0 text-sm text-white">
              <div className="font-medium truncate">
                {lightboxItem.caption ||
                  lightboxItem.original_filename ||
                  KIND_LABELS[lightboxItem.kind] ||
                  'Evidencia'}
              </div>
              <div className="text-[11px] text-zinc-400">
                {lightboxIndex + 1} / {detailMedia.length}
                {lightboxItem.kind ? ` · ${KIND_LABELS[lightboxItem.kind] || lightboxItem.kind}` : ''}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                title="Zoom"
                onClick={() => setLightboxZoom((z) => (z >= 2 ? 1 : z + 0.5))}
                className="h-9 px-2.5 rounded-lg text-xs text-white hover:bg-white/10 cursor-pointer inline-flex items-center gap-1"
              >
                <ZoomIn className="w-4 h-4" />
                {Math.round(lightboxZoom * 100)}%
              </button>
              <a
                href={api.mediaUrl(lightboxItem.id)}
                download={lightboxItem.original_filename || 'evidencia.webp'}
                className="h-9 px-2.5 rounded-lg text-xs text-white hover:bg-white/10 inline-flex items-center gap-1"
                onClick={(e) => e.stopPropagation()}
              >
                <Download className="w-4 h-4" />
                Descargar
              </a>
              <button
                type="button"
                onClick={() => {
                  setLightboxIndex(null);
                  setLightboxZoom(1);
                }}
                className="h-9 w-9 rounded-lg text-white hover:bg-white/10 cursor-pointer inline-flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 relative flex items-center justify-center p-4 overflow-auto">
            {detailMedia.length > 1 && (
              <button
                type="button"
                aria-label="Anterior"
                className="absolute left-3 top-1/2 -translate-y-1/2 z-10 h-11 w-11 rounded-full bg-black/50 hover:bg-black/70 text-white cursor-pointer inline-flex items-center justify-center"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex(
                    (lightboxIndex - 1 + detailMedia.length) % detailMedia.length
                  );
                  setLightboxZoom(1);
                }}
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            <img
              src={api.mediaUrl(lightboxItem.id)}
              alt={lightboxItem.caption || lightboxItem.original_filename}
              className="max-w-full max-h-full object-contain rounded-lg shadow-2xl transition-transform duration-150 ease-out"
              style={{ transform: `scale(${lightboxZoom})` }}
              onClick={(e) => e.stopPropagation()}
            />
            {detailMedia.length > 1 && (
              <button
                type="button"
                aria-label="Siguiente"
                className="absolute right-3 top-1/2 -translate-y-1/2 z-10 h-11 w-11 rounded-full bg-black/50 hover:bg-black/70 text-white cursor-pointer inline-flex items-center justify-center"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((lightboxIndex + 1) % detailMedia.length);
                  setLightboxZoom(1);
                }}
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.1em] text-[var(--text-muted)] mb-0.5">
        {label}
      </div>
      <div className="text-[var(--text-primary)]">{value}</div>
    </div>
  );
}
