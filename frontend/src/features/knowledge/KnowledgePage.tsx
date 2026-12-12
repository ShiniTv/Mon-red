import React, { useEffect, useState } from 'react';
import { BookOpen, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import type { KnowledgeArticle } from '../../types';
import { formatDateTime, Modal } from '../../components/ui/Primitives';
import { DataCard, DataList, PageHeaderMobile } from '../../components/ui/ResponsiveData';

function parseTags(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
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
  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<KnowledgeArticle | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [deviceType, setDeviceType] = useState('');
  const [vendor, setVendor] = useState('');
  const [tags, setTags] = useState('');
  const [saving, setSaving] = useState(false);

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

  return (
    <div className="h-full min-h-0 flex flex-col gap-3">
      <PageHeaderMobile
        title="Base de conocimiento"
        subtitle="Procedimientos y notas por marca, tipo de equipo o modelo para el NOC."
        actions={
          <>
            <button
              onClick={load}
              className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs btn-secondary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            {canOperate && (
              <button
                onClick={openCreate}
                className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Nuevo artículo</span>
                <span className="sm:hidden">Nuevo</span>
              </button>
            )}
          </>
        }
      />

      <div className="shrink-0 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 max-w-full sm:max-w-md">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Buscar por título, vendor o contenido..."
            className="w-full h-11 md:h-9 pl-8 pr-3 rounded-xl md:rounded-lg text-xs input-field"
          />
        </div>
        <button
          onClick={load}
          className="h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs btn-secondary cursor-pointer shrink-0"
        >
          Buscar
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {articles.length === 0 ? (
          <div className="surface-card rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
            <BookOpen className="w-6 h-6 mx-auto mb-2 opacity-50" />
            No hay artículos. {canOperate ? 'Crea el primero para documentar procedimientos del NOC.' : ''}
          </div>
        ) : (
          <DataList>
            {articles.map((a) => {
              const tagList = parseTags(a.tags_json);
              return (
                <DataCard key={a.id}>
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold truncate">{a.title}</h2>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
                          {a.vendor && <span>{a.vendor}</span>}
                          {a.device_type && <span className="font-mono-num">{a.device_type}</span>}
                          <span>Actualizado {formatDateTime(a.updated_at)}</span>
                        </div>
                      </div>
                      {canOperate && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => openEdit(a)}
                            className="h-11 md:h-7 px-3 md:px-2.5 rounded-xl md:rounded-md text-xs md:text-[11px] btn-secondary cursor-pointer"
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => handleDelete(a.id)}
                            className="h-11 w-11 md:h-7 md:w-7 rounded-xl md:rounded-md btn-secondary inline-flex items-center justify-center text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-4">
                      {a.body}
                    </p>
                    {tagList.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {tagList.map((t) => (
                          <span
                            key={t}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </DataCard>
              );
            })}
          </DataList>
        )}
      </div>

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title={editing ? 'Editar artículo' : 'Nuevo artículo'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-3">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título"
            className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm input-field"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              placeholder="Marca / vendor (ej. MikroTik)"
              className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs input-field"
            />
            <input
              value={deviceType}
              onChange={(e) => setDeviceType(e.target.value)}
              placeholder="Tipo (router, switch, camera…)"
              className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs input-field"
            />
          </div>
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Etiquetas separadas por coma"
            className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs input-field"
          />
          <textarea
            required
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={10}
            placeholder="Procedimiento, comandos, checklist…"
            className="w-full px-3 py-2 rounded-xl md:rounded-lg text-xs font-mono-num input-field resize-y min-h-[160px]"
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModal(false)}
              className="h-11 md:h-9 px-4 rounded-xl md:rounded-lg text-xs btn-secondary cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-11 md:h-9 px-4 rounded-xl md:rounded-lg text-xs btn-primary cursor-pointer"
            >
              {saving ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
