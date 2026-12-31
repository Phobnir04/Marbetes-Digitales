import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import heroBannerImg from '../assets/images/warehouse_hero_banner_1798556535732.jpg';
import type { LoginInput, PickerLoginOption } from '../types/warehouse';
import { AmbientWarehouseBackdrop } from './ui/AmbientWarehouseBackdrop';

interface AuthScreenProps {
  onLogin: (input: LoginInput) => Promise<void>;
  error: string | null;
  isApkMode?: boolean;
  onFetchPickers?: () => Promise<PickerLoginOption[]>;
  onBackToMarbete?: () => void;
}

export function AuthScreen({
  onLogin,
  error,
  isApkMode = false,
  onFetchPickers,
  onBackToMarbete,
}: AuthScreenProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState<{ username?: boolean; password?: boolean }>({});
  const [localError, setLocalError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);

  const [manualMode, setManualMode] = useState(false);
  const [pickers, setPickers] = useState<PickerLoginOption[]>([]);
  const [pickersLoading, setPickersLoading] = useState(false);
  const [pickersError, setPickersError] = useState<string | null>(null);
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  const usePickerDropdown = isApkMode && !manualMode && Boolean(onFetchPickers);
  const visibleError = localError || error;

  const loadPickers = useCallback(async () => {
    if (!onFetchPickers) return;
    setPickersLoading(true);
    setPickersError(null);
    try {
      const list = await onFetchPickers();
      setPickers(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo cargar la lista de pickers.';
      if (msg.includes('warehouse_users_list_pickers') || msg.includes('Could not find the function')) {
        setPickersError('Falta habilitar la lista rápida de pickers en Supabase.');
      } else {
        setPickersError(msg);
      }
      setPickers([]);
    } finally {
      setPickersLoading(false);
    }
  }, [onFetchPickers]);

  useEffect(() => {
    if (!usePickerDropdown) return;
    void loadPickers();
  }, [usePickerDropdown, loadPickers]);

  useEffect(() => {
    if (!shaking) return;
    const timer = window.setTimeout(() => setShaking(false), 360);
    return () => window.clearTimeout(timer);
  }, [shaking]);

  const duplicateDisplayNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const picker of pickers) {
      const key = picker.displayName.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const duplicates = new Set<string>();
    for (const [key, count] of counts.entries()) {
      if (count > 1) duplicates.add(key);
    }
    return duplicates;
  }, [pickers]);

  const cleanUsername = username.trim().toLowerCase();
  const usernameInlineError =
    !usePickerDropdown &&
    touched.username &&
    cleanUsername.length > 0 &&
    !/^[a-z0-9._-]{3,32}$/.test(cleanUsername)
      ? 'Usa 3–32 caracteres (minúsculas, números, . _ -).'
      : null;

  const pickerInlineError =
    usePickerDropdown && touched.username && !cleanUsername
      ? 'Selecciona tu nombre de la lista.'
      : null;

  const passwordInlineError =
    touched.password && password.length > 0 && password.length < 4
      ? 'Mínimo 4 caracteres.'
      : null;

  const handleToggleManualMode = () => {
    setManualMode((prev) => !prev);
    setUsername('');
    setPassword('');
    setLocalError(null);
    setTouched({});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setTouched({ username: true, password: true });

    if (!cleanUsername || !password) {
      setLocalError(
        usePickerDropdown
          ? 'Selecciona tu nombre e ingresa tu contraseña.'
          : 'Ingresa tu usuario y contraseña de almacén.'
      );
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
    <div className="relative isolate min-h-screen flex flex-col justify-center px-4 py-8 sm:px-6 lg:px-8">
      <AmbientWarehouseBackdrop emphasis="auth" />

      <div className="relative z-10 w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Panel editorial visual en escritorio (imagen a pantalla completa con scrim y luz ambiental) */}
        <motion.aside
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
          className="hidden lg:flex lg:col-span-6 relative rounded-3xl overflow-hidden glass-hero-dark text-white flex-col justify-between p-8"
        >
          {!heroImageFailed && (
            <img
              src={heroBannerImg}
              alt="Pasillo de racks de picking iluminado con luz cenital"
              onError={() => setHeroImageFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-right opacity-75"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-900/62 to-slate-950/48"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 82% 16%, rgba(56,189,248,0.22), transparent 48%), radial-gradient(circle at 15% 88%, rgba(37,99,235,0.24), transparent 52%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between gap-4">
            <span className="font-mono text-xs tracking-wide text-blue-200/90">
              Racks A–L · Fila 1
            </span>
            <span
              aria-hidden="true"
              className="w-10 h-10 rounded-2xl glass-dark-chip text-blue-100 flex items-center justify-center shrink-0"
            >
              <ShieldCheck className="w-5 h-5" />
            </span>
          </div>

          <div className="relative z-10 space-y-4">
            <h1 className="type-display text-white">
              Marbete Digital Picking
            </h1>
            <p className="text-sm sm:text-base text-slate-200/90 leading-relaxed max-w-md">
              Control en tiempo real de ubicaciones, caducidades y surtido por QR para todo el almacén.
            </p>
            <div className="pt-4 border-t border-white/15 flex items-center justify-between gap-4 text-xs text-slate-300/90 font-mono tabular-nums">
              <span>648 ubicaciones · Racks A–L</span>
              <span>Versión v1.9</span>
            </div>
          </div>
        </motion.aside>

        {/* Tarjeta de acceso en vidrio en capas */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{
            opacity: 1,
            y: 0,
            x: shaking ? [0, -7, 7, -5, 5, 0] : 0,
          }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 w-full max-w-[448px] lg:max-w-none mx-auto glass-panel-elevated rounded-3xl overflow-hidden flex flex-col justify-between"
        >
          {/* Encabezado compacto solo en móvil/tablet */}
          <div className="lg:hidden relative glass-hero-dark text-white px-6 py-7 sm:px-8 overflow-hidden">
            {!heroImageFailed && (
              <img
                src={heroBannerImg}
                alt=""
                onError={() => setHeroImageFailed(true)}
                className="absolute inset-0 w-full h-full object-cover object-right opacity-72"
              />
            )}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-900/66 to-slate-900/46"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 86% 18%, rgba(56,189,248,0.26), transparent 52%), radial-gradient(circle at 12% 92%, rgba(37,99,235,0.24), transparent 54%)',
              }}
            />
            <div className="relative z-10 flex items-center justify-between gap-4">
              <div>
                <p className="font-mono text-xs tracking-wide text-blue-200">
                  Racks A–L
                </p>
                <h1 className="type-h1 text-white mt-1">
                  Marbete Digital Picking
                </h1>
              </div>
              <span
                aria-hidden="true"
                className="w-10 h-10 rounded-xl glass-dark-chip text-blue-100 flex items-center justify-center shrink-0"
              >
                <ShieldCheck className="w-5 h-5" />
              </span>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 sm:p-8 lg:p-10 space-y-6 flex-1 flex flex-col justify-center">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Iniciar sesión
            </h2>
            {!isApkMode && (
              <p className="text-xs text-slate-500 leading-relaxed">
                Acceso por navegador exclusivo para usuarios especiales. Los pickers deben usar la app instalada (APK).
              </p>
            )}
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

          {usePickerDropdown ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="login-picker"
                  className="text-xs font-semibold text-slate-700 block"
                >
                  Picker
                </label>
                <button
                  type="button"
                  onClick={() => void loadPickers()}
                  disabled={pickersLoading || submitting}
                  className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${pickersLoading ? 'animate-spin' : ''}`}
                  />
                  <span>Actualizar</span>
                </button>
              </div>

              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  id="login-picker"
                  value={username}
                  onBlur={() => setTouched((t) => ({ ...t, username: true }))}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  disabled={submitting || pickersLoading}
                  className={`w-full min-h-[48px] pl-10 pr-10 rounded-xl border bg-white text-sm text-slate-900 appearance-none focus:outline-none focus:ring-2 ${
                    pickerInlineError
                      ? 'border-rose-400 focus:ring-rose-500/20'
                      : 'border-slate-300 focus:ring-blue-600/20'
                  }`}
                >
                  <option value="">
                    {pickersLoading
                      ? 'Cargando pickers...'
                      : pickers.length > 0
                        ? 'Selecciona tu nombre...'
                        : 'Sin pickers disponibles'}
                  </option>
                  {pickers.map((picker) => {
                    const showHandle = duplicateDisplayNames.has(
                      picker.displayName.trim().toLowerCase()
                    );
                    return (
                      <option key={picker.username} value={picker.username}>
                        {showHandle
                          ? `${picker.displayName} (${picker.username})`
                          : picker.displayName}
                      </option>
                    );
                  })}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {pickerInlineError && (
                <p className="text-xs font-medium text-rose-600">{pickerInlineError}</p>
              )}

              {pickersError && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between gap-2">
                  <span>{pickersError}</span>
                  <button
                    type="button"
                    onClick={() => void loadPickers()}
                    className="font-semibold underline shrink-0 cursor-pointer"
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {!pickersLoading && !pickersError && pickers.length === 0 && (
                <p className="text-xs text-slate-500">
                  No hay cuentas de picker activas registradas.
                </p>
              )}
            </div>
          ) : (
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
          )}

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
                Versión v1.9
              </span>
            </div>

            {isApkMode && onFetchPickers && (
              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={handleToggleManualMode}
                  disabled={submitting}
                  className="min-h-[36px] px-3 text-[11px] font-medium text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  {manualMode ? 'Volver a lista de pickers' : 'Otro usuario'}
                </button>
              </div>
            )}
          </div>
        </form>
        </motion.section>
      </div>
    </div>
  );
}
