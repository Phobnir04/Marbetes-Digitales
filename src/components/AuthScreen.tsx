import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, ShieldCheck, User } from 'lucide-react';
import type { LoginInput } from '../types/warehouse';
import { Tooltip } from './ui/Primitives';

interface AuthScreenProps {
  onLogin: (input: LoginInput) => Promise<void>;
  error: string | null;
  onBackToMarbete?: () => void;
}

export function AuthScreen({
  onLogin,
  error,
  onBackToMarbete,
}: AuthScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState<{ username?: boolean; password?: boolean }>({});
  const [localError, setLocalError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);

  const visibleError = localError || error;

  useEffect(() => {
    if (!shaking) return;
    const timer = window.setTimeout(() => setShaking(false), 360);
    return () => window.clearTimeout(timer);
  }, [shaking]);

  const cleanUsername = username.trim().toLowerCase();
  const usernameInlineError =
    touched.username && cleanUsername.length > 0 && !/^[a-z0-9._-]{3,32}$/.test(cleanUsername)
      ? 'Usa 3–32 caracteres (minúsculas, números, . _ -).'
      : null;

  const passwordInlineError =
    touched.password && password.length > 0 && password.length < 4
      ? 'Mínimo 4 caracteres.'
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setTouched({ username: true, password: true });

    if (!cleanUsername || !password) {
      setLocalError('Ingresa tu usuario y contraseña de almacén.');
      setShaking(true);
      return;
    }

    if (password.length < 4) {
      setLocalError('La contraseña debe tener al menos 4 caracteres.');
      setShaking(true);
      return;
    }

    setSubmitting(true);
    try {
      await onLogin({ username: cleanUsername, password });
    } catch {
      setShaking(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen warehouse-mesh flex flex-col justify-center px-4 py-8 sm:px-6">
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{
          opacity: 1,
          y: 0,
          x: shaking ? [0, -7, 7, -5, 5, 0] : 0,
        }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[440px] mx-auto bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden"
      >
        <div className="bg-slate-900 text-white px-6 py-6 sm:px-8 relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none opacity-45"
            style={{
              backgroundImage:
                'radial-gradient(circle at 90% 15%, rgba(37,99,235,0.45), transparent 55%)',
            }}
          />
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-mono tracking-wide text-blue-300">
                Rack A · Control de localizadores
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-balance mt-1">
                Marbete Digital Picking
              </h1>
            </div>
            <Tooltip
              align="right"
              content="Tu sesión permanece activa en el handheld TC26 incluso al escanear etiquetas QR externas."
            >
              <span className="w-9 h-9 rounded-xl bg-white/10 text-blue-200 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </span>
            </Tooltip>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Iniciar sesión
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Ingresa con tu usuario y contraseña de almacén.
            </p>
          </div>

          {visibleError && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium"
            >
              {visibleError}
            </motion.div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="login-username"
              className="text-xs font-semibold text-slate-700 block"
            >
              Usuario
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-username"
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="username"
                value={username}
                onBlur={() => setTouched((t) => ({ ...t, username: true }))}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="Tu usuario"
                disabled={submitting}
                className={`w-full min-h-[48px] pl-10 pr-4 rounded-xl border bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                  usernameInlineError
                    ? 'border-rose-400 focus:ring-rose-500/20'
                    : 'border-slate-300 focus:ring-blue-600/20'
                }`}
              />
            </div>
            {usernameInlineError && (
              <p className="text-xs font-medium text-rose-600">{usernameInlineError}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="text-xs font-semibold text-slate-700 block"
            >
              Contraseña
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onBlur={() => setTouched((t) => ({ ...t, password: true }))}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="••••••••"
                disabled={submitting}
                className={`w-full min-h-[48px] pl-10 pr-12 rounded-xl border bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                  passwordInlineError
                    ? 'border-rose-400 focus:ring-rose-500/20'
                    : 'border-slate-300 focus:ring-blue-600/20'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="min-w-[44px] min-h-[44px] absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {passwordInlineError && (
              <p className="text-xs font-medium text-rose-600">{passwordInlineError}</p>
            )}
          </div>

          <motion.button
            type="submit"
            disabled={submitting}
            whileTap={{ scale: 0.97 }}
            className="w-full min-h-[52px] px-6 py-3.5 rounded-2xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-semibold text-base flex items-center justify-center gap-2.5 shadow-sm transition-colors cursor-pointer"
          >
            <span>{submitting ? 'Ingresando...' : 'Iniciar sesión'}</span>
            <ArrowRight className="w-5 h-5" />
          </motion.button>

          <div className="pt-3 border-t border-slate-100 space-y-2">
            {onBackToMarbete && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onBackToMarbete}
                  className="min-h-[44px] px-3 text-xs sm:text-sm font-semibold text-blue-700 hover:underline flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Volver al marbete</span>
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
              <span>Marbete Digital Picking</span>
              <span className="font-mono font-medium text-slate-500 tabular-nums">
                Versión v1.0
              </span>
            </div>
          </div>
        </form>
      </motion.section>
    </div>
  );
}
