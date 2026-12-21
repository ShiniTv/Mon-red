import React, { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client';
import { BuhoMark } from '../../components/ui/BuhoMark';
import { Button } from '../../components/ui/Button';
import { Field, TextInput } from '../../components/ui/Field';
import { ThemeToggleButton } from '../../components/ui/ThemeToggleButton';
import type { AuthUser } from '../../types';

export function AuthScreen({
  needsSetup,
  organizationName,
  productName = 'MON-RED',
  systemMarkSrc,
  dark,
  onToggleDark,
  onAuthenticated,
}: {
  needsSetup: boolean;
  organizationName: string;
  productName?: string;
  systemMarkSrc?: string;
  dark: boolean;
  onToggleDark: () => void;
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
    <div className="relative min-h-dvh flex items-center justify-center p-4 sm:p-6 bg-[var(--bg-canvas)] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))]">
        <ThemeToggleButton dark={dark} onToggle={onToggleDark} />
      </div>
      <div className="w-full max-w-[400px] space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center mb-1">
            <BuhoMark
              size={56}
              animated={false}
              title={productName}
              src={systemMarkSrc}
            />
          </div>
          <h1 className="text-[length:var(--type-display)] font-semibold tracking-tight leading-tight">
            {productName}
          </h1>
          <p className="text-[length:var(--type-label)] text-[var(--text-secondary)]">
            {organizationName} · Plataforma de Auditoría y Monitoreo de Red
          </p>
        </div>

        <form onSubmit={handleSubmit} className="surface-card p-5 md:p-6 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {needsSetup && <ShieldCheck className="w-4 h-4 text-[var(--status-ok-fg)]" />}
              <h2 className="text-[length:var(--type-body)] font-semibold">
                {needsSetup
                  ? 'Configuración inicial del sistema'
                  : needsMfa
                    ? 'Verificación MFA'
                    : 'Iniciar sesión'}
              </h2>
            </div>
            <p className="text-[length:var(--type-caption)] text-[var(--text-muted)]">
              {needsSetup
                ? 'Crea la cuenta de administrador principal para inicializar la auditoría interna.'
                : needsMfa
                  ? 'Introduce el código de 6 dígitos de tu autenticador.'
                  : 'Ingresa tus credenciales corporativas para acceder al panel.'}
            </p>
          </div>

          {error && (
            <div className="callout callout-danger">{error}</div>
          )}

          <div className="space-y-3">
            <Field label="Usuario">
              <TextInput
                type="text"
                required
                autoFocus={!needsMfa}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
              />
            </Field>

            {needsSetup && (
              <>
                <Field label="Nombre completo">
                  <TextInput
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ej. Carlos Pérez — Infraestructura TI"
                  />
                </Field>
                <Field label="Correo corporativo" optional>
                  <TextInput
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ti@empresa.com"
                  />
                </Field>
              </>
            )}

            <Field label="Contraseña" hint={needsSetup ? 'Mín. 8 caracteres' : undefined}>
              <TextInput
                type="password"
                required
                minLength={needsSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
              />
            </Field>

            {needsSetup && (
              <Field label="Confirmar contraseña">
                <TextInput
                  type="password"
                  required
                  minLength={8}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="••••••••••••"
                  autoComplete="new-password"
                />
              </Field>
            )}

            {!needsSetup && needsMfa && (
              <Field label="Código MFA (6 dígitos)">
                <TextInput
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
                  className="font-mono-num tracking-[0.3em]"
                />
              </Field>
            )}
          </div>

          <Button type="submit" variant="primary" size="md" className="w-full" disabled={loading}>
            <span>
              {loading
                ? 'Procesando...'
                : needsSetup
                ? `Inicializar ${productName}`
                : needsMfa
                ? 'Verificar y entrar'
                : 'Entrar al panel'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </form>

        <p className="text-center text-[length:var(--type-caption)] text-[var(--text-secondary)]">
          Despliegue local seguro · Todas las acciones quedan registradas en bitácora de auditoría.
        </p>
      </div>
    </div>
  );
}
