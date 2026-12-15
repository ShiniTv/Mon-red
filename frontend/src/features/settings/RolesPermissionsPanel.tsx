import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Shield, Trash2 } from 'lucide-react';
import { api } from '../../api/client';
import type { PermissionDef, RoleDto } from '../../types';
import { Button } from '../../components/ui/Button';
import { Field, TextInput } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Primitives';
import { OperateRow, PanelShell } from '../../components/ui/ResponsiveData';
import { SelectMenu } from '../../components/ui/SelectMenu';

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
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Shield className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
          <div className="min-w-0 leading-none">
            <h2 className="text-[length:var(--type-body)] font-semibold tracking-tight">
              Roles y permisos
            </h2>
            <p className="hidden md:block text-[length:var(--type-caption)] text-[var(--text-muted)] mt-0.5">
              Define qué puede ver y hacer cada rol. Los cambios se aplican en el servidor.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="shrink-0"
          onClick={() => {
            setCreating(true);
            setName('');
            setDescription('');
            setPermissions(['app.staff']);
          }}
        >
          <Plus className="w-3.5 h-3.5" />
          Nuevo rol
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr] gap-2.5">
        <div className="lg:hidden">
          {selectedKey != null && roles.length > 0 && (
            <SelectMenu
              label="Rol"
              value={selectedKey}
              onChange={(key) => {
                const role = roles.find((r) => r.key === key);
                if (role) selectRole(role);
              }}
              className="w-full max-w-none [&_button]:w-full"
              options={roles.map((role) => ({
                id: role.key,
                label: `${role.name}${role.is_system ? ' · sistema' : ''}`,
                badge: role.user_count,
              }))}
            />
          )}
        </div>
        <PanelShell
          className="hidden lg:flex"
          title="Roles"
          count={roles.length}
          bodyClassName="divide-y divide-[var(--border-hairline)]"
        >
          {roles.map((role) => (
            <OperateRow
              key={role.key}
              onClick={() => selectRole(role)}
              active={selectedKey === role.key}
              title={role.name}
              chips={
                role.is_system ? (
                  <span className="status-chip status-chip-neutral">Sistema</span>
                ) : undefined
              }
              meta={
                <span>
                  {role.user_count} usuario{role.user_count === 1 ? '' : 's'}
                </span>
              }
            />
          ))}
        </PanelShell>

        {selected && (
          <div className="surface-card rounded-[var(--radius-panel)] p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Field label="Nombre">
                <TextInput value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Descripción">
                <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
              </Field>
            </div>

            <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1">
              {groups.map(([group, items]) => (
                <div key={group}>
                  <div className="text-[length:var(--type-caption)] uppercase tracking-wide text-[var(--text-muted)] font-medium mb-1">
                    {group}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                    {items.map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 text-[length:var(--type-label)] min-h-11 md:min-h-0 px-2 py-1.5 rounded-[var(--radius-control)] hover:bg-[var(--bg-hover)] cursor-pointer"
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
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-[var(--status-danger-fg)] hover:text-[var(--status-danger-fg)]"
                  onClick={remove}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Eliminar
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={saving}
                onClick={save}
              >
                {saving ? 'Guardando…' : 'Guardar permisos'}
              </Button>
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
          <Field label="Nombre">
            <TextInput
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre del rol"
            />
          </Field>
          <Field label="Descripción" optional>
            <TextInput
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descripción"
            />
          </Field>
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
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCreating(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={saving}
            >
              {saving ? 'Creando…' : 'Crear rol'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
