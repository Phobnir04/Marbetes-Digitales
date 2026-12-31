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
import {
  ACTIVITY_NOTIFICATIONS_SQL_MISSING_ERROR,
  warehouseRepository,
} from './repositories/supabaseWarehouseAdapter';
import {
  RACK_LETTERS,
  type ActiveTab,
  type AdminUpdateUserInput,
  type AssignResponsibleRangeInput,
  type AssignResponsibleRangeResult,
  type AssignSkuRangeInput,
  type AssignSkuRangeResult,
  type CreateLocatorInput,
  type CreateLocatorRangeInput,
  type CreateLocatorRangeResult,
  type CreateUserInput,
  type DeleteLocatorRangeInput,
  type DeleteLocatorRangeResult,
  type Locator,
  type LoginInput,
  type QrFabPosition,
  type RackLetter,
  type RelocateProductInput,
  type SnackbarMessage,
  type UpdateLocatorInput,
  type UpdateUserInput,
  type UserProfile,
  type WarehouseActivityEvent,
  type WarehouseNotificationItem,
  type WarehouseSummaryData,
} from './types/warehouse';
import { exportRackInventoryCsv } from './utils/csvExport';
import { isUserResponsibleForLocator } from './utils/responsibility';
import { getRoleLabel, getRolePermissions } from './utils/roles';
import {
  buildLocatorAppHref,
  extractLocatorIdFromLocation,
  getAppBasePath,
} from './utils/qrUrl';
import { SPRING_TAB, VIEW_TRANSITION } from './utils/motionTokens';
import {
  buildUbicacionRange,
  compareLocators,
  extractRackLetter,
  isLocatorEmpty,
} from './utils/validation';
import { useApkMode } from './hooks/useApkMode';
import {
  ActivityNotificationHost,
  type ActivityToastItem,
} from './components/ActivityNotificationHost';
import { AuthScreen } from './components/AuthScreen';
import { BatchQrPrintSheet } from './components/BatchQrPrintSheet';
import { BentoSummary, type RackStockFilterPreset } from './components/BentoSummary';
import { BlockingRelocationAlertModal } from './components/BlockingRelocationAlertModal';
import { CsvImportModal } from './components/CsvImportModal';
import { DeleteLocatorModal } from './components/DeleteLocatorModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingQrFab } from './components/FloatingQrFab';
import { HistoryAuditView } from './components/HistoryAuditView';
import { LocatorFormSheet } from './components/LocatorFormSheet';
import {
  LocatorSwitchModal,
  type LocatorSwitchDialogState,
} from './components/LocatorSwitchModal';
import { MarbeteDigitalView } from './components/MarbeteDigitalView';
import { NotificationsCenterPopover } from './components/NotificationsCenterPopover';
import { PickerScanHome } from './components/PickerScanHome';
import { QrPreviewSheet } from './components/QrPreviewSheet';
import { QrScannerSheet } from './components/QrScannerSheet';
import { RackListView } from './components/RackListView';
import { RangeLocatorModal, type RangeModalMode } from './components/RangeLocatorModal';
import { RelocateProductModal } from './components/RelocateProductModal';
import { SkuCatalogModal } from './components/SkuCatalogModal';
import { SnackbarHost } from './components/SnackbarHost';
import { TeamAndProfileView } from './components/TeamAndProfileView';
import { AmbientWarehouseBackdrop } from './components/ui/AmbientWarehouseBackdrop';
import { Popover } from './components/ui/Primitives';
import { setSkuCatalogCache } from './utils/skuDescriptionCatalog';
import { flushPendingErrorLogs } from './utils/errorReporter';

const DEFAULT_QR_FAB_POSITION: QrFabPosition = { x: 1, y: 0.72 };

function getFabStorageKey(uid: string): string {
  return `marbete_qr_fab_pos_${uid}`;
}

function readLocalFabPosition(uid: string): QrFabPosition | null {
  try {
    const raw = window.localStorage.getItem(getFabStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown } | null;
    const x = Number(parsed?.x);
    const y = Number(parsed?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return {
      x: Math.max(0, Math.min(1, x)),
      y: Math.max(0, Math.min(1, y)),
    };
  } catch {
    return null;
  }
}

function writeLocalFabPosition(uid: string, pos: QrFabPosition): void {
  try {
    window.localStorage.setItem(getFabStorageKey(uid), JSON.stringify(pos));
  } catch {
    // ignore storage quota errors
  }
}

function getAckRelocateAlertsKey(uid: string): string {
  return `marbete_ack_relocate_alerts_v1_${uid}`;
}

function readAckRelocateAlertIds(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(getAckRelocateAlertsKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map((item) => String(item)).filter(Boolean));
  } catch {
    return new Set();
  }
}

function markRelocateAlertAcknowledged(uid: string, eventId: string): void {
  try {
    const current = Array.from(readAckRelocateAlertIds(uid));
    if (!current.includes(eventId)) {
      current.push(eventId);
    }
    const trimmed = current.slice(-200);
    window.localStorage.setItem(getAckRelocateAlertsKey(uid), JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function mergeRackLocators(
  prev: Locator[],
  rack: RackLetter | 'TODOS',
  incoming: Locator[]
): Locator[] {
  if (rack === 'TODOS') {
    return [...incoming].sort(compareLocators);
  }
  const kept = prev.filter((item) => extractRackLetter(item.ubicacion) !== rack);
  return [...kept, ...incoming].sort(compareLocators);
}

function WarehouseWorkspace() {
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [teamUsers, setTeamUsers] = useState<UserProfile[]>([]);

  const [locators, setLocators] = useState<Locator[]>([]);
  const [locatorsLoading, setLocatorsLoading] = useState(false);
  const [loadedRacks, setLoadedRacks] = useState<Set<RackLetter>>(() => new Set());
  const [allRacksLoaded, setAllRacksLoaded] = useState(false);

  const [summaryData, setSummaryData] = useState<WarehouseSummaryData | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const isApkMode = useApkMode();

  const [activeTab, setActiveTab] = useState<ActiveTab>('resumen');
  const [selectedRack, setSelectedRack] = useState<RackLetter | 'TODOS'>('A');
  const [rackPresetFilter, setRackPresetFilter] = useState<RackStockFilterPreset>('todos');
  const [qrFabPosition, setQrFabPosition] = useState<QrFabPosition>(DEFAULT_QR_FAB_POSITION);
  const [activeMarbeteId, setActiveMarbeteId] = useState<string | null>(() =>
    extractLocatorIdFromLocation()
  );
  const [showLoginForMarbete, setShowLoginForMarbete] = useState(false);
  const [marbeteRefreshTick, setMarbeteRefreshTick] = useState(0);
  const [relocatedSeedLocator, setRelocatedSeedLocator] = useState<Locator | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [rangeModalOpen, setRangeModalOpen] = useState(false);
  const [rangeDefaultRack, setRangeDefaultRack] = useState<RackLetter>('A');
  const [rangeDefaultMode, setRangeDefaultMode] = useState<RangeModalMode>('create');
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [skuCatalogOpen, setSkuCatalogOpen] = useState(false);
  const [editingLocator, setEditingLocator] = useState<Locator | null>(null);
  const [templateLocator, setTemplateLocator] = useState<Locator | null>(null);
  const [presetFormUbicacion, setPresetFormUbicacion] = useState<string | null>(null);
  const [presetFormResponsable, setPresetFormResponsable] = useState<string | null>(null);
  const [qrLocator, setQrLocator] = useState<Locator | null>(null);
  const [batchQrLocators, setBatchQrLocators] = useState<Locator[] | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [snackbars, setSnackbars] = useState<SnackbarMessage[]>([]);
  const [hasResponsibilities, setHasResponsibilities] = useState(false);
  const [activityToasts, setActivityToasts] = useState<ActivityToastItem[]>([]);
  const [blockingAlerts, setBlockingAlerts] = useState<WarehouseActivityEvent[]>([]);
  const [recentEvents, setRecentEvents] = useState<WarehouseActivityEvent[]>([]);
  const [recentEventsLoading, setRecentEventsLoading] = useState(false);
  const [recentEventsSqlMissing, setRecentEventsSqlMissing] = useState(false);
  const [notifications, setNotifications] = useState<WarehouseNotificationItem[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsSqlMissing, setNotificationsSqlMissing] = useState(false);
  const [relocatingLocator, setRelocatingLocator] = useState<Locator | null>(null);
  const [marbeteDirtyState, setMarbeteDirtyState] = useState({
    hasUnsavedDiscount: false,
    hasUnsavedAdjustment: false,
  });
  const [switchModalState, setSwitchModalState] =
    useState<LocatorSwitchDialogState | null>(null);
  const [locatorPendingDelete, setLocatorPendingDelete] = useState<Locator | null>(null);
  const [deletingLocator, setDeletingLocator] = useState(false);
  const [deleteLocatorError, setDeleteLocatorError] = useState<string | null>(null);

  const userProfileRef = useRef<UserProfile | null>(userProfile);
  userProfileRef.current = userProfile;
  const activeMarbeteIdRef = useRef<string | null>(activeMarbeteId);
  activeMarbeteIdRef.current = activeMarbeteId;
  const marbeteDirtyRef = useRef(marbeteDirtyState);
  marbeteDirtyRef.current = marbeteDirtyState;
  const locatorsRef = useRef<Locator[]>(locators);
  locatorsRef.current = locators;
  const loadedRacksRef = useRef<Set<RackLetter>>(loadedRacks);
  loadedRacksRef.current = loadedRacks;
  const allRacksLoadedRef = useRef<boolean>(allRacksLoaded);
  allRacksLoadedRef.current = allRacksLoaded;
  const summaryStaleRef = useRef<boolean>(false);
  const missedRackDeltaWhileHiddenRef = useRef<boolean>(false);
  const summaryTimerRef = useRef<number | null>(null);
  const inFlightRackRef = useRef<Map<string, Promise<void>>>(new Map());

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

  const pushActivityToast = useCallback(
    (event: WarehouseActivityEvent, isPersonalAssignment: boolean) => {
      const toastId = `act-${event.id}-${Math.random().toString(36).slice(2, 6)}`;
      setActivityToasts((prev) => [
        ...prev.slice(-1),
        { toastId, event, isPersonalAssignment },
      ]);
      window.setTimeout(() => {
        setActivityToasts((prev) => prev.filter((item) => item.toastId !== toastId));
      }, 4800);
    },
    []
  );

  const dismissActivityToast = useCallback((toastId: string) => {
    setActivityToasts((prev) => prev.filter((item) => item.toastId !== toastId));
  }, []);

  const formatErrorMessage = useCallback((err: unknown, fallback: string): string => {
    let message = err instanceof Error ? err.message : fallback;
    try {
      const parsed = JSON.parse(message) as { error?: string };
      if (parsed && typeof parsed.error === 'string') {
        message = parsed.error.toLowerCase().includes('permission')
          ? 'No tienes permisos para ver esta información.'
          : parsed.error;
      }
    } catch {
      // plain error text
    }
    return message;
  }, []);

  const fetchRecentEventsData = useCallback(async (silent = false) => {
    const currentUser = userProfileRef.current;
    if (!currentUser || !getRolePermissions(currentUser.role).canViewAllRacks) return;
    if (!silent) setRecentEventsLoading(true);
    try {
      const rows = await warehouseRepository.fetchRecentActivityEvents(10);
      setRecentEvents(rows);
      setRecentEventsSqlMissing(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === ACTIVITY_NOTIFICATIONS_SQL_MISSING_ERROR) {
        setRecentEvents([]);
        setRecentEventsSqlMissing(true);
      }
    } finally {
      if (!silent) setRecentEventsLoading(false);
    }
  }, []);

  const fetchNotificationsData = useCallback(async (silent = false) => {
    const currentUser = userProfileRef.current;
    if (!currentUser) return;
    if (!silent) setNotificationsLoading(true);
    try {
      const rows = await warehouseRepository.fetchNotifications(25);
      setNotifications(rows);
      setNotificationsSqlMissing(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === ACTIVITY_NOTIFICATIONS_SQL_MISSING_ERROR) {
        setNotifications([]);
        setNotificationsSqlMissing(true);
      }
    } finally {
      if (!silent) setNotificationsLoading(false);
    }
  }, []);

  const fetchSummaryData = useCallback(
    async (responsibleOnly: boolean, silent = false) => {
      const currentUser = userProfileRef.current;
      if (!currentUser || !getRolePermissions(currentUser.role).canViewAllRacks) return;
      if (!silent) setSummaryLoading(true);
      try {
        const nextSummary = await warehouseRepository.fetchSummary(responsibleOnly);
        setSummaryData(nextSummary);
        summaryStaleRef.current = false;
        void fetchRecentEventsData(silent);
      } catch (err) {
        if (!silent) {
          pushSnackbar('error', formatErrorMessage(err, 'Error al cargar resumen.'));
        }
      } finally {
        if (!silent) setSummaryLoading(false);
      }
    },
    [pushSnackbar, formatErrorMessage, fetchRecentEventsData]
  );

  const enqueueBlockingAlert = useCallback(
    (user: UserProfile, ev: WarehouseActivityEvent) => {
      if (ev.actorUid && ev.actorUid === user.uid) return;
      const perms = getRolePermissions(user.role);
      const isPersonal = isUserResponsibleForLocator(user, {
        responsableFijo: ev.responsableFijo,
      });
      if (!perms.canViewAllRacks && !isPersonal) return;

      const acked = readAckRelocateAlertIds(user.uid);
      if (acked.has(ev.id)) return;

      setBlockingAlerts((prev) => {
        if (prev.some((item) => item.id === ev.id)) return prev;
        return [...prev, ev];
      });
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([120, 60, 120]);
      }
    },
    []
  );

  const refreshPendingAlerts = useCallback(async () => {
    const currentUser = userProfileRef.current;
    if (!currentUser) return;
    try {
      const pending = await warehouseRepository.fetchPendingRelocateAlerts();
      const latest = userProfileRef.current;
      if (!latest || latest.uid !== currentUser.uid) return;
      for (const ev of pending) {
        enqueueBlockingAlert(latest, ev);
      }
    } catch {
      // Silencioso en sondeo en segundo plano
    }
  }, [enqueueBlockingAlert]);

  const handleMarkNotificationRead = useCallback((eventId: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === eventId ? { ...item, isRead: true } : item))
    );
    void warehouseRepository.markNotificationsRead([eventId]).catch(() => undefined);
  }, []);

  const handleMarkAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    void warehouseRepository.markNotificationsRead().catch(() => undefined);
  }, []);

  // Sincroniza una vez por sesión el catálogo central SKU -> Descripción desde Supabase
  // para que todas las PC y handhelds tengan la misma plantilla en caché local instantánea.
  useEffect(() => {
    if (!userProfile?.uid) return;
    let cancelled = false;
    void flushPendingErrorLogs();
    void warehouseRepository
      .fetchSkuCatalog()
      .then((entries) => {
        if (!cancelled) {
          setSkuCatalogCache(entries);
        }
      })
      .catch(() => {
        // Silencioso al iniciar: si aún no se ejecuta sql/sku_catalog.sql, no bloquea la app.
      });
    return () => {
      cancelled = true;
    };
  }, [userProfile?.uid]);

  const ensureRackLoaded = useCallback(
    async (rack: RackLetter | 'TODOS', force = false, silent = false) => {
      const currentUser = userProfileRef.current;
      if (!currentUser) return;
      const perms = getRolePermissions(currentUser.role);
      if (!perms.canViewRack) return;

      if (!force) {
        if (rack === 'TODOS' && allRacksLoadedRef.current) return;
        if (
          rack !== 'TODOS' &&
          (allRacksLoadedRef.current || loadedRacksRef.current.has(rack))
        ) {
          return;
        }
      }

      const key = `${rack}:${force ? 'force' : 'cache'}`;
      const existingPromise = inFlightRackRef.current.get(key);
      if (existingPromise) {
        await existingPromise;
        return;
      }

      const task = (async () => {
        if (!silent) setLocatorsLoading(true);
        try {
          const items = await warehouseRepository.fetchLocatorsByRack(rack);
          setLocators((prev) => mergeRackLocators(prev, rack, items));
          if (rack === 'TODOS') {
            const fullSet = new Set<RackLetter>(RACK_LETTERS);
            loadedRacksRef.current = fullSet;
            setLoadedRacks(fullSet);
            allRacksLoadedRef.current = true;
            setAllRacksLoaded(true);
          } else {
            const nextSet = new Set(loadedRacksRef.current);
            nextSet.add(rack);
            loadedRacksRef.current = nextSet;
            setLoadedRacks(nextSet);
          }
        } catch (err) {
          if (!silent) {
            pushSnackbar('error', formatErrorMessage(err, 'Error al cargar rack.'));
          }
        } finally {
          if (!silent) setLocatorsLoading(false);
          inFlightRackRef.current.delete(key);
        }
      })();

      inFlightRackRef.current.set(key, task);
      await task;
    },
    [pushSnackbar, formatErrorMessage]
  );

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
        const currentUser = userProfileRef.current;
        const backFallback =
          currentUser && !getRolePermissions(currentUser.role).canViewRack
            ? 'Escáner'
            : 'Racks';
        const targetLabel = nextId ? (targetLoc?.ubicacion ?? nextId) : backFallback;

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
      const userPerms = getRolePermissions(user.role);
      const emptySet = new Set<RackLetter>();
      setLocators([]);
      loadedRacksRef.current = emptySet;
      setLoadedRacks(emptySet);
      allRacksLoadedRef.current = false;
      setAllRacksLoaded(false);
      setSummaryData(null);
      summaryStaleRef.current = false;
      missedRackDeltaWhileHiddenRef.current = false;
      setBlockingAlerts([]);
      setRecentEvents([]);
      setRecentEventsSqlMissing(false);
      setNotifications([]);
      setNotificationsSqlMissing(false);
      setRelocatingLocator(null);

      void warehouseRepository
        .fetchPendingRelocateAlerts()
        .then((pending) => {
          const current = userProfileRef.current;
          if (!current || current.uid !== user.uid) return;
          for (const ev of pending) {
            enqueueBlockingAlert(current, ev);
          }
        })
        .catch(() => undefined);

      void fetchNotificationsData(false);

      if (!userPerms.canViewAllRacks) {
        setTeamUsers([]);
        setActiveTab('escanear');
        return;
      }

      setSelectedRack('A');
      setActiveTab('resumen');
      setSummaryLoading(true);
      void fetchRecentEventsData(false);
      try {
        const [summary, users] = await Promise.all([
          warehouseRepository.fetchSummary(isApkMode),
          userPerms.canManageUsers ? warehouseRepository.fetchTeamUsers() : Promise.resolve([]),
        ]);
        setSummaryData(summary);
        setTeamUsers(users);
      } catch (err) {
        pushSnackbar('error', formatErrorMessage(err, 'Error al sincronizar datos.'));
      } finally {
        setSummaryLoading(false);
      }
    },
    [
      isApkMode,
      pushSnackbar,
      formatErrorMessage,
      enqueueBlockingAlert,
      fetchNotificationsData,
      fetchRecentEventsData,
    ]
  );

  useEffect(() => {
    let active = true;
    warehouseRepository
      .getSessionStatus()
      .then(async (status) => {
        if (!active) return;
        setUserProfile(status.user);
        userProfileRef.current = status.user;
        if (status.user) {
          await loadWorkspaceData(status.user);
        }
      })
      .catch((err) => {
        if (active) {
          setUserProfile(null);
          userProfileRef.current = null;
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
        userProfileRef.current = null;
        setLocators([]);
        setSummaryData(null);
        setTeamUsers([]);
        setBlockingAlerts([]);
        setRelocatingLocator(null);
        return;
      }
      void warehouseRepository
        .getSessionStatus()
        .then(async (status) => {
          if (!active) return;
          setUserProfile(status.user);
          userProfileRef.current = status.user;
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

  const handleLogin = async (input: LoginInput) => {
    setAuthError(null);
    try {
      const user = await warehouseRepository.login(input);
      setUserProfile(user);
      userProfileRef.current = user;
      setShowLoginForMarbete(false);
      await loadWorkspaceData(user);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo iniciar sesión.';
      setAuthError(message);
      throw err;
    }
  };

  const handleSignOut = async () => {
    await warehouseRepository.logout();
    setUserProfile(null);
    userProfileRef.current = null;
    setLocators([]);
    setSummaryData(null);
    setTeamUsers([]);
    setBlockingAlerts([]);
    setRelocatingLocator(null);
    const emptySet = new Set<RackLetter>();
    loadedRacksRef.current = emptySet;
    setLoadedRacks(emptySet);
    allRacksLoadedRef.current = false;
    setAllRacksLoaded(false);
    summaryStaleRef.current = false;
    missedRackDeltaWhileHiddenRef.current = false;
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

  const canShowSummary = Boolean(
    permissions?.canViewAllRacks &&
      (!isApkMode || (summaryData ? summaryData.uniqueLocations > 0 : false))
  );

  const visibleTab: ActiveTab = useMemo(() => {
    if (!permissions) return activeTab;
    if (!permissions.canViewRack) {
      return activeTab === 'equipo' ? 'equipo' : 'escanear';
    }
    if (activeTab === 'escanear') {
      return canShowSummary ? 'resumen' : 'rack';
    }
    if (activeTab === 'resumen' && !canShowSummary) {
      return 'rack';
    }
    if (activeTab === 'historial' && !permissions.canViewHistory) {
      return canShowSummary ? 'resumen' : 'rack';
    }
    return activeTab;
  }, [permissions, activeTab, canShowSummary]);

  // Opción 2: carga bajo demanda del rack seleccionado al entrar en Racks o cambiar de rack
  useEffect(() => {
    if (!userProfile || !permissions?.canViewRack || activeMarbeteId) return;
    if (visibleTab === 'rack') {
      const shouldForce = missedRackDeltaWhileHiddenRef.current;
      missedRackDeltaWhileHiddenRef.current = false;
      void ensureRackLoaded(selectedRack, shouldForce, shouldForce);
    }
  }, [userProfile, permissions, activeMarbeteId, visibleTab, selectedRack, ensureRackLoaded]);

  // Opción 1: deltas Realtime en memoria + pausa automática fuera de Resumen/Racks o dentro de un Marbete
  useEffect(() => {
    if (!userProfile || !permissions?.canViewAllRacks || activeMarbeteId) return;
    if (visibleTab !== 'resumen' && visibleTab !== 'rack') return;

    const unsubscribe = warehouseRepository.subscribeLocatorChanges((delta) => {
      if (delta.eventType === 'DELETE' && delta.deletedId) {
        setLocators((prev) => prev.filter((item) => item.id !== delta.deletedId));
      } else if (delta.locator) {
        const nextLoc = delta.locator;
        setLocators((prev) => {
          const existing = prev.find((l) => l.id === nextLoc.id);
          const rackLoaded =
            allRacksLoadedRef.current || loadedRacksRef.current.has(nextLoc.rack);
          if (!existing && !rackLoaded) return prev;
          const mergedLoc: Locator =
            delta.partial && existing
              ? {
                  ...nextLoc,
                  responsableFijo: existing.responsableFijo,
                  movimientosCount: existing.movimientosCount,
                  createdBy: existing.createdBy,
                  updatedBy: existing.updatedBy,
                }
              : nextLoc;
          const next = existing
            ? prev.map((l) => (l.id === mergedLoc.id ? mergedLoc : l))
            : [...prev, mergedLoc];
          return next.sort(compareLocators);
        });
      }

      summaryStaleRef.current = true;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        missedRackDeltaWhileHiddenRef.current = true;
        return;
      }

      if (visibleTab === 'resumen') {
        if (summaryTimerRef.current !== null) {
          window.clearTimeout(summaryTimerRef.current);
        }
        summaryTimerRef.current = window.setTimeout(() => {
          summaryTimerRef.current = null;
          void fetchSummaryData(isApkMode, true);
        }, 1200);
      }
    });

    return () => {
      unsubscribe();
      if (summaryTimerRef.current !== null) {
        window.clearTimeout(summaryTimerRef.current);
        summaryTimerRef.current = null;
      }
    };
  }, [userProfile, permissions, activeMarbeteId, visibleTab, isApkMode, fetchSummaryData]);

  // Verificar una sola vez si un Picker tiene ubicaciones asignadas como responsable fijo
  useEffect(() => {
    if (!userProfile || !permissions) {
      setHasResponsibilities(false);
      setActivityToasts([]);
      return;
    }
    if (permissions.canViewAllRacks) {
      setHasResponsibilities(true);
      return;
    }

    let active = true;
    warehouseRepository
      .checkHasResponsibilities()
      .then((hasAny) => {
        if (active) setHasResponsibilities(hasAny);
      })
      .catch(() => {
        if (active) setHasResponsibilities(false);
      });

    return () => {
      active = false;
    };
  }, [userProfile, permissions]);

  // Canal único Realtime de eventos de actividad (0 consultas extra por evento)
  useEffect(() => {
    if (!userProfile || !permissions) return;

    const unsubscribe = warehouseRepository.subscribeActivityEvents((ev) => {
      const currentUser = userProfileRef.current;
      if (!currentUser) return;

      summaryStaleRef.current = true;

      // Actualizar "Últimos actualizados" inmediatamente aunque el cambio sea propio
      if (permissions.canViewAllRacks) {
        setRecentEvents((prev) => {
          if (prev.some((item) => item.id === ev.id)) return prev;
          return [ev, ...prev].slice(0, 10);
        });
      }

      if (ev.actorUid && ev.actorUid === currentUser.uid) return;

      const isPersonal = isUserResponsibleForLocator(currentUser, {
        responsableFijo: ev.responsableFijo,
      });

      if (permissions.canViewAllRacks || isPersonal) {
        setNotifications((prev) => {
          if (prev.some((item) => item.id === ev.id)) return prev;
          const nextItem: WarehouseNotificationItem = {
            ...ev,
            isRead: false,
            isAcknowledged: false,
            isPersonal,
          };
          return [nextItem, ...prev].slice(0, 25);
        });
      }

      if (ev.eventType === 'relocate_alert') {
        enqueueBlockingAlert(currentUser, ev);
        return;
      }

      if (!permissions.canViewAllRacks && !hasResponsibilities) {
        return;
      }

      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        missedRackDeltaWhileHiddenRef.current = true;
        return;
      }

      if (!permissions.canViewAllRacks && !isPersonal) {
        return;
      }

      pushActivityToast(ev, isPersonal);
    });

    return () => {
      unsubscribe();
    };
  }, [userProfile, permissions, hasResponsibilities, pushActivityToast, enqueueBlockingAlert]);

  // Sondeo ligero cada 60 s mientras la app está visible como respaldo si Realtime
  // se desconecta en la handheld (reduce tráfico en Supabase sin perder entrega al volver a la app).
  useEffect(() => {
    if (!userProfile || !permissions) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchNotificationsData(true);
      void refreshPendingAlerts();
      if (permissions.canViewAllRacks && visibleTab === 'resumen' && !activeMarbeteId) {
        void fetchRecentEventsData(true);
      }
    }, 60000);

    return () => window.clearInterval(timer);
  }, [
    userProfile,
    permissions,
    visibleTab,
    activeMarbeteId,
    fetchNotificationsData,
    refreshPendingAlerts,
    fetchRecentEventsData,
  ]);

  // Refrescar resumen ligero (~1.5 KB) al volver a la pestaña Resumen si hubo cambios mientras estaba pausado
  useEffect(() => {
    if (
      userProfile &&
      permissions?.canViewAllRacks &&
      !activeMarbeteId &&
      visibleTab === 'resumen' &&
      summaryStaleRef.current
    ) {
      void fetchSummaryData(isApkMode, true);
    }
  }, [userProfile, permissions, activeMarbeteId, visibleTab, isApkMode, fetchSummaryData]);

  // Paso 4: Re-sincronizar Resumen o Rack activo al volver a primer plano si hubo cambios con la pantalla oculta
  useEffect(() => {
    if (!userProfile || !permissions || activeMarbeteId) return;

    const handleVisibilityResync = () => {
      if (document.visibilityState !== 'visible') return;
      void fetchNotificationsData(true);
      void refreshPendingAlerts();
      if (
        visibleTab === 'resumen' &&
        permissions.canViewAllRacks &&
        summaryStaleRef.current
      ) {
        void fetchSummaryData(isApkMode, true);
      }
      if (
        visibleTab === 'rack' &&
        permissions.canViewRack &&
        missedRackDeltaWhileHiddenRef.current
      ) {
        missedRackDeltaWhileHiddenRef.current = false;
        void ensureRackLoaded(selectedRack, true, true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityResync);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityResync);
    };
  }, [
    userProfile,
    permissions,
    activeMarbeteId,
    visibleTab,
    selectedRack,
    isApkMode,
    fetchSummaryData,
    fetchNotificationsData,
    refreshPendingAlerts,
    ensureRackLoaded,
  ]);

  useEffect(() => {
    if (!userProfile || !isApkMode) return;
    const localPos = readLocalFabPosition(userProfile.uid);
    setQrFabPosition(localPos ?? DEFAULT_QR_FAB_POSITION);

    let active = true;
    warehouseRepository
      .getQrFabPosition()
      .then((remotePos) => {
        if (!active || !remotePos) return;
        setQrFabPosition(remotePos);
        writeLocalFabPosition(userProfile.uid, remotePos);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [userProfile, isApkMode]);

  const handleQrFabPositionChange = useCallback(
    (nextPos: QrFabPosition) => {
      setQrFabPosition(nextPos);
      if (!userProfile) return;
      writeLocalFabPosition(userProfile.uid, nextPos);
      void warehouseRepository.saveQrFabPosition(nextPos).catch(() => undefined);
    },
    [userProfile]
  );

  useEffect(() => {
    if (isApkMode && permissions?.canViewAllRacks && !summaryLoading && !canShowSummary && activeTab === 'resumen') {
      setActiveTab('rack');
    }
  }, [isApkMode, permissions, summaryLoading, canShowSummary, activeTab]);

  const rackCountsOverride = useMemo(() => {
    if (!summaryData) return undefined;
    const counts: Partial<Record<RackLetter, number>> = {};
    for (const bucket of summaryData.byRack) {
      counts[bucket.rack] = bucket.skus + bucket.empty;
    }
    return counts;
  }, [summaryData]);

  const totalAllCountOverride = summaryData
    ? summaryData.skuCount + summaryData.emptyCount
    : undefined;

  const teamNames = useMemo(
    () => teamUsers.map((u) => u.displayName).filter(Boolean),
    [teamUsers]
  );

  const handleOpenEdit = (locator: Locator) => {
    if (!permissions?.canEditLocators) return;
    setTemplateLocator(null);
    setPresetFormUbicacion(null);
    setPresetFormResponsable(null);
    setEditingLocator(locator);
    setFormOpen(true);
  };

  const handleDuplicateLocator = (locator: Locator) => {
    if (!permissions?.canCreateLocators) return;
    setEditingLocator(null);
    setPresetFormUbicacion(null);
    setPresetFormResponsable(null);
    setTemplateLocator(locator);
    setFormOpen(true);
  };

  const handleOpenAddSkuAtLocation = (ubicacion: string, responsableFijo?: string) => {
    if (!permissions?.canCreateLocators) return;
    setEditingLocator(null);
    setTemplateLocator(null);
    setPresetFormUbicacion(ubicacion);
    setPresetFormResponsable(responsableFijo?.trim() || null);
    setFormOpen(true);
    void ensureRackLoaded(extractRackLetter(ubicacion));
  };

  const handleOpenRangeModal = useCallback(
    (rack: RackLetter, mode: RangeModalMode = 'create') => {
      if (!permissions?.canCreateLocators) return;
      setRangeDefaultRack(rack);
      setRangeDefaultMode(mode);
      setRangeModalOpen(true);
      void ensureRackLoaded(rack);
    },
    [permissions?.canCreateLocators, ensureRackLoaded]
  );

  const handleOpenCsvImport = useCallback(() => {
    if (!permissions?.canCreateLocators) return;
    setCsvImportOpen(true);
    void ensureRackLoaded('TODOS');
  }, [permissions?.canCreateLocators, ensureRackLoaded]);

  const handleCreateLocator = async (input: CreateLocatorInput) => {
    const created = await warehouseRepository.createLocator(input);
    const createdRack = extractRackLetter(created.ubicacion);
    setLocators((prev) => {
      const withoutEmptyAtSpot = prev.filter(
        (item) =>
          item.id !== created.id &&
          !(item.ubicacion === created.ubicacion && isLocatorEmpty(item))
      );
      return [...withoutEmptyAtSpot, created].sort(compareLocators);
    });
    summaryStaleRef.current = true;
    setSelectedRack((prev) => (prev === 'TODOS' ? 'TODOS' : createdRack));
    setActiveTab('rack');
    setMarbeteRefreshTick((t) => t + 1);
    pushSnackbar(
      'success',
      `SKU ${created.sku} agregado en ${created.ubicacion} (${created.saldoActual} pzs).`
    );
  };

  const handleCreateLocatorRange = async (
    input: CreateLocatorRangeInput
  ): Promise<CreateLocatorRangeResult> => {
    const result = await warehouseRepository.createLocatorRange(input);
    if (result.created.length > 0) {
      setLocators((prev) => {
        const existingIds = new Set(prev.map((l) => l.id));
        const additions = result.created.filter((l) => !existingIds.has(l.id));
        return [...prev, ...additions].sort(compareLocators);
      });
    }
    summaryStaleRef.current = true;
    setSelectedRack(input.rack);
    setRackPresetFilter('todos');
    setActiveTab('rack');
    const skippedCount = result.skippedUbicaciones.length;
    const createdCount = result.created.length;
    pushSnackbar(
      'success',
      skippedCount > 0
        ? `${createdCount} ${createdCount === 1 ? 'localizador creado' : 'localizadores creados'} en Rack ${input.rack} (${skippedCount} omitidos por existir).`
        : `${createdCount} ${createdCount === 1 ? 'localizador creado' : 'localizadores creados'} en Rack ${input.rack}.`
    );
    return result;
  };

  const handleAssignResponsibleRange = async (
    input: AssignResponsibleRangeInput
  ): Promise<AssignResponsibleRangeResult> => {
    const result = await warehouseRepository.assignResponsibleRange(input);
    const updatedMap = new Map(result.updated.map((item) => [item.id, item]));
    if (result.updated.length > 0 || result.created.length > 0) {
      setLocators((prev) => {
        const merged = prev.map((item) => updatedMap.get(item.id) ?? item);
        const existingIds = new Set(merged.map((l) => l.id));
        const additions = result.created.filter((l) => !existingIds.has(l.id));
        return [...merged, ...additions].sort(compareLocators);
      });
    } else if (result.updatedCount + result.createdCount > 0) {
      await ensureRackLoaded(input.rack, true);
    }

    summaryStaleRef.current = true;
    setSelectedRack(input.rack);
    setRackPresetFilter('todos');
    setActiveTab('rack');
    const parts: string[] = [];
    if (result.updatedCount > 0) parts.push(`${result.updatedCount} actualizados`);
    if (result.createdCount > 0) parts.push(`${result.createdCount} creados`);
    pushSnackbar(
      'success',
      parts.length > 0
        ? `Responsable "${input.responsableFijo}" asignado en Rack ${input.rack} (${parts.join(' · ')}).`
        : `Responsable actualizado en Rack ${input.rack}.`
    );
    return result;
  };

  const handleAssignSkuRange = async (
    input: AssignSkuRangeInput
  ): Promise<AssignSkuRangeResult> => {
    const result = await warehouseRepository.assignSkuRange(input);
    const updatedMap = new Map(result.updated.map((item) => [item.id, item]));
    if (result.updated.length > 0 || result.created.length > 0) {
      setLocators((prev) => {
        const merged = prev.map((item) => updatedMap.get(item.id) ?? item);
        const existingIds = new Set(merged.map((l) => l.id));
        const additions = result.created.filter((l) => !existingIds.has(l.id));
        return [...merged, ...additions].sort(compareLocators);
      });
    } else if (result.updatedCount + result.createdCount > 0) {
      await ensureRackLoaded(input.rack, true);
    }

    summaryStaleRef.current = true;
    setSelectedRack(input.rack);
    setRackPresetFilter('todos');
    setActiveTab('rack');
    const totalAffected = result.updatedCount + result.createdCount;
    const skippedCount = result.skippedUbicaciones.length;
    pushSnackbar(
      'success',
      skippedCount > 0
        ? `SKU ${input.sku} asignado a ${totalAffected} ubicaciones en Rack ${input.rack} (${skippedCount} omitidas).`
        : `SKU ${input.sku} asignado a ${totalAffected} ubicaciones en Rack ${input.rack}.`
    );
    return result;
  };

  const handleDeleteLocatorRange = async (
    input: DeleteLocatorRangeInput
  ): Promise<DeleteLocatorRangeResult> => {
    const result = await warehouseRepository.deleteLocatorRange(input);
    const deletedIdSet = new Set(result.deletedIds);
    const deletedUbSet = new Set(
      result.deletedUbicaciones.length > 0
        ? result.deletedUbicaciones
        : buildUbicacionRange(input.rack, input.startBay, input.endBay)
    );

    if (deletedIdSet.size > 0) {
      setLocators((prev) => prev.filter((item) => !deletedIdSet.has(item.id)));
      setEditingLocator((prev) => (prev && deletedIdSet.has(prev.id) ? null : prev));
      setQrLocator((prev) => (prev && deletedIdSet.has(prev.id) ? null : prev));
    } else if (result.deletedCount > 0) {
      setLocators((prev) => prev.filter((item) => !deletedUbSet.has(item.ubicacion)));
      setEditingLocator((prev) => (prev && deletedUbSet.has(prev.ubicacion) ? null : prev));
      setQrLocator((prev) => (prev && deletedUbSet.has(prev.ubicacion) ? null : prev));
    }

    summaryStaleRef.current = true;
    setSelectedRack(input.rack);
    setActiveTab('rack');
    pushSnackbar(
      'success',
      `${result.deletedCount} ${
        result.deletedCount === 1 ? 'localizador eliminado' : 'localizadores eliminados'
      } en Rack ${input.rack}.`
    );
    return result;
  };

  const handleBulkImportLocators = async (items: CreateLocatorInput[]): Promise<number> => {
    try {
      const bulkCreated = await warehouseRepository.createLocatorsBulk(items);
      if (bulkCreated.length > 0) {
        setLocators((prev) => [...prev, ...bulkCreated].sort(compareLocators));
        summaryStaleRef.current = true;
        pushSnackbar(
          'success',
          `${bulkCreated.length} localizador${bulkCreated.length === 1 ? '' : 'es'} importado${bulkCreated.length === 1 ? '' : 's'} de forma atómica.`
        );
      }
      return bulkCreated.length;
    } catch (bulkErr) {
      const msg = bulkErr instanceof Error ? bulkErr.message : String(bulkErr);
      const missingRpc =
        msg.includes('Could not find the function') ||
        msg.includes('PGRST202') ||
        msg.includes('Falta ejecutar el código SQL');
      if (!missingRpc) {
        pushSnackbar('error', `Importación cancelada sin cambios parciales: ${msg}`);
        return 0;
      }
    }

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
      setLocators((prev) => [...prev, ...createdList].sort(compareLocators));
      summaryStaleRef.current = true;
      pushSnackbar(
        'success',
        `${createdList.length} localizador${createdList.length === 1 ? '' : 'es'} importado${createdList.length === 1 ? '' : 's'}.`
      );
    }

    if (failedCount > 0) {
      pushSnackbar(
        'error',
        firstError
          ? `${failedCount} fila(s) no se pudieron crear: ${firstError}`
          : `${failedCount} fila(s) no se pudieron crear.`
      );
    }

    return createdList.length;
  };

  const handleUpdateLocator = async (input: UpdateLocatorInput) => {
    const updated = await warehouseRepository.updateLocator(input);
    setLocators((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)).sort(compareLocators)
    );
    summaryStaleRef.current = true;
    setMarbeteRefreshTick((t) => t + 1);
    pushSnackbar('success', `${updated.ubicacion} (${updated.sku}) actualizado.`);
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
      const remainingList = locatorsRef.current.filter((item) => item.id !== target.id);
      const remainingSiblings = remainingList.filter((item) => item.ubicacion === target.ubicacion);
      setLocators(remainingList);
      summaryStaleRef.current = true;
      setEditingLocator((prev) => (prev?.id === target.id ? null : prev));
      setQrLocator((prev) => (prev?.id === target.id ? null : prev));

      if (activeMarbeteId === target.id || activeMarbeteId === target.ubicacion) {
        if (remainingSiblings.length > 0) {
          const nextSibling = remainingSiblings[0];
          setActiveMarbeteId(nextSibling.id);
          setMarbeteDirtyState({ hasUnsavedDiscount: false, hasUnsavedAdjustment: false });
          window.history.replaceState({}, '', buildLocatorAppHref(nextSibling.id));
          setMarbeteRefreshTick((t) => t + 1);
        } else {
          setActiveMarbeteId(null);
          setShowLoginForMarbete(false);
          setMarbeteDirtyState({ hasUnsavedDiscount: false, hasUnsavedAdjustment: false });
          setActiveTab(permissions.canViewRack ? 'rack' : 'escanear');
          if (window.location.search || window.location.pathname !== getAppBasePath()) {
            window.history.replaceState({}, '', getAppBasePath());
          }
        }
      }
      setLocatorPendingDelete(null);
      pushSnackbar(
        'success',
        remainingSiblings.length > 0
          ? `${target.sku} eliminado de ${target.ubicacion}.`
          : `${target.ubicacion} borrado. Ubicación libre.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo borrar.';
      setDeleteLocatorError(msg);
      pushSnackbar('error', msg);
    } finally {
      setDeletingLocator(false);
    }
  };

  const handleRefreshRack = async () => {
    await ensureRackLoaded(selectedRack, true);
    const scoped =
      selectedRack === 'TODOS'
        ? locatorsRef.current
        : locatorsRef.current.filter((l) => extractRackLetter(l.ubicacion) === selectedRack);
    const uniqueLocs = new Set(scoped.map((l) => l.ubicacion)).size;
    pushSnackbar(
      'info',
      selectedRack === 'TODOS'
        ? `Racks A–L actualizados (${uniqueLocs} ubicaciones · ${scoped.length} SKUs).`
        : `Rack ${selectedRack} actualizado (${uniqueLocs} ubicaciones · ${scoped.length} SKUs).`
    );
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
      pushSnackbar('error', err instanceof Error ? err.message : 'No se pudo actualizar el usuario.');
      throw err;
    }
  };

  const handleAdminUpdateUser = async (targetUid: string, input: AdminUpdateUserInput) => {
    try {
      const updated = await warehouseRepository.adminUpdateUser(targetUid, input);
      setTeamUsers((prev) =>
        prev
          .map((u) => (u.uid === updated.uid ? updated : u))
          .sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'))
      );
      if (userProfile && updated.uid === userProfile.uid) {
        setUserProfile(updated);
        userProfileRef.current = updated;
      }
      const changedPass = Boolean(input.password && input.password.length > 0);
      pushSnackbar(
        'success',
        changedPass
          ? `Datos y contraseña de @${updated.username} actualizados.`
          : `Datos de @${updated.username} actualizados.`
      );
    } catch (err) {
      pushSnackbar(
        'error',
        err instanceof Error ? err.message : 'No se pudieron actualizar los datos del usuario.'
      );
      throw err;
    }
  };

  const handleOpenMarbete = (locator: Locator) => {
    setRelocatedSeedLocator(locator);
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

  const seedMarbeteLocator = useMemo(() => {
    if (!activeMarbeteId) return null;
    if (
      relocatedSeedLocator &&
      (relocatedSeedLocator.id === activeMarbeteId ||
        relocatedSeedLocator.ubicacion === activeMarbeteId)
    ) {
      return relocatedSeedLocator;
    }
    return activeMarbeteLocator;
  }, [activeMarbeteId, relocatedSeedLocator, activeMarbeteLocator]);

  const applyMarbeteNavigation = useCallback(
    (targetId: string) => {
      setMarbeteDirtyState({ hasUnsavedDiscount: false, hasUnsavedAdjustment: false });
      setFormOpen(false);
      setCsvImportOpen(false);
      setSwitchModalState(null);
      if (!targetId) {
        setRelocatedSeedLocator(null);
        setActiveMarbeteId(null);
        setShowLoginForMarbete(false);
        setActiveTab(permissions?.canViewRack ? 'rack' : 'escanear');
        if (window.location.search || window.location.pathname !== getAppBasePath()) {
          window.history.replaceState({}, '', getAppBasePath());
        }
        return;
      }
      setRelocatedSeedLocator((prev) =>
        prev && (prev.id === targetId || prev.ubicacion === targetId) ? prev : null
      );
      setActiveMarbeteId(targetId);
      setShowLoginForMarbete(false);
      window.history.pushState({}, '', buildLocatorAppHref(targetId));
    },
    [permissions?.canViewRack]
  );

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
          pushSnackbar('info', `Ya estás viendo ${currentLabel}.`);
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

  const handleSelectSiblingLocator = useCallback(
    (target: Locator) => {
      if (marbeteDirtyState.hasUnsavedDiscount || marbeteDirtyState.hasUnsavedAdjustment) {
        const currentLabel = activeMarbeteLocator?.ubicacion ?? activeMarbeteId ?? '';
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([40, 40, 40]);
        }
        setSwitchModalState({
          mode: 'blocked',
          currentLabel,
          targetId: target.id,
          targetLabel: `${target.ubicacion} · ${target.sku}`,
          reason: marbeteDirtyState.hasUnsavedDiscount ? 'descuento' : 'ajuste',
        });
        return;
      }
      applyMarbeteNavigation(target.id);
    },
    [marbeteDirtyState, activeMarbeteLocator, activeMarbeteId, applyMarbeteNavigation]
  );

  const handleCloseMarbete = () => {
    const backTargetLabel = permissions?.canViewRack ? 'Racks' : 'Escáner';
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
        targetLabel: backTargetLabel,
        reason: marbeteDirtyState.hasUnsavedDiscount ? 'descuento' : 'ajuste',
      });
      return;
    }

    setRelocatedSeedLocator(null);
    setActiveMarbeteId(null);
    setShowLoginForMarbete(false);
    setMarbeteDirtyState({ hasUnsavedDiscount: false, hasUnsavedAdjustment: false });
    setActiveTab(permissions?.canViewRack ? 'rack' : 'escanear');
    if (window.location.search || window.location.pathname !== getAppBasePath()) {
      window.history.replaceState({}, '', getAppBasePath());
    }
  };

  const handleOpenRackFromNotification = useCallback(
    (rack: RackLetter) => {
      if (!permissions?.canViewRack) return;

      if (activeMarbeteId) {
        if (marbeteDirtyState.hasUnsavedDiscount || marbeteDirtyState.hasUnsavedAdjustment) {
          const currentLabel = activeMarbeteLocator?.ubicacion ?? activeMarbeteId;
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([40, 40, 40]);
          }
          setSwitchModalState({
            mode: 'blocked',
            currentLabel,
            targetId: '',
            targetLabel: `Rack ${rack}`,
            reason: marbeteDirtyState.hasUnsavedDiscount ? 'descuento' : 'ajuste',
          });
          return;
        }
        setSelectedRack(rack);
        setRackPresetFilter('todos');
        applyMarbeteNavigation('');
        return;
      }

      setFormOpen(false);
      setCsvImportOpen(false);
      setRangeModalOpen(false);
      setSelectedRack(rack);
      setRackPresetFilter('todos');
      setActiveTab('rack');
    },
    [
      permissions?.canViewRack,
      activeMarbeteId,
      activeMarbeteLocator,
      marbeteDirtyState,
      applyMarbeteNavigation,
    ]
  );

  const handleTabChange = (tab: ActiveTab) => {
    if (tab === 'rack') {
      setRackPresetFilter('todos');
    }
    setActiveTab(tab);
  };

  const handleMarbeteLocatorUpdated = useCallback((updated: Locator) => {
    summaryStaleRef.current = true;
    setLocators((prev) => {
      const exists = prev.some((l) => l.id === updated.id);
      const rackLoaded =
        allRacksLoadedRef.current || loadedRacksRef.current.has(updated.rack);
      if (!exists && !rackLoaded) return prev;
      const next = exists
        ? prev.map((l) => (l.id === updated.id ? updated : l))
        : [...prev, updated];
      return next.sort(compareLocators);
    });
  }, []);

  const handleRelocateProduct = useCallback(
    async (input: RelocateProductInput) => {
      const result = await warehouseRepository.relocateProduct(input);
      summaryStaleRef.current = true;

      const updatedItems = [result.movedLocator, ...result.swappedLocators];
      const updatedMap = new Map(updatedItems.map((item) => [item.id, item]));
      const movedIsOccupied = !isLocatorEmpty(result.movedLocator);
      setLocators((prev) => {
        if (prev.length === 0) return prev;
        const next = prev
          .filter((item) => {
            if (result.movedLocator.id !== input.sourceId && item.id === input.sourceId) {
              return false;
            }
            if (
              result.mode === 'move' &&
              movedIsOccupied &&
              item.id !== result.movedLocator.id &&
              item.ubicacion === result.destUbicacion &&
              isLocatorEmpty(item)
            ) {
              return false;
            }
            return true;
          })
          .map((item) => updatedMap.get(item.id) ?? item);
        for (const item of updatedItems) {
          const rackLoaded =
            allRacksLoadedRef.current || loadedRacksRef.current.has(item.rack);
          if (rackLoaded && !next.some((existing) => existing.id === item.id)) {
            next.push(item);
          }
        }
        return next.sort(compareLocators);
      });

      const racksToRefresh = new Set<RackLetter>();
      racksToRefresh.add(result.movedLocator.rack);
      if (result.originUbicacion) {
        racksToRefresh.add(extractRackLetter(result.originUbicacion));
      }
      for (const swapped of result.swappedLocators) {
        racksToRefresh.add(swapped.rack);
      }
      for (const rackLetter of racksToRefresh) {
        if (allRacksLoadedRef.current || loadedRacksRef.current.has(rackLetter)) {
          void ensureRackLoaded(rackLetter, true, true);
        }
      }

      const nextTargetId = result.movedLocator.id || result.movedLocator.ubicacion;
      setRelocatedSeedLocator(result.movedLocator);
      setActiveMarbeteId(nextTargetId);
      setMarbeteDirtyState({ hasUnsavedDiscount: false, hasUnsavedAdjustment: false });
      window.history.replaceState({}, '', buildLocatorAppHref(nextTargetId));
      setMarbeteRefreshTick((t) => t + 1);

      if (result.mode === 'swap') {
        pushSnackbar(
          'success',
          `Intercambio completado: ${result.originUbicacion} ↔ ${result.destUbicacion}.`
        );
      } else if (result.alertTriggered) {
        pushSnackbar(
          'info',
          notificationsSqlMissing
            ? `Producto movido a ${result.destUbicacion}. El movimiento quedó registrado, pero falta ejecutar sql/activity_and_notifications.sql en Supabase para entregar la alerta a los usuarios designados.`
            : `Producto movido a ${result.destUbicacion}. La alerta obligatoria se envió a la bandeja de notificaciones del responsable y usuarios especiales.`
        );
      } else {
        pushSnackbar(
          'success',
          `${result.movedLocator.sku} movido de ${result.originUbicacion} a ${result.destUbicacion}.`
        );
      }
      void fetchRecentEventsData(true);
    },
    [ensureRackLoaded, pushSnackbar, notificationsSqlMissing, fetchRecentEventsData]
  );

  const handleAcknowledgeBlockingAlert = useCallback(
    (eventId: string, openUbicacion?: string) => {
      const currentUser = userProfileRef.current;
      if (currentUser) {
        markRelocateAlertAcknowledged(currentUser.uid, eventId);
        void warehouseRepository.acknowledgeRelocateAlert(eventId).catch(() => undefined);
      }
      setBlockingAlerts((prev) => prev.filter((item) => item.id !== eventId));
      setNotifications((prev) =>
        prev.map((item) =>
          item.id === eventId
            ? { ...item, isRead: true, isAcknowledged: true }
            : item
        )
      );
      if (openUbicacion) {
        handleScanLocatorRef(openUbicacion);
      }
    },
    [handleScanLocatorRef]
  );

  if (!authReady) {
    return (
      <div className="relative isolate min-h-screen warehouse-mesh p-4 sm:p-8" aria-busy="true" aria-label="Cargando aplicación">
        <AmbientWarehouseBackdrop emphasis="workspace" />
        <div className="relative z-10 max-w-6xl mx-auto space-y-6">
          <div className="h-14 rounded-2xl glass-surface border border-white/70 px-6 flex items-center justify-between">
            <div className="h-5 w-44 rounded-md skeleton-shimmer" />
            <div className="h-8 w-24 rounded-xl skeleton-shimmer" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 glass-panel rounded-3xl overflow-hidden">
              <div className="glass-hero-dark p-6 flex justify-between items-end">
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
            <div className="lg:col-span-5 glass-panel rounded-3xl p-6 space-y-4">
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

  const hasBlockingOverlay = Boolean(
    formOpen ||
      rangeModalOpen ||
      csvImportOpen ||
      skuCatalogOpen ||
      qrLocator ||
      batchQrLocators ||
      locatorPendingDelete ||
      relocatingLocator ||
      blockingAlerts.length > 0 ||
      switchModalState
  );

  if (activeMarbeteId && (!showLoginForMarbete || userProfile)) {
    return (
      <>
        <div className={qrLocator ? 'print:hidden' : undefined}>
          <MarbeteDigitalView
            key={`${activeMarbeteId}-${userProfile?.uid ?? 'guest'}-${marbeteRefreshTick}`}
            locatorId={activeMarbeteId}
            initialLocator={seedMarbeteLocator}
            currentUser={userProfile}
            permissions={permissions}
            backLabel={permissions?.canViewRack ? 'Racks' : 'Escáner'}
            onBackToWorkspace={userProfile ? handleCloseMarbete : undefined}
            onRequestLogin={() => {
              setAuthError(null);
              setShowLoginForMarbete(true);
            }}
            onOpenScanner={userProfile ? () => setScannerOpen((v) => !v) : undefined}
            scannerArmed={scannerOpen}
            hideScannerButton={isApkMode}
            isApkMode={isApkMode}
            onEditLocator={permissions?.canEditLocators ? handleOpenEdit : undefined}
            onDuplicateLocator={permissions?.canCreateLocators ? handleDuplicateLocator : undefined}
            onAddSkuAtLocation={
              permissions?.canCreateLocators ? handleOpenAddSkuAtLocation : undefined
            }
            onSelectSiblingLocator={handleSelectSiblingLocator}
            onRelocateLocator={userProfile ? (loc) => setRelocatingLocator(loc) : undefined}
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
            defaultRack={selectedRack === 'TODOS' ? 'A' : selectedRack}
            presetUbicacion={presetFormUbicacion}
            presetResponsable={presetFormResponsable}
            existingLocators={locators}
            teamNames={teamNames}
            canCreateLocators={permissions?.canCreateLocators ?? false}
            onRackSelected={(r) => void ensureRackLoaded(r)}
            onClose={() => {
              setFormOpen(false);
              setTemplateLocator(null);
              setPresetFormUbicacion(null);
              setPresetFormResponsable(null);
            }}
            onOpenRangeModal={permissions?.canCreateLocators ? handleOpenRangeModal : undefined}
            onCreate={handleCreateLocator}
            onUpdate={handleUpdateLocator}
          />
        )}

        <QrScannerSheet
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onDetected={handleScanLocatorRef}
          onNotify={pushSnackbar}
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

        {userProfile && (
          <RelocateProductModal
            locator={relocatingLocator}
            currentUser={userProfile}
            onClose={() => setRelocatingLocator(null)}
            onCheckDestination={(dest) => warehouseRepository.checkRelocateDestination(dest)}
            onConfirmRelocate={handleRelocateProduct}
          />
        )}

        <SnackbarHost messages={snackbars} onDismiss={dismissSnackbar} />

        {userProfile && (
          <ActivityNotificationHost
            items={activityToasts}
            onDismiss={dismissActivityToast}
            onOpenLocation={handleScanLocatorRef}
            onOpenRack={permissions?.canViewRack ? handleOpenRackFromNotification : undefined}
          />
        )}

        {userProfile && (
          <BlockingRelocationAlertModal
            alerts={blockingAlerts}
            onAcknowledge={handleAcknowledgeBlockingAlert}
          />
        )}
      </>
    );
  }

  if (!userProfile || !permissions) {
    return (
      <AuthScreen
        onLogin={handleLogin}
        error={authError}
        isApkMode={isApkMode}
        onFetchPickers={() => warehouseRepository.fetchPickerLoginOptions()}
        onBackToMarbete={
          activeMarbeteId
            ? () => {
                setAuthError(null);
                setShowLoginForMarbete(false);
              }
            : undefined
        }
      />
    );
  }

  const navItems: { id: ActiveTab; label: string; icon: typeof LayoutGrid }[] = !permissions.canViewRack
    ? [
        { id: 'escanear', label: 'Escanear', icon: ScanLine },
        { id: 'equipo', label: 'Cuenta', icon: User },
      ]
    : [
        ...(canShowSummary ? [{ id: 'resumen' as const, label: 'Resumen', icon: LayoutGrid }] : []),
        { id: 'rack', label: 'Racks', icon: Boxes },
        ...(permissions.canViewHistory
          ? [{ id: 'historial' as const, label: 'Historial', icon: History }]
          : []),
        { id: 'equipo', label: 'Equipo', icon: Users },
      ];

  const mobileNavGridClass =
    navItems.length === 4
      ? 'grid-cols-4'
      : navItems.length === 3
        ? 'grid-cols-3'
        : 'grid-cols-2';

  const headerRoleText = getRoleLabel(userProfile.role);
  const hideWorkspaceForPrint = Boolean(qrLocator || batchQrLocators);

  return (
    <>
      <div
        className={`relative isolate min-h-screen warehouse-mesh flex flex-col pb-24 md:pb-12 ${
          hideWorkspaceForPrint ? 'print:hidden' : ''
        }`}
      >
        <AmbientWarehouseBackdrop emphasis="workspace" />

        {/* Navbar Escritorio */}
        <header className="hidden md:flex sticky top-0 z-30 glass-surface border-b border-white/70">
          <div className="w-full max-w-7xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
            <button
              type="button"
              onClick={() =>
                setActiveTab(
                  !permissions.canViewRack ? 'escanear' : canShowSummary ? 'resumen' : 'rack'
                )
              }
              className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Marbete Digital Picking
            </button>

            <nav className="flex items-center gap-8 text-sm font-medium text-slate-600">
              {navItems.map((item) => {
                const active = visibleTab === item.id;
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
                        transition={SPRING_TAB}
                        className="absolute left-0 right-0 -bottom-0.5 h-0.5 bg-blue-700 rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              <NotificationsCenterPopover
                notifications={notifications}
                loading={notificationsLoading}
                sqlMissing={notificationsSqlMissing}
                onRefresh={() => {
                  void fetchNotificationsData(false);
                  void refreshPendingAlerts();
                }}
                onMarkAllRead={handleMarkAllNotificationsRead}
                onMarkRead={handleMarkNotificationRead}
                onOpenLocation={handleScanLocatorRef}
                onOpenRack={permissions.canViewRack ? handleOpenRackFromNotification : undefined}
              />

              {!isApkMode && (
                <button
                  type="button"
                  onClick={() => setScannerOpen((v) => !v)}
                  aria-pressed={scannerOpen}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    scannerOpen
                      ? 'bg-emerald-600 hover:bg-emerald-700 ring-2 ring-emerald-300/60'
                      : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  <ScanLine className={`w-4 h-4 ${scannerOpen ? 'animate-pulse' : ''}`} />
                  <span>{scannerOpen ? 'Escáner activo' : 'Escanear QR'}</span>
                </button>
              )}

              <Popover
                ariaLabel="Cuenta de usuario"
                widthClass="w-56"
                trigger={
                  <button
                    type="button"
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white/70 hover:bg-white border border-white/80 text-slate-800 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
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
                      <p className="text-sm font-bold text-slate-900 break-words">
                        {userProfile.displayName}
                      </p>
                      <p className="text-xs text-blue-700 font-semibold">{headerRoleText}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        void handleSignOut();
                      }}
                      className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Cerrar sesión</span>
                    </button>
                  </div>
                )}
              </Popover>
            </div>
          </div>
        </header>

        {/* Encabezado Móvil con vidrio en capas */}
        <header className="md:hidden sticky top-0 z-30 glass-surface border-b border-white/70 px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="text-sm sm:text-base font-display font-bold tracking-tight text-slate-900 block leading-tight">
              Marbete Digital Picking
            </span>
            <div className="flex flex-wrap items-center gap-x-1.5 text-xs font-semibold text-blue-700 leading-snug mt-0.5">
              <span>{headerRoleText}</span>
              <span aria-hidden="true">·</span>
              <span className="break-all">@{userProfile.username}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationsCenterPopover
              notifications={notifications}
              loading={notificationsLoading}
              sqlMissing={notificationsSqlMissing}
              onRefresh={() => {
                void fetchNotificationsData(false);
                void refreshPendingAlerts();
              }}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onMarkRead={handleMarkNotificationRead}
              onOpenLocation={handleScanLocatorRef}
              onOpenRack={permissions.canViewRack ? handleOpenRackFromNotification : undefined}
            />

            {!isApkMode && (
              <button
                type="button"
                onClick={() => setScannerOpen((v) => !v)}
                aria-pressed={scannerOpen}
                className={`min-h-[44px] px-3.5 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-sm transition-colors ${
                  scannerOpen
                    ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-900/25 ring-2 ring-emerald-300/60'
                    : 'bg-blue-700 hover:bg-blue-800 shadow-blue-900/20'
                }`}
              >
                <ScanLine className={`w-4 h-4 ${scannerOpen ? 'animate-pulse' : ''}`} />
                <span>{scannerOpen ? 'Activo' : 'Escanear QR'}</span>
              </button>
            )}
          </div>
        </header>

        <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 md:pt-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={visibleTab}
              initial={VIEW_TRANSITION.initial}
              animate={VIEW_TRANSITION.animate}
              exit={VIEW_TRANSITION.exit}
            >
              {visibleTab === 'escanear' && !permissions.canViewRack && (
                <PickerScanHome
                  user={userProfile}
                  hideScannerButton={isApkMode}
                  scannerArmed={scannerOpen}
                  onOpenScanner={() => setScannerOpen((v) => !v)}
                  onSearchProducts={(q) => warehouseRepository.searchProductsForPicker(q)}
                />
              )}

              {visibleTab === 'resumen' && canShowSummary && (
                <BentoSummary
                  locators={locators}
                  summaryData={summaryData}
                  recentEvents={recentEvents}
                  recentEventsLoading={recentEventsLoading}
                  recentEventsSqlMissing={recentEventsSqlMissing}
                  loading={summaryLoading}
                  responsibleOnly={isApkMode}
                  responsibleUserName={userProfile.displayName}
                  hideScannerButton={isApkMode}
                  scannerArmed={scannerOpen}
                  onGoToRack={(preset) => {
                    setRackPresetFilter(preset ?? 'todos');
                    setActiveTab('rack');
                  }}
                  onOpenMarbete={handleOpenMarbete}
                  onOpenLocation={handleScanLocatorRef}
                  onOpenRack={permissions.canViewRack ? handleOpenRackFromNotification : undefined}
                  onOpenScanner={() => setScannerOpen((v) => !v)}
                />
              )}

              {visibleTab === 'rack' && permissions.canViewRack && (
                <RackListView
                  locators={locators}
                  loading={locatorsLoading}
                  permissions={permissions}
                  presetStockFilter={rackPresetFilter}
                  selectedRack={selectedRack}
                  loadedRacks={loadedRacks}
                  allRacksLoaded={allRacksLoaded}
                  rackCountsOverride={rackCountsOverride}
                  totalAllCountOverride={totalAllCountOverride}
                  onSelectedRackChange={setSelectedRack}
                  onRequestAllRacks={() => ensureRackLoaded('TODOS', false, true)}
                  onRefresh={handleRefreshRack}
                  onOpenRangeCreate={
                    permissions.canCreateLocators ? handleOpenRangeModal : undefined
                  }
                  onOpenCsvImport={
                    permissions.canCreateLocators ? handleOpenCsvImport : undefined
                  }
                  onOpenSkuCatalog={
                    permissions.canCreateLocators || permissions.canEditLocators
                      ? () => setSkuCatalogOpen(true)
                      : undefined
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
                            `Archivo CSV descargado (${visible.length} SKUs).`
                          );
                        }
                      : undefined
                  }
                  onOpenMarbete={handleOpenMarbete}
                />
              )}

              {visibleTab === 'historial' && permissions.canViewHistory && (
                <HistoryAuditView
                  locators={locators}
                  allRacksLoaded={allRacksLoaded}
                  onOpenMarbeteById={handleScanLocatorRef}
                  onNotify={pushSnackbar}
                />
              )}

              {visibleTab === 'equipo' && (
                <TeamAndProfileView
                  currentUser={userProfile}
                  permissions={permissions}
                  teamUsers={teamUsers}
                  onCreateUser={handleCreateUser}
                  onUpdateUser={handleUpdateUser}
                  onAdminUpdateUser={
                    userProfile.role === 'admin' ? handleAdminUpdateUser : undefined
                  }
                  onSignOut={handleSignOut}
                  onFetchUsageMetrics={
                    userProfile.role === 'admin'
                      ? () => warehouseRepository.fetchSupabaseUsageMetrics()
                      : undefined
                  }
                  onNotify={pushSnackbar}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* FAB flotante arrastrable de escaneo QR en versión APK */}
        {isApkMode && !hasBlockingOverlay && (
          <FloatingQrFab
            position={qrFabPosition}
            armed={scannerOpen}
            onPositionChange={handleQrFabPositionChange}
            onScan={() => setScannerOpen((v) => !v)}
          />
        )}

        {/* FAB único para crear localizador en Racks A–L (solo Admin y Gerente) */}
        <AnimatePresence>
          {permissions.canCreateLocators && visibleTab === 'rack' && (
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
                setPresetFormUbicacion(null);
                setFormOpen(true);
              }}
              aria-label="Nuevo localizador"
              title="Nuevo localizador"
              className={`fixed bottom-20 ${
                isApkMode ? 'left-4 md:left-8' : 'right-4 md:right-8'
              } md:bottom-8 z-40 w-14 h-14 rounded-2xl bg-blue-700 hover:bg-blue-800 text-white shadow-lg shadow-blue-900/25 flex items-center justify-center cursor-pointer`}
            >
              <Plus className="w-6 h-6" />
            </motion.button>
          )}
        </AnimatePresence>

        {/* Tab Bar inferior móvil */}
        <nav
          aria-label="Navegación principal"
          className={`md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 glass-surface border-t border-white/75 grid items-center ${mobileNavGridClass}`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = visibleTab === item.id;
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
                    transition={SPRING_TAB}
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
        defaultRack={selectedRack === 'TODOS' ? 'A' : selectedRack}
        presetUbicacion={presetFormUbicacion}
        presetResponsable={presetFormResponsable}
        existingLocators={locators}
        teamNames={teamNames}
        canCreateLocators={permissions.canCreateLocators}
        onRackSelected={(r) => void ensureRackLoaded(r)}
        onClose={() => {
          setFormOpen(false);
          setTemplateLocator(null);
          setPresetFormUbicacion(null);
          setPresetFormResponsable(null);
        }}
        onOpenRangeModal={permissions.canCreateLocators ? handleOpenRangeModal : undefined}
        onCreate={handleCreateLocator}
        onUpdate={handleUpdateLocator}
      />

      <RangeLocatorModal
        open={rangeModalOpen}
        defaultRack={rangeDefaultRack}
        defaultMode={rangeDefaultMode}
        canDeleteRange={permissions.canDeleteLocators}
        existingLocators={locators}
        teamNames={teamNames}
        loadingRack={locatorsLoading}
        rackCountsOverride={rackCountsOverride}
        onRackSelected={(r) => void ensureRackLoaded(r)}
        onClose={() => setRangeModalOpen(false)}
        onCreateRange={handleCreateLocatorRange}
        onAssignSkuRange={handleAssignSkuRange}
        onAssignResponsibleRange={handleAssignResponsibleRange}
        onDeleteRange={handleDeleteLocatorRange}
      />

      <CsvImportModal
        open={csvImportOpen}
        existingLocators={locators}
        onClose={() => setCsvImportOpen(false)}
        onImportValid={handleBulkImportLocators}
      />

      <SkuCatalogModal
        open={skuCatalogOpen}
        onClose={() => setSkuCatalogOpen(false)}
        onCatalogUpdated={(summary) => pushSnackbar('success', summary)}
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
        onNotify={pushSnackbar}
      />

      <BatchQrPrintSheet
        open={Boolean(batchQrLocators)}
        locators={batchQrLocators ?? []}
        allLocators={locators}
        defaultRack={selectedRack === 'TODOS' ? 'A' : selectedRack}
        loadingRack={locatorsLoading}
        onRackSelected={(r) => void ensureRackLoaded(r)}
        onClose={() => setBatchQrLocators(null)}
      />

      <QrPreviewSheet
        locator={qrLocator}
        onClose={() => setQrLocator(null)}
        onNotify={(text) => pushSnackbar('info', text)}
      />

      <SnackbarHost messages={snackbars} onDismiss={dismissSnackbar} />

      <ActivityNotificationHost
        items={activityToasts}
        onDismiss={dismissActivityToast}
        onOpenLocation={handleScanLocatorRef}
        onOpenRack={permissions.canViewRack ? handleOpenRackFromNotification : undefined}
      />

      <BlockingRelocationAlertModal
        alerts={blockingAlerts}
        onAcknowledge={handleAcknowledgeBlockingAlert}
      />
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
