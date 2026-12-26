import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Fingerprint, Loader2, Sparkles, WifiOff, X } from 'lucide-react';
import { AppHeader, type ConnectionStatus } from './components/AppHeader';
import { AdjustmentsView } from './components/AdjustmentsView';
import { AuditView } from './components/AuditView';
import { BulkImportView } from './components/BulkImportView';
import { CatalogAdminView } from './components/CatalogAdminView';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { ConfigView } from './components/ConfigView';
import {
  CustomersView,
  type SaveCustomerDirectoryPayload,
  type SaveCustomerDirectoryResult,
} from './components/CustomersView';
import { DashboardView } from './components/DashboardView';
import { ErpGuideChat } from './components/ErpGuideChat';
import {
  ExcelImportModal,
  type BulkImportMetaPayload,
} from './components/ExcelImportModal';
import { FinanceView } from './components/FinanceView';
import { InventoryMovementsView } from './components/InventoryMovementsView';
import {
  InventoryView,
  type BulkUpdateInventoryModelInput,
  type BulkUpdateInventoryModelResult,
} from './components/InventoryView';
import { LoginModal } from './components/LoginModal';
import { PublicCatalogView } from './components/PublicCatalogView';
import {
  PurchasesView,
  type RegisterImportBatchWithPhotosInput,
} from './components/PurchasesView';
import { ReceivablesView } from './components/ReceivablesView';
import { ReportsView } from './components/ReportsView';
import { RestockAdvisorView } from './components/RestockAdvisorView';
import { ReturnsView } from './components/ReturnsView';
import { SalesView } from './components/SalesView';
import { Sidebar } from './components/Sidebar';
import { StatsView } from './components/StatsView';
import { SupplierPriceHistoryView } from './components/SupplierPriceHistoryView';
import { ThemeSelector } from './components/ThemeSelector';
import { WarehouseTransferView } from './components/WarehouseTransferModal';
import { usePushNotifications } from './hooks/usePushNotifications';
import { useThemePreference } from './hooks/useThemePreference';
import { createInitialState } from './data/initialState';
import {
  canAccessConfiguration,
  deleteAuthorizedUser,
  ERPUser,
  getMergedAuthorizedUsers,
  getStoredActiveUser,
  getStoredLastActivityMs,
  isAdminUser,
  isMainAdminEmail,
  isSessionExpired,
  MAIN_ADMIN_EMAIL,
  saveAuthorizedUsersToStorage,
  storeActiveUser,
  touchUserActivity,
  updateAuthorizedUserEmail,
} from './utils/auth';
import {
  dismissBiometricBanner,
  getRegisteredBiometricUser,
  isBiometricAvailable,
  isBiometricBannerDismissed,
  registerDeviceBiometric,
} from './utils/biometricAuth';
import type {
  AppState,
  AuthorizedUserRecord,
  BulkImportRecord,
  CapitalInjectionRecord,
  CommissionWithdrawalRecord,
  GeneralConfig,
  LoanRepaymentRecord,
  OperatingExpenseRecord,
  PartnerName,
  PaymentMethod,
  PlayerComboSettings,
  PurchaseBatchRecord,
  ReturnExchangeRecord,
  SaleRecord,
  SensitiveAuditActionType,
  SensitiveAuditEntry,
  SubModuleId,
  TabId,
} from './types/erp';
import {
  getGuideBubbleEnabled,
  setGuideBubbleEnabled,
} from './utils/erpGuideAssistant';
import {
  appendSensitiveAuditLog,
  createSensitiveAuditEntry,
} from './utils/sensitiveAuditLog';
import {
  normalizePlayerComboSettings,
  readLocalPlayerComboBackup,
  saveLocalPlayerComboBackup,
  subscribePlayerComboSettings,
  writePlayerComboSettings,
} from './utils/playerComboPricing';
import { fetchVenezuelaExchangeRates } from './utils/exchangeRatesApi';
import {
  adjustInventoryPhysicalCount,
  applyAuditAdjustments,
  attachPurchaseBatchCalendarMetadata,
  attachSaleCalendarMetadata,
  closeAuditSession,
  collectReceivable,
  convertCashSaleToReceivable,
  DEFAULT_GENERAL_CONFIG,
  getActiveOperationalAlerts,
  normalizeGeneralConfig,
  normalizeVersionDisplay,
  performInventoryUncross,
  prepareCustomerProfileUpdate,
  processReturnOrExchange,
  receiveImportBatch,
  reconcileCashOnHand,
  recoverStartupErpState,
  registerCapitalInjection,
  registerImportBatch,
  registerManualInventoryAdjustment,
  registerMultiItemSale,
  registerOperatingExpense,
  reinvestPartnerDividends,
  revertReceivablePayment,
  round2,
  saveAuditProgress,
  startNewAuditSession,
  syncUnassignedCashToGrowthFund,
  updateExchangeRates,
  upsertCustomerProfile,
  voidSaleTransaction,
  withdrawPartnerDividends,
} from './utils/finance';
import {
  clearCachedCalendarAccessToken,
  hasValidCalendarAccessToken,
  initGoogleCalendarAuth,
  isGoogleCalendarLinked,
  isPreviewOrSandboxOrigin,
  signInWithGoogleCalendar,
  signOutGoogleCalendar,
  trySilentGoogleCalendarRefresh,
  type GoogleCalendarAuthState,
} from './utils/googleCalendar';
import type {
  ActionResult,
  AdjustInventoryCountInput,
  ApplyAuditAdjustmentsInput,
  ConvertSaleToReceivableInput,
  OperationalAlert,
  ProcessReturnExchangeInput,
  ReceiveImportBatchInput,
  ReconcileCashInput,
  RegisterCapitalInjectionInput,
  RegisterImportBatchInput,
  RegisterLoanRepaymentInput,
  RegisterMultiSaleInput,
  RegisterOperatingExpenseInput,
  UpsertCustomerInput,
  VoidSaleInput,
  WithdrawSellerCommissionInput,
} from './utils/finance';
import {
  markAllAlertsSeenIds,
  toggleAlertSeenId,
} from './utils/notifications';
import {
  buildPublicCatalogSnapshot,
  commitCommissionWithdrawalToFirebase,
  commitImportBatchReceptionToFirebase,
  commitLoanRepaymentToFirebase,
  createWarehouseInFirebase,
  deleteSingleAuthorizedUserFromFirebase,
  executeMultiItemWarehouseTransferInFirebase,
  executeWarehouseStockMovementInFirebase,
  formatFirebaseError,
  normalizePublicCatalogToAppState,
  purgeAllDataInFirebase,
  readLocalGeneralConfigBackup,
  readLocalPublicCatalogBackup,
  readLocalStorageRecoveryCandidates,
  resetBaselineStateInFirebase,
  resetErpStateInFirebase,
  saveLocalGeneralConfigBackup,
  saveLocalStateBackup,
  saveSingleAuthorizedUserToFirebase,
  saveSingleCustomerProfileToFirebase,
  seedInitialWarehousesInFirebase,
  subscribeErpState,
  subscribeGeneralConfig,
  subscribePublicCatalog,
  transactErpState,
  updateErpState,
  updateWarehouseInFirebase,
  writeErpState,
  writeExchangeRatesOnly,
  writeGeneralConfig,
  writePublicCatalogSnapshot,
} from './utils/firebaseRealtime';
import {
  getBreadcrumbParts,
  SUBMODULE_ROUTES,
  tabToDefaultSubModule,
} from './utils/navigation';
import {
  applyCatalogPhotoMutation,
  canonicalizeCatalogKey,
  getModelIdentityKey,
  isPublicCatalogModeFromLocation,
  normalizarUrlImagen,
  parseCatalogImageList,
  propagateModelPhotosAfterBatchMutation,
  sanitizeFirebaseCatalogKey,
} from './utils/publicCatalog';

export interface RateSyncInfo {
  status: 'idle' | 'loading' | 'synced' | 'error';
  message?: string;
}

export default function App() {
  const [isPublicCatalogRoute, setIsPublicCatalogRoute] = useState<boolean>(() =>
    isPublicCatalogModeFromLocation(),
  );
  const [state, setState] = useState<AppState>(() => {
    if (isPublicCatalogModeFromLocation()) {
      return (
        readLocalPublicCatalogBackup() ?? normalizePublicCatalogToAppState(null)
      );
    }
    const { state: initialRecovered } = recoverStartupErpState(
      createInitialState(),
      readLocalStorageRecoveryCandidates(),
    );
    return initialRecovered;
  });
  const latestStateRef = useRef<AppState>(state);
  latestStateRef.current = state;
  const [generalConfig, setGeneralConfig] = useState<GeneralConfig>(() =>
    isPublicCatalogModeFromLocation()
      ? DEFAULT_GENERAL_CONFIG
      : readLocalGeneralConfigBackup(),
  );
  const [playerComboSettings, setPlayerComboSettings] =
    useState<PlayerComboSettings>(() => readLocalPlayerComboBackup());
  const [isHydratingDb, setIsHydratingDb] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [activeSubModule, setActiveSubModule] = useState<SubModuleId>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    try {
      const viewParam = new URLSearchParams(window.location.search).get('view');
      if (viewParam && viewParam in SUBMODULE_ROUTES) {
        return viewParam as SubModuleId;
      }
    } catch {
      // Ignore malformed URL query
    }
    return 'dashboard';
  });
  const activeTab: TabId = SUBMODULE_ROUTES[activeSubModule].tab;
  const breadcrumb = getBreadcrumbParts(activeSubModule);
  const [preselectedReturnSaleId, setPreselectedReturnSaleId] = useState<string | null>(null);
  const [movementsPresetCategory, setMovementsPresetCategory] = useState<'traslado' | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [rateSync, setRateSync] = useState<RateSyncInfo>({ status: 'idle' });
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [isCatalogPreview, setIsCatalogPreview] = useState(false);
  const [calendarAuth, setCalendarAuth] = useState<GoogleCalendarAuthState>({
    isConnected: false,
    needsAuth: true,
    isConnecting: false,
  });
  const [currentUser, setCurrentUser] = useState<ERPUser | null>(() => getStoredActiveUser());
  const [loginToast, setLoginToast] = useState<string | null>(null);
  const [restrictedToast, setRestrictedToast] = useState<string | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(null);
  const [showBiometricBanner, setShowBiometricBanner] = useState(false);
  const [isActivatingBiometricBanner, setIsActivatingBiometricBanner] = useState(false);
  const [biometricBannerError, setBiometricBannerError] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isPoorNetwork, setIsPoorNetwork] = useState<boolean>(() => {
    if (typeof navigator === 'undefined') return false;
    const conn = (
      navigator as unknown as {
        connection?: { effectiveType?: string; downlink?: number };
      }
    ).connection;
    if (!conn) return false;
    return (
      conn.effectiveType === '2g' ||
      conn.effectiveType === 'slow-2g' ||
      (typeof conn.downlink === 'number' &&
        conn.downlink > 0 &&
        conn.downlink < 0.5)
    );
  });
  const { themePreference, resolvedTheme, setThemePreference } =
    useThemePreference({ forceSystemTheme: isPublicCatalogRoute });
  const [guideBubbleEnabled, setGuideBubbleEnabledState] = useState<boolean>(() =>
    getGuideBubbleEnabled(),
  );
  const handleToggleGuideBubble = useCallback((next: boolean) => {
    setGuideBubbleEnabledState(next);
    setGuideBubbleEnabled(next);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    type NetworkInfoLike = {
      effectiveType?: string;
      downlink?: number;
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    };

    const navConn = (
      navigator as unknown as { connection?: NetworkInfoLike }
    ).connection;

    const evaluateNetworkState = () => {
      setIsBrowserOnline(
        typeof navigator !== 'undefined' ? navigator.onLine : true,
      );
      if (!navConn) {
        setIsPoorNetwork(false);
        return;
      }
      const poor =
        navConn.effectiveType === '2g' ||
        navConn.effectiveType === 'slow-2g' ||
        (typeof navConn.downlink === 'number' &&
          navConn.downlink > 0 &&
          navConn.downlink < 0.5);
      setIsPoorNetwork(poor);
    };

    const handleOnline = () => evaluateNetworkState();
    const handleOffline = () => setIsBrowserOnline(false);

    evaluateNetworkState();
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    navConn?.addEventListener?.('change', evaluateNetworkState);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      navConn?.removeEventListener?.('change', evaluateNetworkState);
    };
  }, []);

  const isSynced = dbError === null && !isHydratingDb;
  const connectionStatus: ConnectionStatus = !isBrowserOnline
    ? 'offline'
    : !isSynced || isPoorNetwork
      ? 'poor'
      : 'online';

  useEffect(() => {
    document.title =
      isPublicCatalogRoute || isCatalogPreview
        ? 'Catálogo X4SPORT'
        : 'X4SPORT ERP';
  }, [isPublicCatalogRoute, isCatalogPreview]);

  useEffect(() => {
    if (!loginToast) return;
    const timer = setTimeout(() => {
      setLoginToast(null);
    }, 3500);
    return () => clearTimeout(timer);
  }, [loginToast]);

  useEffect(() => {
    if (!restrictedToast) return;
    const timer = setTimeout(() => {
      setRestrictedToast(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [restrictedToast]);

  useEffect(() => {
    if (!currentUser) return;

    let lastThrottledWriteMs = getStoredLastActivityMs() ?? Date.now();

    const expireSessionIfIdle = (nowMs = Date.now()): boolean => {
      const lastActivityMs = getStoredLastActivityMs();
      if (isSessionExpired(lastActivityMs, nowMs)) {
        storeActiveUser(null);
        setCurrentUser(null);
        setIsChangePasswordOpen(false);
        setActiveSubModule('dashboard');
        setSessionExpiredNotice(
          'Tu sesión se cerró automáticamente por superar 24 horas de inactividad. Inicia sesión nuevamente.',
        );
        return true;
      }
      return false;
    };

    if (expireSessionIfIdle(Date.now())) {
      return;
    }

    const handleUserInteraction = () => {
      const nowMs = Date.now();
      // Verificar expiración de 24h ANTES de actualizar el timestamp de actividad
      if (expireSessionIfIdle(nowMs)) return;
      if (nowMs - lastThrottledWriteMs < 60_000) return;
      lastThrottledWriteMs = nowMs;
      touchUserActivity(nowMs);
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        expireSessionIfIdle(Date.now());
      }
    };

    const intervalId = window.setInterval(() => {
      expireSessionIfIdle(Date.now());
    }, 60_000);

    window.addEventListener('pointerdown', handleUserInteraction, { passive: true });
    window.addEventListener('keydown', handleUserInteraction);
    window.addEventListener('touchstart', handleUserInteraction, { passive: true });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('pointerdown', handleUserInteraction);
      window.removeEventListener('keydown', handleUserInteraction);
      window.removeEventListener('touchstart', handleUserInteraction);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [currentUser]);

  const handleLoginSuccess = useCallback(
    (user: ERPUser, method?: 'password' | 'otp' | 'biometric') => {
      storeActiveUser(user);
      setCurrentUser(user);
      setSessionExpiredNotice(null);
      setBiometricBannerError(null);
      setLoginToast(`¡Bienvenido, ${user.name}!`);

      if (
        method === 'password' &&
        !getRegisteredBiometricUser() &&
        !isBiometricBannerDismissed()
      ) {
        void isBiometricAvailable().then((available) => {
          if (available && !getRegisteredBiometricUser()) {
            setShowBiometricBanner(true);
          }
        });
      } else {
        setShowBiometricBanner(false);
      }
    },
    [],
  );

  const handleLogout = useCallback(() => {
    storeActiveUser(null);
    setCurrentUser(null);
    setIsChangePasswordOpen(false);
    setSessionExpiredNotice(null);
    setShowBiometricBanner(false);
    setBiometricBannerError(null);
    setActiveSubModule('dashboard');
  }, []);

  const appendAuditToLogs = useCallback(
    (
      existingLogs: SensitiveAuditEntry[] | undefined,
      params: {
        actionType: SensitiveAuditActionType;
        summary: string;
        details: string;
        amountUsd?: number;
        actorName?: string;
        actorRole?: 'admin' | 'partner' | 'system';
      },
    ): SensitiveAuditEntry[] => {
      const actorName =
        params.actorName?.trim() || currentUser?.name?.trim() || 'Jesús César';
      const actorRole = params.actorRole ?? currentUser?.role ?? 'admin';
      return appendSensitiveAuditLog(
        existingLogs,
        createSensitiveAuditEntry({
          actionType: params.actionType,
          actorName,
          actorRole,
          summary: params.summary,
          details: params.details,
          amountUsd: params.amountUsd,
        }),
      );
    },
    [currentUser],
  );

  const persistSensitiveAuditEntryNonBlocking = useCallback(
    (auditEntry: SensitiveAuditEntry) => {
      const optimisticFallback: AppState = {
        ...latestStateRef.current,
        sensitiveAuditLogs: latestStateRef.current.sensitiveAuditLogs?.some(
          (l) => l.id === auditEntry.id,
        )
          ? latestStateRef.current.sensitiveAuditLogs
          : appendSensitiveAuditLog(
              latestStateRef.current.sensitiveAuditLogs,
              auditEntry,
            ),
      };
      void transactErpState(
        (current) => ({
          ok: true,
          state: {
            ...current,
            sensitiveAuditLogs: current.sensitiveAuditLogs?.some(
              (l) => l.id === auditEntry.id,
            )
              ? current.sensitiveAuditLogs
              : appendSensitiveAuditLog(current.sensitiveAuditLogs, auditEntry),
          },
        }),
        optimisticFallback,
      )
        .then((txOutcome) => {
          if (txOutcome.ok && txOutcome.state) {
            const mergedState: AppState = {
              ...latestStateRef.current,
              sensitiveAuditLogs: txOutcome.state.sensitiveAuditLogs,
            };
            latestStateRef.current = mergedState;
            setState(mergedState);
            saveLocalStateBackup(mergedState, { allowOverwriteEmpty: true });
          }
        })
        .catch(() => {
          // Persistencia no bloqueante: no interrumpir ni revertir gestión de usuarios
        });
    },
    [],
  );

  const handleUpdateAuthorizedUsers = useCallback(
    async (
      users: AuthorizedUserRecord[],
      auditMeta?: { summary: string; details: string },
    ): Promise<{ ok: boolean; error?: string }> => {
      const prevState = latestStateRef.current;
      const prevUsers = getMergedAuthorizedUsers(prevState.authorizedUsers);
      const nextUsers = getMergedAuthorizedUsers(users);

      const changedEntries: Array<{
        user: AuthorizedUserRecord;
        oldEmail?: string;
      }> = [];
      for (const nextUser of nextUsers) {
        const nextEmail = nextUser.email.trim().toLowerCase();
        const prevMatch =
          prevUsers.find((u) => u.id === nextUser.id) ??
          prevUsers.find((u) => u.email.trim().toLowerCase() === nextEmail);
        const changed =
          !prevMatch ||
          prevMatch.email.trim().toLowerCase() !== nextEmail ||
          prevMatch.name.trim() !== nextUser.name.trim() ||
          prevMatch.role !== nextUser.role ||
          (prevMatch.title ?? '') !== (nextUser.title ?? '') ||
          (prevMatch.phone ?? '') !== (nextUser.phone ?? '') ||
          (prevMatch.passwordHash ?? '') !== (nextUser.passwordHash ?? '') ||
          (prevMatch.password ?? '') !== (nextUser.password ?? '') ||
          Boolean(prevMatch.firstLoginPending) !==
            Boolean(nextUser.firstLoginPending) ||
          (prevMatch.avatarBg ?? '') !== (nextUser.avatarBg ?? '');
        if (changed) {
          changedEntries.push({
            user: nextUser,
            oldEmail: prevMatch?.email,
          });
        }
      }

      const nextIds = new Set(nextUsers.map((u) => u.id));
      const nextEmails = new Set(
        nextUsers.map((u) => u.email.trim().toLowerCase()),
      );
      const removedUsers = prevUsers.filter(
        (u) =>
          !isMainAdminEmail(u.email) &&
          !nextIds.has(u.id) &&
          !nextEmails.has(u.email.trim().toLowerCase()),
      );

      saveAuthorizedUsersToStorage(nextUsers);
      const pendingAuditEntry = auditMeta
        ? createSensitiveAuditEntry({
            actionType: 'GESTION_USUARIO_CONFIG',
            actorName: currentUser?.name?.trim() || 'Jesús César',
            actorRole: currentUser?.role ?? 'admin',
            summary: auditMeta.summary,
            details: auditMeta.details,
          })
        : null;
      const optimistic: AppState = {
        ...prevState,
        authorizedUsers: nextUsers,
        ...(pendingAuditEntry
          ? {
              sensitiveAuditLogs: appendSensitiveAuditLog(
                prevState.sensitiveAuditLogs,
                pendingAuditEntry,
              ),
            }
          : {}),
      };
      latestStateRef.current = optimistic;
      setState(optimistic);
      saveLocalStateBackup(optimistic, { allowOverwriteEmpty: true });

      try {
        for (const entry of changedEntries) {
          await saveSingleAuthorizedUserToFirebase(entry.user, {
            oldEmail: entry.oldEmail,
            fallbackUsers: nextUsers,
          });
        }
        for (const removed of removedUsers) {
          await deleteSingleAuthorizedUserFromFirebase({
            targetUser: removed,
            remainingFallbackUsers: nextUsers,
          });
        }
        if (pendingAuditEntry) {
          persistSensitiveAuditEntryNonBlocking(pendingAuditEntry);
        }
        setDbError(null);
        return { ok: true };
      } catch (err: unknown) {
        latestStateRef.current = prevState;
        setState(prevState);
        saveLocalStateBackup(prevState, { allowOverwriteEmpty: true });
        saveAuthorizedUsersToStorage(prevUsers);
        const message = formatFirebaseError(err);
        setDbError(message);
        return { ok: false, error: message };
      }
    },
    [currentUser, persistSensitiveAuditEntryNonBlocking],
  );

  const handleSelectSubModule = useCallback((subModule: SubModuleId) => {
    setActiveSubModule(subModule);
  }, []);

  const handleNavigateTab = useCallback((tab: TabId) => {
    setActiveSubModule(tabToDefaultSubModule(tab));
  }, []);

  const handleNavigateAlert = useCallback((alert: OperationalAlert) => {
    if (alert.targetSubModule) {
      setActiveSubModule(alert.targetSubModule);
      return;
    }
    if (alert.targetTab) {
      setActiveSubModule(tabToDefaultSubModule(alert.targetTab));
    }
  }, []);

  const handleNavigateToReturnForSale = useCallback((saleId: string) => {
    setPreselectedReturnSaleId(saleId);
    setActiveSubModule('ventas-devoluciones');
  }, []);

  const handleConsumePreselectedReturnSale = useCallback(() => {
    setPreselectedReturnSaleId(null);
  }, []);

  const handleNavigateToMovementsTransfers = useCallback(() => {
    setMovementsPresetCategory('traslado');
    setActiveSubModule('inventario-movimientos');
  }, []);

  const handleConsumeMovementsPresetCategory = useCallback(() => {
    setMovementsPresetCategory(null);
  }, []);

  const checkAdminPermission = useCallback((actionName: string): boolean => {
    if (isAdminUser(currentUser)) return true;
    setRestrictedToast(`Acceso restringido (${actionName}): Solo Administrador Principal (${MAIN_ADMIN_EMAIL})`);
    return false;
  }, [currentUser]);

  const [localSeenAlertIds, setLocalSeenAlertIds] = useState<string[]>(() => {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return [];
      const raw = window.localStorage.getItem('x4sport_seen_alerts_v1');
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];
    } catch {
      return [];
    }
  });

  // Inicializar listener de autenticación de Google Calendar (token solo en memoria)
  useEffect(() => {
    if (isPublicCatalogModeFromLocation()) return;
    let cancelled = false;
    let lastSilentAttemptAt = 0;
    const isPreviewOrigin = isPreviewOrSandboxOrigin();

    const attemptSilentRenew = async () => {
      if (
        cancelled ||
        isPreviewOrigin ||
        !isGoogleCalendarLinked() ||
        hasValidCalendarAccessToken()
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastSilentAttemptAt < 15000) return;
      lastSilentAttemptAt = now;

      try {
        const renewed = await trySilentGoogleCalendarRefresh();
        if (cancelled) return;
        if (renewed) {
          setCalendarAuth({
            isConnected: true,
            needsAuth: false,
            isConnecting: false,
            userEmail: renewed.userEmail,
            userName: renewed.userName,
          });
        } else {
          setCalendarAuth((prev) => ({
            isConnected: false,
            needsAuth: true,
            isConnecting: false,
            error: prev.error,
          }));
        }
      } catch {
        if (!cancelled) {
          setCalendarAuth((prev) => ({
            isConnected: false,
            needsAuth: true,
            isConnecting: false,
            error: prev.error,
          }));
        }
      }
    };

    const unsubscribe = initGoogleCalendarAuth(
      (user) => {
        setCalendarAuth({
          isConnected: true,
          needsAuth: false,
          isConnecting: false,
          userEmail: user.email ?? undefined,
          userName: user.displayName ?? undefined,
        });
      },
      () => {
        setCalendarAuth((prev) => ({
          isConnected: false,
          needsAuth: true,
          isConnecting: false,
          error: prev.error,
        }));
      },
    );

    if (!isPreviewOrigin) {
      void attemptSilentRenew();
    }

    const handleVisibilityChange = () => {
      if (!isPreviewOrigin && document.visibilityState === 'visible') {
        void attemptSilentRenew();
      }
    };
    if (!isPreviewOrigin) {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      cancelled = true;
      if (!isPreviewOrigin) {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const syncPublicRoute = () => {
      setIsPublicCatalogRoute(isPublicCatalogModeFromLocation());
    };
    window.addEventListener('popstate', syncPublicRoute);
    window.addEventListener('hashchange', syncPublicRoute);
    return () => {
      window.removeEventListener('popstate', syncPublicRoute);
      window.removeEventListener('hashchange', syncPublicRoute);
    };
  }, []);

  usePushNotifications({
    state,
    enabled: !isPublicCatalogRoute && Boolean(currentUser),
    isHydratingDb,
  });

  useEffect(() => {
    const applyTargetView = (candidate: unknown) => {
      if (typeof candidate === 'string' && candidate in SUBMODULE_ROUTES) {
        setActiveSubModule(candidate as SubModuleId);
      }
    };
    const handleCustomNavigate = (e: Event) => {
      applyTargetView((e as CustomEvent<unknown>).detail);
    };
    const handleSwMessage = (e: MessageEvent) => {
      const payload = e.data as { type?: string; view?: string } | null;
      if (payload?.type === 'X4SPORT_NAVIGATE_VIEW') {
        applyTargetView(payload.view);
      }
    };
    window.addEventListener('x4sport:navigate-view', handleCustomNavigate);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }
    return () => {
      window.removeEventListener('x4sport:navigate-view', handleCustomNavigate);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, []);

  const handleConnectGoogleCalendar = useCallback(async (): Promise<boolean> => {
    setCalendarAuth((prev) => ({
      ...prev,
      isConnecting: true,
      error: undefined,
    }));
    try {
      const { user } = await signInWithGoogleCalendar();
      setCalendarAuth({
        isConnected: true,
        needsAuth: false,
        isConnecting: false,
        userEmail: user.email ?? undefined,
        userName: user.displayName ?? undefined,
      });
      return true;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo completar el inicio de sesión con Google.';
      setCalendarAuth({
        isConnected: false,
        needsAuth: true,
        isConnecting: false,
        error: message,
      });
      return false;
    }
  }, []);

  const handleDisconnectGoogleCalendar = useCallback(async (): Promise<void> => {
    await signOutGoogleCalendar();
    setCalendarAuth({
      isConnected: false,
      needsAuth: true,
      isConnecting: false,
    });
  }, []);

  const handleCalendarAuthExpired = useCallback(() => {
    clearCachedCalendarAccessToken();
    setCalendarAuth({
      isConnected: false,
      needsAuth: true,
      isConnecting: false,
    });
  }, []);

  // Suscripción en tiempo real (onValue) a Firebase RTDB:
  // En ruta pública (?catalogo=1) solo descarga `x4sport/publicCatalog` sin datos financieros ni privados.
  useEffect(() => {
    setIsHydratingDb(true);
    if (isPublicCatalogRoute) {
      const unsubscribePublic = subscribePublicCatalog(
        (publicState) => {
          latestStateRef.current = publicState;
          setState(publicState);
          setIsHydratingDb(false);
          setDbError(null);
        },
        (errorMessage) => {
          setIsHydratingDb(false);
          setDbError(errorMessage);
        },
      );

      const unsubscribePublicCombo = subscribePlayerComboSettings(
        (remoteCombo) => {
          setPlayerComboSettings(remoteCombo);
        },
      );

      return () => {
        unsubscribePublic();
        unsubscribePublicCombo();
      };
    }

    const unsubscribeState = subscribeErpState(
      (remoteState) => {
        if (remoteState.authorizedUsers?.length) {
          saveAuthorizedUsersToStorage(remoteState.authorizedUsers);
        }
        setState(remoteState);
        setIsHydratingDb(false);
        setDbError(null);
      },
      (errorMessage) => {
        setIsHydratingDb(false);
        setDbError(errorMessage);
      },
    );

    const unsubscribeConfig = subscribeGeneralConfig((remoteConfig) => {
      setGeneralConfig(remoteConfig);
    });

    const unsubscribePlayerCombo = subscribePlayerComboSettings(
      (remoteCombo) => {
        setPlayerComboSettings(remoteCombo);
      },
    );

    return () => {
      unsubscribeState();
      unsubscribeConfig();
      unsubscribePlayerCombo();
    };
  }, [isPublicCatalogRoute]);

  const lastSyncedPublicCatalogJsonRef = useRef<string | null>(null);

  // Sincronización automática del nodo público ligero `x4sport/publicCatalog`
  // cada vez que cambia inventario, tasas, fotos, palabras clave o lotes en tránsito
  useEffect(() => {
    if (isPublicCatalogRoute || isHydratingDb || !currentUser) return;
    const publicSnapshot = buildPublicCatalogSnapshot(state);
    const serialized = JSON.stringify(publicSnapshot);
    if (serialized === lastSyncedPublicCatalogJsonRef.current) return;
    lastSyncedPublicCatalogJsonRef.current = serialized;
    void writePublicCatalogSnapshot(state).catch(() => {
      lastSyncedPublicCatalogJsonRef.current = null;
    });
  }, [
    isPublicCatalogRoute,
    isHydratingDb,
    currentUser,
    state.catalogEnabled,
    state.exchangeRates,
    state.catalogPhotos,
    state.catalogKeywords,
    state.inventory,
    state.warehouses,
    state.purchaseBatches,
  ]);

  const warehouseSeedAttemptedRef = useRef(false);
  useEffect(() => {
    if (isPublicCatalogRoute || isHydratingDb || !currentUser) return;
    if (warehouseSeedAttemptedRef.current) return;
    const hasSeeded =
      Array.isArray(state.warehouses) &&
      state.warehouses.some((w) => w.id === 'wh-principal') &&
      state.warehouses.some((w) => w.id === 'wh-no-movilizable');
    if (hasSeeded) {
      warehouseSeedAttemptedRef.current = true;
      return;
    }
    warehouseSeedAttemptedRef.current = true;
    void seedInitialWarehousesInFirebase().then((res) => {
      if (res.ok && res.warehouses.length > 0) {
        setState((prev) => ({
          ...prev,
          warehouses: res.warehouses,
        }));
      }
    });
  }, [isPublicCatalogRoute, isHydratingDb, currentUser, state.warehouses]);

  const handleCreateWarehouse = useCallback(
    async (params: {
      name: string;
      type: 'disponible' | 'no_movilizable';
      description?: string;
      location?: string;
      clientOperationId: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await createWarehouseInFirebase({
        actor: currentUser,
        ...params,
      });
      if (!res.ok) return { ok: false, error: res.error };
      if (res.warehouses) {
        setState((prev) => ({ ...prev, warehouses: res.warehouses }));
      }
      if (res.record && !res.duplicate) {
        persistSensitiveAuditEntryNonBlocking(
          createSensitiveAuditEntry({
            actionType: 'GESTION_ALMACEN',
            actorName: currentUser?.name?.trim() || 'Administrador',
            actorRole: currentUser?.role ?? 'admin',
            summary: `Almacén creado: ${res.record.name}`,
            details: `Tipo: ${res.record.type} · ID: ${res.record.id}`,
          }),
        );
      }
      return { ok: true };
    },
    [currentUser, persistSensitiveAuditEntryNonBlocking],
  );

  const handleUpdateWarehouse = useCallback(
    async (params: {
      warehouseId: string;
      patch: {
        name?: string;
        type?: 'disponible' | 'no_movilizable';
        active?: boolean;
        description?: string;
        location?: string;
      };
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await updateWarehouseInFirebase({
        actor: currentUser,
        warehouseId: params.warehouseId,
        patch: params.patch,
        inventory: latestStateRef.current.inventory,
        movements: latestStateRef.current.warehouseMovements,
      });
      if (!res.ok) return { ok: false, error: res.error };
      if (res.warehouses) {
        setState((prev) => ({ ...prev, warehouses: res.warehouses }));
      }
      if (res.record) {
        persistSensitiveAuditEntryNonBlocking(
          createSensitiveAuditEntry({
            actionType: 'GESTION_ALMACEN',
            actorName: currentUser?.name?.trim() || 'Administrador',
            actorRole: currentUser?.role ?? 'admin',
            summary: `Almacén actualizado: ${res.record.name}`,
            details: `ID: ${res.record.id} · Tipo: ${res.record.type} · Activo: ${res.record.active ? 'Sí' : 'No'}`,
          }),
        );
      }
      return { ok: true };
    },
    [currentUser, persistSensitiveAuditEntryNonBlocking],
  );

  const handleExecuteWarehouseMovement = useCallback(
    async (params: {
      sourceWarehouseId: string;
      targetWarehouseId?: string;
      skuId: string;
      type: 'entrada' | 'salida' | 'transferencia' | 'ajuste' | 'venta';
      quantity: number;
      note?: string;
      clientOperationId: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      const res = await executeWarehouseStockMovementInFirebase({
        actor: currentUser,
        ...params,
      });
      if (!res.ok) return { ok: false, error: res.error };
      if (res.updatedItem && res.movement) {
        setState((prev) => ({
          ...prev,
          inventory: prev.inventory.map((it) =>
            it.id === res.updatedItem!.id ? res.updatedItem! : it,
          ),
          warehouseMovements: [
            res.movement!,
            ...(prev.warehouseMovements ?? []),
          ],
        }));
        persistSensitiveAuditEntryNonBlocking(
          createSensitiveAuditEntry({
            actionType: 'GESTION_ALMACEN',
            actorName: currentUser?.name?.trim() || 'Administrador',
            actorRole: currentUser?.role ?? 'admin',
            summary: `Movimiento de almacén (${res.movement.type})`,
            details: `SKU: ${res.movement.skuId} · Cant.: ${res.movement.quantity} · Origen: ${res.movement.warehouseId}${res.movement.targetWarehouseId ? ` → Destino: ${res.movement.targetWarehouseId}` : ''}`,
          }),
        );
      }
      return { ok: true };
    },
    [currentUser, persistSensitiveAuditEntryNonBlocking],
  );

  const handleExecuteWarehouseTransfer = useCallback(
    async (params: {
      sourceWarehouseId: string;
      targetWarehouseId: string;
      lines: readonly { skuId: string; quantity: number }[];
      note?: string;
      clientOperationId: string;
    }) => {
      const res = await executeMultiItemWarehouseTransferInFirebase({
        actor: currentUser,
        ...params,
      });
      if (!res.ok) return { ok: false, error: res.error };
      if (res.updatedItems && res.movement && !res.duplicate) {
        const updatedMap = new Map(res.updatedItems.map((it) => [it.id, it]));
        setState((prev) => ({
          ...prev,
          inventory: prev.inventory.map((it) => updatedMap.get(it.id) ?? it),
          warehouseMovements: [
            res.movement!,
            ...(prev.warehouseMovements ?? []).filter(
              (m) => m.id !== res.movement!.id,
            ),
          ],
        }));
        persistSensitiveAuditEntryNonBlocking(
          createSensitiveAuditEntry({
            actionType: 'GESTION_ALMACEN',
            actorName: currentUser?.name?.trim() || 'Administrador',
            actorRole: currentUser?.role ?? 'admin',
            summary: `Traslado entre almacenes (${res.movement.quantity} uds)`,
            details: `Origen: ${res.movement.originWarehouseName || res.movement.warehouseId} → Destino: ${res.movement.destinationWarehouseName || res.movement.targetWarehouseId} · Ítems: ${res.movement.items?.length ?? 1}`,
          }),
        );
      }
      return {
        ok: true,
        duplicate: res.duplicate,
        movement: res.movement,
      };
    },
    [currentUser, persistSensitiveAuditEntryNonBlocking],
  );

  const handleSaveGeneralConfig = useCallback(
    async (
      nextConfig: GeneralConfig,
      matrixAuditMeta?: { summary: string; details: string },
    ): Promise<void> => {
      if (!canAccessConfiguration(currentUser)) {
        throw new Error(
          `Acceso restringido: Solo Administrador Principal (${MAIN_ADMIN_EMAIL})`,
        );
      }
      const normalized = normalizeGeneralConfig(nextConfig);
      setGeneralConfig(normalized);
      saveLocalGeneralConfigBackup(normalized);
      try {
        await writeGeneralConfig(normalized);
        if (matrixAuditMeta) {
          const auditEntry = createSensitiveAuditEntry({
            actionType: 'GESTION_USUARIO_CONFIG',
            actorName: currentUser?.name?.trim() || 'Jesús César',
            actorRole: currentUser?.role ?? 'admin',
            summary: matrixAuditMeta.summary,
            details: matrixAuditMeta.details,
          });
          const optimisticNext: AppState = {
            ...latestStateRef.current,
            sensitiveAuditLogs: appendSensitiveAuditLog(
              latestStateRef.current.sensitiveAuditLogs,
              auditEntry,
            ),
          };
          const txOutcome = await transactErpState(
            (current) => ({
              ok: true,
              state: {
                ...current,
                sensitiveAuditLogs: appendSensitiveAuditLog(
                  current.sensitiveAuditLogs,
                  auditEntry,
                ),
              },
            }),
            optimisticNext,
          );
          if (txOutcome.ok && txOutcome.state) {
            latestStateRef.current = txOutcome.state;
            setState(txOutcome.state);
            saveLocalStateBackup(txOutcome.state, {
              allowOverwriteEmpty: true,
            });
          }
        }
        setDbError(null);
      } catch (err: unknown) {
        const message = formatFirebaseError(err);
        setDbError(message);
        throw new Error(message);
      }
    },
    [currentUser],
  );

  const handleSavePlayerComboSettings = useCallback(
    async (
      nextSettings: PlayerComboSettings,
      auditMeta?: { summary: string; details: string },
    ): Promise<void> => {
      if (!canAccessConfiguration(currentUser)) {
        throw new Error(
          `Acceso restringido: Solo Administrador Principal (${MAIN_ADMIN_EMAIL})`,
        );
      }
      const normalized = normalizePlayerComboSettings(nextSettings);
      setPlayerComboSettings(normalized);
      saveLocalPlayerComboBackup(normalized);
      try {
        await writePlayerComboSettings(normalized);
        if (auditMeta) {
          const auditEntry = createSensitiveAuditEntry({
            actionType: 'GESTION_USUARIO_CONFIG',
            actorName: currentUser?.name?.trim() || 'Jesús César',
            actorRole: currentUser?.role ?? 'admin',
            summary: auditMeta.summary,
            details: auditMeta.details,
          });
          const optimisticNext: AppState = {
            ...latestStateRef.current,
            sensitiveAuditLogs: appendSensitiveAuditLog(
              latestStateRef.current.sensitiveAuditLogs,
              auditEntry,
            ),
          };
          const txOutcome = await transactErpState(
            (current) => ({
              ok: true,
              state: {
                ...current,
                sensitiveAuditLogs: appendSensitiveAuditLog(
                  current.sensitiveAuditLogs,
                  auditEntry,
                ),
              },
            }),
            optimisticNext,
          );
          if (txOutcome.ok && txOutcome.state) {
            latestStateRef.current = txOutcome.state;
            setState(txOutcome.state);
            saveLocalStateBackup(txOutcome.state, {
              allowOverwriteEmpty: true,
            });
          }
        }
        setDbError(null);
      } catch (err: unknown) {
        const message = formatFirebaseError(err);
        setDbError(message);
        throw new Error(message);
      }
    },
    [currentUser],
  );

  const hasBootRateSyncRef = useRef(false);
  const latestRateSourceRef = useRef(state.exchangeRates.source);
  latestRateSourceRef.current = state.exchangeRates.source;

  const syncRatesFromApi = useCallback(async () => {
    setRateSync({ status: 'loading', message: 'Consultando tasas BCV / USDT...' });
    const result = await fetchVenezuelaExchangeRates();
    if (result.ok && result.bcv && result.usdt) {
      const cleanBcv = round2(result.bcv);
      const cleanUsdt = round2(result.usdt);
      const nextRates: AppState['exchangeRates'] = {
        bcv: cleanBcv,
        usdt: cleanUsdt,
        updatedAt: new Date().toISOString(),
        source: 'api',
      };

      setState((prev) => ({
        ...prev,
        exchangeRates: nextRates,
      }));

      void writeExchangeRatesOnly(nextRates)
        .then(() => setDbError(null))
        .catch((err: unknown) => {
          setDbError(formatFirebaseError(err));
        });

      setRateSync({
        status: 'synced',
        message: `Tasas sincronizadas vía ${result.providerLabel ?? 'API pública'}.`,
      });
      return { ok: true, bcv: cleanBcv, usdt: cleanUsdt };
    }

    setRateSync({
      status: 'error',
      message:
        result.error ??
        'No se pudo sincronizar automáticamente; usando tasas guardadas.',
    });
    return { ok: false, error: result.error };
  }, []);

  // Esperar a que Firebase entregue el estado inicial antes de sincronizar tasas en vivo
  // (No sobrescribir tasas reales importadas desde Excel ni ajustes manuales, ni ejecutar en catálogo público)
  useEffect(() => {
    if (isPublicCatalogRoute || isHydratingDb || hasBootRateSyncRef.current) return;
    hasBootRateSyncRef.current = true;

    const currentSource = latestRateSourceRef.current;
    if (currentSource === 'excel' || currentSource === 'manual') {
      setRateSync({
        status: 'idle',
        message:
          currentSource === 'excel'
            ? 'Usando Tasa USDT importada desde Excel.'
            : 'Usando ajuste manual guardado.',
      });
      return;
    }

    let active = true;
    setRateSync({ status: 'loading', message: 'Consultando tasas BCV / USDT...' });

    void fetchVenezuelaExchangeRates().then((result) => {
      if (!active) return;
      if (result.ok && result.bcv && result.usdt) {
        const cleanBcv = round2(result.bcv);
        const cleanUsdt = round2(result.usdt);
        const nextRates: AppState['exchangeRates'] = {
          bcv: cleanBcv,
          usdt: cleanUsdt,
          updatedAt: new Date().toISOString(),
          source: 'api',
        };

        setState((prev) => {
          if (
            prev.exchangeRates.bcv === cleanBcv &&
            prev.exchangeRates.usdt === cleanUsdt
          ) {
            return prev;
          }
          return {
            ...prev,
            exchangeRates: nextRates,
          };
        });

        void writeExchangeRatesOnly(nextRates).catch((err: unknown) => {
          if (!active) return;
          setDbError(formatFirebaseError(err));
        });

        setRateSync({
          status: 'synced',
          message: `Tasas sincronizadas vía ${result.providerLabel ?? 'API pública'}.`,
        });
      } else {
        setRateSync({
          status: 'error',
          message:
            result.error ??
            'Sin respuesta de API pública; puedes editar las tasas manualmente.',
        });
      }
    });

    return () => {
      active = false;
    };
  }, [isHydratingDb, isPublicCatalogRoute]);

  const activeAlerts = useMemo(
    () =>
      getActiveOperationalAlerts(
        state,
        undefined,
        generalConfig.alertThresholds,
      ),
    [state, generalConfig.alertThresholds],
  );

  const effectiveSeenAlertIds = useMemo(() => {
    const merged = new Set<string>([
      ...localSeenAlertIds,
      ...(state.seenAlertIds ?? []),
    ]);
    return Array.from(merged);
  }, [localSeenAlertIds, state.seenAlertIds]);

  const persistSeenAlerts = (nextIds: string[]) => {
    setLocalSeenAlertIds(nextIds);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(
          'x4sport_seen_alerts_v1',
          JSON.stringify(nextIds),
        );
      }
    } catch {
      // Ignore storage quota errors
    }
    const next: AppState = {
      ...latestStateRef.current,
      seenAlertIds: nextIds,
    };
    latestStateRef.current = next;
    setState(next);
    saveLocalStateBackup(next, { allowOverwriteEmpty: true });
    void updateErpState({ seenAlertIds: nextIds })
      .then(() => setDbError(null))
      .catch((err: unknown) => {
        setDbError(formatFirebaseError(err));
      });
  };

  const handleToggleAlertSeen = (alertId: string) => {
    const nextIds = toggleAlertSeenId(effectiveSeenAlertIds, alertId);
    persistSeenAlerts(nextIds);
  };

  const handleMarkAllAlertsSeen = () => {
    const nextIds = markAllAlertsSeenIds(effectiveSeenAlertIds, activeAlerts);
    persistSeenAlerts(nextIds);
  };

  const handleUpdateRates = async (
    bcv: number,
    usdt: number,
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = updateExchangeRates(latestStateRef.current, bcv, usdt, 'manual');
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    try {
      await writeExchangeRatesOnly(res.state.exchangeRates);
      latestStateRef.current = res.state;
      setState(res.state);
      saveLocalStateBackup(res.state, { allowOverwriteEmpty: true });
      setDbError(null);
      setRateSync({
        status: 'idle',
        message: 'Ajuste manual guardado.',
      });
      return { ok: true };
    } catch (err: unknown) {
      const msg = formatFirebaseError(err);
      setDbError(msg);
      return { ok: false, error: msg };
    }
  };

  const inFlightErpOpsRef = useRef<Set<string>>(new Set());

  const runAtomicErpOperation = useCallback(
    async (
      opKey: string,
      mutator: (current: AppState) => ActionResult,
    ): Promise<{
      ok: boolean;
      error?: string;
      createdBatch?: PurchaseBatchRecord;
      createdSale?: SaleRecord;
    }> => {
      if (inFlightErpOpsRef.current.has(opKey)) {
        return {
          ok: false,
          error: 'Operación en curso; espera un momento para evitar duplicados.',
        };
      }
      inFlightErpOpsRef.current.add(opKey);
      try {
        const txOutcome = await transactErpState(mutator, latestStateRef.current);
        if (txOutcome.ok && txOutcome.state) {
          latestStateRef.current = txOutcome.state;
          setState(txOutcome.state);
          saveLocalStateBackup(txOutcome.state, { allowOverwriteEmpty: true });
          setDbError(null);
          return {
            ok: true,
            createdBatch: txOutcome.createdBatch,
            createdSale: txOutcome.createdSale,
          };
        }

        if (txOutcome.source === 'rejected') {
          return {
            ok: false,
            error: txOutcome.error ?? 'Operación rechazada por validación.',
          };
        }

        const unavailableError =
          txOutcome.error ??
          'No se pudo sincronizar la transacción con Firebase RTDB. Verifica tu conexión e inténtalo de nuevo.';
        setDbError(unavailableError);
        return {
          ok: false,
          error: unavailableError,
        };
      } finally {
        inFlightErpOpsRef.current.delete(opKey);
      }
    },
    [],
  );

  const getActorName = useCallback(
    () => currentUser?.name?.trim() || 'Jesús César',
    [currentUser],
  );

  const stampLatestMovementActor = (
    movements: AppState['movements'],
    priorMovements: AppState['movements'],
    actorName: string,
  ): AppState['movements'] => {
    if (!movements || movements.length === 0) return movements;
    if (priorMovements?.[0]?.id && movements[0]?.id === priorMovements[0].id) {
      return movements;
    }
    const [first, ...rest] = movements;
    return [
      {
        ...first,
        registeredBy: actorName,
        operatorName: actorName,
        performedBy: actorName,
      },
      ...rest,
    ];
  };

  const handleRegisterMultiSale = (input: RegisterMultiSaleInput) => {
    const actorName = input.actorName?.trim() || getActorName();
    const opKey =
      input.clientOperationId?.trim() ||
      `sale-${Date.now()}-${input.items.map((i) => `${i.skuId}:${i.quantity}`).join(',')}`;
    return runAtomicErpOperation(opKey, (current) => {
      const res = registerMultiItemSale(
        current,
        { ...input, actorName, actorEmail: currentUser?.email },
        generalConfig.matrixParams,
      );
      if (!res.ok) return res;
      const stampedSale = res.createdSale
        ? {
            ...res.createdSale,
            userName: actorName,
            createdBy: actorName,
            operatorName: actorName,
          }
        : undefined;
      const stampedSales = stampedSale
        ? res.state.sales.map((s) => (s.id === stampedSale.id ? stampedSale : s))
        : res.state.sales;

      let nextAuditLogs = res.state.sensitiveAuditLogs;
      if (stampedSale && stampedSale.finalPrice > 0) {
        const totalCogs = stampedSale.items?.length
          ? stampedSale.items.reduce((acc, i) => acc + i.totalLineCogs, 0)
          : round2(stampedSale.unitCogs * stampedSale.quantity);
        const marginPct =
          totalCogs > 0
            ? ((stampedSale.finalPrice - totalCogs) / stampedSale.finalPrice) * 100
            : 100;
        const hasUnderCostLine =
          stampedSale.items?.some(
            (i) => i.unitCogs > 0 && i.unitPrice < i.unitCogs,
          ) || (stampedSale.unitCogs > 0 && stampedSale.finalPrice < totalCogs);
        if (hasUnderCostLine || (totalCogs > 0 && marginPct < 15)) {
          const invoiceRef = stampedSale.invoiceNumber || stampedSale.id;
          nextAuditLogs = appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'VENTA_BAJO_MARGEN',
            actorName,
            actorRole: currentUser?.role ?? 'partner',
            summary: `Venta con bajo margen (${invoiceRef} · ${stampedSale.customerName})`,
            details: `Margen bruto: ${marginPct.toFixed(1)}% · Costo FIFO: $${totalCogs.toFixed(2)} -> Precio venta: $${stampedSale.finalPrice.toFixed(2)}`,
            amountUsd: stampedSale.finalPrice,
          });
        }
      }

      return {
        ...res,
        createdSale: stampedSale,
        state: {
          ...res.state,
          sales: stampedSales,
          ...(nextAuditLogs ? { sensitiveAuditLogs: nextAuditLogs } : {}),
          movements: stampLatestMovementActor(
            res.state.movements,
            current.movements,
            actorName,
          ),
        },
      };
    });
  };

  const handleSaveCustomerProfile = (input: UpsertCustomerInput) => {
    const opKey = `save-customer-${input.name.trim().toLowerCase()}`;
    return runAtomicErpOperation(opKey, (current) =>
      upsertCustomerProfile(current, input),
    );
  };

  const handleSaveCustomerFromDirectory = useCallback(
    async (
      payload: SaveCustomerDirectoryPayload,
    ): Promise<SaveCustomerDirectoryResult> => {
      const current = latestStateRef.current;
      const prepared = prepareCustomerProfileUpdate(
        current.customers,
        payload.input,
        {
          previousNames: payload.previousNames,
          previousPhones: payload.previousPhones,
          fallbackCreatedAt: payload.fallbackCreatedAt,
        },
      );
      if (!prepared.ok) {
        return { ok: false, error: prepared.error };
      }

      const opKey = `save-dir-customer-${prepared.profile.id}`;
      if (inFlightErpOpsRef.current.has(opKey)) {
        return {
          ok: false,
          error: 'Guardado en curso; espera un momento.',
        };
      }

      inFlightErpOpsRef.current.add(opKey);
      try {
        await saveSingleCustomerProfileToFirebase(prepared.profile, {
          matchProfileId: prepared.matchedExistingId || payload.input.profileId,
          matchNames: payload.previousNames,
          matchPhones: payload.previousPhones,
        });

        const nextState: AppState = {
          ...latestStateRef.current,
          customers: prepared.nextCustomers,
        };
        latestStateRef.current = nextState;
        setState(nextState);
        saveLocalStateBackup(nextState, { allowOverwriteEmpty: true });
        setDbError(null);
        return { ok: true, profile: prepared.profile };
      } catch (err: unknown) {
        const message = formatFirebaseError(err);
        setDbError(message);
        return { ok: false, error: message };
      } finally {
        inFlightErpOpsRef.current.delete(opKey);
      }
    },
    [],
  );

  const handleRegisterImportBatch = (
    input: RegisterImportBatchWithPhotosInput,
  ) => {
    const { modelPhotos, ...cleanBatchInput } = input;
    const actorName = cleanBatchInput.actorName?.trim() || getActorName();
    const opKey =
      cleanBatchInput.clientOperationId?.trim() ||
      `reg-${cleanBatchInput.referenceName.trim()}-${cleanBatchInput.entryDate}`;
    return runAtomicErpOperation(opKey, (current) => {
      const res = registerImportBatch(current, {
        ...cleanBatchInput,
        actorName,
        actorEmail: currentUser?.email,
      });
      if (!res.ok) return res;
      const syncedState = propagateModelPhotosAfterBatchMutation(res.state, {
        targetBatch: res.createdBatch,
        priorState: current,
        modelPhotos,
      });
      const stampedBatch = res.createdBatch
        ? {
            ...res.createdBatch,
            userName: actorName,
            createdBy: actorName,
            operatorName: actorName,
            ...(res.createdBatch.isDirectReception ? { receivedBy: actorName } : {}),
          }
        : undefined;
      const stampedBatches = stampedBatch
        ? syncedState.purchaseBatches.map((b) =>
            b.id === stampedBatch.id ? stampedBatch : b,
          )
        : syncedState.purchaseBatches;
      return {
        ...res,
        createdBatch: stampedBatch,
        state: {
          ...syncedState,
          purchaseBatches: stampedBatches,
          movements: stampLatestMovementActor(
            syncedState.movements,
            current.movements,
            actorName,
          ),
        },
      };
    });
  };

  const handleReceiveImportBatch = async (
    input: ReceiveImportBatchInput,
  ): Promise<{
    ok: boolean;
    error?: string;
    createdBatch?: PurchaseBatchRecord;
  }> => {
    const actorName = getActorName();
    const opKey = `recv-${input.batchId}`;
    if (inFlightErpOpsRef.current.has(opKey)) {
      return {
        ok: false,
        error: 'Recepción en curso; espera un momento para evitar duplicados.',
      };
    }

    inFlightErpOpsRef.current.add(opKey);
    try {
      const outcome = await commitImportBatchReceptionToFirebase({
        batchId: input.batchId,
        fallbackState: latestStateRef.current,
        mutator: (current) => {
          const res = receiveImportBatch(current, {
            ...input,
            actorName,
            actorEmail: currentUser?.email,
          });
          if (!res.ok) return res;
          const syncedState = propagateModelPhotosAfterBatchMutation(res.state, {
            targetBatch: res.createdBatch,
            priorState: current,
          });
          const stampedBatch = res.createdBatch
            ? {
                ...res.createdBatch,
                userName: res.createdBatch.userName?.trim() || actorName,
                receivedBy: actorName,
                operatorName: actorName,
              }
            : undefined;
          const stampedBatches = stampedBatch
            ? syncedState.purchaseBatches.map((b) =>
                b.id === stampedBatch.id ? stampedBatch : b,
              )
            : syncedState.purchaseBatches;

          let nextAuditLogs = syncedState.sensitiveAuditLogs;
          if (stampedBatch) {
            const substitutedItems = stampedBatch.items.filter((it) =>
              Boolean(it.substitutedFrom),
            );
            const addedItems = stampedBatch.items.filter((it) =>
              Boolean(it.isAddedInReception),
            );
            if (substitutedItems.length > 0 || addedItems.length > 0) {
              const detailSegments: string[] = [];
              if (substitutedItems.length > 0) {
                detailSegments.push(
                  `Sustituciones: ${substitutedItems
                    .map(
                      (it) =>
                        `${it.substitutedFrom!.model} (${it.substitutedFrom!.team} · ${it.substitutedFrom!.version} · ${it.substitutedFrom!.size}) -> ${it.model} (${it.team} · ${it.version} · ${it.size}) x${it.quantity}`,
                    )
                    .join('; ')}`,
                );
              }
              if (addedItems.length > 0) {
                detailSegments.push(
                  `Agregadas en recepción: ${addedItems
                    .map(
                      (it) =>
                        `${it.quantity}x ${it.model} (${it.team} · ${it.version} · ${it.size})`,
                    )
                    .join('; ')}`,
                );
              }
              nextAuditLogs = appendAuditToLogs(syncedState.sensitiveAuditLogs, {
                actionType: 'AJUSTE_INVENTARIO',
                actorName,
                actorRole: currentUser?.role ?? 'partner',
                summary: `Ajuste en recepción de lote en tránsito (${stampedBatch.referenceName})`,
                details: detailSegments.join(' · '),
                amountUsd: stampedBatch.totalLandedCost,
              });
            }
          }

          return {
            ...res,
            createdBatch: stampedBatch,
            state: {
              ...syncedState,
              purchaseBatches: stampedBatches,
              ...(nextAuditLogs ? { sensitiveAuditLogs: nextAuditLogs } : {}),
              movements: stampLatestMovementActor(
                syncedState.movements,
                current.movements,
                actorName,
              ),
            },
          };
        },
      });

      if (outcome.ok && outcome.state) {
        latestStateRef.current = outcome.state;
        setState(outcome.state);
        saveLocalStateBackup(outcome.state, { allowOverwriteEmpty: true });
        setDbError(null);
        return {
          ok: true,
          createdBatch: outcome.createdBatch,
        };
      }

      if (outcome.source === 'rejected') {
        return {
          ok: false,
          error: outcome.error ?? 'Recepción rechazada por validación.',
        };
      }

      const unavailableError =
        outcome.error ??
        'No se pudo sincronizar la recepción puntual con Firebase RTDB. Verifica tu conexión e inténtalo de nuevo.';
      setDbError(unavailableError);
      return {
        ok: false,
        error: unavailableError,
      };
    } finally {
      inFlightErpOpsRef.current.delete(opKey);
    }
  };

  const handleCollectReceivable = (
    receivableId: string,
    paymentMethod: PaymentMethod,
    amountPaid?: number,
    clientOperationId?: string,
  ) => {
    const actorName = getActorName();
    const opKey =
      clientOperationId?.trim() ||
      `cxc-${receivableId}-${amountPaid ?? 'full'}`;
    return runAtomicErpOperation(opKey, (current) => {
      const res = collectReceivable(
        current,
        receivableId,
        paymentMethod,
        amountPaid,
        clientOperationId,
      );
      if (!res.ok) return res;

      const stampRecInstallment = (rec: AppState['receivables'][number]) => {
        if (rec.id !== receivableId) return rec;
        const [latestInst, ...olderInsts] = rec.installments ?? [];
        return {
          ...rec,
          lastCollectedBy: actorName,
          ...(latestInst
            ? {
                installments: [
                  {
                    ...latestInst,
                    operatorName: actorName,
                    collectedBy: actorName,
                  },
                  ...olderInsts,
                ],
              }
            : {}),
        };
      };

      return {
        ...res,
        state: {
          ...res.state,
          receivables: res.state.receivables.map(stampRecInstallment),
          ...(res.state.settledReceivables
            ? {
                settledReceivables: res.state.settledReceivables.map(
                  stampRecInstallment,
                ),
              }
            : {}),
          movements: stampLatestMovementActor(
            res.state.movements,
            current.movements,
            actorName,
          ),
        },
      };
    });
  };

  const handleRevertReceivablePayment = async (
    receivableId: string,
    paymentId: string,
    meta?: { invoiceNumber?: string },
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Eliminar Abono de CxC')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    const opKey = `revert-cxc-${receivableId}-${paymentId}`;
    return runAtomicErpOperation(opKey, (current) => {
      const preActive = (current.receivables ?? []).find(
        (r) => r.id === receivableId,
      );
      const preSettled = (current.settledReceivables ?? []).find(
        (r) => r.id === receivableId,
      );
      const preRec = preActive ?? preSettled;
      const preInst = preRec?.installments?.find((i) => i.id === paymentId);

      const res = revertReceivablePayment(current, {
        receivableId,
        paymentId,
        deletedBy: currentUser?.name?.trim() || 'Jesús César',
        actorRole: currentUser?.role,
      });
      if (!res.ok) return res;

      const postRec =
        (res.state.receivables ?? []).find((r) => r.id === receivableId) ??
        (res.state.settledReceivables ?? []).find((r) => r.id === receivableId);
      const oldPending = round2(preRec?.amount ?? 0);
      const newPending = round2(postRec?.amount ?? 0);
      const reversedAmount = round2(
        preInst?.amount ?? Math.max(0, newPending - oldPending),
      );
      const linkedSale = preRec?.saleId
        ? current.sales.find((s) => s.id === preRec.saleId)
        : undefined;
      const invoiceRef =
        meta?.invoiceNumber?.trim() ||
        linkedSale?.invoiceNumber ||
        preRec?.id ||
        receivableId;
      const debtorName = preRec?.debtor ?? postRec?.debtor ?? 'Cliente CxC';
      const reopenedNote = preSettled ? ' · Cuenta reabierta' : '';

      return {
        ...res,
        state: {
          ...res.state,
          sensitiveAuditLogs: appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'REVERSO_ABONO_CXC',
            summary: `Reverso de abono CxC (${invoiceRef} · ${debtorName})`,
            details: `Monto revertido: $${reversedAmount.toFixed(2)} (${preInst?.paymentMethod ?? 'Efectivo'}) · Saldo pendiente: $${oldPending.toFixed(2)} -> $${newPending.toFixed(2)}${reopenedNote}`,
            amountUsd: reversedAmount,
          }),
        },
      };
    });
  };

  const handleReinvestDividends = async (
    partner: PartnerName,
  ): Promise<{
    ok: boolean;
    error?: string;
    resultingGrowthFund?: number;
  }> => {
    const actorName = getActorName();
    const outcome = await runAtomicErpOperation(`reinvest-${partner}`, (current) => {
      const res = reinvestPartnerDividends(current, partner);
      if (!res.ok) return res;
      return {
        ...res,
        state: {
          ...res.state,
          movements: stampLatestMovementActor(
            res.state.movements,
            current.movements,
            actorName,
          ),
        },
      };
    });
    if (!outcome.ok) return outcome;
    return {
      ...outcome,
      resultingGrowthFund: latestStateRef.current.funds.growthReinvestment,
    };
  };

  const handleWithdrawDividends = async (
    partner: PartnerName,
    amount?: number,
  ): Promise<{
    ok: boolean;
    error?: string;
    resultingPartnerBalance?: number;
  }> => {
    const actorName = getActorName();
    const outcome = await runAtomicErpOperation(`withdraw-${partner}`, (current) => {
      const res = withdrawPartnerDividends(
        current,
        partner,
        generalConfig.matrixParams.vitalReserveMinUsd ?? 150,
        amount,
      );
      if (!res.ok) return res;
      return {
        ...res,
        state: {
          ...res.state,
          movements: stampLatestMovementActor(
            res.state.movements,
            current.movements,
            actorName,
          ),
        },
      };
    });
    if (!outcome.ok) return outcome;
    return {
      ...outcome,
      resultingPartnerBalance: latestStateRef.current.funds.dividendsByPartner[partner],
    };
  };

  const handleSyncFreeCashToFunds = () =>
    runAtomicErpOperation('sync-free-cash', (current) =>
      syncUnassignedCashToGrowthFund(current),
    );

  const handleRegisterOperatingExpense = async (
    input: RegisterOperatingExpenseInput,
  ): Promise<{
    ok: boolean;
    error?: string;
    createdExpense?: OperatingExpenseRecord;
    resultingCashBalance?: number;
  }> => {
    const actorName = getActorName();
    const outcome = await runAtomicErpOperation(
      'register-operating-expense',
      (current) => {
        const res = registerOperatingExpense(current, input);
        if (!res.ok) return res;
        const [firstExp, ...restExps] = res.state.operatingExpenses ?? [];
        return {
          ...res,
          state: {
            ...res.state,
            ...(firstExp
              ? {
                  operatingExpenses: [
                    {
                      ...firstExp,
                      registeredBy: actorName,
                      operatorName: actorName,
                    },
                    ...restExps,
                  ],
                }
              : {}),
            movements: stampLatestMovementActor(
              res.state.movements,
              current.movements,
              actorName,
            ),
          },
        };
      },
    );
    if (!outcome.ok) return outcome;
    return {
      ...outcome,
      createdExpense: latestStateRef.current.operatingExpenses?.[0],
      resultingCashBalance: latestStateRef.current.cashOnHand,
    };
  };

  const handleRegisterLoanRepayment = async (
    input: RegisterLoanRepaymentInput,
  ): Promise<{
    ok: boolean;
    error?: string;
    createdRepayment?: LoanRepaymentRecord;
    resultingCashBalance?: number;
  }> => {
    const actorName = getActorName();
    const actorRole = currentUser?.role ?? 'admin';
    const opKey = input.clientOperationId
      ? `loan-repay-${input.clientOperationId}`
      : 'register-loan-repayment';
    if (inFlightErpOpsRef.current.has(opKey)) {
      return {
        ok: false,
        error: 'Devolución en curso; espera un momento para evitar duplicados.',
      };
    }

    inFlightErpOpsRef.current.add(opKey);
    try {
      const outcome = await commitLoanRepaymentToFirebase({
        input,
        fallbackState: latestStateRef.current,
        actorName,
        actorRole,
      });

      if (outcome.ok && outcome.state) {
        latestStateRef.current = outcome.state;
        setState(outcome.state);
        saveLocalStateBackup(outcome.state, { allowOverwriteEmpty: true });
        setDbError(null);
        return {
          ok: true,
          createdRepayment: outcome.createdRepayment,
          resultingCashBalance: outcome.state.cashOnHand,
        };
      }

      if (outcome.source === 'rejected') {
        return {
          ok: false,
          error:
            outcome.error ?? 'Devolución de préstamo rechazada por validación.',
        };
      }

      const unavailableError =
        outcome.error ??
        'No se pudo sincronizar la devolución de préstamo con Firebase RTDB. Verifica tu conexión e inténtalo de nuevo.';
      setDbError(unavailableError);
      return {
        ok: false,
        error: unavailableError,
      };
    } finally {
      inFlightErpOpsRef.current.delete(opKey);
    }
  };

  const handleWithdrawSellerCommission = async (
    input: WithdrawSellerCommissionInput,
  ): Promise<{
    ok: boolean;
    error?: string;
    createdWithdrawal?: CommissionWithdrawalRecord;
    resultingSellerBalance?: number;
    resultingCashBalance?: number;
  }> => {
    const actorName = getActorName();
    const actorRole = currentUser?.role ?? 'admin';
    const opKey = input.clientOperationId
      ? `commission-withdraw-${input.clientOperationId}`
      : `withdraw-commission-${input.seller}`;
    if (inFlightErpOpsRef.current.has(opKey)) {
      return {
        ok: false,
        error:
          'Retiro de comisión en curso; espera un momento para evitar duplicados.',
      };
    }

    inFlightErpOpsRef.current.add(opKey);
    try {
      const outcome = await commitCommissionWithdrawalToFirebase({
        input,
        fallbackState: latestStateRef.current,
        actorName,
        actorRole,
      });

      if (outcome.ok && outcome.state) {
        latestStateRef.current = outcome.state;
        setState(outcome.state);
        saveLocalStateBackup(outcome.state, { allowOverwriteEmpty: true });
        setDbError(null);
        return {
          ok: true,
          createdWithdrawal: outcome.createdWithdrawal,
          resultingSellerBalance:
            outcome.state.funds.commissionsBySeller[input.seller],
          resultingCashBalance: outcome.state.cashOnHand,
        };
      }

      if (outcome.source === 'rejected') {
        return {
          ok: false,
          error:
            outcome.error ?? 'Retiro de comisión rechazado por validación.',
        };
      }

      const unavailableError =
        outcome.error ??
        'No se pudo sincronizar el retiro de comisión con Firebase RTDB. Verifica tu conexión e inténtalo de nuevo.';
      setDbError(unavailableError);
      return {
        ok: false,
        error: unavailableError,
      };
    } finally {
      inFlightErpOpsRef.current.delete(opKey);
    }
  };

  const handleRegisterCapitalInjection = async (
    input: RegisterCapitalInjectionInput,
  ): Promise<{
    ok: boolean;
    error?: string;
    createdInjection?: CapitalInjectionRecord;
    resultingCashBalance?: number;
  }> => {
    if (!checkAdminPermission('Inyección de Capital / Dinero en Caja')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    const actorName = getActorName();
    const outcome = await runAtomicErpOperation(
      'register-capital-injection',
      (current) => {
        const res = registerCapitalInjection(current, input);
        if (!res.ok) return res;
        const [firstInj, ...restInjs] = res.state.capitalInjections ?? [];
        return {
          ...res,
          state: {
            ...res.state,
            ...(firstInj
              ? {
                  capitalInjections: [
                    {
                      ...firstInj,
                      registeredBy: actorName,
                      operatorName: actorName,
                    },
                    ...restInjs,
                  ],
                }
              : {}),
            movements: stampLatestMovementActor(
              res.state.movements,
              current.movements,
              actorName,
            ),
          },
        };
      },
    );
    if (!outcome.ok) return outcome;
    return {
      ...outcome,
      createdInjection: latestStateRef.current.capitalInjections?.[0],
      resultingCashBalance: latestStateRef.current.cashOnHand,
    };
  };

  const handleReconcileCash = async (
    input: ReconcileCashInput,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Arqueo y Conciliación de Caja')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    return runAtomicErpOperation('reconcile-cash', (current) => {
      const oldCash = round2(current.cashOnHand);
      const res = reconcileCashOnHand(current, input);
      if (!res.ok) return res;
      const newCash = round2(res.state.cashOnHand);
      const diff = round2(newCash - oldCash);
      if (Math.abs(diff) <= 0.001) {
        return res;
      }
      const diffLabel =
        diff >= 0
          ? `Sobrante de $${Math.abs(diff).toFixed(2)}`
          : `Faltante de $${Math.abs(diff).toFixed(2)}`;
      const cleanReason = input.reason?.trim() || 'Arqueo físico de efectivo';
      return {
        ...res,
        state: {
          ...res.state,
          sensitiveAuditLogs: appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'ARQUEO_CAJA',
            summary: `Arqueo de caja con ajuste (${diffLabel})`,
            details: `Caja sistema: $${oldCash.toFixed(2)} -> Caja física: $${newCash.toFixed(2)} · Motivo: ${cleanReason}`,
            amountUsd: Math.abs(diff),
          }),
        },
      };
    });
  };

  const handleConvertSaleToReceivable = async (
    input: ConvertSaleToReceivableInput,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Pasar Venta de Contado a CxC')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    return runAtomicErpOperation(`sale-to-cxc-${input.saleId}`, (current) =>
      convertCashSaleToReceivable(current, {
        ...input,
        actorName: currentUser?.name,
        actorRole: currentUser?.role,
      }),
    );
  };

  const handleVoidSale = async (
    input: VoidSaleInput,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Anular Venta')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    return runAtomicErpOperation(`void-sale-${input.saleId}`, (current) =>
      voidSaleTransaction(current, {
        ...input,
        actorName: currentUser?.name,
        actorRole: currentUser?.role,
      }),
    );
  };

  const handleAdjustInventoryCount = async (
    input: AdjustInventoryCountInput,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Ajustes Manuales de Inventario')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    return runAtomicErpOperation(`adjust-count-${input.skuId}`, (current) => {
      const preItem = (current.inventory ?? []).find(
        (i) => i.id === input.skuId,
      );
      const res = adjustInventoryPhysicalCount(current, {
        ...input,
        actorName: input.actorName ?? currentUser?.name,
      });
      if (!res.ok) return res;
      const postItem = (res.state.inventory ?? []).find(
        (i) => i.id === input.skuId,
      );
      if (!preItem || !postItem || preItem.stock === postItem.stock) {
        return res;
      }
      const delta = postItem.stock - preItem.stock;
      const sign = delta > 0 ? `+${delta}` : `${delta}`;
      return {
        ...res,
        state: {
          ...res.state,
          sensitiveAuditLogs: appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'AJUSTE_INVENTARIO',
            summary: `Ajuste de conteo físico: ${preItem.model} (${preItem.version} · ${preItem.size})`,
            details: `Stock: ${preItem.stock} -> ${postItem.stock} uds (${sign}) · Motivo: ${input.reason?.trim() || 'Conteo físico'}`,
          }),
        },
      };
    });
  };

  const handleRegisterManualInventoryAdjustment = async (input: {
    adjustmentType: 'entrada' | 'salida' | 'descruce';
    skuId: string;
    quantity: number;
    reason: string;
    user?: string;
    targetSkuId?: string;
    unitCost?: number;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Ajustes Manuales de Inventario')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    const opKey = `adj-${input.skuId}-${Date.now()}`;
    return runAtomicErpOperation(opKey, (current) => {
      const actorName = input.user?.trim() || currentUser?.name;
      const preSrc = (current.inventory ?? []).find((i) => i.id === input.skuId);
      const preTgt = input.targetSkuId
        ? (current.inventory ?? []).find((i) => i.id === input.targetSkuId)
        : undefined;

      if (input.adjustmentType === 'descruce') {
        if (!input.targetSkuId) {
          return {
            ok: false,
            error: 'Selecciona una franela destino para realizar el descruce.',
            state: current,
          };
        }
        const res = performInventoryUncross(current, {
          sourceSkuId: input.skuId,
          targetSkuId: input.targetSkuId,
          quantity: input.quantity,
          reason: input.reason,
          actorName,
        });
        if (!res.ok) return res;
        const postSrc = (res.state.inventory ?? []).find(
          (i) => i.id === input.skuId,
        );
        const postTgt = (res.state.inventory ?? []).find(
          (i) => i.id === input.targetSkuId,
        );
        return {
          ...res,
          state: {
            ...res.state,
            sensitiveAuditLogs: appendAuditToLogs(
              res.state.sensitiveAuditLogs,
              {
                actionType: 'AJUSTE_INVENTARIO',
                actorName,
                summary: `Descruce de inventario: ${preSrc?.model ?? input.skuId} (${preSrc?.version ?? ''})`,
                details: `Origen ${preSrc?.size ?? ''}: ${preSrc?.stock ?? 0} -> ${postSrc?.stock ?? 0} uds (-${input.quantity}) | Destino ${preTgt?.model ?? ''} ${preTgt?.size ?? ''}: ${preTgt?.stock ?? 0} -> ${postTgt?.stock ?? 0} uds (+${input.quantity}) · Motivo: ${input.reason.trim() || 'Descruce de tallas'}`,
              },
            ),
          },
        };
      }

      const res = registerManualInventoryAdjustment(current, {
        type: input.adjustmentType,
        skuId: input.skuId,
        quantity: input.quantity,
        reason: input.reason,
        actorName,
        unitCost: input.unitCost,
      });
      if (!res.ok) return res;
      const postSrc = (res.state.inventory ?? []).find(
        (i) => i.id === input.skuId,
      );
      const typeLabel = input.adjustmentType === 'entrada' ? 'Entrada' : 'Salida';
      const signedQty =
        input.adjustmentType === 'entrada'
          ? `+${input.quantity}`
          : `-${input.quantity}`;
      return {
        ...res,
        state: {
          ...res.state,
          sensitiveAuditLogs: appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'AJUSTE_INVENTARIO',
            actorName,
            summary: `Ajuste manual (${typeLabel}): ${preSrc?.model ?? input.skuId} (${preSrc?.version ?? ''} · ${preSrc?.size ?? ''})`,
            details: `Stock: ${preSrc?.stock ?? 0} -> ${postSrc?.stock ?? 0} uds (${signedQty}) · Motivo: ${input.reason.trim() || typeLabel}`,
          }),
        },
      };
    });
  };

  const handlePerformInventoryUncross = async (input: {
    sourceSkuId: string;
    targetSkuId: string;
    quantity: number;
    reason?: string;
    user?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Descruce de Inventario')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    const opKey = `uncross-${input.sourceSkuId}-${input.targetSkuId}-${Date.now()}`;
    return runAtomicErpOperation(opKey, (current) => {
      const actorName = input.user?.trim() || currentUser?.name;
      const preSrc = (current.inventory ?? []).find(
        (i) => i.id === input.sourceSkuId,
      );
      const preTgt = (current.inventory ?? []).find(
        (i) => i.id === input.targetSkuId,
      );
      const res = performInventoryUncross(current, {
        sourceSkuId: input.sourceSkuId,
        targetSkuId: input.targetSkuId,
        quantity: input.quantity,
        reason: input.reason ?? '',
        actorName,
      });
      if (!res.ok) return res;
      const postSrc = (res.state.inventory ?? []).find(
        (i) => i.id === input.sourceSkuId,
      );
      const postTgt = (res.state.inventory ?? []).find(
        (i) => i.id === input.targetSkuId,
      );
      return {
        ...res,
        state: {
          ...res.state,
          sensitiveAuditLogs: appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'AJUSTE_INVENTARIO',
            actorName,
            summary: `Descruce de inventario: ${preSrc?.model ?? input.sourceSkuId} (${preSrc?.version ?? ''})`,
            details: `Origen ${preSrc?.size ?? ''}: ${preSrc?.stock ?? 0} -> ${postSrc?.stock ?? 0} uds (-${input.quantity}) | Destino ${preTgt?.model ?? ''} ${preTgt?.size ?? ''}: ${preTgt?.stock ?? 0} -> ${postTgt?.stock ?? 0} uds (+${input.quantity}) · Motivo: ${input.reason?.trim() || 'Descruce de auditoría'}`,
          }),
        },
      };
    });
  };

  const handleSaveAuditProgress = (
    counts: Record<string, number>,
    notes?: string,
    modelQuickCounts?: Record<string, number | null>,
  ) =>
    runAtomicErpOperation('audit-save-progress', (current) =>
      saveAuditProgress(current, counts, notes, modelQuickCounts),
    );

  const handleCloseAuditSession = async (
    counts: Record<string, number>,
    applyAdjustmentsToInventory: boolean,
    reason?: string,
    modelQuickCounts?: Record<string, number | null>,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (
      applyAdjustmentsToInventory &&
      !checkAdminPermission('Aplicar Ajustes de Auditoría al Inventario')
    ) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    const opKey = `audit-close-${Date.now()}`;
    return runAtomicErpOperation(opKey, (current) => {
      const prevAdjCount = (current.inventoryAdjustments ?? []).length;
      const res = closeAuditSession(
        current,
        counts,
        applyAdjustmentsToInventory,
        reason,
        currentUser?.name,
        modelQuickCounts,
      );
      if (!res.ok) return res;
      const addedCount =
        (res.state.inventoryAdjustments ?? []).length - prevAdjCount;
      if (!applyAdjustmentsToInventory || addedCount <= 0) {
        return res;
      }
      const newAdjs = (res.state.inventoryAdjustments ?? []).slice(0, addedCount);
      const preview = newAdjs
        .slice(0, 3)
        .map(
          (a) =>
            `${a.modelLabel} (${a.size}): ${a.previousStock} -> ${a.newStock}`,
        )
        .join(' | ');
      const suffix = newAdjs.length > 3 ? ` (+${newAdjs.length - 3} más)` : '';
      return {
        ...res,
        state: {
          ...res.state,
          sensitiveAuditLogs: appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'AJUSTE_INVENTARIO',
            summary: `Cierre de auditoría física (${addedCount} SKU ajustado${addedCount === 1 ? '' : 's'})`,
            details: `${preview}${suffix} · Motivo: ${reason?.trim() || 'Auditoría física'}`,
          }),
        },
      };
    });
  };

  const handleStartNewAuditSession = () =>
    runAtomicErpOperation('audit-start-new-session', (current) =>
      startNewAuditSession(current),
    );

  const handleApplyAuditAdjustments = async (
    input: ApplyAuditAdjustmentsInput,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Ajustes Manuales de Inventario')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    return runAtomicErpOperation('apply-audit-adjustments', (current) => {
      const prevAdjCount = (current.inventoryAdjustments ?? []).length;
      const res = applyAuditAdjustments(current, {
        ...input,
        actorName: input.actorName ?? currentUser?.name,
      });
      if (!res.ok) return res;
      const addedCount =
        (res.state.inventoryAdjustments ?? []).length - prevAdjCount;
      if (addedCount <= 0) return res;
      const newAdjs = (res.state.inventoryAdjustments ?? []).slice(0, addedCount);
      const preview = newAdjs
        .slice(0, 3)
        .map(
          (a) =>
            `${a.modelLabel} (${a.size}): ${a.previousStock} -> ${a.newStock}`,
        )
        .join(' | ');
      const suffix = newAdjs.length > 3 ? ` (+${newAdjs.length - 3} más)` : '';
      return {
        ...res,
        state: {
          ...res.state,
          sensitiveAuditLogs: appendAuditToLogs(res.state.sensitiveAuditLogs, {
            actionType: 'AJUSTE_INVENTARIO',
            actorName: input.actorName ?? currentUser?.name,
            summary: `Ajuste masivo de auditoría (${addedCount} SKU)`,
            details: `${preview}${suffix} · Motivo: ${input.reason?.trim() || 'Ajuste de auditoría'}`,
          }),
        },
      };
    });
  };

  const handleProcessReturnOrExchange = async (
    input: ProcessReturnExchangeInput,
  ): Promise<{
    ok: boolean;
    error?: string;
    createdReturn?: ReturnExchangeRecord;
  }> => {
    const actorName = getActorName();
    const opKey =
      input.clientOperationId?.trim() ||
      `ret-${input.saleId}-${input.type}-${input.returnedSkuId}`;
    const outcome = await runAtomicErpOperation(opKey, (current) => {
      const res = processReturnOrExchange(
        current,
        input,
        generalConfig.matrixParams,
      );
      if (!res.ok) return res;
      const [firstRet, ...restRets] = res.state.returns ?? [];
      return {
        ...res,
        state: {
          ...res.state,
          ...(firstRet
            ? {
                returns: [
                  {
                    ...firstRet,
                    processedBy: actorName,
                    operatorName: actorName,
                  },
                  ...restRets,
                ],
              }
            : {}),
          movements: stampLatestMovementActor(
            res.state.movements,
            current.movements,
            actorName,
          ),
        },
      };
    });
    if (!outcome.ok) return outcome;
    const createdReturn =
      (input.clientOperationId
        ? latestStateRef.current.returns?.find(
            (r) => r.clientOperationId === input.clientOperationId,
          )
        : undefined) ?? latestStateRef.current.returns?.[0];
    return {
      ...outcome,
      createdReturn,
    };
  };

  const handleDeleteAuthorizedUser = async (
    targetEmailOrId: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const opKey = `delete-user-${targetEmailOrId.trim().toLowerCase()}`;
    if (inFlightErpOpsRef.current.has(opKey)) {
      return {
        ok: false,
        error: 'Eliminación en curso; espera un momento.',
      };
    }

    const prevState = latestStateRef.current;
    const res = deleteAuthorizedUser({
      adminUser: currentUser,
      targetEmailOrId,
      stateUsers: prevState.authorizedUsers,
    });
    if (!res.ok || !res.updatedUsers || !res.deletedUser) {
      return {
        ok: false,
        error: res.error ?? 'No se pudo eliminar el usuario.',
      };
    }

    const deletedRecord = res.deletedUser;
    inFlightErpOpsRef.current.add(opKey);
    try {
      await deleteSingleAuthorizedUserFromFirebase({
        targetUser: deletedRecord,
        remainingFallbackUsers: res.updatedUsers,
      });

      const deleteAuditEntry = createSensitiveAuditEntry({
        actionType: 'GESTION_USUARIO_CONFIG',
        actorName: currentUser?.name?.trim() || 'Jesús César',
        actorRole: currentUser?.role ?? 'admin',
        summary: `Usuario eliminado en Configuración (${deletedRecord.name})`,
        details: `Acceso revocado: ${deletedRecord.email} (${deletedRecord.role === 'admin' ? 'Admin' : 'Socio'}) -> Eliminado`,
      });
      const nextState: AppState = {
        ...latestStateRef.current,
        authorizedUsers: res.updatedUsers,
        sensitiveAuditLogs: appendSensitiveAuditLog(
          latestStateRef.current.sensitiveAuditLogs,
          deleteAuditEntry,
        ),
      };
      latestStateRef.current = nextState;
      setState(nextState);
      saveLocalStateBackup(nextState, { allowOverwriteEmpty: true });
      saveAuthorizedUsersToStorage(res.updatedUsers);
      persistSensitiveAuditEntryNonBlocking(deleteAuditEntry);
      setDbError(null);
      return { ok: true };
    } catch (err: unknown) {
      const message = formatFirebaseError(err);
      setDbError(message);
      return { ok: false, error: message };
    } finally {
      inFlightErpOpsRef.current.delete(opKey);
    }
  };

  const handleEditAuthorizedUserEmail = async (params: {
    userId?: string;
    oldEmail: string;
    newEmail: string;
    requirePasswordActivation?: boolean;
  }): Promise<{
    ok: boolean;
    error?: string;
    updatedUser?: AuthorizedUserRecord;
  }> => {
    const opKey = `edit-user-email-${params.userId ?? params.oldEmail.trim().toLowerCase()}`;
    if (inFlightErpOpsRef.current.has(opKey)) {
      return {
        ok: false,
        error: 'Actualización en curso; espera un momento.',
      };
    }

    const prevState = latestStateRef.current;
    const res = updateAuthorizedUserEmail({
      adminUser: currentUser,
      userId: params.userId,
      oldEmail: params.oldEmail,
      newEmail: params.newEmail,
      requirePasswordActivation: params.requirePasswordActivation,
      stateUsers: prevState.authorizedUsers,
    });
    if (!res.ok || !res.updatedUsers || !res.updatedUser) {
      return {
        ok: false,
        error: res.error ?? 'No se pudo actualizar el correo del usuario.',
      };
    }

    const updatedRecord = res.updatedUser;
    inFlightErpOpsRef.current.add(opKey);
    try {
      await saveSingleAuthorizedUserToFirebase(updatedRecord, {
        oldEmail: params.oldEmail,
        fallbackUsers: res.updatedUsers,
      });

      const emailAuditEntry = createSensitiveAuditEntry({
        actionType: 'GESTION_USUARIO_CONFIG',
        actorName: currentUser?.name?.trim() || 'Jesús César',
        actorRole: currentUser?.role ?? 'admin',
        summary: `Correo de usuario actualizado (${updatedRecord.name})`,
        details: `${params.oldEmail.trim().toLowerCase()} -> ${updatedRecord.email}${params.requirePasswordActivation ? ' · Reactivación OTP solicitada' : ''}`,
      });
      const nextState: AppState = {
        ...latestStateRef.current,
        authorizedUsers: res.updatedUsers,
        sensitiveAuditLogs: appendSensitiveAuditLog(
          latestStateRef.current.sensitiveAuditLogs,
          emailAuditEntry,
        ),
      };
      latestStateRef.current = nextState;
      setState(nextState);
      saveLocalStateBackup(nextState, { allowOverwriteEmpty: true });
      saveAuthorizedUsersToStorage(res.updatedUsers);
      persistSensitiveAuditEntryNonBlocking(emailAuditEntry);

      if (
        currentUser &&
        (currentUser.id === updatedRecord.id ||
          currentUser.email.toLowerCase() ===
            params.oldEmail.trim().toLowerCase())
      ) {
        const refreshedSession: ERPUser = {
          ...currentUser,
          email: updatedRecord.email,
          name: updatedRecord.name,
          role: updatedRecord.role,
        };
        storeActiveUser(refreshedSession);
        setCurrentUser(refreshedSession);
      }

      setDbError(null);
      return { ok: true, updatedUser: updatedRecord };
    } catch (err: unknown) {
      const message = formatFirebaseError(err);
      setDbError(message);
      return { ok: false, error: message };
    } finally {
      inFlightErpOpsRef.current.delete(opKey);
    }
  };

  const handleAttachSaleCalendarMetadata = useCallback(
    (saleId: string, eventId: string, htmlLink?: string) => {
      const optimisticNext = attachSaleCalendarMetadata(
        latestStateRef.current,
        saleId,
        eventId,
        htmlLink,
      );
      latestStateRef.current = optimisticNext;
      setState(optimisticNext);
      saveLocalStateBackup(optimisticNext, { allowOverwriteEmpty: true });
      void transactErpState(
        (current) => ({
          ok: true,
          state: attachSaleCalendarMetadata(current, saleId, eventId, htmlLink),
        }),
        optimisticNext,
      ).then((outcome) => {
        if (outcome.ok && outcome.state) {
          latestStateRef.current = outcome.state;
          setState(outcome.state);
          saveLocalStateBackup(outcome.state, { allowOverwriteEmpty: true });
          setDbError(null);
        } else if (!outcome.ok && outcome.error) {
          setDbError(outcome.error);
        }
      });
    },
    [],
  );

  const handleAttachPurchaseCalendarMetadata = useCallback(
    (batchId: string, eventId: string, htmlLink?: string) => {
      const optimisticNext = attachPurchaseBatchCalendarMetadata(
        latestStateRef.current,
        batchId,
        eventId,
        htmlLink,
      );
      latestStateRef.current = optimisticNext;
      setState(optimisticNext);
      saveLocalStateBackup(optimisticNext, { allowOverwriteEmpty: true });
      void transactErpState(
        (current) => ({
          ok: true,
          state: attachPurchaseBatchCalendarMetadata(
            current,
            batchId,
            eventId,
            htmlLink,
          ),
        }),
        optimisticNext,
      ).then((outcome) => {
        if (outcome.ok && outcome.state) {
          latestStateRef.current = outcome.state;
          setState(outcome.state);
          saveLocalStateBackup(outcome.state, { allowOverwriteEmpty: true });
          setDbError(null);
        } else if (!outcome.ok && outcome.error) {
          setDbError(outcome.error);
        }
      });
    },
    [],
  );

  const handleBulkUpdateInventoryModel = async (
    input: BulkUpdateInventoryModelInput,
  ): Promise<BulkUpdateInventoryModelResult> => {
    const normSp = (v: string) => (v || '').replace(/\s+/g, ' ').trim();
    const cleanNewName = normSp(input.newModelName);
    if (!cleanNewName) {
      return { ok: false, error: 'Ingresa el nombre o descripción del modelo.' };
    }

    const cleanPlayer = normSp(input.newPlayer);
    const composedModel = cleanPlayer
      ? cleanNewName.toLowerCase().endsWith(cleanPlayer.toLowerCase())
        ? cleanNewName
        : `${cleanNewName} · ${cleanPlayer}`
      : cleanNewName;
    const cleanTeam = normSp(input.newTeam);
    const cleanVersion = normalizeVersionDisplay(input.newVersion);
    const cleanSalePrice =
      typeof input.newSalePrice === 'number' &&
      Number.isFinite(input.newSalePrice) &&
      input.newSalePrice > 0
        ? round2(input.newSalePrice)
        : undefined;

    const origVerNorm = normalizeVersionDisplay(input.originalVersion);
    const origIdentityKey = getModelIdentityKey({
      model: input.originalModel,
      version: origVerNorm,
      player: input.originalPlayer,
    });
    const newIdentityKey = getModelIdentityKey({
      model: composedModel,
      version: cleanVersion,
    });

    const rawPhoto = input.newPhotoUrl.trim();
    let normalizedPhoto = '';
    if (rawPhoto) {
      const parsedImages = parseCatalogImageList(rawPhoto);
      normalizedPhoto =
        parsedImages.length > 1
          ? parsedImages.join('\n')
          : parsedImages[0] ?? normalizarUrlImagen(rawPhoto);
    }

    let updatedCount = 0;
    let updatedTransitCount = 0;
    const opKey = `bulk-model-edit-${Date.now()}`;

    const res = await runAtomicErpOperation(opKey, (current) => {
      updatedCount = 0;
      updatedTransitCount = 0;

      const matchingPrevItems = (current.inventory ?? []).filter(
        (item) =>
          getModelIdentityKey({
            model: item.model,
            version: item.version,
          }) === origIdentityKey,
      );

      if (matchingPrevItems.length === 0) {
        return {
          ok: false,
          error:
            'No se encontraron registros activos para este modelo en el inventario.',
          state: current,
        };
      }

      const baselineItem = matchingPrevItems[0];
      const baselineTeam = baselineItem.team;
      const baselineModel = baselineItem.model;
      const baselineVersion = normalizeVersionDisplay(baselineItem.version);
      const baselinePrice = round2(baselineItem.salePrice);
      const baselinePhoto =
        baselineItem.imageUrl ??
        Object.entries(current.catalogPhotos ?? {}).find(
          ([k]) => canonicalizeCatalogKey(k) === origIdentityKey,
        )?.[1] ??
        '';

      const nextInventory = (current.inventory ?? []).map((item) => {
        const itemIdentityKey = getModelIdentityKey({
          model: item.model,
          version: item.version,
        });
        if (itemIdentityKey !== origIdentityKey) return item;
        updatedCount += 1;
        const { imageUrl: _prevImg, ...baseItem } = item;
        return {
          ...baseItem,
          team: cleanTeam || item.team,
          model: composedModel,
          version: cleanVersion,
          ...(cleanSalePrice !== undefined ? { salePrice: cleanSalePrice } : {}),
          ...(normalizedPhoto ? { imageUrl: normalizedPhoto } : {}),
        };
      });

      const remainingUseOldKey = nextInventory.some(
        (it) =>
          getModelIdentityKey({ model: it.model, version: it.version }) ===
          origIdentityKey,
      );

      const nextCatalogPhotos = { ...(current.catalogPhotos ?? {}) };
      if (origIdentityKey !== newIdentityKey && !remainingUseOldKey) {
        for (const existingKey of Object.keys(nextCatalogPhotos)) {
          if (canonicalizeCatalogKey(existingKey) === origIdentityKey) {
            delete nextCatalogPhotos[existingKey];
          }
        }
      }

      for (const existingKey of Object.keys(nextCatalogPhotos)) {
        if (canonicalizeCatalogKey(existingKey) === newIdentityKey) {
          delete nextCatalogPhotos[existingKey];
        }
      }
      if (normalizedPhoto) {
        nextCatalogPhotos[newIdentityKey] = normalizedPhoto;
      }

      const nextCatalogKeywords = { ...(current.catalogKeywords ?? {}) };
      if (origIdentityKey !== newIdentityKey && !remainingUseOldKey) {
        for (const existingKey of Object.keys(nextCatalogKeywords)) {
          if (canonicalizeCatalogKey(existingKey) === origIdentityKey) {
            const kw = nextCatalogKeywords[existingKey];
            delete nextCatalogKeywords[existingKey];
            if (kw && !nextCatalogKeywords[newIdentityKey]) {
              nextCatalogKeywords[newIdentityKey] = kw;
            }
          }
        }
      }

      let nextPurchaseBatches = current.purchaseBatches ?? [];
      if (input.updateTransitBatches) {
        nextPurchaseBatches = nextPurchaseBatches.map((batch) => {
          if (batch.status !== 'EN TRÁNSITO') return batch;
          let batchChanged = false;
          const nextItems = (batch.items ?? []).map((bi) => {
            const biIdentityKey = getModelIdentityKey({
              model: bi.model,
              version: bi.version,
            });
            if (biIdentityKey !== origIdentityKey) return bi;
            batchChanged = true;
            updatedTransitCount += 1;
            const { imageUrl: _prevBiImg, ...baseBi } = bi;
            return {
              ...baseBi,
              team: cleanTeam || bi.team,
              model: composedModel,
              version: cleanVersion,
              ...(normalizedPhoto ? { imageUrl: normalizedPhoto } : {}),
            };
          });
          return batchChanged ? { ...batch, items: nextItems } : batch;
        });
      }

      const diffParts: string[] = [];
      if (baselineModel !== composedModel) {
        diffParts.push(`Modelo: "${baselineModel}" -> "${composedModel}"`);
      }
      if (cleanTeam && baselineTeam !== cleanTeam) {
        diffParts.push(`Equipo: "${baselineTeam}" -> "${cleanTeam}"`);
      }
      if (baselineVersion !== cleanVersion) {
        diffParts.push(`Versión: ${baselineVersion} -> ${cleanVersion}`);
      }
      if (cleanSalePrice !== undefined && Math.abs(baselinePrice - cleanSalePrice) > 0.001) {
        diffParts.push(`PVP: $${baselinePrice.toFixed(2)} -> $${cleanSalePrice.toFixed(2)}`);
      }
      if (baselinePhoto !== normalizedPhoto) {
        diffParts.push(
          `Foto: ${baselinePhoto ? 'Anterior' : 'Sin foto'} -> ${normalizedPhoto ? 'Actualizada' : 'Sin foto'}`,
        );
      }
      if (input.updateTransitBatches && updatedTransitCount > 0) {
        diffParts.push(`En tránsito actualizados: ${updatedTransitCount} línea(s)`);
      }
      if (diffParts.length === 0) {
        diffParts.push(`Sin cambios de valores (${composedModel} · ${updatedCount} SKUs)`);
      }

      return {
        ok: true,
        state: {
          ...current,
          inventory: nextInventory,
          catalogPhotos: nextCatalogPhotos,
          catalogKeywords: nextCatalogKeywords,
          ...(input.updateTransitBatches
            ? { purchaseBatches: nextPurchaseBatches }
            : {}),
          sensitiveAuditLogs: appendAuditToLogs(current.sensitiveAuditLogs, {
            actionType: 'EDICION_BLOQUE_MODELO',
            summary: `Edición en bloque: ${composedModel} (${updatedCount} talla${updatedCount === 1 ? '' : 's'})`,
            details: diffParts.join(' · '),
            ...(cleanSalePrice !== undefined &&
            Math.abs(baselinePrice - cleanSalePrice) > 0.001
              ? { amountUsd: cleanSalePrice }
              : {}),
          }),
        },
      };
    });

    return {
      ok: res.ok,
      updatedCount,
      updatedTransitCount,
      error: res.error,
    };
  };

  const handleResetBaselineData = () => {
    if (!checkAdminPermission('Restablecimiento de Fábrica')) return;
    void resetBaselineStateInFirebase()
      .then((fresh) => {
        setState(fresh);
        setDbError(null);
      })
      .catch((err: unknown) => {
        setDbError(formatFirebaseError(err));
      });
  };

  const handleResetDemoData = () => {
    if (!checkAdminPermission('Restablecimiento de Catálogo Demo')) return;
    void resetErpStateInFirebase()
      .then((fresh) => {
        setState(fresh);
        setDbError(null);
      })
      .catch((err: unknown) => {
        setDbError(formatFirebaseError(err));
      });
  };

  const handleApplyImportedState = async (
    nextState: AppState,
    importMeta?: BulkImportMetaPayload,
  ) => {
    if (!checkAdminPermission('Cargas Masivas de Datos')) return;
    const nowIso = new Date().toISOString();
    const prevBulkImports = latestStateRef.current.bulkImports ?? [];
    const newImportEntry: BulkImportRecord[] = importMeta
      ? [
          {
            id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            ...importMeta,
            userName: currentUser?.name ?? 'Admin',
            createdAt: nowIso,
          },
        ]
      : [];
    const mergedBulkImports = [
      ...newImportEntry,
      ...(nextState.bulkImports ?? []),
      ...prevBulkImports,
    ];
    const seenBulkIds = new Set<string>();
    const deduplicatedBulkImports: BulkImportRecord[] = [];
    for (const record of mergedBulkImports) {
      if (!record?.id || seenBulkIds.has(record.id)) continue;
      seenBulkIds.add(record.id);
      deduplicatedBulkImports.push(record);
    }
    const cleanNext: AppState = {
      ...nextState,
      bulkImports: deduplicatedBulkImports,
      userPurgedEmpty: false,
      isExplicitDemo: false,
    };
    saveLocalStateBackup(cleanNext, { allowOverwriteEmpty: true });
    latestStateRef.current = cleanNext;
    setState(cleanNext);
    await writeErpState(cleanNext);
    setDbError(null);
  };

  const handleCommitBulkState = async (
    nextState: AppState,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Cargas Masivas de Datos')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    const cleanNext: AppState = {
      ...nextState,
      userPurgedEmpty: false,
      isExplicitDemo: false,
    };
    saveLocalStateBackup(cleanNext, { allowOverwriteEmpty: true });
    latestStateRef.current = cleanNext;
    setState(cleanNext);
    await writeErpState(cleanNext);
    setDbError(null);
    return { ok: true };
  };

  const handleBulkRegisterTransitBatches = async (payload: {
    batches: RegisterImportBatchInput[];
    importRecord: BulkImportRecord;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!checkAdminPermission('Cargas Masivas de Datos')) {
      return {
        ok: false,
        error: 'Acceso restringido: Solo Administrador Principal (Jesús César)',
      };
    }
    const opKey = `bulk-transit-${payload.importRecord.id}`;
    return runAtomicErpOperation(opKey, (current) => {
      let working = current;
      for (const batchInput of payload.batches) {
        const beforeBatch = working;
        const res = registerImportBatch(working, {
          ...batchInput,
          totalFreightCost: 0,
          isDirectReception: false,
          actorName: batchInput.actorName ?? currentUser?.name,
        });
        if (!res.ok) {
          return {
            ok: false,
            error: `Lote "${batchInput.referenceName}": ${res.error ?? 'Error al registrar pedido En Tránsito.'}`,
            state: current,
          };
        }
        working = propagateModelPhotosAfterBatchMutation(res.state, {
          targetBatch: res.createdBatch,
          priorState: beforeBatch,
        });
      }
      return {
        ok: true,
        state: {
          ...working,
          bulkImports: [payload.importRecord, ...(working.bulkImports ?? [])],
          userPurgedEmpty: false,
          isExplicitDemo: false,
        },
      };
    });
  };

  const handlePurgeGhostData = async () => {
    if (!checkAdminPermission('Borrado de Fábrica y Purgado')) return;
    const clean = await purgeAllDataInFirebase(
      state.exchangeRates.bcv,
      state.exchangeRates.usdt,
      state.exchangeRates.source,
    );
    latestStateRef.current = clean;
    setState(clean);
    setDbError(null);
  };

  const handleToggleCatalogEnabled = useCallback((enabled: boolean) => {
    const next: AppState = {
      ...latestStateRef.current,
      catalogEnabled: enabled,
    };
    latestStateRef.current = next;
    setState(next);
    saveLocalStateBackup(next, { allowOverwriteEmpty: true });
    void updateErpState({ catalogEnabled: enabled })
      .then(() => setDbError(null))
      .catch((err: unknown) => {
        setDbError(formatFirebaseError(err));
      });
  }, []);

  const handleSaveCatalogPhoto = useCallback(
    (modelKey: string, photoUrl: string) => {
      if (!modelKey || !photoUrl) return;
      const optimisticNext = applyCatalogPhotoMutation(latestStateRef.current, {
        modelKey,
        photoUrl,
      });
      latestStateRef.current = optimisticNext;
      setState(optimisticNext);
      saveLocalStateBackup(optimisticNext, { allowOverwriteEmpty: true });
      void transactErpState(
        (current) => ({
          ok: true,
          state: applyCatalogPhotoMutation(current, { modelKey, photoUrl }),
        }),
        optimisticNext,
      ).then((outcome) => {
        if (outcome.ok && outcome.state) {
          latestStateRef.current = outcome.state;
          setState(outcome.state);
          saveLocalStateBackup(outcome.state, { allowOverwriteEmpty: true });
          setDbError(null);
        } else if (!outcome.ok && outcome.error) {
          setDbError(outcome.error);
        }
      });
    },
    [],
  );

  const handleRemoveCatalogPhoto = useCallback((modelKey: string) => {
    if (!modelKey) return;
    const optimisticNext = applyCatalogPhotoMutation(latestStateRef.current, {
      modelKey,
      photoUrl: '',
    });
    latestStateRef.current = optimisticNext;
    setState(optimisticNext);
    saveLocalStateBackup(optimisticNext, { allowOverwriteEmpty: true });
    void transactErpState(
      (current) => ({
        ok: true,
        state: applyCatalogPhotoMutation(current, { modelKey, photoUrl: '' }),
      }),
      optimisticNext,
    ).then((outcome) => {
      if (outcome.ok && outcome.state) {
        latestStateRef.current = outcome.state;
        setState(outcome.state);
        saveLocalStateBackup(outcome.state, { allowOverwriteEmpty: true });
        setDbError(null);
      } else if (!outcome.ok && outcome.error) {
        setDbError(outcome.error);
      }
    });
  }, []);

  const handleSaveCatalogKeywords = useCallback(
    (modelKey: string, keywords: string) => {
      if (!modelKey) return;
      const safeModelKey = sanitizeFirebaseCatalogKey(modelKey);
      const updated = { ...(latestStateRef.current.catalogKeywords ?? {}) };
      delete updated[modelKey];
      delete updated[safeModelKey];
      for (const existingKey of Object.keys(updated)) {
        if (sanitizeFirebaseCatalogKey(existingKey) === safeModelKey) {
          delete updated[existingKey];
        }
      }
      const trimmed = keywords.trim();
      if (trimmed) {
        updated[safeModelKey] = trimmed;
      }
      const next: AppState = {
        ...latestStateRef.current,
        catalogKeywords: updated,
      };
      latestStateRef.current = next;
      setState(next);
      saveLocalStateBackup(next, { allowOverwriteEmpty: true });
      void updateErpState({ catalogKeywords: updated })
        .then(() => setDbError(null))
        .catch((err: unknown) => {
          setDbError(formatFirebaseError(err));
        });
    },
    [],
  );

  const handleExitPublicCatalogToLogin = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', `${window.location.origin}/`);
    }
    setIsCatalogPreview(false);
    setIsPublicCatalogRoute(false);
  }, []);

  if (isPublicCatalogRoute || isCatalogPreview) {
    if (isPublicCatalogRoute && isHydratingDb) {
      return (
        <div className="erp-catalog-shell flex min-h-screen flex-col items-center justify-center gap-3 bg-[#060B16] p-6 text-center text-slate-100">
          <Loader2
            className="h-8 w-8 animate-spin text-blue-400"
            aria-hidden="true"
          />
          <p className="font-display text-base font-semibold text-white">
            Cargando Catálogo Oficial X4SPORT...
          </p>
        </div>
      );
    }

    return (
      <PublicCatalogView
        state={state}
        playerComboSettings={playerComboSettings}
        isPreviewMode={isCatalogPreview && !isPublicCatalogRoute}
        onExitPreview={() => setIsCatalogPreview(false)}
        onGoToPartnerLogin={
          isPublicCatalogRoute ? handleExitPublicCatalogToLogin : undefined
        }
      />
    );
  }

  if (!currentUser) {
    return (
      <div className="erp-auth-shell min-h-screen bg-slate-50 text-slate-900 dark:bg-[#060B16] dark:text-slate-100 flex flex-col items-center justify-center relative">
        <div className="fixed top-4 right-4 z-40">
          <ThemeSelector
            value={themePreference}
            onChange={setThemePreference}
            showLabels="xl"
            testIdPrefix="login-theme-selector"
          />
        </div>
        {loginToast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-[#071913]/95 backdrop-blur-md px-4 py-3 text-xs font-semibold text-emerald-200 shadow-2xl transition-all duration-300 animate-in fade-in slide-in-from-top-2"
          >
            <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{loginToast}</span>
            <button
              type="button"
              onClick={() => setLoginToast(null)}
              className="ml-2 text-emerald-400/70 hover:text-emerald-200 p-0.5 rounded"
              aria-label="Cerrar notificación"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {connectionStatus === 'offline' && (
          <div
            role="status"
            aria-live="assertive"
            data-testid="offline-connection-banner"
            className={`fixed right-5 z-50 flex items-center gap-2.5 rounded-xl border border-red-500/45 bg-[#1f0a0a]/95 backdrop-blur-md px-4 py-3 text-xs text-red-100 shadow-2xl transition-all duration-300 animate-in fade-in slide-in-from-top-2 ${
              loginToast ? 'top-20' : 'top-5'
            }`}
          >
            <WifiOff className="h-4 w-4 text-red-400 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-bold text-red-100 leading-tight">Sin conexión</p>
              <p className="mt-0.5 text-[11px] font-medium text-red-200/85 leading-snug">
                No hay acceso a internet · Verifica tu red para sincronizar
              </p>
            </div>
          </div>
        )}
        {restrictedToast && (
          <div
            role="alert"
            className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-[#1f1504]/95 backdrop-blur-md px-4 py-3 text-xs font-semibold text-amber-200 shadow-2xl transition-all duration-300 animate-in fade-in slide-in-from-top-2 max-w-md text-center"
          >
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>{restrictedToast}</span>
            <button
              type="button"
              onClick={() => setRestrictedToast(null)}
              className="ml-2 text-amber-400/70 hover:text-amber-200 p-0.5 rounded shrink-0"
              aria-label="Cerrar alerta"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {sessionExpiredNotice && (
          <div
            role="alert"
            data-testid="session-expired-notice"
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2.5 rounded-xl border border-amber-500/45 bg-[#1f1504]/95 backdrop-blur-md px-4 py-3 text-xs font-semibold text-amber-200 shadow-2xl max-w-md text-center"
          >
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>{sessionExpiredNotice}</span>
            <button
              type="button"
              onClick={() => setSessionExpiredNotice(null)}
              className="ml-2 text-amber-400/70 hover:text-amber-200 p-0.5 rounded shrink-0"
              aria-label="Cerrar aviso de sesión"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        <LoginModal
          onLoginSuccess={handleLoginSuccess}
          authorizedUsers={state.authorizedUsers}
          onUpdateAuthorizedUsers={handleUpdateAuthorizedUsers}
          otpEmailConfig={generalConfig.otpEmailConfig}
        />
      </div>
    );
  }

  return (
    <div className="erp-admin-shell min-h-screen bg-slate-50 text-slate-900 dark:bg-[#060B16] dark:text-slate-100 flex relative">
      {loginToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-[#071913]/95 backdrop-blur-md px-4 py-3 text-xs font-semibold text-emerald-200 shadow-2xl transition-all duration-300 animate-in fade-in slide-in-from-top-2"
        >
          <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{loginToast}</span>
          <button
            type="button"
            onClick={() => setLoginToast(null)}
            className="ml-2 text-emerald-400/70 hover:text-emerald-200 p-0.5 rounded"
            aria-label="Cerrar notificación"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {connectionStatus === 'offline' && (
        <div
          role="status"
          aria-live="assertive"
          data-testid="offline-connection-banner"
          className={`fixed right-5 z-50 flex items-center gap-2.5 rounded-xl border border-red-500/45 bg-[#1f0a0a]/95 backdrop-blur-md px-4 py-3 text-xs text-red-100 shadow-2xl transition-all duration-300 animate-in fade-in slide-in-from-top-2 ${
            loginToast ? 'top-20' : 'top-5'
          }`}
        >
          <WifiOff className="h-4 w-4 text-red-400 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-bold text-red-100 leading-tight">Sin conexión</p>
            <p className="mt-0.5 text-[11px] font-medium text-red-200/85 leading-snug">
              No hay acceso a internet · Verifica tu red para sincronizar
            </p>
          </div>
        </div>
      )}
      {restrictedToast && (
        <div
          role="alert"
          className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-[#1f1504]/95 backdrop-blur-md px-4 py-3 text-xs font-semibold text-amber-200 shadow-2xl transition-all duration-300 animate-in fade-in slide-in-from-top-2 max-w-md text-center"
        >
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <span>{restrictedToast}</span>
          <button
            type="button"
            onClick={() => setRestrictedToast(null)}
            className="ml-2 text-amber-400/70 hover:text-amber-200 p-0.5 rounded shrink-0"
            aria-label="Cerrar alerta"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <Sidebar
        activeSubModule={activeSubModule}
        isCollapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        currentUser={currentUser}
        isSynced={isSynced}
        storeName={generalConfig.brandIdentity.storeName}
        themePreference={themePreference}
        onChangeThemePreference={setThemePreference}
        guideBubbleEnabled={guideBubbleEnabled}
        onToggleGuideBubble={handleToggleGuideBubble}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectSubModule={handleSelectSubModule}
        onLogout={handleLogout}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          moduleLabel={breadcrumb.moduleLabel}
          subModuleLabel={breadcrumb.subModuleLabel}
          currentUser={currentUser}
          connectionStatus={connectionStatus}
          alerts={activeAlerts}
          alertThresholds={generalConfig.alertThresholds}
          seenAlertIds={effectiveSeenAlertIds}
          onToggleAlertSeen={handleToggleAlertSeen}
          onMarkAllAlertsSeen={handleMarkAllAlertsSeen}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onNavigateAlert={handleNavigateAlert}
          onOpenChangePassword={() => setIsChangePasswordOpen(true)}
        />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {showBiometricBanner && currentUser && (
            <div
              data-testid="biometric-activation-banner"
              className="mb-5 flex flex-col gap-3 rounded-xl border border-sky-400/35 bg-[#0D1526] px-4 py-3.5 text-xs text-slate-200 shadow-lg sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 rounded-lg bg-[#38bdf8]/15 p-2 text-[#38bdf8] shrink-0">
                  <Fingerprint className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="font-semibold text-white">
                    Activa el ingreso con huella o Face ID en este teléfono
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    La huella se guarda solo en este dispositivo para ingresar en 1 toque sin reescribir tu contraseña.
                  </p>
                  {biometricBannerError && (
                    <p className="mt-1 text-[11px] font-medium text-red-300">
                      {biometricBannerError}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="btn-dismiss-biometric-banner"
                  onClick={() => {
                    dismissBiometricBanner();
                    setShowBiometricBanner(false);
                  }}
                  className="min-h-[36px] rounded-lg border border-slate-700 bg-[#080E1C] px-3 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  Ahora no
                </button>
                <button
                  type="button"
                  data-testid="btn-activate-biometric-banner"
                  disabled={isActivatingBiometricBanner}
                  onClick={async () => {
                    setIsActivatingBiometricBanner(true);
                    setBiometricBannerError(null);
                    try {
                      const result = await registerDeviceBiometric({
                        id: currentUser.id,
                        name: currentUser.name,
                        username: currentUser.email,
                      });
                      if (!result.ok) {
                        setBiometricBannerError(result.error);
                        return;
                      }
                      setShowBiometricBanner(false);
                      setLoginToast(
                        `Huella activada en este dispositivo para ${result.data.userName}.`,
                      );
                    } finally {
                      setIsActivatingBiometricBanner(false);
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#38bdf8] hover:bg-sky-300 px-3.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors disabled:opacity-60"
                >
                  <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isActivatingBiometricBanner ? 'Activando...' : 'Activar huella'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {dbError && (
            <div
              role="alert"
              className="mb-6 flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{dbError}</span>
            </div>
          )}

          {isHydratingDb ? (
            <div
              className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-[#0D1526] p-8 text-center"
              role="status"
            >
              <Loader2 className="h-7 w-7 animate-spin text-blue-400" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-200">
                Cargando datos sincronizados de X4SPORT...
              </p>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  state={state}
                  rateSync={rateSync}
                  lowStockThreshold={generalConfig.alertThresholds.lowStockThreshold}
                  onSyncRatesFromApi={syncRatesFromApi}
                  onUpdateRates={handleUpdateRates}
                  onNavigate={handleNavigateTab}
                />
              )}

              {activeTab === 'ventas' && activeSubModule === 'ventas-clientes' && (
                <CustomersView
                  state={state}
                  onSaveCustomer={handleSaveCustomerFromDirectory}
                  onNavigateSubModule={handleSelectSubModule}
                />
              )}

              {activeTab === 'ventas' && activeSubModule !== 'ventas-clientes' && (
                <SalesView
                  state={state}
                  currentUser={currentUser}
                  activeSection={
                    activeSubModule === 'ventas-historial'
                      ? 'historial'
                      : 'registrar'
                  }
                  matrixParams={generalConfig.matrixParams}
                  brandIdentity={generalConfig.brandIdentity}
                  playerComboSettings={playerComboSettings}
                  calendarAuth={calendarAuth}
                  onConnectGoogleCalendar={handleConnectGoogleCalendar}
                  onDisconnectGoogleCalendar={handleDisconnectGoogleCalendar}
                  onCalendarAuthExpired={handleCalendarAuthExpired}
                  onAttachSaleCalendarMetadata={handleAttachSaleCalendarMetadata}
                  onRegisterMultiSale={handleRegisterMultiSale}
                  onSaveCustomerProfile={handleSaveCustomerProfile}
                  onConvertSaleToReceivable={handleConvertSaleToReceivable}
                  onVoidSale={handleVoidSale}
                  onNavigateToReturn={handleNavigateToReturnForSale}
                />
              )}

              {activeTab === 'devoluciones' && (
                <ReturnsView
                  state={state}
                  currentUser={currentUser}
                  brandIdentity={generalConfig.brandIdentity}
                  preselectedSaleId={preselectedReturnSaleId}
                  onConsumePreselectedSale={handleConsumePreselectedReturnSale}
                  onProcessReturnOrExchange={handleProcessReturnOrExchange}
                />
              )}

              {activeTab === 'inventario' && activeSubModule === 'inventario-movimientos' && (
                <InventoryMovementsView
                  state={state}
                  currentUser={currentUser}
                  brandIdentity={generalConfig.brandIdentity}
                  matrixParams={generalConfig.matrixParams}
                  initialCategoryFilter={movementsPresetCategory}
                  onConsumeInitialCategoryFilter={handleConsumeMovementsPresetCategory}
                  onOpenTransferView={() => handleSelectSubModule('inventario-traslados')}
                  onExecuteWarehouseTransfer={handleExecuteWarehouseTransfer}
                />
              )}

              {activeTab === 'inventario' && activeSubModule === 'inventario-traslados' && (
                <WarehouseTransferView
                  state={state}
                  currentUser={currentUser}
                  brandIdentity={generalConfig.brandIdentity}
                  onSubmitTransfer={handleExecuteWarehouseTransfer}
                  onNavigateToMovements={handleNavigateToMovementsTransfers}
                />
              )}

              {activeTab === 'inventario' && activeSubModule === 'inventario-reposicion' && (
                <RestockAdvisorView state={state} />
              )}

              {activeTab === 'inventario' &&
                activeSubModule !== 'inventario-movimientos' &&
                activeSubModule !== 'inventario-traslados' &&
                activeSubModule !== 'inventario-reposicion' && (
                <InventoryView
                  state={state}
                  lowStockThreshold={generalConfig.alertThresholds.lowStockThreshold}
                  onBulkUpdateModel={handleBulkUpdateInventoryModel}
                />
              )}

              {activeTab === 'auditoria' && activeSubModule === 'inventario-ajustes' && (
                <AdjustmentsView
                  state={state}
                  currentUser={currentUser}
                  onRegisterAdjustment={handleRegisterManualInventoryAdjustment}
                  onPerformUncross={handlePerformInventoryUncross}
                />
              )}

              {activeTab === 'auditoria' && activeSubModule !== 'inventario-ajustes' && (
                <AuditView
                  state={state}
                  currentUser={currentUser}
                  onSaveProgress={handleSaveAuditProgress}
                  onCloseAuditSession={handleCloseAuditSession}
                  onStartNewAuditSession={handleStartNewAuditSession}
                  onPerformUncross={handlePerformInventoryUncross}
                />
              )}

              {activeTab === 'compras' && (
                <PurchasesView
                  state={state}
                  currentUser={currentUser}
                  brandIdentity={generalConfig.brandIdentity}
                  activeSection={
                    activeSubModule === 'compras-transito'
                      ? 'transit'
                      : 'create'
                  }
                  alertThresholds={generalConfig.alertThresholds}
                  calendarAuth={calendarAuth}
                  onConnectGoogleCalendar={handleConnectGoogleCalendar}
                  onDisconnectGoogleCalendar={handleDisconnectGoogleCalendar}
                  onCalendarAuthExpired={handleCalendarAuthExpired}
                  onAttachPurchaseCalendarMetadata={
                    handleAttachPurchaseCalendarMetadata
                  }
                  onRegisterImportBatch={handleRegisterImportBatch}
                  onReceiveImportBatch={handleReceiveImportBatch}
                />
              )}

              {activeTab === 'finanzas' && activeSubModule === 'ventas-cxc' && (
                <ReceivablesView
                  state={state}
                  currentUser={currentUser}
                  brandIdentity={generalConfig.brandIdentity}
                  receivableOverdueDays={generalConfig.alertThresholds.receivableOverdueDays}
                  onCollectReceivable={handleCollectReceivable}
                  onRevertReceivablePayment={handleRevertReceivablePayment}
                />
              )}

              {activeTab === 'finanzas' && activeSubModule !== 'ventas-cxc' && (
                <FinanceView
                  state={state}
                  currentUser={currentUser}
                  brandIdentity={generalConfig.brandIdentity}
                  activeSection={
                    activeSubModule === 'finanzas-gastos'
                      ? 'gastos'
                      : activeSubModule === 'finanzas-socios'
                        ? 'socios'
                        : activeSubModule === 'finanzas-capital'
                          ? 'capital'
                          : activeSubModule === 'finanzas-caja'
                            ? 'caja'
                            : 'matriz'
                  }
                  matrixParams={generalConfig.matrixParams}
                  onOpenReceivables={() => handleSelectSubModule('ventas-cxc')}
                  onCollectReceivable={handleCollectReceivable}
                  onReinvestDividends={handleReinvestDividends}
                  onWithdrawDividends={handleWithdrawDividends}
                  onWithdrawSellerCommission={handleWithdrawSellerCommission}
                  onSyncFreeCashToFunds={handleSyncFreeCashToFunds}
                  onRegisterOperatingExpense={handleRegisterOperatingExpense}
                  onRegisterLoanRepayment={handleRegisterLoanRepayment}
                  onRegisterCapitalInjection={handleRegisterCapitalInjection}
                  onReconcileCash={handleReconcileCash}
                  onResetDemoData={handleResetBaselineData}
                />
              )}

              {activeTab === 'estadisticas' && (
                <StatsView state={state} resolvedTheme={resolvedTheme} />
              )}
              {activeTab === 'reportes' && (
                <ReportsView
                  state={state}
                  currentUser={currentUser}
                  brandIdentity={generalConfig.brandIdentity}
                />
              )}
              {activeTab === 'cargas' && (
                <BulkImportView
                  state={state}
                  matrixParams={generalConfig.matrixParams}
                  currentUserName={currentUser?.name ?? 'Admin'}
                  onApplyImportedState={handleApplyImportedState}
                  onCommitBulkState={handleCommitBulkState}
                  onRegisterTransitImportBatches={handleBulkRegisterTransitBatches}
                  onPurgeGhostData={handlePurgeGhostData}
                />
              )}
              {activeTab === 'historial-precios' && (
                <SupplierPriceHistoryView state={state} />
              )}
              {activeTab === 'catalogo' && (
                <CatalogAdminView
                  state={state}
                  onToggleCatalogEnabled={handleToggleCatalogEnabled}
                  onSaveCatalogPhoto={handleSaveCatalogPhoto}
                  onRemoveCatalogPhoto={handleRemoveCatalogPhoto}
                  onSaveCatalogKeywords={handleSaveCatalogKeywords}
                  onOpenCatalogPreview={() => setIsCatalogPreview(true)}
                />
              )}
              {activeTab === 'configuracion' && (
                <ConfigView
                  currentUser={currentUser}
                  state={state}
                  generalConfig={generalConfig}
                  playerComboSettings={playerComboSettings}
                  rateSync={rateSync}
                  calendarAuth={calendarAuth}
                  activeSection={
                    activeSubModule === 'config-almacenes'
                      ? 'almacenes'
                      : activeSubModule === 'config-marca-catalogo'
                        ? 'marca-catalogo'
                        : activeSubModule === 'config-usuarios-seguridad'
                          ? 'usuarios-seguridad'
                          : activeSubModule === 'config-tasas'
                            ? 'tasas'
                            : activeSubModule === 'config-respaldo'
                              ? 'respaldo'
                              : activeSubModule === 'config-bitacora-auditoria'
                                ? 'bitacora-auditoria'
                                : 'matriz-alertas'
                  }
                  onOpenChangePassword={() => setIsChangePasswordOpen(true)}
                  onSaveGeneralConfig={handleSaveGeneralConfig}
                  onSavePlayerComboSettings={handleSavePlayerComboSettings}
                  onConnectGoogleCalendar={handleConnectGoogleCalendar}
                  onDisconnectGoogleCalendar={handleDisconnectGoogleCalendar}
                  onToggleCatalogEnabled={handleToggleCatalogEnabled}
                  onOpenCatalogAdmin={() => setActiveSubModule('catalogo')}
                  onBackToDashboard={() => setActiveSubModule('dashboard')}
                  onOpenExcelImport={() => setIsExcelModalOpen(true)}
                  onSyncRatesFromApi={syncRatesFromApi}
                  onUpdateRates={handleUpdateRates}
                  onRestoreFullState={(restoredState) =>
                    handleApplyImportedState(restoredState)
                  }
                  onResetDemoData={handleResetDemoData}
                  onUpdateAuthorizedUsers={handleUpdateAuthorizedUsers}
                  onDeleteAuthorizedUser={handleDeleteAuthorizedUser}
                  onEditAuthorizedUserEmail={handleEditAuthorizedUserEmail}
                  onCreateWarehouse={handleCreateWarehouse}
                  onUpdateWarehouse={handleUpdateWarehouse}
                  onExecuteWarehouseMovement={handleExecuteWarehouseMovement}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ExcelImportModal
        isOpen={isExcelModalOpen}
        currentRates={state.exchangeRates}
        onClose={() => setIsExcelModalOpen(false)}
        onApplyImportedState={handleApplyImportedState}
        onPurgeGhostData={handlePurgeGhostData}
      />

      <ChangePasswordModal
        isOpen={isChangePasswordOpen}
        currentUser={currentUser}
        stateUsers={state.authorizedUsers}
        onClose={() => setIsChangePasswordOpen(false)}
        onUpdateAuthorizedUsers={(users) => {
          handleUpdateAuthorizedUsers(users);
          setLoginToast('Tu contraseña ha sido actualizada y sincronizada.');
        }}
      />

      <ErpGuideChat
        currentUser={currentUser}
        activeSubModule={activeSubModule}
        visible={guideBubbleEnabled}
      />
    </div>
  );
}
