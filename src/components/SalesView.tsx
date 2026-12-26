import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Ban,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  FileImage,
  History,
  Loader2,
  Percent,
  Plus,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AppState,
  BrandIdentityConfig,
  InventoryItem,
  JerseySize,
  JerseyVersion,
  MatrixConfigParams,
  PaymentMethod,
  PaymentSplit,
  PaymentStatus,
  PlayerComboSettings,
  SaleRecord,
  SellerName,
  SinglePaymentMethod,
  TeamCategory,
} from '../types/erp';
import { isAdminUser, type ERPUser } from '../utils/auth';
import type {
  ConvertSaleToReceivableInput,
  PricingAdjustMode,
  RegisterMultiSaleInput,
  UpsertCustomerInput,
  VoidSaleInput,
} from '../utils/finance';
import {
  calculateDiscountedUnitPrice,
  compareJerseySizes,
  DEFAULT_GENERAL_CONFIG,
  doesItemMatchTeamFilter,
  doesSaleMatchSearchQuery,
  formatUSD,
  formatVES,
  normalizeCanonicalTeam,
  normalizeVersionDisplay,
  previewFifoConsumption,
  round2,
  WHOLESALE_DISCOUNT_PCT,
} from '../utils/finance';
import {
  buildCustomerDirectory,
  evaluateCustomerStatus,
  isWalkInCustomerName,
  normalizeCustomerText,
  searchCustomerDirectory,
  type CustomerHistorySummary,
} from '../utils/customers';
import {
  buildSaleCalendarEvent,
  createGoogleCalendarEvent,
  shouldScheduleSaleCalendarEvent,
  type GoogleCalendarAuthState,
} from '../utils/googleCalendar';
import {
  downloadJpgDataUrl,
  renderSaleReceiptJpgDataUrl,
} from '../utils/receiptJpg';
import { TransactionConfirmModal } from './TransactionConfirmModal';
import {
  formatConfirmUsdt,
  type TransactionConfirmRequest,
} from '../utils/transactionConfirm';
import {
  ALL_WAREHOUSES_FILTER_VALUE,
  doesSaleMatchWarehouse,
  getAvailableOriginWarehousesForSku,
  getDefaultOriginWarehouseId,
  getSellableSkuStock,
  getSkuStockInWarehouse,
  getWarehouseFilterOptions,
  isAllWarehousesFilter,
  resolveEffectiveWarehouses,
  resolveWarehouseName,
} from '../utils/warehouses';
import {
  calculatePlayerComboCart,
  DEFAULT_PLAYER_COMBO_SETTINGS,
  evaluateSaleMarginFloor,
  normalizePlayerComboSettings,
} from '../utils/playerComboPricing';

interface SalesViewProps {
  state: AppState;
  currentUser?: ERPUser | null;
  activeSection?: 'registrar' | 'historial';
  matrixParams?: MatrixConfigParams;
  brandIdentity?: BrandIdentityConfig;
  playerComboSettings?: PlayerComboSettings;
  calendarAuth?: GoogleCalendarAuthState;
  onConnectGoogleCalendar?: () => Promise<boolean>;
  onDisconnectGoogleCalendar?: () => Promise<void>;
  onCalendarAuthExpired?: () => void;
  onAttachSaleCalendarMetadata?: (
    saleId: string,
    eventId: string,
    htmlLink?: string,
  ) => void;
  onRegisterMultiSale: (
    input: RegisterMultiSaleInput,
  ) =>
    | Promise<{ ok: boolean; error?: string; createdSale?: SaleRecord }>
    | { ok: boolean; error?: string; createdSale?: SaleRecord };
  onSaveCustomerProfile?: (
    input: UpsertCustomerInput,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onConvertSaleToReceivable?: (
    input: ConvertSaleToReceivableInput,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onVoidSale?: (
    input: VoidSaleInput,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onNavigateToReturn?: (saleId: string) => void;
}

interface CartLine {
  lineId: string;
  skuId: string;
  modelLabel: string;
  version: JerseyVersion;
  size: JerseySize;
  quantity: number;
  baseUnitPrice: number;
  discountLabel?: string;
  unitPrice: number;
  subtotal: number;
  isManualPrice?: boolean;
  /** Almacén de origen interno (estrictamente oculto en la factura del cliente). */
  originWarehouseId?: string;
  originWarehouseName?: string;
}

interface MinimalModelCardGroup {
  groupKey: string;
  model: string;
  version: 'Fans' | 'Player' | 'Retro';
  canonicalTeam: TeamCategory;
  sizeItems: Array<{
    item: InventoryItem;
    availableStock: number;
  }>;
}

const SELLERS: SellerName[] = ['Jesús', 'Josué', 'Gabriel', 'Sin Asignar'];
const CORE_TEAM_FILTERS = [
  'Todos',
  'Real Madrid',
  'Barcelona',
  'Manchester City',
  'PSG',
  'Selecciones',
] as const;

const SINGLE_PAYMENT_METHODS: SinglePaymentMethod[] = [
  'Efectivo ($)',
  'Binance USDT',
  'Zelle',
  'Pago Móvil / Bs',
];
const ALL_PAYMENT_METHODS: PaymentMethod[] = [
  ...SINGLE_PAYMENT_METHODS,
  'Pago Mixto',
];

const SALE_PAYMENT_METHOD_META: Record<
  PaymentMethod,
  { badge: string; stripClass: string; subtitle: string }
> = {
  'Efectivo ($)': {
    badge: 'USD',
    stripClass: 'bg-emerald-500/25',
    subtitle: 'Dólares en efectivo · Caja física',
  },
  'Binance USDT': {
    badge: 'USDT',
    stripClass: 'bg-amber-500/25',
    subtitle: 'Transferencia digital en USDT',
  },
  Zelle: {
    badge: 'ZELLE',
    stripClass: 'bg-purple-500/25',
    subtitle: 'Transferencia bancaria USD',
  },
  'Pago Móvil / Bs': {
    badge: 'BS',
    stripClass: 'bg-red-500/20',
    subtitle: 'Bolívares calculados a tasa BCV',
  },
  'Pago Mixto': {
    badge: 'MIXTO',
    stripClass: 'bg-cyan-500/25',
    subtitle: 'Combinar dos o más métodos de pago',
  },
};

function renderSalePaymentMethodIcon(
  method: PaymentMethod,
  showInitialPrompt = false,
) {
  if (showInitialPrompt) {
    return (
      <svg
        viewBox="0 0 24 18"
        className="w-[22px] h-[17px]"
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2.5"
          width="20"
          height="13"
          rx="2.5"
          fill="#2563EB"
          fillOpacity="0.18"
          stroke="#3B82F6"
          strokeWidth="1.5"
        />
        <path d="M2 6.5h20" stroke="#3B82F6" strokeWidth="1.3" />
        <rect
          x="14.5"
          y="8.8"
          width="7.5"
          height="4.4"
          rx="1.2"
          fill="#2563EB"
          stroke="#60A5FA"
          strokeWidth="0.9"
        />
        <circle cx="17" cy="11" r="0.9" fill="#FFFFFF" />
      </svg>
    );
  }
  if (method === 'Efectivo ($)') {
    return (
      <svg
        viewBox="0 0 24 18"
        className="w-[22px] h-[17px]"
        aria-hidden="true"
      >
        <rect
          x="3.5"
          y="1.8"
          width="18.5"
          height="11.5"
          rx="2"
          fill="#059669"
        />
        <rect
          x="2"
          y="4.2"
          width="18.5"
          height="11.8"
          rx="2"
          fill="#10B981"
          stroke="#047857"
          strokeWidth="1"
        />
        <rect
          x="4"
          y="6.2"
          width="14.5"
          height="7.8"
          rx="1"
          fill="none"
          stroke="#ECFDF5"
          strokeOpacity="0.78"
          strokeWidth="0.9"
        />
        <text
          x="11.25"
          y="12.6"
          textAnchor="middle"
          fontSize="7.6"
          fontWeight="800"
          fill="#FFFFFF"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          $
        </text>
      </svg>
    );
  }
  if (method === 'Binance USDT') {
    return (
      <svg
        viewBox="0 0 24 18"
        className="w-[22px] h-[17px]"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="1"
          width="18"
          height="16"
          rx="3.5"
          fill="#181A20"
          stroke="#475569"
          strokeOpacity="0.65"
          strokeWidth="0.9"
        />
        <path
          d="M12 3.2L15.1 6.3L13.7 7.7L12 6L10.3 7.7L8.9 6.3L12 3.2Z"
          fill="#F3BA2F"
        />
        <path
          d="M12 14.8L15.1 11.7L13.7 10.3L12 12L10.3 10.3L8.9 11.7L12 14.8Z"
          fill="#F3BA2F"
        />
        <path
          d="M12 7.3L13.7 9L12 10.7L10.3 9L12 7.3Z"
          fill="#F3BA2F"
        />
        <path
          d="M7.2 7.6L8.6 9L7.2 10.4L5.8 9L7.2 7.6Z"
          fill="#F3BA2F"
        />
        <path
          d="M16.8 7.6L18.2 9L16.8 10.4L15.4 9L16.8 7.6Z"
          fill="#F3BA2F"
        />
      </svg>
    );
  }
  if (method === 'Pago Móvil / Bs') {
    return (
      <svg
        viewBox="0 0 24 18"
        className="w-[22px] h-[17px]"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="1"
          width="18"
          height="16"
          rx="3.5"
          fill="#FFFFFF"
          stroke="#CBD5E1"
          strokeWidth="1"
        />
        <polygon
          points="5.5,4.2 8.2,4.2 11.0,13.8 9.0,13.8"
          fill="#FFCC00"
        />
        <polygon
          points="9.0,4.2 11.7,4.2 12.6,13.8 11.1,13.8"
          fill="#0055A5"
        />
        <polygon
          points="15.8,4.2 18.5,4.2 14.1,13.8 12.4,13.8"
          fill="#E30613"
        />
      </svg>
    );
  }
  if (method === 'Zelle') {
    return (
      <svg
        viewBox="0 0 24 18"
        className="w-[22px] h-[17px]"
        aria-hidden="true"
      >
        <rect x="3" y="1" width="18" height="16" rx="3.5" fill="#6D1ED4" />
        <path
          d="M12 3.3v1.4M12 13.3v1.4M8.6 5.6h6.8l-6.8 6.8h6.8"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 18"
      className="w-[22px] h-[17px]"
      aria-hidden="true"
    >
      <rect
        x="2"
        y="2.2"
        width="13.5"
        height="9.6"
        rx="2"
        fill="#10B981"
        stroke="#047857"
        strokeWidth="0.9"
      />
      <text
        x="7.6"
        y="9.1"
        textAnchor="middle"
        fontSize="6.6"
        fontWeight="800"
        fill="#FFFFFF"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        $
      </text>
      <rect
        x="8.5"
        y="6.2"
        width="13.5"
        height="9.6"
        rx="2"
        fill="#181A20"
        stroke="#F3BA2F"
        strokeWidth="0.9"
      />
      <path
        d="M15.25 8.6L17.2 11L15.25 13.4L13.3 11Z"
        fill="#F3BA2F"
      />
    </svg>
  );
}

const INITIAL_MIXED_SPLITS: Record<SinglePaymentMethod, string> = {
  'Efectivo ($)': '',
  'Binance USDT': '',
  Zelle: '',
  'Pago Móvil / Bs': '',
};

function getTodayLocalDateIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function createDraftOpId(): string {
  return `sale-op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const ADD_BUBBLE_MARGIN = 12;
const ADD_BUBBLE_DRAG_THRESHOLD_PX = 6;
const ADD_BUBBLE_DEFAULT_WIDTH = 136;
const ADD_BUBBLE_DEFAULT_HEIGHT = 48;
const GUIDE_BUBBLE_BOTTOM_CLEARANCE = 88;

function clampFloatingBubblePosition(
  rawLeft: number,
  rawTop: number,
  viewportWidth: number,
  viewportHeight: number,
  bubbleWidth: number,
  bubbleHeight: number,
): { left: number; top: number } {
  const maxLeft = Math.max(
    ADD_BUBBLE_MARGIN,
    viewportWidth - bubbleWidth - ADD_BUBBLE_MARGIN,
  );
  const maxTop = Math.max(
    ADD_BUBBLE_MARGIN,
    viewportHeight - bubbleHeight - ADD_BUBBLE_MARGIN,
  );
  return {
    left: Math.round(Math.min(Math.max(rawLeft, ADD_BUBBLE_MARGIN), maxLeft)),
    top: Math.round(Math.min(Math.max(rawTop, ADD_BUBBLE_MARGIN), maxTop)),
  };
}

function getDefaultAddBubbleCoords(
  viewportWidth: number,
  viewportHeight: number,
  bubbleWidth: number,
  bubbleHeight: number,
): { left: number; top: number } {
  return clampFloatingBubblePosition(
    viewportWidth - bubbleWidth - 16,
    viewportHeight - GUIDE_BUBBLE_BOTTOM_CLEARANCE - bubbleHeight,
    viewportWidth,
    viewportHeight,
    bubbleWidth,
    bubbleHeight,
  );
}

function formatDisplayDate(sale: SaleRecord): string {
  const raw = sale.saleDate?.trim();
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-');
    return `${d}/${m}/${y}`;
  }
  return new Date(sale.createdAt).toLocaleDateString('es-VE', {
    dateStyle: 'short',
  });
}

export function SalesView({
  state,
  currentUser,
  activeSection = 'registrar',
  matrixParams,
  brandIdentity,
  playerComboSettings,
  calendarAuth,
  onConnectGoogleCalendar,
  onDisconnectGoogleCalendar,
  onCalendarAuthExpired,
  onAttachSaleCalendarMetadata,
  onRegisterMultiSale,
  onSaveCustomerProfile,
  onConvertSaleToReceivable,
  onVoidSale,
  onNavigateToReturn,
}: SalesViewProps) {
  const effectiveMatrixParams = matrixParams ?? DEFAULT_GENERAL_CONFIG.matrixParams;
  const isAdmin = isAdminUser(currentUser);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [overrideNormalRetail, setOverrideNormalRetail] =
    useState<boolean>(false);
  const [adminMarginOverrideConfirmed, setAdminMarginOverrideConfirmed] =
    useState<boolean>(false);
  const [modelSearch, setModelSearch] = useState<string>('');
  const [selectedTeamFilter, setSelectedTeamFilter] = useState<string>('Todos');
  const [selectedWarehouseFilter, setSelectedWarehouseFilter] = useState<string>(
    ALL_WAREHOUSES_FILTER_VALUE,
  );
  const [teamsDropdownOpen, setTeamsDropdownOpen] = useState<boolean>(false);
  const [selectedQtyBySku, setSelectedQtyBySku] = useState<
    Record<string, string>
  >({});
  const [editingSkuId, setEditingSkuId] = useState<string | null>(null);
  const inlineQtyInputRef = useRef<HTMLInputElement | null>(null);
  const modelGridRef = useRef<HTMLDivElement | null>(null);
  const modelGridInnerRef = useRef<HTMLDivElement | null>(null);
  const prevSingleModelRef = useRef<{
    groupKey: string | null;
    wasMulti: boolean;
  }>({ groupKey: null, wasMulti: false });
  const [unitPrice, setUnitPrice] = useState<string>('0.00');
  const [multiModelPriceInput, setMultiModelPriceInput] = useState<string>('');
  const [pricingMode, setPricingMode] = useState<PricingAdjustMode>('normal');
  const [discountType, setDiscountType] = useState<'pct' | 'usd'>('usd');
  const [discountAmountInput, setDiscountAmountInput] = useState<string>('');

  // Estado para burbuja flotante arrastrable "+ Agregar" (exclusiva de Registrar Venta)
  const addBubbleRef = useRef<HTMLButtonElement | null>(null);
  const addBubbleDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    maxDistance: number;
    lastLeft: number;
    lastTop: number;
  } | null>(null);
  const suppressAddBubbleClickRef = useRef(false);
  const [addBubbleViewport, setAddBubbleViewport] = useState<{
    width: number;
    height: number;
  }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 390, height: 844 },
  );
  const [addBubblePos, setAddBubblePos] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [isDraggingAddBubble, setIsDraggingAddBubble] = useState(false);

  // Sale metadata & mandatory controls
  const [saleDate, setSaleDate] = useState<string>(() => getTodayLocalDateIso());
  const [seller, setSeller] = useState<SellerName>('Jesús');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Cobrado');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('0.00');
  const [deliveryDate, setDeliveryDate] = useState<string>('');
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>('Efectivo ($)');
  const [paymentMethodSelected, setPaymentMethodSelected] =
    useState<boolean>(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [mixedSplits, setMixedSplits] =
    useState<Record<SinglePaymentMethod, string>>(INITIAL_MIXED_SPLITS);

  // Optional flexible customer fields + dynamic autocomplete & profile state
  const [customerName, setCustomerName] = useState<string>('');
  const [customerCity, setCustomerCity] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerSocial, setCustomerSocial] = useState<string>('');
  const [customerIdDoc, setCustomerIdDoc] = useState<string>('');
  const [showExtraCustomerFields, setShowExtraCustomerFields] =
    useState<boolean>(false);
  const [customerDropdownOpen, setCustomerDropdownOpen] =
    useState<boolean>(false);
  const [customerSavedNotice, setCustomerSavedNotice] = useState<string | null>(
    null,
  );
  const customerBoxRef = useRef<HTMLDivElement | null>(null);

  const [isSubmittingSale, setIsSubmittingSale] = useState<boolean>(false);
  const [confirmSaleRequest, setConfirmSaleRequest] =
    useState<TransactionConfirmRequest | null>(null);
  const [draftOpId, setDraftOpId] = useState<string>(() => createDraftOpId());
  const [pendingCalendarSale, setPendingCalendarSale] =
    useState<SaleRecord | null>(null);
  const [lastCreatedSale, setLastCreatedSale] = useState<SaleRecord | null>(
    null,
  );
  const [isCalendarBannerHidden, setIsCalendarBannerHidden] = useState<boolean>(
    () => {
      try {
        return (
          typeof window !== 'undefined' &&
          Boolean(window.sessionStorage) &&
          window.sessionStorage.getItem('x4sport_gcal_banner_hidden') === '1'
        );
      } catch {
        return false;
      }
    },
  );
  const cartSentinelRef = useRef<HTMLDivElement | null>(null);
  const stickyCartRef = useRef<HTMLDivElement | null>(null);
  const [isAtTop, setIsAtTop] = useState(true);
  const [isFloatingExpanded, setIsFloatingExpanded] = useState(false);

  useEffect(() => {
    if (activeSection !== 'registrar') {
      setIsAtTop(true);
      setIsFloatingExpanded(false);
      return;
    }
    if (typeof window === 'undefined') return;

    const hasAncestorScroll = (el: HTMLElement | null): boolean => {
      let cur = el?.parentElement ?? null;
      while (cur) {
        if (cur.scrollTop > 0) return true;
        cur = cur.parentElement;
      }
      return false;
    };

    const evaluateStickyPosition = () => {
      const hasRealScroll =
        window.scrollY > 0 || hasAncestorScroll(cartSentinelRef.current);
      if (!hasRealScroll) {
        setIsAtTop(true);
        return;
      }

      const stickyTop = stickyCartRef.current
        ? parseFloat(window.getComputedStyle(stickyCartRef.current).top) || 0
        : 0;
      const sentinelTop =
        cartSentinelRef.current?.getBoundingClientRect().top ?? 0;

      setIsAtTop((prev) => {
        if (prev) {
          return sentinelTop <= stickyTop + 2 ? false : true;
        }
        return sentinelTop > stickyTop + 12 ? true : false;
      });
    };

    evaluateStickyPosition();
    window.addEventListener('scroll', evaluateStickyPosition, {
      passive: true,
      capture: true,
    });
    window.addEventListener('resize', evaluateStickyPosition, {
      passive: true,
    });

    return () => {
      window.removeEventListener('scroll', evaluateStickyPosition, true);
      window.removeEventListener('resize', evaluateStickyPosition);
    };
  }, [activeSection]);

  const dragStartYRef = useRef<number | null>(null);
  const lastDragDeltaYRef = useRef<number>(0);
  const [dragOffsetY, setDragOffsetY] = useState<number>(0);
  const [isDraggingHandle, setIsDraggingHandle] = useState<boolean>(false);
  const mouseDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (isAtTop || cart.length === 0) {
      setIsFloatingExpanded(false);
    }
  }, [isAtTop, cart.length]);

  useEffect(() => {
    if (!isFloatingExpanded) {
      dragStartYRef.current = null;
      lastDragDeltaYRef.current = 0;
      setDragOffsetY(0);
      setIsDraggingHandle(false);
      mouseDragCleanupRef.current?.();
      mouseDragCleanupRef.current = null;
    }
  }, [isFloatingExpanded]);

  useEffect(() => {
    return () => {
      mouseDragCleanupRef.current?.();
      mouseDragCleanupRef.current = null;
    };
  }, []);

  const startHandleSwipe = (clientY: number) => {
    dragStartYRef.current = clientY;
    lastDragDeltaYRef.current = 0;
    setDragOffsetY(0);
    setIsDraggingHandle(true);
  };

  const moveHandleSwipe = (clientY: number) => {
    if (dragStartYRef.current === null) return;
    const deltaY = clientY - dragStartYRef.current;
    lastDragDeltaYRef.current = deltaY;

    if (deltaY <= -24) {
      dragStartYRef.current = null;
      lastDragDeltaYRef.current = 0;
      setIsDraggingHandle(false);
      setDragOffsetY(0);
      setIsFloatingExpanded(false);
      mouseDragCleanupRef.current?.();
      mouseDragCleanupRef.current = null;
      return;
    }

    const clampedOffset = Math.max(-20, Math.min(0, deltaY));
    setDragOffsetY(clampedOffset);
  };

  const endHandleSwipe = () => {
    if (dragStartYRef.current === null) {
      setIsDraggingHandle(false);
      setDragOffsetY(0);
      return;
    }
    const finalDeltaY = lastDragDeltaYRef.current;
    dragStartYRef.current = null;
    lastDragDeltaYRef.current = 0;
    setIsDraggingHandle(false);
    setDragOffsetY(0);
    if (finalDeltaY < -18) {
      setIsFloatingExpanded(false);
    }
  };

  const cancelHandleSwipe = () => {
    dragStartYRef.current = null;
    lastDragDeltaYRef.current = 0;
    setIsDraggingHandle(false);
    setDragOffsetY(0);
  };

  const startMouseHandleSwipe = (startY: number) => {
    mouseDragCleanupRef.current?.();
    startHandleSwipe(startY);

    const handleMouseMove = (ev: MouseEvent) => {
      moveHandleSwipe(ev.clientY);
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (mouseDragCleanupRef.current === cleanup) {
        mouseDragCleanupRef.current = null;
      }
    };

    const handleMouseUp = () => {
      endHandleSwipe();
      cleanup();
    };

    mouseDragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const shouldShowCartItems =
    cart.length > 0 && (isAtTop || isFloatingExpanded);
  const canToggleFloatingCart = cart.length > 0 && !isAtTop;

  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const [editingCartLineId, setEditingCartLineId] = useState<string | null>(
    null,
  );
  const [editQtyInput, setEditQtyInput] = useState<string>('1');
  const [editPriceInput, setEditPriceInput] = useState<string>('');
  const [editInitialPrice, setEditInitialPrice] = useState<number>(0);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState<boolean>(false);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartPosRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };
  }, []);

  const openCartLineEditModal = (
    line: CartLine & { effectiveUnitPrice?: number },
  ) => {
    const effectiveCurrentPrice = round2(
      typeof line.effectiveUnitPrice === 'number' &&
        Number.isFinite(line.effectiveUnitPrice)
        ? line.effectiveUnitPrice
        : line.unitPrice,
    );
    setEditingCartLineId(line.lineId);
    setEditQtyInput(String(line.quantity));
    setEditPriceInput(effectiveCurrentPrice.toFixed(2));
    setEditInitialPrice(effectiveCurrentPrice);
    setIsConfirmingDelete(false);
  };

  const startCartRowLongPress = (
    line: CartLine & { effectiveUnitPrice?: number },
    clientX: number,
    clientY: number,
  ) => {
    clearLongPressTimer();
    touchStartPosRef.current = { x: clientX, y: clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      touchStartPosRef.current = null;
      openCartLineEditModal(line);
    }, 520);
  };

  const editingCartLine = useMemo(
    () =>
      editingCartLineId
        ? cart.find((line) => line.lineId === editingCartLineId) ?? null
        : null,
    [cart, editingCartLineId],
  );

  const editingLineMaxAvailable = useMemo(() => {
    if (!editingCartLine) return 1;
    const invItem = state.inventory.find(
      (item) => item.id === editingCartLine.skuId,
    );
    const otherLinesQty = cart.reduce(
      (sum, l) =>
        l.skuId === editingCartLine.skuId &&
        l.lineId !== editingCartLine.lineId
          ? sum + l.quantity
          : sum,
      0,
    );
    const rawAvailable = Math.max(
      0,
      (invItem?.stock ?? editingCartLine.quantity) - otherLinesQty,
    );
    return Math.max(1, rawAvailable);
  }, [cart, editingCartLine, state.inventory]);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    calendarNotice?: string;
    calendarLink?: string;
    needsCalendarAuth?: boolean;
  } | null>(null);
  const [stockAdjustNotice, setStockAdjustNotice] = useState<string | null>(
    null,
  );

  // Invoice search & auto-generated JPG receipt state
  const [invoiceSearch, setInvoiceSearch] = useState<string>('');
  const [filtersPanelOpen, setFiltersPanelOpen] = useState<boolean>(false);
  const [filterCustomer, setFilterCustomer] = useState<string>('');
  const [filterDateFrom, setFilterDateFrom] = useState<string>('');
  const [filterDateTo, setFilterDateTo] = useState<string>('');
  const [filterAmountMin, setFilterAmountMin] = useState<string>('');
  const [filterAmountMax, setFilterAmountMax] = useState<string>('');
  const [filterModel, setFilterModel] = useState<string>('');
  const [filterWarehouse, setFilterWarehouse] = useState<string>('');
  const [receiptPreview, setReceiptPreview] = useState<{
    sale: SaleRecord;
    dataUrl: string;
  } | null>(null);
  const [generatingReceiptId, setGeneratingReceiptId] = useState<string | null>(
    null,
  );
  const [cxcTargetSale, setCxcTargetSale] = useState<SaleRecord | null>(null);
  const [cxcCustomerNameInput, setCxcCustomerNameInput] = useState<string>('');
  const [cxcError, setCxcError] = useState<string | null>(null);
  const [voidTargetSale, setVoidTargetSale] = useState<SaleRecord | null>(null);
  const [voidReasonInput, setVoidReasonInput] = useState<string>('');
  const [voidError, setVoidError] = useState<string | null>(null);
  const [isProcessingHistoryAction, setIsProcessingHistoryAction] =
    useState<boolean>(false);
  const [historyFeedback, setHistoryFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const qtyInCartBySku = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.skuId, (map.get(line.skuId) ?? 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const availableSkus = useMemo(
    () =>
      state.inventory
        .filter(
          (item) =>
            getSellableSkuStock(item, state.warehouses) -
              (qtyInCartBySku.get(item.id) ?? 0) >
            0,
        )
        .sort(
          (a, b) =>
            a.model.localeCompare(b.model) ||
            a.version.localeCompare(b.version) ||
            compareJerseySizes(a.size, b.size),
        ),
    [qtyInCartBySku, state.inventory, state.warehouses],
  );

  const teamFilterOptions = useMemo(() => {
    const extras = new Set<string>();
    const coreSet = new Set<string>(CORE_TEAM_FILTERS);
    for (const item of availableSkus) {
      const canonical = normalizeCanonicalTeam(item.team, item.model);
      if (canonical && !coreSet.has(canonical)) {
        extras.add(canonical);
      }
    }
    return [
      ...CORE_TEAM_FILTERS,
      ...Array.from(extras).sort((a, b) => a.localeCompare(b)),
    ];
  }, [availableSkus]);

  const sellableWarehouseFilterOptions = useMemo(
    () =>
      getWarehouseFilterOptions(state.warehouses).filter(
        (w) => w.type === 'disponible',
      ),
    [state.warehouses],
  );
  const allWarehouseFilterOptions = useMemo(
    () => getWarehouseFilterOptions(state.warehouses),
    [state.warehouses],
  );

  const filteredSelectorSkus = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const filterByWh = !isAllWarehousesFilter(selectedWarehouseFilter);
    return availableSkus.filter((item) => {
      if (!doesItemMatchTeamFilter(item, selectedTeamFilter)) {
        return false;
      }
      if (filterByWh) {
        const whStock = getSkuStockInWarehouse(item, selectedWarehouseFilter);
        if (whStock <= 0) return false;
      }
      if (!q) return true;
      const ver = normalizeVersionDisplay(item.version).toLowerCase();
      const canonicalTeam = normalizeCanonicalTeam(
        item.team,
        item.model,
      ).toLowerCase();
      return (
        item.model.toLowerCase().includes(q) ||
        ver.includes(q) ||
        item.size.toLowerCase().includes(q) ||
        canonicalTeam.includes(q)
      );
    });
  }, [availableSkus, modelSearch, selectedTeamFilter, selectedWarehouseFilter]);

  const groupedModelCards = useMemo((): MinimalModelCardGroup[] => {
    const groupsMap = new Map<string, MinimalModelCardGroup>();
    const filterByWh = !isAllWarehousesFilter(selectedWarehouseFilter);
    for (const item of filteredSelectorSkus) {
      const baseAvail = filterByWh
        ? getSkuStockInWarehouse(item, selectedWarehouseFilter)
        : getSellableSkuStock(item, state.warehouses);
      const avail = baseAvail - (qtyInCartBySku.get(item.id) ?? 0);
      if (avail <= 0) continue;
      const ver = normalizeVersionDisplay(item.version);
      const groupKey = `${item.model.trim().toLowerCase()}::${ver}`;
      let group = groupsMap.get(groupKey);
      if (!group) {
        group = {
          groupKey,
          model: item.model.trim(),
          version: ver,
          canonicalTeam: normalizeCanonicalTeam(item.team, item.model),
          sizeItems: [],
        };
        groupsMap.set(groupKey, group);
      }
      group.sizeItems.push({ item, availableStock: avail });
    }
    return Array.from(groupsMap.values()).map((g) => ({
      ...g,
      sizeItems: g.sizeItems.sort((a, b) =>
        compareJerseySizes(a.item.size, b.item.size),
      ),
    }));
  }, [filteredSelectorSkus, qtyInCartBySku]);

  const getModelGroupKey = (item: InventoryItem) =>
    `${item.model.trim().toLowerCase()}::${normalizeVersionDisplay(item.version)}`;

  const availableSkuById = useMemo(() => {
    const map = new Map<string, { item: InventoryItem; availableStock: number }>();
    for (const item of availableSkus) {
      const avail =
        getSellableSkuStock(item, state.warehouses) -
        (qtyInCartBySku.get(item.id) ?? 0);
      if (avail > 0) {
        map.set(item.id, { item, availableStock: avail });
      }
    }
    return map;
  }, [availableSkus, qtyInCartBySku, state.warehouses]);

  // Efecto visual cilíndrico 3D + rebote elástico en bordes para el selector vertical de modelos
  useEffect(() => {
    if (activeSection !== 'registrar') return;
    if (typeof window === 'undefined') return;
    const container = modelGridRef.current;
    const inner = modelGridInnerRef.current;
    if (!container || !inner) return;

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    let rafId: number | null = null;
    let bounceResetTimer: ReturnType<typeof setTimeout> | null = null;
    let wheelBounceTimer: ReturnType<typeof setTimeout> | null = null;
    let touchStartY: number | null = null;
    let isPullingEdge = false;

    const resetCards = (cards: HTMLElement[]) => {
      for (const card of cards) {
        if (card.style.transform) card.style.transform = '';
        if (card.style.opacity) card.style.opacity = '';
        if (card.style.transformOrigin) card.style.transformOrigin = '';
      }
    };

    const applyCylinderTransforms = () => {
      rafId = null;
      const cards = Array.from(
        inner.querySelectorAll<HTMLElement>('[data-cylinder-card="true"]'),
      );
      if (cards.length === 0) return;

      const overflows = container.scrollHeight > container.clientHeight + 4;
      if (prefersReducedMotion || !overflows) {
        resetCards(cards);
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const halfHeight = Math.max(1, containerRect.height / 2);
      const containerCenter = containerRect.top + halfHeight;

      for (const card of cards) {
        if (card.dataset.hasEditing === 'true') {
          card.style.transform = 'none';
          card.style.opacity = '1';
          card.style.transformOrigin = 'center center';
          continue;
        }
        const rect = card.getBoundingClientRect();
        const cardCenter = rect.top + rect.height / 2;
        const norm = (cardCenter - containerCenter) / halfHeight;
        const absNorm = Math.abs(norm);

        if (absNorm <= 0.44) {
          card.style.transform =
            'perspective(900px) translateZ(0px) rotateX(0deg) scale(1)';
          card.style.opacity = '1';
          card.style.transformOrigin = 'center center';
          continue;
        }

        const edge = Math.min(1.35, (absNorm - 0.44) / 0.72);
        const rotateX = (norm < 0 ? 1 : -1) * edge * 18;
        const translateZ = -edge * 20;
        const scale = Math.max(0.9, 1 - edge * 0.068);
        const opacity = Math.max(0.52, 1 - edge * 0.36);

        card.style.transformOrigin = norm < 0 ? 'center bottom' : 'center top';
        card.style.transform = `perspective(900px) translateZ(${translateZ.toFixed(1)}px) rotateX(${rotateX.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        card.style.opacity = opacity.toFixed(3);
      }
    };

    const scheduleCylinder = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyCylinderTransforms);
    };

    const snapBounceBack = () => {
      if (bounceResetTimer !== null) clearTimeout(bounceResetTimer);
      inner.style.transition =
        'transform 460ms cubic-bezier(0.22, 1.38, 0.36, 1)';
      inner.style.transform = 'translate3d(0, 0, 0)';
      bounceResetTimer = setTimeout(() => {
        inner.style.transition = '';
        scheduleCylinder();
      }, 480);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (prefersReducedMotion || e.touches.length !== 1) return;
      touchStartY = e.touches[0].clientY;
      isPullingEdge = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (prefersReducedMotion || touchStartY === null || e.touches.length !== 1) {
        return;
      }
      if (container.scrollHeight <= container.clientHeight + 4) return;
      const dy = e.touches[0].clientY - touchStartY;
      const atTop = container.scrollTop <= 0 && dy > 0;
      const atBottom =
        container.scrollTop + container.clientHeight >=
          container.scrollHeight - 1 && dy < 0;

      if (atTop || atBottom) {
        isPullingEdge = true;
        if (bounceResetTimer !== null) {
          clearTimeout(bounceResetTimer);
          bounceResetTimer = null;
        }
        const damped =
          Math.sign(dy) * Math.min(32, Math.pow(Math.abs(dy), 0.78) * 1.15);
        inner.style.transition = 'none';
        inner.style.transform = `translate3d(0, ${damped.toFixed(1)}px, 0)`;
        scheduleCylinder();
      } else if (isPullingEdge) {
        isPullingEdge = false;
        inner.style.transition = 'none';
        inner.style.transform = 'translate3d(0, 0, 0)';
        scheduleCylinder();
      }
    };

    const onTouchEnd = () => {
      touchStartY = null;
      if (isPullingEdge) {
        isPullingEdge = false;
        snapBounceBack();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (prefersReducedMotion) return;
      if (container.scrollHeight <= container.clientHeight + 4) return;
      const atTop = container.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        container.scrollTop + container.clientHeight >=
          container.scrollHeight - 1 && e.deltaY > 0;
      if (!atTop && !atBottom) return;

      const offset = atTop ? 10 : -10;
      inner.style.transition = 'transform 110ms ease-out';
      inner.style.transform = `translate3d(0, ${offset}px, 0)`;
      scheduleCylinder();
      if (wheelBounceTimer !== null) clearTimeout(wheelBounceTimer);
      wheelBounceTimer = setTimeout(() => {
        snapBounceBack();
      }, 105);
    };

    scheduleCylinder();
    container.addEventListener('scroll', scheduleCylinder, { passive: true });
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });
    container.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('resize', scheduleCylinder, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (bounceResetTimer !== null) clearTimeout(bounceResetTimer);
      if (wheelBounceTimer !== null) clearTimeout(wheelBounceTimer);
      container.removeEventListener('scroll', scheduleCylinder);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
      container.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', scheduleCylinder);
      inner.style.transform = '';
      inner.style.transition = '';
      const cards = Array.from(
        inner.querySelectorAll<HTMLElement>('[data-cylinder-card="true"]'),
      );
      resetCards(cards);
    };
  }, [activeSection, groupedModelCards.length, modelSearch, selectedTeamFilter, editingSkuId]);

  const selectedEntries = useMemo(() => {
    const entries: Array<{
      sku: InventoryItem;
      groupKey: string;
      availableStock: number;
      quantity: number;
    }> = [];
    for (const [skuId, rawQty] of Object.entries(selectedQtyBySku)) {
      const found = availableSkuById.get(skuId);
      if (!found) continue;
      const parsedQty = Math.floor(Number(rawQty) || 0);
      if (parsedQty <= 0) continue;
      entries.push({
        sku: found.item,
        groupKey: getModelGroupKey(found.item),
        availableStock: found.availableStock,
        quantity: Math.min(parsedQty, found.availableStock),
      });
    }
    return entries;
  }, [availableSkuById, selectedQtyBySku]);

  const totalSelectedUnits = useMemo(
    () => selectedEntries.reduce((sum, entry) => sum + entry.quantity, 0),
    [selectedEntries],
  );

  const distinctSelectedGroupKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const entry of selectedEntries) {
      keys.add(entry.groupKey);
    }
    return Array.from(keys);
  }, [selectedEntries]);

  const isMultiModelSelection = distinctSelectedGroupKeys.length >= 2;
  const singleModelGroupKey =
    distinctSelectedGroupKeys.length === 1
      ? distinctSelectedGroupKeys[0]
      : null;
  const singleModelPrimarySku =
    singleModelGroupKey && selectedEntries.length > 0
      ? selectedEntries[0].sku
      : null;

  useEffect(() => {
    const prev = prevSingleModelRef.current;

    if (selectedEntries.length === 0) {
      prevSingleModelRef.current = { groupKey: null, wasMulti: false };
      setUnitPrice('0.00');
      setMultiModelPriceInput('');
      setPricingMode('normal');
      setDiscountAmountInput('');
      return;
    }

    if (isMultiModelSelection) {
      if (!prev.wasMulti) {
        setMultiModelPriceInput('');
        if (pricingMode === 'manual') {
          setPricingMode('normal');
        }
      }
      prevSingleModelRef.current = { groupKey: null, wasMulti: true };
      return;
    }

    if (singleModelPrimarySku && singleModelGroupKey) {
      if (prev.wasMulti) {
        setMultiModelPriceInput('');
        if (pricingMode === 'wholesale') {
          const res = calculateDiscountedUnitPrice(
            singleModelPrimarySku.salePrice,
            'wholesale',
          );
          setUnitPrice(res.unitPrice.toFixed(2));
        } else if (
          pricingMode === 'discount_pct' ||
          pricingMode === 'discount_usd'
        ) {
          const res = calculateDiscountedUnitPrice(
            singleModelPrimarySku.salePrice,
            pricingMode,
            Number(discountAmountInput) || 0,
          );
          setUnitPrice(res.unitPrice.toFixed(2));
        } else {
          setPricingMode('normal');
          setUnitPrice(singleModelPrimarySku.salePrice.toFixed(2));
        }
      } else if (prev.groupKey !== singleModelGroupKey) {
        setUnitPrice(singleModelPrimarySku.salePrice.toFixed(2));
        setPricingMode('normal');
        setDiscountAmountInput('');
      }
      prevSingleModelRef.current = {
        groupKey: singleModelGroupKey,
        wasMulti: false,
      };
    }
  }, [
    discountAmountInput,
    isMultiModelSelection,
    pricingMode,
    selectedEntries.length,
    singleModelGroupKey,
    singleModelPrimarySku?.id,
    singleModelPrimarySku?.salePrice,
  ]);

  useEffect(() => {
    if (!editingSkuId) return;
    const timer = window.setTimeout(() => {
      const el = inlineQtyInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingSkuId]);

  useEffect(() => {
    if (!customerDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        customerBoxRef.current &&
        !customerBoxRef.current.contains(e.target as Node)
      ) {
        setCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [customerDropdownOpen]);

  const customerDirectory = useMemo(
    () => buildCustomerDirectory(state.sales, state.customers ?? []),
    [state.customers, state.sales],
  );

  const customerSuggestions = useMemo(() => {
    const query = customerName.trim() || customerPhone.trim();
    return searchCustomerDirectory(customerDirectory, query, 7);
  }, [customerDirectory, customerName, customerPhone]);

  const customerStatus = useMemo(
    () =>
      evaluateCustomerStatus(
        customerDirectory,
        customerName,
        customerPhone,
      ),
    [customerDirectory, customerName, customerPhone],
  );

  const handleSelectCustomerSuggestion = (customer: CustomerHistorySummary) => {
    setCustomerName(customer.name);
    setCustomerPhone(customer.phone ?? '');
    setCustomerCity(customer.city ?? '');
    setCustomerSocial(customer.social ?? '');
    setCustomerIdDoc(customer.idDoc ?? '');
    setCustomerDropdownOpen(false);
    setCustomerSavedNotice(null);
    setFeedback(null);
  };

  const handleClearCustomerFields = () => {
    setCustomerName('');
    setCustomerPhone('');
    setCustomerCity('');
    setCustomerSocial('');
    setCustomerIdDoc('');
    setCustomerSavedNotice(null);
    setCustomerDropdownOpen(false);
  };

  const handleSaveNewCustomerInline = async () => {
    if (!onSaveCustomerProfile) return;
    const res = await Promise.resolve(
      onSaveCustomerProfile({
        name: customerName,
        phone: customerPhone,
        city: customerCity,
        social: customerSocial,
        idDoc: customerIdDoc,
      }),
    );
    if (!res.ok) {
      setFeedback({
        type: 'error',
        text: res.error ?? 'No se pudo guardar la ficha del cliente.',
      });
      return;
    }
    setCustomerDropdownOpen(false);
    setCustomerSavedNotice(
      `Ficha de ${customerName.trim()} guardada en el directorio sin salir de la venta.`,
    );
    setFeedback(null);
  };

  const effectiveComboSettings = useMemo(
    () =>
      normalizePlayerComboSettings(
        playerComboSettings ??
          state.settings?.playerCombo ??
          DEFAULT_PLAYER_COMBO_SETTINGS,
      ),
    [playerComboSettings, state.settings?.playerCombo],
  );

  const rawComboEligibility = useMemo(
    () =>
      calculatePlayerComboCart(
        cart.map((line) => ({
          ...line,
          originalUnitPrice: line.unitPrice,
        })),
        effectiveComboSettings,
      ),
    [cart, effectiveComboSettings],
  );

  const comboEvaluation = useMemo(
    () =>
      calculatePlayerComboCart(
        cart.map((line) => ({
          ...line,
          originalUnitPrice: line.unitPrice,
        })),
        {
          ...effectiveComboSettings,
          enabled: effectiveComboSettings.enabled && !overrideNormalRetail,
        },
      ),
    [cart, effectiveComboSettings, overrideNormalRetail],
  );

  const effectiveCartLines = useMemo(() => {
    const promoTag = `Promo ${effectiveComboSettings.minPlayerQty}+ Player (${formatUSD(effectiveComboSettings.promoUnitPriceUsd)} c/u)`;
    return comboEvaluation.pricedItems.map((line) => {
      if (line.isManualPrice) {
        const manualUnitPrice = round2(Math.max(0, line.unitPrice));
        const manualTotal = round2(line.quantity * manualUnitPrice);
        return {
          ...line,
          promoApplied: false,
          originalUnitPrice: manualUnitPrice,
          effectiveUnitPrice: manualUnitPrice,
          lineOriginalTotal: manualTotal,
          lineFinalTotal: manualTotal,
          lineSavingsUsd: 0,
          effectiveDiscountLabel: line.discountLabel,
        };
      }
      return {
        ...line,
        effectiveDiscountLabel: line.promoApplied
          ? promoTag
          : line.discountLabel,
      };
    });
  }, [
    comboEvaluation.pricedItems,
    effectiveComboSettings.minPlayerQty,
    effectiveComboSettings.promoUnitPriceUsd,
  ]);

  const marginEvaluation = useMemo(
    () =>
      evaluateSaleMarginFloor(
        effectiveCartLines,
        {
          inventory: state.inventory,
          purchaseBatches: state.purchaseBatches,
        },
        seller,
        effectiveComboSettings.minMarginFloorPercent,
        effectiveMatrixParams.commissionPct,
      ),
    [
      effectiveCartLines,
      state.inventory,
      state.purchaseBatches,
      seller,
      effectiveComboSettings.minMarginFloorPercent,
      effectiveMatrixParams.commissionPct,
    ],
  );

  useEffect(() => {
    setAdminMarginOverrideConfirmed(false);
  }, [
    cart,
    seller,
    overrideNormalRetail,
    marginEvaluation.finalSaleTotal,
    marginEvaluation.status,
  ]);

  const cartTotals = useMemo(() => {
    let totalUnits = 0;
    let totalAmountRaw = 0;
    let subtotalOriginalRaw = 0;
    let totalSavingsRaw = 0;

    for (const line of effectiveCartLines) {
      totalUnits += line.quantity;
      totalAmountRaw += line.lineFinalTotal;
      subtotalOriginalRaw += line.lineOriginalTotal;
      totalSavingsRaw += line.lineSavingsUsd;
    }

    return {
      totalUnits,
      totalAmount: round2(totalAmountRaw),
      subtotalOriginalUsd: round2(subtotalOriginalRaw),
      totalSavingsUsd: round2(totalSavingsRaw),
      isComboActive: comboEvaluation.isComboActive,
      totalPlayerUnits: comboEvaluation.totalPlayerUnits,
      missingForCombo: comboEvaluation.missingForCombo,
    };
  }, [comboEvaluation, effectiveCartLines]);

  // Keep FIFO preview strictly internal for validation (not rendered in UI cards)
  useMemo(() => {
    const workingInventory = new Map(
      state.inventory.map((item) => [
        item.id,
        {
          ...item,
          fifoBatches: (item.fifoBatches ?? []).map((b) => ({ ...b })),
        },
      ]),
    );
    for (const line of cart) {
      const sku = workingInventory.get(line.skuId);
      if (sku) {
        const res = previewFifoConsumption(sku, line.quantity);
        sku.stock -= line.quantity;
        sku.fifoBatches = res.updatedBatches;
      }
    }
    return true;
  }, [cart, state.inventory]);

  const handleToggleSizeSelection = (skuId: string, availableStock: number) => {
    if (availableStock <= 0) return;
    setFeedback(null);
    setStockAdjustNotice(null);
    const hasEntry = Object.prototype.hasOwnProperty.call(
      selectedQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(selectedQtyBySku[skuId]) || 0)
      : 0;
    const isCurrentlyActive = hasEntry && (parsedExisting > 0 || editingSkuId === skuId);

    if (isCurrentlyActive) {
      setSelectedQtyBySku((prev) => {
        const next = { ...prev };
        delete next[skuId];
        return next;
      });
      setEditingSkuId((prev) => (prev === skuId ? null : prev));
      return;
    }

    setSelectedQtyBySku((prev) => ({
      ...prev,
      [skuId]: '1',
    }));
    setEditingSkuId(null);
  };

  const handleQtyControlTap = (skuId: string, availableStock: number) => {
    if (availableStock <= 0) return;
    setFeedback(null);
    setStockAdjustNotice(null);
    const hasEntry = Object.prototype.hasOwnProperty.call(
      selectedQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(selectedQtyBySku[skuId]) || 0)
      : 0;

    if (!hasEntry || parsedExisting <= 0) {
      // Primer toque: activar con 1 unidad sin abrir todavía el teclado
      setSelectedQtyBySku((prev) => ({
        ...prev,
        [skuId]: '1',
      }));
      setEditingSkuId(null);
      return;
    }

    // Segundo toque: abrir casilla compacta de edición a 2 dígitos
    setEditingSkuId(skuId);
  };

  const handleToggleWholesale = () => {
    if (selectedEntries.length === 0) return;
    setFeedback(null);
    if (pricingMode === 'wholesale') {
      setPricingMode('normal');
      if (singleModelPrimarySku && !isMultiModelSelection) {
        setUnitPrice(singleModelPrimarySku.salePrice.toFixed(2));
      }
      return;
    }
    setPricingMode('wholesale');
    setDiscountAmountInput('');
    if (singleModelPrimarySku && !isMultiModelSelection) {
      const res = calculateDiscountedUnitPrice(
        singleModelPrimarySku.salePrice,
        'wholesale',
      );
      setUnitPrice(res.unitPrice.toFixed(2));
    }
  };

  const handleToggleCustomDiscount = () => {
    if (selectedEntries.length === 0) return;
    setFeedback(null);
    const isDiscountActive =
      pricingMode === 'discount_pct' || pricingMode === 'discount_usd';
    if (isDiscountActive) {
      setPricingMode('normal');
      setDiscountAmountInput('');
      if (singleModelPrimarySku && !isMultiModelSelection) {
        setUnitPrice(singleModelPrimarySku.salePrice.toFixed(2));
      }
      return;
    }
    const nextMode: PricingAdjustMode =
      discountType === 'pct' ? 'discount_pct' : 'discount_usd';
    const defaultVal =
      discountAmountInput || (discountType === 'pct' ? '10' : '2');
    setPricingMode(nextMode);
    setDiscountAmountInput(defaultVal);
    if (singleModelPrimarySku && !isMultiModelSelection) {
      const res = calculateDiscountedUnitPrice(
        singleModelPrimarySku.salePrice,
        nextMode,
        Number(defaultVal) || 0,
      );
      setUnitPrice(res.unitPrice.toFixed(2));
    }
  };

  const handleDiscountAmountChange = (
    rawVal: string,
    nextType = discountType,
  ) => {
    setDiscountAmountInput(rawVal);
    setFeedback(null);
    if (selectedEntries.length === 0) return;
    const mode: PricingAdjustMode =
      nextType === 'pct' ? 'discount_pct' : 'discount_usd';
    setPricingMode(mode);
    if (singleModelPrimarySku && !isMultiModelSelection) {
      const res = calculateDiscountedUnitPrice(
        singleModelPrimarySku.salePrice,
        mode,
        Number(rawVal) || 0,
      );
      setUnitPrice(res.unitPrice.toFixed(2));
    }
  };

  const resolveEntryPricing = (
    sku: InventoryItem,
  ): { unitPrice: number; discountLabel?: string; isManualPrice?: boolean } => {
    if (!isMultiModelSelection && singleModelPrimarySku) {
      const parsedManual = round2(Number(unitPrice) || 0);
      if (pricingMode === 'wholesale') {
        const res = calculateDiscountedUnitPrice(
          sku.salePrice,
          'wholesale',
        );
        return {
          unitPrice:
            parsedManual > 0 && sku.salePrice === singleModelPrimarySku.salePrice
              ? parsedManual
              : res.unitPrice,
          discountLabel: `Al Mayor (-${WHOLESALE_DISCOUNT_PCT}%)`,
        };
      }
      if (pricingMode === 'discount_pct' || pricingMode === 'discount_usd') {
        const res = calculateDiscountedUnitPrice(
          sku.salePrice,
          pricingMode,
          Number(discountAmountInput) || 0,
        );
        return {
          unitPrice:
            parsedManual > 0 && sku.salePrice === singleModelPrimarySku.salePrice
              ? parsedManual
              : res.unitPrice,
          discountLabel: res.discountLabel,
        };
      }
      if (pricingMode === 'manual') {
        const effectivePrice =
          parsedManual > 0 ? parsedManual : sku.salePrice;
        const diff = round2(sku.salePrice - effectivePrice);
        return {
          unitPrice: effectivePrice,
          discountLabel:
            diff > 0 ? `Precio especial (-${formatUSD(diff)})` : undefined,
          isManualPrice: Math.abs(effectivePrice - sku.salePrice) > 0.001,
        };
      }
      return {
        unitPrice: parsedManual > 0 ? parsedManual : sku.salePrice,
      };
    }

    // Selección simultánea de 2 o más modelos: usa precio global si el usuario escribió uno >= 0,
    // o el precio de lista base individual de cada modelo si la casilla está vacía.
    const trimmedGlobal = multiModelPriceInput.trim();
    const parsedGlobalRaw = trimmedGlobal !== '' ? Number(trimmedGlobal) : NaN;
    const hasGlobalPrice =
      trimmedGlobal !== '' &&
      Number.isFinite(parsedGlobalRaw) &&
      parsedGlobalRaw >= 0;
    const basePrice = hasGlobalPrice ? round2(parsedGlobalRaw) : sku.salePrice;

    if (pricingMode === 'wholesale') {
      if (basePrice <= 0) {
        return {
          unitPrice: 0,
          discountLabel: `Al Mayor (-${WHOLESALE_DISCOUNT_PCT}%)`,
          isManualPrice: hasGlobalPrice,
        };
      }
      const res = calculateDiscountedUnitPrice(basePrice, 'wholesale');
      return {
        unitPrice: res.unitPrice,
        discountLabel: `Al Mayor (-${WHOLESALE_DISCOUNT_PCT}%)`,
        isManualPrice:
          hasGlobalPrice && Math.abs(res.unitPrice - sku.salePrice) > 0.001,
      };
    }
    if (pricingMode === 'discount_pct' || pricingMode === 'discount_usd') {
      if (basePrice <= 0) {
        return {
          unitPrice: 0,
          isManualPrice: hasGlobalPrice,
        };
      }
      const res = calculateDiscountedUnitPrice(
        basePrice,
        pricingMode,
        Number(discountAmountInput) || 0,
      );
      return {
        unitPrice: res.unitPrice,
        discountLabel: res.discountLabel,
        isManualPrice:
          hasGlobalPrice && Math.abs(res.unitPrice - sku.salePrice) > 0.001,
      };
    }
    if (hasGlobalPrice) {
      const diff = round2(sku.salePrice - basePrice);
      const differsFromList = Math.abs(basePrice - sku.salePrice) > 0.001;
      return {
        unitPrice: basePrice,
        discountLabel:
          diff > 0 ? `Precio especial (-${formatUSD(diff)})` : undefined,
        isManualPrice: differsFromList,
      };
    }
    return { unitPrice: round2(sku.salePrice), isManualPrice: false };
  };

  const currentDiscountLabel = useMemo(() => {
    if (selectedEntries.length === 0) return undefined;
    if (pricingMode === 'wholesale') {
      return `Al Mayor (-${WHOLESALE_DISCOUNT_PCT}%)`;
    }
    if (pricingMode === 'discount_pct' || pricingMode === 'discount_usd') {
      const val = Number(discountAmountInput) || 0;
      if (singleModelPrimarySku && !isMultiModelSelection) {
        return calculateDiscountedUnitPrice(
          singleModelPrimarySku.salePrice,
          pricingMode,
          val,
        ).discountLabel;
      }
      if (val <= 0) return undefined;
      return pricingMode === 'discount_pct'
        ? `Descuento (-${val}%)`
        : `Descuento (-${formatUSD(val)})`;
    }
    if (
      !isMultiModelSelection &&
      singleModelPrimarySku &&
      pricingMode === 'manual'
    ) {
      const parsedPrice = round2(Number(unitPrice) || 0);
      if (parsedPrice < singleModelPrimarySku.salePrice) {
        const diff = round2(singleModelPrimarySku.salePrice - parsedPrice);
        return `Precio especial (-${formatUSD(diff)})`;
      }
    }
    return undefined;
  }, [
    discountAmountInput,
    isMultiModelSelection,
    pricingMode,
    selectedEntries.length,
    singleModelPrimarySku,
    unitPrice,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewportBounds = () => {
      const nextWidth = window.innerWidth;
      const nextHeight = window.innerHeight;
      setAddBubbleViewport({ width: nextWidth, height: nextHeight });
      setAddBubblePos((prev) => {
        if (!prev) return prev;
        const bw = addBubbleRef.current?.offsetWidth || ADD_BUBBLE_DEFAULT_WIDTH;
        const bh = addBubbleRef.current?.offsetHeight || ADD_BUBBLE_DEFAULT_HEIGHT;
        return clampFloatingBubblePosition(
          prev.left,
          prev.top,
          nextWidth,
          nextHeight,
          bw,
          bh,
        );
      });
    };
    window.addEventListener('resize', syncViewportBounds);
    window.addEventListener('orientationchange', syncViewportBounds);
    return () => {
      window.removeEventListener('resize', syncViewportBounds);
      window.removeEventListener('orientationchange', syncViewportBounds);
    };
  }, []);

  useEffect(() => {
    if (!isPaymentModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPaymentModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPaymentModalOpen]);

  const handleAddToCart = (e?: React.FormEvent) => {
    e?.preventDefault();
    setFeedback(null);
    setStockAdjustNotice(null);

    const rawSelections = Object.entries(selectedQtyBySku)
      .map(([skuId, rawVal]) => ({
        skuId,
        requestedQty: Math.floor(Number(rawVal) || 0),
      }))
      .filter((item) => item.requestedQty > 0);

    if (rawSelections.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Selecciona al menos una franela y talla disponible para agregar.',
      });
      return;
    }

    const linesToInsert: Array<{
      sku: InventoryItem;
      quantity: number;
      unitPrice: number;
      discountLabel?: string;
      isManualPrice?: boolean;
    }> = [];
    const liveAdjustNotices: string[] = [];

    for (const sel of rawSelections) {
      const invSku = state.inventory.find((item) => item.id === sel.skuId);
      const liveAvailableStock = invSku
        ? Math.max(0, invSku.stock - (qtyInCartBySku.get(invSku.id) ?? 0))
        : 0;

      if (!invSku || liveAvailableStock <= 0) {
        const label = invSku
          ? `${invSku.model} (${normalizeVersionDisplay(invSku.version)} · ${invSku.size})`
          : 'Variante seleccionada';
        liveAdjustNotices.push(`${label}: sin stock disponible (omitida)`);
        continue;
      }

      let finalQty = sel.requestedQty;
      if (finalQty > liveAvailableStock) {
        finalQty = liveAvailableStock;
        liveAdjustNotices.push(
          `${invSku.model} (${normalizeVersionDisplay(invSku.version)} · ${invSku.size}): ajustado de ${sel.requestedQty} a ${finalQty} ud(s) disponible(s)`,
        );
      }

      const priced = resolveEntryPricing(invSku);
      if (!Number.isFinite(priced.unitPrice) || priced.unitPrice <= 0) {
        setFeedback({
          type: 'error',
          text: 'El precio unitario debe ser mayor a $0.00.',
        });
        return;
      }
      linesToInsert.push({
        sku: invSku,
        quantity: finalQty,
        unitPrice: priced.unitPrice,
        discountLabel: priced.discountLabel,
        isManualPrice: priced.isManualPrice,
      });
    }

    if (linesToInsert.length === 0) {
      const msg =
        liveAdjustNotices.length > 0
          ? `Stock actualizado en vivo: ${liveAdjustNotices.join(' · ')}.`
          : 'Las variantes seleccionadas ya no cuentan con stock disponible.';
      setSelectedQtyBySku({});
      setEditingSkuId(null);
      setUnitPrice('0.00');
      setMultiModelPriceInput('');
      setPricingMode('normal');
      setDiscountAmountInput('');
      setLastCreatedSale(null);
      setStockAdjustNotice(msg);
      setFeedback({
        type: 'error',
        text: msg,
      });
      return;
    }

    setCart((prev) => {
      const nextCart = [...prev];
      const baseStamp = Date.now();
      const activeWhFilter = !isAllWarehousesFilter(selectedWarehouseFilter)
        ? selectedWarehouseFilter
        : '';
      const effectiveWhs = resolveEffectiveWarehouses(state.warehouses);
      linesToInsert.forEach((entry, idx) => {
        const originOptions = getAvailableOriginWarehousesForSku(
          entry.sku,
          effectiveWhs,
        );
        const preferredFromFilter = activeWhFilter
          ? originOptions.find((o) => o.warehouse.id === activeWhFilter)
              ?.warehouse.id
          : '';
        const chosenWarehouseId =
          preferredFromFilter ||
          getDefaultOriginWarehouseId(entry.sku, effectiveWhs);
        const chosenWarehouseName = chosenWarehouseId
          ? resolveWarehouseName(chosenWarehouseId, effectiveWhs)
          : undefined;

        const matchIdx = nextCart.findIndex(
          (line) =>
            line.skuId === entry.sku.id &&
            line.unitPrice === entry.unitPrice &&
            line.discountLabel === entry.discountLabel &&
            Boolean(line.isManualPrice) === Boolean(entry.isManualPrice) &&
            (line.originWarehouseId ?? '') === (chosenWarehouseId ?? ''),
        );
        if (matchIdx >= 0) {
          const existing = nextCart[matchIdx];
          const updatedQty = existing.quantity + entry.quantity;
          nextCart[matchIdx] = {
            ...existing,
            quantity: updatedQty,
            subtotal: round2(updatedQty * existing.unitPrice),
          };
          return;
        }

        nextCart.push({
          lineId: `line-${baseStamp}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          skuId: entry.sku.id,
          modelLabel: entry.sku.model,
          version: entry.sku.version,
          size: entry.sku.size,
          quantity: entry.quantity,
          baseUnitPrice: entry.sku.salePrice,
          discountLabel: entry.discountLabel,
          unitPrice: entry.unitPrice,
          subtotal: round2(entry.quantity * entry.unitPrice),
          ...(entry.isManualPrice ? { isManualPrice: true } : {}),
          ...(chosenWarehouseId
            ? {
                originWarehouseId: chosenWarehouseId,
                originWarehouseName: chosenWarehouseName,
              }
            : {}),
        });
      });
      return nextCart;
    });

    setDraftOpId(createDraftOpId());
    setSelectedQtyBySku({});
    setEditingSkuId(null);
    setUnitPrice('0.00');
    setMultiModelPriceInput('');
    setPricingMode('normal');
    setDiscountAmountInput('');
    setLastCreatedSale(null);

    if (liveAdjustNotices.length > 0) {
      const noticeText = `Stock actualizado en vivo: ${liveAdjustNotices.join(' · ')}.`;
      setStockAdjustNotice(noticeText);
      setFeedback({
        type: 'success',
        text: noticeText,
      });
    }
  };

  const handleRemoveCartLine = (lineId: string) => {
    setCart((prev) => {
      const next = prev.filter((l) => l.lineId !== lineId);
      if (next.length === 0) {
        setOverrideNormalRetail(false);
        setPaymentMethodSelected(false);
      }
      return next;
    });
    setDraftOpId(createDraftOpId());
    setFeedback(null);
  };

  const handleChangeCartLineWarehouse = (
    lineId: string,
    nextWarehouseId: string,
  ) => {
    const nextWarehouseName = nextWarehouseId
      ? resolveWarehouseName(nextWarehouseId, state.warehouses)
      : undefined;
    setCart((prev) =>
      prev.map((line) =>
        line.lineId === lineId
          ? {
              ...line,
              originWarehouseId: nextWarehouseId || undefined,
              originWarehouseName: nextWarehouseName,
            }
          : line,
      ),
    );
    setDraftOpId(createDraftOpId());
    setFeedback(null);
  };

  const validateCartWarehousesStock = (): string | null => {
    const demandBySkuAndWh = new Map<
      string,
      { sku: InventoryItem; warehouseId: string; warehouseName: string; qty: number }
    >();
    const effectiveWhs = resolveEffectiveWarehouses(state.warehouses);
    for (const line of cart) {
      const sku = state.inventory.find((i) => i.id === line.skuId);
      if (!sku) {
        return `El producto "${line.modelLabel}" ya no existe en inventario.`;
      }
      const whId = line.originWarehouseId?.trim() || '';
      if (!whId) {
        return `Selecciona un almacén de origen para "${line.modelLabel} (${line.size})" antes de confirmar la venta.`;
      }
      const wh = effectiveWhs.find((w) => w.id === whId);
      if (!wh || !wh.active || wh.type !== 'disponible') {
        return `El almacén seleccionado para "${line.modelLabel} (${line.size})" no está disponible para ventas.`;
      }
      const key = `${sku.id}::${wh.id}`;
      const existing = demandBySkuAndWh.get(key);
      if (existing) {
        existing.qty += line.quantity;
      } else {
        demandBySkuAndWh.set(key, {
          sku,
          warehouseId: wh.id,
          warehouseName: wh.name,
          qty: line.quantity,
        });
      }
    }
    for (const entry of demandBySkuAndWh.values()) {
      const available = getSkuStockInWarehouse(entry.sku, entry.warehouseId);
      if (entry.qty > available) {
        return `Stock insuficiente en "${entry.warehouseName}" para ${entry.sku.model} (${entry.sku.size}). Disponible: ${available}, solicitado: ${entry.qty}.`;
      }
    }
    return null;
  };

  const handleUpdateCartLine = (
    lineId: string,
    nextQuantity: number,
    nextUnitPrice: number,
  ) => {
    const clampedQty = Math.max(
      1,
      Math.min(editingLineMaxAvailable, Math.floor(nextQuantity)),
    );
    const cleanPrice = round2(Math.max(0, nextUnitPrice));
    const priceChanged = Math.abs(cleanPrice - editInitialPrice) > 0.001;

    setCart((prev) =>
      prev.map((line) => {
        if (line.lineId !== lineId) return line;
        if (!priceChanged) {
          return {
            ...line,
            quantity: clampedQty,
            subtotal: round2(clampedQty * line.unitPrice),
          };
        }
        const diff = round2(line.baseUnitPrice - cleanPrice);
        return {
          ...line,
          quantity: clampedQty,
          unitPrice: cleanPrice,
          subtotal: round2(clampedQty * cleanPrice),
          isManualPrice: true,
          discountLabel:
            diff > 0 ? `Precio especial (-${formatUSD(diff)})` : undefined,
        };
      }),
    );
    setDraftOpId(createDraftOpId());
    setFeedback(null);
    setEditingCartLineId(null);
    setIsConfirmingDelete(false);
  };

  const mixedAllocatedTotal = useMemo(() => {
    return round2(
      SINGLE_PAYMENT_METHODS.reduce(
        (sum, m) => sum + Math.max(0, round2(Number(mixedSplits[m]) || 0)),
        0,
      ),
    );
  }, [mixedSplits]);

  const mixedRemaining = round2(cartTotals.totalAmount - mixedAllocatedTotal);

  const openOrDownloadSaleReceipt = async (
    sale: SaleRecord,
    autoDownload: boolean,
  ) => {
    setGeneratingReceiptId(sale.id);
    try {
      const linkedReceivable =
        (state.receivables ?? []).find((r) => r.saleId === sale.id) ??
        (state.settledReceivables ?? []).find((r) => r.saleId === sale.id);
      const dataUrl = await renderSaleReceiptJpgDataUrl(
        sale,
        state.exchangeRates.bcv,
        brandIdentity,
        { linkedReceivable },
      );
      setReceiptPreview({ sale, dataUrl });
      if (autoDownload) {
        const cleanFileCode = (sale.invoiceNumber || sale.id).replace(/^#/, 'Factura-');
        downloadJpgDataUrl(dataUrl, `${cleanFileCode}.jpg`);
      }
    } catch {
      // Fail gracefully without blocking sale completion
    } finally {
      setGeneratingReceiptId(null);
    }
  };

  const scheduleSaleInCalendar = async (sale: SaleRecord) => {
    const calRes = await createGoogleCalendarEvent(buildSaleCalendarEvent(sale));
    if (calRes.ok) {
      setPendingCalendarSale(null);
      if (calRes.eventId) {
        onAttachSaleCalendarMetadata?.(
          sale.id,
          calRes.eventId,
          calRes.htmlLink,
        );
      }
      setFeedback((prev) =>
        prev
          ? {
              ...prev,
              calendarNotice: `Recordatorio agendado en Google Calendar para ${sale.customerName}.`,
              calendarLink: calRes.htmlLink,
              needsCalendarAuth: false,
            }
          : {
              type: 'success',
              text: `Recordatorio de ${sale.invoiceNumber || 'venta'} agendado en Google Calendar.`,
              calendarNotice: `Recordatorio agendado para ${sale.customerName}.`,
              calendarLink: calRes.htmlLink,
              needsCalendarAuth: false,
            },
      );
    } else if (calRes.needsAuth) {
      setPendingCalendarSale(sale);
      onCalendarAuthExpired?.();
      setFeedback((prev) =>
        prev
          ? {
              ...prev,
              calendarNotice:
                'Conecta Google Calendar para agendar automáticamente este recordatorio.',
              needsCalendarAuth: true,
            }
          : null,
      );
    } else {
      setFeedback((prev) =>
        prev
          ? {
              ...prev,
              calendarNotice: `No se pudo agendar en Google Calendar: ${calRes.error ?? 'error desconocido'}`,
              needsCalendarAuth: false,
            }
          : null,
      );
    }
  };

  const effectivePaidAmount =
    paymentStatus === 'Cobrado'
      ? cartTotals.totalAmount
      : round2(Math.max(0, Number(paidAmountInput) || 0));

  const pendingCreditBalance =
    paymentStatus === 'Pendiente'
      ? round2(Math.max(0, cartTotals.totalAmount - effectivePaidAmount))
      : 0;

  const handleRequestConfirmSale = () => {
    if (isSubmittingSale) return;
    setFeedback(null);
    setPendingCalendarSale(null);

    if (cart.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Agrega al menos un producto al carrito antes de registrar la venta.',
      });
      return;
    }

    const whValidationError = validateCartWarehousesStock();
    if (whValidationError) {
      setFeedback({ type: 'error', text: whValidationError });
      return;
    }

    if (!saleDate.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(saleDate.trim())) {
      setFeedback({
        type: 'error',
        text: 'Selecciona una fecha válida para la venta.',
      });
      return;
    }

    if (paymentStatus === 'Pendiente') {
      const parsedPaid = round2(Number(paidAmountInput) || 0);
      if (parsedPaid < 0) {
        setFeedback({
          type: 'error',
          text: 'El monto pagado inicial no puede ser negativo.',
        });
        return;
      }
      if (parsedPaid >= round2(cartTotals.totalAmount - 0.009)) {
        setFeedback({
          type: 'error',
          text: 'El monto pagado cubre el 100% de la venta; cambia la condición a Contado.',
        });
        return;
      }
    }

    if (marginEvaluation.status === 'critical') {
      if (!isAdmin) {
        setFeedback({
          type: 'error',
          text: `Venta bloqueada por Candado FIFO: el total (${formatUSD(marginEvaluation.finalSaleTotal)}) no cubre el costo FIFO + comisión (${formatUSD(marginEvaluation.breakEvenTotal)}).`,
        });
        return;
      }
      if (!adminMarginOverrideConfirmed) {
        setFeedback({
          type: 'error',
          text: 'Marca la casilla de autorización de Administrador para confirmar esta venta debajo del costo FIFO + comisión.',
        });
        return;
      }
    }

    const effectiveMethod: PaymentMethod =
      paymentStatus === 'Pendiente' && paymentMethod === 'Pago Mixto'
        ? 'Efectivo ($)'
        : paymentMethod;
    const summaryCount = cartTotals.totalUnits;
    const summaryTotal = cartTotals.totalAmount;
    const cleanCustomer = customerName.trim() || 'Cliente Mostrador';
    const conditionText =
      paymentStatus === 'Pendiente'
        ? `Crédito CxC (Abono ${formatUSD(effectivePaidAmount)} · Resta ${formatUSD(
            round2(summaryTotal - effectivePaidAmount),
          )})`
        : `Contado (${effectiveMethod})`;

    setConfirmSaleRequest({
      title: '¿Confirmar Venta?',
      detail: `${cleanCustomer} · ${summaryCount} ${
        summaryCount === 1 ? 'prenda' : 'prendas'
      } · Vendedor: ${seller}`,
      subDetail: `Condición: ${conditionText}`,
      amountLabel: formatConfirmUsdt(summaryTotal, 'plus'),
      tone: 'emerald',
      confirmLabel: 'Confirmar Venta',
    });
  };

  const handleConfirmTotalSale = async () => {
    if (isSubmittingSale) return;
    setFeedback(null);
    setPendingCalendarSale(null);

    if (cart.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Agrega al menos un producto al carrito antes de registrar la venta.',
      });
      return;
    }

    const whValidationError = validateCartWarehousesStock();
    if (whValidationError) {
      setFeedback({ type: 'error', text: whValidationError });
      return;
    }

    if (!saleDate.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(saleDate.trim())) {
      setFeedback({
        type: 'error',
        text: 'Selecciona una fecha válida para la venta.',
      });
      return;
    }

    if (paymentStatus === 'Pendiente') {
      const parsedPaid = round2(Number(paidAmountInput) || 0);
      if (parsedPaid < 0) {
        setFeedback({
          type: 'error',
          text: 'El monto pagado inicial no puede ser negativo.',
        });
        return;
      }
      if (parsedPaid >= round2(cartTotals.totalAmount - 0.009)) {
        setFeedback({
          type: 'error',
          text: 'El monto pagado cubre el 100% de la venta; cambia la condición a Contado.',
        });
        return;
      }
    }

    if (marginEvaluation.status === 'critical') {
      if (!isAdmin) {
        setFeedback({
          type: 'error',
          text: `Venta bloqueada por Candado FIFO: el total (${formatUSD(marginEvaluation.finalSaleTotal)}) no cubre el costo FIFO + comisión (${formatUSD(marginEvaluation.breakEvenTotal)}).`,
        });
        return;
      }
      if (!adminMarginOverrideConfirmed) {
        setFeedback({
          type: 'error',
          text: 'Marca la casilla de autorización de Administrador para confirmar esta venta debajo del costo FIFO + comisión.',
        });
        return;
      }
    }

    const effectiveMethod: PaymentMethod =
      paymentStatus === 'Pendiente' && paymentMethod === 'Pago Mixto'
        ? 'Efectivo ($)'
        : paymentMethod;

    const paymentSplitsPayload: PaymentSplit[] | undefined =
      effectiveMethod === 'Pago Mixto'
        ? SINGLE_PAYMENT_METHODS.map((m) => ({
            method: m,
            amountUsd: Math.max(0, round2(Number(mixedSplits[m]) || 0)),
          })).filter((s) => s.amountUsd > 0)
        : undefined;

    const summaryCount = cartTotals.totalUnits;
    const summaryTotal = cartTotals.totalAmount;
    const cleanCustomer = customerName.trim() || 'Cliente Mostrador';
    const cleanCity = customerCity.trim() || undefined;
    const cleanPhone = customerPhone.trim() || undefined;
    const cleanSocial = customerSocial.trim() || undefined;
    const cleanIdDoc = customerIdDoc.trim() || undefined;
    const cleanDeliveryDate = deliveryDate.trim() || undefined;

    setIsSubmittingSale(true);
    try {
      const res = await Promise.resolve(
        onRegisterMultiSale({
          items: effectiveCartLines.map((line) => ({
            skuId: line.skuId,
            quantity: line.quantity,
            unitPrice: line.effectiveUnitPrice,
            baseUnitPrice: line.baseUnitPrice,
            discountLabel: line.effectiveDiscountLabel,
            originWarehouseId: line.originWarehouseId,
            originWarehouseName: line.originWarehouseName,
          })),
          saleDate: saleDate.trim(),
          customerName: cleanCustomer,
          customerCity: cleanCity,
          customerPhone: cleanPhone,
          customerSocial: cleanSocial,
          customerIdDoc: cleanIdDoc,
          seller,
          paymentStatus,
          paidAmount:
            paymentStatus === 'Pendiente' ? effectivePaidAmount : summaryTotal,
          paymentMethod: effectiveMethod,
          paymentSplits: paymentSplitsPayload,
          debtorName: cleanCustomer,
          deliveryDate: cleanDeliveryDate,
          clientOperationId: draftOpId,
        }),
      );

      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error ?? 'No se pudo registrar la venta.',
        });
        return;
      }

      setCart([]);
      setOverrideNormalRetail(false);
      setAdminMarginOverrideConfirmed(false);
      setSelectedQtyBySku({});
      setEditingSkuId(null);
      setPaidAmountInput('0.00');
      setCustomerName('');
      setCustomerCity('');
      setCustomerPhone('');
      setCustomerSocial('');
      setCustomerIdDoc('');
      setDeliveryDate('');
      setCustomerSavedNotice(null);
      setCustomerDropdownOpen(false);
      setMixedSplits(INITIAL_MIXED_SPLITS);
      setPaymentMethodSelected(false);
      setDraftOpId(createDraftOpId());
      setStockAdjustNotice(null);

      const invoiceTag = res.createdSale?.invoiceNumber
        ? `Factura ${res.createdSale.invoiceNumber} · `
        : '';
      const creditNote =
        paymentStatus === 'Pendiente'
          ? ` (Crédito CxC · Abono ${formatUSD(effectivePaidAmount)} · Resta ${formatUSD(
              round2(summaryTotal - effectivePaidAmount),
            )})`
          : '';
      const willSchedule =
        res.createdSale && shouldScheduleSaleCalendarEvent(res.createdSale);

      setLastCreatedSale(res.createdSale ?? null);
      setFeedback({
        type: 'success',
        text: `${invoiceTag}Venta registrada para ${cleanCustomer} (${summaryCount} ${
          summaryCount === 1 ? 'franela' : 'franelas'
        } · ${formatUSD(summaryTotal)} vía ${effectiveMethod})${creditNote}. Comprobante JPG listo.`,
        ...(willSchedule
          ? { calendarNotice: 'Agendando recordatorio en Google Calendar...' }
          : {}),
      });

      if (res.createdSale) {
        void openOrDownloadSaleReceipt(res.createdSale, false);
        if (shouldScheduleSaleCalendarEvent(res.createdSale)) {
          void scheduleSaleInCalendar(res.createdSale);
        }
      }
    } finally {
      setIsSubmittingSale(false);
    }
  };

  const handleRetryPendingCalendarSale = async () => {
    if (!pendingCalendarSale || !onConnectGoogleCalendar) return;
    const connected = await onConnectGoogleCalendar();
    if (connected) {
      await scheduleSaleInCalendar(pendingCalendarSale);
    }
  };

  const sortedSalesHistory = useMemo(() => {
    return [...state.sales].sort((a, b) => {
      const dateA = a.saleDate || a.createdAt.slice(0, 10);
      const dateB = b.saleDate || b.createdAt.slice(0, 10);
      const dateCmp = dateB.localeCompare(dateA);
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [state.sales]);

  const availableFilterCustomers = useMemo(() => {
    const byNorm = new Map<string, string>();
    for (const sale of state.sales) {
      const raw = (sale.customerName ?? '').trim();
      if (!raw) continue;
      const norm = raw.toLowerCase();
      if (!byNorm.has(norm)) {
        byNorm.set(norm, raw);
      }
    }
    return Array.from(byNorm.values()).sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' }),
    );
  }, [state.sales]);

  const availableFilterModels = useMemo(() => {
    const byNorm = new Map<string, string>();
    for (const sale of state.sales) {
      if (sale.items && sale.items.length > 0) {
        for (const item of sale.items) {
          const raw = (item.modelLabel ?? '').trim();
          if (!raw) continue;
          const norm = raw.toLowerCase();
          if (!byNorm.has(norm)) {
            byNorm.set(norm, raw);
          }
        }
      } else {
        const legacyLabel = (sale.modelLabel ?? '').trim();
        if (
          legacyLabel &&
          !legacyLabel.toLowerCase().startsWith('venta múltiple')
        ) {
          const norm = legacyLabel.toLowerCase();
          if (!byNorm.has(norm)) {
            byNorm.set(norm, legacyLabel);
          }
        }
      }
    }
    return Array.from(byNorm.values()).sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' }),
    );
  }, [state.sales]);

  const hasValidMinAmount =
    filterAmountMin.trim() !== '' && Number.isFinite(Number(filterAmountMin));
  const hasValidMaxAmount =
    filterAmountMax.trim() !== '' && Number.isFinite(Number(filterAmountMax));

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (filterCustomer.trim() !== '') count += 1;
    if (filterDateFrom !== '' || filterDateTo !== '') count += 1;
    if (hasValidMinAmount || hasValidMaxAmount) count += 1;
    if (filterModel.trim() !== '') count += 1;
    if (filterWarehouse.trim() !== '') count += 1;
    return count;
  }, [
    filterCustomer,
    filterDateFrom,
    filterDateTo,
    hasValidMinAmount,
    hasValidMaxAmount,
    filterModel,
    filterWarehouse,
  ]);

  const clearHistoryFilters = () => {
    setFilterCustomer('');
    setFilterDateFrom('');
    setFilterDateTo('');
    setFilterAmountMin('');
    setFilterAmountMax('');
    setFilterModel('');
    setFilterWarehouse('');
  };

  const filteredSalesHistory = useMemo(() => {
    const q = invoiceSearch.trim();
    const normCustomer = filterCustomer.trim().toLowerCase();
    const normModel = filterModel.trim().toLowerCase();
    const parsedMin = hasValidMinAmount ? Number(filterAmountMin) : NaN;
    const parsedMax = hasValidMaxAmount ? Number(filterAmountMax) : NaN;

    return sortedSalesHistory.filter((sale) => {
      if (q && !doesSaleMatchSearchQuery(sale, q)) return false;

      if (filterWarehouse && !doesSaleMatchWarehouse(sale, filterWarehouse)) {
        return false;
      }

      if (normCustomer) {
        const saleCustomerNorm = (sale.customerName ?? '').trim().toLowerCase();
        if (saleCustomerNorm !== normCustomer) return false;
      }

      if (filterDateFrom || filterDateTo) {
        const saleYmd = (sale.saleDate || sale.createdAt || '').slice(0, 10);
        if (filterDateFrom && (!saleYmd || saleYmd < filterDateFrom)) {
          return false;
        }
        if (filterDateTo && (!saleYmd || saleYmd > filterDateTo)) {
          return false;
        }
      }

      if (hasValidMinAmount || hasValidMaxAmount) {
        const saleAmount = Number(
          sale.finalPrice ??
            (sale as { totalAmount?: number }).totalAmount ??
            0,
        );
        if (hasValidMinAmount && saleAmount < parsedMin) return false;
        if (hasValidMaxAmount && saleAmount > parsedMax) return false;
      }

      if (normModel) {
        if (sale.items && sale.items.length > 0) {
          const matchesItem = sale.items.some(
            (item) => (item.modelLabel ?? '').trim().toLowerCase() === normModel,
          );
          if (!matchesItem) return false;
        } else {
          const legacyLabel = (sale.modelLabel ?? '').trim();
          if (
            !legacyLabel ||
            legacyLabel.toLowerCase().startsWith('venta múltiple') ||
            legacyLabel.toLowerCase() !== normModel
          ) {
            return false;
          }
        }
      }

      return true;
    });
  }, [
    invoiceSearch,
    sortedSalesHistory,
    filterCustomer,
    filterDateFrom,
    filterDateTo,
    hasValidMinAmount,
    hasValidMaxAmount,
    filterAmountMin,
    filterAmountMax,
    filterModel,
    filterWarehouse,
  ]);

  const filteredHistoryRevenue = useMemo(
    () =>
      round2(
        filteredSalesHistory
          .filter((s) => !s.voided)
          .reduce((sum, s) => sum + s.finalPrice, 0),
      ),
    [filteredSalesHistory],
  );

  const openConvertToCxcModal = (sale: SaleRecord) => {
    setHistoryFeedback(null);
    setCxcError(null);
    const initialName = sale.debtorName || sale.customerName || '';
    setCxcCustomerNameInput(isWalkInCustomerName(initialName) ? '' : initialName);
    setCxcTargetSale(sale);
  };

  const handleConfirmConvertToCxc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cxcTargetSale || !onConvertSaleToReceivable || isProcessingHistoryAction) {
      return;
    }
    setCxcError(null);
    setIsProcessingHistoryAction(true);
    try {
      const res = await Promise.resolve(
        onConvertSaleToReceivable({
          saleId: cxcTargetSale.id,
          customerName: cxcCustomerNameInput.trim(),
        }),
      );
      if (!res.ok) {
        setCxcError(res.error ?? 'No se pudo pasar la venta a CxC.');
        return;
      }
      const inv = cxcTargetSale.invoiceNumber || cxcTargetSale.id;
      setCxcTargetSale(null);
      setCxcCustomerNameInput('');
      setHistoryFeedback({
        type: 'success',
        text: `Factura ${inv} convertida a Crédito (CxC) para ${cxcCustomerNameInput.trim()}. Efectivo y capas revertidas; inventario FIFO intacto.`,
      });
    } finally {
      setIsProcessingHistoryAction(false);
    }
  };

  const openVoidSaleModal = (sale: SaleRecord) => {
    setHistoryFeedback(null);
    setVoidError(null);
    setVoidReasonInput('');
    setVoidTargetSale(sale);
  };

  const handleConfirmVoidSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTargetSale || !onVoidSale || isProcessingHistoryAction) {
      return;
    }
    setVoidError(null);
    setIsProcessingHistoryAction(true);
    try {
      const res = await Promise.resolve(
        onVoidSale({
          saleId: voidTargetSale.id,
          reason: voidReasonInput.trim() || undefined,
        }),
      );
      if (!res.ok) {
        setVoidError(res.error ?? 'No se pudo anular la venta.');
        return;
      }
      const inv = voidTargetSale.invoiceNumber || voidTargetSale.id;
      setVoidTargetSale(null);
      setVoidReasonInput('');
      setHistoryFeedback({
        type: 'success',
        text: `Factura ${inv} anulada correctamente. Unidades restauradas al inventario FIFO y cobro revertido en caja.`,
      });
    } finally {
      setIsProcessingHistoryAction(false);
    }
  };

  const linePreviewSubtotal = round2(
    selectedEntries.reduce((sum, entry) => {
      const priced = resolveEntryPricing(entry.sku);
      return sum + round2(entry.quantity * Math.max(0, priced.unitPrice));
    }, 0),
  );

  const floatingAddBadgeCount = totalSelectedUnits;

  const bcvTotalEquivalent = round2(
    cartTotals.totalAmount * state.exchangeRates.bcv,
  );

  const pagoMovilMixedUsd = Math.max(
    0,
    round2(Number(mixedSplits['Pago Móvil / Bs']) || 0),
  );

  const isDiscountOpen =
    pricingMode === 'discount_pct' || pricingMode === 'discount_usd';

  const addBubbleDims = {
    width: addBubbleRef.current?.offsetWidth || ADD_BUBBLE_DEFAULT_WIDTH,
    height: addBubbleRef.current?.offsetHeight || ADD_BUBBLE_DEFAULT_HEIGHT,
  };
  const resolvedAddBubbleCoords = addBubblePos
    ? clampFloatingBubblePosition(
        addBubblePos.left,
        addBubblePos.top,
        addBubbleViewport.width,
        addBubbleViewport.height,
        addBubbleDims.width,
        addBubbleDims.height,
      )
    : getDefaultAddBubbleCoords(
        addBubbleViewport.width,
        addBubbleViewport.height,
        addBubbleDims.width,
        addBubbleDims.height,
      );

  const handleAddBubblePointerDown = (
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const originLeft = resolvedAddBubbleCoords.left;
    const originTop = resolvedAddBubbleCoords.top;

    addBubbleDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft,
      originTop,
      maxDistance: 0,
      lastLeft: originLeft,
      lastTop: originTop,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable in synthetic DOM
    }
  };

  const handleAddBubblePointerMove = (
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const active = addBubbleDragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;

    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;
    const distance = Math.hypot(dx, dy);
    if (distance > active.maxDistance) {
      active.maxDistance = distance;
    }

    if (active.maxDistance > ADD_BUBBLE_DRAG_THRESHOLD_PX) {
      const bw = addBubbleRef.current?.offsetWidth || ADD_BUBBLE_DEFAULT_WIDTH;
      const bh = addBubbleRef.current?.offsetHeight || ADD_BUBBLE_DEFAULT_HEIGHT;
      const clamped = clampFloatingBubblePosition(
        active.originLeft + dx,
        active.originTop + dy,
        addBubbleViewport.width,
        addBubbleViewport.height,
        bw,
        bh,
      );
      active.lastLeft = clamped.left;
      active.lastTop = clamped.top;
      setIsDraggingAddBubble(true);
      setAddBubblePos(clamped);
    }
  };

  const handleAddBubblePointerUp = (
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const active = addBubbleDragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture release errors
    }

    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;
    const endDistance = Math.hypot(dx, dy);
    const wasDrag =
      active.maxDistance > ADD_BUBBLE_DRAG_THRESHOLD_PX ||
      endDistance > ADD_BUBBLE_DRAG_THRESHOLD_PX;

    const finalLeft = active.lastLeft;
    const finalTop = active.lastTop;
    addBubbleDragRef.current = null;
    setIsDraggingAddBubble(false);

    suppressAddBubbleClickRef.current = true;
    window.setTimeout(() => {
      suppressAddBubbleClickRef.current = false;
    }, 300);

    if (wasDrag) {
      const bw = addBubbleRef.current?.offsetWidth || ADD_BUBBLE_DEFAULT_WIDTH;
      const bh = addBubbleRef.current?.offsetHeight || ADD_BUBBLE_DEFAULT_HEIGHT;
      setAddBubblePos(
        clampFloatingBubblePosition(
          finalLeft,
          finalTop,
          addBubbleViewport.width,
          addBubbleViewport.height,
          bw,
          bh,
        ),
      );
      return;
    }

    handleAddToCart();
  };

  const handleAddBubblePointerCancel = (
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const active = addBubbleDragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture release errors
    }
    addBubbleDragRef.current = null;
    setIsDraggingAddBubble(false);
  };

  const handleAddBubbleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (suppressAddBubbleClickRef.current) {
      e.preventDefault();
      return;
    }
    handleAddToCart();
  };

  return (
    <div className="space-y-6" style={{ overflowAnchor: 'none' }}>
      {activeSection === 'registrar' ? (
        <div className="space-y-5 pb-32 sm:pb-8">
          {calendarAuth &&
            onConnectGoogleCalendar &&
            onDisconnectGoogleCalendar &&
            (calendarAuth.isConnected ? (
              <div
                data-testid="google-calendar-compact-banner"
                className="flex items-center justify-between gap-2 px-3 py-1.5 min-h-[38px] max-h-[44px] rounded-xl border border-emerald-500/30 bg-emerald-500/10"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Calendar
                    className="w-3.5 h-3.5 shrink-0 text-emerald-400"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium truncate text-slate-200">
                    {`Google Calendar · ${calendarAuth.userEmail || calendarAuth.userName || 'Activo'}`}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="btn-google-signout-compact"
                  onClick={() => void onDisconnectGoogleCalendar()}
                  className="shrink-0 text-xs font-medium px-2.5 py-1 rounded-lg border border-slate-700 bg-[#080E1C] text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                >
                  Desconectar
                </button>
              </div>
            ) : (
              !isCalendarBannerHidden && (
                <div className="space-y-1.5">
                  <div
                    data-testid="google-calendar-compact-banner"
                    className="flex items-center justify-between gap-2 px-3 py-1.5 min-h-[38px] max-h-[44px] rounded-xl border border-blue-500/30 bg-blue-500/10"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Calendar
                        className="w-3.5 h-3.5 shrink-0 text-blue-400"
                        aria-hidden="true"
                      />
                      <span className="text-xs font-medium truncate text-slate-200">
                        Google Calendar
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        data-testid="btn-google-signin-compact"
                        disabled={calendarAuth.isConnecting}
                        onClick={() => void onConnectGoogleCalendar()}
                        className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 transition-colors"
                      >
                        {calendarAuth.isConnecting ? 'Conectando...' : 'Conectar'}
                      </button>
                      <button
                        type="button"
                        aria-label="Ocultar aviso de calendario"
                        onClick={() => {
                          setIsCalendarBannerHidden(true);
                          try {
                            if (
                              typeof window !== 'undefined' &&
                              window.sessionStorage
                            ) {
                              window.sessionStorage.setItem(
                                'x4sport_gcal_banner_hidden',
                                '1',
                              );
                            }
                          } catch {
                            // Ignore storage restrictions
                          }
                        }}
                        className="shrink-0 p-1 rounded-md text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {calendarAuth.error && (
                    <p
                      role="alert"
                      className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-200"
                    >
                      {calendarAuth.error}
                    </p>
                  )}
                </div>
              )
            ))}

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-6">
            {/* Columna Izquierda: Tarjetas Minimalistas + Carrito */}
            <div className="lg:col-span-7">
              {/* Centinela y barra unificada flotante sticky de Registrar Venta */}
              <div
                ref={cartSentinelRef}
                aria-hidden="true"
                className="h-px w-full pointer-events-none"
              />
              <div
                ref={stickyCartRef}
                style={{ overflowAnchor: 'none' }}
                className="w-full sticky top-[var(--app-header-offset,0px)] transition-[top] duration-300 z-20 pt-2 pb-2 mb-2 bg-slate-50/95 dark:bg-[#060B16]/95 backdrop-blur-md"
              >
                <div
                  data-testid="sales-floating-summary-bar"
                  className={`relative w-full rounded-xl border border-sky-400/65 bg-white/95 dark:bg-[#17253f]/95 shadow-md dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_14px_30px_rgba(0,0,0,0.92)] ${
                    isAtTop ? 'overflow-hidden' : 'overflow-visible'
                  }`}
                >
                  <div
                    role={canToggleFloatingCart ? 'button' : undefined}
                    tabIndex={canToggleFloatingCart ? 0 : undefined}
                    aria-expanded={
                      canToggleFloatingCart ? isFloatingExpanded : undefined
                    }
                    onClick={() => {
                      if (canToggleFloatingCart) {
                        setIsFloatingExpanded((prev) => !prev);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (
                        canToggleFloatingCart &&
                        (e.key === 'Enter' || e.key === ' ')
                      ) {
                        e.preventDefault();
                        setIsFloatingExpanded((prev) => !prev);
                      }
                    }}
                    className={`flex items-center justify-between gap-2 px-3 py-2 ${
                      canToggleFloatingCart ? 'cursor-pointer select-none' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        data-testid="sales-floating-total"
                        className="font-bold font-mono-num text-sm text-white shrink-0 whitespace-nowrap"
                      >
                        {formatUSD(cartTotals.totalAmount)}
                      </span>
                      <span
                        aria-hidden="true"
                        className="text-slate-400 text-xs shrink-0 select-none"
                      >
                        |
                      </span>
                      <span
                        data-testid="sales-floating-units"
                        className="text-xs font-mono-num text-slate-200 truncate min-w-0"
                      >
                        {cart.length} {cart.length === 1 ? 'modelo' : 'modelos'} ·{' '}
                        {cartTotals.totalUnits}{' '}
                        {cartTotals.totalUnits === 1 ? 'ud' : 'uds'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        data-testid="sales-floating-payment-badge"
                        className={`text-[11px] font-semibold whitespace-nowrap shrink-0 px-2 py-0.5 rounded-full border ${
                          paymentStatus === 'Pendiente'
                            ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
                            : 'border-emerald-400/70 bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {paymentStatus === 'Pendiente' ? 'CxC' : 'Contado'}
                      </span>
                    </div>
                  </div>

                  {shouldShowCartItems && (
                    <div
                      data-testid="sales-cart-items-panel"
                      style={
                        !isAtTop && dragOffsetY < 0
                          ? { transform: `translateY(${dragOffsetY}px)` }
                          : undefined
                      }
                      className={
                        isAtTop
                          ? 'border-t border-slate-700/80 bg-[#0D1526]'
                          : `absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl border border-sky-400/65 bg-[#0D1526] shadow-2xl flex flex-col max-h-[55vh] overflow-hidden ${
                              isDraggingHandle ? '' : 'transition-transform duration-150'
                            }`
                      }
                    >
                      <div
                        className={
                          isAtTop
                            ? 'px-3.5 py-3 space-y-3'
                            : 'flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-3'
                        }
                      >
                      {effectiveComboSettings.enabled &&
                        rawComboEligibility.isComboActive && (
                          <div
                            data-testid="sales-player-combo-banner"
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                              overrideNormalRetail
                                ? 'border-slate-700 bg-[#080E1C] text-slate-300'
                                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Sparkles
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  overrideNormalRetail
                                    ? 'text-slate-400'
                                    : 'text-emerald-300'
                                }`}
                                aria-hidden="true"
                              />
                              {overrideNormalRetail ? (
                                <span>
                                  Promo {effectiveComboSettings.minPlayerQty}+ Player
                                  pausada (cobrando detal normal)
                                </span>
                              ) : (
                                <span>
                                  <strong className="font-semibold text-emerald-100">
                                    Promo {effectiveComboSettings.minPlayerQty}+
                                    Player (
                                    {formatUSD(
                                      effectiveComboSettings.promoUnitPriceUsd,
                                    )}{' '}
                                    c/u)
                                  </strong>
                                  {cartTotals.totalSavingsUsd > 0 && (
                                    <span className="font-mono-num ml-1.5 text-emerald-300">
                                      · Ahorro: -
                                      {formatUSD(cartTotals.totalSavingsUsd)}
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              data-testid="btn-toggle-player-retail"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOverrideNormalRetail((prev) => !prev);
                              }}
                              className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                overrideNormalRetail
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                                  : 'border-slate-600 bg-[#070D19] text-slate-200 hover:border-slate-500 hover:text-white'
                              }`}
                            >
                              {overrideNormalRetail
                                ? 'Aplicar Promo Player'
                                : 'Cobrar Detal Normal'}
                            </button>
                          </div>
                        )}

                      {effectiveComboSettings.enabled &&
                        !rawComboEligibility.isComboActive &&
                        rawComboEligibility.totalPlayerUnits > 0 &&
                        rawComboEligibility.missingForCombo > 0 && (
                          <div
                            data-testid="sales-player-combo-hint"
                            className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-[11px] text-blue-200"
                          >
                            <Sparkles
                              className="h-3.5 w-3.5 shrink-0 text-blue-300"
                              aria-hidden="true"
                            />
                            <span>
                              Falta(n){' '}
                              <strong className="font-mono-num text-white">
                                {rawComboEligibility.missingForCombo}
                              </strong>{' '}
                              franela(s) Player para activar{' '}
                              <strong className="font-mono-num text-blue-100">
                                {effectiveComboSettings.minPlayerQty}+ Player a{' '}
                                {formatUSD(effectiveComboSettings.promoUnitPriceUsd)}{' '}
                                c/u
                              </strong>
                              .
                            </span>
                          </div>
                        )}

                      <div className="hidden sm:block overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead className="border-b border-slate-800 text-xs font-medium text-slate-400">
                            <tr>
                              <th scope="col" className="pb-2">
                                Franela / Talla
                              </th>
                              <th scope="col" className="pb-2 text-right">
                                Cant.
                              </th>
                              <th scope="col" className="pb-2 text-right">
                                Precio Unit.
                              </th>
                              <th scope="col" className="pb-2 text-right">
                                Subtotal
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {effectiveCartLines.map((line) => (
                              <tr
                                key={line.lineId}
                                data-testid={`cart-line-row-${line.lineId}`}
                                onClick={(e) => e.stopPropagation()}
                                onContextMenu={(e) => e.preventDefault()}
                                onTouchStart={(e) => {
                                  e.stopPropagation();
                                  const touch = e.touches[0];
                                  if (touch) {
                                    startCartRowLongPress(
                                      line,
                                      touch.clientX,
                                      touch.clientY,
                                    );
                                  }
                                }}
                                onTouchMove={(e) => {
                                  const start = touchStartPosRef.current;
                                  const touch = e.touches[0];
                                  if (!start || !touch) return;
                                  if (
                                    Math.abs(touch.clientX - start.x) > 10 ||
                                    Math.abs(touch.clientY - start.y) > 10
                                  ) {
                                    clearLongPressTimer();
                                  }
                                }}
                                onTouchEnd={(e) => {
                                  e.stopPropagation();
                                  clearLongPressTimer();
                                }}
                                onTouchCancel={() => clearLongPressTimer()}
                                onMouseDown={(e) => {
                                  if (e.button !== 0) return;
                                  e.stopPropagation();
                                  startCartRowLongPress(line, e.clientX, e.clientY);
                                }}
                                onMouseUp={(e) => {
                                  e.stopPropagation();
                                  clearLongPressTimer();
                                }}
                                onMouseLeave={() => clearLongPressTimer()}
                                title="Mantén presionado para editar cantidad o eliminar"
                                className="select-none touch-pan-y active:scale-[0.99] transition-transform cursor-pointer hover:bg-slate-800/35"
                              >
                                <td className="py-2.5 pr-3">
                                  <p className="font-medium text-white line-clamp-2">
                                    {line.quantity}× {line.modelLabel}
                                  </p>
                                  <p className="text-xs text-slate-400">
                                    {normalizeVersionDisplay(line.version)} · Talla{' '}
                                    {line.size}
                                    {line.effectiveDiscountLabel ? (
                                      <span className="text-emerald-400">
                                        {' '}
                                        · {line.effectiveDiscountLabel}
                                      </span>
                                    ) : null}
                                  </p>
                                  {(() => {
                                    const skuItem = state.inventory.find(
                                      (i) => i.id === line.skuId,
                                    );
                                    const originOptions =
                                      getAvailableOriginWarehousesForSku(
                                        skuItem,
                                        state.warehouses,
                                      );
                                    const currentWh = line.originWarehouseId ?? '';
                                    const currentStock = skuItem && currentWh
                                      ? getSkuStockInWarehouse(skuItem, currentWh)
                                      : 0;
                                    const insufficient =
                                      !currentWh || currentStock < line.quantity;
                                    return (
                                      <div
                                        className="mt-1.5 flex items-center gap-1.5"
                                        onClick={(e) => e.stopPropagation()}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onTouchStart={(e) => e.stopPropagation()}
                                      >
                                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                          Origen (interno):
                                        </span>
                                        <select
                                          aria-label={`Almacén de origen para ${line.modelLabel} ${line.size}`}
                                          data-testid={`cart-line-warehouse-${line.lineId}`}
                                          value={currentWh}
                                          onChange={(e) =>
                                            handleChangeCartLineWarehouse(
                                              line.lineId,
                                              e.target.value,
                                            )
                                          }
                                          required
                                          className={`max-w-[200px] rounded border bg-[#070D19] px-1.5 py-0.5 text-[11px] font-medium focus:outline-none focus:ring-1 ${
                                            insufficient
                                              ? 'border-rose-500/70 text-rose-300 focus:ring-rose-500'
                                              : 'border-slate-700 text-slate-200 focus:border-blue-500 focus:ring-blue-500'
                                          }`}
                                        >
                                          <option value="">
                                            Seleccionar almacén…
                                          </option>
                                          {originOptions.map(({ warehouse, stock }) => (
                                            <option
                                              key={warehouse.id}
                                              value={warehouse.id}
                                            >
                                              {warehouse.name} ({stock})
                                            </option>
                                          ))}
                                        </select>
                                        {insufficient && (
                                          <span className="text-[10px] font-semibold text-rose-400">
                                            Stock insuf.
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>
                                <td className="py-2.5 text-right font-mono-num font-semibold text-white">
                                  {line.quantity}
                                </td>
                                <td className="py-2.5 text-right font-mono-num text-slate-300">
                                  {line.promoApplied && line.lineSavingsUsd > 0 && (
                                    <span className="mr-1.5 text-[11px] text-slate-500 line-through">
                                      {formatUSD(line.originalUnitPrice)}
                                    </span>
                                  )}
                                  <span
                                    className={
                                      line.promoApplied
                                        ? 'text-emerald-300 font-semibold'
                                        : ''
                                    }
                                  >
                                    {formatUSD(line.effectiveUnitPrice)}
                                  </span>
                                </td>
                                <td className="py-2.5 text-right font-mono-num font-bold text-white">
                                  {formatUSD(line.lineFinalTotal)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="divide-y divide-slate-800/80 sm:hidden">
                        {effectiveCartLines.map((line) => (
                          <div
                            key={line.lineId}
                            data-testid={`cart-line-row-mobile-${line.lineId}`}
                            onClick={(e) => e.stopPropagation()}
                            onContextMenu={(e) => e.preventDefault()}
                            onTouchStart={(e) => {
                              e.stopPropagation();
                              const touch = e.touches[0];
                              if (touch) {
                                startCartRowLongPress(
                                  line,
                                  touch.clientX,
                                  touch.clientY,
                                );
                              }
                            }}
                            onTouchMove={(e) => {
                              const start = touchStartPosRef.current;
                              const touch = e.touches[0];
                              if (!start || !touch) return;
                              if (
                                Math.abs(touch.clientX - start.x) > 10 ||
                                Math.abs(touch.clientY - start.y) > 10
                              ) {
                                clearLongPressTimer();
                              }
                            }}
                            onTouchEnd={(e) => {
                              e.stopPropagation();
                              clearLongPressTimer();
                            }}
                            onTouchCancel={() => clearLongPressTimer()}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              startCartRowLongPress(line, e.clientX, e.clientY);
                            }}
                            onMouseUp={(e) => {
                              e.stopPropagation();
                              clearLongPressTimer();
                            }}
                            onMouseLeave={() => clearLongPressTimer()}
                            className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 select-none touch-pan-y active:scale-[0.99] transition-transform cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white leading-snug line-clamp-2">
                                {line.quantity}× {line.modelLabel}
                              </p>
                              <p className="text-xs text-slate-400">
                                {normalizeVersionDisplay(line.version)} · Talla{' '}
                                {line.size} ·{' '}
                                {line.promoApplied && line.lineSavingsUsd > 0 && (
                                  <span className="font-mono-num mr-1 text-slate-500 line-through">
                                    {formatUSD(line.originalUnitPrice)}
                                  </span>
                                )}
                                <span
                                  className={`font-mono-num ${
                                    line.promoApplied
                                      ? 'text-emerald-300 font-semibold'
                                      : ''
                                  }`}
                                >
                                  {formatUSD(line.effectiveUnitPrice)} c/u
                                </span>
                              </p>
                              {(() => {
                                const skuItem = state.inventory.find(
                                  (i) => i.id === line.skuId,
                                );
                                const originOptions =
                                  getAvailableOriginWarehousesForSku(
                                    skuItem,
                                    state.warehouses,
                                  );
                                const currentWh = line.originWarehouseId ?? '';
                                const currentStock = skuItem && currentWh
                                  ? getSkuStockInWarehouse(skuItem, currentWh)
                                  : 0;
                                const insufficient =
                                  !currentWh || currentStock < line.quantity;
                                return (
                                  <div
                                    className="mt-1.5 flex items-center gap-1.5"
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onTouchStart={(e) => e.stopPropagation()}
                                  >
                                    <select
                                      aria-label={`Almacén de origen para ${line.modelLabel} ${line.size}`}
                                      data-testid={`cart-line-warehouse-mobile-${line.lineId}`}
                                      value={currentWh}
                                      onChange={(e) =>
                                        handleChangeCartLineWarehouse(
                                          line.lineId,
                                          e.target.value,
                                        )
                                      }
                                      required
                                      className={`max-w-[205px] rounded border bg-[#070D19] px-1.5 py-0.5 text-[11px] font-medium focus:outline-none focus:ring-1 ${
                                        insufficient
                                          ? 'border-rose-500/70 text-rose-300 focus:ring-rose-500'
                                          : 'border-slate-700 text-slate-200 focus:border-blue-500 focus:ring-blue-500'
                                      }`}
                                    >
                                      <option value="">
                                        Origen (obligatorio)…
                                      </option>
                                      {originOptions.map(({ warehouse, stock }) => (
                                        <option
                                          key={warehouse.id}
                                          value={warehouse.id}
                                        >
                                          Origen: {warehouse.name} ({stock})
                                        </option>
                                      ))}
                                    </select>
                                    {insufficient && (
                                      <span className="text-[10px] font-semibold text-rose-400">
                                        Insuf.
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                            <span className="font-mono-num text-sm font-bold text-white shrink-0">
                              {formatUSD(line.lineFinalTotal)}
                            </span>
                          </div>
                        ))}
                      </div>

                      </div>

                      {!isAtTop && isFloatingExpanded && (
                        <div
                          data-testid="floating-cart-swipe-handle"
                          role="button"
                          tabIndex={0}
                          aria-label="Desliza hacia arriba para cerrar el detalle del carrito"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' ||
                              e.key === ' ' ||
                              e.key === 'Escape'
                            ) {
                              e.preventDefault();
                              e.stopPropagation();
                              setIsFloatingExpanded(false);
                              setDragOffsetY(0);
                            }
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation();
                            const touch = e.touches[0];
                            if (touch) {
                              startHandleSwipe(touch.clientY);
                            }
                          }}
                          onTouchMove={(e) => {
                            e.stopPropagation();
                            const touch = e.touches[0];
                            if (touch) {
                              moveHandleSwipe(touch.clientY);
                            }
                          }}
                          onTouchEnd={(e) => {
                            e.stopPropagation();
                            endHandleSwipe();
                          }}
                          onTouchCancel={(e) => {
                            e.stopPropagation();
                            cancelHandleSwipe();
                          }}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            e.preventDefault();
                            e.stopPropagation();
                            startMouseHandleSwipe(e.clientY);
                          }}
                          className="shrink-0 w-full py-3 flex items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing border-t border-slate-200/70 dark:border-slate-800/80"
                        >
                          <span
                            aria-hidden="true"
                            className={`w-12 h-1.5 rounded-full transition-colors ${
                              dragOffsetY < 0
                                ? 'bg-blue-500'
                                : 'bg-slate-400/75 dark:bg-slate-500/85 active:bg-blue-500'
                            }`}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <section
                aria-labelledby="add-item-heading"
                className="-mx-2 rounded-xl border border-slate-800 bg-[#0D1526] px-2 py-3 sm:mx-0 sm:p-6"
              >
                <h2
                  id="add-item-heading"
                  className="font-display text-lg font-semibold text-white"
                >
                  1. Seleccionar Franela Disponible
                </h2>

                {availableSkus.length === 0 ? (
                  <div className="mt-4 rounded-lg border border-slate-800 bg-[#080E1C] p-5 text-sm text-slate-300">
                    {cart.length > 0
                      ? 'Ya agregaste todo el stock disponible al carrito. Confirma la venta o retira algún ítem.'
                      : 'No hay inventario disponible en este momento. Registra una compra en Compras.'}
                  </div>
                ) : (
                  <form onSubmit={handleAddToCart} className="mt-2.5 space-y-2.5 sm:mt-4 sm:space-y-4">
                    {/* Buscador */}
                    <div>
                      <label htmlFor="sale-model-search" className="sr-only">
                        Buscar modelo disponible
                      </label>
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                          aria-hidden="true"
                        />
                        <input
                          id="sale-model-search"
                          data-testid="sale-model-search"
                          type="search"
                          value={modelSearch}
                          onChange={(e) => setModelSearch(e.target.value)}
                          placeholder="Buscar modelo, versión o talla..."
                          className="w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] pl-9 pr-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                    </div>

                    {/* Botón desplegable compacto "Equipos" + contador dinámico en la misma fila */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          data-testid="btn-toggle-teams-filter"
                          aria-expanded={teamsDropdownOpen}
                          aria-controls="sales-team-filter-panel"
                          onClick={() => setTeamsDropdownOpen((prev) => !prev)}
                          className={`inline-flex min-h-[38px] min-w-0 max-w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                            selectedTeamFilter !== 'Todos' || teamsDropdownOpen
                              ? 'border-blue-500/60 bg-blue-600/15 text-blue-200 hover:bg-blue-600/25'
                              : 'border-slate-700/80 bg-[#080E1C] text-slate-200 hover:border-slate-600 hover:text-white'
                          }`}
                        >
                          <span className="truncate">
                            Equipos: {selectedTeamFilter}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                              teamsDropdownOpen ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>

                        <span className="shrink-0 whitespace-nowrap font-mono font-mono-num text-xs text-slate-400 tabular-nums">
                          {groupedModelCards.length}{' '}
                          {groupedModelCards.length === 1 ? 'modelo' : 'modelos'}
                        </span>
                      </div>

                      {teamsDropdownOpen && (
                        <div
                          id="sales-team-filter-panel"
                          role="group"
                          aria-label="Filtrar por equipo y almacén"
                          className="space-y-2.5 rounded-lg border border-slate-800 bg-[#080E1C] p-2.5"
                        >
                          <div className="flex flex-wrap gap-2">
                            {teamFilterOptions.map((team) => {
                              const isActive = selectedTeamFilter === team;
                              return (
                                <button
                                  key={team}
                                  type="button"
                                  data-testid={`team-filter-${team}`}
                                  aria-pressed={isActive}
                                  onClick={() => setSelectedTeamFilter(team)}
                                  className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                    isActive
                                      ? 'border-blue-500 bg-blue-600 text-white'
                                      : 'border-slate-700/80 bg-[#070D19] text-slate-300 hover:border-slate-600 hover:text-white'
                                  }`}
                                >
                                  {team}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-2">
                            <label
                              htmlFor="sales-register-warehouse-filter"
                              className="text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                            >
                              Almacén / Ubicación:
                            </label>
                            <select
                              id="sales-register-warehouse-filter"
                              data-testid="filter-sales-register-warehouse"
                              value={selectedWarehouseFilter}
                              onChange={(e) =>
                                setSelectedWarehouseFilter(e.target.value)
                              }
                              className="min-h-[34px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                            >
                              <option value={ALL_WAREHOUSES_FILTER_VALUE}>
                                Todos los almacenes disponibles
                              </option>
                              {sellableWarehouseFilterOptions.map((wh) => (
                                <option key={wh.id} value={wh.id}>
                                  {wh.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Tarjetas minimalistas (SOLO 3 datos: Modelo/Versión+Tallas, Stock, Precio Venta USDT) */}
                    {groupedModelCards.length === 0 ? (
                      <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-5 text-center text-xs text-slate-400">
                        No hay franelas disponibles en{' '}
                        <strong className="text-slate-200">
                          {selectedTeamFilter}
                        </strong>
                        {modelSearch.trim()
                          ? ` para "${modelSearch.trim()}"`
                          : ''}
                        .
                      </div>
                    ) : (
                      <div className="relative">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-4 bg-gradient-to-b from-white/75 dark:from-[#0D1526]/85 to-transparent"
                        />
                        <div
                          ref={modelGridRef}
                          data-testid="model-cards-grid"
                          className="max-h-[380px] sm:max-h-[400px] overflow-y-auto overscroll-contain pr-0.5 sm:pr-1 py-1.5"
                        >
                          <div
                            ref={modelGridInnerRef}
                            className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-3 will-change-transform"
                          >
                        {groupedModelCards.map((group) => {
                          const totalGroupStock = group.sizeItems.reduce(
                            (sum, si) => sum + si.availableStock,
                            0,
                          );
                          let groupSelectedTotal = 0;
                          const activeSizeEntries: Array<{
                            item: InventoryItem;
                            availableStock: number;
                            qty: number;
                          }> = [];
                          let editingSizeEntry: {
                            item: InventoryItem;
                            availableStock: number;
                          } | null = null;

                          for (const si of group.sizeItems) {
                            if (editingSkuId === si.item.id) {
                              editingSizeEntry = si;
                            }
                            if (
                              Object.prototype.hasOwnProperty.call(
                                selectedQtyBySku,
                                si.item.id,
                              )
                            ) {
                              const parsed = Math.floor(
                                Number(selectedQtyBySku[si.item.id]) || 0,
                              );
                              if (parsed > 0) {
                                const clamped = Math.min(
                                  parsed,
                                  si.availableStock,
                                );
                                groupSelectedTotal += clamped;
                                activeSizeEntries.push({
                                  item: si.item,
                                  availableStock: si.availableStock,
                                  qty: clamped,
                                });
                              }
                            }
                          }

                          const isGroupActive =
                            groupSelectedTotal > 0 || Boolean(editingSizeEntry);
                          const displayStockText = editingSizeEntry
                            ? `${editingSizeEntry.item.size}: ${editingSizeEntry.availableStock} disp.`
                            : activeSizeEntries.length === 1
                              ? `${activeSizeEntries[0].item.size}: ${activeSizeEntries[0].availableStock} disp.`
                              : `${totalGroupStock} disp.`;
                          const displayPrice =
                            editingSizeEntry?.item.salePrice ??
                            activeSizeEntries[0]?.item.salePrice ??
                            group.sizeItems[0].item.salePrice;

                          return (
                            <article
                              key={group.groupKey}
                              data-testid={`model-group-card-${group.groupKey}`}
                              data-cylinder-card="true"
                              data-has-editing={editingSizeEntry ? 'true' : 'false'}
                              className={`flex flex-col justify-between transition-colors will-change-transform ${
                                isGroupActive
                                  ? 'rounded-lg border-b border-blue-500/70 bg-blue-600/10 px-2 py-2.5 sm:rounded-xl sm:border sm:border-blue-500 sm:bg-blue-600/10 sm:p-4'
                                  : 'rounded-none border-b border-slate-800/85 bg-transparent px-1.5 py-2.5 last:border-b-0 sm:rounded-xl sm:border sm:border-slate-800 sm:bg-[#080E1C] sm:p-4'
                              }`}
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="text-sm font-semibold leading-snug text-white">
                                    {group.model}
                                  </h3>
                                  <span className="shrink-0 text-[11px] font-medium text-slate-400">
                                    {group.version}
                                  </span>
                                </div>

                                <div className="mt-2 flex items-start justify-between gap-2 sm:mt-3 sm:gap-2.5">
                                  <div
                                    className="flex min-w-0 flex-1 flex-wrap gap-1.5"
                                    role="group"
                                    aria-label={`Tallas y cantidades para ${group.model} ${group.version}`}
                                  >
                                    {group.sizeItems.map(
                                      ({ item, availableStock }) => {
                                        const isEditingThisSize =
                                          editingSkuId === item.id;
                                        const hasEntry =
                                          Object.prototype.hasOwnProperty.call(
                                            selectedQtyBySku,
                                            item.id,
                                          );
                                        const rawValue = hasEntry
                                          ? selectedQtyBySku[item.id]
                                          : '';
                                        const parsedQty = hasEntry
                                          ? Math.floor(Number(rawValue) || 0)
                                          : 0;
                                        const isActiveSize =
                                          hasEntry &&
                                          (parsedQty > 0 || isEditingThisSize);
                                        const displayQty = Math.min(
                                          parsedQty,
                                          availableStock,
                                        );

                                        return (
                                          <div
                                            key={item.id}
                                            className="flex min-w-[48px] flex-col items-stretch gap-1"
                                          >
                                            <button
                                              type="button"
                                              data-testid={`model-card-${item.id}`}
                                              aria-pressed={isActiveSize}
                                              disabled={availableStock <= 0}
                                              onClick={() =>
                                                handleToggleSizeSelection(
                                                  item.id,
                                                  availableStock,
                                                )
                                              }
                                              className={`font-mono-num min-h-[36px] w-full rounded-md border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                                isActiveSize
                                                  ? 'border-blue-400 bg-blue-600 text-white shadow-sm'
                                                  : 'border-slate-700 bg-[#070D19] text-slate-200 hover:border-slate-500 hover:text-white'
                                              }`}
                                            >
                                              {item.size}
                                            </button>

                                            {isEditingThisSize ? (
                                              <input
                                                ref={inlineQtyInputRef}
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[0-9]*"
                                                maxLength={2}
                                                data-testid={`inline-qty-input-${item.id}`}
                                                aria-label={`Cantidad para ${group.model} ${group.version} talla ${item.size} (Máx. ${availableStock})`}
                                                value={rawValue}
                                                onChange={(e) => {
                                                  const digitsOnly =
                                                    e.target.value
                                                      .replace(/\D/g, '')
                                                      .slice(0, 2);
                                                  if (!digitsOnly) {
                                                    setSelectedQtyBySku(
                                                      (prev) => ({
                                                        ...prev,
                                                        [item.id]: '',
                                                      }),
                                                    );
                                                    setFeedback(null);
                                                    return;
                                                  }
                                                  const parsed = parseInt(
                                                    digitsOnly,
                                                    10,
                                                  );
                                                  const nextValue =
                                                    parsed > availableStock
                                                      ? String(availableStock)
                                                      : parsed === 0
                                                        ? '0'
                                                        : String(parsed);
                                                  setSelectedQtyBySku(
                                                    (prev) => ({
                                                      ...prev,
                                                      [item.id]: nextValue,
                                                    }),
                                                  );
                                                  setFeedback(null);
                                                }}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    e.currentTarget.blur();
                                                  }
                                                }}
                                                onBlur={() => {
                                                  const parsed = Math.floor(
                                                    Number(
                                                      selectedQtyBySku[item.id],
                                                    ) || 0,
                                                  );
                                                  if (parsed <= 0) {
                                                    setSelectedQtyBySku(
                                                      (prev) => {
                                                        const next = { ...prev };
                                                        delete next[item.id];
                                                        return next;
                                                      },
                                                    );
                                                  } else {
                                                    const safeQty = Math.min(
                                                      parsed,
                                                      availableStock,
                                                    );
                                                    setSelectedQtyBySku(
                                                      (prev) => ({
                                                        ...prev,
                                                        [item.id]:
                                                          String(safeQty),
                                                      }),
                                                    );
                                                  }
                                                  setEditingSkuId((prev) =>
                                                    prev === item.id
                                                      ? null
                                                      : prev,
                                                  );
                                                }}
                                                className="font-mono-num min-h-[36px] w-12 rounded-md border border-blue-400 bg-[#070D19] px-1 py-0.5 text-center text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                                              />
                                            ) : (
                                              <button
                                                type="button"
                                                data-testid={`inline-qty-btn-${item.id}`}
                                                disabled={availableStock <= 0}
                                                aria-label={
                                                  isActiveSize
                                                    ? `Editar cantidad para ${group.model} ${group.version} talla ${item.size}: ${displayQty}`
                                                    : `Activar 1 unidad para ${group.model} ${group.version} talla ${item.size}`
                                                }
                                                onClick={() =>
                                                  handleQtyControlTap(
                                                    item.id,
                                                    availableStock,
                                                  )
                                                }
                                                className={`font-mono-num inline-flex min-h-[36px] w-full items-center justify-center rounded-md border px-1.5 py-1 text-xs font-bold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                                  isActiveSize
                                                    ? 'border-blue-400/80 bg-blue-600/25 text-white hover:bg-blue-600/40'
                                                    : 'border-slate-800 bg-[#070D19]/80 text-slate-500 hover:border-slate-600 hover:text-slate-300'
                                                }`}
                                              >
                                                {isActiveSize ? displayQty : '+'}
                                              </button>
                                            )}
                                          </div>
                                        );
                                      },
                                    )}
                                  </div>

                                  <div className="shrink-0 pt-0.5">
                                    <span
                                      data-testid={`group-selected-total-${group.groupKey}`}
                                      aria-label={`Total seleccionado de ${group.model} ${group.version}: ${groupSelectedTotal}`}
                                      className={`font-mono-num inline-flex min-h-[36px] min-w-[50px] items-center justify-center rounded-lg border px-2 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                                        groupSelectedTotal > 0
                                          ? 'border-blue-400/75 bg-blue-600/20 text-blue-200'
                                          : 'border-slate-800 bg-[#070D19] text-slate-500'
                                      }`}
                                    >
                                      {groupSelectedTotal > 0
                                        ? `${groupSelectedTotal} sel.`
                                        : '0'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Datos 2 y 3: Stock disponible y Precio de venta (USDT) */}
                              <div className="mt-2 flex items-baseline justify-between border-t border-slate-800/70 pt-1.5 sm:mt-3.5 sm:border-slate-800/80 sm:pt-2.5">
                                <span
                                  data-testid={`group-stock-${group.groupKey}`}
                                  className="font-mono-num text-xs text-slate-400"
                                >
                                  {displayStockText}
                                </span>
                                <span className="font-mono-num text-base font-bold text-blue-300">
                                  {formatUSD(displayPrice)}
                                </span>
                              </div>
                            </article>
                          );
                        })}
                          </div>
                        </div>
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-4 bg-gradient-to-t from-white/75 dark:from-[#0D1526]/85 to-transparent"
                        />
                      </div>
                    )}

                    {/* Controles de precio y vista previa de la selección */}
                    {selectedEntries.length === 0 ? (
                      <div className="pt-0.5">
                        <p className="flex flex-nowrap items-baseline gap-1 overflow-x-auto whitespace-nowrap text-[11px] leading-tight tracking-tight text-slate-400 sm:gap-1.5 sm:text-xs sm:tracking-normal">
                          <span className="shrink-0">Subtotal de la selección:</span>
                          <strong className="shrink-0 font-mono-num tabular-nums text-xs text-white sm:text-sm">
                            {formatUSD(0)}
                          </strong>
                          <span className="shrink-0 font-mono-num tabular-nums text-[11px] text-slate-400 sm:text-xs">
                            · {formatVES(0)} BCV
                          </span>
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="pt-1">
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label
                                htmlFor="sale-unit-price"
                                className="block text-xs font-medium text-slate-300"
                              >
                                Precio unitario (USDT) *
                              </label>
                              <span className="font-mono-num text-[11px] text-slate-400">
                                {isMultiModelSelection
                                  ? `${distinctSelectedGroupKeys.length} modelos · ${totalSelectedUnits} uds · ${
                                      multiModelPriceInput.trim() !== '' &&
                                      Number.isFinite(
                                        Number(multiModelPriceInput.trim()),
                                      ) &&
                                      Number(multiModelPriceInput.trim()) >= 0
                                        ? `Precio global: ${formatUSD(
                                            round2(
                                              Number(multiModelPriceInput.trim()),
                                            ),
                                          )}`
                                        : 'Precio lista individual'
                                    }${
                                      currentDiscountLabel
                                        ? ` · ${currentDiscountLabel}`
                                        : ''
                                    }`
                                  : singleModelPrimarySku
                                    ? `${singleModelPrimarySku.model} (${totalSelectedUnits} ${
                                        totalSelectedUnits === 1 ? 'ud' : 'uds'
                                      }) · Lista: ${formatUSD(singleModelPrimarySku.salePrice)}${
                                        currentDiscountLabel
                                          ? ` · ${currentDiscountLabel}`
                                          : ''
                                      }`
                                    : ''}
                              </span>
                            </div>

                            <div className="mt-1 flex flex-nowrap items-center gap-1.5 sm:mt-1.5 sm:gap-2">
                              {isMultiModelSelection ? (
                                <input
                                  id="sale-unit-price"
                                  data-testid="sale-unit-price"
                                  type="number"
                                  inputMode="decimal"
                                  step="0.01"
                                  min="0"
                                  placeholder="Precio lista"
                                  aria-label="Precio unitario global para varios modelos seleccionados"
                                  value={multiModelPriceInput}
                                  onChange={(e) => {
                                    setMultiModelPriceInput(e.target.value);
                                    setFeedback(null);
                                  }}
                                  className="font-mono-num min-h-[40px] w-[112px] shrink-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] px-2.5 py-1.5 text-sm text-slate-900 dark:text-white placeholder:text-[11px] placeholder:font-sans placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:min-h-[44px] sm:w-56 sm:px-3 sm:py-2 sm:placeholder:text-xs"
                                />
                              ) : (
                                <input
                                  id="sale-unit-price"
                                  data-testid="sale-unit-price"
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  required
                                  value={unitPrice}
                                  onChange={(e) => {
                                    setUnitPrice(e.target.value);
                                    setPricingMode('manual');
                                    setFeedback(null);
                                  }}
                                  className="font-mono-num min-h-[40px] w-[92px] shrink-0 rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 sm:min-h-[44px] sm:w-32 sm:px-3 sm:py-2"
                                />
                              )}

                              <button
                                type="button"
                                data-testid="btn-wholesale"
                                onClick={handleToggleWholesale}
                                aria-pressed={pricingMode === 'wholesale'}
                                className={`inline-flex min-h-[40px] min-w-0 flex-1 sm:min-h-[44px] sm:flex-none items-center justify-center gap-1 sm:gap-1.5 rounded-lg border px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                  pricingMode === 'wholesale'
                                    ? 'border-blue-500 bg-blue-600/25 text-white'
                                    : 'border-slate-700 bg-[#080E1C] text-slate-300 hover:bg-slate-800 hover:text-white'
                                }`}
                              >
                                <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="sm:hidden">Mayor -{WHOLESALE_DISCOUNT_PCT}%</span>
                                <span className="hidden sm:inline">Al Mayor (-{WHOLESALE_DISCOUNT_PCT}%)</span>
                              </button>

                              <button
                                type="button"
                                data-testid="btn-discount"
                                onClick={handleToggleCustomDiscount}
                                aria-pressed={isDiscountOpen}
                                className={`inline-flex min-h-[40px] min-w-0 flex-1 sm:min-h-[44px] sm:flex-none items-center justify-center gap-1 sm:gap-1.5 rounded-lg border px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                  isDiscountOpen
                                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                                    : 'border-slate-700 bg-[#080E1C] text-slate-300 hover:bg-slate-800 hover:text-white'
                                }`}
                              >
                                <Percent
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="sm:hidden">% Desc.</span>
                                <span className="hidden sm:inline">Descuento</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        {isDiscountOpen && (
                          <div className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#080E1C] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-medium text-slate-300">
                                Tipo de rebaja:
                              </span>
                              <div className="inline-flex rounded-lg border border-slate-700 bg-[#070D19] p-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDiscountType('usd');
                                    handleDiscountAmountChange(
                                      discountAmountInput,
                                      'usd',
                                    );
                                  }}
                                  className={`min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                                    discountType === 'usd'
                                      ? 'bg-blue-600 text-white'
                                      : 'text-slate-400 hover:text-white'
                                  }`}
                                >
                                  Monto (USDT)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDiscountType('pct');
                                    handleDiscountAmountChange(
                                      discountAmountInput,
                                      'pct',
                                    );
                                  }}
                                  className={`min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                                    discountType === 'pct'
                                      ? 'bg-blue-600 text-white'
                                      : 'text-slate-400 hover:text-white'
                                  }`}
                                >
                                  Porcentaje (%)
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <label
                                htmlFor="sale-discount-value"
                                className="text-xs text-slate-400 whitespace-nowrap"
                              >
                                {discountType === 'pct'
                                  ? 'Descuento (%):'
                                  : 'Rebaja ($):'}
                              </label>
                              <input
                                id="sale-discount-value"
                                type="number"
                                min="0"
                                max={discountType === 'pct' ? '99' : undefined}
                                step="0.01"
                                value={discountAmountInput}
                                onChange={(e) =>
                                  handleDiscountAmountChange(e.target.value)
                                }
                                className="font-mono-num min-h-[40px] w-28 rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-right text-sm text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </div>
                          </div>
                        )}

                        <div className="pt-0.5">
                          <p className="flex flex-nowrap items-baseline gap-1 overflow-x-auto whitespace-nowrap text-[11px] leading-tight tracking-tight text-slate-400 sm:gap-1.5 sm:text-xs sm:tracking-normal">
                            <span className="shrink-0">Subtotal de la selección:</span>
                            <strong className="shrink-0 font-mono-num tabular-nums text-xs text-white sm:text-sm">
                              {formatUSD(linePreviewSubtotal)}
                            </strong>
                            <span className="shrink-0 font-mono-num tabular-nums text-[11px] text-slate-400 sm:text-xs">
                              · {formatVES(linePreviewSubtotal * state.exchangeRates.bcv)}{' '}
                              BCV
                            </span>
                          </p>
                        </div>
                      </>
                    )}
                  </form>
                )}

                {stockAdjustNotice && (
                  <div
                    role="status"
                    data-testid="sales-stock-adjust-notice"
                    className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200"
                  >
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                      aria-hidden="true"
                    />
                    <span>{stockAdjustNotice}</span>
                  </div>
                )}
              </section>
            </div>

            {/* Columna Derecha: Cierre de Venta con Campos Obligatorios y Opcionales */}
            <div className="space-y-6 lg:col-span-5">
              <section
                aria-labelledby="global-sale-heading"
                className="-mx-2 rounded-xl border border-slate-800 bg-[#0D1526] px-2.5 py-3.5 sm:mx-0 sm:p-6"
              >
                <h2
                  id="global-sale-heading"
                  className="font-display text-lg font-semibold text-white"
                >
                  2. Cierre y Facturación
                </h2>
                <p className="mt-0.5 truncate text-xs text-slate-400">
                  <span className="text-blue-300">*</span> Obligatorio · Datos del cliente son opcionales.
                </p>

                <div className="mt-4 space-y-3.5">
                  {/* Fila 1: Fecha * (calendario) · Vendedor * · Pago * (botón compacto) */}
                  <div className="grid grid-cols-[auto_1fr_auto] gap-2 items-end">
                    <div>
                      <label
                        htmlFor="sale-date"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Fecha *
                      </label>
                      {(() => {
                        const [, monthPart = '', dayPart = ''] = (
                          saleDate || ''
                        ).split('-');
                        const monthIndex = Number(monthPart) - 1;
                        const monthLabel =
                          monthIndex >= 0 && monthIndex < 12
                            ? [
                                'ENE',
                                'FEB',
                                'MAR',
                                'ABR',
                                'MAY',
                                'JUN',
                                'JUL',
                                'AGO',
                                'SEP',
                                'OCT',
                                'NOV',
                                'DIC',
                              ][monthIndex]
                            : '---';
                        const dayLabel = dayPart
                          ? dayPart.padStart(2, '0')
                          : '--';
                        return (
                          <div className="relative group w-16 h-[46px]">
                            <div className="w-full h-full rounded-xl overflow-hidden border border-slate-700/80 bg-[#080E1C] flex flex-col items-center justify-between shadow-sm transition-all group-hover:border-slate-600 group-active:scale-95 group-focus-within:border-blue-500/80">
                              <div
                                aria-hidden="true"
                                className="w-full h-3 bg-blue-600/25 border-b border-slate-700/80 flex items-center justify-center gap-2.5 shrink-0"
                              >
                                <span className="w-1 h-1 rounded-full bg-blue-300/70" />
                                <span className="w-1 h-1 rounded-full bg-blue-300/70" />
                              </div>
                              <span
                                aria-hidden="true"
                                className="text-[15px] font-bold font-mono-num leading-none text-white mt-0.5"
                              >
                                {dayLabel}
                              </span>
                              <span
                                aria-hidden="true"
                                className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 leading-none mb-1"
                              >
                                {monthLabel}
                              </span>
                            </div>
                            <input
                              id="sale-date"
                              data-testid="sale-date"
                              type="date"
                              required
                              aria-label="Fecha de la venta"
                              value={saleDate}
                              onChange={(e) => {
                                setSaleDate(e.target.value);
                                setFeedback(null);
                              }}
                              onClick={(e) => {
                                try {
                                  (
                                    e.currentTarget as HTMLInputElement & {
                                      showPicker?: () => void;
                                    }
                                  ).showPicker?.();
                                } catch {
                                  // Fallback nativo en navegadores móviles
                                }
                              }}
                              className="absolute inset-0 z-10 w-full h-full opacity-0 cursor-pointer"
                            />
                          </div>
                        );
                      })()}
                    </div>

                    <div className="min-w-0">
                      <label
                        htmlFor="sale-seller"
                        className="block truncate text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Vendedor *
                      </label>
                      <select
                        id="sale-seller"
                        data-testid="sale-seller"
                        value={seller}
                        onChange={(e) => {
                          setSeller(e.target.value as SellerName);
                          setFeedback(null);
                        }}
                        className="h-[46px] w-full min-w-0 truncate rounded-lg border border-slate-700 bg-[#070D19] pl-2.5 pr-7 py-2 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        {SELLERS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="sale-payment-method"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Pago *
                      </label>
                      {(() => {
                        const showInitialPrompt =
                          cart.length === 0 && !paymentMethodSelected;
                        const activeMeta = SALE_PAYMENT_METHOD_META[paymentMethod];
                        const paymentBadge = showInitialPrompt
                          ? {
                              label: 'PAGO',
                              stripClass: 'bg-blue-600/25',
                            }
                          : {
                              label: activeMeta.badge,
                              stripClass: activeMeta.stripClass,
                            };

                        return (
                          <button
                            id="sale-payment-method"
                            data-testid="sale-payment-method"
                            type="button"
                            aria-haspopup="dialog"
                            aria-expanded={isPaymentModalOpen}
                            aria-label={`Método de pago: ${paymentMethod}`}
                            onClick={() => setIsPaymentModalOpen(true)}
                            className="group w-16 h-[46px] rounded-xl overflow-hidden border border-slate-700/80 bg-[#080E1C] flex flex-col items-center justify-between shadow-sm transition-all hover:border-slate-600 active:scale-95 focus-visible:outline-none focus-visible:border-blue-500/80 focus-visible:ring-1 focus-visible:ring-blue-500"
                          >
                            <div
                              aria-hidden="true"
                              className={`w-full h-3 border-b border-slate-700/80 flex items-center justify-center shrink-0 ${paymentBadge.stripClass}`}
                            >
                              <span className="w-4 h-0.5 rounded-full bg-slate-400/60" />
                            </div>

                            <div
                              aria-hidden="true"
                              className="flex items-center justify-center mt-0.5"
                            >
                              {renderSalePaymentMethodIcon(
                                paymentMethod,
                                showInitialPrompt,
                              )}
                            </div>

                            <span
                              aria-hidden="true"
                              className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 leading-none mb-1"
                            >
                              {paymentBadge.label}
                            </span>
                          </button>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Fila 2 (50% / 50%): Condición de Pago * & Monto pagado (USDT) * */}
                  <div className="grid grid-cols-2 gap-2.5 items-end">
                    <div className="min-w-0">
                      <label
                        htmlFor="sale-status"
                        className="block truncate text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Condición de Pago *
                      </label>
                      <select
                        id="sale-status"
                        data-testid="sale-status"
                        value={paymentStatus}
                        onChange={(e) => {
                          const nextStatus = e.target.value as PaymentStatus;
                          setPaymentStatus(nextStatus);
                          if (nextStatus === 'Cobrado') {
                            setPaidAmountInput(
                              cartTotals.totalAmount.toFixed(2),
                            );
                          } else {
                            setPaidAmountInput('0.00');
                            if (paymentMethod === 'Pago Mixto') {
                              setPaymentMethod('Efectivo ($)');
                            }
                          }
                          setFeedback(null);
                        }}
                        className="h-[46px] w-full min-w-0 truncate rounded-lg border border-slate-700 bg-[#070D19] pl-2.5 pr-7 py-2 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <option value="Cobrado">Contado</option>
                        <option value="Pendiente">Crédito (CxC)</option>
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label
                        htmlFor="sale-paid-amount"
                        className="block truncate text-xs font-medium text-slate-300 mb-1.5"
                      >
                        {paymentStatus === 'Cobrado'
                          ? 'Pagado (USDT) *'
                          : 'Abono (USDT) *'}
                      </label>
                      <input
                        id="sale-paid-amount"
                        data-testid="sale-paid-amount"
                        type="number"
                        step="0.01"
                        min="0"
                        max={
                          paymentStatus === 'Pendiente'
                            ? Math.max(0, cartTotals.totalAmount - 0.01)
                            : undefined
                        }
                        readOnly={paymentStatus === 'Cobrado'}
                        value={
                          paymentStatus === 'Cobrado'
                            ? cartTotals.totalAmount.toFixed(2)
                            : paidAmountInput
                        }
                        onChange={(e) => {
                          setPaidAmountInput(e.target.value);
                          setFeedback(null);
                        }}
                        className={`font-mono-num h-[46px] w-full min-w-0 rounded-lg border px-3 py-2 text-sm focus:outline-none ${
                          paymentStatus === 'Cobrado'
                            ? 'border-slate-800 bg-[#080E1C] text-emerald-300 cursor-not-allowed'
                            : 'border-slate-700 bg-[#070D19] text-white focus:border-blue-500 focus:ring-1 focus:ring-blue-500'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Resumen de Monto Total vs Saldo CxC si es Crédito */}
                  <div className="rounded-lg border border-slate-800 bg-[#080E1C] px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Monto Total:</span>
                      <strong className="font-mono-num text-sm text-white">
                        {formatUSD(cartTotals.totalAmount)} USDT
                      </strong>
                    </div>
                    {paymentStatus === 'Pendiente' && (
                      <div className="mt-1.5 flex items-center justify-between border-t border-slate-800/80 pt-1.5">
                        <span className="text-amber-300">
                          Deuda pendiente a CxC:
                        </span>
                        <strong
                          data-testid="sale-credit-pending"
                          className="font-mono-num text-sm text-amber-300"
                        >
                          {formatUSD(pendingCreditBalance)} USDT
                        </strong>
                      </div>
                    )}
                  </div>

                  {paymentMethod === 'Pago Móvil / Bs' && (
                    <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between text-blue-200">
                        <span>
                          Referencia BCV ({state.exchangeRates.bcv.toFixed(2)}{' '}
                          Bs/$):
                        </span>
                        <strong
                          data-testid="sale-bcv-conversion"
                          className="font-mono-num text-sm text-white"
                        >
                          {formatVES(bcvTotalEquivalent)}
                        </strong>
                      </div>
                    </div>
                  )}

                  {paymentMethod === 'Pago Mixto' &&
                    paymentStatus === 'Cobrado' && (
                      <div className="space-y-3 rounded-lg border border-slate-700 bg-[#080E1C] p-3.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-white">
                            Desglose Pago Mixto (USDT)
                          </span>
                          <span
                            className={`font-mono-num font-semibold ${
                              Math.abs(mixedRemaining) <= 0.01 &&
                              cartTotals.totalAmount > 0
                                ? 'text-emerald-400'
                                : 'text-amber-300'
                            }`}
                          >
                            Restante: {formatUSD(mixedRemaining)}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          {SINGLE_PAYMENT_METHODS.map((method) => (
                            <div key={method}>
                              <label
                                htmlFor={`split-${method}`}
                                className="block text-[11px] font-medium text-slate-300"
                              >
                                {method}
                              </label>
                              <input
                                id={`split-${method}`}
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="0.00"
                                value={mixedSplits[method]}
                                onChange={(e) => {
                                  setMixedSplits((prev) => ({
                                    ...prev,
                                    [method]: e.target.value,
                                  }));
                                  setFeedback(null);
                                }}
                                className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </div>
                          ))}
                        </div>

                        {pagoMovilMixedUsd > 0 && (
                          <div className="flex items-center justify-between border-t border-slate-800 pt-2 text-xs text-blue-200">
                            <span>Equivalente Pago Móvil BCV:</span>
                            <strong
                              data-testid="mixed-bcv-conversion"
                              className="font-mono-num text-white"
                            >
                              {formatVES(
                                pagoMovilMixedUsd * state.exchangeRates.bcv,
                              )}
                            </strong>
                          </div>
                        )}
                      </div>
                    )}

                  {/* Bloque de Datos Opcionales del Cliente */}
                  <div
                    ref={customerBoxRef}
                    className="space-y-3 rounded-xl border border-slate-800 bg-[#080E1C] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="sale-customer-name"
                        className="text-xs font-semibold text-slate-200"
                      >
                        Cliente (opcional)
                      </label>

                      {customerStatus.status === 'frequent' ? (
                        <span
                          data-testid="customer-status-badge"
                          data-status="frequent"
                          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300"
                        >
                          <Star
                            className="h-3.5 w-3.5 fill-amber-400 text-amber-400 shrink-0"
                            aria-hidden="true"
                          />
                          Frecuente ({customerStatus.purchaseCount})
                        </span>
                      ) : customerStatus.status === 'new' ? (
                        <span
                          data-testid="customer-status-badge"
                          data-status="new"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300"
                        >
                          Cliente Nuevo
                        </span>
                      ) : (
                        <span
                          data-testid="customer-status-badge"
                          data-status="anonymous"
                          className="text-[11px] text-slate-400"
                        >
                          Cliente Mostrador
                        </span>
                      )}
                    </div>

                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        id="sale-customer-name"
                        data-testid="sale-customer-name"
                        type="text"
                        autoComplete="off"
                        role="combobox"
                        aria-expanded={
                          customerDropdownOpen && customerSuggestions.length > 0
                        }
                        aria-controls="customer-autocomplete-listbox"
                        placeholder="Nombre del cliente (opcional)..."
                        value={customerName}
                        onFocus={() => setCustomerDropdownOpen(true)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setCustomerDropdownOpen(false);
                          }
                        }}
                        onChange={(e) => {
                          setCustomerName(e.target.value);
                          setCustomerDropdownOpen(true);
                          setCustomerSavedNotice(null);
                          setFeedback(null);
                        }}
                        className="w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] pl-9 pr-9 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      {(customerName ||
                        customerPhone ||
                        customerCity ||
                        customerSocial ||
                        customerIdDoc) && (
                        <button
                          type="button"
                          onClick={handleClearCustomerFields}
                          aria-label="Limpiar datos del cliente"
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}

                      {customerDropdownOpen &&
                        customerSuggestions.length > 0 && (
                          <ul
                            id="customer-autocomplete-listbox"
                            role="listbox"
                            aria-label="Clientes sugeridos del historial"
                            data-testid="customer-autocomplete-list"
                            className="absolute left-0 right-0 top-[46px] z-40 max-h-56 divide-y divide-slate-800/80 overflow-y-auto rounded-xl border border-slate-700 bg-[#0D1526] shadow-2xl"
                          >
                            {customerSuggestions.map((cust) => (
                              <li key={cust.key}>
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={false}
                                  data-testid={`customer-option-${cust.key}`}
                                  onClick={() =>
                                    handleSelectCustomerSuggestion(cust)
                                  }
                                  className="flex w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-blue-600/15"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-white">
                                      {cust.name}
                                    </p>
                                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                                      {[cust.phone, cust.city, cust.social]
                                        .filter(Boolean)
                                        .join(' · ') || 'Sin datos de contacto'}
                                    </p>
                                  </div>
                                  <div className="shrink-0 text-right">
                                    {cust.purchaseCount > 0 ? (
                                      <span className="font-mono-num text-[11px] font-semibold text-amber-300">
                                        {cust.purchaseCount} comp. ·{' '}
                                        {formatUSD(cust.totalSpentUsd)}
                                      </span>
                                    ) : (
                                      <span className="text-[11px] font-semibold text-emerald-300">
                                        Ficha nueva
                                      </span>
                                    )}
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                    </div>

                    {customerStatus.status === 'frequent' &&
                      customerStatus.matchedCustomer && (
                        <div
                          data-testid="customer-history-card"
                          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold">
                              <History
                                className="h-3.5 w-3.5 text-amber-300"
                                aria-hidden="true"
                              />
                              {customerStatus.matchedCustomer.name}
                            </span>
                            <span className="font-mono-num font-bold text-amber-300">
                              {formatUSD(customerStatus.totalSpentUsd)} (
                              {customerStatus.purchaseCount} compras)
                            </span>
                          </div>
                        </div>
                      )}

                    {customerStatus.status === 'frequent' &&
                      customerStatus.matchedCustomer &&
                      customerName.trim().toLowerCase() !==
                        customerStatus.matchedCustomer.name.toLowerCase() && (
                        <button
                          type="button"
                          onClick={() =>
                            handleSelectCustomerSuggestion(
                              customerStatus.matchedCustomer!,
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-blue-200 hover:bg-blue-500/25"
                        >
                          <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          Autocompletar ficha de{' '}
                          {customerStatus.matchedCustomer.name}
                        </button>
                      )}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="sale-customer-city"
                          className="block text-[11px] font-medium text-slate-300"
                        >
                          Ciudad / Ubicación (opcional)
                        </label>
                        <input
                          id="sale-customer-city"
                          data-testid="sale-customer-city"
                          type="text"
                          placeholder="Ej. Guacara / Valencia"
                          value={customerCity}
                          onChange={(e) => {
                            setCustomerCity(e.target.value);
                            setCustomerSavedNotice(null);
                          }}
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="sale-customer-phone"
                          className="block text-[11px] font-medium text-slate-300"
                        >
                          Teléfono (opcional)
                        </label>
                        <input
                          id="sale-customer-phone"
                          data-testid="sale-customer-phone"
                          type="tel"
                          placeholder="Ej. 0414-1234567"
                          value={customerPhone}
                          onChange={(e) => {
                            setCustomerPhone(e.target.value);
                            setCustomerSavedNotice(null);
                          }}
                          className="font-mono-num mt-1 w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setShowExtraCustomerFields((prev) => !prev)
                        }
                        className="text-[11px] font-medium text-slate-400 hover:text-slate-200"
                      >
                        {showExtraCustomerFields
                          ? 'Ocultar datos adicionales'
                          : '+ Red social, cédula o fecha de entrega'}
                      </button>

                      {customerStatus.status === 'new' &&
                        onSaveCustomerProfile && (
                          <button
                            type="button"
                            data-testid="btn-save-new-customer"
                            onClick={handleSaveNewCustomerInline}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                          >
                            <UserPlus className="h-3 w-3" aria-hidden="true" />
                            Guardar ficha
                          </button>
                        )}
                    </div>

                    {showExtraCustomerFields && (
                      <div className="grid grid-cols-1 gap-2.5 border-t border-slate-800/80 pt-2.5 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="sale-customer-social"
                            className="block text-[11px] font-medium text-slate-300"
                          >
                            Red Social (IG / TikTok)
                          </label>
                          <input
                            id="sale-customer-social"
                            data-testid="sale-customer-social"
                            type="text"
                            placeholder="@usuario"
                            value={customerSocial}
                            onChange={(e) => {
                              setCustomerSocial(e.target.value);
                              setCustomerSavedNotice(null);
                            }}
                            className="mt-1 w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="sale-customer-iddoc"
                            className="block text-[11px] font-medium text-slate-300"
                          >
                            Cédula / RIF
                          </label>
                          <input
                            id="sale-customer-iddoc"
                            data-testid="sale-customer-iddoc"
                            type="text"
                            placeholder="V-25.123.456"
                            value={customerIdDoc}
                            onChange={(e) => {
                              setCustomerIdDoc(e.target.value);
                              setCustomerSavedNotice(null);
                            }}
                            className="font-mono-num mt-1 w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor="sale-delivery-date"
                            className="flex items-center gap-1.5 text-[11px] font-medium text-slate-300"
                          >
                            <Calendar
                              className="h-3.5 w-3.5 text-blue-400"
                              aria-hidden="true"
                            />
                            Fecha de entrega / recordatorio (Google Calendar)
                          </label>
                          <input
                            id="sale-delivery-date"
                            data-testid="sale-delivery-date"
                            type="date"
                            value={deliveryDate}
                            onChange={(e) => {
                              setDeliveryDate(e.target.value);
                              setFeedback(null);
                            }}
                            className="font-mono-num mt-1 w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    )}

                    {customerSavedNotice && (
                      <p
                        role="status"
                        data-testid="customer-saved-notice"
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300"
                      >
                        {customerSavedNotice}
                      </p>
                    )}
                  </div>

                  {feedback && (
                    <div
                      role="status"
                      data-testid="sales-feedback"
                      className={`flex flex-col gap-2 rounded-lg px-3.5 py-2.5 text-xs font-medium ${
                        feedback.type === 'error'
                          ? 'border border-red-500/30 bg-red-500/10 text-red-300'
                          : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {feedback.type === 'success' && (
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span>{feedback.text}</span>
                      </div>

                      {feedback.type === 'success' && lastCreatedSale && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            data-testid="btn-reopen-last-receipt"
                            onClick={() =>
                              void openOrDownloadSaleReceipt(
                                lastCreatedSale,
                                false,
                              )
                            }
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/25"
                          >
                            <FileImage className="h-3.5 w-3.5" aria-hidden="true" />
                            Ver / Descargar Factura JPG (
                            {lastCreatedSale.invoiceNumber})
                          </button>
                        </div>
                      )}

                      {feedback.calendarNotice && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-emerald-500/20 pt-2 text-[11px] text-blue-200">
                          <Calendar
                            className="h-3.5 w-3.5 shrink-0 text-blue-300"
                            aria-hidden="true"
                          />
                          <span data-testid="sale-calendar-status">
                            {feedback.calendarNotice}
                          </span>
                          {feedback.calendarLink && (
                            <a
                              href={feedback.calendarLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-blue-400/40 bg-blue-500/15 px-2 py-0.5 font-semibold text-blue-200 hover:bg-blue-500/25"
                            >
                              Ver recordatorio
                              <ExternalLink
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                            </a>
                          )}
                          {feedback.needsCalendarAuth &&
                            pendingCalendarSale &&
                            onConnectGoogleCalendar && (
                              <button
                                type="button"
                                data-testid="btn-retry-sale-calendar"
                                onClick={() =>
                                  void handleRetryPendingCalendarSale()
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-blue-400/50 bg-blue-600/25 px-2.5 py-1 font-semibold text-white hover:bg-blue-600/40"
                              >
                                Conectar Google y Agendar
                              </button>
                            )}
                        </div>
                      )}
                    </div>
                  )}

                  {cart.length > 0 && (
                    <div
                      data-testid="sales-margin-floor-indicator"
                      data-margin-status={marginEvaluation.status}
                      className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-2 ${
                        marginEvaluation.status === 'critical'
                          ? 'border-red-500/45 bg-red-500/15 text-red-200'
                          : marginEvaluation.status === 'warning'
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                            : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {marginEvaluation.status === 'critical' ? (
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                        ) : marginEvaluation.status === 'warning' ? (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold">
                              {marginEvaluation.status === 'critical'
                                ? 'Candado FIFO: Debajo de Costo + Comisión'
                                : marginEvaluation.status === 'warning'
                                  ? `Margen Bajo Piso (${marginEvaluation.minMarginFloorPercent}%)`
                                  : 'Margen FIFO Saludable'}
                            </span>
                            <span className="font-mono-num font-bold">
                              {marginEvaluation.marginPercent.toFixed(1)}% neto
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono-num text-[11px] opacity-90">
                            Costo FIFO: {formatUSD(marginEvaluation.fifoCostTotal)} · Com. ({Number((marginEvaluation.commissionRate * 100).toFixed(2))}%): {formatUSD(marginEvaluation.commissionAmount)} · Utilidad: {formatUSD(marginEvaluation.netProfitAfterCostAndComm)}
                          </p>
                        </div>
                      </div>

                      {marginEvaluation.status === 'critical' && (
                        isAdmin ? (
                          <label className="flex items-start gap-2 border-t border-red-500/30 pt-2 text-[11px] font-medium text-red-100 cursor-pointer">
                            <input
                              type="checkbox"
                              data-testid="checkbox-admin-margin-override"
                              checked={adminMarginOverrideConfirmed}
                              onChange={(e) =>
                                setAdminMarginOverrideConfirmed(e.target.checked)
                              }
                              className="mt-0.5 h-4 w-4 rounded border-red-400 bg-[#070D19] text-red-500 focus:ring-red-400"
                            />
                            <span>
                              Autorizo como Administrador vender con déficit de{' '}
                              <strong className="font-mono-num">
                                -{formatUSD(marginEvaluation.shortfallToBreakEvenUsd)}
                              </strong>{' '}
                              respecto al Fondo de Reposición + comisión.
                            </span>
                          </label>
                        ) : (
                          <p className="border-t border-red-500/30 pt-1.5 text-[11px] font-semibold text-red-200">
                            Bloqueado para socios: el total no cubre costo FIFO + comisión. Requiere autorización del Administrador Principal.
                          </p>
                        )
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    data-testid="btn-confirm-total-sale"
                    onClick={handleRequestConfirmSale}
                    disabled={
                      cart.length === 0 ||
                      isSubmittingSale ||
                      (marginEvaluation.status === 'critical' &&
                        (!isAdmin || !adminMarginOverrideConfirmed))
                    }
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                  >
                    {isSubmittingSale ? (
                      <>
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        Registrando en Firebase...
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                        Confirmar Venta y Factura JPG
                      </>
                    )}
                  </button>
                </div>
              </section>
            </div>
          </div>

          {/* Burbuja flotante arrastrable exclusiva de Registrar Venta para "Agregar al Carrito" */}
          <button
            ref={addBubbleRef}
            type="button"
            data-testid="btn-add-to-cart"
            onPointerDown={handleAddBubblePointerDown}
            onPointerMove={handleAddBubblePointerMove}
            onPointerUp={handleAddBubblePointerUp}
            onPointerCancel={handleAddBubblePointerCancel}
            onClick={handleAddBubbleClick}
            style={{
              left: `${resolvedAddBubbleCoords.left}px`,
              top: `${resolvedAddBubbleCoords.top}px`,
              touchAction: 'none',
            }}
            aria-label="Agregar al Carrito"
            title="Agregar al Carrito (arrastra para mover)"
            className={`fixed z-40 inline-flex h-12 items-center gap-1.5 rounded-full border border-sky-300/70 bg-blue-600 px-3.5 text-xs font-bold text-white ring-2 ring-blue-400/40 shadow-[0_12px_28px_rgba(0,0,0,0.9),0_0_18px_rgba(37,99,235,0.6)] touch-none select-none print:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
              isDraggingAddBubble
                ? 'cursor-grabbing scale-105 bg-blue-500 transition-none'
                : 'cursor-grab transition-transform duration-150 ease-out hover:scale-105 hover:bg-blue-500 active:scale-95'
            }`}
          >
            <span
              className="relative inline-flex items-center justify-center"
              aria-hidden="true"
            >
              <ShoppingCart className="h-4 w-4" />
              <Plus className="h-2.5 w-2.5 -ml-1 -mt-2 stroke-[3]" />
            </span>
            <span className="whitespace-nowrap">+ Agregar</span>
            <span
              data-testid="btn-add-to-cart-badge"
              className={`font-mono-num inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold leading-none ${
                floatingAddBadgeCount > 0
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'border border-blue-300/40 bg-blue-950/75 text-blue-200'
              }`}
            >
              {floatingAddBadgeCount}
            </span>
          </button>
        </div>
      ) : (
        /* Sub-módulo dedicado: Historial de Ventas */
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Historial de Ventas
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                Busca al instante por N° de factura (#0001), modelo, jugador (ej. Bellingham, Yamal), precio, cliente o vendedor y descarga cualquier factura JPG.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="font-mono-num text-slate-300">
                {filteredSalesHistory.length}{' '}
                {filteredSalesHistory.length === 1 ? 'venta' : 'ventas'}
              </span>
              <span className="font-mono-num font-bold text-blue-300">
                Total: {formatUSD(filteredHistoryRevenue)} USDT
              </span>
            </div>
          </div>

          <section
            aria-labelledby="recent-sales-heading"
            className="rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6 overflow-hidden"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2
                id="recent-sales-heading"
                className="font-display text-lg font-semibold text-white"
              >
                Registro Cronológico de Facturas
              </h2>

              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
                <div className="relative min-w-[200px] flex-1 sm:w-80">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    data-testid="sales-invoice-search"
                    aria-label="Buscar ventas por factura, modelo, jugador, precio o cliente"
                    placeholder="Buscar #0001, Real Madrid, Bellingham, 30, cliente..."
                    value={invoiceSearch}
                    onChange={(e) => setInvoiceSearch(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] pl-9 pr-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>

                <button
                  type="button"
                  data-testid="sales-history-filters-toggle"
                  aria-expanded={filtersPanelOpen}
                  onClick={() => setFiltersPanelOpen((prev) => !prev)}
                  className={`inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                    filtersPanelOpen || activeFiltersCount > 0
                      ? 'border-blue-500/60 bg-blue-600/15 text-blue-200'
                      : 'border-slate-700 bg-[#070D19] text-slate-300 hover:border-slate-600 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filtros</span>
                  {activeFiltersCount > 0 && (
                    <span className="rounded-md bg-blue-500/25 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-blue-200">
                      {activeFiltersCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {filtersPanelOpen && (
              <div
                data-testid="sales-history-filters-panel"
                className="mt-4 rounded-xl border border-slate-800 bg-[#080E1C] p-3.5 sm:p-4 space-y-3"
              >
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="history-filter-customer"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                    >
                      Cliente
                    </label>
                    <select
                      id="history-filter-customer"
                      data-testid="filter-history-customer"
                      value={filterCustomer}
                      onChange={(e) => setFilterCustomer(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      <option value="">Todos los clientes</option>
                      {availableFilterCustomers.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="history-filter-model"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                    >
                      Modelo
                    </label>
                    <select
                      id="history-filter-model"
                      data-testid="filter-history-model"
                      value={filterModel}
                      onChange={(e) => setFilterModel(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      <option value="">Todos los modelos</option>
                      {availableFilterModels.map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Fecha (Desde / Hasta)
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="date"
                        aria-label="Fecha desde"
                        data-testid="filter-history-date-from"
                        value={filterDateFrom}
                        onChange={(e) => setFilterDateFrom(e.target.value)}
                        className="w-full min-w-0 min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      <input
                        type="date"
                        aria-label="Fecha hasta"
                        data-testid="filter-history-date-to"
                        value={filterDateTo}
                        onChange={(e) => setFilterDateTo(e.target.value)}
                        className="w-full min-w-0 min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Monto USDT (Mín. / Máx.)
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        aria-label="Monto mínimo USDT"
                        data-testid="filter-history-amount-min"
                        placeholder="Mín. $"
                        value={filterAmountMin}
                        onChange={(e) => setFilterAmountMin(e.target.value)}
                        className="w-full min-w-0 min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1.5 font-mono-num text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        aria-label="Monto máximo USDT"
                        data-testid="filter-history-amount-max"
                        placeholder="Máx. $"
                        value={filterAmountMax}
                        onChange={(e) => setFilterAmountMax(e.target.value)}
                        className="w-full min-w-0 min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1.5 font-mono-num text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="history-filter-warehouse"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
                    >
                      Almacén / Ubicación (interno)
                    </label>
                    <select
                      id="history-filter-warehouse"
                      data-testid="filter-history-warehouse"
                      value={filterWarehouse}
                      onChange={(e) => setFilterWarehouse(e.target.value)}
                      className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      <option value="">Todos los almacenes</option>
                      {allWarehouseFilterOptions.map((wh) => (
                        <option key={wh.id} value={wh.id}>
                          {wh.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {activeFiltersCount > 0 && (
                  <div className="flex items-center justify-end border-t border-slate-800/80 pt-2.5">
                    <button
                      type="button"
                      data-testid="filter-history-clear"
                      onClick={clearHistoryFilters}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      Limpiar filtros
                    </button>
                  </div>
                )}
              </div>
            )}

            {historyFeedback && (
              <div
                role="status"
                className={`mt-4 flex items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs font-medium ${
                  historyFeedback.type === 'error'
                    ? 'border border-red-500/30 bg-red-500/10 text-red-200'
                    : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                <span>{historyFeedback.text}</span>
                <button
                  type="button"
                  onClick={() => setHistoryFeedback(null)}
                  className="text-xs opacity-70 hover:opacity-100"
                >
                  ✕
                </button>
              </div>
            )}

            {state.sales.length === 0 ? (
              <p className="mt-6 text-sm text-slate-400">
                Aún no hay ventas registradas. Registra la primera desde Ventas &gt; Registrar Venta.
              </p>
            ) : filteredSalesHistory.length === 0 ? (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-400">
                <p>
                  {invoiceSearch.trim() && activeFiltersCount > 0
                    ? `No se encontraron ventas que coincidan con "${invoiceSearch}" y los filtros aplicados.`
                    : activeFiltersCount > 0
                      ? 'No se encontraron ventas que coincidan con los filtros aplicados.'
                      : `No se encontraron ventas que coincidan con "${invoiceSearch}".`}
                </p>
                {activeFiltersCount > 0 && (
                  <button
                    type="button"
                    onClick={clearHistoryFilters}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-xs font-semibold text-blue-300 hover:border-blue-500/50"
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="mt-4 hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-800 bg-[#080E1C] text-xs font-medium text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Factura / Fecha</th>
                        <th className="px-4 py-3">Cliente</th>
                        <th className="px-4 py-3">Vendedor</th>
                        <th className="px-4 py-3">Prendas</th>
                        <th className="px-4 py-3">Método</th>
                        <th className="px-4 py-3 text-right">Total (USDT)</th>
                        <th className="px-4 py-3 text-right">Condición</th>
                        <th className="px-4 py-3 text-right">Acciones / Comprobante</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredSalesHistory.map((sale) => {
                        const lineItems =
                          sale.items && sale.items.length > 0
                            ? sale.items
                            : [
                                {
                                  skuId: sale.skuId,
                                  modelLabel: sale.modelLabel,
                                  team: sale.team,
                                  version: sale.version,
                                  size: sale.size,
                                  quantity: sale.quantity,
                                  unitCogs: sale.unitCogs,
                                  totalLineCogs: round2(
                                    sale.unitCogs * sale.quantity,
                                  ),
                                  unitPrice: round2(
                                    sale.finalPrice / Math.max(1, sale.quantity),
                                  ),
                                  subtotal: sale.finalPrice,
                                },
                              ];
                        const paidAtSale =
                          sale.paidAmount !== undefined
                            ? sale.paidAmount
                            : sale.paymentStatus === 'Cobrado'
                              ? round2(Math.max(0, sale.finalPrice - (sale.returnedAmount ?? 0)))
                              : 0;
                        const pendingCredit =
                          sale.paymentStatus === 'Pendiente'
                            ? round2(
                                Math.max(
                                  0,
                                  sale.finalPrice -
                                    (sale.returnedAmount ?? 0) -
                                    paidAtSale,
                                ),
                              )
                            : 0;

                        const canConvertToCxc =
                          isAdmin &&
                          !sale.voided &&
                          sale.paymentStatus === 'Cobrado' &&
                          sale.returnStatus !== 'Total' &&
                          Boolean(onConvertSaleToReceivable);
                        const canNavigateToReturn =
                          !sale.voided &&
                          sale.returnStatus !== 'Total' &&
                          Boolean(onNavigateToReturn);
                        const canVoidSale =
                          isAdmin && !sale.voided && Boolean(onVoidSale);

                        return (
                          <tr
                            key={sale.id}
                            data-testid={`sale-history-row-${sale.invoiceNumber || sale.id}`}
                            className={`align-top transition-colors ${
                              sale.voided
                                ? 'bg-red-950/15 opacity-65'
                                : 'hover:bg-slate-800/30'
                            }`}
                          >
                            <td className="px-4 py-3 font-mono-num text-xs whitespace-nowrap">
                              <span
                                className={`block font-bold ${
                                  sale.voided
                                    ? 'text-red-400 line-through'
                                    : 'text-blue-300'
                                }`}
                              >
                                {sale.invoiceNumber || '#0001'}
                              </span>
                              <span className="text-slate-400">
                                {formatDisplayDate(sale)}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-sm whitespace-nowrap">
                              <span className="block font-semibold text-white">
                                {sale.customerName ||
                                  sale.debtorName ||
                                  'Cliente Mostrador'}
                              </span>
                              {(sale.customerCity || sale.customerPhone) && (
                                <span className="block text-[11px] text-slate-400">
                                  {[sale.customerCity, sale.customerPhone]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-sm text-slate-200 whitespace-nowrap">
                              {sale.seller}
                            </td>
                            <td className="px-4 py-3">
                              <ul className="space-y-0.5 text-xs text-slate-300">
                                {lineItems.map((item, idx) => (
                                  <li key={`${sale.id}-${item.skuId}-${idx}`}>
                                    <strong className="text-white">
                                      {item.quantity}x
                                    </strong>{' '}
                                    {item.modelLabel} (
                                    {normalizeVersionDisplay(item.version)} ·{' '}
                                    {item.size}) —{' '}
                                    <span className="font-mono-num">
                                      {formatUSD(item.subtotal)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-200">
                              <span className="font-medium">
                                {sale.paymentMethod ?? 'Efectivo ($)'}
                              </span>
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-mono-num font-bold whitespace-nowrap ${
                                sale.voided
                                  ? 'text-slate-400 line-through'
                                  : 'text-white'
                              }`}
                            >
                              {formatUSD(sale.finalPrice)}
                            </td>
                            <td className="px-4 py-3 text-right text-xs font-semibold whitespace-nowrap">
                              {sale.voided ? (
                                <div className="text-red-400">
                                  <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/15 px-2 py-0.5 text-[11px] font-bold">
                                    Anulada
                                  </span>
                                  {sale.voidReason && (
                                    <span className="block mt-0.5 text-[10px] font-normal text-red-300 max-w-[140px] truncate ml-auto">
                                      {sale.voidReason}
                                    </span>
                                  )}
                                </div>
                              ) : sale.returnStatus === 'Total' ? (
                                <div className="text-rose-400">
                                  <span>Devuelto Total</span>
                                  {sale.returnedAmount ? (
                                    <span className="font-mono-num block text-[11px] font-normal text-rose-300">
                                      -{formatUSD(sale.returnedAmount)}
                                    </span>
                                  ) : null}
                                </div>
                              ) : sale.paymentStatus === 'Cobrado' ? (
                                <div className="text-emerald-400">
                                  <span>
                                    {sale.returnStatus === 'Parcial'
                                      ? 'Contado · Dev. Parcial'
                                      : 'Contado'}
                                  </span>
                                  {sale.returnStatus === 'Parcial' &&
                                  sale.returnedAmount ? (
                                    <span className="font-mono-num block text-[11px] font-normal text-amber-200">
                                      Pagado {formatUSD(paidAtSale)} · Dev.{' '}
                                      {formatUSD(sale.returnedAmount)}
                                    </span>
                                  ) : null}
                                </div>
                              ) : (
                                <div className="text-amber-400">
                                  <span>
                                    {sale.returnStatus === 'Parcial'
                                      ? 'Crédito CxC · Dev. Parcial'
                                      : 'Crédito CxC'}
                                  </span>
                                  <span className="font-mono-num block text-[11px] font-normal text-amber-200">
                                    Abono {formatUSD(paidAtSale)} · Resta{' '}
                                    {formatUSD(pendingCredit)}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  data-testid={`btn-receipt-jpg-${sale.invoiceNumber || sale.id}`}
                                  disabled={generatingReceiptId === sale.id}
                                  onClick={() =>
                                    void openOrDownloadSaleReceipt(sale, false)
                                  }
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 py-1 text-xs font-semibold text-blue-200 transition-colors hover:border-blue-500/50 hover:bg-blue-600/20 hover:text-white"
                                >
                                  <FileImage
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  Factura JPG
                                </button>
                                {canNavigateToReturn && (
                                  <button
                                    type="button"
                                    data-testid={`btn-sale-return-${sale.invoiceNumber || sale.id}`}
                                    onClick={() => onNavigateToReturn?.(sale.id)}
                                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-blue-200 transition-colors hover:border-blue-400/60 hover:bg-blue-500/20 hover:text-white"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                    Devolución / Cambio
                                  </button>
                                )}
                                {canConvertToCxc && (
                                  <button
                                    type="button"
                                    data-testid={`btn-sale-to-cxc-${sale.invoiceNumber || sale.id}`}
                                    onClick={() => openConvertToCxcModal(sale)}
                                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
                                  >
                                    <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                    Pasar a CxC
                                  </button>
                                )}
                                {canVoidSale && (
                                  <button
                                    type="button"
                                    data-testid={`btn-void-sale-${sale.invoiceNumber || sale.id}`}
                                    onClick={() => openVoidSaleModal(sale)}
                                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20"
                                  >
                                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                    Anular
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 divide-y divide-slate-800/80 md:hidden">
                  {filteredSalesHistory.map((sale) => {
                    const canConvertToCxc =
                      isAdmin &&
                      !sale.voided &&
                      sale.paymentStatus === 'Cobrado' &&
                      sale.returnStatus !== 'Total' &&
                      Boolean(onConvertSaleToReceivable);
                    const canNavigateToReturn =
                      !sale.voided &&
                      sale.returnStatus !== 'Total' &&
                      Boolean(onNavigateToReturn);
                    const canVoidSale =
                      isAdmin && !sale.voided && Boolean(onVoidSale);

                    return (
                      <div
                        key={sale.id}
                        className={`py-3.5 space-y-2 ${sale.voided ? 'opacity-65' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span
                              className={`font-mono-num text-xs font-bold ${
                                sale.voided
                                  ? 'text-red-400 line-through'
                                  : 'text-blue-300'
                              }`}
                            >
                              {sale.invoiceNumber || '#0001'} ·{' '}
                              {formatDisplayDate(sale)}
                            </span>
                            <span className="block text-sm font-semibold text-white">
                              {sale.customerName || 'Cliente Mostrador'} ·{' '}
                              {sale.seller}
                            </span>
                          </div>
                          <span
                            className={`font-mono-num text-sm font-bold ${
                              sale.voided ? 'text-slate-400 line-through' : 'text-white'
                            }`}
                          >
                            {formatUSD(sale.finalPrice)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">
                          {(sale.items ?? [])
                            .map(
                              (i) =>
                                `${i.quantity}x ${i.modelLabel} (${normalizeVersionDisplay(
                                  i.version,
                                )} ${i.size})`,
                            )
                            .join(', ') || sale.modelLabel}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-slate-400">
                            {sale.paymentMethod ?? 'Efectivo ($)'} ·{' '}
                            <span
                              className={
                                sale.voided || sale.returnStatus === 'Total'
                                  ? 'text-rose-400 font-semibold'
                                  : sale.paymentStatus === 'Cobrado'
                                    ? 'text-emerald-400'
                                    : 'text-amber-400'
                              }
                            >
                              {sale.voided
                                ? 'Anulada'
                                : sale.returnStatus === 'Total'
                                  ? 'Devuelto Total'
                                  : sale.paymentStatus === 'Cobrado'
                                    ? sale.returnStatus === 'Parcial'
                                      ? 'Contado · Dev. Parcial'
                                      : 'Contado'
                                    : sale.returnStatus === 'Parcial'
                                      ? 'Crédito CxC · Dev. Parcial'
                                      : 'Crédito CxC'}
                            </span>
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void openOrDownloadSaleReceipt(sale, false)
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 py-1 text-xs font-semibold text-blue-200"
                            >
                              <FileImage className="h-3.5 w-3.5" aria-hidden="true" />
                              Factura JPG
                            </button>
                            {canNavigateToReturn && (
                              <button
                                type="button"
                                data-testid={`btn-sale-return-mobile-${sale.invoiceNumber || sale.id}`}
                                onClick={() => onNavigateToReturn?.(sale.id)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-blue-200 transition-colors hover:border-blue-400/60 hover:bg-blue-500/20 hover:text-white"
                              >
                                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                Devolución / Cambio
                              </button>
                            )}
                            {canConvertToCxc && (
                              <button
                                type="button"
                                onClick={() => openConvertToCxcModal(sale)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-200"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                Pasar a CxC
                              </button>
                            )}
                            {canVoidSale && (
                              <button
                                type="button"
                                onClick={() => openVoidSaleModal(sale)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-semibold text-red-300"
                              >
                                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                Anular
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Modal Previsualización y Descarga de Factura JPG */}
      {receiptPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
          data-testid="receipt-preview-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#0D1526] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div>
                <h3
                  id="receipt-modal-title"
                  className="font-display text-base font-semibold text-white"
                >
                  Factura Digital {receiptPreview.sale.invoiceNumber}
                </h3>
                <p className="text-xs text-slate-400">
                  Imagen .JPG sobre fondo blanco lista para compartir por WhatsApp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                aria-label="Cerrar comprobante"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#060B16] p-4 flex justify-center">
              <img
                src={receiptPreview.dataUrl}
                alt={`Factura digital ${receiptPreview.sale.invoiceNumber}`}
                className="max-h-[65vh] w-auto rounded-lg border border-slate-300 object-contain shadow-lg"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-800 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="min-h-[40px] rounded-lg border border-slate-700 bg-[#080E1C] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                Cerrar
              </button>
              <button
                type="button"
                data-testid="btn-share-receipt-jpg"
                onClick={() => {
                  const filename = `${(receiptPreview.sale.invoiceNumber || receiptPreview.sale.id).replace(/^#/, 'Factura-')}.jpg`;
                  void (async () => {
                    try {
                      const response = await fetch(receiptPreview.dataUrl);
                      const blob = await response.blob();
                      const file = new File([blob], filename, { type: 'image/jpeg' });
                      if (
                        typeof navigator !== 'undefined' &&
                        typeof navigator.share === 'function' &&
                        (typeof navigator.canShare !== 'function' ||
                          navigator.canShare({ files: [file] }))
                      ) {
                        await navigator.share({
                          files: [file],
                          title: `Factura ${receiptPreview.sale.invoiceNumber || receiptPreview.sale.id}`,
                          text: `Comprobante de compra X4SPORT ${receiptPreview.sale.invoiceNumber || ''}`.trim(),
                        });
                        return;
                      }
                    } catch (err) {
                      if (err instanceof Error && err.name === 'AbortError') {
                        return;
                      }
                    }
                    downloadJpgDataUrl(receiptPreview.dataUrl, filename);
                  })();
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-500/50 bg-[#080E1C] px-4 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/15 hover:text-white"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                Compartir
              </button>
              <button
                type="button"
                data-testid="btn-download-receipt-jpg"
                onClick={() =>
                  downloadJpgDataUrl(
                    receiptPreview.dataUrl,
                    `${(receiptPreview.sale.invoiceNumber || receiptPreview.sale.id).replace(/^#/, 'Factura-')}.jpg`,
                  )
                }
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Descargar Factura JPG
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmación: Pasar Venta a CxC */}
      {cxcTargetSale && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cxc-convert-modal-title"
          data-testid="modal-convert-sale-cxc"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={(e) => void handleConfirmConvertToCxc(e)}
            className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#0D1526] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <h3
                  id="cxc-convert-modal-title"
                  className="font-display text-base font-bold text-white"
                >
                  Pasar Factura {cxcTargetSale.invoiceNumber || cxcTargetSale.id} a CxC
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Convierte esta venta de Contado a Crédito manteniendo la deducción FIFO de inventario intacta.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCxcTargetSale(null)}
                aria-label="Cerrar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3.5 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Monto de la venta:</span>
                <strong className="font-mono-num text-white">
                  {formatUSD(
                    round2(
                      Math.max(
                        0,
                        cxcTargetSale.finalPrice - (cxcTargetSale.returnedAmount ?? 0),
                      ),
                    ),
                  )}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Efectivo a revertir de caja:</span>
                <strong className="font-mono-num text-amber-300">
                  -
                  {formatUSD(
                    round2(
                      Math.max(
                        0,
                        cxcTargetSale.paidAmount !== undefined
                          ? cxcTargetSale.paidAmount
                          : cxcTargetSale.finalPrice -
                              (cxcTargetSale.returnedAmount ?? 0),
                      ),
                    ),
                  )}
                </strong>
              </div>
            </div>

            <div>
              <label
                htmlFor="cxc-debtor-name-input"
                className="block text-xs font-medium text-slate-300"
              >
                Nombre del Cliente / Deudor *
              </label>
              <input
                id="cxc-debtor-name-input"
                data-testid="input-cxc-customer-name"
                type="text"
                required
                value={cxcCustomerNameInput}
                onChange={(e) => {
                  setCxcCustomerNameInput(e.target.value);
                  setCxcError(null);
                }}
                placeholder="Ej. Carlos Pérez"
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </div>

            {cxcError && (
              <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {cxcError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setCxcTargetSale(null)}
                className="min-h-[40px] rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="btn-confirm-convert-cxc"
                disabled={isProcessingHistoryAction}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                Confirmar Pasar a CxC
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Confirmación: Anular Venta */}
      {voidTargetSale && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="void-sale-modal-title"
          data-testid="modal-void-sale"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={(e) => void handleConfirmVoidSale(e)}
            className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#0D1526] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div>
                <h3
                  id="void-sale-modal-title"
                  className="font-display text-base font-bold text-white"
                >
                  Anular Factura {voidTargetSale.invoiceNumber || voidTargetSale.id}
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Restaurará las unidades vendidas al inventario FIFO, revertirá el efectivo cobrado y eliminará cualquier CxC vinculada.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVoidTargetSale(null)}
                aria-label="Cerrar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3.5 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Cliente:</span>
                <strong className="text-white">
                  {voidTargetSale.customerName ||
                    voidTargetSale.debtorName ||
                    'Cliente Mostrador'}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Total facturado:</span>
                <strong className="font-mono-num text-white">
                  {formatUSD(voidTargetSale.finalPrice)}
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Cobro a revertir en caja:</span>
                <strong className="font-mono-num text-red-300">
                  -
                  {formatUSD(
                    round2(
                      Math.max(
                        0,
                        voidTargetSale.paidAmount !== undefined
                          ? voidTargetSale.paidAmount
                          : voidTargetSale.paymentStatus === 'Cobrado'
                            ? voidTargetSale.finalPrice -
                              (voidTargetSale.returnedAmount ?? 0)
                            : 0,
                      ),
                    ),
                  )}
                </strong>
              </div>
            </div>

            <div>
              <label
                htmlFor="void-reason-input"
                className="block text-xs font-medium text-slate-300"
              >
                Motivo de la anulación (Opcional)
              </label>
              <input
                id="void-reason-input"
                data-testid="input-void-sale-reason"
                type="text"
                value={voidReasonInput}
                onChange={(e) => {
                  setVoidReasonInput(e.target.value);
                  setVoidError(null);
                }}
                placeholder="Ej. Pedido duplicado / Cliente canceló envío"
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-red-500 focus:outline-none"
              />
            </div>

            {voidError && (
              <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {voidError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setVoidTargetSale(null)}
                className="min-h-[40px] rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="btn-confirm-void-sale"
                disabled={isProcessingHistoryAction}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                <Ban className="h-3.5 w-3.5" />
                Confirmar Anulación
              </button>
            </div>
          </form>
        </div>
      )}
      <TransactionConfirmModal
        isOpen={Boolean(confirmSaleRequest)}
        title={confirmSaleRequest?.title ?? '¿Confirmar Venta?'}
        detail={confirmSaleRequest?.detail ?? ''}
        subDetail={confirmSaleRequest?.subDetail}
        amountLabel={confirmSaleRequest?.amountLabel ?? '$0.00 USDT'}
        tone={confirmSaleRequest?.tone ?? 'emerald'}
        confirmLabel={confirmSaleRequest?.confirmLabel ?? 'Confirmar'}
        isLoading={isSubmittingSale}
        onConfirm={() => {
          setConfirmSaleRequest(null);
          void handleConfirmTotalSale();
        }}
        onCancel={() => setConfirmSaleRequest(null)}
      />

      {/* Modal edición rápida de cantidad o eliminación (activado por long-press en carrito) */}
      {editingCartLine &&
        (() => {
          const trimmedEditQty = editQtyInput.trim();
          const parsedEditQty = /^\d+$/.test(trimmedEditQty)
            ? Number(trimmedEditQty)
            : NaN;
          const isEditQtyValid =
            Number.isInteger(parsedEditQty) &&
            parsedEditQty >= 1 &&
            parsedEditQty <= editingLineMaxAvailable;
          const baseNumericQty = Number.isFinite(parsedEditQty)
            ? parsedEditQty
            : editingCartLine.quantity;
          const trimmedEditPrice = editPriceInput.trim();
          const parsedEditPrice =
            trimmedEditPrice !== '' ? Number(trimmedEditPrice) : NaN;
          const isEditPriceValid =
            Number.isFinite(parsedEditPrice) && parsedEditPrice >= 0;
          const previewLineSubtotal = isEditPriceValid
            ? round2(
                (isEditQtyValid ? parsedEditQty : baseNumericQty) *
                  round2(parsedEditPrice),
              )
            : 0;

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="cart-line-edit-modal-title"
              data-testid="modal-cart-line-edit"
              onClick={() => {
                setEditingCartLineId(null);
                setIsConfirmingDelete(false);
              }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0D1526] p-5 shadow-2xl space-y-4"
              >
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div className="min-w-0 space-y-1">
                    <h3
                      id="cart-line-edit-modal-title"
                      className="font-display text-sm font-bold text-slate-900 dark:text-white leading-snug"
                    >
                      {editingCartLine.modelLabel}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {normalizeVersionDisplay(editingCartLine.version)} ·
                        Talla {editingCartLine.size}
                      </span>
                      <span className="font-mono-num rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#080E1C] px-1.5 py-0.5 text-[11px] font-semibold text-blue-600 dark:text-blue-300">
                        {editingLineMaxAvailable} disp.
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Cerrar"
                    onClick={() => {
                      setEditingCartLineId(null);
                      setIsConfirmingDelete(false);
                    }}
                    className="shrink-0 rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="cart-line-edit-qty"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Cantidad en carrito
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="btn-cart-line-qty-dec"
                      aria-label="Disminuir cantidad"
                      disabled={baseNumericQty <= 1}
                      onClick={() =>
                        setEditQtyInput(
                          String(
                            Math.max(
                              1,
                              Math.min(
                                editingLineMaxAvailable,
                                baseNumericQty - 1,
                              ),
                            ),
                          ),
                        )
                      }
                      className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080E1C] text-base font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      −
                    </button>
                    <input
                      id="cart-line-edit-qty"
                      data-testid="input-cart-line-edit-qty"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={editingLineMaxAvailable}
                      value={editQtyInput}
                      onChange={(e) => setEditQtyInput(e.target.value)}
                      onBlur={() => {
                        if (!trimmedEditQty || !Number.isFinite(parsedEditQty)) {
                          setEditQtyInput(String(editingCartLine.quantity));
                        } else {
                          setEditQtyInput(
                            String(
                              Math.max(
                                1,
                                Math.min(
                                  editingLineMaxAvailable,
                                  Math.floor(parsedEditQty),
                                ),
                              ),
                            ),
                          );
                        }
                      }}
                      className="h-[44px] w-full min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] px-3 text-center font-mono-num text-base font-bold text-slate-900 dark:text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      data-testid="btn-cart-line-qty-inc"
                      aria-label="Aumentar cantidad"
                      disabled={baseNumericQty >= editingLineMaxAvailable}
                      onClick={() =>
                        setEditQtyInput(
                          String(
                            Math.max(
                              1,
                              Math.min(
                                editingLineMaxAvailable,
                                baseNumericQty + 1,
                              ),
                            ),
                          ),
                        )
                      }
                      className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080E1C] text-base font-bold text-slate-900 dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="cart-line-edit-price"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Precio de venta unitario (USDT)
                  </label>
                  <input
                    id="cart-line-edit-price"
                    data-testid="input-cart-line-edit-price"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={editPriceInput}
                    onChange={(e) => setEditPriceInput(e.target.value)}
                    className="h-[44px] w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#070D19] px-3 font-mono-num text-base font-bold text-slate-900 dark:text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <p
                    data-testid="cart-line-edit-preview-subtotal"
                    className="text-xs text-slate-500 dark:text-slate-400"
                  >
                    Subtotal de esta línea:{' '}
                    <strong className="font-mono-num text-slate-900 dark:text-white">
                      {formatUSD(previewLineSubtotal)} USDT
                    </strong>
                  </p>
                </div>

                {isConfirmingDelete ? (
                  <div className="rounded-xl border border-red-500/40 bg-red-50 dark:bg-red-500/10 p-3.5 space-y-3">
                    <p className="text-xs font-medium text-red-700 dark:text-red-200">
                      ¿Eliminar este modelo y talla del carrito?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="btn-cart-line-delete-cancel"
                        onClick={() => setIsConfirmingDelete(false)}
                        className="flex-1 min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#080E1C] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        data-testid="btn-cart-line-delete-confirm"
                        onClick={() => {
                          handleRemoveCartLine(editingCartLine.lineId);
                          setEditingCartLineId(null);
                          setIsConfirmingDelete(false);
                        }}
                        className="flex-1 min-h-[38px] rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 transition-colors"
                      >
                        Confirmar eliminación
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="btn-cart-line-delete-prompt"
                      aria-label="Eliminar ítem"
                      onClick={() => setIsConfirmingDelete(true)}
                      className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-red-500/40 bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-500/20 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="btn-cart-line-save-qty"
                      disabled={!isEditQtyValid || !isEditPriceValid}
                      onClick={() => {
                        if (isEditQtyValid && isEditPriceValid) {
                          handleUpdateCartLine(
                            editingCartLine.lineId,
                            parsedEditQty,
                            parsedEditPrice,
                          );
                        }
                      }}
                      className="flex-1 min-h-[42px] rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      Guardar cambios
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {isPaymentModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sale-payment-modal-title"
          data-testid="modal-sale-payment-method"
          onClick={() => setIsPaymentModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0D1526] p-5 shadow-2xl gap-4"
          >
            <div className="shrink-0 flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0 space-y-0.5">
                <h3
                  id="sale-payment-modal-title"
                  className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug"
                >
                  Método de pago
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Selecciona cómo cancela el cliente esta venta
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setIsPaymentModalOpen(false)}
                className="shrink-0 rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="overflow-y-auto overscroll-contain space-y-2.5 pr-0.5">
              {ALL_PAYMENT_METHODS.map((pm) => {
                const isSelected = paymentMethod === pm;
                const isCreditMixedDisabled =
                  pm === 'Pago Mixto' && paymentStatus === 'Pendiente';
                const meta = SALE_PAYMENT_METHOD_META[pm];
                return (
                  <button
                    key={pm}
                    type="button"
                    disabled={isCreditMixedDisabled}
                    data-testid={`btn-select-sale-payment-${meta.badge.toLowerCase()}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (isCreditMixedDisabled) return;
                      setPaymentMethod(pm);
                      setPaymentMethodSelected(true);
                      setFeedback(null);
                      setIsPaymentModalOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-all ${
                      isCreditMixedDisabled
                        ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#080E1C]/60 opacity-50 cursor-not-allowed'
                        : isSelected
                          ? 'border-blue-500 bg-blue-50 dark:bg-blue-600/15 ring-1 ring-blue-500/40'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#080E1C] hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-9 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0B1222] flex flex-col items-center justify-between shrink-0">
                        <div
                          aria-hidden="true"
                          className={`w-full h-2 border-b border-slate-200 dark:border-slate-700/80 shrink-0 ${meta.stripClass}`}
                        />
                        <div className="flex-1 flex items-center justify-center">
                          {renderSalePaymentMethodIcon(pm)}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {pm}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {isCreditMixedDisabled
                            ? 'Disponible únicamente para ventas de Contado'
                            : meta.subtitle}
                        </p>
                      </div>
                    </div>

                    {isSelected ? (
                      <CheckCircle2
                        className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 rounded-full border border-slate-300 dark:border-slate-600"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
