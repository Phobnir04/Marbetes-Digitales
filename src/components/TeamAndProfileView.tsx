import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Eye, EyeOff, Link2, Lock, LogOut, Plus, Shield, User, UserPlus, Users, X } from 'lucide-react';
import type {
  AssignableRole,
  CreateUserInput,
  UpdateUserInput,
  UserProfile,
} from '../types/warehouse';
import { getSharedOrigin } from '../utils/qrUrl';
import {
  canModifyTargetUser,
  getRoleLabel,
  type RolePermissions,
} from '../utils/roles';
import { PWAInstallButton } from './PWAInstallButton';
import { Accordion, Badge, EmptyState, Switch } from './ui/Primitives';

interface TeamAndProfileViewProps {
  currentUser: UserProfile;
  permissions: RolePermissions;
  teamUsers: UserProfile[];
  onCreateUser: (input: CreateUserInput) => Promise<void>;
  onUpdateUser: (uid: string, input: UpdateUserInput) => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function TeamAndProfileView({
  currentUser,
  permissions,
  teamUsers,
  onCreateUser,
  onUpdateUser,
  onSignOut,
  onNotify,
}: TeamAndProfileViewProps) {
  const defaultRole: AssignableRole = permissions.assignableRoles[0] ?? 'picker';

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newRole, setNewRole] = useState<AssignableRole>(defaultRole);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [updatingUid, setUpdatingUid] = useState<string | null>(null);
  const [copiedOrigin, setCopiedOrigin] = useState(false);

  const sharedOrigin = getSharedOrigin();
  const isDevOrigin =
    typeof window !== 'undefined' && window.location.origin.includes('://ais-dev-');

  const handleCopySharedOrigin = async () => {
    if (!sharedOrigin) return;
    try {
      await navigator.clipboard.writeText(sharedOrigin);
      setCopiedOrigin(true);
      onNotify?.('success', 'Enlace operativo de piso copiado al portapapeles.');
      window.setTimeout(() => setCopiedOrigin(false), 2000);
    } catch {
      onNotify?.('error', 'No se pudo copiar el enlace.');
    }
  };

  useEffect(() => {
    if (!permissions.assignableRoles.includes(newRole)) {
      setNewRole(defaultRole);
    }
  }, [permissions.assignableRoles, newRole, defaultRole]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanUsername = username.trim().toLowerCase();
    const cleanName = displayName.trim();

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      setFormError('El usuario debe tener 3–32 caracteres (minúsculas, números, . _ -).');
      return;
    }
    if (cleanName.length < 2) {
      setFormError('Ingresa el nombre completo del operador.');
      return;
    }
    if (password.length < 4) {
      setFormError('La contraseña debe tener al menos 4 caracteres.');
      return;
    }
    if (!permissions.assignableRoles.includes(newRole)) {
      setFormError('Tu rol no tiene permiso para asignar ese perfil.');
      return;
    }

    setCreating(true);
    try {
      await onCreateUser({
        username: cleanUsername,
        password,
        displayName: cleanName,
        role: newRole,
      });
      setUsername('');
      setDisplayName('');
      setPassword('');
      setNewRole(defaultRole);
      setShowCreateForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo agregar el usuario.');
    } finally {
      setCreating(false);
    }
  };

  const handleRoleChange = async (targetUid: string, role: AssignableRole) => {
    setUpdatingUid(targetUid);
    try {
      await onUpdateUser(targetUid, { role });
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleToggleActive = async (member: UserProfile, nextActive: boolean) => {
    setUpdatingUid(member.uid);
    try {
      await onUpdateUser(member.uid, { active: nextActive });
    } finally {
      setUpdatingUid(null);
    }
  };

  const operationalAccordionItems = [
    {
      id: 'roles',
      title: 'Matriz de permisos por rol',
      subtitle: 'Picker, Mesa de Control 1/2, Supervisor y Gerente',
      content: (
        <ul className="space-y-1.5 pt-2">
          <li>
            <strong className="text-slate-900">Picker:</strong> Escanea QR, consulta saldos y registra descuentos por número de pedido.
          </li>
          <li>
            <strong className="text-slate-900">Mesa de Control 1:</strong> Audita Rack A, imprime QRs, aplica ajustes de saldo y consulta la bitácora global / CSV.
          </li>
          <li>
            <strong className="text-slate-900">Mesa de Control 2:</strong> Mismo alcance que Mesa 1 más alta, edición y duplicación de localizadores.
          </li>
          <li>
            <strong className="text-slate-900">Supervisor / Gerente / Admin:</strong> Control total de Rack A (incluye borrar localizadores); Supervisor gestiona Pickers y Mesa de Control, mientras Gerente/Admin gestionan todos los perfiles.
          </li>
        </ul>
      ),
    },
    {
      id: 'fefo',
      title: 'Criterios FEFO y prevención de errores (Poka-Yoke)',
      subtitle: 'Protección contra saldos negativos y lotes caducados',
      content: (
        <ul className="space-y-1.5 pt-2">
          <li>
            Las ubicaciones con caducidad menor o igual a 30 días se marcan automáticamente para despacho prioritario FEFO.
          </li>
          <li>
            Si un lote está caducado, el sistema bloquea el descuento hasta marcar la confirmación explícita de autorización.
          </li>
          <li>
            Ningún descuento puede superar el saldo actual ni dejar el localizador en números negativos.
          </li>
        </ul>
      ),
    },
    {
      id: 'session',
      title: 'Continuidad de sesión y cambio seguro de marbete',
      subtitle: 'Protección contra pérdida de descuentos al escanear otro QR',
      content: (
        <p className="pt-2">
          Tu sesión permanece activa entre escaneos mediante almacenamiento local sincronizado con Supabase. Si escaneas otro localizador mientras consultas uno previo, la app pedirá confirmación y bloqueará el cambio si aún tienes descuentos sin guardar.
        </p>
      ),
    },
  ];

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Equipo y Perfil de Almacén
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Alcance de tu rol, acceso en handheld y administración de cuentas
        </p>
      </div>

      {/* Tarjeta del usuario en sesión */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <User className="w-6 h-6" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-2">
                <h2 className="text-lg font-bold text-slate-900 truncate">
                  {currentUser.displayName}
                </h2>
                <Badge tone="info">{getRoleLabel(currentUser.role)}</Badge>
              </div>
              <p className="font-mono text-xs sm:text-sm text-slate-500 truncate mt-0.5">
                @{currentUser.username}
              </p>
            </div>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onSignOut}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Cerrar sesión</span>
          </motion.button>
        </div>

        <div className="pt-4 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-700 mb-2.5">
            Permisos activos para {getRoleLabel(currentUser.role)}
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {permissions.capabilitiesSummary.map((item) => (
              <li
                key={item}
                className="text-xs text-slate-600 flex items-start gap-2"
              >
                <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {sharedOrigin && (
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                <span>Enlace operativo de piso (QRs)</span>
              </p>
              <p className="font-mono text-xs text-slate-500 truncate mt-0.5">{sharedOrigin}</p>
              {isDevOrigin && (
                <p className="text-xs text-amber-700 mt-0.5">
                  Estás en vista de desarrollo; usa este enlace en piso para conservar sesión al escanear QR.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleCopySharedOrigin()}
              className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              {copiedOrigin ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              <span>{copiedOrigin ? 'Enlace copiado' : 'Copiar enlace'}</span>
            </button>
          </div>
        )}
      </div>

      <PWAInstallButton variant="card" />

      {/* Gestión de usuarios (solo Admin, Gerente y Supervisor) */}
      {permissions.canManageUsers && (
        <div className="bg-white rounded-3xl border border-slate-200/90 p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Gestión de usuarios ({teamUsers.length})
                </h2>
                <p className="text-xs text-slate-500">
                  {currentUser.role === 'supervisor'
                    ? 'Como Supervisor puedes dar de alta y gestionar Pickers y cuentas de Mesa de Control.'
                    : 'Crea y administra cuentas para Picker, Supervisor, Gerente y Mesa de Control.'}
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => {
                setShowCreateForm((v) => !v);
                setFormError(null);
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {showCreateForm ? <X className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
              <span>{showCreateForm ? 'Cancelar' : 'Nuevo usuario'}</span>
            </motion.button>
          </div>

          <AnimatePresence>
            {showCreateForm && (
              <motion.form
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                onSubmit={handleCreateSubmit}
                className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4"
              >
                <h3 className="text-sm font-bold text-slate-900">Alta de usuario operativo</h3>

                {formError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label htmlFor="new-username" className="text-xs font-semibold text-slate-700">
                      Usuario *
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="new-username"
                        type="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="ej. jperez"
                        className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="new-displayname" className="text-xs font-semibold text-slate-700">
                      Nombre completo *
                    </label>
                    <input
                      id="new-displayname"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Ej. Juan Pérez"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>

                  <div className="space-y-1 sm:col-span-2">
                    <label htmlFor="new-password" className="text-xs font-semibold text-slate-700">
                      Contraseña *
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="new-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Mínimo 4 caracteres"
                        className="w-full min-h-[44px] pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        className="min-w-[44px] min-h-[44px] absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <span className="text-xs font-semibold text-slate-700 block">Rol asignado *</span>
                    <div
                      role="radiogroup"
                      aria-label="Rol del nuevo usuario"
                      className="grid grid-cols-2 sm:grid-cols-3 gap-2"
                    >
                      {permissions.assignableRoles.map((r) => {
                        const active = newRole === r;
                        return (
                          <button
                            key={r}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setNewRole(r)}
                            className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                              active
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {getRoleLabel(r)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <motion.button
                    type="submit"
                    disabled={creating}
                    whileTap={{ scale: 0.97 }}
                    className="min-h-[46px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{creating ? 'Guardando...' : 'Guardar usuario'}</span>
                  </motion.button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {teamUsers.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="No hay usuarios operativos registrados"
              description="Agrega el primer operador de almacén usando el botón Nuevo usuario."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {teamUsers.map((member) => {
                const isSelf = member.uid === currentUser.uid;
                const canModifyMember =
                  !isSelf && canModifyTargetUser(currentUser.role, member.role);

                return (
                  <div
                    key={member.uid}
                    className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-2">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {member.displayName}
                        </p>
                        {isSelf && <Badge tone="info">Tú</Badge>}
                        {!member.active && <Badge tone="danger">Inactivo</Badge>}
                      </div>
                      <p className="font-mono text-xs text-slate-500 truncate mt-0.5">
                        @{member.username} · {getRoleLabel(member.role)}
                      </p>
                    </div>

                    {canModifyMember && (
                      <div className="flex flex-wrap items-center gap-3">
                        <select
                          aria-label={`Rol de @${member.username}`}
                          disabled={updatingUid === member.uid}
                          value={member.role}
                          onChange={(e) =>
                            handleRoleChange(member.uid, e.target.value as AssignableRole)
                          }
                          className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 disabled:opacity-60 cursor-pointer"
                        >
                          {permissions.assignableRoles.map((r) => (
                            <option key={r} value={r}>
                              {getRoleLabel(r)}
                            </option>
                          ))}
                        </select>

                        <Switch
                          checked={member.active}
                          disabled={updatingUid === member.uid}
                          onChange={(next) => void handleToggleActive(member, next)}
                          label={member.active ? 'Activo' : 'Inactivo'}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Guía operativa en Acordeón (Nielsen: Ayuda y documentación) */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-bold text-slate-800 px-1">
          Manual operativo rápido · Rack A
        </h2>
        <Accordion items={operationalAccordionItems} defaultOpenId="roles" />
      </div>
    </div>
  );
}
