import React, { useEffect, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import type { KnowledgeArticle } from '../../types';
import { Button, IconButton } from '../../components/ui/Button';
import { TextInput, TextTextarea } from '../../components/ui/Field';
import { formatDateTime, Modal, SlideDrawer } from '../../components/ui/Primitives';
import { EmptyWorkbench, PageRoot } from '../../components/ui/EmptyWorkbench';
import { PageSituation } from '../../components/ui/PageSituation';
import {
  DataCard,
  DataList,
  DataTableSurface,
  OperateRow,
  PageHeader,
  PanelShell,
} from '../../components/ui/ResponsiveData';
import {
  WorkbenchGrid,
  WorkbenchMain,
  WorkbenchRail,
} from '../../components/ui/WorkbenchGrid';

const GUIDE_FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'mikrotik', label: 'MikroTik' },
  { id: 'switch', label: 'Switch' },
  { id: 'camera', label: 'Cámaras' },
  { id: 'pc', label: 'PC / agente' },
  { id: 'usuario', label: 'Usuario' },
] as const;

type GuideFilter = (typeof GUIDE_FILTERS)[number]['id'];

function articleMatchesFilter(article: KnowledgeArticle, filter: GuideFilter): boolean {
  if (filter === 'all') return true;
  const hay = `${article.title} ${article.vendor} ${article.device_type} ${article.tags_json}`.toLowerCase();
  if (filter === 'mikrotik') return hay.includes('mikrotik');
  if (filter === 'switch') return article.device_type === 'switch' || hay.includes('switch') || hay.includes('poe');
  if (filter === 'camera') {
    return article.device_type === 'camera' || article.device_type === 'dvr' || hay.includes('camara') || hay.includes('cámara');
  }
  if (filter === 'pc') return hay.includes('agente') || hay.includes('pc');
  return hay.includes('usuario') || hay.includes('ticket') || hay.includes('wifi') || hay.includes('impresora');
}

function parseTags(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function articleMetaParts(a: KnowledgeArticle) {
  return (
    <>
      {a.vendor && <span>{a.vendor}</span>}
      {a.device_type && <span className="font-mono-num">{a.device_type}</span>}
      <span>{formatDateTime(a.updated_at)}</span>
    </>
  );
}

function ArticleTags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {tags.map((t) => (
        <span
          key={t}
          className="text-[length:var(--type-caption)] px-1.5 py-px rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]"
        >
          {t}
        </span>
      ))}
    </div>
  );
}

function articleActions(onEdit: () => void, onDelete: () => void) {
  return (
    <>
      <Button type="button" variant="secondary" size="sm" onClick={onEdit}>
        <Pencil className="w-3.5 h-3.5" />
        Editar
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onDelete}
        className="text-[var(--status-danger-fg)]"
      >
        <Trash2 className="w-3.5 h-3.5" />
        Eliminar
      </Button>
    </>
  );
}

export function KnowledgePage({
  canOperate,
  onToast,
}: {
  canOperate: boolean;
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [search, setSearch] = useState('');
  const [guideFilter, setGuideFilter] = useState<GuideFilter>('all');
  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<KnowledgeArticle | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [deviceType, setDeviceType] = useState('');
  const [vendor, setVendor] = useState('');
  const [tags, setTags] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isMdDown, setIsMdDown] = useState(false);

  const visibleArticles = articles.filter((a) => articleMatchesFilter(a, guideFilter));
  const selected = visibleArticles.find((a) => a.id === selectedId) ?? null;
  const fillWorkbench = visibleArticles.length > 0;

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMdDown(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!isMdDown && visibleArticles.length > 0 && !visibleArticles.some((a) => a.id === selectedId)) {
      setSelectedId(visibleArticles[0].id);
    }
  }, [visibleArticles, selectedId, isMdDown]);

  async function load() {
    setLoading(true);
    try {
      const rows = await api.listKnowledge({
        search: search.trim() || undefined,
      });
      setArticles(rows);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error cargando base de conocimiento', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openCreate() {
    setEditing(null);
    setTitle('');
    setBody('');
    setDeviceType('');
    setVendor('');
    setTags('');
    setModal(true);
  }

  function openEdit(a: KnowledgeArticle) {
    setEditing(a);
    setTitle(a.title);
    setBody(a.body);
    setDeviceType(a.device_type || '');
    setVendor(a.vendor || '');
    setTags(parseTags(a.tags_json).join(', '));
    setModal(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const payload = {
      title: title.trim(),
      body: body.trim(),
      device_type: deviceType.trim() || undefined,
      vendor: vendor.trim() || undefined,
      tags: tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    };
    try {
      if (editing) {
        await api.updateKnowledge(editing.id, payload);
        onToast('Artículo actualizado', 'success');
      } else {
        await api.createKnowledge(payload);
        onToast('Artículo creado', 'success');
      }
      setModal(false);
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error guardando artículo', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('¿Eliminar este artículo?')) return;
    try {
      await api.deleteKnowledge(id);
      onToast('Artículo eliminado', 'info');
      load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Error eliminando', 'error');
    }
  }

  const refreshIcon = (
    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
  );

  function selectArticle(id: string) {
    setSelectedId((prev) => (prev === id ? prev : id));
  }

  function ArticleDetail({ a }: { a: KnowledgeArticle }) {
    const tagList = parseTags(a.tags_json);
    return (
      <div className="space-y-3 px-3 py-3 md:px-4 md:py-4">
        <div>
          <h3 className="text-[length:var(--type-title)] font-semibold tracking-tight">{a.title}</h3>
          <p className="text-[length:var(--type-caption)] text-[var(--text-muted)] mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
            {articleMetaParts(a)}
          </p>
        </div>
        <ArticleTags tags={tagList} />
        <div className="text-[length:var(--type-body)] text-[var(--text-secondary)] whitespace-pre-wrap font-mono-num">
          {a.body}
        </div>
        {canOperate && (
          <div className="flex flex-wrap gap-2 pt-1">
            {articleActions(() => openEdit(a), () => handleDelete(a.id))}
          </div>
        )}
      </div>
    );
  }

  return (
    <PageRoot>
      {/* Desktop: short title + full action labels (phone chrome already shows «Conocimiento») */}
      <div className="hidden md:block shrink-0">
        <PageHeader
          title="Conocimiento"
          subtitle="Procedimientos y notas por marca, tipo o modelo."
          actions={
            <div className="flex items-center gap-2 justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={load}
                aria-label="Actualizar artículos"
              >
                {refreshIcon}
                Actualizar
              </Button>
              {canOperate && (
                <Button type="button" variant="primary" size="sm" onClick={openCreate}>
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo artículo
                </Button>
              )}
            </div>
          }
        />
      </div>

      {/* Phone: one compact toolbar — search + actions share 44px height */}
      <div className="md:hidden shrink-0 flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
          <TextInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Buscar…"
            aria-label="Buscar por título, vendor o contenido"
            className="!pl-8"
          />
        </div>
        <IconButton label="Actualizar artículos" onClick={load} disabled={loading}>
          {refreshIcon}
        </IconButton>
        {canOperate && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={openCreate}
            className="shrink-0 !px-0 w-11"
            aria-label="Nuevo artículo"
          >
            <Plus className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>

      {/* Desktop search — same 32px control height as buttons */}
      <PageSituation
        variant="strip"
        eyebrow="Base de conocimiento"
        title={search.trim() ? `Búsqueda: «${search.trim()}»` : `${visibleArticles.length} artículos`}
        detail={
          loading
            ? 'Actualizando lista…'
            : search.trim()
              ? 'Pulsa Enter en el buscador para aplicar el filtro en servidor.'
              : 'Procedimientos por marca, tipo o modelo.'
        }
        chips={[
          { label: 'Resultados', value: visibleArticles.length, tone: 'neutral' },
          {
            label: 'Vendor',
            value: search.trim() ? 'filtro' : 'todos',
            tone: 'neutral',
          },
        ]}
      />

      <div className="hidden md:block shrink-0 relative w-full max-w-sm">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
        <TextInput
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load()}
          placeholder="Buscar por título, vendor o contenido…"
          aria-label="Buscar por título, vendor o contenido"
          className="!pl-8"
        />
      </div>

      {articles.length > 0 && (
        <div className="shrink-0 flex flex-wrap gap-1.5">
          {GUIDE_FILTERS.map((item) => (
            <Button
              key={item.id}
              type="button"
              variant={guideFilter === item.id ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setGuideFilter(item.id)}
            >
              {item.label}
            </Button>
          ))}
        </div>
      )}

      <WorkbenchGrid layout="main-rail" fill={fillWorkbench}>
        <WorkbenchMain className={fillWorkbench ? 'md:flex md:flex-col md:min-h-0 md:h-full' : ''}>
          {visibleArticles.length === 0 ? (
            <EmptyWorkbench
              title={articles.length === 0 ? 'No hay artículos' : 'No hay guías en este filtro'}
              detail={
                articles.length === 0
                  ? canOperate
                    ? 'Crea el primero para documentar procedimientos del NOC.'
                    : undefined
                  : 'Prueba otro filtro o busca por título.'
              }
              actions={
                canOperate ? (
                  <Button type="button" variant="primary" size="sm" onClick={openCreate}>
                    <Plus className="w-3.5 h-3.5" />
                    Nuevo artículo
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <PanelShell
              className={fillWorkbench ? 'md:flex-1 md:min-h-0' : ''}
              fill={fillWorkbench}
              title="Artículos"
              count={visibleArticles.length}
              bodyClassName="p-0"
            >
              <DataList className="md:hidden divide-y divide-[var(--border-hairline)]">
                {visibleArticles.map((a) => {
                  const tagList = parseTags(a.tags_json);
                  return (
                    <DataCard
                      key={a.id}
                      onClick={() => selectArticle(a.id)}
                      active={selectedId === a.id}
                      className="!rounded-none !shadow-none border-0"
                    >
                      <OperateRow
                        title={<span className="line-clamp-2">{a.title}</span>}
                        chips={<ArticleTags tags={tagList} />}
                        meta={articleMetaParts(a)}
                      />
                    </DataCard>
                  );
                })}
              </DataList>
              <DataTableSurface className="hidden md:block max-h-full overflow-y-auto">
                {visibleArticles.map((a) => {
                  const tagList = parseTags(a.tags_json);
                  return (
                    <OperateRow
                      key={a.id}
                      onClick={() => selectArticle(a.id)}
                      title={
                        <span
                          className={`line-clamp-2 ${selectedId === a.id ? 'text-[var(--accent-primary)]' : ''}`}
                        >
                          {a.title}
                        </span>
                      }
                      chips={<ArticleTags tags={tagList} />}
                      meta={articleMetaParts(a)}
                    />
                  );
                })}
              </DataTableSurface>
            </PanelShell>
          )}
        </WorkbenchMain>

        <WorkbenchRail className="hidden md:flex md:flex-col md:min-h-0">
          {selected ? (
            <PanelShell
              className="md:flex-1 md:min-h-0"
              fill
              title="Detalle"
              bodyClassName="p-0 overflow-y-auto"
            >
              <ArticleDetail a={selected} />
            </PanelShell>
          ) : (
            <PanelShell title="Detalle" bodyClassName="px-3 py-4">
              <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
                Selecciona un artículo para leer el procedimiento completo.
              </p>
            </PanelShell>
          )}
        </WorkbenchRail>
      </WorkbenchGrid>

      <SlideDrawer
        open={Boolean(selected) && isMdDown}
        onClose={() => setSelectedId(null)}
        title={selected?.title ?? ''}
        subtitle={selected ? formatDateTime(selected.updated_at) : undefined}
      >
        {selected ? <ArticleDetail a={selected} /> : null}
      </SlideDrawer>

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title={editing ? 'Editar artículo' : 'Nuevo artículo'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <TextInput
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título"
            aria-label="Título"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <TextInput
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              placeholder="Marca / vendor (ej. MikroTik)"
              aria-label="Marca / vendor (ej. MikroTik)"
            />
            <TextInput
              value={deviceType}
              onChange={(e) => setDeviceType(e.target.value)}
              placeholder="Tipo (router, switch, camera…)"
              aria-label="Tipo (router, switch, camera…)"
            />
          </div>
          <TextInput
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Etiquetas separadas por coma"
            aria-label="Etiquetas separadas por coma"
          />
          <TextTextarea
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={10}
            placeholder="Procedimiento, comandos, checklist…"
            aria-label="Procedimiento, comandos, checklist…"
            className="font-mono-num !min-h-[160px]"
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </form>
      </Modal>
    </PageRoot>
  );
}
