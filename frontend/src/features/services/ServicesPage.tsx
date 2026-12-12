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
import { formatDateTime, Modal } from '../../components/ui/Primitives';
import {
  ActiveFilterChips,
  DataCard,
  DataList,
  FilterSheet,
  FilterTriggerButton,
  SegmentedTabs,
  TOUCH_TARGET,
} from '../../components/ui/ResponsiveData';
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
        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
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
        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400'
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
            <button
              type="button"
              onClick={() => load()}
              className="h-11 md:h-9 px-3 rounded-xl md:rounded-lg btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            {canOperate && (
              <>
                <button
                  type="button"
                  onClick={() => openCreate(undefined, true)}
                  className="h-11 md:h-9 px-3 rounded-xl md:rounded-lg btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Programar</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreate()}
                  className="h-11 md:h-9 px-3.5 rounded-xl md:rounded-lg btn-primary text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo
                </button>
              </>
            )}
          </div>
        </div>

        <div className="mt-3 md:hidden">
          <SegmentedTabs
            tabs={[
              { id: 'all', label: 'Todos' },
              { id: 'due', label: 'Vencidas' },
              { id: 'upcoming', label: '7 días' },
              { id: 'scheduled', label: 'Programados' },
              { id: 'sla', label: 'SLA' },
            ]}
            value={agendaTabValue}
            onChange={applyAgendaTab}
          />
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

        {/* Mobile search + filter trigger */}
        <div className="mt-3 flex md:hidden items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder="Buscar título, solicitante…"
              className="w-full h-11 pl-8 pr-3 rounded-xl text-xs input-field"
            />
          </div>
          <FilterTriggerButton
            onClick={() => setFiltersOpen(true)}
            activeCount={activeFilterCount}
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
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder="Buscar título, solicitante, área…"
              className="w-full h-9 pl-8 pr-3 rounded-lg text-sm input-field"
            />
          </div>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="h-9 px-2 rounded-lg text-xs input-field"
          >
            <option value="all">Categoría</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className="h-9 px-2 rounded-lg text-xs input-field"
          >
            <option value="all">Prioridad</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="h-9 px-2 rounded-lg text-xs input-field"
          >
            <option value="all">Estado</option>
            {(Object.keys(STATUS_LABELS) as ServiceStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          <select
            value={filterAssignee}
            onChange={(e) => setFilterAssignee(e.target.value)}
            className="h-9 px-2 rounded-lg text-xs input-field"
          >
            <option value="all">Asignado</option>
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.full_name}
              </option>
            ))}
          </select>
          <select
            value={filterDevice}
            onChange={(e) => setFilterDevice(e.target.value)}
            className="h-9 px-2 rounded-lg text-xs input-field max-w-[180px]"
          >
            <option value="">Equipo (opc.)</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.display_name || d.hostname}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 px-2 rounded-lg text-xs input-field"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 px-2 rounded-lg text-xs input-field"
          />
          <button
            type="button"
            onClick={() => load()}
            className="h-9 px-3 rounded-lg btn-secondary text-xs cursor-pointer"
          >
            Filtrar
          </button>
        </div>
      </header>

      {/* Mobile ticket cards */}
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 phone-island-pad">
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
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-500 font-medium">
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
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickStatus(row.id, 'in_progress');
                        }}
                        className="flex-1 h-11 rounded-xl text-[11px] font-medium btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Iniciar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(row.id);
                      }}
                      className={`${row.status === 'open' ? 'h-11 w-11' : 'flex-1 h-11'} rounded-xl btn-secondary inline-flex items-center justify-center gap-1.5 cursor-pointer text-rose-500`}
                      aria-label="Eliminar"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {row.status !== 'open' && (
                        <span className="text-[11px] font-medium">Eliminar</span>
                      )}
                    </button>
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
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500">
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
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-500 font-medium">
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
            <button
              type="button"
              onClick={clearListFilters}
              className="flex-1 h-11 rounded-xl btn-secondary text-xs cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => {
                load();
                setFiltersOpen(false);
              }}
              className="flex-1 h-11 rounded-xl btn-primary text-xs cursor-pointer"
            >
              Aplicar
            </button>
          </div>
        }
      >
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Categoría
          </div>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="w-full h-11 px-3 rounded-xl text-xs input-field"
          >
            <option value="all">Todas</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Prioridad
          </div>
          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className="w-full h-11 px-3 rounded-xl text-xs input-field"
          >
            <option value="all">Todas</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Estado
          </div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="w-full h-11 px-3 rounded-xl text-xs input-field"
          >
            <option value="all">Todos</option>
            {(Object.keys(STATUS_LABELS) as ServiceStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Asignado
          </div>
          <select
            value={filterAssignee}
            onChange={(e) => setFilterAssignee(e.target.value)}
            className="w-full h-11 px-3 rounded-xl text-xs input-field"
          >
            <option value="all">Todos</option>
            {operators.map((op) => (
              <option key={op.id} value={op.id}>
                {op.full_name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Equipo
          </div>
          <select
            value={filterDevice}
            onChange={(e) => setFilterDevice(e.target.value)}
            className="w-full h-11 px-3 rounded-xl text-xs input-field"
          >
            <option value="">Cualquiera</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.display_name || d.hostname}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Desde
            </div>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full h-11 px-3 rounded-xl text-xs input-field"
            />
          </div>
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Hasta
            </div>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full h-11 px-3 rounded-xl text-xs input-field"
            />
          </div>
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
                    <span className="inline-flex text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-500/15 text-sky-500">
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
                      <button
                        type="button"
                        onClick={() => openEdit(detail)}
                        className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg btn-secondary text-xs cursor-pointer touch-manipulation"
                      >
                        Editar
                      </button>
                      {detail.status !== 'in_progress' && detail.status !== 'closed' && (
                        <button
                          type="button"
                          onClick={() => handleQuickStatus(detail.id, 'in_progress')}
                          className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg btn-secondary text-xs cursor-pointer touch-manipulation"
                        >
                          En progreso
                        </button>
                      )}
                      {detail.status !== 'closed' && (
                        <button
                          type="button"
                          onClick={() => handleQuickStatus(detail.id, 'closed')}
                          className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg btn-primary text-xs cursor-pointer touch-manipulation"
                        >
                          Cerrar
                        </button>
                      )}
                      {detail.device_id && onSelectDevice && (
                        <button
                          type="button"
                          onClick={() => onSelectDevice(detail.device_id!)}
                          className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg btn-secondary text-xs cursor-pointer touch-manipulation"
                        >
                          Ver equipo
                        </button>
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
                        <select
                          value={uploadKind}
                          onChange={(e) => setUploadKind(e.target.value as ServiceMediaKind)}
                          className="h-11 md:h-8 px-2 rounded-xl md:rounded-lg text-xs input-field"
                        >
                          {(Object.keys(KIND_LABELS) as ServiceMediaKind[]).map((k) => (
                            <option key={k} value={k}>
                              {KIND_LABELS[k]}
                            </option>
                          ))}
                        </select>
                        <input
                          value={uploadCaption}
                          onChange={(e) => setUploadCaption(e.target.value)}
                          placeholder="Leyenda"
                          className="h-11 md:h-8 px-2 rounded-xl md:rounded-lg text-xs input-field flex-1 min-w-[120px]"
                        />
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={(e) => handleUpload(e.target.files)}
                        />
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => fileRef.current?.click()}
                          className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {uploading ? (
                            <Upload className="w-3.5 h-3.5 animate-pulse" />
                          ) : (
                            <ImagePlus className="w-3.5 h-3.5" />
                          )}
                          Subir
                        </button>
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
                      <input
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Escribe una actualización…"
                        className="flex-1 h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm input-field"
                      />
                      <button
                        type="submit"
                        disabled={commentSaving || !commentBody.trim()}
                        className="h-11 md:h-9 px-3 rounded-xl md:rounded-lg btn-primary text-xs cursor-pointer"
                      >
                        Enviar
                      </button>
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
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Impresora de caja no conecta"
              className="w-full h-9 px-3 rounded-lg text-sm input-field"
            />
          </Field>
          <Field label="Descripción">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              className="w-full px-3 py-2 rounded-lg text-sm input-field resize-y min-h-[96px]"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Categoría">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ServiceCategory)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Prioridad">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ServicePriority)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Estado">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ServiceStatus)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              >
                {(Object.keys(STATUS_LABELS) as ServiceStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tipo técnico">
              <select
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value as ServiceType)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              >
                {(Object.keys(SERVICE_TYPE_LABELS) as ServiceType[]).map((t) => (
                  <option key={t} value={t}>
                    {SERVICE_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Área / departamento">
              <input
                list="service-departments"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Caja, Contabilidad…"
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              />
              <datalist id="service-departments">
                {SERVICE_DEPARTMENTS.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </Field>
            <Field label="Ubicación">
              <input
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="Piso 2, torre…"
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              />
            </Field>
            <Field label="Solicitante">
              <input
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                placeholder="Nombre"
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              />
            </Field>
            <Field label="Asignar a">
              <select
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              >
                <option value="">Sin asignar</option>
                {operators.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.full_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Equipo (opcional)">
              <select
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              >
                <option value="">Sin vincular</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.display_name || d.hostname}
                    {d.ip_address ? ` (${d.ip_address})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Técnico / realizador">
              <input
                value={performedBy}
                onChange={(e) => setPerformedBy(e.target.value)}
                placeholder="Nombre"
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              />
            </Field>
            <Field label="Fecha / hora">
              <input
                type="datetime-local"
                value={performedAt}
                onChange={(e) => setPerformedAt(e.target.value)}
                className="w-full h-9 px-3 rounded-lg text-sm input-field"
              />
            </Field>
            {status === 'scheduled' && (
              <Field label="Programado para">
                <input
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg text-sm input-field"
                />
              </Field>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="h-9 px-3 rounded-lg btn-secondary text-xs cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg btn-primary text-xs font-medium cursor-pointer"
            >
              {saving ? 'Guardando…' : editing ? 'Guardar' : 'Crear'}
            </button>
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-medium text-[var(--text-secondary)]">{label}</span>
      {children}
    </label>
  );
}
