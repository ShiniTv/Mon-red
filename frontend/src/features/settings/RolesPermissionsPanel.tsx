import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Shield, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import type { PermissionDef, RoleDto } from '../../types';
import { Modal } from '../../components/ui/Primitives';

export function RolesPermissionsPanel({
  onToast,
}: {
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}) {
  const [roles, setRoles] = useState<RoleDto[]>([]);
  const [catalog, setCatalog] = useState<PermissionDef[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);

  async function load(prefer?: string) {
    const [nextRoles, nextCatalog] = await Promise.all([
      api.listRoles(),
      api.listPermissionCatalog(),
    ]);
    setRoles(nextRoles);
    setCatalog(nextCatalog);
    const key = prefer || selectedKey || nextRoles[0]?.key || null;
    const current = nextRoles.find((role) => role.key === key) || nextRoles[0];
    if (current) {
      setSelectedKey(current.key);
      setName(current.name);
      setDescription(current.description);
      setPermissions(current.permissions);
    }
  }

  useEffect(() => {
    load().catch((err) => {
      onToast(err instanceof Error ? err.message : 'No se pudieron cargar los roles', 'error');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, PermissionDef[]>();
    for (const item of catalog) {
      const list = map.get(item.group) || [];
      list.push(item);
      map.set(item.group, list);
    }
    return [...map.entries()];
  }, [catalog]);

  const selected = roles.find((role) => role.key === selectedKey) || null;

  function selectRole(role: RoleDto) {
    setSelectedKey(role.key);
    setName(role.name);
    setDescription(role.description);
    setPermissions(role.permissions);
  }

  function toggle(key: string) {
    setPermissions((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  }

  async function save() {
    if (!selected) return;
    setSaving(true);
    try {
      await api.updateRole(selected.key, {
        name: name.trim(),
        description: description.trim(),
        permissions,
      });
      onToast('Rol actualizado', 'success');
      await load(selected.key);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo guardar el rol', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!selected || selected.is_system) return;
    if (!window.confirm(`¿Eliminar el rol ${selected.name}?`)) return;
    try {
      await api.deleteRole(selected.key);
      onToast('Rol eliminado', 'success');
      setSelectedKey(null);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'No se pudo eliminar el rol', 'error');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Shield className="w-4 h-4 text-[var(--text-secondary)] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-[var(--text-display)] md:text-[1.25rem] font-semibold tracking-tight">
              Roles y permisos
            </h2>
            <p className="hidden sm:block text-xs text-[var(--text-muted)] mt-1">
              Define qué puede ver y hacer cada rol. Los cambios se aplican en el servidor.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreating(true);
            setName('');
            setDescription('');
            setPermissions(['app.staff']);
          }}
          className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Nuevo rol
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-3">
        <label className="lg:hidden block">
          <span className="sr-only">Rol</span>
          <select
            value={selectedKey ?? ''}
            onChange={(e) => {
              const role = roles.find((r) => r.key === e.target.value);
              if (role) selectRole(role);
            }}
            className="w-full h-11 px-3 rounded-xl text-[15px] input-field select-field"
            aria-label="Rol"
          >
            {roles.map((role) => (
              <option key={role.key} value={role.key}>
                {role.name}
                {role.is_system ? ' · sistema' : ''}
                {` (${role.user_count})`}
              </option>
            ))}
          </select>
        </label>
        <div className="hidden lg:block surface-card rounded-2xl p-2 space-y-1">
          <div className="flex flex-col gap-1 min-w-0">
            {roles.map((role) => (
              <button
                key={role.key}
                type="button"
                onClick={() => selectRole(role)}
                className={`w-full text-left h-auto py-2 px-3 rounded-lg text-xs font-medium cursor-pointer ${
                  selectedKey === role.key
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <span className="block truncate">{role.name}</span>
                <span className="block text-xs text-[var(--text-muted)] font-normal">
                  {role.user_count} usuario{role.user_count === 1 ? '' : 's'}
                  {role.is_system ? ' · sistema' : ''}
                </span>
              </button>
            ))}
          </div>
        </div>

        {selected && (
          <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Nombre</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs input-field"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">Descripción</span>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs input-field"
                />
              </label>
            </div>

            <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-1">
              {groups.map(([group, items]) => (
                <div key={group}>
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium mb-1.5">
                    {group}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {items.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 text-xs min-h-11 md:min-h-0 px-2 py-2 md:py-1.5 rounded-xl md:rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          checked={permissions.includes(item.key)}
                          onChange={() => toggle(item.key)}
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {!selected.is_system && (
                <button
                  type="button"
                  onClick={remove}
                  className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs btn-secondary text-rose-500 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Eliminar
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={save}
                className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary cursor-pointer"
              >
                {saving ? 'Guardando…' : 'Guardar permisos'}
              </button>
            </div>
          </div>
        )}
      </div>

      <Modal open={creating} onClose={() => setCreating(false)} title="Nuevo rol" maxWidth="max-w-lg">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              const created = await api.createRole({
                name: name.trim(),
                description: description.trim(),
                permissions,
              });
              onToast('Rol creado', 'success');
              setCreating(false);
              await load(created.key);
            } catch (err) {
              onToast(err instanceof Error ? err.message : 'No se pudo crear el rol', 'error');
            } finally {
              setSaving(false);
            }
          }}
        >
          <input
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre del rol"
            className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs input-field"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descripción"
            className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-xs input-field"
          />
          <div className="max-h-64 overflow-y-auto space-y-1">
            {catalog.map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 text-xs min-h-11 md:min-h-0 cursor-pointer px-1"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={permissions.includes(item.key)}
                  onChange={() => toggle(item.key)}
                />
                {item.label}
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs btn-secondary cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-11 md:h-8 px-3 rounded-xl md:rounded-lg text-xs font-medium btn-primary cursor-pointer"
            >
              {saving ? 'Creando…' : 'Crear rol'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
