import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Receipt,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {
  AppState,
  BrandIdentityConfig,
  InventoryItem,
  ReturnExchangeRecord,
  ReturnExchangeType,
  SaleRecord,
  SinglePaymentMethod,
} from '../types/erp';
import type { ERPUser } from '../utils/auth';
import type { ProcessReturnExchangeInput } from '../utils/finance';
import {
  compareJerseySizes,
  doesSaleMatchSearchQuery,
  formatUSD,
  formatUSDT,
  formatVES,
  normalizeVersionDisplay,
  round2,
} from '../utils/finance';
import {
  buildReturnOrExchangeVoucher,
  type VoucherReceiptData,
} from '../utils/voucherBuilders';
import { VoucherReceiptModal } from './VoucherReceiptModal';
import { TransactionConfirmModal } from './TransactionConfirmModal';
import {
  formatConfirmUsdt,
  type TransactionConfirmRequest,
} from '../utils/transactionConfirm';

interface ReturnsViewProps {
  state: AppState;
  currentUser?: ERPUser | null;
  brandIdentity?: BrandIdentityConfig;
  preselectedSaleId?: string | null;
  onConsumePreselectedSale?: () => void;
  onProcessReturnOrExchange: (
    input: ProcessReturnExchangeInput,
  ) =>
    | Promise<{
        ok: boolean;
        error?: string;
        createdReturn?: ReturnExchangeRecord;
      }>
    | {
        ok: boolean;
        error?: string;
        createdReturn?: ReturnExchangeRecord;
      };
}

const SINGLE_PAYMENT_METHODS: SinglePaymentMethod[] = [
  'Efectivo ($)',
  'Binance USDT',
  'Zelle',
  'Pago Móvil / Bs',
];

const PAYMENT_METHOD_META: Record<
  SinglePaymentMethod,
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
};

function renderPaymentMethodIcon(method: SinglePaymentMethod) {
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

function createReturnOpId(): string {
  return `ret-op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatSaleDisplayDate(sale: SaleRecord): string {
  const raw = sale.saleDate?.trim();
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-');
    return `${d}/${m}/${y}`;
  }
  return new Date(sale.createdAt).toLocaleDateString('es-VE', {
    dateStyle: 'short',
  });
}

interface ReturnedInvoiceLineItem {
  skuId: string;
  modelLabel: string;
  version: InventoryItem['version'];
  size: InventoryItem['size'];
  soldQuantity: number;
  alreadyReturnedQuantity: number;
  returnableQuantity: number;
  billedUnitPrice: number;
  inCatalog: boolean;
}

interface ReturnedInvoiceGroup {
  groupKey: string;
  model: string;
  version: string;
  sizeItems: ReturnedInvoiceLineItem[];
}

interface ReplacementModelGroup {
  groupKey: string;
  model: string;
  version: string;
  sizeItems: InventoryItem[];
}

interface SelectedReturnedEntry {
  skuId: string;
  modelLabel: string;
  version: InventoryItem['version'];
  size: InventoryItem['size'];
  quantity: number;
  returnableQuantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface SelectedReplacementEntry {
  skuId: string;
  modelLabel: string;
  version: InventoryItem['version'];
  size: InventoryItem['size'];
  quantity: number;
  availableStock: number;
  unitPrice: number;
  lineTotal: number;
}

export function ReturnsView({
  state,
  currentUser,
  brandIdentity,
  preselectedSaleId,
  onConsumePreselectedSale,
  onProcessReturnOrExchange,
}: ReturnsViewProps) {
  const [operationType, setOperationType] =
    useState<ReturnExchangeType>('Cambio');
  const [saleSearchQuery, setSaleSearchQuery] = useState<string>('');
  const [showRecentInvoices, setShowRecentInvoices] = useState<boolean>(false);
  const [selectedSaleId, setSelectedSaleId] = useState<string>('');

  const [returnedQtyBySku, setReturnedQtyBySku] = useState<
    Record<string, string>
  >({});
  const [editingReturnedSkuId, setEditingReturnedSkuId] = useState<
    string | null
  >(null);
  const inlineReturnedQtyInputRef = useRef<HTMLInputElement | null>(null);
  const [returnedPriceOverrideBySku, setReturnedPriceOverrideBySku] =
    useState<Record<string, string>>({});
  const [showReturnedPriceOverrides, setShowReturnedPriceOverrides] =
    useState<boolean>(false);

  const [replacementSearchQuery, setReplacementSearchQuery] =
    useState<string>('');
  const [replacementQtyBySku, setReplacementQtyBySku] = useState<
    Record<string, string>
  >({});
  const [editingReplacementSkuId, setEditingReplacementSkuId] = useState<
    string | null
  >(null);
  const inlineReplacementQtyInputRef = useRef<HTMLInputElement | null>(null);
  const [replacementPriceOverrideBySku, setReplacementPriceOverrideBySku] =
    useState<Record<string, string>>({});
  const [showReplacementPriceOverrides, setShowReplacementPriceOverrides] =
    useState<boolean>(false);

  const [paymentMethod, setPaymentMethod] =
    useState<SinglePaymentMethod>('Efectivo ($)');
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [reason, setReason] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [confirmReturnRequest, setConfirmReturnRequest] =
    useState<TransactionConfirmRequest | null>(null);
  const [draftOpId, setDraftOpId] = useState<string>(() => createReturnOpId());
  const [activeVoucher, setActiveVoucher] =
    useState<VoucherReceiptData | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const operatorName = currentUser?.name?.trim() || 'Jesús César';

  const allCatalogSkus = useMemo(
    () =>
      [...state.inventory].sort(
        (a, b) =>
          a.model.localeCompare(b.model) ||
          a.version.localeCompare(b.version) ||
          compareJerseySizes(a.size, b.size),
      ),
    [state.inventory],
  );

  const availableReplacementSkus = useMemo(
    () => allCatalogSkus.filter((i) => i.stock > 0),
    [allCatalogSkus],
  );

  const sortedSales = useMemo(
    () =>
      [...state.sales]
        .filter((s) => !s.voided)
        .sort((a, b) => {
          const da = a.saleDate || a.createdAt.slice(0, 10);
          const db = b.saleDate || b.createdAt.slice(0, 10);
          return db.localeCompare(da) || b.createdAt.localeCompare(a.createdAt);
        }),
    [state.sales],
  );

  const matchingSales = useMemo(() => {
    const q = saleSearchQuery.trim();
    if (!q) return sortedSales.slice(0, 10);
    return sortedSales
      .filter((s) => doesSaleMatchSearchQuery(s, q))
      .slice(0, 12);
  }, [saleSearchQuery, sortedSales]);

  const selectedSale = useMemo(
    () => state.sales.find((s) => s.id === selectedSaleId) ?? null,
    [selectedSaleId, state.sales],
  );

  const priorReturnedBySku = useMemo(() => {
    const map = new Map<string, number>();
    if (!selectedSale) return map;
    for (const r of state.returns ?? []) {
      const matchesSale =
        (r.saleId && r.saleId === selectedSale.id) ||
        (!r.saleId &&
          Boolean(selectedSale.invoiceNumber) &&
          r.invoiceNumber === selectedSale.invoiceNumber);
      if (!matchesSale) continue;
      map.set(
        r.returnedSkuId,
        (map.get(r.returnedSkuId) ?? 0) +
          Math.max(0, Math.floor(r.returnedQuantity || 0)),
      );
    }
    return map;
  }, [selectedSale, state.returns]);

  const invoiceBilledItems = useMemo((): ReturnedInvoiceLineItem[] => {
    if (!selectedSale) return [];
    const rawLines =
      selectedSale.items && selectedSale.items.length > 0
        ? selectedSale.items.map((line) => ({
            skuId: line.skuId,
            modelLabel: line.modelLabel,
            version: line.version,
            size: line.size,
            quantity: Math.max(1, Math.floor(line.quantity || 1)),
            unitPrice: round2(
              line.unitPrice > 0
                ? line.unitPrice
                : line.subtotal / Math.max(1, line.quantity),
            ),
          }))
        : [
            {
              skuId: selectedSale.skuId,
              modelLabel: selectedSale.modelLabel,
              version: selectedSale.version,
              size: selectedSale.size,
              quantity: Math.max(1, Math.floor(selectedSale.quantity || 1)),
              unitPrice: round2(
                selectedSale.finalPrice / Math.max(1, selectedSale.quantity),
              ),
            },
          ];

    const mergedBySku = new Map<
      string,
      {
        skuId: string;
        modelLabel: string;
        version: InventoryItem['version'];
        size: InventoryItem['size'];
        soldQuantity: number;
        totalBilled: number;
      }
    >();

    for (const line of rawLines) {
      const prev = mergedBySku.get(line.skuId);
      if (prev) {
        prev.soldQuantity += line.quantity;
        prev.totalBilled = round2(
          prev.totalBilled + line.quantity * line.unitPrice,
        );
      } else {
        mergedBySku.set(line.skuId, {
          skuId: line.skuId,
          modelLabel: line.modelLabel,
          version: line.version,
          size: line.size,
          soldQuantity: line.quantity,
          totalBilled: round2(line.quantity * line.unitPrice),
        });
      }
    }

    return Array.from(mergedBySku.values()).map((entry) => {
      const alreadyReturnedQuantity = priorReturnedBySku.get(entry.skuId) ?? 0;
      const inCatalog = allCatalogSkus.some((i) => i.id === entry.skuId);
      const returnableQuantity = inCatalog
        ? Math.max(0, entry.soldQuantity - alreadyReturnedQuantity)
        : 0;
      return {
        skuId: entry.skuId,
        modelLabel: entry.modelLabel,
        version: entry.version,
        size: entry.size,
        soldQuantity: entry.soldQuantity,
        alreadyReturnedQuantity,
        returnableQuantity,
        billedUnitPrice: round2(
          entry.totalBilled / Math.max(1, entry.soldQuantity),
        ),
        inCatalog,
      };
    });
  }, [selectedSale, priorReturnedBySku, allCatalogSkus]);

  const groupedReturnedCards = useMemo((): ReturnedInvoiceGroup[] => {
    const groupsMap = new Map<string, ReturnedInvoiceGroup>();
    for (const line of invoiceBilledItems) {
      const ver = normalizeVersionDisplay(line.version);
      const groupKey = `${line.modelLabel.trim().toLowerCase()}::${ver}`;
      let group = groupsMap.get(groupKey);
      if (!group) {
        group = {
          groupKey,
          model: line.modelLabel.trim(),
          version: ver,
          sizeItems: [],
        };
        groupsMap.set(groupKey, group);
      }
      group.sizeItems.push(line);
    }
    return Array.from(groupsMap.values()).map((g) => ({
      ...g,
      sizeItems: g.sizeItems.sort((a, b) =>
        compareJerseySizes(a.size, b.size),
      ),
    }));
  }, [invoiceBilledItems]);

  const invoiceLineBySku = useMemo(() => {
    const map = new Map<string, ReturnedInvoiceLineItem>();
    for (const line of invoiceBilledItems) {
      map.set(line.skuId, line);
    }
    return map;
  }, [invoiceBilledItems]);

  const selectedReturnedEntries = useMemo((): SelectedReturnedEntry[] => {
    const list: SelectedReturnedEntry[] = [];
    for (const line of invoiceBilledItems) {
      const rawQty = Math.floor(Number(returnedQtyBySku[line.skuId]) || 0);
      if (rawQty <= 0 || line.returnableQuantity <= 0) continue;
      const qty = Math.min(rawQty, line.returnableQuantity);
      const overrideRaw = returnedPriceOverrideBySku[line.skuId];
      const parsedOverride =
        overrideRaw !== undefined && overrideRaw.trim() !== ''
          ? round2(Number(overrideRaw))
          : NaN;
      const unitPrice =
        Number.isFinite(parsedOverride) && parsedOverride > 0
          ? parsedOverride
          : line.billedUnitPrice;
      list.push({
        skuId: line.skuId,
        modelLabel: line.modelLabel,
        version: line.version,
        size: line.size,
        quantity: qty,
        returnableQuantity: line.returnableQuantity,
        unitPrice,
        lineTotal: round2(qty * unitPrice),
      });
    }
    return list;
  }, [invoiceBilledItems, returnedQtyBySku, returnedPriceOverrideBySku]);

  const totalReturnedUnits = useMemo(
    () => selectedReturnedEntries.reduce((sum, e) => sum + e.quantity, 0),
    [selectedReturnedEntries],
  );

  const returnedTotal = useMemo(
    () =>
      round2(
        selectedReturnedEntries.reduce((sum, e) => sum + e.lineTotal, 0),
      ),
    [selectedReturnedEntries],
  );

  const filteredReplacementSkus = useMemo(() => {
    const q = replacementSearchQuery.trim().toLowerCase();
    if (!q) return availableReplacementSkus;
    return availableReplacementSkus.filter((item) => {
      const ver = normalizeVersionDisplay(item.version).toLowerCase();
      return (
        item.model.toLowerCase().includes(q) ||
        ver.includes(q) ||
        item.size.toLowerCase().includes(q) ||
        (item.team ?? '').toLowerCase().includes(q)
      );
    });
  }, [availableReplacementSkus, replacementSearchQuery]);

  const groupedReplacementCards = useMemo((): ReplacementModelGroup[] => {
    const groupsMap = new Map<string, ReplacementModelGroup>();
    for (const item of filteredReplacementSkus) {
      const ver = normalizeVersionDisplay(item.version);
      const groupKey = `${item.model.trim().toLowerCase()}::${ver}`;
      let group = groupsMap.get(groupKey);
      if (!group) {
        group = {
          groupKey,
          model: item.model.trim(),
          version: ver,
          sizeItems: [],
        };
        groupsMap.set(groupKey, group);
      }
      group.sizeItems.push(item);
    }
    return Array.from(groupsMap.values()).map((g) => ({
      ...g,
      sizeItems: g.sizeItems.sort((a, b) =>
        compareJerseySizes(a.size, b.size),
      ),
    }));
  }, [filteredReplacementSkus]);

  const selectedReplacementEntries = useMemo((): SelectedReplacementEntry[] => {
    if (operationType !== 'Cambio') return [];
    const list: SelectedReplacementEntry[] = [];
    for (const item of availableReplacementSkus) {
      const rawQty = Math.floor(Number(replacementQtyBySku[item.id]) || 0);
      if (rawQty <= 0 || item.stock <= 0) continue;
      const qty = Math.min(rawQty, item.stock);
      const overrideRaw = replacementPriceOverrideBySku[item.id];
      const parsedOverride =
        overrideRaw !== undefined && overrideRaw.trim() !== ''
          ? round2(Number(overrideRaw))
          : NaN;
      const unitPrice =
        Number.isFinite(parsedOverride) && parsedOverride > 0
          ? parsedOverride
          : round2(item.salePrice);
      list.push({
        skuId: item.id,
        modelLabel: item.model,
        version: item.version,
        size: item.size,
        quantity: qty,
        availableStock: item.stock,
        unitPrice,
        lineTotal: round2(qty * unitPrice),
      });
    }
    return list;
  }, [
    operationType,
    availableReplacementSkus,
    replacementQtyBySku,
    replacementPriceOverrideBySku,
  ]);

  const totalReplacementUnits = useMemo(
    () => selectedReplacementEntries.reduce((sum, e) => sum + e.quantity, 0),
    [selectedReplacementEntries],
  );

  const replacementTotal = useMemo(
    () =>
      operationType === 'Cambio'
        ? round2(
            selectedReplacementEntries.reduce((sum, e) => sum + e.lineTotal, 0),
          )
        : 0,
    [operationType, selectedReplacementEntries],
  );

  const differenceUsd = round2(replacementTotal - returnedTotal);

  useEffect(() => {
    if (!editingReturnedSkuId) return;
    const timer = window.setTimeout(() => {
      const el = inlineReturnedQtyInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingReturnedSkuId]);

  useEffect(() => {
    if (!editingReplacementSkuId) return;
    const timer = window.setTimeout(() => {
      const el = inlineReplacementQtyInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editingReplacementSkuId]);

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

  const handleSelectSale = (saleId: string) => {
    setSelectedSaleId(saleId);
    setReturnedQtyBySku({});
    setEditingReturnedSkuId(null);
    setReturnedPriceOverrideBySku({});
    setShowReturnedPriceOverrides(false);
    setShowRecentInvoices(false);
    setSaleSearchQuery('');
    setFeedback(null);
    if (!saleId) {
      setCustomerName('');
      return;
    }
    const sale = state.sales.find((s) => s.id === saleId);
    if (!sale) return;
    setCustomerName(sale.customerName || '');
  };

  useEffect(() => {
    if (!preselectedSaleId) return;
    const targetSale = state.sales.find((s) => s.id === preselectedSaleId);
    if (
      targetSale &&
      !targetSale.voided &&
      targetSale.returnStatus !== 'Total'
    ) {
      setSelectedSaleId(targetSale.id);
      setReturnedQtyBySku({});
      setEditingReturnedSkuId(null);
      setReturnedPriceOverrideBySku({});
      setShowReturnedPriceOverrides(false);
      setShowRecentInvoices(false);
      setSaleSearchQuery('');
      setFeedback(null);
      setCustomerName(targetSale.customerName || '');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    onConsumePreselectedSale?.();
  }, [preselectedSaleId, state.sales, onConsumePreselectedSale]);

  const handleToggleReturnedSize = (skuId: string, maxReturnableQty: number) => {
    if (maxReturnableQty <= 0) return;
    setFeedback(null);
    const hasEntry = Object.prototype.hasOwnProperty.call(
      returnedQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(returnedQtyBySku[skuId]) || 0)
      : 0;
    const isCurrentlyActive =
      hasEntry && (parsedExisting > 0 || editingReturnedSkuId === skuId);

    if (isCurrentlyActive) {
      setReturnedQtyBySku((prev) => {
        const next = { ...prev };
        delete next[skuId];
        return next;
      });
      setEditingReturnedSkuId((prev) => (prev === skuId ? null : prev));
      return;
    }

    setReturnedQtyBySku((prev) => ({
      ...prev,
      [skuId]: '1',
    }));
    setEditingReturnedSkuId(null);
  };

  const handleReturnedQtyControlTap = (
    skuId: string,
    maxReturnableQty: number,
  ) => {
    if (maxReturnableQty <= 0) return;
    setFeedback(null);
    const hasEntry = Object.prototype.hasOwnProperty.call(
      returnedQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(returnedQtyBySku[skuId]) || 0)
      : 0;

    if (!hasEntry || parsedExisting <= 0) {
      setReturnedQtyBySku((prev) => ({
        ...prev,
        [skuId]: '1',
      }));
      setEditingReturnedSkuId(null);
      return;
    }

    setEditingReturnedSkuId(skuId);
  };

  const handleToggleReplacementSize = (skuId: string, availableStock: number) => {
    if (availableStock <= 0) return;
    setFeedback(null);
    const hasEntry = Object.prototype.hasOwnProperty.call(
      replacementQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(replacementQtyBySku[skuId]) || 0)
      : 0;
    const isCurrentlyActive =
      hasEntry && (parsedExisting > 0 || editingReplacementSkuId === skuId);

    if (isCurrentlyActive) {
      setReplacementQtyBySku((prev) => {
        const next = { ...prev };
        delete next[skuId];
        return next;
      });
      setEditingReplacementSkuId((prev) => (prev === skuId ? null : prev));
      return;
    }

    setReplacementQtyBySku((prev) => ({
      ...prev,
      [skuId]: '1',
    }));
    setEditingReplacementSkuId(null);
  };

  const handleReplacementQtyControlTap = (
    skuId: string,
    availableStock: number,
  ) => {
    if (availableStock <= 0) return;
    setFeedback(null);
    const hasEntry = Object.prototype.hasOwnProperty.call(
      replacementQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(replacementQtyBySku[skuId]) || 0)
      : 0;

    if (!hasEntry || parsedExisting <= 0) {
      setReplacementQtyBySku((prev) => ({
        ...prev,
        [skuId]: '1',
      }));
      setEditingReplacementSkuId(null);
      return;
    }

    setEditingReplacementSkuId(skuId);
  };

  const isReturnedSelectionValid =
    Boolean(selectedSale) &&
    selectedReturnedEntries.length > 0 &&
    totalReturnedUnits >= 1 &&
    selectedReturnedEntries.every(
      (e) =>
        e.quantity >= 1 &&
        e.quantity <= e.returnableQuantity &&
        e.unitPrice > 0,
    );

  const isReplacementSelectionValid =
    operationType === 'Devolución' ||
    (selectedReplacementEntries.length > 0 &&
      totalReplacementUnits >= 1 &&
      selectedReplacementEntries.every(
        (e) =>
          e.quantity >= 1 && e.quantity <= e.availableStock && e.unitPrice > 0,
      ));

  const isConfirmEnabled =
    !isSubmitting && isReturnedSelectionValid && isReplacementSelectionValid;

  const buildPlannedOperations = (): Array<{
    input: ProcessReturnExchangeInput;
    expectedDiff: number;
  }> => {
    const cleanCustomer = customerName.trim() || undefined;
    const cleanReason = reason.trim() || undefined;

    if (operationType === 'Devolución') {
      return selectedReturnedEntries.map((ret, idx) => ({
        input: {
          type: 'Devolución',
          saleId: selectedSale?.id,
          invoiceNumber: selectedSale?.invoiceNumber,
          returnedSkuId: ret.skuId,
          returnedQuantity: ret.quantity,
          returnedUnitPrice: ret.unitPrice,
          paymentMethod,
          reason: cleanReason,
          customerName: cleanCustomer,
          clientOperationId: `${draftOpId}-ret-${idx}`,
        },
        expectedDiff: round2(-ret.lineTotal),
      }));
    }

    if (
      selectedReturnedEntries.length === 1 &&
      selectedReplacementEntries.length === 1
    ) {
      const ret = selectedReturnedEntries[0];
      const rep = selectedReplacementEntries[0];
      return [
        {
          input: {
            type: 'Cambio',
            saleId: selectedSale?.id,
            invoiceNumber: selectedSale?.invoiceNumber,
            returnedSkuId: ret.skuId,
            returnedQuantity: ret.quantity,
            returnedUnitPrice: ret.unitPrice,
            replacementSkuId: rep.skuId,
            replacementQuantity: rep.quantity,
            replacementUnitPrice: rep.unitPrice,
            paymentMethod,
            reason: cleanReason,
            customerName: cleanCustomer,
            clientOperationId: draftOpId,
          },
          expectedDiff: round2(rep.lineTotal - ret.lineTotal),
        },
      ];
    }

    // Descomposición exacta FIFO para múltiples prendas devueltas y/o reemplazos:
    // Cada llamada a processReturnOrExchange admite 1 SKU devuelto (>=1 ud) y hasta 1 SKU reemplazo.
    const retPool: Array<{ skuId: string; unitPrice: number }> = [];
    for (const ret of selectedReturnedEntries) {
      for (let i = 0; i < ret.quantity; i += 1) {
        retPool.push({ skuId: ret.skuId, unitPrice: ret.unitPrice });
      }
    }

    const exchangeSteps: Array<{
      returnedSkuId: string;
      returnedQuantity: number;
      returnedUnitPrice: number;
      replacementSkuId: string;
      replacementQuantity: number;
      replacementUnitPrice: number;
    }> = [];

    for (let j = 0; j < selectedReplacementEntries.length; j += 1) {
      const rep = selectedReplacementEntries[j];
      const pairedRet = retPool[j];
      exchangeSteps.push({
        returnedSkuId: pairedRet.skuId,
        returnedQuantity: 1,
        returnedUnitPrice: pairedRet.unitPrice,
        replacementSkuId: rep.skuId,
        replacementQuantity: rep.quantity,
        replacementUnitPrice: rep.unitPrice,
      });
    }

    const extraReturnsBySku = new Map<
      string,
      { skuId: string; unitPrice: number; quantity: number }
    >();

    for (let k = selectedReplacementEntries.length; k < retPool.length; k += 1) {
      const extraRet = retPool[k];
      const matchingExchange = exchangeSteps.find(
        (step) =>
          step.returnedSkuId === extraRet.skuId &&
          Math.abs(step.returnedUnitPrice - extraRet.unitPrice) < 0.005,
      );
      if (matchingExchange) {
        matchingExchange.returnedQuantity += 1;
      } else {
        const key = `${extraRet.skuId}::${extraRet.unitPrice.toFixed(2)}`;
        const prev = extraReturnsBySku.get(key);
        if (prev) {
          prev.quantity += 1;
        } else {
          extraReturnsBySku.set(key, {
            skuId: extraRet.skuId,
            unitPrice: extraRet.unitPrice,
            quantity: 1,
          });
        }
      }
    }

    const planned: Array<{
      input: ProcessReturnExchangeInput;
      expectedDiff: number;
    }> = [];

    exchangeSteps.forEach((step, idx) => {
      planned.push({
        input: {
          type: 'Cambio',
          saleId: selectedSale?.id,
          invoiceNumber: selectedSale?.invoiceNumber,
          returnedSkuId: step.returnedSkuId,
          returnedQuantity: step.returnedQuantity,
          returnedUnitPrice: step.returnedUnitPrice,
          replacementSkuId: step.replacementSkuId,
          replacementQuantity: step.replacementQuantity,
          replacementUnitPrice: step.replacementUnitPrice,
          paymentMethod,
          reason: cleanReason,
          customerName: cleanCustomer,
          clientOperationId: `${draftOpId}-ex-${idx}`,
        },
        expectedDiff: round2(
          step.replacementQuantity * step.replacementUnitPrice -
            step.returnedQuantity * step.returnedUnitPrice,
        ),
      });
    });

    let extraIdx = 0;
    for (const extra of extraReturnsBySku.values()) {
      planned.push({
        input: {
          type: 'Devolución',
          saleId: selectedSale?.id,
          invoiceNumber: selectedSale?.invoiceNumber,
          returnedSkuId: extra.skuId,
          returnedQuantity: extra.quantity,
          returnedUnitPrice: extra.unitPrice,
          paymentMethod,
          reason: cleanReason,
          customerName: cleanCustomer,
          clientOperationId: `${draftOpId}-rem-${extraIdx}`,
        },
        expectedDiff: round2(-(extra.quantity * extra.unitPrice)),
      });
      extraIdx += 1;
    }

    // Ejecutar primero operaciones con ingreso/saldo positivo para proteger liquidez en caja
    return planned.sort((a, b) => b.expectedDiff - a.expectedDiff);
  };

  const handleRequestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFeedback(null);

    if (!selectedSale) {
      setFeedback({
        type: 'error',
        text: 'Selecciona una factura arriba para indicar las prendas a devolver o cambiar.',
      });
      return;
    }

    if (!isReturnedSelectionValid) {
      setFeedback({
        type: 'error',
        text: 'Selecciona al menos 1 prenda devuelta con cantidad disponible en la factura y precio válido.',
      });
      return;
    }

    if (operationType === 'Cambio') {
      if (!isReplacementSelectionValid) {
        setFeedback({
          type: 'error',
          text: 'Selecciona al menos 1 prenda de reemplazo con stock disponible.',
        });
        return;
      }
      if (totalReturnedUnits < selectedReplacementEntries.length) {
        setFeedback({
          type: 'error',
          text: `Para entregar ${selectedReplacementEntries.length} modelos/tallas distintos de reemplazo en una sola operación, selecciona al menos ${selectedReplacementEntries.length} unidades devueltas (tienes ${totalReturnedUnits}) o registra el adicional como venta nueva.`,
        });
        return;
      }
    }

    if (differenceUsd < 0) {
      const totalRefund = round2(Math.abs(differenceUsd));
      const linkedRec = (state.receivables ?? []).find(
        (r) => r.saleId === selectedSale.id,
      );
      const debtOffset = linkedRec
        ? round2(Math.min(linkedRec.amount, totalRefund))
        : 0;
      const netCashNeeded = round2(totalRefund - debtOffset);
      if (netCashNeeded > state.cashOnHand + 0.005) {
        setFeedback({
          type: 'error',
          text: `Efectivo físico insuficiente en caja (${formatUSD(state.cashOnHand)}) para reembolsar ${formatUSD(netCashNeeded)} al cliente.`,
        });
        return;
      }
    }

    const returnedSummary = selectedReturnedEntries
      .map((e) => `${e.quantity}× ${e.modelLabel} (${e.size})`)
      .join(', ');
    const invoicePrefix = selectedSale.invoiceNumber
      ? `${selectedSale.invoiceNumber} · `
      : '';
    const cleanCustomer =
      customerName.trim() || selectedSale.customerName || 'Cliente Mostrador';

    if (operationType === 'Cambio') {
      const replacementSummary = selectedReplacementEntries
        .map((e) => `${e.quantity}× ${e.modelLabel} (${e.size})`)
        .join(', ');
      const diffNote =
        differenceUsd > 0
          ? 'Diferencia a cobrar'
          : differenceUsd < 0
            ? 'Diferencia a reembolsar'
            : 'Cambio parejo ($0.00)';
      setConfirmReturnRequest({
        title: '¿Confirmar Cambio?',
        detail: `ENTRA: ${returnedSummary} → SALE: ${replacementSummary}`,
        subDetail: `${invoicePrefix}${cleanCustomer} · ${diffNote} · ${paymentMethod}`,
        amountLabel:
          differenceUsd > 0
            ? formatConfirmUsdt(differenceUsd, 'plus')
            : differenceUsd < 0
              ? formatConfirmUsdt(Math.abs(differenceUsd), 'minus')
              : '$0.00 USDT',
        tone: 'sky',
        confirmLabel: 'Confirmar Cambio',
      });
    } else {
      setConfirmReturnRequest({
        title: '¿Confirmar Devolución?',
        detail: `${invoicePrefix}${returnedSummary}`,
        subDetail: `Cliente: ${cleanCustomer} · Reembolso vía ${paymentMethod}`,
        amountLabel: formatConfirmUsdt(Math.abs(differenceUsd), 'minus'),
        tone: 'amber',
        confirmLabel: 'Confirmar Devolución',
      });
    }
  };

  const executeConfirmedReturn = async () => {
    if (isSubmitting || !selectedSale || !isReturnedSelectionValid) return;
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const plannedOps = buildPlannedOperations();
      const createdRecords: ReturnExchangeRecord[] = [];

      for (const op of plannedOps) {
        const res = await Promise.resolve(onProcessReturnOrExchange(op.input));
        if (!res.ok) {
          setFeedback({
            type: 'error',
            text: res.error ?? 'No se pudo procesar la operación.',
          });
          return;
        }
        if (res.createdReturn) {
          createdRecords.push(res.createdReturn);
        }
      }

      const returnedMultiLabel =
        selectedReturnedEntries.length === 1
          ? selectedReturnedEntries[0].modelLabel
          : selectedReturnedEntries
              .map((e) => `${e.quantity}× ${e.modelLabel} (${e.size})`)
              .join(' + ');
      const returnedMultiSize =
        selectedReturnedEntries.length === 1
          ? selectedReturnedEntries[0].size
          : `${selectedReturnedEntries.length} tallas`;

      const replacementMultiLabel =
        selectedReplacementEntries.length === 1
          ? selectedReplacementEntries[0].modelLabel
          : selectedReplacementEntries
              .map((e) => `${e.quantity}× ${e.modelLabel} (${e.size})`)
              .join(' + ');
      const replacementMultiSize =
        selectedReplacementEntries.length === 1
          ? selectedReplacementEntries[0].size
          : `${selectedReplacementEntries.length} tallas`;

      const combinedVoucherRecord: ReturnExchangeRecord =
        plannedOps.length === 1 && createdRecords[0]
          ? createdRecords[0]
          : {
              id: createdRecords[0]?.id ?? draftOpId,
              type: operationType,
              saleId: selectedSale.id,
              invoiceNumber: selectedSale.invoiceNumber,
              returnedSkuId: selectedReturnedEntries[0].skuId,
              returnedModelLabel: returnedMultiLabel,
              returnedVersion: selectedReturnedEntries[0].version,
              returnedSize: returnedMultiSize,
              returnedQuantity: totalReturnedUnits,
              returnedUnitPrice: round2(
                returnedTotal / Math.max(1, totalReturnedUnits),
              ),
              returnedTotal,
              ...(operationType === 'Cambio' &&
              selectedReplacementEntries.length > 0
                ? {
                    replacementSkuId: selectedReplacementEntries[0].skuId,
                    replacementModelLabel: replacementMultiLabel,
                    replacementVersion: selectedReplacementEntries[0].version,
                    replacementSize: replacementMultiSize,
                    replacementQuantity: totalReplacementUnits,
                    replacementUnitPrice: round2(
                      replacementTotal / Math.max(1, totalReplacementUnits),
                    ),
                    replacementTotal,
                  }
                : {}),
              differenceUsd,
              paymentMethod,
              reason:
                reason.trim() ||
                (operationType === 'Cambio'
                  ? 'Cambio de talla o modelo'
                  : 'Devolución de mercancía'),
              customerName:
                customerName.trim() ||
                selectedSale.customerName ||
                'Cliente Mostrador',
              clientOperationId: draftOpId,
              createdAt:
                createdRecords[0]?.createdAt ?? new Date().toISOString(),
            };

      setActiveVoucher(
        buildReturnOrExchangeVoucher(combinedVoucherRecord, {
          operatorName,
          bcvRate: state.exchangeRates.bcv,
        }),
      );

      setReason('');
      setSelectedSaleId('');
      setSaleSearchQuery('');
      setShowRecentInvoices(false);
      setCustomerName('');
      setReturnedQtyBySku({});
      setEditingReturnedSkuId(null);
      setReturnedPriceOverrideBySku({});
      setShowReturnedPriceOverrides(false);
      setReplacementQtyBySku({});
      setEditingReplacementSkuId(null);
      setReplacementPriceOverrideBySku({});
      setShowReplacementPriceOverrides(false);
      setReplacementSearchQuery('');
      setDraftOpId(createReturnOpId());
      setFeedback({
        type: 'success',
        text:
          operationType === 'Cambio'
            ? differenceUsd > 0
              ? `Cambio procesado (${totalReturnedUnits} entra / ${totalReplacementUnits} sale). Cliente pagó diferencia de +${formatUSD(differenceUsd)} a caja y el stock FIFO fue actualizado.`
              : differenceUsd < 0
                ? `Cambio procesado (${totalReturnedUnits} entra / ${totalReplacementUnits} sale). Se reembolsó ${formatUSD(Math.abs(differenceUsd))} y el stock FIFO fue actualizado.`
                : `Cambio parejo ($0.00) procesado (${totalReturnedUnits} entra / ${totalReplacementUnits} sale) e inventario FIFO actualizado.`
            : `Devolución registrada (${totalReturnedUnits} ud${totalReturnedUnits === 1 ? '' : 's'}). Stock restaurado al inventario FIFO y reembolso de ${formatUSD(Math.abs(differenceUsd))} aplicado.`,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const returnsHistory = state.returns ?? [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Devoluciones y Cambios
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Busca cualquier venta original por factura, franela, talla, monto o cliente, restaura prendas al stock FIFO y calcula diferencias automáticamente.
        </p>
      </div>

      <section
        aria-labelledby="returns-form-heading"
        className="rounded-xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 space-y-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2
            id="returns-form-heading"
            className="font-display text-lg font-semibold text-white"
          >
            Registrar Operación
          </h2>

          <div
            role="group"
            aria-label="Tipo de operación"
            className="grid grid-cols-2 sm:inline-flex rounded-lg border border-slate-700 bg-[#080E1C] p-1 gap-1"
          >
            <button
              type="button"
              data-testid="btn-mode-cambio"
              onClick={() => {
                setOperationType('Cambio');
                setFeedback(null);
              }}
              aria-pressed={operationType === 'Cambio'}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                operationType === 'Cambio'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Cambio de Prenda
            </button>
            <button
              type="button"
              data-testid="btn-mode-devolucion"
              onClick={() => {
                setOperationType('Devolución');
                setFeedback(null);
              }}
              aria-pressed={operationType === 'Devolución'}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                operationType === 'Devolución'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Devolución / Reembolso
            </button>
          </div>
        </div>

        {allCatalogSkus.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-5 text-sm text-slate-300">
            No hay modelos registrados en inventario todavía. Registra una compra para habilitar devoluciones y cambios.
          </div>
        ) : (
          <form onSubmit={handleRequestSubmit} className="space-y-5">
            {/* Buscador inteligente + lista desplegable ocultable de facturas */}
            <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="returns-sale-search"
                  className="text-xs font-semibold text-slate-200"
                >
                  Buscar Venta Original (factura, franela, talla, monto, cliente o fecha)
                </label>
                {selectedSale && (
                  <button
                    type="button"
                    data-testid="btn-clear-selected-sale"
                    onClick={() => handleSelectSale('')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Desvincular factura {selectedSale.invoiceNumber}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="relative sm:col-span-7">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="returns-sale-search"
                    data-testid="returns-sale-search"
                    type="search"
                    value={saleSearchQuery}
                    onChange={(e) => setSaleSearchQuery(e.target.value)}
                    placeholder="Ej. #0001, Real Madrid, talla L, 30, Carlos..."
                    className="w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] pl-9 pr-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>

                <div className="sm:col-span-5">
                  <input
                    id="return-customer-name"
                    type="text"
                    aria-label="Nombre del Cliente"
                    placeholder="Cliente (opcional)"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              {sortedSales.length > 0 && (
                <>
                  <button
                    type="button"
                    data-testid="btn-toggle-recent-invoices"
                    aria-expanded={
                      showRecentInvoices || saleSearchQuery.trim().length > 0
                    }
                    onClick={() => setShowRecentInvoices((prev) => !prev)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-700 bg-[#070D19] text-xs font-semibold text-slate-200 hover:border-slate-600 hover:text-white transition-colors"
                  >
                    <span>
                      {showRecentInvoices
                        ? 'Ocultar facturas recientes'
                        : `Ver facturas recientes (${matchingSales.length})`}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
                        showRecentInvoices ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {selectedSale &&
                    !showRecentInvoices &&
                    saleSearchQuery.trim().length === 0 && (
                      <div
                        data-testid="selected-invoice-summary-card"
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-blue-500/60 bg-blue-600/10 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-white">
                            <span className="font-mono-num text-blue-300">
                              {selectedSale.invoiceNumber || '#0001'}
                            </span>{' '}
                            · {selectedSale.customerName || 'Cliente Mostrador'}
                          </p>
                          <p className="truncate font-mono-num text-[11px] text-slate-300">
                            {formatSaleDisplayDate(selectedSale)} ·{' '}
                            {formatUSD(selectedSale.finalPrice)} ·{' '}
                            {selectedSale.paymentStatus === 'Cobrado'
                              ? 'Contado'
                              : 'Crédito'}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowRecentInvoices(true)}
                            className="min-h-[32px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-slate-500 hover:text-white transition-colors"
                          >
                            Cambiar
                          </button>
                          <button
                            type="button"
                            aria-label="Quitar factura seleccionada"
                            onClick={() => handleSelectSale('')}
                            className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-slate-700 bg-[#070D19] text-slate-400 hover:border-slate-500 hover:text-white transition-colors"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}

                  {(showRecentInvoices || saleSearchQuery.trim().length > 0) && (
                    <div className="space-y-2">
                      {matchingSales.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          Ninguna venta coincide con &ldquo;{saleSearchQuery}
                          &rdquo;.
                        </p>
                      ) : (
                        <div
                          data-testid="returns-matching-sales"
                          className="grid max-h-[260px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2"
                        >
                          {matchingSales.map((s) => {
                            const isChosen = s.id === selectedSaleId;
                            const summary =
                              s.items && s.items.length > 0
                                ? s.items
                                    .map(
                                      (i) =>
                                        `${i.quantity}x ${i.modelLabel} (${i.size})`,
                                    )
                                    .join(', ')
                                : `${s.quantity}x ${s.modelLabel} (${s.size})`;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                data-testid={`return-sale-option-${s.invoiceNumber || s.id}`}
                                aria-pressed={isChosen}
                                onClick={() =>
                                  handleSelectSale(isChosen ? '' : s.id)
                                }
                                className={`flex items-start justify-between gap-2 rounded-lg border p-3 text-left transition-colors ${
                                  isChosen
                                    ? 'border-blue-500 bg-blue-600/15 text-white'
                                    : 'border-slate-800 bg-[#070D19] text-slate-300 hover:border-slate-700 hover:text-white'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 font-mono-num text-xs">
                                    <span className="font-bold text-blue-300">
                                      {s.invoiceNumber || '#0001'}
                                    </span>
                                    <span className="text-slate-400">
                                      {formatSaleDisplayDate(s)}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 truncate text-xs font-semibold text-white">
                                    {s.customerName || 'Cliente Mostrador'}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-400">
                                    {summary}
                                  </p>
                                </div>
                                <div className="shrink-0 text-right">
                                  <span className="font-mono-num text-xs font-bold text-white">
                                    {formatUSD(s.finalPrice)}
                                  </span>
                                  <span
                                    className={`block text-[10px] font-semibold ${
                                      s.paymentStatus === 'Cobrado'
                                        ? 'text-emerald-400'
                                        : 'text-amber-300'
                                    }`}
                                  >
                                    {s.paymentStatus === 'Cobrado'
                                      ? 'Contado'
                                      : 'Crédito'}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* 1. PRENDA QUE INGRESA (DEVUELTA) - Solo prendas facturadas en la factura */}
              <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    1. Prenda que ingresa (Devuelta)
                  </p>
                  {selectedSale && (
                    <span className="font-mono-num text-[11px] text-slate-400">
                      {totalReturnedUnits}{' '}
                      {totalReturnedUnits === 1 ? 'ud' : 'uds'} sel.
                    </span>
                  )}
                </div>

                {!selectedSale ? (
                  <div
                    data-testid="returns-no-invoice-guide"
                    className="rounded-xl border border-dashed border-slate-700 bg-[#070D19] p-5 text-center text-xs text-slate-400 leading-relaxed"
                  >
                    Selecciona una factura arriba para mostrar exclusivamente las prendas facturadas disponibles para devolución o cambio.
                  </div>
                ) : groupedReturnedCards.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-[#070D19] p-4 text-xs text-slate-400">
                    Esta factura no tiene prendas registradas disponibles.
                  </div>
                ) : (
                  <>
                    <div
                      data-testid="returned-model-cards-grid"
                      className="grid max-h-[380px] grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
                    >
                      {groupedReturnedCards.map((group) => {
                        const groupReturnableTotal = group.sizeItems.reduce(
                          (sum, si) => sum + si.returnableQuantity,
                          0,
                        );
                        let groupSelectedTotal = 0;
                        const activeLineEntries: Array<{
                          line: ReturnedInvoiceLineItem;
                          qty: number;
                        }> = [];
                        let editingLineEntry: ReturnedInvoiceLineItem | null =
                          null;

                        for (const si of group.sizeItems) {
                          if (editingReturnedSkuId === si.skuId) {
                            editingLineEntry = si;
                          }
                          if (
                            Object.prototype.hasOwnProperty.call(
                              returnedQtyBySku,
                              si.skuId,
                            )
                          ) {
                            const parsed = Math.floor(
                              Number(returnedQtyBySku[si.skuId]) || 0,
                            );
                            if (parsed > 0 && si.returnableQuantity > 0) {
                              const clamped = Math.min(
                                parsed,
                                si.returnableQuantity,
                              );
                              groupSelectedTotal += clamped;
                              activeLineEntries.push({
                                line: si,
                                qty: clamped,
                              });
                            }
                          }
                        }

                        const isGroupActive =
                          groupSelectedTotal > 0 || Boolean(editingLineEntry);
                        const displayInvoiceText = editingLineEntry
                          ? `${editingLineEntry.size}: ${editingLineEntry.returnableQuantity} en factura`
                          : activeLineEntries.length === 1
                            ? `${activeLineEntries[0].line.size}: ${activeLineEntries[0].line.returnableQuantity} en factura`
                            : `${groupReturnableTotal} en factura`;
                        const displayPrice =
                          editingLineEntry?.billedUnitPrice ??
                          activeLineEntries[0]?.line.billedUnitPrice ??
                          group.sizeItems[0].billedUnitPrice;

                        return (
                          <article
                            key={group.groupKey}
                            data-testid={`returned-model-card-${group.groupKey}`}
                            className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                              isGroupActive
                                ? 'border-blue-500 bg-blue-600/10'
                                : 'border-slate-800 bg-[#080E1C]'
                            }`}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="text-sm font-bold uppercase leading-snug text-white">
                                  {group.model}
                                </h3>
                                <span className="shrink-0 text-[11px] font-medium text-slate-400">
                                  {group.version}
                                </span>
                              </div>

                              <div className="mt-3 flex items-start justify-between gap-2.5">
                                <div
                                  className="flex min-w-0 flex-1 flex-wrap gap-1.5"
                                  role="group"
                                  aria-label={`Tallas facturadas de ${group.model} ${group.version}`}
                                >
                                  {group.sizeItems.map((si) => {
                                    const isEditingThisSize =
                                      editingReturnedSkuId === si.skuId;
                                    const hasEntry =
                                      Object.prototype.hasOwnProperty.call(
                                        returnedQtyBySku,
                                        si.skuId,
                                      );
                                    const rawValue = hasEntry
                                      ? returnedQtyBySku[si.skuId]
                                      : '';
                                    const parsedQty = hasEntry
                                      ? Math.floor(Number(rawValue) || 0)
                                      : 0;
                                    const isActiveSize =
                                      hasEntry &&
                                      (parsedQty > 0 || isEditingThisSize);
                                    const displayQty = Math.min(
                                      parsedQty,
                                      si.returnableQuantity,
                                    );
                                    const isDisabled = si.returnableQuantity <= 0;

                                    return (
                                      <div
                                        key={si.skuId}
                                        className="flex min-w-[48px] flex-col items-stretch gap-1"
                                      >
                                        <button
                                          type="button"
                                          data-testid={`returned-size-btn-${si.skuId}`}
                                          aria-pressed={isActiveSize}
                                          disabled={isDisabled}
                                          onClick={() =>
                                            handleToggleReturnedSize(
                                              si.skuId,
                                              si.returnableQuantity,
                                            )
                                          }
                                          className={`font-mono-num min-h-[36px] w-full rounded-md border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-45 ${
                                            isActiveSize
                                              ? 'border-blue-400 bg-blue-600 text-white shadow-sm'
                                              : 'border-slate-700 bg-[#070D19] text-slate-200 hover:border-slate-500 hover:text-white'
                                          }`}
                                        >
                                          {si.size}
                                        </button>

                                        {isEditingThisSize ? (
                                          <input
                                            ref={inlineReturnedQtyInputRef}
                                            type="text"
                                            inputMode="numeric"
                                            pattern="[0-9]*"
                                            maxLength={2}
                                            data-testid={`returned-inline-qty-input-${si.skuId}`}
                                            aria-label={`Cantidad devuelta para ${group.model} ${group.version} talla ${si.size} (Máx. ${si.returnableQuantity})`}
                                            value={rawValue}
                                            onChange={(e) => {
                                              const digitsOnly =
                                                e.target.value
                                                  .replace(/\D/g, '')
                                                  .slice(0, 2);
                                              if (!digitsOnly) {
                                                setReturnedQtyBySku((prev) => ({
                                                  ...prev,
                                                  [si.skuId]: '',
                                                }));
                                                setFeedback(null);
                                                return;
                                              }
                                              const parsed = parseInt(
                                                digitsOnly,
                                                10,
                                              );
                                              const nextValue =
                                                parsed > si.returnableQuantity
                                                  ? String(si.returnableQuantity)
                                                  : parsed === 0
                                                    ? '0'
                                                    : String(parsed);
                                              setReturnedQtyBySku((prev) => ({
                                                ...prev,
                                                [si.skuId]: nextValue,
                                              }));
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
                                                  returnedQtyBySku[si.skuId],
                                                ) || 0,
                                              );
                                              if (parsed <= 0) {
                                                setReturnedQtyBySku((prev) => {
                                                  const next = { ...prev };
                                                  delete next[si.skuId];
                                                  return next;
                                                });
                                              } else {
                                                const safeQty = Math.min(
                                                  parsed,
                                                  si.returnableQuantity,
                                                );
                                                setReturnedQtyBySku((prev) => ({
                                                  ...prev,
                                                  [si.skuId]: String(safeQty),
                                                }));
                                              }
                                              setEditingReturnedSkuId((prev) =>
                                                prev === si.skuId ? null : prev,
                                              );
                                            }}
                                            className="font-mono-num min-h-[36px] w-12 rounded-md border border-blue-400 bg-[#070D19] px-1 py-0.5 text-center text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                                          />
                                        ) : (
                                          <button
                                            type="button"
                                            data-testid={`returned-qty-btn-${si.skuId}`}
                                            disabled={isDisabled}
                                            aria-label={
                                              isActiveSize
                                                ? `Editar cantidad devuelta para ${group.model} ${group.version} talla ${si.size}: ${displayQty}`
                                                : `Activar 1 unidad devuelta para ${group.model} ${group.version} talla ${si.size}`
                                            }
                                            onClick={() =>
                                              handleReturnedQtyControlTap(
                                                si.skuId,
                                                si.returnableQuantity,
                                              )
                                            }
                                            className={`font-mono-num inline-flex min-h-[36px] w-full items-center justify-center rounded-md border px-1.5 py-1 text-xs font-bold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-45 ${
                                              isActiveSize
                                                ? 'border-blue-400 bg-blue-600 text-white shadow-sm hover:bg-blue-500'
                                                : 'border-slate-800 bg-[#070D19]/80 text-slate-500 hover:border-slate-600 hover:text-slate-300'
                                            }`}
                                          >
                                            {isActiveSize ? displayQty : '+'}
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>

                                <div className="shrink-0 pt-0.5">
                                  <span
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

                            <div className="mt-3.5 flex items-baseline justify-between border-t border-slate-800/80 pt-2.5">
                              <span className="font-mono-num text-xs text-slate-400">
                                {displayInvoiceText}
                              </span>
                              <span className="font-mono-num text-base font-bold text-blue-300">
                                {formatUSD(displayPrice)}
                              </span>
                            </div>
                          </article>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="text-xs text-slate-400">
                        Crédito total por prendas devueltas:{' '}
                        <strong
                          data-testid="returned-total-credit"
                          className="font-mono-num text-sm text-white"
                        >
                          {formatUSDT(returnedTotal)}
                        </strong>
                      </p>

                      {selectedReturnedEntries.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setShowReturnedPriceOverrides((prev) => !prev)
                          }
                          className="text-[11px] font-medium text-slate-400 hover:text-white underline-offset-2 hover:underline"
                        >
                          {showReturnedPriceOverrides
                            ? 'Ocultar ajuste de precios'
                            : 'Ajustar precios unit.'}
                        </button>
                      )}
                    </div>

                    {showReturnedPriceOverrides &&
                      selectedReturnedEntries.length > 0 && (
                        <div className="space-y-2 rounded-lg border border-slate-800 bg-[#070D19] p-3">
                          {selectedReturnedEntries.map((entry) => {
                            const lineMeta = invoiceLineBySku.get(entry.skuId);
                            const inputVal =
                              returnedPriceOverrideBySku[entry.skuId] ??
                              entry.unitPrice.toFixed(2);
                            return (
                              <div
                                key={entry.skuId}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="truncate text-slate-300">
                                  {entry.quantity}× {entry.modelLabel} (
                                  {entry.size})
                                </span>
                                <input
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  aria-label={`Precio unitario devuelto ${entry.modelLabel} ${entry.size}`}
                                  value={inputVal}
                                  placeholder={lineMeta?.billedUnitPrice.toFixed(
                                    2,
                                  )}
                                  onChange={(e) =>
                                    setReturnedPriceOverrideBySku((prev) => ({
                                      ...prev,
                                      [entry.skuId]: e.target.value,
                                    }))
                                  }
                                  className="font-mono-num w-24 min-h-[34px] rounded-md border border-slate-700 bg-[#080E1C] px-2 py-1 text-right text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                  </>
                )}
              </div>

              {/* 2. PRENDA QUE SALE (REEMPLAZO) - Tarjetas minimalistas estilo Registrar Venta */}
              {operationType === 'Cambio' ? (
                <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                      2. Prenda que sale (Reemplazo)
                    </p>
                    <span className="font-mono-num text-[11px] text-slate-400">
                      {totalReplacementUnits}{' '}
                      {totalReplacementUnits === 1 ? 'ud' : 'uds'} sel.
                    </span>
                  </div>

                  {availableReplacementSkus.length === 0 ? (
                    <p className="text-xs text-amber-300">
                      No hay unidades disponibles en bodega para entregar como reemplazo.
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                            aria-hidden="true"
                          />
                          <input
                            id="replacement-model-search"
                            data-testid="replacement-model-search"
                            type="search"
                            value={replacementSearchQuery}
                            onChange={(e) =>
                              setReplacementSearchQuery(e.target.value)
                            }
                            placeholder="Buscar modelo, versión o talla de reemplazo..."
                            className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] pl-9 pr-3 py-1.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>
                        <span className="shrink-0 whitespace-nowrap font-mono-num text-xs text-slate-400">
                          {groupedReplacementCards.length}{' '}
                          {groupedReplacementCards.length === 1
                            ? 'modelo'
                            : 'modelos'}
                        </span>
                      </div>

                      {groupedReplacementCards.length === 0 ? (
                        <div className="rounded-xl border border-slate-800 bg-[#070D19] p-4 text-center text-xs text-slate-400">
                          No hay franelas disponibles que coincidan con &ldquo;
                          {replacementSearchQuery.trim()}&rdquo;.
                        </div>
                      ) : (
                        <div
                          data-testid="replacement-model-cards-grid"
                          className="grid max-h-[380px] grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"
                        >
                          {groupedReplacementCards.map((group) => {
                            const totalGroupStock = group.sizeItems.reduce(
                              (sum, si) => sum + si.stock,
                              0,
                            );
                            let groupSelectedTotal = 0;
                            const activeSizeEntries: Array<{
                              item: InventoryItem;
                              qty: number;
                            }> = [];
                            let editingSizeEntry: InventoryItem | null = null;

                            for (const si of group.sizeItems) {
                              if (editingReplacementSkuId === si.id) {
                                editingSizeEntry = si;
                              }
                              if (
                                Object.prototype.hasOwnProperty.call(
                                  replacementQtyBySku,
                                  si.id,
                                )
                              ) {
                                const parsed = Math.floor(
                                  Number(replacementQtyBySku[si.id]) || 0,
                                );
                                if (parsed > 0 && si.stock > 0) {
                                  const clamped = Math.min(parsed, si.stock);
                                  groupSelectedTotal += clamped;
                                  activeSizeEntries.push({
                                    item: si,
                                    qty: clamped,
                                  });
                                }
                              }
                            }

                            const isGroupActive =
                              groupSelectedTotal > 0 ||
                              Boolean(editingSizeEntry);
                            const displayStockText = editingSizeEntry
                              ? `${editingSizeEntry.size}: ${editingSizeEntry.stock} disp.`
                              : activeSizeEntries.length === 1
                                ? `${activeSizeEntries[0].item.size}: ${activeSizeEntries[0].item.stock} disp.`
                                : `${totalGroupStock} disp.`;
                            const displayPrice =
                              editingSizeEntry?.salePrice ??
                              activeSizeEntries[0]?.item.salePrice ??
                              group.sizeItems[0].salePrice;

                            return (
                              <article
                                key={group.groupKey}
                                data-testid={`replacement-model-card-${group.groupKey}`}
                                className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                                  isGroupActive
                                    ? 'border-blue-500 bg-blue-600/10'
                                    : 'border-slate-800 bg-[#080E1C]'
                                }`}
                              >
                                <div>
                                  <div className="flex items-start justify-between gap-2">
                                    <h3 className="text-sm font-bold uppercase leading-snug text-white">
                                      {group.model}
                                    </h3>
                                    <span className="shrink-0 text-[11px] font-medium text-slate-400">
                                      {group.version}
                                    </span>
                                  </div>

                                  <div className="mt-3 flex items-start justify-between gap-2.5">
                                    <div
                                      className="flex min-w-0 flex-1 flex-wrap gap-1.5"
                                      role="group"
                                      aria-label={`Tallas disponibles de ${group.model} ${group.version}`}
                                    >
                                      {group.sizeItems.map((item) => {
                                        const isEditingThisSize =
                                          editingReplacementSkuId === item.id;
                                        const hasEntry =
                                          Object.prototype.hasOwnProperty.call(
                                            replacementQtyBySku,
                                            item.id,
                                          );
                                        const rawValue = hasEntry
                                          ? replacementQtyBySku[item.id]
                                          : '';
                                        const parsedQty = hasEntry
                                          ? Math.floor(Number(rawValue) || 0)
                                          : 0;
                                        const isActiveSize =
                                          hasEntry &&
                                          (parsedQty > 0 || isEditingThisSize);
                                        const displayQty = Math.min(
                                          parsedQty,
                                          item.stock,
                                        );

                                        return (
                                          <div
                                            key={item.id}
                                            className="flex min-w-[48px] flex-col items-stretch gap-1"
                                          >
                                            <button
                                              type="button"
                                              data-testid={`replacement-size-btn-${item.id}`}
                                              aria-pressed={isActiveSize}
                                              disabled={item.stock <= 0}
                                              onClick={() =>
                                                handleToggleReplacementSize(
                                                  item.id,
                                                  item.stock,
                                                )
                                              }
                                              className={`font-mono-num min-h-[36px] w-full rounded-md border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-45 ${
                                                isActiveSize
                                                  ? 'border-blue-400 bg-blue-600 text-white shadow-sm'
                                                  : 'border-slate-700 bg-[#070D19] text-slate-200 hover:border-slate-500 hover:text-white'
                                              }`}
                                            >
                                              {item.size}
                                            </button>

                                            {isEditingThisSize ? (
                                              <input
                                                ref={
                                                  inlineReplacementQtyInputRef
                                                }
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[0-9]*"
                                                maxLength={2}
                                                data-testid={`replacement-inline-qty-input-${item.id}`}
                                                aria-label={`Cantidad para ${group.model} ${group.version} talla ${item.size} (Máx. ${item.stock})`}
                                                value={rawValue}
                                                onChange={(e) => {
                                                  const digitsOnly =
                                                    e.target.value
                                                      .replace(/\D/g, '')
                                                      .slice(0, 2);
                                                  if (!digitsOnly) {
                                                    setReplacementQtyBySku(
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
                                                    parsed > item.stock
                                                      ? String(item.stock)
                                                      : parsed === 0
                                                        ? '0'
                                                        : String(parsed);
                                                  setReplacementQtyBySku(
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
                                                      replacementQtyBySku[
                                                        item.id
                                                      ],
                                                    ) || 0,
                                                  );
                                                  if (parsed <= 0) {
                                                    setReplacementQtyBySku(
                                                      (prev) => {
                                                        const next = {
                                                          ...prev,
                                                        };
                                                        delete next[item.id];
                                                        return next;
                                                      },
                                                    );
                                                  } else {
                                                    const safeQty = Math.min(
                                                      parsed,
                                                      item.stock,
                                                    );
                                                    setReplacementQtyBySku(
                                                      (prev) => ({
                                                        ...prev,
                                                        [item.id]:
                                                          String(safeQty),
                                                      }),
                                                    );
                                                  }
                                                  setEditingReplacementSkuId(
                                                    (prev) =>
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
                                                data-testid={`replacement-qty-btn-${item.id}`}
                                                disabled={item.stock <= 0}
                                                aria-label={
                                                  isActiveSize
                                                    ? `Editar cantidad para ${group.model} ${group.version} talla ${item.size}: ${displayQty}`
                                                    : `Activar 1 unidad para ${group.model} ${group.version} talla ${item.size}`
                                                }
                                                onClick={() =>
                                                  handleReplacementQtyControlTap(
                                                    item.id,
                                                    item.stock,
                                                  )
                                                }
                                                className={`font-mono-num inline-flex min-h-[36px] w-full items-center justify-center rounded-md border px-1.5 py-1 text-xs font-bold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-45 ${
                                                  isActiveSize
                                                    ? 'border-blue-400 bg-blue-600 text-white shadow-sm hover:bg-blue-500'
                                                    : 'border-slate-800 bg-[#070D19]/80 text-slate-500 hover:border-slate-600 hover:text-slate-300'
                                                }`}
                                              >
                                                {isActiveSize ? displayQty : '+'}
                                              </button>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>

                                    <div className="shrink-0 pt-0.5">
                                      <span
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

                                <div className="mt-3.5 flex items-baseline justify-between border-t border-slate-800/80 pt-2.5">
                                  <span className="font-mono-num text-xs text-slate-400">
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
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <p className="text-xs text-slate-400">
                          Valor total prendas de reemplazo:{' '}
                          <strong
                            data-testid="replacement-total-value"
                            className="font-mono-num text-sm text-white"
                          >
                            {formatUSDT(replacementTotal)}
                          </strong>
                        </p>

                        {selectedReplacementEntries.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setShowReplacementPriceOverrides((prev) => !prev)
                            }
                            className="text-[11px] font-medium text-slate-400 hover:text-white underline-offset-2 hover:underline"
                          >
                            {showReplacementPriceOverrides
                              ? 'Ocultar ajuste de precios'
                              : 'Ajustar precios unit.'}
                          </button>
                        )}
                      </div>

                      {showReplacementPriceOverrides &&
                        selectedReplacementEntries.length > 0 && (
                          <div className="space-y-2 rounded-lg border border-slate-800 bg-[#070D19] p-3">
                            {selectedReplacementEntries.map((entry) => {
                              const inputVal =
                                replacementPriceOverrideBySku[entry.skuId] ??
                                entry.unitPrice.toFixed(2);
                              return (
                                <div
                                  key={entry.skuId}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <span className="truncate text-slate-300">
                                    {entry.quantity}× {entry.modelLabel} (
                                    {entry.size})
                                  </span>
                                  <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    aria-label={`Precio unitario reemplazo ${entry.modelLabel} ${entry.size}`}
                                    value={inputVal}
                                    onChange={(e) =>
                                      setReplacementPriceOverrideBySku(
                                        (prev) => ({
                                          ...prev,
                                          [entry.skuId]: e.target.value,
                                        }),
                                      )
                                    }
                                    className="font-mono-num w-24 min-h-[34px] rounded-md border border-slate-700 bg-[#080E1C] px-2 py-1 text-right text-xs text-white focus:border-blue-500 focus:outline-none"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}
                    </>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 flex flex-col justify-center space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                    2. Liquidación de Devolución
                  </p>
                  <p className="text-xs text-slate-300">
                    Las prendas seleccionadas regresarán al stock disponible (capa FIFO) y el reembolso se descontará primero de la deuda pendiente CxC (si aplica) o de caja física.
                  </p>
                </div>
              )}
            </div>

            {/* Diferencia Automática */}
            <div
              data-testid="return-difference-banner"
              className={`rounded-lg border p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${
                differenceUsd > 0
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                  : differenceUsd < 0
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                    : 'border-slate-700 bg-[#080E1C] text-slate-200'
              }`}
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider">
                  Cálculo Automático de Diferencia
                </p>
                <p className="mt-0.5 text-sm font-medium">
                  {differenceUsd > 0
                    ? `El cliente debe pagar la diferencia: +${formatUSDT(differenceUsd)} (${formatVES(differenceUsd * state.exchangeRates.bcv)} BCV)`
                    : differenceUsd < 0
                      ? `Se debe reembolsar / abonar al cliente: ${formatUSDT(Math.abs(differenceUsd))} (${formatVES(Math.abs(differenceUsd) * state.exchangeRates.bcv)} BCV)`
                      : 'Cambio parejo sin diferencia monetaria ($0.00 USDT)'}
                </p>
              </div>
              <span className="font-mono-num text-xl font-bold text-white shrink-0">
                {differenceUsd > 0 ? '+' : differenceUsd < 0 ? '-' : ''}
                {formatUSD(Math.abs(differenceUsd))}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12 sm:items-end">
              <div className="flex items-end gap-2.5 sm:col-span-9 min-w-0">
                <div className="shrink-0">
                  <label
                    htmlFor="return-payment-method"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Pago *
                  </label>
                  <button
                    id="return-payment-method"
                    data-testid="return-payment-method"
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={isPaymentModalOpen}
                    aria-label={`Vía de cobro o reembolso: ${paymentMethod}`}
                    onClick={() => setIsPaymentModalOpen(true)}
                    className="group w-16 h-[46px] rounded-xl overflow-hidden border border-slate-700/80 bg-[#080E1C] flex flex-col items-center justify-between shadow-sm transition-all hover:border-slate-600 active:scale-95 focus-visible:outline-none focus-visible:border-blue-500/80 focus-visible:ring-1 focus-visible:ring-blue-500"
                  >
                    <div
                      aria-hidden="true"
                      className={`w-full h-3 border-b border-slate-700/80 flex items-center justify-center shrink-0 ${PAYMENT_METHOD_META[paymentMethod].stripClass}`}
                    >
                      <span className="w-4 h-0.5 rounded-full bg-slate-400/60" />
                    </div>

                    <div
                      aria-hidden="true"
                      className="flex items-center justify-center mt-0.5"
                    >
                      {renderPaymentMethodIcon(paymentMethod)}
                    </div>

                    <span
                      aria-hidden="true"
                      className="text-[9px] font-semibold uppercase tracking-wider text-slate-400 leading-none mb-1"
                    >
                      {PAYMENT_METHOD_META[paymentMethod].badge}
                    </span>
                  </button>
                </div>

                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="return-reason"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Motivo del cambio o devolución
                  </label>
                  <input
                    id="return-reason"
                    type="text"
                    placeholder="Ej. Cambio de talla M a L / Cambio por modelo Player"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    className="w-full h-[46px] rounded-xl border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  data-testid="btn-submit-return"
                  disabled={!isConfirmEnabled}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      Procesando...
                    </>
                  ) : (
                    <>
                      {operationType === 'Cambio' ? (
                        <ArrowLeftRight
                          className="h-4 w-4"
                          aria-hidden="true"
                        />
                      ) : (
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      )}
                      Confirmar {operationType}
                    </>
                  )}
                </button>
              </div>
            </div>

            {feedback && (
              <div
                role="status"
                data-testid="returns-feedback"
                className={`flex items-start gap-2 rounded-lg px-3.5 py-2.5 text-xs font-medium ${
                  feedback.type === 'error'
                    ? 'border border-red-500/30 bg-red-500/10 text-red-300'
                    : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                }`}
              >
                {feedback.type === 'success' && (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span>{feedback.text}</span>
              </div>
            )}
          </form>
        )}
      </section>

      <section
        aria-labelledby="returns-history-heading"
        className="rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4">
          <h2
            id="returns-history-heading"
            className="font-display text-lg font-semibold text-white"
          >
            Historial de Devoluciones y Cambios
          </h2>
          <span className="font-mono-num text-xs text-slate-400">
            {returnsHistory.length}{' '}
            {returnsHistory.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {returnsHistory.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">
            Aún no se han procesado cambios ni devoluciones. Cada operación ajustará el stock FIFO y el efectivo en caja automáticamente.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-[#080E1C] text-xs font-medium text-slate-400">
                <tr>
                  <th className="px-4 py-3">Fecha / Tipo</th>
                  <th className="px-4 py-3">Cliente / Factura</th>
                  <th className="px-4 py-3">Prenda Devuelta</th>
                  <th className="px-4 py-3">Prenda Reemplazo</th>
                  <th className="px-4 py-3">Motivo</th>
                  <th className="px-4 py-3 text-right">Diferencia (USDT)</th>
                  <th className="px-4 py-3 text-right">Comprobante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {returnsHistory.map((rec) => (
                  <tr key={rec.id} className="align-top hover:bg-slate-800/30">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          rec.type === 'Cambio'
                            ? 'text-blue-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {rec.type}
                      </span>
                      <span className="block font-mono-num text-[11px] text-slate-400">
                        {new Date(rec.createdAt).toLocaleString('es-VE', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-200 whitespace-nowrap">
                      <span className="font-semibold text-white">
                        {rec.customerName || 'Cliente Mostrador'}
                      </span>
                      {rec.invoiceNumber && (
                        <span className="block font-mono-num text-[11px] text-blue-300">
                          {rec.invoiceNumber}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      <strong className="text-white">
                        +{rec.returnedQuantity}x
                      </strong>{' '}
                      {rec.returnedModelLabel} (
                      {normalizeVersionDisplay(rec.returnedVersion)} ·{' '}
                      {rec.returnedSize})
                      <span className="block font-mono-num text-[11px] text-slate-400">
                        {formatUSD(rec.returnedTotal)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {rec.replacementModelLabel ? (
                        <>
                          <strong className="text-white">
                            -{rec.replacementQuantity}x
                          </strong>{' '}
                          {rec.replacementModelLabel} (
                          {normalizeVersionDisplay(
                            rec.replacementVersion ?? 'Fans',
                          )}{' '}
                          · {rec.replacementSize})
                          <span className="block font-mono-num text-[11px] text-slate-400">
                            {formatUSD(rec.replacementTotal ?? 0)}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-500">Sin reemplazo</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {rec.reason}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num text-xs font-bold whitespace-nowrap">
                      <span
                        className={
                          rec.differenceUsd > 0
                            ? 'text-emerald-400'
                            : rec.differenceUsd < 0
                              ? 'text-red-300'
                              : 'text-slate-300'
                        }
                      >
                        {rec.differenceUsd > 0
                          ? `+${formatUSD(rec.differenceUsd)}`
                          : rec.differenceUsd < 0
                            ? `-${formatUSD(Math.abs(rec.differenceUsd))}`
                            : formatUSD(0)}
                      </span>
                      <span className="block text-[10px] font-normal text-slate-400">
                        {rec.paymentMethod}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        data-testid={`btn-return-voucher-${rec.id}`}
                        title="Ver / descargar comprobante .JPG"
                        aria-label={`Ver comprobante de ${rec.type} ${rec.returnedModelLabel}`}
                        onClick={() =>
                          setActiveVoucher(
                            buildReturnOrExchangeVoucher(rec, {
                              operatorName: rec.processedBy || rec.operatorName,
                              bcvRate: state.exchangeRates.bcv,
                            }),
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                      >
                        <Receipt className="h-3 w-3" aria-hidden="true" />
                        JPG
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <TransactionConfirmModal
        isOpen={Boolean(confirmReturnRequest)}
        title={confirmReturnRequest?.title ?? '¿Confirmar Operación?'}
        detail={confirmReturnRequest?.detail ?? ''}
        subDetail={confirmReturnRequest?.subDetail}
        amountLabel={confirmReturnRequest?.amountLabel ?? '$0.00 USDT'}
        tone={confirmReturnRequest?.tone ?? 'sky'}
        confirmLabel={confirmReturnRequest?.confirmLabel ?? 'Confirmar'}
        isLoading={isSubmitting}
        onConfirm={() => {
          setConfirmReturnRequest(null);
          void executeConfirmedReturn();
        }}
        onCancel={() => setConfirmReturnRequest(null)}
      />

      <VoucherReceiptModal
        voucher={activeVoucher}
        brandIdentity={brandIdentity}
        onClose={() => setActiveVoucher(null)}
      />

      {isPaymentModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="return-payment-modal-title"
          data-testid="modal-return-payment-method"
          onClick={() => setIsPaymentModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0D1526] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0 space-y-0.5">
                <h3
                  id="return-payment-modal-title"
                  className="font-display text-base font-bold text-slate-900 dark:text-white leading-snug"
                >
                  Vía de cobro / reembolso
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Selecciona el método para liquidar la diferencia o reembolso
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

            <div className="space-y-2">
              {SINGLE_PAYMENT_METHODS.map((pm) => {
                const isSelected = paymentMethod === pm;
                const meta = PAYMENT_METHOD_META[pm];
                return (
                  <button
                    key={pm}
                    type="button"
                    data-testid={`btn-select-return-payment-${meta.badge.toLowerCase()}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setPaymentMethod(pm);
                      setFeedback(null);
                      setIsPaymentModalOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-all ${
                      isSelected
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
                          {renderPaymentMethodIcon(pm)}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {pm}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {meta.subtitle}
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
