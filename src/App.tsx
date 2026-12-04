import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Boxes,
  ChevronDown,
  History,
  LayoutGrid,
  LogOut,
  Plus,
  ScanLine,
  User,
  Users,
} from 'lucide-react';
import { subscribeSessionEvents } from './lib/sessionStore';
import { warehouseRepository } from './repositories/supabaseWarehouseAdapter';
import type {
  ActiveTab,
  CreateLocatorInput,
  CreateUserInput,
  Locator,
  LoginInput,
  SnackbarMessage,
  UpdateLocatorInput,
  UpdateUserInput,
  UserProfile,
} from './types/warehouse';
import { exportRackInventoryCsv } from './utils/csvExport';
import { getRoleLabel, getRolePermissions } from './utils/roles';
import {
  buildLocatorAppHref,
  extractLocatorIdFromLocation,
  getAppBasePath,
} from './utils/qrUrl';
import { compareUbicaciones } from './utils/validation';
import { AuthScreen } from './components/AuthScreen';
import { BatchQrPrintSheet } from './components/BatchQrPrintSheet';
import { BentoSummary, type RackStockFilterPreset } from './components/BentoSummary';
import { CsvImportModal } from './components/CsvImportModal';
import { DeleteLocatorModal } from './components/DeleteLocatorModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HistoryAuditView } from './components/HistoryAuditView';
import { LocatorDetailSheet } from './components/LocatorDetailSheet';
import { LocatorFormSheet } from './components/LocatorFormSheet';
import {
  LocatorSwitchModal,
  type LocatorSwitchDialogState,
} from './components/LocatorSwitchModal';
import { MarbeteDigitalView } from './components/MarbeteDigitalView';
import { QrPreviewSheet } from './components/QrPreviewSheet';
import { QrScannerSheet } from './components/QrScannerSheet';
import { RackListView } from './components/RackListView';
import { SnackbarHost } from './components/SnackbarHost';
import { TeamAndProfileView } from './components/TeamAndProfileView';
import { Popover } from './components/ui/Primitives';

function WarehouseWorkspace() {
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [teamUsers, setTeamUsers] = useState<UserProfile[]>([]);

  const [locators, setLocators] = useState<Locator[]>([]);
  const [locatorsLoading, setLocatorsLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('resumen');
  const [rackPresetFilter, setRackPresetFilter] = useState<RackStockFilterPreset>('todos');
  const [activeMarbeteId, setActiveMarbeteId] = useState<string | null>(() =>
    extractLocatorIdFromLocation()
  );
  const [showLoginForMarbete, setShowLoginForMarbete] = useState(false);
  const [marbeteRefreshTick, setMarbeteRefreshTick] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [editingLocator, setEditingLocator] = useState<Locator | null>(null);
  const [templateLocator, setTemplateLocator] = useState<Locator | null>(null);
  const [detailLocator, setDetailLocator] = useState<Locator | null>(null);
  const [qrLocator, setQrLocator] = useState<Locator | null>(null);
  const [batchQrLocators, setBatchQrLocators] = useState<Locator[] | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [snackbars, setSnackbars] = useState<SnackbarMessage[]>([]);
  const [marbeteDirtyState, setMarbeteDirtyState] = useState({
    hasUnsavedDiscount: false,
    hasUnsavedAdjustment: false,
  });
  const [switchModalState, setSwitchModalState] =
    useState<LocatorSwitchDialogState | null>(null);
  const [locatorPendingDelete, setLocatorPendingDelete] = useState<Locator | null>(null);
  const [deletingLocator, setDeletingLocator] = useState(false);
  const [deleteLocatorError, setDeleteLocatorError] = useState<string | null>(null);

  const activeMarbeteIdRef = useRef<string | null>(activeMarbeteId);
  activeMarbeteIdRef.current = activeMarbeteId;
  const marbeteDirtyRef = useRef(marbeteDirtyState);
  marbeteDirtyRef.current = marbeteDirtyState;
  const locatorsRef = useRef<Locator[]>(locators);
  locatorsRef.current = locators;

  const pushSnackbar = useCallback((type: SnackbarMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setSnackbars((prev) => [...prev.slice(-2), { id, type, text }]);
    setTimeout(() => {
      setSnackbars((prev) => prev.filter((m) => m.id !== id));
    }, 3800);
  }, []);

  const dismissSnackbar = useCallback((id: string) => {
    setSnackbars((prev) => prev.filter((m) => m.id !== id));
  }, []);

  // Soporte del botón físico "Atrás" de Android y navegación del navegador, protegiendo descuentos sin guardar
  useEffect(() => {
    const handlePopState = () => {
      const nextId = extractLocatorIdFromLocation();
      const prevId = activeMarbeteIdRef.current;
      const dirty = marbeteDirtyRef.current;

      if (prevId && nextId !== prevId && (dirty.hasUnsavedDiscount || dirty.hasUnsavedAdjustment)) {
        const currentLoc = locatorsRef.current.find(
          (l) => l.id === prevId || l.ubicacion === prevId
        );
        const currentLabel = currentLoc?.ubicacion ?? prevId;
        const targetLoc = nextId
          ? locatorsRef.current.find((l) => l.id === nextId || l.ubicacion === nextId)
          : null;
        const targetLabel = nextId ? (targetLoc?.ubicacion ?? nextId) : 'Rack A';

        window.history.pushState({}, '', buildLocatorAppHref(prevId));
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([40, 40, 40]);
        }
        setSwitchModalState({
          mode: 'blocked',
          currentLabel,
          targetId: nextId ?? '',
          targetLabel,
          reason: dirty.hasUnsavedDiscount ? 'descuento' : 'ajuste',
        });
        return;
      }

      setActiveMarbeteId(nextId);
      setShowLoginForMarbete(false);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const loadWorkspaceData = useCallback(
    async (user: UserProfile) => {
      setLocatorsLoading(true);
      try {
        const userPerms = getRolePermissions(user.role);
        const [items, users] = await Promise.all([
          warehouseRepository.fetchRackALocators(),
          userPerms.canManageUsers ? warehouseRepository.fetchTeamUsers() : Promise.resolve([]),
        ]);
        setLocators(items);
        setTeamUsers(users);
      } catch (err) {
        let message = err instanceof Error ? err.message : 'Error al sincronizar datos del almacén.';
        try {
          const parsed = JSON.parse(message) as { error?: string };
          if (parsed && typeof parsed.error === 'string') {
            message = parsed.error.toLowerCase().includes('permission')
              ? 'No cuentas con permisos suficientes para sincronizar esta vista.'
              : parsed.error;
          }
        } catch {
          // plain error text
        }
        pushSnackbar('error', message);
      } finally {
        setLocatorsLoading(false);
      }
    },
    [pushSnackbar]
  );

  useEffect(() => {
    let active = true;
    warehouseRepository
      .getSessionStatus()
      .then(async (status) => {
        if (!active) return;
        setUserProfile(status.user);
        if (status.user) {
          await loadWorkspaceData(status.user);
        }
      })
      .catch((err) => {
        if (active) {
          setUserProfile(null);
          if (err instanceof Error && err.message) {
            setAuthError(err.message);
          }
        }
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });

    const unsubscribe = subscribeSessionEvents((token) => {
      if (!active) return;
      if (!token) {
        setUserProfile(null);
        setLocators([]);
        setTeamUsers([]);
        return;
      }
      void warehouseRepository
        .getSessionStatus()
        .then(async (status) => {
          if (!active) return;
          setUserProfile(status.user);
          if (status.user) {
            await loadWorkspaceData(status.user);
          }
        })
        .catch(() => undefined);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!userProfile) return;
    const unsubscribe = warehouseRepository.subscribeRackALocators(
      (items) => {
        setLocators(items);
        setLocatorsLoading(false);
      },
      (err) => {
        let message = err.message || 'Error al sincronizar Rack A en tiempo real.';
        try {
          const parsed = JSON.parse(message) as { error?: string };
          if (parsed && typeof parsed.error === 'string') {
            message = parsed.error.toLowerCase().includes('permission')
              ? 'No cuentas con permisos suficientes para sincronizar Rack A.'
              : parsed.error;
          }
        } catch {
          // plain error text
        }
        pushSnackbar('error', message);
      }
    );
    return () => {
      unsubscribe();
    };
  }, [userProfile, pushSnackbar]);

  const handleLogin = async (input: LoginInput) => {
    setAuthError(null);
    try {
      const user = await warehouseRepository.login(input);
      setUserProfile(user);
      setShowLoginForMarbete(false);
      setActiveTab('resumen');
      await loadWorkspaceData(user);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No fue posible iniciar sesión.';
      setAuthError(message);
      throw err;
    }
  };

  const handleSignOut = async () => {
    await warehouseRepository.logout();
    setUserProfile(null);
    setLocators([]);
    setTeamUsers([]);
    setActiveMarbeteId(null);
    setShowLoginForMarbete(false);
    if (window.location.search || window.location.pathname !== getAppBasePath()) {
      window.history.replaceState({}, '', getAppBasePath());
    }
    setActiveTab('resumen');
  };

  const permissions = useMemo(
    () => (userProfile ? getRolePermissions(userProfile.role) : null),
    [userProfile]
  );

  useEffect(() => {
    if (permissions && !permissions.canViewHistory && activeTab === 'historial') {
      setActiveTab('resumen');
    }
  }, [permissions, activeTab]);

  const teamNames = useMemo(
    () => teamUsers.map((u) => u.displayName).filter(Boolean),
    [teamUsers]
  );

  const handleOpenEdit = (locator: Locator) => {
    if (!permissions?.canEditLocators) return;
    setTemplateLocator(null);
    setEditingLocator(locator);
    setFormOpen(true);
  };

  const handleDuplicateLocator = (locator: Locator) => {
    if (!permissions?.canEditLocators) return;
    setEditingLocator(null);
    setTemplateLocator(locator);
    setDetailLocator(null);
    setFormOpen(true);
  };

  const handleCreateLocator = async (input: CreateLocatorInput) => {
    const created = await warehouseRepository.createLocator(input);
    setLocators((prev) =>
      [...prev, created].sort((a, b) => compareUbicaciones(a.ubicacion, b.ubicacion))
    );
    setActiveTab('rack');
    pushSnackbar(
      'success',
      `Localizador ${created.ubicacion} creado con saldo ${created.saldoActual}.`
    );
  };

  const handleBulkImportLocators = async (items: CreateLocatorInput[]): Promise<number> => {
    const createdList: Locator[] = [];
    let failedCount = 0;
    let firstError = '';

    for (const item of items) {
      try {
        const created = await warehouseRepository.createLocator(item);
        createdList.push(created);
      } catch (err) {
        failedCount += 1;
        if (!firstError) {
          firstError = err instanceof Error ? err.message : String(err);
        }
      }
    }

    if (createdList.length > 0) {
      setLocators((prev) =>
        [...prev, ...createdList].sort((a, b) => compareUbicaciones(a.ubicacion, b.ubicacion))
      );
      pushSnackbar(
        'success',
        `${createdList.length} localizador${createdList.length === 1 ? '' : 'es'} importado${createdList.length === 1 ? '' : 's'} en Rack A.`
      );
    }

    if (failedCount > 0) {
      pushSnackbar(
        'error',
        firstError
          ? `${failedCount} fila(s) no se pudieron crear: ${firstError}`
          : `${failedCount} fila(s) no se pudieron crear por conflicto o red.`
      );
    }

    return createdList.length;
  };

  const handleUpdateLocator = async (input: UpdateLocatorInput) => {
    const updated = await warehouseRepository.updateLocator(input);
    setLocators((prev) =>
      prev
        .map((item) => (item.id === updated.id ? updated : item))
        .sort((a, b) => compareUbicaciones(a.ubicacion, b.ubicacion))
    );
    setMarbeteRefreshTick((t) => t + 1);
    setActiveTab('rack');
    pushSnackbar('success', `Localizador ${updated.ubicacion} actualizado.`);
  };

  const handleRequestDeleteLocator = useCallback(
    (locator: Locator) => {
      if (!permissions?.canDeleteLocators) return;
      setDeleteLocatorError(null);
      setLocatorPendingDelete(locator);
    },
    [permissions?.canDeleteLocators]
  );

  const handleConfirmDeleteLocator = async (target: Locator) => {
    if (!permissions?.canDeleteLocators || deletingLocator) return;
    setDeletingLocator(true);
    setDeleteLocatorError(null);
    try {
      await warehouseRepository.deleteLocator(target.id);
      setLocators((prev) => prev.filter((item) => item.id !== target.id));
      setDetailLocator((prev) => (prev?.id === target.id ? null : prev));
      setEditingLocator((prev) => (prev?.id === target.id ? null : prev));
      setQrLocator((prev) => (prev?.id === target.id ? null : prev));
      if (activeMarbeteId === target.id || activeMarbeteId === target.ubicacion) {
        setActiveMarbeteId(null);
        setShowLoginForMarbete(false);
        setMarbeteDirtyState({ hasUnsavedDiscount: false, hasUnsavedAdjustment: false });
        setActiveTab('rack');
        if (window.location.search || window.location.pathname !== getAppBasePath()) {
          window.history.replaceState({}, '', getAppBasePath());
        }
      }
      setLocatorPendingDelete(null);
      pushSnackbar(
        'success',
        `Localizador ${target.ubicacion} eliminado. La ubicación quedó libre en Rack A.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo borrar el localizador.';
      setDeleteLocatorError(msg);
      pushSnackbar('error', msg);
    } finally {
      setDeletingLocator(false);
    }
  };

  const handleRefreshRack = async () => {
    const fresh = await warehouseRepository.fetchRackALocators();
    setLocators(fresh);
    pushSnackbar('info', `Rack A sincronizado (${fresh.length} localizadores).`);
  };

  const handleCreateUser = async (input: CreateUserInput) => {
    const created = await warehouseRepository.createUser(input);
    setTeamUsers((prev) =>
      [...prev, created].sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'))
    );
    pushSnackbar('success', `Usuario @${created.username} creado (${getRoleLabel(created.role)}).`);
  };

  const handleUpdateUser = async (targetUid: string, input: UpdateUserInput) => {
    try {
      const updated = await warehouseRepository.updateUser(targetUid, input);
      setTeamUsers((prev) => prev.map((u) => (u.uid === updated.uid ? updated : u)));
      if (userProfile && updated.uid === userProfile.uid) {
        setUserProfile(updated);
      }
      pushSnackbar('success', `Usuario @${updated.username} actualizado.`);
    } catch (err) {
      pushSnackbar('error', err instanceof Error ? err.message : 'No se pudo actualizar usuario.');
      throw err;
    }
  };

  const handleOpenMarbete = (locator: Locator) => {
    setActiveMarbeteId(locator.id);
    setShowLoginForMarbete(false);
    window.history.pushState({}, '', buildLocatorAppHref(locator.id));
  };

  const activeMarbeteLocator = useMemo(() => {
    if (!activeMarbeteId) return null;
    return (
      locators.find((l) => l.id === activeMarbeteId || l.ubicacion === activeMarbeteId) ?? null
    );
  }, [locators, activeMarbeteId]);

  const applyMarbeteNavigation = useCallback((targetId: string) => {
    setActiveMarbeteId(targetId);
    setShowLoginForMarbete(false);
    setDetailLocator(null);
    setFormOpen(false);
    setCsvImportOpen(false);
    setSwitchModalState(null);
    window.history.pushState({}, '', buildLocatorAppHref(targetId));
  }, []);

  const handleScanLocatorRef = useCallback(
    (scannedRef: string) => {
      const matched = locators.find(
        (l) => l.id === scannedRef || l.ubicacion === scannedRef
      );
      const targetId = matched ? matched.id : scannedRef;
      const targetLabel = matched ? matched.ubicacion : scannedRef;

      if (activeMarbeteId) {
        const currentLabel = activeMarbeteLocator?.ubicacion ?? activeMarbeteId;
        const isSameLocator =
          targetId === activeMarbeteId ||
          (activeMarbeteLocator !== null &&
            (targetId === activeMarbeteLocator.id ||
              scannedRef === activeMarbeteLocator.ubicacion));

        if (isSameLocator) {
          pushSnackbar('info', `Ya estás consultando el localizador ${currentLabel}.`);
          return;
        }

        if (marbeteDirtyState.hasUnsavedDiscount || marbeteDirtyState.hasUnsavedAdjustment) {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([40, 40, 40]);
          }
          setSwitchModalState({
            mode: 'blocked',
            currentLabel,
            targetId,
            targetLabel,
            reason: marbeteDirtyState.hasUnsavedDiscount ? 'descuento' : 'ajuste',
          });
          return;
        }

        setSwitchModalState({
          mode: 'confirm',
          currentLabel,
          targetId,
          targetLabel,
        });
        return;
      }

      applyMarbeteNavigation(targetId);
    },
    [
      locators,
      activeMarbeteId,
      activeMarbeteLocator,
      marbeteDirtyState,
      pushSnackbar,
      applyMarbeteNavigation,
    ]
  );

  const syncLocatorsSilently = useCallback(async () => {
    try {
      const fresh = await warehouseRepository.fetchRackALocators();
      setLocators(fresh);
    } catch {
      // ignore silent background sync failures
    }
  }, []);

  const handleCloseMarbete = () => {
    if (
      activeMarbeteId &&
      (marbeteDirtyState.hasUnsavedDiscount || marbeteDirtyState.hasUnsavedAdjustment)
    ) {
      const currentLabel = activeMarbeteLocator?.ubicacion ?? activeMarbeteId;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([40, 40, 40]);
      }
      setSwitchModalState({
        mode: 'blocked',
        currentLabel,
        targetId: '',
        targetLabel: 'Rack A',
        reason: marbeteDirtyState.hasUnsavedDiscount ? 'descuento' : 'ajuste',
      });
      return;
    }

    setActiveMarbeteId(null);
    setShowLoginForMarbete(false);
    setMarbeteDirtyState({ hasUnsavedDiscount: false, hasUnsavedAdjustment: false });
    setActiveTab('rack');
    if (window.location.search || window.location.pathname !== getAppBasePath()) {
      window.history.replaceState({}, '', getAppBasePath());
    }
    void syncLocatorsSilently();
  };

  const handleTabChange = (tab: ActiveTab) => {
    if (tab === 'rack') {
      setRackPresetFilter('todos');
    }
    setActiveTab(tab);
    if ((tab === 'rack' || tab === 'resumen') && userProfile) {
      void syncLocatorsSilently();
    }
  };

  const handleMarbeteLocatorUpdated = useCallback((updated: Locator) => {
    setLocators((prev) => {
      const exists = prev.some((l) => l.id === updated.id);
      const next = exists
        ? prev.map((l) => (l.id === updated.id ? updated : l))
        : [...prev, updated];
      return next.sort((a, b) => compareUbicaciones(a.ubicacion, b.ubicacion));
    });
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen warehouse-mesh p-4 sm:p-8" aria-busy="true" aria-label="Cargando aplicación">
        <div className="max-w-6xl mx-auto space-y-5">
          <div className="h-14 rounded-2xl bg-white border border-slate-200 px-5 flex items-center justify-between">
            <div className="h-5 w-44 rounded-md skeleton-shimmer" />
            <div className="h-8 w-24 rounded-xl skeleton-shimmer" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-900 p-6 flex justify-between items-end">
                <div className="space-y-2">
                  <div className="h-3.5 w-40 rounded-md skeleton-shimmer-dark" />
                  <div className="h-9 w-28 rounded-lg skeleton-shimmer-dark" />
                </div>
                <div className="h-10 w-24 rounded-lg skeleton-shimmer-dark" />
              </div>
              <div className="p-6 space-y-4">
                {[1, 2, 3, 4].map((r) => (
                  <div key={r} className="h-4 w-full rounded-md skeleton-shimmer" />
                ))}
              </div>
            </div>
            <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
              <div className="h-5 w-44 rounded-md skeleton-shimmer" />
              <div className="h-12 w-full rounded-xl skeleton-shimmer" />
              <div className="h-12 w-full rounded-xl skeleton-shimmer" />
              <div className="h-12 w-full rounded-xl skeleton-shimmer" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeMarbeteId && (!showLoginForMarbete || userProfile)) {
    return (
      <>
        <div className={qrLocator ? 'print:hidden' : undefined}>
          <MarbeteDigitalView
            key={`${activeMarbeteId}-${userProfile?.uid ?? 'guest'}-${marbeteRefreshTick}`}
            locatorId={activeMarbeteId}
            currentUser={userProfile}
            permissions={permissions}
            onBackToWorkspace={userProfile ? handleCloseMarbete : undefined}
            onRequestLogin={() => setShowLoginForMarbete(true)}
            onOpenScanner={userProfile ? () => setScannerOpen(true) : undefined}
            onEditLocator={permissions?.canEditLocators ? handleOpenEdit : undefined}
            onDeleteLocator={permissions?.canDeleteLocators ? handleRequestDeleteLocator : undefined}
            onShowQr={permissions?.canGenerateQr ? (loc) => setQrLocator(loc) : undefined}
            onLocatorUpdated={handleMarbeteLocatorUpdated}
            onDirtyStateChange={setMarbeteDirtyState}
            onNotify={pushSnackbar}
          />
        </div>

        {userProfile && (
          <LocatorFormSheet
            open={formOpen}
            editingLocator={editingLocator}
            templateLocator={templateLocator}
            existingLocators={locators}
            teamNames={teamNames}
            onClose={() => {
              setFormOpen(false);
              setTemplateLocator(null);
            }}
            onCreate={handleCreateLocator}
            onUpdate={handleUpdateLocator}
          />
        )}

        <QrScannerSheet
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onDetected={handleScanLocatorRef}
        />

        <LocatorSwitchModal
          state={switchModalState}
          onCancel={() => setSwitchModalState(null)}
          onConfirmSwitch={(targetId) => applyMarbeteNavigation(targetId)}
        />

        <DeleteLocatorModal
          locator={locatorPendingDelete}
          deleting={deletingLocator}
          error={deleteLocatorError}
          onCancel={() => {
            if (!deletingLocator) setLocatorPendingDelete(null);
          }}
          onConfirm={(loc) => void handleConfirmDeleteLocator(loc)}
        />

        <QrPreviewSheet
          locator={qrLocator}
          onClose={() => setQrLocator(null)}
          onNotify={(text) => pushSnackbar('info', text)}
        />

        <SnackbarHost messages={snackbars} onDismiss={dismissSnackbar} />
      </>
    );
  }

  if (!userProfile || !permissions) {
    return (
      <AuthScreen
        onLogin={handleLogin}
        error={authError}
        onBackToMarbete={
          activeMarbeteId ? () => setShowLoginForMarbete(false) : undefined
        }
      />
    );
  }

  const navItems: { id: ActiveTab; label: string; icon: typeof LayoutGrid }[] =
    permissions.canViewHistory
      ? [
          { id: 'resumen', label: 'Resumen', icon: LayoutGrid },
          { id: 'rack', label: 'Rack A', icon: Boxes },
          { id: 'historial', label: 'Historial', icon: History },
          { id: 'equipo', label: 'Equipo', icon: Users },
        ]
      : [
          { id: 'resumen', label: 'Resumen', icon: LayoutGrid },
          { id: 'rack', label: 'Rack A', icon: Boxes },
          { id: 'equipo', label: 'Equipo', icon: Users },
        ];

  const headerRoleText = getRoleLabel(userProfile.role);
  const hideWorkspaceForPrint = Boolean(qrLocator || batchQrLocators);

  return (
    <>
      <div
        className={`min-h-screen warehouse-mesh flex flex-col pb-24 md:pb-12 ${
          hideWorkspaceForPrint ? 'print:hidden' : ''
        }`}
      >
        {/* Navbar Escritorio */}
        <header className="hidden md:flex sticky top-0 z-30 glass-surface border-b border-slate-200/80">
          <div className="w-full max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
            <button
              type="button"
              onClick={() => setActiveTab('resumen')}
              className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Marbete Digital Picking
            </button>

            <nav className="flex items-center gap-7 text-sm font-medium text-slate-600">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTabChange(item.id)}
                    className={`relative py-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active ? 'text-slate-950 font-semibold' : 'hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <motion.span
                        layoutId="desktopNavUnderline"
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-blue-700 rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                <span>Escanear QR</span>
              </button>

              <Popover
                ariaLabel="Cuenta de usuario"
                widthClass="w-60"
                trigger={
                  <button
                    type="button"
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5 text-blue-700" />
                    <span>@{userProfile.username}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                }
              >
                {(close) => (
                  <div className="space-y-3">
                    <div className="pb-2.5 border-b border-slate-100">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {userProfile.displayName}
                      </p>
                      <p className="text-xs text-blue-700 font-semibold">{headerRoleText}</p>
                    </div>
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          setActiveTab('equipo');
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-2 cursor-pointer"
                      >
                        <Users className="w-4 h-4 text-slate-500" />
                        <span>Mi perfil y equipo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          void handleSignOut();
                        }}
                        className="w-full min-h-[38px] px-3 rounded-xl text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Cerrar sesión</span>
                      </button>
                    </div>
                  </div>
                )}
              </Popover>
            </div>
          </div>
        </header>

        {/* Encabezado Móvil Handheld */}
        <header className="md:hidden px-4 pt-3.5 pb-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-base font-display font-bold tracking-tight text-slate-900 block truncate">
              Marbete Digital Picking
            </span>
            <span className="text-xs font-semibold text-blue-700 block truncate">
              {headerRoleText} · @{userProfile.username}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="min-h-[40px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ScanLine className="w-4 h-4" />
            <span>Escanear QR</span>
          </button>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 md:pt-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'resumen' && (
                <BentoSummary
                  locators={locators}
                  loading={locatorsLoading}
                  userRole={userProfile.role}
                  permissions={permissions}
                  onGoToRack={(preset) => {
                    setRackPresetFilter(preset ?? 'todos');
                    setActiveTab('rack');
                  }}
                  onViewDetail={(loc) => setDetailLocator(loc)}
                  onShowQr={(loc) => setQrLocator(loc)}
                />
              )}

              {activeTab === 'rack' && (
                <RackListView
                  locators={locators}
                  loading={locatorsLoading}
                  permissions={permissions}
                  presetStockFilter={rackPresetFilter}
                  onRefresh={handleRefreshRack}
                  onOpenCsvImport={
                    permissions.canEditLocators ? () => setCsvImportOpen(true) : undefined
                  }
                  onOpenBatchQr={
                    permissions.canGenerateQr ? (visible) => setBatchQrLocators(visible) : undefined
                  }
                  onExportCsv={
                    permissions.canExportCsv
                      ? (visible) => {
                          exportRackInventoryCsv(visible);
                          pushSnackbar(
                            'success',
                            `Inventario Rack A exportado (${visible.length} localizadores).`
                          );
                        }
                      : undefined
                  }
                  onViewDetail={(loc) => setDetailLocator(loc)}
                  onEdit={handleOpenEdit}
                  onShowQr={(loc) => setQrLocator(loc)}
                />
              )}

              {activeTab === 'historial' && permissions.canViewHistory && (
                <HistoryAuditView
                  locators={locators}
                  onOpenMarbeteById={handleScanLocatorRef}
                  onNotify={pushSnackbar}
                />
              )}

              {activeTab === 'equipo' && (
                <TeamAndProfileView
                  currentUser={userProfile}
                  permissions={permissions}
                  teamUsers={teamUsers}
                  onCreateUser={handleCreateUser}
                  onUpdateUser={handleUpdateUser}
                  onSignOut={handleSignOut}
                  onNotify={pushSnackbar}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* FAB único para crear localizador en Rack A */}
        <AnimatePresence>
          {permissions.canEditLocators && activeTab === 'rack' && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.9, scaleX: 1.06, scaleY: 0.92 }}
              onClick={() => {
                setEditingLocator(null);
                setTemplateLocator(null);
                setFormOpen(true);
              }}
              aria-label="Nuevo localizador"
              title="Nuevo localizador"
              className="fixed bottom-20 right-4 md:bottom-8 md:right-8 z-40 w-14 h-14 rounded-2xl bg-blue-700 hover:bg-blue-800 text-white shadow-lg shadow-blue-900/25 flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-6 h-6" />
            </motion.button>
          )}
        </AnimatePresence>

        {/* Tab Bar inferior móvil */}
        <nav
          aria-label="Navegación principal"
          className={`md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 glass-surface border-t border-slate-200 grid items-center ${
            permissions.canViewHistory ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`relative h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobileTabIndicator"
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute top-0 w-10 h-0.5 bg-blue-700 rounded-b-full"
                  />
                )}
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-semibold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <LocatorFormSheet
        open={formOpen}
        editingLocator={editingLocator}
        templateLocator={templateLocator}
        existingLocators={locators}
        teamNames={teamNames}
        onClose={() => {
          setFormOpen(false);
          setTemplateLocator(null);
        }}
        onCreate={handleCreateLocator}
        onUpdate={handleUpdateLocator}
      />

      <CsvImportModal
        open={csvImportOpen}
        existingLocators={locators}
        teamNames={teamNames}
        onClose={() => setCsvImportOpen(false)}
        onImportValid={handleBulkImportLocators}
      />

      <LocatorDetailSheet
        locator={detailLocator}
        canEdit={permissions.canEditLocators}
        canDelete={permissions.canDeleteLocators}
        canGenerateQr={permissions.canGenerateQr}
        onClose={() => setDetailLocator(null)}
        onEdit={handleOpenEdit}
        onDuplicate={permissions.canEditLocators ? handleDuplicateLocator : undefined}
        onDelete={permissions.canDeleteLocators ? handleRequestDeleteLocator : undefined}
        onShowQr={(loc) => setQrLocator(loc)}
        onOpenMarbete={handleOpenMarbete}
      />

      <DeleteLocatorModal
        locator={locatorPendingDelete}
        deleting={deletingLocator}
        error={deleteLocatorError}
        onCancel={() => {
          if (!deletingLocator) setLocatorPendingDelete(null);
        }}
        onConfirm={(loc) => void handleConfirmDeleteLocator(loc)}
      />

      <QrScannerSheet
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleScanLocatorRef}
      />

      <BatchQrPrintSheet
        open={Boolean(batchQrLocators)}
        locators={batchQrLocators ?? []}
        onClose={() => setBatchQrLocators(null)}
      />

      <QrPreviewSheet
        locator={qrLocator}
        onClose={() => setQrLocator(null)}
        onNotify={(text) => pushSnackbar('info', text)}
      />

      <SnackbarHost messages={snackbars} onDismiss={dismissSnackbar} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WarehouseWorkspace />
    </ErrorBoundary>
  );
}
