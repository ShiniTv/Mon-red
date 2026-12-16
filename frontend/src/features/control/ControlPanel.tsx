import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  LayoutDashboard,
  Loader2,
  Monitor,
  Power,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../../api/client';
import type { LocalControlStatus, PreflightReport } from '../../types';
import { copyToClipboard } from '../../utils/clipboard';

function openLocal(path: string) {
  window.open(path, '_blank', 'noopener,noreferrer');
}

export function ControlPanel() {
  const [status, setStatus] = useState<LocalControlStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<PreflightReport | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await api.localStatus();
      setStatus(s);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el estado local');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    refresh();
  }, [refresh]);

  async function verifyMigrations() {
    setBusy('preflight');
    try {
      const report = await api.localRunPreflight();
      setPreflight(report);
      await refresh();
      flash(report.ok ? 'Migraciones OK' : 'Preflight con fallos');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error en preflight');
    } finally {
      setBusy(null);
    }
  }

  async function toggleAutostart() {
    if (!status) return;
    setBusy('autostart');
    try {
      const next = await api.localSetAutostart(!status.autostart);
      setStatus({ ...status, autostart: next.enabled });
      flash(next.enabled ? 'Inicio con Windows activado' : 'Inicio con Windows desactivado');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar autostart');
    } finally {
      setBusy(null);
    }
  }

  async function copyPanelUrl() {
    const url = status?.panel_url ?? `${window.location.origin}/`;
    const ok = await copyToClipboard(url);
    flash(ok ? 'URL copiada' : 'No se pudo copiar');
  }

  async function stopAndExit() {
    if (!window.confirm('¿Detener y salir de MON-RED?')) return;
    setBusy('shutdown');
    try {
      await api.localShutdown();
      flash('Apagando…');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo apagar');
      setBusy(null);
    }
  }

  async function pruneBackups() {
    if (
      !window.confirm(
        '¿Podar respaldos viejos y retención según política?\n\nNo borra caches de compilación (usa Limpiar-caches-MON-RED.cmd en la carpeta del sistema).'
      )
    ) {
      return;
    }
    setBusy('prune');
    try {
      await api.systemPrune({
        prune_auto_backups: true,
      });
      flash('Poda de respaldos hecha');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo podar');
    } finally {
      setBusy(null);
    }
  }

  const migOk = preflight?.ok ?? status?.preflight_ok;
  const migLabel =
    migOk === true
      ? 'Migraciones OK'
      : migOk === false
        ? 'Migraciones con fallos'
        : 'Migraciones sin verificar';

  return (
    <div className="min-h-screen dark bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4">
      <div className="w-full max-w-[360px] surface-elevated rounded-[var(--radius-panel)] p-5 space-y-4">
        <div className="flex flex-col items-center gap-3 pt-1">
          <div className="relative w-14 h-14 rounded-[var(--radius-panel)] bg-zinc-950 border border-[var(--border-strong)] flex items-center justify-center shadow-[var(--shadow-subtle)]">
            <Activity className="w-7 h-7 text-[var(--status-ok-fg)]" strokeWidth={2.25} />
            <span
              className={`absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[var(--bg-surface)] ${
                status ? 'bg-[var(--status-ok-fg)]' : 'bg-[var(--text-muted)]'
              }`}
              title={status ? 'Servidor activo' : 'Cargando'}
            />
          </div>
          <div className="text-center space-y-1">
            <h1 className="text-base font-semibold tracking-tight">MON-RED</h1>
            <p className="text-[11px] text-[var(--text-muted)] font-mono-num">
              {loading
                ? 'Conectando…'
                : status
                  ? `v${status.version} · puerto ${status.port}`
                  : 'Sin conexión local'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 text-[10px]">
          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                status ? 'bg-[var(--status-ok-fg)]' : 'bg-[var(--text-muted)]'
              }`}
            />
            {status ? 'Servidor activo' : 'Sin estado'}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full ${
              migOk === true
                ? 'status-chip status-chip-ok'
                : migOk === false
                  ? 'status-chip status-chip-danger'
                  : 'status-chip status-chip-neutral'
            }`}
          >
            <ShieldCheck className="w-3 h-3" />
            {migLabel}
            {status?.migration_version != null && (
              <span className="font-mono-num opacity-80">
                v{status.migration_version}/{status.expected_migration_version}
              </span>
            )}
          </span>
        </div>

        {error && (
          <p className="text-[11px] text-[var(--status-danger-fg)] text-center px-2">{error}</p>
        )}

        <div className="space-y-2">
          <ControlButton
            icon={<ExternalLink className="w-4 h-4" />}
            label="Abrir MON-RED (Panel Web)"
            onClick={() => openLocal(status?.panel_url ?? '/')}
          />
          <ControlButton
            icon={
              busy === 'preflight' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )
            }
            label="Verificar las migraciones"
            onClick={verifyMigrations}
            disabled={busy === 'preflight'}
          />
          <ControlButton
            icon={<Monitor className="w-4 h-4" />}
            label="Abrir Widget del Estado de Red"
            onClick={() => openLocal(status?.widget_url ?? '/widget')}
          />
          <ControlButton
            icon={<LayoutDashboard className="w-4 h-4" />}
            label="Abrir NOC / Wallboard"
            onClick={() => openLocal(status?.noc_url ?? '/app/noc')}
          />
          <ControlButton
            icon={<Copy className="w-4 h-4" />}
            label="Copiar URL del panel"
            onClick={copyPanelUrl}
          />
          <ControlButton
            icon={
              busy === 'prune' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )
            }
            label="Podar respaldos viejos"
            onClick={pruneBackups}
            disabled={busy === 'prune'}
          />
          <ControlButton
            icon={
              status?.autostart ? (
                <Check className="w-4 h-4 text-[var(--status-ok-fg)]" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )
            }
            label="Iniciar automáticamente con Windows"
            onClick={toggleAutostart}
            disabled={busy === 'autostart'}
            active={Boolean(status?.autostart)}
          />
          <ControlButton
            icon={
              busy === 'shutdown' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Power className="w-4 h-4 text-[var(--status-danger-fg)]" />
              )
            }
            label="Detener y salir de MON-RED"
            onClick={stopAndExit}
            disabled={busy === 'shutdown'}
            danger
          />
        </div>
        <p className="text-[10px] text-[var(--text-muted)] text-center leading-snug px-1">
          Arranque completo (Docker + BD + app): doble clic en{' '}
          <span className="font-mono-num">Iniciar-MON-RED.cmd</span>. Caches GB:{' '}
          <span className="font-mono-num">Limpiar-caches-MON-RED.cmd</span>.
        </p>

        {preflight && (
          <div className="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2.5 space-y-1.5 max-h-36 overflow-auto">
            <p
              className={`text-[11px] font-medium ${
                preflight.ok ? 'text-[var(--status-ok-fg)]' : 'text-[var(--status-danger-fg)]'
              }`}
            >
              Último preflight · {preflight.ok ? 'OK' : 'FAIL'} · v
              {preflight.migration_version ?? '?'} / {preflight.expected_migration_version}
            </p>
            {preflight.checks
              .filter((c) => !c.ok)
              .slice(0, 4)
              .map((c) => (
                <p key={c.id} className="text-[10px] text-[var(--text-muted)]">
                  [{c.id}] {c.detail}
                </p>
              ))}
            {preflight.ok && (
              <p className="text-[10px] text-[var(--text-muted)]">
                Esquema y migraciones al día.
              </p>
            )}
          </div>
        )}

        {toast && (
          <p className="text-center text-[11px] text-[var(--text-secondary)]">{toast}</p>
        )}
      </div>
    </div>
  );
}

function ControlButton({
  icon,
  label,
  onClick,
  disabled,
  active,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full h-11 px-3.5 rounded-[var(--radius-control)] text-left text-[length:var(--type-body)] font-medium inline-flex items-center gap-3 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed border ${
        danger
          ? 'bg-[var(--bg-subtle)] border-[var(--status-danger-border)] text-[var(--text-primary)] hover:bg-[var(--status-danger-bg)]'
          : active
            ? 'bg-[var(--status-ok-bg)] border-[var(--status-ok-border)] text-[var(--text-primary)]'
            : 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
      }`}
    >
      <span className="shrink-0 opacity-90">{icon}</span>
      <span className="truncate flex-1">{label}</span>
    </button>
  );
}
