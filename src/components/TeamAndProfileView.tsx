import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Pencil,
  Plus,
  Save,
  Shield,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminUpdateUserInput,
  AssignableRole,
  CreateUserInput,
  SupabaseUsageMetrics,
  UpdateUserInput,
  UserProfile,
} from '../types/warehouse';
import {
  canModifyTargetUser,
  getRoleLabel,
  type RolePermissions,
} from '../utils/roles';
import { AdminErrorLogsCard } from './AdminErrorLogsCard';
import { PWAInstallButton } from './PWAInstallButton';
import { SupabaseUsageGaugeCard } from './SupabaseUsageGaugeCard';
import { Badge, EmptyState, Switch } from './ui/Primitives';

interface TeamAndProfileViewProps {
  currentUser: UserProfile;
  permissions: RolePermissions;
  teamUsers: UserProfile[];
  onCreateUser: (input: CreateUserInput) => Promise<void>;
  onUpdateUser: (uid: string, input: UpdateUserInput) => Promise<void>;
  onAdminUpdateUser?: (uid: string, input: AdminUpdateUserInput) => Promise<void>;
  onSignOut: () => Promise<void>;
  onFetchUsageMetrics?: () => Promise<SupabaseUsageMetrics>;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function TeamAndProfileView({
  currentUser,
  permissions,
  teamUsers,
  onCreateUser,
  onUpdateUser,
  onAdminUpdateUser,
  onSignOut,
  onFetchUsageMetrics,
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

  const [editingMember, setEditingMember] = useState<UserProfile | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const isAdmin = currentUser.role === 'admin';
  const canAdminEditCredentials = isAdmin && Boolean(onAdminUpdateUser);

  useEffect(() => {
    if (!permissions.assignableRoles.includes(newRole)) {
      setNewRole(defaultRole);
    }
  }, [permissions.assignableRoles, newRole, defaultRole]);

  useEffect(() => {
    if (!editingMember) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingEdit) {
        setEditingMember(null);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [editingMember, savingEdit]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanUsername = username.trim().toLowerCase();
    const cleanName = displayName.trim();

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      setFormError('Usuario: 3–32 caracteres (minúsculas, números, . _ -).');
      return;
    }
    if (cleanName.length < 2) {
      setFormError('Ingresa el nombre completo.');
      return;
    }
    if (password.length < 4) {
      setFormError('La contraseña debe tener al menos 4 caracteres.');
      return;
    }
    if (!permissions.assignableRoles.includes(newRole)) {
      setFormError('No tienes permiso para asignar ese rol.');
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
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar el usuario.');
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

  const openEditMember = (member: UserProfile) => {
    setEditingMember(member);
    setEditUsername(member.username);
    setEditDisplayName(member.displayName);
    setEditPassword('');
    setShowEditPassword(false);
    setEditError(null);
  };

  const closeEditMember = () => {
    if (savingEdit) return;
    setEditingMember(null);
    setEditError(null);
    setEditPassword('');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !onAdminUpdateUser) return;
    setEditError(null);

    const cleanUsername = editUsername.trim().toLowerCase();
    const cleanName = editDisplayName.trim();

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      setEditError('Usuario: 3–32 caracteres (minúsculas, números, . _ -).');
      return;
    }
    if (cleanName.length < 2 || cleanName.length > 80) {
      setEditError('El nombre completo debe tener entre 2 y 80 caracteres.');
      return;
    }
    if (editPassword.length > 0 && editPassword.length < 4) {
      setEditError('La nueva contraseña debe tener al menos 4 caracteres.');
      return;
    }

    const payload: AdminUpdateUserInput = {};
    if (cleanUsername !== editingMember.username) {
      payload.username = cleanUsername;
    }
    if (cleanName !== editingMember.displayName) {
      payload.displayName = cleanName;
    }
    if (editPassword.length > 0) {
      payload.password = editPassword;
    }

    if (
      payload.username === undefined &&
      payload.displayName === undefined &&
      payload.password === undefined
    ) {
      setEditError('No realizaste ningún cambio para guardar.');
      return;
    }

    setSavingEdit(true);
    try {
      await onAdminUpdateUser(editingMember.uid, payload);
      setEditingMember(null);
      setEditPassword('');
      setShowEditPassword(false);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'No se pudieron guardar los cambios.'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <h1 className="type-h1 text-slate-900">
        {permissions.canManageUsers ? 'Cuenta y equipo' : 'Mi cuenta'}
      </h1>

      {/* Mi cuenta */}
      <div className="glass-panel rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <User className="w-6 h-6" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-lg font-bold text-slate-900 break-words">
                {currentUser.displayName}
              </h2>
              <Badge tone="info">{getRoleLabel(currentUser.role)}</Badge>
            </div>
            <p className="font-mono text-xs sm:text-sm text-slate-500 break-all mt-0.5">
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

      <PWAInstallButton variant="card" />

      {/* Gestión de usuarios (solo Admin, Gerente y Supervisor) */}
      {permissions.canManageUsers && (
        <div className="glass-panel rounded-3xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Equipo ({teamUsers.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Altas, roles y accesos de almacén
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
                <h3 className="text-sm font-bold text-slate-900">Nuevo usuario</h3>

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
                    <span className="text-xs font-semibold text-slate-700 block">Rol *</span>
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
              title="Sin usuarios registrados"
              description="Toca Nuevo usuario para dar de alta al equipo."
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
                        <p className="text-sm font-semibold text-slate-900 break-words">
                          {member.displayName}
                        </p>
                        {isSelf && <Badge tone="info">Tú</Badge>}
                        {!member.active && <Badge tone="danger">Inactivo</Badge>}
                      </div>
                      <p className="font-mono text-xs text-slate-500 break-words mt-0.5">
                        @{member.username} · {getRoleLabel(member.role)}
                      </p>
                    </div>

                    {(canAdminEditCredentials || canModifyMember) && (
                      <div className="flex flex-wrap items-center gap-3">
                        {canAdminEditCredentials && (
                          <button
                            type="button"
                            disabled={updatingUid === member.uid}
                            onClick={() => openEditMember(member)}
                            className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                        )}

                        {canModifyMember && (
                          <>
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
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {currentUser.role === 'admin' && (
        <AdminErrorLogsCard onNotify={onNotify} />
      )}
      {currentUser.role === 'admin' && onFetchUsageMetrics && (
        <SupabaseUsageGaugeCard onLoadMetrics={onFetchUsageMetrics} />
      )}

      {/* Modal de edición administrativa (solo Admin) */}
      <AnimatePresence>
        {editingMember && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={closeEditMember}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            />

            <motion.form
              initial={{ opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onSubmit={handleEditSubmit}
              autoComplete="off"
              role="dialog"
              aria-modal="true"
              aria-labelledby="admin-edit-user-title"
              className="relative z-10 w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2
                    id="admin-edit-user-title"
                    className="text-base sm:text-lg font-bold text-slate-900"
                  >
                    Editar usuario
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 break-words">
                    {editingMember.displayName} ·{' '}
                    <span className="font-mono">@{editingMember.username}</span> (
                    {getRoleLabel(editingMember.role)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeEditMember}
                  disabled={savingEdit}
                  aria-label="Cerrar edición de usuario"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium"
                >
                  {editError}
                </div>
              )}

              <div className="space-y-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="edit-user-displayname"
                    className="text-xs font-semibold text-slate-700 block"
                  >
                    Nombre completo *
                  </label>
                  <input
                    id="edit-user-displayname"
                    type="text"
                    autoComplete="off"
                    value={editDisplayName}
                    onChange={(e) => {
                      setEditDisplayName(e.target.value);
                      if (editError) setEditError(null);
                    }}
                    disabled={savingEdit}
                    placeholder="Nombre completo"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="edit-user-username"
                    className="text-xs font-semibold text-slate-700 block"
                  >
                    Usuario *
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="edit-user-username"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={editUsername}
                      onChange={(e) => {
                        setEditUsername(e.target.value);
                        if (editError) setEditError(null);
                      }}
                      disabled={savingEdit}
                      placeholder="ej. jperez"
                      className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="edit-user-password"
                    className="text-xs font-semibold text-slate-700 block"
                  >
                    Nueva contraseña (opcional)
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="edit-user-password"
                      type={showEditPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={editPassword}
                      onChange={(e) => {
                        setEditPassword(e.target.value);
                        if (editError) setEditError(null);
                      }}
                      disabled={savingEdit}
                      placeholder="Déjala vacía para no cambiarla"
                      className="w-full min-h-[44px] pl-10 pr-11 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword((v) => !v)}
                      aria-label={showEditPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="min-w-[44px] min-h-[44px] absolute right-0 top-1/2 -translate-y-1/2 flex items-center justify-center text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      {showEditPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug pt-0.5">
                    Si cambias el usuario o la contraseña de otra cuenta, sus sesiones activas se cerrarán automáticamente para que vuelva a ingresar.
                  </p>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeEditMember}
                  disabled={savingEdit}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  Cancelar
                </button>
                <motion.button
                  type="submit"
                  disabled={savingEdit}
                  whileTap={{ scale: 0.97 }}
                  className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingEdit ? 'Guardando...' : 'Guardar cambios'}</span>
                </motion.button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
