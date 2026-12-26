import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Fingerprint,
  Globe,
  History,
  KeyRound,
  Layers,
  Lock,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  UploadCloud,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { RateSyncInfo } from '../App';
import type {
  AppState,
  AuthorizedUserRecord,
  GeneralConfig,
  PlayerComboSettings,
  SensitiveAuditActionType,
} from '../types/erp';
import {
  adminResetUserPassword,
  canAccessConfiguration,
  canDeleteAuthorizedUser,
  canEditAuthorizedUserEmail,
  deleteAuthorizedUser,
  getMergedAuthorizedUsers,
  isMainAdminEmail,
  MAIN_ADMIN_EMAIL,
  updateAuthorizedUserEmail,
  type ERPUser,
} from '../utils/auth';
import {
  exportFullStateToExcel,
  parseFullStateFromExcel,
} from '../utils/excelBackup';
import { DEFAULT_GENERAL_CONFIG, formatUSD, round2 } from '../utils/finance';
import type { GoogleCalendarAuthState } from '../utils/googleCalendar';
import {
  convertGoogleDriveUrlToDirect,
  getPublicCatalogShareUrl,
} from '../utils/publicCatalog';
import {
  buildMatrixConfigAuditDetails,
  filterSensitiveAuditLogs,
  formatSensitiveAuditTimestamp,
  MAX_SENSITIVE_AUDIT_LOGS,
  SENSITIVE_AUDIT_ACTION_META,
  SENSITIVE_AUDIT_PARTNER_OPTIONS,
} from '../utils/sensitiveAuditLog';
import {
  clearDeviceBiometric,
  getRegisteredBiometricUser,
  isBiometricAvailable,
  registerDeviceBiometric,
  type RegisteredBiometricUser,
} from '../utils/biometricAuth';
import {
  buildPlayerComboAuditDetails,
  DEFAULT_PLAYER_COMBO_SETTINGS,
  normalizePlayerComboSettings,
} from '../utils/playerComboPricing';
import { GoogleCalendarBanner } from './GoogleCalendarBanner';
import { WarehousesConfigSection } from './WarehousesConfigSection';

interface ConfigViewProps {
  currentUser: ERPUser | null;
  state: AppState;
  generalConfig: GeneralConfig;
  playerComboSettings?: PlayerComboSettings;
  rateSync: RateSyncInfo;
  calendarAuth: GoogleCalendarAuthState;
  activeSection?:
    | 'matriz-alertas'
    | 'marca-catalogo'
    | 'usuarios-seguridad'
    | 'tasas'
    | 'respaldo'
    | 'bitacora-auditoria'
    | 'almacenes';
  onOpenChangePassword?: () => void;
  onSaveGeneralConfig: (
    config: GeneralConfig,
    matrixAuditMeta?: { summary: string; details: string },
  ) => Promise<void>;
  onSavePlayerComboSettings?: (
    settings: PlayerComboSettings,
    auditMeta?: { summary: string; details: string },
  ) => Promise<void>;
  onConnectGoogleCalendar: () => Promise<boolean>;
  onDisconnectGoogleCalendar: () => Promise<void>;
  onToggleCatalogEnabled: (enabled: boolean) => void;
  onOpenCatalogAdmin: () => void;
  onBackToDashboard: () => void;
  onOpenExcelImport: () => void;
  onSyncRatesFromApi: () => Promise<{ ok: boolean; error?: string }>;
  onUpdateRates: (
    bcv: number,
    usdt: number,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onRestoreFullState?: (restoredState: AppState) => Promise<void> | void;
  onResetDemoData?: () => void;
  onUpdateAuthorizedUsers?: (
    users: AuthorizedUserRecord[],
    auditMeta?: { summary: string; details: string },
  ) =>
    | Promise<{ ok: boolean; error?: string }>
    | { ok: boolean; error?: string }
    | void;
  onDeleteAuthorizedUser?: (
    targetEmailOrId: string,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onEditAuthorizedUserEmail?: (params: {
    userId?: string;
    oldEmail: string;
    newEmail: string;
    requirePasswordActivation?: boolean;
  }) =>
    | Promise<{ ok: boolean; error?: string; updatedUser?: AuthorizedUserRecord }>
    | { ok: boolean; error?: string; updatedUser?: AuthorizedUserRecord };
  onCreateWarehouse?: (params: {
    name: string;
    type: 'disponible' | 'no_movilizable';
    description?: string;
    location?: string;
    clientOperationId: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateWarehouse?: (params: {
    warehouseId: string;
    patch: {
      name?: string;
      type?: 'disponible' | 'no_movilizable';
      active?: boolean;
      description?: string;
      location?: string;
    };
  }) => Promise<{ ok: boolean; error?: string }>;
  onExecuteWarehouseMovement?: (params: {
    sourceWarehouseId: string;
    targetWarehouseId?: string;
    skuId: string;
    type: 'entrada' | 'salida' | 'transferencia' | 'ajuste' | 'venta';
    quantity: number;
    note?: string;
    clientOperationId: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export function ConfigView({
  currentUser,
  state,
  generalConfig,
  playerComboSettings,
  rateSync,
  calendarAuth,
  activeSection,
  onOpenChangePassword,
  onSaveGeneralConfig,
  onSavePlayerComboSettings,
  onConnectGoogleCalendar,
  onDisconnectGoogleCalendar,
  onToggleCatalogEnabled,
  onOpenCatalogAdmin,
  onBackToDashboard,
  onOpenExcelImport,
  onSyncRatesFromApi,
  onUpdateRates,
  onRestoreFullState,
  onUpdateAuthorizedUsers,
  onDeleteAuthorizedUser,
  onEditAuthorizedUserEmail,
  onCreateWarehouse,
  onUpdateWarehouse,
  onExecuteWarehouseMovement,
}: ConfigViewProps) {
  const [configSubTab, setConfigSubTab] = useState<'config' | 'bitacora'>(() =>
    activeSection === 'bitacora-auditoria' ? 'bitacora' : 'config',
  );
  const [auditActorFilter, setAuditActorFilter] = useState<string>('Todos');
  const [auditActionFilter, setAuditActionFilter] = useState<
    'Todas' | SensitiveAuditActionType
  >('Todas');
  const [auditSearchQuery, setAuditSearchQuery] = useState<string>('');

  useEffect(() => {
    setConfigSubTab(
      activeSection === 'bitacora-auditoria' ? 'bitacora' : 'config',
    );
  }, [activeSection]);

  const showAuditPanel =
    configSubTab === 'bitacora' || activeSection === 'bitacora-auditoria';
  const showAllSections = !activeSection && !showAuditPanel;
  const showMatrizAlertas =
    !showAuditPanel && (showAllSections || activeSection === 'matriz-alertas');
  const showMarcaCatalogo =
    !showAuditPanel && (showAllSections || activeSection === 'marca-catalogo');
  const showUsuariosSeguridad =
    !showAuditPanel &&
    (showAllSections || activeSection === 'usuarios-seguridad');
  const showTasas =
    !showAuditPanel && (showAllSections || activeSection === 'tasas');
  const showRespaldo =
    !showAuditPanel && (showAllSections || activeSection === 'respaldo');
  const showAlmacenes =
    !showAuditPanel && (showAllSections || activeSection === 'almacenes');
  // 4-Layer Matrix Config State
  const [commissionPct, setCommissionPct] = useState(
    String(generalConfig.matrixParams.commissionPct),
  );
  const [operatingFundPct, setOperatingFundPct] = useState(
    String(generalConfig.matrixParams.operatingFundPct),
  );
  const [growthReinvestmentPct, setGrowthReinvestmentPct] = useState(
    String(generalConfig.matrixParams.growthReinvestmentPct),
  );
  const [jesusSharePct, setJesusSharePct] = useState(
    String(generalConfig.matrixParams.partnerSharesPct.Jesús),
  );
  const [josueSharePct, setJosueSharePct] = useState(
    String(generalConfig.matrixParams.partnerSharesPct.Josué),
  );
  const [gabrielSharePct, setGabrielSharePct] = useState(
    String(generalConfig.matrixParams.partnerSharesPct.Gabriel),
  );
  const [vitalReserveMinUsd, setVitalReserveMinUsd] = useState(
    String(generalConfig.matrixParams.vitalReserveMinUsd ?? 150),
  );
  const [airRotationSharePct, setAirRotationSharePct] = useState(
    String(generalConfig.matrixParams.airRotationSharePct ?? 50),
  );
  const [maritimeGoalUsd, setMaritimeGoalUsd] = useState(
    String(generalConfig.matrixParams.maritimeGoalUsd ?? 1500),
  );

  // Alert Thresholds Config State
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(generalConfig.alertThresholds.lowStockThreshold),
  );
  const [receivableOverdueDays, setReceivableOverdueDays] = useState(
    String(generalConfig.alertThresholds.receivableOverdueDays),
  );
  const [maritimeTransitMaxDays, setMaritimeTransitMaxDays] = useState(
    String(generalConfig.alertThresholds.maritimeTransitMaxDays),
  );
  const [airTransitMaxDays, setAirTransitMaxDays] = useState(
    String(generalConfig.alertThresholds.airTransitMaxDays),
  );

  // Brand & JPG Invoice Identity State
  const [storeName, setStoreName] = useState(
    generalConfig.brandIdentity.storeName,
  );
  const [storeSubtitle, setStoreSubtitle] = useState(
    generalConfig.brandIdentity.storeSubtitle,
  );
  const [storeLocation, setStoreLocation] = useState(
    generalConfig.brandIdentity.storeLocation,
  );
  const [logoUrl, setLogoUrl] = useState(generalConfig.brandIdentity.logoUrl);
  const [invoiceFooterMessage, setInvoiceFooterMessage] = useState(
    generalConfig.brandIdentity.invoiceFooterMessage,
  );

  // EmailJS OTP Config State
  const [emailJsServiceId, setEmailJsServiceId] = useState(
    generalConfig.otpEmailConfig?.serviceId ?? '',
  );
  const [emailJsTemplateId, setEmailJsTemplateId] = useState(
    generalConfig.otpEmailConfig?.templateId ?? '',
  );
  const [emailJsPublicKey, setEmailJsPublicKey] = useState(
    generalConfig.otpEmailConfig?.publicKey ?? '',
  );

  // Promo Volumen Player Config State
  const effectiveInitialPromo = normalizePlayerComboSettings(
    playerComboSettings ??
      generalConfig.playerCombo ??
      DEFAULT_PLAYER_COMBO_SETTINGS,
  );
  const [promoEnabled, setPromoEnabled] = useState<boolean>(
    effectiveInitialPromo.enabled,
  );
  const [promoMinQty, setPromoMinQty] = useState<string>(
    String(effectiveInitialPromo.minPlayerQty),
  );
  const [promoUnitPriceUsd, setPromoUnitPriceUsd] = useState<string>(
    effectiveInitialPromo.promoUnitPriceUsd.toFixed(2),
  );
  const [promoMarginFloorPct, setPromoMarginFloorPct] = useState<string>(
    String(effectiveInitialPromo.minMarginFloorPercent),
  );

  // Rates, Backup & Users State
  const [bcvInput, setBcvInput] = useState(state.exchangeRates.bcv.toFixed(2));
  const [usdtInput, setUsdtInput] = useState(state.exchangeRates.usdt.toFixed(2));
  const [downloadingHtml, setDownloadingHtml] = useState(false);
  const [downloadingFullBackup, setDownloadingFullBackup] = useState(false);
  const [isParsingBackup, setIsParsingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [pendingRestoreBackup, setPendingRestoreBackup] = useState<{
    fileName: string;
    state: AppState;
  } | null>(null);
  const restoreFileInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedCatalogUrl, setCopiedCatalogUrl] = useState(false);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingEmailJs, setSavingEmailJs] = useState(false);
  const [emailJsFeedback, setEmailJsFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSavingRates, setIsSavingRates] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);

  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<'partner' | 'admin'>(
    'partner',
  );
  const [newUserPhone, setNewUserPhone] = useState('');
  const [showAddUserForm, setShowAddUserForm] = useState(false);
  const [savingNewUser, setSavingNewUser] = useState(false);
  const [resetTargetUser, setResetTargetUser] =
    useState<AuthorizedUserRecord | null>(null);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const [deleteTargetUser, setDeleteTargetUser] =
    useState<AuthorizedUserRecord | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [deleteUserModalError, setDeleteUserModalError] = useState<string | null>(null);
  const [editEmailTargetUser, setEditEmailTargetUser] =
    useState<AuthorizedUserRecord | null>(null);
  const [editEmailInput, setEditEmailInput] = useState('');
  const [editEmailRequireActivation, setEditEmailRequireActivation] = useState(false);
  const [isSavingEmail, setIsSavingEmail] = useState(false);
  const [editEmailModalError, setEditEmailModalError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [registeredBiometric, setRegisteredBiometric] =
    useState<RegisteredBiometricUser | null>(() => getRegisteredBiometricUser());
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [biometricFeedback, setBiometricFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void isBiometricAvailable().then((available) => {
      if (!active) return;
      setBiometricAvailable(available);
      if (available) {
        setRegisteredBiometric(getRegisteredBiometricUser());
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setCommissionPct(String(generalConfig.matrixParams.commissionPct));
    setOperatingFundPct(String(generalConfig.matrixParams.operatingFundPct));
    setGrowthReinvestmentPct(
      String(generalConfig.matrixParams.growthReinvestmentPct),
    );
    setJesusSharePct(String(generalConfig.matrixParams.partnerSharesPct.Jesús));
    setJosueSharePct(String(generalConfig.matrixParams.partnerSharesPct.Josué));
    setGabrielSharePct(
      String(generalConfig.matrixParams.partnerSharesPct.Gabriel),
    );
    setVitalReserveMinUsd(
      String(generalConfig.matrixParams.vitalReserveMinUsd ?? 150),
    );
    setAirRotationSharePct(
      String(generalConfig.matrixParams.airRotationSharePct ?? 50),
    );
    setMaritimeGoalUsd(
      String(generalConfig.matrixParams.maritimeGoalUsd ?? 1500),
    );

    setLowStockThreshold(
      String(generalConfig.alertThresholds.lowStockThreshold),
    );
    setReceivableOverdueDays(
      String(generalConfig.alertThresholds.receivableOverdueDays),
    );
    setMaritimeTransitMaxDays(
      String(generalConfig.alertThresholds.maritimeTransitMaxDays),
    );
    setAirTransitMaxDays(
      String(generalConfig.alertThresholds.airTransitMaxDays),
    );

    setStoreName(generalConfig.brandIdentity.storeName);
    setStoreSubtitle(generalConfig.brandIdentity.storeSubtitle);
    setStoreLocation(generalConfig.brandIdentity.storeLocation);
    setLogoUrl(generalConfig.brandIdentity.logoUrl);
    setInvoiceFooterMessage(generalConfig.brandIdentity.invoiceFooterMessage);

    setEmailJsServiceId(generalConfig.otpEmailConfig?.serviceId ?? '');
    setEmailJsTemplateId(generalConfig.otpEmailConfig?.templateId ?? '');
    setEmailJsPublicKey(generalConfig.otpEmailConfig?.publicKey ?? '');
  }, [generalConfig]);

  useEffect(() => {
    const synced = normalizePlayerComboSettings(
      playerComboSettings ??
        generalConfig.playerCombo ??
        DEFAULT_PLAYER_COMBO_SETTINGS,
    );
    setPromoEnabled(synced.enabled);
    setPromoMinQty(String(synced.minPlayerQty));
    setPromoUnitPriceUsd(synced.promoUnitPriceUsd.toFixed(2));
    setPromoMarginFloorPct(String(synced.minMarginFloorPercent));
  }, [playerComboSettings, generalConfig.playerCombo]);

  useEffect(() => {
    setBcvInput(state.exchangeRates.bcv.toFixed(2));
    setUsdtInput(state.exchangeRates.usdt.toFixed(2));
  }, [state.exchangeRates.bcv, state.exchangeRates.usdt]);

  const partnerSumPct = useMemo(() => {
    return round2(
      (Number(jesusSharePct) || 0) +
        (Number(josueSharePct) || 0) +
        (Number(gabrielSharePct) || 0),
    );
  }, [jesusSharePct, josueSharePct, gabrielSharePct]);

  const dividendsAutoPct = useMemo(() => {
    const g = Number(growthReinvestmentPct);
    if (!Number.isFinite(g)) return 20;
    return round2(Math.max(0, 100 - Math.min(100, Math.max(0, g))));
  }, [growthReinvestmentPct]);

  const maritimeShareAutoPct = useMemo(() => {
    const a = Number(airRotationSharePct);
    if (!Number.isFinite(a)) return 50;
    return round2(Math.max(0, 100 - Math.min(100, Math.max(0, a))));
  }, [airRotationSharePct]);

  const resolvedLogoPreview = useMemo(() => {
    const trimmed = logoUrl.trim();
    if (!trimmed) return DEFAULT_GENERAL_CONFIG.brandIdentity.logoUrl;
    return convertGoogleDriveUrlToDirect(trimmed);
  }, [logoUrl]);

  const sensitiveAuditLogs = state.sensitiveAuditLogs ?? [];

  const auditActorOptions = useMemo(() => {
    const base: string[] = [...SENSITIVE_AUDIT_PARTNER_OPTIONS];
    const seen = new Set(base.map((n) => n.toLowerCase()));
    for (const entry of sensitiveAuditLogs) {
      const name = entry.actorName?.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        base.push(name);
      }
    }
    return base;
  }, [sensitiveAuditLogs]);

  const filteredAuditLogs = useMemo(
    () =>
      filterSensitiveAuditLogs(sensitiveAuditLogs, {
        actorName: auditActorFilter,
        actionType: auditActionFilter,
        search: auditSearchQuery,
      }),
    [
      sensitiveAuditLogs,
      auditActorFilter,
      auditActionFilter,
      auditSearchQuery,
    ],
  );

  // Strict check: Only authorized admins can access Configuration.
  // For 'almacenes', other users may inspect warehouse inventory strictly in read-only mode.
  if (!canAccessConfiguration(currentUser)) {
    if (activeSection === 'almacenes') {
      return (
        <div data-testid="config-view-warehouses-readonly" className="space-y-6">
          <WarehousesConfigSection
            currentUser={currentUser}
            warehouses={state.warehouses}
            inventory={state.inventory}
            warehouseMovements={state.warehouseMovements}
          />
        </div>
      );
    }
    return (
      <div
        data-testid="settings-modal-restricted"
        className="mx-auto max-w-xl py-8"
      >
        <div className="rounded-2xl border border-red-500/40 bg-[#0D1526] p-6 sm:p-8 shadow-2xl space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="rounded-xl border border-red-500/40 bg-red-500/15 p-3 text-red-400">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-white">
                Control de Seguridad ERP (SAP)
              </h1>
              <p className="text-xs font-medium text-red-300">
                Acceso restringido: Solo Administrador Principal ({MAIN_ADMIN_EMAIL})
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 text-xs text-slate-300 leading-relaxed space-y-2">
            <p>
              El módulo de <strong>Configuración General</strong> resguarda parámetros críticos del ERP: porcentajes de la Matriz de 4 Capas, umbrales de alertas, identidad fiscal de facturas, usuarios SAP, tasas globales y respaldos en Firebase.
            </p>
            <p className="text-slate-400">
              Tu sesión actual (
              <span className="text-white font-medium">
                {currentUser?.name ?? 'Invitado'}
              </span>{' '}
              &lt;{currentUser?.email ?? 'sin sesión'}&gt;) no tiene privilegios de Administrador Principal.
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToDashboard}
            className="w-full min-h-[44px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition-colors"
          >
            Volver al Panel Principal
          </button>
        </div>
      </div>
    );
  }

  const catalogEnabled = state.catalogEnabled !== false;
  const shareableCatalogUrl = getPublicCatalogShareUrl();
  const authorizedUsersList = getMergedAuthorizedUsers(state.authorizedUsers);

  const handleSaveGeneralParameters = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const comm = Number(commissionPct);
    const op = Number(operatingFundPct);
    const growth = Number(growthReinvestmentPct);
    const jPct = Number(jesusSharePct);
    const joPct = Number(josueSharePct);
    const gPct = Number(gabrielSharePct);

    if (
      !Number.isFinite(comm) ||
      comm < 0 ||
      comm > 50 ||
      !Number.isFinite(op) ||
      op < 0 ||
      op > 50 ||
      !Number.isFinite(growth) ||
      growth < 0 ||
      growth > 100
    ) {
      setFeedback({
        type: 'error',
        text: 'Verifica que los porcentajes de la Matriz de 4 Capas estén dentro de rangos válidos (0–100%).',
      });
      return;
    }

    if (Math.abs(partnerSumPct - 100) > 0.05) {
      setFeedback({
        type: 'error',
        text: `La participación de los 3 socios debe sumar 100.00% (actualmente suma ${partnerSumPct.toFixed(2)}%).`,
      });
      return;
    }

    const vitalMin = Number(vitalReserveMinUsd);
    const airPct = Number(airRotationSharePct);
    const marGoal = Number(maritimeGoalUsd);
    if (
      !Number.isFinite(vitalMin) ||
      vitalMin < 0 ||
      !Number.isFinite(airPct) ||
      airPct < 0 ||
      airPct > 100 ||
      !Number.isFinite(marGoal) ||
      marGoal < 1
    ) {
      setFeedback({
        type: 'error',
        text: 'Verifica el Mínimo Vital de Reserva (≥ $0), % Pedido Aéreo (0–100%) y Meta Fondo Marítimo (≥ $1).',
      });
      return;
    }

    const stockTh = Math.floor(Number(lowStockThreshold));
    const cxcDays = Math.floor(Number(receivableOverdueDays));
    const marDays = Math.floor(Number(maritimeTransitMaxDays));
    const airDays = Math.floor(Number(airTransitMaxDays));

    if (
      !Number.isFinite(stockTh) ||
      stockTh < 0 ||
      !Number.isFinite(cxcDays) ||
      cxcDays < 1 ||
      !Number.isFinite(marDays) ||
      marDays < 1 ||
      !Number.isFinite(airDays) ||
      airDays < 1
    ) {
      setFeedback({
        type: 'error',
        text: 'Los umbrales de alertas deben ser números enteros positivos válidos.',
      });
      return;
    }

    const minQtyParsed = Math.floor(Number(promoMinQty));
    const promoPriceParsed = Number(promoUnitPriceUsd);
    const marginFloorParsed = Number(promoMarginFloorPct);

    if (
      !Number.isFinite(minQtyParsed) ||
      minQtyParsed < 2 ||
      minQtyParsed > 100 ||
      !Number.isFinite(promoPriceParsed) ||
      promoPriceParsed <= 0 ||
      promoPriceParsed > 1000 ||
      !Number.isFinite(marginFloorParsed) ||
      marginFloorParsed < 0 ||
      marginFloorParsed > 95
    ) {
      setFeedback({
        type: 'error',
        text: 'Verifica los parámetros de Promo Volumen Player (mín. ≥ 2 uds, precio > $0, piso margen 0–95%).',
      });
      return;
    }

    const cleanLogo = logoUrl.trim()
      ? convertGoogleDriveUrlToDirect(logoUrl.trim())
      : DEFAULT_GENERAL_CONFIG.brandIdentity.logoUrl;

    const cleanServiceId = emailJsServiceId.trim();
    const cleanTemplateId = emailJsTemplateId.trim();
    const cleanPublicKey = emailJsPublicKey.trim();
    const otpEmailConfig =
      cleanServiceId || cleanTemplateId || cleanPublicKey
        ? {
            serviceId: cleanServiceId,
            templateId: cleanTemplateId,
            publicKey: cleanPublicKey,
          }
        : undefined;

    const nextPlayerCombo: PlayerComboSettings = {
      enabled: promoEnabled,
      minPlayerQty: minQtyParsed,
      promoUnitPriceUsd: round2(promoPriceParsed),
      minMarginFloorPercent: round2(marginFloorParsed),
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email ?? MAIN_ADMIN_EMAIL,
    };

    const nextConfig: GeneralConfig = {
      matrixParams: {
        commissionPct: round2(comm),
        operatingFundPct: round2(op),
        growthReinvestmentPct: round2(growth),
        dividendsPct: round2(100 - growth),
        partnerSharesPct: {
          Jesús: round2(jPct),
          Josué: round2(joPct),
          Gabriel: round2(gPct),
        },
        vitalReserveMinUsd: round2(vitalMin),
        airRotationSharePct: round2(airPct),
        maritimeGoalUsd: round2(marGoal),
      },
      alertThresholds: {
        lowStockThreshold: stockTh,
        receivableOverdueDays: cxcDays,
        maritimeTransitMaxDays: marDays,
        airTransitMaxDays: airDays,
      },
      brandIdentity: {
        storeName: storeName.trim() || 'X4SPORT',
        storeSubtitle: storeSubtitle.trim() || 'INDUMENTARIA DEPORTIVA',
        storeLocation:
          storeLocation.trim() || 'Guacara, Edo. Carabobo · Venezuela',
        logoUrl: cleanLogo,
        invoiceFooterMessage:
          invoiceFooterMessage.trim() || 'Gracias por comprar en X4SPORT',
      },
      ...(otpEmailConfig ? { otpEmailConfig } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email ?? MAIN_ADMIN_EMAIL,
    };

    const matrixDiffDetails = buildMatrixConfigAuditDetails(
      generalConfig.matrixParams,
      nextConfig.matrixParams,
    );
    const matrixAuditMeta = matrixDiffDetails
      ? {
          summary: 'Actualización de parámetros de Matriz de 4 Capas (%)',
          details: matrixDiffDetails,
        }
      : undefined;

    const prevCombo = normalizePlayerComboSettings(
      playerComboSettings ??
        generalConfig.playerCombo ??
        DEFAULT_PLAYER_COMBO_SETTINGS,
    );
    const promoDiffDetails = buildPlayerComboAuditDetails(
      prevCombo,
      nextPlayerCombo,
    );
    const promoAuditMeta = promoDiffDetails
      ? {
          summary: 'Actualización Promo Volumen Player',
          details: promoDiffDetails,
        }
      : undefined;

    setSavingGeneral(true);
    try {
      await onSaveGeneralConfig(nextConfig, matrixAuditMeta);
      if (onSavePlayerComboSettings) {
        await onSavePlayerComboSettings(nextPlayerCombo, promoAuditMeta);
      }
      setLogoUrl(cleanLogo);
      setFeedback({
        type: 'success',
        text: 'Configuración general (Matriz, Umbrales, Promo Player e Identidad JPG) sincronizada en Firebase.',
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Se guardó respaldo local, pero hubo un error al sincronizar configuracion/general en Firebase.',
      });
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleSaveEmailJsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEmailJs) return;
    setEmailJsFeedback(null);

    const cleanServiceId = emailJsServiceId.trim();
    const cleanTemplateId = emailJsTemplateId.trim();
    const cleanPublicKey = emailJsPublicKey.trim();
    const otpEmailConfig =
      cleanServiceId || cleanTemplateId || cleanPublicKey
        ? {
            serviceId: cleanServiceId,
            templateId: cleanTemplateId,
            publicKey: cleanPublicKey,
          }
        : undefined;

    const nextConfig: GeneralConfig = {
      matrixParams: generalConfig.matrixParams,
      alertThresholds: generalConfig.alertThresholds,
      brandIdentity: generalConfig.brandIdentity,
      ...(otpEmailConfig ? { otpEmailConfig } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: currentUser?.email ?? MAIN_ADMIN_EMAIL,
    };

    setSavingEmailJs(true);
    try {
      await onSaveGeneralConfig(nextConfig);
      setEmailJsFeedback({
        type: 'success',
        text: 'Ajustes de EmailJS (OTP) sincronizados en configuracion/general.',
      });
    } catch {
      setEmailJsFeedback({
        type: 'error',
        text: 'Se guardó respaldo local, pero hubo un error al sincronizar configuracion/general en Firebase.',
      });
    } finally {
      setSavingEmailJs(false);
    }
  };

  const handleRestoreDefaultConfig = () => {
    const def = DEFAULT_GENERAL_CONFIG;
    setCommissionPct(String(def.matrixParams.commissionPct));
    setOperatingFundPct(String(def.matrixParams.operatingFundPct));
    setGrowthReinvestmentPct(String(def.matrixParams.growthReinvestmentPct));
    setJesusSharePct(String(def.matrixParams.partnerSharesPct.Jesús));
    setJosueSharePct(String(def.matrixParams.partnerSharesPct.Josué));
    setGabrielSharePct(String(def.matrixParams.partnerSharesPct.Gabriel));
    setVitalReserveMinUsd(String(def.matrixParams.vitalReserveMinUsd ?? 150));
    setAirRotationSharePct(String(def.matrixParams.airRotationSharePct ?? 50));
    setMaritimeGoalUsd(String(def.matrixParams.maritimeGoalUsd ?? 1500));

    setLowStockThreshold(String(def.alertThresholds.lowStockThreshold));
    setReceivableOverdueDays(String(def.alertThresholds.receivableOverdueDays));
    setMaritimeTransitMaxDays(
      String(def.alertThresholds.maritimeTransitMaxDays),
    );
    setAirTransitMaxDays(String(def.alertThresholds.airTransitMaxDays));

    setStoreName(def.brandIdentity.storeName);
    setStoreSubtitle(def.brandIdentity.storeSubtitle);
    setStoreLocation(def.brandIdentity.storeLocation);
    setLogoUrl(def.brandIdentity.logoUrl);
    setInvoiceFooterMessage(def.brandIdentity.invoiceFooterMessage);

    setPromoEnabled(DEFAULT_PLAYER_COMBO_SETTINGS.enabled);
    setPromoMinQty(String(DEFAULT_PLAYER_COMBO_SETTINGS.minPlayerQty));
    setPromoUnitPriceUsd(
      DEFAULT_PLAYER_COMBO_SETTINGS.promoUnitPriceUsd.toFixed(2),
    );
    setPromoMarginFloorPct(
      String(DEFAULT_PLAYER_COMBO_SETTINGS.minMarginFloorPercent),
    );

    setFeedback({
      type: 'success',
      text: 'Valores oficiales de fábrica cargados en el formulario. Presiona "Guardar en Firebase" para aplicarlos.',
    });
  };

  const handleCopyCatalogUrl = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareableCatalogUrl);
      }
      setCopiedCatalogUrl(true);
      setTimeout(() => setCopiedCatalogUrl(false), 2000);
    } catch {
      setFeedback({
        type: 'success',
        text: `Enlace del catálogo público: ${shareableCatalogUrl}`,
      });
    }
  };

  const handleSaveRates = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingRates) return;
    setFeedback(null);
    setRatesError(null);
    setIsSavingRates(true);
    try {
      const res = await onUpdateRates(Number(bcvInput), Number(usdtInput));
      if (!res.ok) {
        const msg = res.error ?? 'Error al guardar las tasas.';
        setRatesError(msg);
        setFeedback({
          type: 'error',
          text: msg,
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: 'Tasas BCV / USDT actualizadas en Firebase Realtime Database.',
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Error al guardar las tasas en Firebase.';
      setRatesError(msg);
      setFeedback({
        type: 'error',
        text: msg,
      });
    } finally {
      setIsSavingRates(false);
    }
  };

  const handleDownloadStandaloneHtml = async () => {
    setFeedback(null);
    if (window.location.protocol === 'file:') {
      setFeedback({
        type: 'success',
        text: 'Ya estás ejecutando el archivo HTML portátil completo de X4SPORT.',
      });
      return;
    }

    setDownloadingHtml(true);
    try {
      const response = await fetch('/x4sport-standalone.html', {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error('No se encontró el paquete HTML autocontenido.');
      }
      const htmlText = await response.text();
      if (!htmlText.toLowerCase().includes('<!doctype html>')) {
        throw new Error('El archivo generado no tiene formato HTML válido.');
      }
      const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'index.html';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({
        type: 'success',
        text: 'Archivo autocontenido index.html descargado para Netlify Drop.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo descargar el archivo index.html.',
      });
    } finally {
      setDownloadingHtml(false);
    }
  };

  const handleDownloadFullBackupExcel = () => {
    if (downloadingFullBackup) return;
    setFeedback(null);
    setDownloadingFullBackup(true);
    try {
      const fileName = exportFullStateToExcel(state);
      setFeedback({
        type: 'success',
        text: `Respaldo completo descargado en "${fileName}" con todas las hojas operativas e integridad exacta.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo generar el respaldo completo en Excel.',
      });
    } finally {
      setDownloadingFullBackup(false);
    }
  };

  const handleSelectRestoreBackupFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFeedback(null);
    setPendingRestoreBackup(null);
    setIsParsingBackup(true);
    try {
      const restoredState = await parseFullStateFromExcel(file);
      setPendingRestoreBackup({ fileName: file.name, state: restoredState });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'No se pudo validar el archivo de respaldo Excel (.xlsx).',
      });
    } finally {
      setIsParsingBackup(false);
    }
  };

  const handleConfirmRestoreBackup = async () => {
    if (!pendingRestoreBackup || !onRestoreFullState || isRestoringBackup) return;
    setFeedback(null);
    setIsRestoringBackup(true);
    try {
      await onRestoreFullState(pendingRestoreBackup.state);
      const restoredName = pendingRestoreBackup.fileName;
      setPendingRestoreBackup(null);
      setFeedback({
        type: 'success',
        text: `Respaldo completo "${restoredName}" restaurado y sincronizado en Firebase exitosamente.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Error al aplicar y sincronizar el respaldo completo en Firebase.',
      });
    } finally {
      setIsRestoringBackup(false);
    }
  };

  const handleAddAuthorizedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingNewUser) return;
    setFeedback(null);

    const cleanEmail = newUserEmail.trim().toLowerCase();
    const cleanName = newUserName.trim();

    if (!cleanEmail || !cleanName) {
      setFeedback({
        type: 'error',
        text: 'Ingresa el nombre completo y correo electrónico del usuario.',
      });
      return;
    }

    const currentUsers = getMergedAuthorizedUsers(state.authorizedUsers);
    const existing = currentUsers.find(
      (u) => u.email.toLowerCase() === cleanEmail,
    );

    if (existing) {
      setFeedback({
        type: 'error',
        text: `El correo "${cleanEmail}" ya está registrado como ${existing.name}.`,
      });
      return;
    }

    const newUser: AuthorizedUserRecord = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      email: cleanEmail,
      name: cleanName,
      role: newUserRole,
      title:
        newUserRole === 'admin'
          ? 'Administrador Principal'
          : 'Socio Operativo',
      phone: newUserPhone.trim() || undefined,
      firstLoginPending: true,
      avatarBg: newUserRole === 'admin' ? 'bg-blue-600' : 'bg-emerald-600',
      createdAt: new Date().toISOString(),
    };

    const updated = [...currentUsers, newUser];
    setSavingNewUser(true);
    try {
      if (onUpdateAuthorizedUsers) {
        const res = await Promise.resolve(
          onUpdateAuthorizedUsers(updated, {
            summary: `Usuario agregado en Configuración (${cleanName})`,
            details: `Nuevo acceso: ${cleanEmail} (${newUserRole === 'admin' ? 'Admin' : 'Socio'}) · Activación OTP pendiente`,
          }),
        );
        if (res && res.ok === false) {
          setFeedback({
            type: 'error',
            text:
              res.error ??
              'No se pudo guardar el nuevo usuario en Firebase Realtime Database.',
          });
          return;
        }
      }

      setNewUserName('');
      setNewUserEmail('');
      setNewUserPhone('');
      setNewUserRole('partner');
      setShowAddUserForm(false);
      setFeedback({
        type: 'success',
        text: `Usuario "${cleanName}" pre-registrado y sincronizado en Firebase. Al iniciar sesión por primera vez, el sistema le pedirá verificar su correo con código OTP y definir su contraseña personal.`,
      });
    } finally {
      setSavingNewUser(false);
    }
  };

  const handleOpenDeleteUserModal = (userRecord: AuthorizedUserRecord) => {
    if (!canDeleteAuthorizedUser(currentUser, userRecord)) {
      setFeedback({
        type: 'error',
        text: isMainAdminEmail(userRecord.email)
          ? `No es posible eliminar la cuenta raíz del Administrador Principal (${MAIN_ADMIN_EMAIL}).`
          : 'No puedes eliminar tu propia sesión activa mientras estás conectado.',
      });
      return;
    }
    setDeleteTargetUser(userRecord);
    setDeleteUserModalError(null);
  };

  const handleCloseDeleteUserModal = () => {
    if (isDeletingUser) return;
    setDeleteTargetUser(null);
    setDeleteUserModalError(null);
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteTargetUser || isDeletingUser) return;
    setDeleteUserModalError(null);
    setIsDeletingUser(true);
    try {
      let ok = false;
      let errMsg: string | undefined;

      if (onDeleteAuthorizedUser) {
        const res = await Promise.resolve(
          onDeleteAuthorizedUser(deleteTargetUser.email),
        );
        ok = res.ok;
        errMsg = res.error;
      } else {
        const res = deleteAuthorizedUser({
          adminUser: currentUser,
          targetEmailOrId: deleteTargetUser.email,
          stateUsers: state.authorizedUsers,
        });
        ok = res.ok;
        errMsg = res.error;
        if (res.ok && res.updatedUsers && onUpdateAuthorizedUsers) {
          const syncRes = await Promise.resolve(
            onUpdateAuthorizedUsers(res.updatedUsers),
          );
          if (syncRes && syncRes.ok === false) {
            ok = false;
            errMsg = syncRes.error;
          }
        }
      }

      if (!ok) {
        setDeleteUserModalError(
          errMsg ?? 'No se pudo eliminar el usuario autorizado.',
        );
        return;
      }

      const deletedName = deleteTargetUser.name;
      const deletedEmail = deleteTargetUser.email;
      setDeleteTargetUser(null);
      setDeleteUserModalError(null);
      setFeedback({
        type: 'success',
        text: `Usuario "${deletedName}" (${deletedEmail}) eliminado de Configuración. Todos los registros históricos y comisiones previas permanecen intactos.`,
      });
    } finally {
      setIsDeletingUser(false);
    }
  };

  const handleOpenEditEmailModal = (userRecord: AuthorizedUserRecord) => {
    setEditEmailTargetUser(userRecord);
    setEditEmailInput(userRecord.email);
    setEditEmailRequireActivation(Boolean(userRecord.firstLoginPending));
    setEditEmailModalError(null);
  };

  const handleCloseEditEmailModal = () => {
    if (isSavingEmail) return;
    setEditEmailTargetUser(null);
    setEditEmailInput('');
    setEditEmailRequireActivation(false);
    setEditEmailModalError(null);
  };

  const handleSubmitEditEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEmailTargetUser || isSavingEmail) return;
    setEditEmailModalError(null);

    const cleanNew = editEmailInput.trim().toLowerCase();
    if (!cleanNew || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanNew)) {
      setEditEmailModalError(
        'Ingresa un correo electrónico válido (ejemplo: socio@gmail.com).',
      );
      return;
    }

    setIsSavingEmail(true);
    try {
      let ok = false;
      let errMsg: string | undefined;

      if (onEditAuthorizedUserEmail) {
        const res = await Promise.resolve(
          onEditAuthorizedUserEmail({
            userId: editEmailTargetUser.id,
            oldEmail: editEmailTargetUser.email,
            newEmail: cleanNew,
            requirePasswordActivation: editEmailRequireActivation,
          }),
        );
        ok = res.ok;
        errMsg = res.error;
      } else {
        const res = updateAuthorizedUserEmail({
          adminUser: currentUser,
          userId: editEmailTargetUser.id,
          oldEmail: editEmailTargetUser.email,
          newEmail: cleanNew,
          requirePasswordActivation: editEmailRequireActivation,
          stateUsers: state.authorizedUsers,
        });
        ok = res.ok;
        errMsg = res.error;
        if (res.ok && res.updatedUsers && onUpdateAuthorizedUsers) {
          const syncRes = await Promise.resolve(
            onUpdateAuthorizedUsers(res.updatedUsers),
          );
          if (syncRes && syncRes.ok === false) {
            ok = false;
            errMsg = syncRes.error;
          }
        }
      }

      if (!ok) {
        setEditEmailModalError(
          errMsg ?? 'No se pudo actualizar el correo del socio.',
        );
        return;
      }

      const partnerName = editEmailTargetUser.name;
      setEditEmailTargetUser(null);
      setEditEmailInput('');
      setEditEmailRequireActivation(false);
      setEditEmailModalError(null);
      setFeedback({
        type: 'success',
        text: `Correo actualizado a "${cleanNew}" para ${partnerName} (nombre oficial y vinculación de comisiones intactos).`,
      });
    } finally {
      setIsSavingEmail(false);
    }
  };

  const handleOpenResetPasswordModal = (userRecord: AuthorizedUserRecord) => {
    setResetTargetUser(userRecord);
    setResetNewPassword('');
    setResetConfirmPassword('');
    setResetModalError(null);
  };

  const handleCloseResetPasswordModal = () => {
    if (isResettingPassword) return;
    setResetTargetUser(null);
    setResetNewPassword('');
    setResetConfirmPassword('');
    setResetModalError(null);
  };

  const handleSubmitAdminResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTargetUser || isResettingPassword) return;
    setResetModalError(null);

    if (!resetNewPassword.trim() || resetNewPassword.trim().length < 4) {
      setResetModalError(
        'La nueva contraseña debe tener al menos 4 caracteres.',
      );
      return;
    }

    if (resetNewPassword.trim() !== resetConfirmPassword.trim()) {
      setResetModalError('Las contraseñas no coinciden. Verifícalas.');
      return;
    }

    const result = adminResetUserPassword({
      adminUser: currentUser,
      targetEmail: resetTargetUser.email,
      newPassword: resetNewPassword,
      stateUsers: state.authorizedUsers,
    });

    if (!result.ok || !result.updatedUsers) {
      setResetModalError(
        result.error ?? 'No se pudo reiniciar la contraseña del usuario.',
      );
      return;
    }

    const updatedName = resetTargetUser.name;
    const updatedEmail = resetTargetUser.email;
    setIsResettingPassword(true);
    try {
      if (onUpdateAuthorizedUsers) {
        const syncRes = await Promise.resolve(
          onUpdateAuthorizedUsers(result.updatedUsers, {
            summary: `Contraseña reiniciada por administrador (${updatedName})`,
            details: `Cuenta: ${updatedEmail} -> Nueva contraseña asignada`,
          }),
        );
        if (syncRes && syncRes.ok === false) {
          setResetModalError(
            syncRes.error ??
              'No se pudo guardar la contraseña en Firebase Realtime Database.',
          );
          return;
        }
      }

      setResetTargetUser(null);
      setResetNewPassword('');
      setResetConfirmPassword('');
      setResetModalError(null);
      setFeedback({
        type: 'success',
        text: `Contraseña asignada y sincronizada en Firebase para ${updatedName} (${updatedEmail}).`,
      });
    } finally {
      setIsResettingPassword(false);
    }
  };

  return (
    <div data-testid="config-view" className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-2.5 text-blue-400 shrink-0">
            <Settings className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Configuración General del ERP
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-400">
              {activeSection === 'usuarios-seguridad' ? (
                <>
                  Usuarios sincronizados en tiempo real con Firebase (
                  <span className="font-mono text-slate-300">
                    x4sport/erpState/authorizedUsers
                  </span>
                  ) · Administrador:{' '}
                  <span className="font-medium text-white">{MAIN_ADMIN_EMAIL}</span>
                </>
              ) : (
                <>
                  Sincronizado en tiempo real con Firebase (
                  <span className="font-mono text-slate-300">configuracion/general</span>
                  ) · Administrador:{' '}
                  <span className="font-medium text-white">{MAIN_ADMIN_EMAIL}</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Vistas de configuración y auditoría"
          className="inline-flex w-full sm:w-auto items-center rounded-xl border border-slate-800 bg-[#080E1C] p-1 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!showAuditPanel}
            data-testid="tab-config-settings"
            onClick={() => setConfigSubTab('config')}
            className={`flex-1 sm:flex-initial inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              !showAuditPanel
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
            }`}
          >
            <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Parámetros y Gestión</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={showAuditPanel}
            data-testid="tab-config-audit-log"
            onClick={() => setConfigSubTab('bitacora')}
            className={`flex-1 sm:flex-initial inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              showAuditPanel
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
            }`}
          >
            <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Bitácora de Auditoría</span>
            <span
              className={`font-mono-num rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                showAuditPanel
                  ? 'bg-blue-700/80 text-white'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {sensitiveAuditLogs.length}
            </span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          data-testid="config-feedback"
          className={`flex items-start gap-2 rounded-xl px-4 py-3 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border border-red-500/35 bg-red-500/10 text-red-200'
              : 'border border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Formulario Maestro: Matriz de 4 Capas + Umbrales de Alertas + Identidad de Factura JPG */}
      {showAlmacenes && (
        <WarehousesConfigSection
          currentUser={currentUser}
          warehouses={state.warehouses}
          inventory={state.inventory}
          warehouseMovements={state.warehouseMovements}
          onCreateWarehouse={onCreateWarehouse}
          onUpdateWarehouse={onUpdateWarehouse}
          onExecuteWarehouseMovement={onExecuteWarehouseMovement}
        />
      )}

      {(showMatrizAlertas || showMarcaCatalogo) && (
      <form onSubmit={handleSaveGeneralParameters} className="space-y-6">
        {showMatrizAlertas && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* 1. Parámetros Matriz de 4 Capas */}
          <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                  <Layers className="h-4 w-4 text-blue-400" aria-hidden="true" />
                  Parámetros de Matriz de 4 Capas (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Reglas aplicadas a nuevas ventas y proyecciones financieras sin alterar registros históricos.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRestoreDefaultConfig}
                className="text-[11px] font-semibold text-blue-300 hover:text-white underline shrink-0"
              >
                Restaurar estándar
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="cfg-commission"
                  className="block text-xs font-medium text-slate-300"
                >
                  % Comisión Venta Directa
                </label>
                <input
                  id="cfg-commission"
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-operating"
                  className="block text-xs font-medium text-slate-300"
                >
                  % Fondo Operativo / Ads
                </label>
                <input
                  id="cfg-operating"
                  type="number"
                  step="0.01"
                  min="0"
                  max="50"
                  value={operatingFundPct}
                  onChange={(e) => setOperatingFundPct(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-growth"
                  className="block text-xs font-medium text-slate-300"
                >
                  % Reinversión Crecimiento
                </label>
                <input
                  id="cfg-growth"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={growthReinvestmentPct}
                  onChange={(e) => setGrowthReinvestmentPct(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  % Reparto Dividendos (Auto)
                </label>
                <div className="font-mono-num mt-1 flex min-h-[40px] items-center rounded-lg border border-slate-800 bg-[#080E1C] px-3 py-1.5 text-sm font-semibold text-emerald-300">
                  {dividendsAutoPct.toFixed(2)}%
                </div>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-200">
                  Participación de Dividendos por Socio (%)
                </span>
                <span
                  className={`font-mono-num text-xs font-bold ${
                    Math.abs(partnerSumPct - 100) <= 0.05
                      ? 'text-emerald-400'
                      : 'text-red-400'
                  }`}
                >
                  Total: {partnerSumPct.toFixed(2)}%
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label
                    htmlFor="cfg-jesus-pct"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Jesús (%)
                  </label>
                  <input
                    id="cfg-jesus-pct"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={jesusSharePct}
                    onChange={(e) => setJesusSharePct(e.target.value)}
                    className="font-mono-num mt-1 w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cfg-josue-pct"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Josué (%)
                  </label>
                  <input
                    id="cfg-josue-pct"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={josueSharePct}
                    onChange={(e) => setJosueSharePct(e.target.value)}
                    className="font-mono-num mt-1 w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cfg-gabriel-pct"
                    className="block text-[11px] font-medium text-slate-400"
                  >
                    Gabriel (%)
                  </label>
                  <input
                    id="cfg-gabriel-pct"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={gabrielSharePct}
                    onChange={(e) => setGabrielSharePct(e.target.value)}
                    className="font-mono-num mt-1 w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-3">
              <span className="block text-xs font-semibold text-slate-200">
                Candado de Dividendos y Sub-división de Reinversión (Capa 4a)
              </span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cfg-vital-reserve"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Mínimo Vital de Reserva (USDT)
                  </label>
                  <input
                    id="cfg-vital-reserve"
                    data-testid="cfg-vital-reserve"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100000"
                    value={vitalReserveMinUsd}
                    onChange={(e) => setVitalReserveMinUsd(e.target.value)}
                    className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Bloquea retiro de dividendos si Caja Físico &lt; ${Number(vitalReserveMinUsd || 0).toFixed(2)}.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="cfg-maritime-goal"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Meta Fondo Marítimo Masivo (USD)
                  </label>
                  <input
                    id="cfg-maritime-goal"
                    data-testid="cfg-maritime-goal"
                    type="number"
                    step="0.01"
                    min="1"
                    max="1000000"
                    value={maritimeGoalUsd}
                    onChange={(e) => setMaritimeGoalUsd(e.target.value)}
                    className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cfg-air-rotation-pct"
                    className="block text-xs font-medium text-slate-300"
                  >
                    % Pedido Aéreo Rotación Activa
                  </label>
                  <input
                    id="cfg-air-rotation-pct"
                    data-testid="cfg-air-rotation-pct"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={airRotationSharePct}
                    onChange={(e) => setAirRotationSharePct(e.target.value)}
                    className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    % Fondo Marítimo Masivo (Auto)
                  </label>
                  <div className="font-mono-num mt-1 flex min-h-[40px] items-center rounded-lg border border-slate-800 bg-[#080E1C] px-3 py-1.5 text-sm font-semibold text-blue-300">
                    {maritimeShareAutoPct.toFixed(2)}%
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Umbrales de Alertas Operativas */}
          <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6">
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                <BellRing className="h-4 w-4 text-amber-400" aria-hidden="true" />
                Umbrales de Alertas en Tiempo Real
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Controla cuándo se disparan notificaciones de stock crítico, CxC vencidas y retrasos logísticos.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="cfg-low-stock"
                  className="block text-xs font-medium text-slate-300"
                >
                  Stock mínimo crítico (uds)
                </label>
                <input
                  id="cfg-low-stock"
                  type="number"
                  step="1"
                  min="0"
                  max="500"
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Alerta modelos/tallas con ≤ {lowStockThreshold || 0} uds.
                </p>
              </div>

              <div>
                <label
                  htmlFor="cfg-cxc-days"
                  className="block text-xs font-medium text-slate-300"
                >
                  Días vencimiento CxC
                </label>
                <input
                  id="cfg-cxc-days"
                  type="number"
                  step="1"
                  min="1"
                  max="365"
                  value={receivableOverdueDays}
                  onChange={(e) => setReceivableOverdueDays(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Alerta créditos sin liquidar &gt; {receivableOverdueDays || 30} días.
                </p>
              </div>

              <div>
                <label
                  htmlFor="cfg-maritime-days"
                  className="block text-xs font-medium text-slate-300"
                >
                  Límite tránsito Marítimo (días)
                </label>
                <input
                  id="cfg-maritime-days"
                  type="number"
                  step="1"
                  min="1"
                  max="365"
                  value={maritimeTransitMaxDays}
                  onChange={(e) => setMaritimeTransitMaxDays(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-air-days"
                  className="block text-xs font-medium text-slate-300"
                >
                  Límite tránsito Aéreo (días)
                </label>
                <input
                  id="cfg-air-days"
                  type="number"
                  step="1"
                  min="1"
                  max="365"
                  value={airTransitMaxDays}
                  onChange={(e) => setAirTransitMaxDays(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* 2b. Promo Volumen Player (3+ = $15) y Candado de Margen FIFO */}
          <section
            data-testid="config-player-combo-card"
            className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6 lg:col-span-2"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                  <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  Promo Volumen Player (3+ = $15)
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Aplica precio promocional automático exclusivo a franelas versión Player en Ventas ERP y Catálogo Público, con candado de piso de margen FIFO.
                </p>
              </div>

              <label className="inline-flex items-center gap-2.5 rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-xs font-semibold text-white cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  data-testid="cfg-player-combo-enabled"
                  checked={promoEnabled}
                  onChange={(e) => setPromoEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-[#0D1526] text-emerald-500 focus:ring-emerald-400"
                />
                <span>{promoEnabled ? 'Promoción Activa' : 'Promoción Pausada'}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cfg-promo-min-qty"
                  className="block text-xs font-medium text-slate-300"
                >
                  Cantidad mínima (Player)
                </label>
                <input
                  id="cfg-promo-min-qty"
                  data-testid="cfg-promo-min-qty"
                  type="number"
                  step="1"
                  min="2"
                  max="100"
                  value={promoMinQty}
                  onChange={(e) => setPromoMinQty(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-promo-unit-price"
                  className="block text-xs font-medium text-slate-300"
                >
                  Precio promocional USD c/u
                </label>
                <input
                  id="cfg-promo-unit-price"
                  data-testid="cfg-promo-unit-price"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="1000"
                  value={promoUnitPriceUsd}
                  onChange={(e) => setPromoUnitPriceUsd(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-promo-margin-floor"
                  className="block text-xs font-medium text-slate-300"
                >
                  Piso mínimo de margen FIFO (%)
                </label>
                <input
                  id="cfg-promo-margin-floor"
                  data-testid="cfg-promo-margin-floor"
                  type="number"
                  step="0.5"
                  min="0"
                  max="95"
                  value={promoMarginFloorPct}
                  onChange={(e) => setPromoMarginFloorPct(e.target.value)}
                  className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </section>
        </div>
        )}

        {/* 3. Identidad de Factura JPG y Marca */}
        {showMarcaCatalogo && (
        <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                <Building2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                Identidad de Marca y Factura Digital JPG
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Personaliza el encabezado, logotipo oficial (acepta enlaces compartidos de Google Drive) y mensaje de pie en las facturas JPG emitidas.
              </p>
            </div>
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-[#080E1C] p-2 shrink-0">
              <img
                src={resolvedLogoPreview}
                alt="Vista previa logo tienda"
                className="h-10 w-10 rounded-lg object-cover border border-slate-700 bg-white"
              />
              <div className="text-[11px]">
                <p className="font-bold text-white">{storeName || 'X4SPORT'}</p>
                <p className="text-slate-400 truncate max-w-[140px]">
                  {storeSubtitle || 'INDUMENTARIA DEPORTIVA'}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="cfg-store-name"
                className="block text-xs font-medium text-slate-300"
              >
                Nombre de la Tienda
              </label>
              <input
                id="cfg-store-name"
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="X4SPORT"
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-store-subtitle"
                className="block text-xs font-medium text-slate-300"
              >
                Subtítulo / Rubro
              </label>
              <input
                id="cfg-store-subtitle"
                type="text"
                value={storeSubtitle}
                onChange={(e) => setStoreSubtitle(e.target.value)}
                placeholder="INDUMENTARIA DEPORTIVA"
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-store-location"
                className="block text-xs font-medium text-slate-300"
              >
                Ubicación / Ciudad
              </label>
              <input
                id="cfg-store-location"
                type="text"
                value={storeLocation}
                onChange={(e) => setStoreLocation(e.target.value)}
                placeholder="Guacara, Edo. Carabobo · Venezuela"
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="cfg-logo-url"
                className="block text-xs font-medium text-slate-300"
              >
                URL del Logo Oficial (acepta enlaces de Google Drive)
              </label>
              <input
                id="cfg-logo-url"
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="/assets/aistudio/image_992adf2a.jpg o https://drive.google.com/file/d/..."
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-invoice-footer"
                className="block text-xs font-medium text-slate-300"
              >
                Mensaje al Pie de Factura JPG
              </label>
              <input
                id="cfg-invoice-footer"
                type="text"
                value={invoiceFooterMessage}
                onChange={(e) => setInvoiceFooterMessage(e.target.value)}
                placeholder="Gracias por comprar en X4SPORT"
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        </section>
        )}


        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0D1526] px-5 py-4">
          <span className="text-[11px] text-slate-400">
            {generalConfig.updatedAt
              ? `Última sincronización: ${new Date(
                  generalConfig.updatedAt,
                ).toLocaleString('es-VE', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}`
              : 'Usando parámetros iniciales estándar'}
          </span>
          <button
            type="submit"
            data-testid="btn-save-general-config"
            disabled={savingGeneral}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {savingGeneral
              ? 'Guardando en Firebase...'
              : 'Guardar Configuración General'}
          </button>
        </div>
      </form>
      )}

      {/* Gestión de Usuarios y Socios Autorizados (Roles SAP) */}
      {showUsuariosSeguridad && (
      <>
      <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
              <Users className="h-4 w-4 text-blue-400" aria-hidden="true" />
              Gestión de Usuarios y Socios Autorizados (Roles SAP)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Pre-registra nuevos socios y colaboradores. En su primer login verificarán su correo con código OTP y crearán su contraseña personal.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddUserForm((prev) => !prev)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-semibold text-blue-200 hover:bg-blue-600/25 hover:text-white transition-colors"
          >
            {showAddUserForm ? (
              <>
                <X className="h-3.5 w-3.5" />
                <span>Cancelar</span>
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5" />
                <span>Pre-registrar Usuario</span>
              </>
            )}
          </button>
        </div>

        {showAddUserForm && (
          <form
            onSubmit={(e) => void handleAddAuthorizedUser(e)}
            className="rounded-xl border border-blue-500/30 bg-[#070D19] p-4 space-y-3"
          >
            <h3 className="text-xs font-bold text-white flex items-center gap-2">
              <Plus className="h-3.5 w-3.5 text-blue-400" />
              Pre-registro de Nuevo Usuario ERP
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Nombre Completo *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ej. Carlos Mendoza"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Correo Electrónico *
                </label>
                <input
                  type="email"
                  required
                  placeholder="carlos@x4sport.app o gmail"
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Rol en el ERP
                </label>
                <select
                  value={newUserRole}
                  onChange={(e) =>
                    setNewUserRole(e.target.value as 'partner' | 'admin')
                  }
                  className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                >
                  <option value="partner">Socio Operativo</option>
                  <option value="admin">Administrador Secundario</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Teléfono / WhatsApp
                </label>
                <input
                  type="text"
                  placeholder="+58 412-..."
                  value={newUserPhone}
                  onChange={(e) => setNewUserPhone(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={savingNewUser}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors shadow-sm disabled:opacity-60"
              >
                <UserCheck className="h-3.5 w-3.5" />
                <span>{savingNewUser ? 'Guardando...' : 'Guardar Pre-registro'}</span>
              </button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-slate-800 bg-[#070D19] overflow-hidden">
          <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-800/80">
            {authorizedUsersList.map((u) => {
              const isRootAdmin = isMainAdminEmail(u.email);
              const canEditEmail = canEditAuthorizedUserEmail(u);
              const canDelete = canDeleteAuthorizedUser(currentUser, u);
              return (
                <div
                  key={u.id}
                  data-testid={`user-card-${u.email}`}
                  className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div
                      className={`h-9 w-9 rounded-lg ${
                        u.avatarBg || 'bg-blue-600'
                      } flex items-center justify-center text-white text-xs font-bold shrink-0 mt-0.5`}
                    >
                      {u.name.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white">
                        {u.name}
                      </p>
                      <p className="break-all text-xs text-slate-400">
                        {u.email}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                          {u.role === 'admin' ? 'Admin' : 'Socio'}
                        </span>
                        {isRootAdmin && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/30">
                            Cuenta Raíz
                          </span>
                        )}
                        {u.firstLoginPending ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Primer ingreso pendiente
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Activo
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/70 sm:border-0 sm:pt-0 shrink-0">
                    {canEditEmail && (
                      <button
                        type="button"
                        data-testid={`btn-edit-email-${u.email}`}
                        onClick={() => handleOpenEditEmailModal(u)}
                        title={`Editar correo de ${u.name}`}
                        className="inline-flex flex-1 sm:flex-initial min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 hover:text-white transition-colors whitespace-nowrap"
                      >
                        <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Editar Correo</span>
                      </button>
                    )}

                    <button
                      type="button"
                      data-testid={`btn-reset-password-${u.email}`}
                      onClick={() => handleOpenResetPasswordModal(u)}
                      title={`Reiniciar contraseña de ${u.name}`}
                      className="inline-flex flex-1 sm:flex-initial min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-600/15 px-3 py-1.5 text-[11px] font-semibold text-blue-200 hover:bg-blue-600/25 hover:text-white transition-colors whitespace-nowrap"
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Reiniciar contraseña</span>
                    </button>

                    {canDelete && (
                      <button
                        type="button"
                        data-testid={`btn-delete-user-${u.email}`}
                        onClick={() => handleOpenDeleteUserModal(u)}
                        title={`Eliminar acceso a ${u.name}`}
                        aria-label={`Eliminar acceso a ${u.name}`}
                        className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 p-1.5 text-red-400 hover:bg-red-500/20 hover:text-red-300 transition-colors shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {onOpenChangePassword && (
        <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
              <Lock className="h-4 w-4 text-blue-400" aria-hidden="true" />
              Seguridad de Cuenta Administrativa
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Actualiza la contraseña de tu sesión actual ({currentUser?.email ?? MAIN_ADMIN_EMAIL}) con sincronización inmediata en Firebase.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenChangePassword}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-600/15 px-4 py-2 text-xs font-semibold text-blue-200 transition-colors hover:bg-blue-600/25 hover:text-white whitespace-nowrap shrink-0"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            Cambiar Mi Contraseña
          </button>
        </section>
      )}

      {/* Seguridad Biométrica del Dispositivo Actual (localStorage únicamente) */}
      <section
        data-testid="config-biometric-security"
        className="space-y-3 rounded-xl border border-slate-800 bg-[#0D1526] p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
              <Fingerprint className="h-4 w-4 text-[#38bdf8]" aria-hidden="true" />
              Seguridad Biométrica en este Dispositivo (Huella / Face ID)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {!biometricAvailable
                ? 'Este navegador o dispositivo no reporta un sensor biométrico local disponible.'
                : registeredBiometric
                  ? `Huella vinculada localmente en este equipo para ${registeredBiometric.userName} (${registeredBiometric.username}). Nunca se envía a la nube.`
                  : 'Vincula tu huella dactilar o Face ID únicamente en este dispositivo para ingresar en 1 toque sin reescribir tu contraseña.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {biometricAvailable && registeredBiometric ? (
              <button
                type="button"
                data-testid="btn-config-disable-biometric"
                onClick={() => {
                  clearDeviceBiometric();
                  setRegisteredBiometric(null);
                  setBiometricFeedback({
                    type: 'success',
                    text: 'Huella desvinculada de este dispositivo.',
                  });
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 hover:text-red-200 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Desactivar Huella en este Equipo
              </button>
            ) : (
              <button
                type="button"
                data-testid="btn-config-enable-biometric"
                disabled={!biometricAvailable || !currentUser || biometricBusy}
                onClick={async () => {
                  if (!currentUser) return;
                  setBiometricBusy(true);
                  setBiometricFeedback(null);
                  try {
                    const result = await registerDeviceBiometric({
                      id: currentUser.id,
                      name: currentUser.name,
                      username: currentUser.email,
                    });
                    if (!result.ok) {
                      setBiometricFeedback({ type: 'error', text: result.error });
                      return;
                    }
                    setRegisteredBiometric(result.data);
                    setBiometricFeedback({
                      type: 'success',
                      text: `Huella activada en este dispositivo para ${result.data.userName}.`,
                    });
                  } finally {
                    setBiometricBusy(false);
                  }
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#38bdf8] hover:bg-sky-300 px-4 py-2 text-xs font-bold text-slate-950 transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Fingerprint className="h-4 w-4" aria-hidden="true" />
                {biometricBusy ? 'Activando...' : 'Activar Huella en este Equipo'}
              </button>
            )}
          </div>
        </div>

        {biometricFeedback && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs font-medium ${
              biometricFeedback.type === 'success'
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/35 bg-red-500/10 text-red-200'
            }`}
          >
            {biometricFeedback.text}
          </div>
        )}
      </section>

      {/* Envío de Códigos OTP por Correo (EmailJS) — Formulario aislado en configuracion/general */}
      {canAccessConfiguration(currentUser) && (
        <form onSubmit={(e) => void handleSaveEmailJsConfig(e)}>
          <section
            data-testid="config-emailjs-section"
            className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6"
          >
            <div>
              <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                <Mail className="h-4 w-4 text-blue-400" aria-hidden="true" />
                Envío de Códigos OTP por Correo (EmailJS)
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Configura tu cuenta gratuita de EmailJS para enviar códigos OTP de 6 dígitos en producción sin exponerlos en pantalla. Variables enviadas en la plantilla:{' '}
                <code className="font-mono text-[11px] text-blue-300">
                  {'{{to_email}}'}
                </code>
                ,{' '}
                <code className="font-mono text-[11px] text-blue-300">
                  {'{{to_name}}'}
                </code>
                ,{' '}
                <code className="font-mono text-[11px] text-blue-300">
                  {'{{otp_code}}'}
                </code>{' '}
                y{' '}
                <code className="font-mono text-[11px] text-blue-300">
                  {'{{app_name}}'}
                </code>
                .
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cfg-emailjs-service-id"
                  className="block text-xs font-medium text-slate-300"
                >
                  Service ID
                </label>
                <input
                  id="cfg-emailjs-service-id"
                  type="text"
                  value={emailJsServiceId}
                  onChange={(e) => setEmailJsServiceId(e.target.value)}
                  placeholder="service_xxxxxxx"
                  className="font-mono mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-emailjs-template-id"
                  className="block text-xs font-medium text-slate-300"
                >
                  Template ID
                </label>
                <input
                  id="cfg-emailjs-template-id"
                  type="text"
                  value={emailJsTemplateId}
                  onChange={(e) => setEmailJsTemplateId(e.target.value)}
                  placeholder="template_xxxxxxx"
                  className="font-mono mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cfg-emailjs-public-key"
                  className="block text-xs font-medium text-slate-300"
                >
                  Public Key
                </label>
                <input
                  id="cfg-emailjs-public-key"
                  type="text"
                  value={emailJsPublicKey}
                  onChange={(e) => setEmailJsPublicKey(e.target.value)}
                  placeholder="Tu Public Key de EmailJS"
                  className="font-mono mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {emailJsFeedback && (
              <div
                role="status"
                data-testid="emailjs-feedback"
                className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
                  emailJsFeedback.type === 'error'
                    ? 'border border-red-500/35 bg-red-500/10 text-red-200'
                    : 'border border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                {emailJsFeedback.type === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{emailJsFeedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
              <span className="text-[11px] text-slate-400">
                Guarda únicamente los ajustes de EmailJS en <span className="font-mono text-slate-300">configuracion/general</span> sin afectar usuarios.
              </span>
              <button
                type="submit"
                data-testid="btn-save-emailjs-config"
                disabled={savingEmailJs}
                className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                {savingEmailJs ? 'Guardando...' : 'Guardar Ajustes EmailJS'}
              </button>
            </div>
          </section>
        </form>
      )}
      </>
      )}

      {/* Catálogo Público Interactivo */}
      {showMarcaCatalogo && (
          <section className="space-y-3 rounded-xl border border-slate-800 bg-[#0D1526] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Store className="h-4 w-4 text-blue-400" aria-hidden="true" />
                  Catálogo Público Interactivo (WhatsApp)
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Activa o pausa el enlace público sincronizado en tiempo real con el inventario FIFO.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={catalogEnabled}
                aria-label="Activar catálogo público para clientes"
                data-testid="settings-catalog-switch"
                onClick={() => onToggleCatalogEnabled(!catalogEnabled)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                  catalogEnabled
                    ? 'border-emerald-400/50 bg-emerald-600'
                    : 'border-slate-600 bg-slate-800'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    catalogEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyCatalogUrl()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#080E1C] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white"
              >
                {copiedCatalogUrl ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                )}
                {copiedCatalogUrl ? '¡Enlace copiado!' : 'Copiar Enlace'}
              </button>

              <button
                type="button"
                onClick={onOpenCatalogAdmin}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-semibold text-blue-200 hover:bg-blue-600/25 hover:text-white"
              >
                Gestionar Fotos y Vista Previa
              </button>
            </div>
          </section>
      )}

      {/* Tasas de Cambio Globales (BCV / USDT) */}
      {showTasas && (
          <section className="space-y-3 rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-white">
              Tasas de Cambio Globales (BCV / USDT)
            </h2>
            <form
              onSubmit={handleSaveRates}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              <div>
                <label
                  htmlFor="settings-bcv"
                  className="block text-xs font-medium text-slate-300"
                >
                  Tasa BCV (Bs/USD)
                </label>
                <input
                  id="settings-bcv"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={bcvInput}
                  onChange={(e) => {
                    setBcvInput(e.target.value);
                    setRatesError(null);
                  }}
                  className="font-mono-num mt-1 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="settings-usdt"
                  className="block text-xs font-medium text-slate-300"
                >
                  Tasa USDT (Bs/USDT)
                </label>
                <input
                  id="settings-usdt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={usdtInput}
                  onChange={(e) => {
                    setUsdtInput(e.target.value);
                    setRatesError(null);
                  }}
                  className="font-mono-num mt-1 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>

              {ratesError && (
                <p
                  role="alert"
                  className="sm:col-span-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300"
                >
                  {ratesError}
                </p>
              )}

              <div className="sm:col-span-2 flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void onSyncRatesFromApi()}
                  disabled={rateSync.status === 'loading' || isSavingRates}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-700 bg-[#080E1C] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
                >
                  <Globe className="h-4 w-4" aria-hidden="true" />
                  {rateSync.status === 'loading'
                    ? 'Sincronizando...'
                    : 'Sincronizar API'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingRates}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${isSavingRates ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {isSavingRates ? 'Sincronizando...' : 'Guardar Tasas'}
                </button>
              </div>
            </form>
          </section>
      )}

      {/* Respaldo Completo Excel (.xlsx), Sincronización y Google Calendar */}
      {showRespaldo && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-5">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Respaldo Completo del ERP (.xlsx) y Sincronización
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Descarga un libro Excel con todas las hojas del negocio y snapshot exacto, o restaura un respaldo completo en caso de pérdida de datos.
                </p>
              </div>

              <input
                ref={restoreFileInputRef}
                type="file"
                accept=".xlsx,.xls"
                data-testid="input-restore-full-backup-xlsx"
                onChange={(e) => void handleSelectRestoreBackupFile(e)}
                className="hidden"
              />

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  data-testid="btn-download-full-backup-xlsx"
                  onClick={handleDownloadFullBackupExcel}
                  disabled={downloadingFullBackup}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {downloadingFullBackup
                    ? 'Generando respaldo...'
                    : 'Descargar Respaldo Completo (.xlsx)'}
                </button>

                {onRestoreFullState && (
                  <button
                    type="button"
                    data-testid="btn-restore-full-backup-xlsx"
                    onClick={() => restoreFileInputRef.current?.click()}
                    disabled={isParsingBackup || isRestoringBackup}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 hover:text-white disabled:opacity-60"
                  >
                    <UploadCloud className="h-4 w-4" aria-hidden="true" />
                    {isParsingBackup
                      ? 'Validando archivo...'
                      : 'Restaurar Respaldo (.xlsx)'}
                  </button>
                )}
              </div>

              {pendingRestoreBackup && (
                <div
                  data-testid="restore-backup-confirmation"
                  className="space-y-3 rounded-xl border border-amber-500/40 bg-[#080E1C] p-4"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-semibold text-white">
                        Confirmar restauración desde:{' '}
                        <span className="font-mono text-amber-300 break-all">
                          {pendingRestoreBackup.fileName}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-300">
                        Este respaldo contiene{' '}
                        <strong className="text-white">
                          {pendingRestoreBackup.state.inventory.length}
                        </strong>{' '}
                        productos (SKUs),{' '}
                        <strong className="text-white">
                          {pendingRestoreBackup.state.sales.length}
                        </strong>{' '}
                        ventas,{' '}
                        <strong className="text-white">
                          {pendingRestoreBackup.state.purchaseBatches?.length ||
                            pendingRestoreBackup.state.purchases.length}
                        </strong>{' '}
                        compras/lotes,{' '}
                        <strong className="text-white">
                          {pendingRestoreBackup.state.receivables.length}
                        </strong>{' '}
                        CxC y caja de{' '}
                        <strong className="font-mono-num text-emerald-400">
                          {formatUSD(pendingRestoreBackup.state.cashOnHand)}
                        </strong>
                        . Al confirmar se reemplazará el estado actual en Firebase.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      data-testid="btn-cancel-restore-backup"
                      onClick={() => setPendingRestoreBackup(null)}
                      disabled={isRestoringBackup}
                      className="min-h-[36px] rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      data-testid="btn-confirm-restore-backup"
                      onClick={() => void handleConfirmRestoreBackup()}
                      disabled={isRestoringBackup}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {isRestoringBackup
                        ? 'Restaurando en Firebase...'
                        : 'Confirmar y Restaurar Todo'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 border-t border-slate-800/80 pt-3">
                <button
                  type="button"
                  data-testid="btn-open-excel-import"
                  onClick={onOpenExcelImport}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-600/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-600/25 hover:text-white"
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  Sincronizar Excel (.xlsx)
                </button>

                <button
                  type="button"
                  onClick={() => void handleDownloadStandaloneHtml()}
                  disabled={downloadingHtml}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-700 bg-[#080E1C] px-3.5 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-60"
                >
                  <Download className="h-4 w-4 text-blue-400" aria-hidden="true" />
                  {downloadingHtml ? 'Generando...' : 'Descargar index.html'}
                </button>
              </div>
            </section>

            <GoogleCalendarBanner
              variant="card"
              authState={calendarAuth}
              onConnect={onConnectGoogleCalendar}
              onDisconnect={onDisconnectGoogleCalendar}
            />
          </div>
        </div>
      )}

      {/* Bitácora de Auditoría de Acciones Sensibles */}
      {showAuditPanel && (
        <section
          data-testid="config-sensitive-audit-log"
          aria-labelledby="audit-log-heading"
          className="space-y-4 rounded-xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              <div className="rounded-xl border border-blue-500/35 bg-blue-500/10 p-2.5 text-blue-400 shrink-0">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="audit-log-heading"
                  className="font-display text-base sm:text-lg font-bold text-white"
                >
                  Bitácora de Auditoría de Acciones Sensibles
                </h2>
                <p className="mt-0.5 text-xs text-slate-400 leading-relaxed">
                  Trazabilidad atómica de reversos CxC, ajustes manuales de stock, descruces, ediciones en bloque, arqueos con ajuste, usuarios/matriz y ventas bajo margen. Últimos{' '}
                  <span className="font-mono-num text-slate-200 font-semibold">
                    {MAX_SENSITIVE_AUDIT_LOGS}
                  </span>{' '}
                  eventos (sin ruido de ventas o compras normales).
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start shrink-0 rounded-lg border border-slate-800 bg-[#080E1C] px-3 py-1.5 text-xs">
              <span className="text-slate-400">Registros:</span>
              <span
                data-testid="audit-log-counter"
                className="font-mono-num font-bold text-white"
              >
                {filteredAuditLogs.length} / {sensitiveAuditLogs.length}
              </span>
            </div>
          </div>

          {/* Filtros rápidos: Socio, Tipo de Acción y Búsqueda */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="audit-filter-actor"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
              >
                Socio / Ejecutor
              </label>
              <select
                id="audit-filter-actor"
                data-testid="audit-filter-actor"
                value={auditActorFilter}
                onChange={(e) => setAuditActorFilter(e.target.value)}
                className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs font-medium text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {auditActorOptions.map((actor) => (
                  <option key={actor} value={actor}>
                    {actor}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="audit-filter-action"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
              >
                Tipo de Acción
              </label>
              <select
                id="audit-filter-action"
                data-testid="audit-filter-action"
                value={auditActionFilter}
                onChange={(e) =>
                  setAuditActionFilter(
                    e.target.value as 'Todas' | SensitiveAuditActionType,
                  )
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs font-medium text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="Todas">Todas</option>
                <option value="REVERSO_ABONO_CXC">Reverso CxC</option>
                <option value="AJUSTE_INVENTARIO">Ajuste Stock</option>
                <option value="EDICION_BLOQUE_MODELO">Edición en Bloque</option>
                <option value="ARQUEO_CAJA">Arqueo de Caja</option>
                <option value="GESTION_USUARIO_CONFIG">Usuarios / Config</option>
                <option value="VENTA_BAJO_MARGEN">Bajo Margen</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="audit-filter-search"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
              >
                Búsqueda rápida
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  id="audit-filter-search"
                  data-testid="audit-filter-search"
                  type="search"
                  value={auditSearchQuery}
                  onChange={(e) => setAuditSearchQuery(e.target.value)}
                  placeholder="Factura, modelo, cliente o detalle..."
                  className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          {(auditActorFilter !== 'Todos' ||
            auditActionFilter !== 'Todas' ||
            auditSearchQuery.trim() !== '') && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#080E1C] px-3 py-2 text-xs text-slate-300">
              <span>
                Mostrando <strong className="font-mono-num text-white">{filteredAuditLogs.length}</strong> de{' '}
                <strong className="font-mono-num text-white">{sensitiveAuditLogs.length}</strong> eventos registrados
              </span>
              <button
                type="button"
                data-testid="btn-reset-audit-filters"
                onClick={() => {
                  setAuditActorFilter('Todos');
                  setAuditActionFilter('Todas');
                  setAuditSearchQuery('');
                }}
                className="font-semibold text-blue-400 hover:text-blue-300 underline"
              >
                Limpiar filtros
              </button>
            </div>
          )}

          {/* Lista cronológica compacta mobile-first */}
          {filteredAuditLogs.length === 0 ? (
            <div
              data-testid="audit-log-empty"
              className="rounded-xl border border-slate-800/80 bg-[#080E1C] px-4 py-8 text-center"
            >
              <History
                className="mx-auto h-7 w-7 text-slate-500 mb-2"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-slate-200">
                {sensitiveAuditLogs.length === 0
                  ? 'Aún no hay acciones sensibles registradas'
                  : 'Ningún registro coincide con los filtros actuales'}
              </p>
              <p className="mt-1 text-xs text-slate-400 max-w-md mx-auto">
                {sensitiveAuditLogs.length === 0
                  ? 'Los reversos de abonos CxC, ajustes manuales de inventario, ediciones en bloque, arqueos con ajuste y cambios de usuarios/matriz aparecerán aquí cronológicamente.'
                  : 'Prueba seleccionando "Todos" o limpiando la búsqueda rápida.'}
              </p>
            </div>
          ) : (
            <div data-testid="audit-log-list" className="space-y-2.5">
              {filteredAuditLogs.map((entry) => {
                const meta = SENSITIVE_AUDIT_ACTION_META[entry.actionType] ?? {
                  label: entry.actionType,
                  severity: 'blue' as const,
                };
                const badgeClass =
                  meta.severity === 'red'
                    ? 'border-red-500/35 bg-red-500/15 text-red-200'
                    : meta.severity === 'amber'
                      ? 'border-amber-500/35 bg-amber-500/15 text-amber-200'
                      : 'border-blue-500/35 bg-blue-500/15 text-blue-200';
                const railClass =
                  meta.severity === 'red'
                    ? 'border-l-red-500/70'
                    : meta.severity === 'amber'
                      ? 'border-l-amber-500/70'
                      : 'border-l-blue-500/70';

                return (
                  <article
                    key={entry.id}
                    data-testid={`audit-log-entry-${entry.actionType}`}
                    className={`rounded-xl border border-slate-800 border-l-4 ${railClass} bg-[#080E1C] p-3.5 sm:p-4 space-y-1.5`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-xs font-semibold text-slate-200">
                          {entry.actorName}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          · {formatSensitiveAuditTimestamp(entry.timestamp)}
                        </span>
                      </div>

                      {typeof entry.amountUsd === 'number' && (
                        <span className="font-mono-num text-xs font-bold text-white bg-slate-900 border border-slate-700/80 rounded-md px-2 py-0.5 shrink-0">
                          {formatUSD(entry.amountUsd)}
                        </span>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm font-semibold text-white leading-snug">
                      {entry.summary}
                    </p>
                    <p className="text-[11px] sm:text-xs text-slate-300 leading-relaxed break-words">
                      {entry.details}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Versión del sistema */}
      <div
        data-testid="config-system-version"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-[#080E1C]/70 px-4 py-3 text-xs text-slate-400"
      >
        <span className="font-medium text-slate-500">X4SPORT ERP</span>
        <span className="font-mono text-[11px] text-slate-300">
          Versión v2.4 · Remix Maestro (Nov 2026)
        </span>
      </div>

      {/* Modal Admin: Confirmar eliminación de usuario autorizado */}
      {deleteTargetUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-delete-user-title"
          data-testid="admin-delete-user-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040812]/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-[#080F1E] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl border border-red-500/35 bg-red-500/15 p-2 text-red-400">
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="admin-delete-user-title"
                    className="font-display text-base font-bold text-white"
                  >
                    Eliminar Usuario Autorizado
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate max-w-[260px]">
                    {deleteTargetUser.name} · {deleteTargetUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseDeleteUserModal}
                disabled={isDeletingUser}
                aria-label="Cerrar confirmación de eliminación"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs text-slate-300 leading-relaxed">
              {deleteUserModalError && (
                <div
                  role="alert"
                  data-testid="admin-delete-user-error"
                  className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs text-red-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{deleteUserModalError}</span>
                </div>
              )}

              <p>
                ¿Confirmas que deseas revocar y eliminar permanentemente el acceso de{' '}
                <strong className="text-white">{deleteTargetUser.name}</strong> (
                <span className="font-mono text-red-300">{deleteTargetUser.email}</span>
                )?
              </p>
              <div className="rounded-xl border border-slate-800 bg-[#070D19] p-3 text-[11px] text-slate-400">
                Sus ventas, comisiones, abonos y registros históricos permanecerán intactos en el historial financiero del ERP.
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                data-testid="btn-cancel-delete-user"
                onClick={handleCloseDeleteUserModal}
                disabled={isDeletingUser}
                className="min-h-[40px] rounded-xl border border-slate-700 bg-[#0D1526] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-user"
                onClick={() => void handleConfirmDeleteUser()}
                disabled={isDeletingUser}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-60"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isDeletingUser ? 'Eliminando...' : 'Aceptar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Admin: Editar Correo de Socio / Usuario */}
      {editEmailTargetUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-edit-email-title"
          data-testid="admin-edit-email-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040812]/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-sky-500/30 bg-[#080F1E] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl border border-sky-500/35 bg-sky-500/15 p-2 text-sky-400">
                  <Mail className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="admin-edit-email-title"
                    className="font-display text-base font-bold text-white"
                  >
                    Editar Correo de Acceso
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate max-w-[260px]">
                    Actualización sincronizada en Firebase RTDB
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseEditEmailModal}
                disabled={isSavingEmail}
                aria-label="Cerrar modal de edición de correo"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitEditEmail(e)} className="mt-4 space-y-4">
              {editEmailModalError && (
                <div
                  role="alert"
                  data-testid="admin-edit-email-error"
                  className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs text-red-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{editEmailModalError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nombre Oficial de Socio (bloqueado)
                </label>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0D1526] px-3 py-2.5 text-xs font-semibold text-white">
                  <span data-testid="edit-email-locked-name">{editEmailTargetUser.name}</span>
                  <Lock className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Mantiene intacta la vinculación automática con comisiones del 4%, dividendos y trazabilidad en comprobantes.
                </p>
              </div>

              <div>
                <label
                  htmlFor="admin-edit-email-input"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Nuevo Correo Electrónico *
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 h-4 w-4 text-slate-500" />
                  <input
                    id="admin-edit-email-input"
                    data-testid="input-admin-edit-email"
                    type="email"
                    required
                    placeholder="socio.real@gmail.com"
                    value={editEmailInput}
                    onChange={(e) => {
                      setEditEmailInput(e.target.value);
                      setEditEmailModalError(null);
                    }}
                    className="w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#070D19] pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#070D19] p-3 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="checkbox-require-password-activation"
                  checked={editEmailRequireActivation}
                  onChange={(e) => setEditEmailRequireActivation(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-sky-500 focus:ring-sky-500"
                />
                <span>
                  Requerir creación de nueva contraseña personal en el próximo ingreso (flujo de primer acceso).
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleCloseEditEmailModal}
                  disabled={isSavingEmail}
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#0D1526] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="btn-submit-admin-edit-email"
                  disabled={isSavingEmail}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSavingEmail ? 'Guardando...' : 'Aceptar'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Admin: Reiniciar / Asignar contraseña de usuario */}
      {resetTargetUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-reset-password-title"
          data-testid="admin-reset-password-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040812]/85 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#080F1E] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl border border-blue-500/35 bg-blue-500/15 p-2 text-blue-400">
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="admin-reset-password-title"
                    className="font-display text-base font-bold text-white"
                  >
                    Reiniciar contraseña
                  </h2>
                  <p className="text-[11px] text-slate-400 truncate max-w-[260px]">
                    {resetTargetUser.name} · {resetTargetUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseResetPasswordModal}
                disabled={isResettingPassword}
                aria-label="Cerrar modal de reinicio"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSubmitAdminResetPassword(e)}
              className="mt-4 space-y-4"
            >
              {resetModalError && (
                <div
                  role="alert"
                  data-testid="admin-reset-password-error"
                  className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs text-red-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{resetModalError}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-reset-new-password"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Nueva contraseña
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-500" />
                  <input
                    id="admin-reset-new-password"
                    data-testid="input-admin-reset-new-password"
                    type="password"
                    required
                    minLength={4}
                    placeholder="Mínimo 4 caracteres"
                    value={resetNewPassword}
                    onChange={(e) => {
                      setResetNewPassword(e.target.value);
                      setResetModalError(null);
                    }}
                    className="w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#070D19] pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-reset-confirm-password"
                  className="block text-xs font-medium text-slate-300 mb-1"
                >
                  Confirmar contraseña
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-500" />
                  <input
                    id="admin-reset-confirm-password"
                    data-testid="input-admin-reset-confirm-password"
                    type="password"
                    required
                    minLength={4}
                    placeholder="Repite la nueva contraseña"
                    value={resetConfirmPassword}
                    onChange={(e) => {
                      setResetConfirmPassword(e.target.value);
                      setResetModalError(null);
                    }}
                    className="w-full min-h-[40px] rounded-xl border border-slate-700 bg-[#070D19] pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleCloseResetPasswordModal}
                  disabled={isResettingPassword}
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#0D1526] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="btn-submit-admin-reset-password"
                  disabled={isResettingPassword}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isResettingPassword ? 'Guardando...' : 'Guardar contraseña'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
