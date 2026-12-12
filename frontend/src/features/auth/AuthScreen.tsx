import React, { useState } from 'react';
import { ArrowRight, ShieldCheck, Activity } from 'lucide-react';
import { api } from '../../api/client';
import type { AuthUser } from '../../types';

export function AuthScreen({
  needsSetup,
  organizationName,
  onAuthenticated,
}: {
  needsSetup: boolean;
  organizationName: string;
  onAuthenticated: (user: AuthUser) => void;
}) {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (needsSetup && password !== confirm) {
      setError('Las contraseñas no coinciden');
      return;
    }
    setLoading(true);
    try {
      const user = needsSetup
        ? await api.setupAdmin({
            username: username.trim(),
            full_name: fullName.trim(),
            email: email.trim() || undefined,
            password,
          })
        : await api.login(
            username.trim(),
            password,
            needsMfa || totpCode.trim() ? totpCode.trim() : undefined
          );
      onAuthenticated(user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error de autenticación';
      if (!needsSetup && /mfa|totp|código/i.test(msg)) {
        setNeedsMfa(true);
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh flex items-center justify-center p-4 sm:p-6 bg-[var(--bg-canvas)] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-[400px] space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] mb-1">
            <Activity className="w-5 h-5" />
          </div>
          <h1 className="text-[var(--text-display)] font-semibold tracking-tight leading-tight">MON-RED</h1>
          <p className="text-[var(--text-label)] text-[var(--text-secondary)]">
            {organizationName} · Plataforma de Auditoría y Monitoreo de Red
          </p>
        </div>

        <form onSubmit={handleSubmit} className="surface-card p-5 md:p-6 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {needsSetup && <ShieldCheck className="w-4 h-4 text-emerald-500" />}
              <h2 className="text-sm font-semibold">
                {needsSetup
                  ? 'Configuración inicial del sistema'
                  : needsMfa
                    ? 'Verificación MFA'
                    : 'Iniciar sesión'}
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {needsSetup
                ? 'Crea la cuenta de administrador principal para inicializar la auditoría interna.'
                : needsMfa
                  ? 'Introduce el código de 6 dígitos de tu autenticador.'
                  : 'Ingresa tus credenciales corporativas para acceder al panel.'}
            </p>
          </div>

          {error && (
            <div className="text-xs px-3 py-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Usuario
              </label>
              <input
                type="text"
                required
                autoFocus={!needsMfa}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm input-field"
              />
            </div>

            {needsSetup && (
              <>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Nombre completo
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Carlos Pérez — Infraestructura TI"
                    className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm input-field"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                    Correo corporativo (opcional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ti@empresa.com"
                    className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm input-field"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                Contraseña {needsSetup && <span className="text-[var(--text-muted)]">(mín. 8 caracteres)</span>}
              </label>
              <input
                type="password"
                required
                minLength={needsSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm input-field"
              />
            </div>

            {needsSetup && (
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Confirmar contraseña
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="••••••••••••"
                  autoComplete="new-password"
                  className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm input-field"
                />
              </div>
            )}

            {!needsSetup && needsMfa && (
              <div>
                <label className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Código MFA (6 dígitos)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full h-11 md:h-9 px-3 rounded-xl md:rounded-lg text-sm font-mono-num tracking-[0.3em] input-field"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-11 h-11 md:min-h-9 md:h-9 rounded-[var(--radius-panel)] md:rounded-lg text-[13px] font-medium btn-primary flex items-center justify-center gap-2 cursor-pointer touch-manipulation"
          >
            <span>
              {loading
                ? 'Procesando...'
                : needsSetup
                ? 'Inicializar MON-RED'
                : needsMfa
                ? 'Verificar y entrar'
                : 'Entrar al panel'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </form>

        <p className="text-center text-xs text-[var(--text-secondary)]">
          Despliegue local seguro · Todas las acciones quedan registradas en bitácora de auditoría.
        </p>
      </div>
    </div>
  );
}
