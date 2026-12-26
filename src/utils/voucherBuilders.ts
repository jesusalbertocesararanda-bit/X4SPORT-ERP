import type {
  AppState,
  CapitalInjectionDestination,
  CapitalInjectionRecord,
  InventoryItem,
  MatrixConfigParams,
  OperatingExpenseRecord,
  PaymentSplit,
  PaymentStatus,
  PurchaseBatchRecord,
  PurchaseFundingSource,
  ReceivableItem,
  ReturnExchangeRecord,
  SaleRecord,
  WarehouseMovementRecord,
  WarehouseRecord,
} from '../types/erp';
import {
  DEFAULT_GENERAL_CONFIG,
  formatUSD,
  normalizeExpenseCategory,
  normalizeVersionDisplay,
  round2,
} from './finance';

export interface CxcPaymentVoucherData {
  type: 'cxc_payment';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  customerName: string;
  customerPhone?: string;
  saleReference: string;
  saleTotal: number;
  previousBalance: number;
  paidAmount: number;
  remainingBalance: number;
  paymentMethod: string;
  bcvRate?: number;
}

export interface PurchaseVoucherItemLine {
  modelLabel: string;
  size: string;
  quantity: number;
  unitCost: number;
  landedUnitCost?: number;
  subtotal: number;
}

export interface PurchaseDirectVoucherData {
  type: 'purchase_direct';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  referenceName: string;
  supplier?: string;
  receivedDate: string;
  shippingType: string;
  totalUnits: number;
  totalPaid: number;
  debitedFundLabel: string;
  usdtRate?: number;
  items: PurchaseVoucherItemLine[];
}

export interface PurchaseTransitVoucherData {
  type: 'purchase_transit';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  referenceName: string;
  supplier?: string;
  entryDate: string;
  estimatedArrivalDate?: string;
  modalityLabel: string;
  totalUnits: number;
  totalFactoryPaid: number;
  estimatedFreightCost: number;
  estimatedLandedTotal: number;
  debitedFundLabel: string;
  usdtRate?: number;
  items: PurchaseVoucherItemLine[];
}

export interface PurchaseReceivedVoucherData {
  type: 'purchase_received';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  referenceName: string;
  supplier?: string;
  entryDate: string;
  receivedDate: string;
  elapsedDays: number;
  modalityLabel: string;
  totalUnits: number;
  orderedTotalUnits: number;
  totalFactoryCost: number;
  totalFreightCost: number;
  freightAdjustment: number;
  freightPerUnit: number;
  totalLandedCost: number;
  debitedFundLabel: string;
  items: PurchaseVoucherItemLine[];
}

export interface ReturnRefundVoucherData {
  type: 'return_refund';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  customerName: string;
  invoiceReference: string;
  returnedModelLabel: string;
  returnedSize: string;
  returnedQuantity: number;
  returnedUnitPrice: number;
  refundedAmount: number;
  paymentMethod: string;
  bcvRate?: number;
  reason: string;
}

export interface ExchangeItemVoucherData {
  type: 'exchange_item';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  customerName: string;
  invoiceReference: string;
  returnedModelLabel: string;
  returnedSize: string;
  returnedQuantity: number;
  returnedTotal: number;
  replacementModelLabel: string;
  replacementSize: string;
  replacementQuantity: number;
  replacementTotal: number;
  differenceUsd: number;
  paymentMethod: string;
  bcvRate?: number;
  reason: string;
}

export interface CapitalInjectionVoucherData {
  type: 'capital_injection';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  contributor: string;
  concept: string;
  amount: number;
  paymentMethod: string;
  destination: CapitalInjectionDestination;
  destinationLabel: string;
  resultingCashBalance?: number;
}

export interface PartnerPayoutVoucherData {
  type: 'partner_payout';
  receiptCode: string;
  createdAt: string;
  authorizedBy: string;
  partnerName: string;
  concept: string;
  previousBalance?: number;
  paidAmount: number;
  remainingBalance?: number;
  paymentMethod: string;
}

export interface PartnerReinvestmentVoucherData {
  type: 'partner_reinvestment';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  partnerName: string;
  reinvestedAmount: number;
  destinationFund: string;
  concept: string;
  updatedDetailLabel?: string;
}

export interface ExpenseVoucherData {
  type: 'expense';
  receiptCode: string;
  createdAt: string;
  recordedBy: string;
  concept: string;
  category: string;
  amount: number;
  paymentMethod: string;
  debitedFundsLabel: string;
  bridgeOrOverdraftDetail?: string;
  resultingCashBalance?: number;
}

export interface SaleVoucherItemLine {
  modelLabel: string;
  version: string;
  size: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  discountLabel?: string;
}

export interface SaleVoucherData {
  type: 'sale';
  receiptCode: string;
  invoiceNumber: string;
  saleDate?: string;
  createdAt: string;
  operatorName: string;
  seller: string;
  customerName: string;
  customerPhone?: string;
  customerCity?: string;
  paymentStatus: PaymentStatus;
  paymentMethod: string;
  paymentSplits?: PaymentSplit[];
  finalPrice: number;
  returnedAmount: number;
  paidAmount: number;
  pendingBalance: number;
  isVoided?: boolean;
  voidReason?: string;
  convertedToCredit?: boolean;
  bcvRate?: number;
  items: SaleVoucherItemLine[];
}

export interface AdminMovementVoucherData {
  type: 'admin_movement';
  subType: 'adjustment' | 'reconciliation' | 'funds_sync' | 'generic';
  receiptCode: string;
  createdAt: string;
  operatorName: string;
  headerTitle: string;
  modalLabel: string;
  statusBadge: string;
  badgeTone: 'emerald' | 'sky' | 'amber' | 'red' | 'slate';
  signedAmount: number;
  amountLabel: string;
  reference: string;
  description: string;
  details: Array<{ label: string; value: string }>;
  itemSummary?: {
    modelLabel: string;
    version: string;
    size: string;
    deltaUnits: number;
    previousStock?: number;
    newStock?: number;
    targetInfo?: string;
  };
}

export interface WarehouseTransferVoucherItem {
  skuId: string;
  team?: string;
  modelLabel: string;
  version: string;
  size: string;
  quantity: number;
}

export interface WarehouseTransferVoucherData {
  type: 'warehouse_transfer';
  movementId: string;
  receiptCode: string;
  clientOperationId: string;
  createdAt: string;
  operatorName: string;
  originWarehouseId: string;
  originWarehouseName: string;
  destinationWarehouseId: string;
  destinationWarehouseName: string;
  note?: string;
  totalUnits: number;
  items: WarehouseTransferVoucherItem[];
}

export type VoucherReceiptData =
  | CxcPaymentVoucherData
  | PurchaseDirectVoucherData
  | PurchaseTransitVoucherData
  | PurchaseReceivedVoucherData
  | ReturnRefundVoucherData
  | ExchangeItemVoucherData
  | CapitalInjectionVoucherData
  | PartnerPayoutVoucherData
  | PartnerReinvestmentVoucherData
  | ExpenseVoucherData
  | SaleVoucherData
  | AdminMovementVoucherData
  | WarehouseTransferVoucherData;

export interface SaleVoucherSummary {
  invoiceCode: string;
  customerName: string;
  registeredBy: string;
  finalPrice: number;
  paidAmount: number;
  pendingBalance: number;
  totalUnits: number;
  filename: string;
}

export const LEGACY_VOUCHER_OPERATOR_FALLBACK = 'Jesús César (Admin)';

export function resolveVoucherOperator(
  ...candidates: Array<string | null | undefined>
): string {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim();
    if (!clean) continue;
    const lowered = clean.toLowerCase();
    if (lowered === 'undefined' || lowered === 'null') continue;
    return clean;
  }
  return LEGACY_VOUCHER_OPERATOR_FALLBACK;
}

const PARTNER_FULL_NAMES: Record<string, string> = {
  'jesús': 'Jesús César',
  'jesus': 'Jesús César',
  'jesús césar': 'Jesús César',
  'josué': 'Josué Ojeda',
  'josue': 'Josué Ojeda',
  'josué ojeda': 'Josué Ojeda',
  'gabriel': 'Gabriel Guevara',
  'gabriel guevara': 'Gabriel Guevara',
};

export function formatFullPartnerName(rawName: string | undefined): string {
  const clean = (rawName ?? '').trim();
  if (!clean) return 'Socio X4SPORT';
  return PARTNER_FULL_NAMES[clean.toLowerCase()] ?? clean;
}

export function safeNumber(value: number | undefined, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const rounded = round2(value);
  return Object.is(rounded, -0) || Math.abs(rounded) < 0.005 ? 0 : rounded;
}

export function safeNonNegAmount(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const clamped = round2(Math.max(0, value));
  return Object.is(clamped, -0) || clamped < 0.005 ? 0 : clamped;
}

export function isCxcVoucherPaidInFull(remainingBalance: number): boolean {
  return safeNonNegAmount(remainingBalance) <= 0.009;
}

export function formatVoucherSignedAmount(
  sign: '+' | '-',
  amount: number,
  currencySuffix = ' USDT',
): string {
  const clean = safeNonNegAmount(Math.abs(Number.isFinite(amount) ? amount : 0));
  if (clean === 0) {
    return `${formatUSD(0)}${currencySuffix}`;
  }
  return `${sign}${formatUSD(clean)}${currencySuffix}`;
}

export function formatVoucherNetAmount(
  amount: number,
  currencySuffix = ' USDT',
): string {
  const safe = safeNumber(amount, 0);
  if (safe === 0) {
    return `${formatUSD(0)}${currencySuffix}`;
  }
  return `${safe > 0 ? '+' : '-'}${formatUSD(Math.abs(safe))}${currencySuffix}`;
}

export function toVoucherDateIso(createdAt?: string): string {
  const date = createdAt ? new Date(createdAt) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const year = safe.getFullYear();
  const month = String(safe.getMonth() + 1).padStart(2, '0');
  const day = String(safe.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getVoucherFilename(voucher: VoucherReceiptData): string {
  const dateIso = toVoucherDateIso(voucher.createdAt);
  switch (voucher.type) {
    case 'cxc_payment':
      return `X4SPORT_Abono_CxC_${dateIso}.jpg`;
    case 'purchase_direct':
      return `X4SPORT_Compra_Directa_${dateIso}.jpg`;
    case 'purchase_transit':
      return `X4SPORT_Orden_Transito_${dateIso}.jpg`;
    case 'purchase_received':
      return `X4SPORT_Recepcion_Carga_${dateIso}.jpg`;
    case 'return_refund':
      return `X4SPORT_Devolucion_${dateIso}.jpg`;
    case 'exchange_item':
      return `X4SPORT_Cambio_${dateIso}.jpg`;
    case 'capital_injection':
      return `X4SPORT_Inyeccion_Capital_${dateIso}.jpg`;
    case 'partner_payout':
      return `X4SPORT_Pago_Socio_${dateIso}.jpg`;
    case 'partner_reinvestment':
      return `X4SPORT_Reinversion_Socio_${dateIso}.jpg`;
    case 'expense':
      return `X4SPORT_Gasto_${dateIso}.jpg`;
    case 'sale': {
      const cleanInv = (voucher.invoiceNumber || voucher.receiptCode || 'Venta')
        .replace(/^#/, 'Factura_')
        .replace(/[^a-zA-Z0-9_-]/g, '');
      return `X4SPORT_${cleanInv || 'Venta'}_${dateIso}.jpg`;
    }
    case 'warehouse_transfer': {
      const cleanRef = (voucher.receiptCode || voucher.movementId || 'Traslado')
        .replace(/[^a-zA-Z0-9_-]/g, '');
      return `X4SPORT_Traslado_${cleanRef}_${dateIso}.jpg`;
    }
    case 'admin_movement':
      if (voucher.subType === 'adjustment') {
        return `X4SPORT_Ajuste_Inventario_${dateIso}.jpg`;
      }
      if (voucher.subType === 'reconciliation') {
        return `X4SPORT_Arqueo_Caja_${dateIso}.jpg`;
      }
      if (voucher.subType === 'funds_sync') {
        return `X4SPORT_Sincronizacion_Fondos_${dateIso}.jpg`;
      }
      return `X4SPORT_Movimiento_${dateIso}.jpg`;
  }
}

export function getFundingSourceVoucherLabel(
  source: PurchaseFundingSource | string | undefined,
): string {
  if (source === 'replacement') return 'Fondo de Reposición';
  if (source === 'growthReinvestment') return 'Fondo de Reinversión';
  if (source === 'cashOnHand') return 'Caja General';
  return 'Fondos Activos';
}

export function getCapitalDestinationLabel(
  destination: CapitalInjectionDestination,
  matrixParams?: MatrixConfigParams,
): string {
  const params = matrixParams ?? DEFAULT_GENERAL_CONFIG.matrixParams;
  if (destination === 'growthReinvestment') {
    return `Caja + Fondo Reinversión ${params.growthReinvestmentPct}%`;
  }
  if (destination === 'operatingFund') {
    return `Caja + Fondo Operativo ${params.operatingFundPct}%`;
  }
  return 'Solo Caja Operativa';
}

export function getShippingModalityLabel(shippingType: string | undefined): string {
  if (shippingType === 'Marítimo') return 'Marítimo ~90d';
  return 'Aéreo ~18d';
}

export function buildCxcPaymentVoucher(
  state: Pick<AppState, 'sales' | 'customers' | 'exchangeRates'>,
  rec: ReceivableItem,
  params: {
    receiptCode: string;
    createdAt: string;
    operatorName?: string;
    previousBalance: number;
    paidAmount: number;
    remainingBalance: number;
    paymentMethod: string;
  },
): CxcPaymentVoucherData {
  const linkedSale = rec.saleId
    ? (state.sales ?? []).find((s) => s.id === rec.saleId)
    : undefined;
  const matchedCustomer = (state.customers ?? []).find(
    (c) => c.name.trim().toLowerCase() === rec.debtor.trim().toLowerCase(),
  );
  const saleReference = linkedSale
    ? `${linkedSale.invoiceNumber || '#0001'} · ${
        linkedSale.items && linkedSale.items.length > 0
          ? linkedSale.items
              .map((l) => `${l.quantity}x ${l.modelLabel} (${l.size})`)
              .join(', ')
          : `${linkedSale.quantity}x ${linkedSale.modelLabel} (${linkedSale.size})`
      }`
    : rec.note || 'Cuenta por cobrar';
  const saleTotal = linkedSale
    ? safeNonNegAmount(linkedSale.finalPrice - (linkedSale.returnedAmount ?? 0))
    : safeNonNegAmount(rec.originalAmount ?? rec.amount + (rec.paidAmount ?? 0));

  const bcvRate =
    typeof state.exchangeRates?.bcv === 'number' &&
    Number.isFinite(state.exchangeRates.bcv) &&
    state.exchangeRates.bcv > 0
      ? state.exchangeRates.bcv
      : undefined;

  return {
    type: 'cxc_payment',
    receiptCode: params.receiptCode,
    createdAt: params.createdAt,
    operatorName: resolveVoucherOperator(
      params.operatorName,
      rec.lastCollectedBy,
    ),
    customerName: rec.debtor?.trim() || 'Cliente',
    customerPhone: linkedSale?.customerPhone || matchedCustomer?.phone,
    saleReference,
    saleTotal,
    previousBalance: safeNonNegAmount(params.previousBalance),
    paidAmount: safeNonNegAmount(params.paidAmount),
    remainingBalance: safeNonNegAmount(params.remainingBalance),
    paymentMethod: params.paymentMethod || 'Efectivo ($)',
    bcvRate,
  };
}

export function buildPurchaseVoucher(
  batch: PurchaseBatchRecord,
  operatorFallback?: string,
): PurchaseDirectVoucherData | PurchaseTransitVoucherData | PurchaseReceivedVoucherData {
  const operatorName =
    batch.status === 'RECIBIDO EN BODEGA' && !batch.isDirectReception
      ? resolveVoucherOperator(
          batch.receivedBy,
          batch.operatorName,
          batch.createdBy,
          batch.userName,
          operatorFallback,
        )
      : resolveVoucherOperator(
          batch.createdBy,
          batch.operatorName,
          batch.userName,
          batch.receivedBy,
          operatorFallback,
        );
  const debitedFundLabel = getFundingSourceVoucherLabel(batch.fundingSource);
  const modalityLabel = getShippingModalityLabel(batch.shippingType);
  const shortId = (batch.id || 'LOTE').slice(-6).toUpperCase();

  if (batch.status === 'EN TRÁNSITO') {
    const items: PurchaseVoucherItemLine[] = (batch.items ?? []).map((item) => {
      const qty = Math.max(0, Math.floor(item.orderedQuantity ?? item.quantity ?? 0));
      const unit = safeNonNegAmount(item.factoryUnitCost);
      return {
        modelLabel: `${item.model} (${normalizeVersionDisplay(item.version)})`,
        size: String(item.size),
        quantity: qty,
        unitCost: unit,
        landedUnitCost: safeNonNegAmount(item.landedUnitCost),
        subtotal: safeNonNegAmount(qty * unit),
      };
    });

    return {
      type: 'purchase_transit',
      receiptCode: `TRN-${shortId}`,
      createdAt: batch.createdAt || new Date().toISOString(),
      operatorName,
      referenceName: batch.referenceName || 'Orden en Tránsito',
      supplier: batch.supplier?.trim() || undefined,
      entryDate: batch.entryDate,
      estimatedArrivalDate: batch.estimatedArrivalDate?.trim() || undefined,
      modalityLabel,
      totalUnits: Math.max(0, Math.floor(batch.orderedTotalUnits ?? batch.totalUnits ?? 0)),
      totalFactoryPaid: safeNonNegAmount(batch.totalFactoryCost),
      estimatedFreightCost: safeNonNegAmount(batch.estimatedFreightCost),
      estimatedLandedTotal: safeNonNegAmount(batch.totalLandedCost),
      debitedFundLabel,
      usdtRate:
        typeof batch.usdtRate === 'number' && Number.isFinite(batch.usdtRate) && batch.usdtRate > 0
          ? batch.usdtRate
          : undefined,
      items,
    };
  }

  if (batch.isDirectReception) {
    const items: PurchaseVoucherItemLine[] = (batch.items ?? []).map((item) => {
      const qty = Math.max(0, Math.floor(item.quantity ?? item.orderedQuantity ?? 0));
      const unit = safeNonNegAmount(item.landedUnitCost ?? item.factoryUnitCost);
      return {
        modelLabel: `${item.model} (${normalizeVersionDisplay(item.version)})`,
        size: String(item.size),
        quantity: qty,
        unitCost: unit,
        landedUnitCost: unit,
        subtotal: safeNonNegAmount(qty * unit),
      };
    });

    return {
      type: 'purchase_direct',
      receiptCode: `CMP-${shortId}`,
      createdAt: batch.receivedAt || batch.createdAt || new Date().toISOString(),
      operatorName,
      referenceName: batch.referenceName || 'Compra Directa',
      supplier: batch.supplier?.trim() || undefined,
      receivedDate: batch.receivedDate || batch.entryDate,
      shippingType: batch.shippingType || 'Aéreo',
      totalUnits: Math.max(0, Math.floor(batch.totalUnits ?? 0)),
      totalPaid: safeNonNegAmount(batch.totalLandedCost),
      debitedFundLabel,
      usdtRate:
        typeof batch.usdtRate === 'number' && Number.isFinite(batch.usdtRate) && batch.usdtRate > 0
          ? batch.usdtRate
          : undefined,
      items,
    };
  }

  const items: PurchaseVoucherItemLine[] = (batch.items ?? [])
    .filter((item) => Math.max(0, Math.floor(item.receivedQuantity ?? item.quantity ?? 0)) > 0)
    .map((item) => {
      const qty = Math.max(0, Math.floor(item.receivedQuantity ?? item.quantity ?? 0));
      const landed = safeNonNegAmount(item.landedUnitCost);
      return {
        modelLabel: `${item.model} (${normalizeVersionDisplay(item.version)})`,
        size: String(item.size),
        quantity: qty,
        unitCost: safeNonNegAmount(item.factoryUnitCost),
        landedUnitCost: landed,
        subtotal: safeNonNegAmount(qty * landed),
      };
    });

  return {
    type: 'purchase_received',
    receiptCode: `REC-${shortId}`,
    createdAt: batch.receivedAt || batch.createdAt || new Date().toISOString(),
    operatorName,
    referenceName: batch.referenceName || 'Recepción de Carga',
    supplier: batch.supplier?.trim() || undefined,
    entryDate: batch.entryDate,
    receivedDate: batch.receivedDate || batch.entryDate,
    elapsedDays: Math.max(0, Math.floor(batch.diasTranscurridos ?? 0)),
    modalityLabel,
    totalUnits: Math.max(0, Math.floor(batch.totalUnits ?? 0)),
    orderedTotalUnits: Math.max(0, Math.floor(batch.orderedTotalUnits ?? batch.totalUnits ?? 0)),
    totalFactoryCost: safeNonNegAmount(batch.totalFactoryCost),
    totalFreightCost: safeNonNegAmount(batch.totalFreightCost),
    freightAdjustment: safeNumber(batch.freightAdjustment, 0),
    freightPerUnit: safeNonNegAmount(batch.freightPerUnit),
    totalLandedCost: safeNonNegAmount(batch.totalLandedCost),
    debitedFundLabel,
    items,
  };
}

export function buildReturnOrExchangeVoucher(
  record: ReturnExchangeRecord,
  options?: {
    operatorName?: string;
    bcvRate?: number;
  },
): ReturnRefundVoucherData | ExchangeItemVoucherData {
  const operatorName = resolveVoucherOperator(
    record.processedBy,
    record.operatorName,
    options?.operatorName,
  );
  const bcvRate =
    typeof options?.bcvRate === 'number' &&
    Number.isFinite(options.bcvRate) &&
    options.bcvRate > 0
      ? options.bcvRate
      : undefined;
  const shortId = (record.id || 'RET').slice(-6).toUpperCase();
  const invoiceReference = record.invoiceNumber?.trim() || 'Sin factura asociada';
  const customerName = record.customerName?.trim() || 'Cliente Mostrador';
  const returnedModel = `${record.returnedModelLabel} (${normalizeVersionDisplay(record.returnedVersion)})`;

  if (record.type === 'Devolución') {
    const refundedAmount = safeNonNegAmount(
      Math.abs(record.differenceUsd !== 0 ? record.differenceUsd : record.returnedTotal),
    );
    return {
      type: 'return_refund',
      receiptCode: `DEV-${shortId}`,
      createdAt: record.createdAt || new Date().toISOString(),
      operatorName,
      customerName,
      invoiceReference,
      returnedModelLabel: returnedModel,
      returnedSize: String(record.returnedSize),
      returnedQuantity: Math.max(1, Math.floor(record.returnedQuantity || 1)),
      returnedUnitPrice: safeNonNegAmount(record.returnedUnitPrice),
      refundedAmount,
      paymentMethod: record.paymentMethod || 'Efectivo ($)',
      bcvRate,
      reason: record.reason?.trim() || 'Devolución de mercancía',
    };
  }

  const replacementModel = `${record.replacementModelLabel || 'Prenda de reemplazo'} (${normalizeVersionDisplay(record.replacementVersion ?? 'Fans')})`;
  return {
    type: 'exchange_item',
    receiptCode: `CAM-${shortId}`,
    createdAt: record.createdAt || new Date().toISOString(),
    operatorName,
    customerName,
    invoiceReference,
    returnedModelLabel: returnedModel,
    returnedSize: String(record.returnedSize),
    returnedQuantity: Math.max(1, Math.floor(record.returnedQuantity || 1)),
    returnedTotal: safeNonNegAmount(record.returnedTotal),
    replacementModelLabel: replacementModel,
    replacementSize: String(record.replacementSize || record.returnedSize),
    replacementQuantity: Math.max(1, Math.floor(record.replacementQuantity || 1)),
    replacementTotal: safeNonNegAmount(record.replacementTotal),
    differenceUsd: safeNumber(record.differenceUsd, 0),
    paymentMethod: record.paymentMethod || 'Efectivo ($)',
    bcvRate,
    reason: record.reason?.trim() || 'Cambio de talla o modelo',
  };
}

export function buildCapitalInjectionVoucher(
  record: CapitalInjectionRecord,
  options?: {
    operatorName?: string;
    matrixParams?: MatrixConfigParams;
    resultingCashBalance?: number;
  },
): CapitalInjectionVoucherData {
  const shortId = (record.id || 'CAP').slice(-6).toUpperCase();
  const rawContributor = record.contributor?.trim() || 'Capital Externo';
  const contributor =
    rawContributor.toLowerCase() in PARTNER_FULL_NAMES
      ? formatFullPartnerName(rawContributor)
      : rawContributor;

  return {
    type: 'capital_injection',
    receiptCode: `CAP-${shortId}`,
    createdAt: record.createdAt || new Date().toISOString(),
    operatorName: resolveVoucherOperator(
      record.registeredBy,
      record.operatorName,
      options?.operatorName,
    ),
    contributor,
    concept: record.concept?.trim() || 'Inyección de capital operativo',
    amount: safeNonNegAmount(record.amount),
    paymentMethod: record.paymentMethod || 'Efectivo ($)',
    destination: record.destination,
    destinationLabel: getCapitalDestinationLabel(
      record.destination,
      options?.matrixParams,
    ),
    resultingCashBalance:
      options?.resultingCashBalance !== undefined
        ? safeNonNegAmount(options.resultingCashBalance)
        : undefined,
  };
}

export function buildPartnerPayoutVoucher(params: {
  receiptCode: string;
  createdAt: string;
  authorizedBy?: string;
  partnerName: string;
  concept: string;
  previousBalance?: number;
  paidAmount: number;
  remainingBalance?: number;
  paymentMethod?: string;
}): PartnerPayoutVoucherData {
  return {
    type: 'partner_payout',
    receiptCode: params.receiptCode,
    createdAt: params.createdAt,
    authorizedBy: resolveVoucherOperator(params.authorizedBy),
    partnerName: formatFullPartnerName(params.partnerName),
    concept: params.concept?.trim() || 'Pago de Dividendos',
    previousBalance:
      params.previousBalance !== undefined
        ? safeNonNegAmount(params.previousBalance)
        : undefined,
    paidAmount: safeNonNegAmount(params.paidAmount),
    remainingBalance:
      params.remainingBalance !== undefined
        ? safeNonNegAmount(params.remainingBalance)
        : undefined,
    paymentMethod: params.paymentMethod || 'Efectivo / Caja Física',
  };
}

export function buildCommissionPayoutVoucher(params: {
  receiptCode: string;
  createdAt: string;
  authorizedBy?: string;
  partnerName: string;
  previousBalance?: number;
  paidAmount: number;
  remainingBalance?: number;
  paymentMethod?: string;
  note?: string;
}): PartnerPayoutVoucherData {
  const cleanNote = params.note?.trim();
  const concept = cleanNote
    ? `Liquidación Comisión Venta 4% - Capa 2 (${cleanNote})`
    : 'Liquidación Comisión Venta 4% - Capa 2';
  return buildPartnerPayoutVoucher({
    receiptCode: params.receiptCode,
    createdAt: params.createdAt,
    authorizedBy: params.authorizedBy,
    partnerName: params.partnerName,
    concept,
    previousBalance: params.previousBalance,
    paidAmount: params.paidAmount,
    remainingBalance: params.remainingBalance,
    paymentMethod: params.paymentMethod || 'Efectivo ($)',
  });
}

export function buildPartnerReinvestmentVoucher(params: {
  receiptCode: string;
  createdAt: string;
  operatorName?: string;
  partnerName: string;
  reinvestedAmount: number;
  destinationFund: string;
  concept: string;
  updatedDetailLabel?: string;
}): PartnerReinvestmentVoucherData {
  return {
    type: 'partner_reinvestment',
    receiptCode: params.receiptCode,
    createdAt: params.createdAt,
    operatorName: resolveVoucherOperator(params.operatorName),
    partnerName: formatFullPartnerName(params.partnerName),
    reinvestedAmount: safeNonNegAmount(params.reinvestedAmount),
    destinationFund: params.destinationFund || 'Fondo de Reinversión 80%',
    concept: params.concept?.trim() || 'Reinversión de dividendos acumulados',
    updatedDetailLabel: params.updatedDetailLabel,
  };
}

export function buildExpenseVoucher(
  exp: OperatingExpenseRecord,
  options?: {
    recordedBy?: string;
    matrixParams?: MatrixConfigParams;
    resultingCashBalance?: number;
  },
): ExpenseVoucherData {
  const params = options?.matrixParams ?? DEFAULT_GENERAL_CONFIG.matrixParams;
  const displayCat =
    normalizeExpenseCategory(exp.category) ??
    exp.category ??
    'Gasto histórico acumulado';
  const debitedFundsLabel =
    exp.source === 'operatingFund'
      ? `Fondo Operativo ${params.operatingFundPct}%`
      : exp.source === 'growthReinvestment'
        ? `Fondo de Reinversión ${params.growthReinvestmentPct}%`
        : exp.source === 'replacement'
          ? 'Fondo de Reposición'
          : exp.source === 'dividends'
            ? 'Reparto Dividendos'
            : 'Caja General (Prorrateo)';

  const isBridgeSource =
    exp.source === 'replacement' || exp.source === 'growthReinvestment';
  const deficitClean = safeNonNegAmount(exp.deficitCoveredByFunds);
  const bridgeOrOverdraftDetail =
    deficitClean > 0
      ? isBridgeSource
        ? `Regla Puente Reposición ↔ Reinversión aplicada: excedente de ${formatUSD(deficitClean)} cubierto por el fondo hermano / fondos activos.`
        : `Sobregiro proporcional aplicado: ${formatUSD(deficitClean)} cubierto desde fondos activos.`
      : undefined;

  return {
    type: 'expense',
    receiptCode: `EGR-${(exp.id || 'GASTO').slice(-6).toUpperCase()}`,
    createdAt: exp.createdAt || new Date().toISOString(),
    recordedBy: resolveVoucherOperator(
      exp.registeredBy,
      exp.operatorName,
      options?.recordedBy,
    ),
    concept: exp.concept?.trim() || 'Egreso operativo',
    category: displayCat,
    amount: safeNonNegAmount(exp.amount),
    paymentMethod: exp.paymentMethod || 'Efectivo ($)',
    debitedFundsLabel,
    bridgeOrOverdraftDetail,
    resultingCashBalance:
      options?.resultingCashBalance !== undefined
        ? safeNonNegAmount(options.resultingCashBalance)
        : undefined,
  };
}

export function buildSaleVoucherSummary(sale: SaleRecord): SaleVoucherSummary {
  const invoiceCode = sale.invoiceNumber?.trim() || `#${sale.id.slice(-4).toUpperCase()}`;
  const finalPrice = safeNonNegAmount(sale.finalPrice);
  const paidAmount =
    sale.paymentStatus === 'Cobrado'
      ? finalPrice
      : safeNonNegAmount(sale.paidAmount);
  const pendingBalance = safeNonNegAmount(finalPrice - paidAmount);
  const totalUnits =
    sale.items && sale.items.length > 0
      ? sale.items.reduce((sum, line) => sum + Math.max(0, Math.floor(line.quantity || 0)), 0)
      : Math.max(1, Math.floor(sale.quantity || 1));

  return {
    invoiceCode,
    customerName: sale.customerName?.trim() || 'Cliente Mostrador',
    registeredBy: resolveVoucherOperator(
      sale.createdBy,
      sale.operatorName,
      sale.userName,
    ),
    finalPrice,
    paidAmount,
    pendingBalance,
    totalUnits,
    filename: `${invoiceCode.replace(/^#/, 'Factura-')}.jpg`,
  };
}

export function buildSaleVoucher(
  sale: SaleRecord,
  options?: {
    bcvRate?: number;
    operatorFallback?: string;
    forceVoided?: boolean;
    forceConvertedToCredit?: boolean;
  },
): SaleVoucherData {
  const invoiceCode = sale.invoiceNumber?.trim() || `#${sale.id.slice(-4).toUpperCase()}`;
  const finalPrice = safeNonNegAmount(sale.finalPrice);
  const returnedAmount = safeNonNegAmount(sale.returnedAmount);
  const netTotal = safeNonNegAmount(Math.max(0, finalPrice - returnedAmount));
  const isCredit = sale.paymentStatus === 'Pendiente';
  const paidAmount =
    sale.paidAmount !== undefined
      ? safeNonNegAmount(sale.paidAmount)
      : isCredit
        ? 0
        : netTotal;
  const pendingBalance = isCredit ? safeNonNegAmount(Math.max(0, netTotal - paidAmount)) : 0;

  const items: SaleVoucherItemLine[] =
    sale.items && sale.items.length > 0
      ? sale.items.map((line) => {
          const qty = Math.max(1, Math.floor(line.quantity || 1));
          const sub = safeNonNegAmount(line.subtotal);
          const unit =
            typeof line.unitPrice === 'number' && Number.isFinite(line.unitPrice)
              ? safeNonNegAmount(line.unitPrice)
              : safeNonNegAmount(qty > 0 ? sub / qty : sub);
          return {
            modelLabel: line.modelLabel || sale.modelLabel || 'Franela X4SPORT',
            version: normalizeVersionDisplay(line.version || sale.version),
            size: String(line.size || sale.size || 'M'),
            quantity: qty,
            unitPrice: unit,
            subtotal: sub,
            discountLabel: line.discountLabel,
          };
        })
      : [
          {
            modelLabel: sale.modelLabel || 'Franela X4SPORT',
            version: normalizeVersionDisplay(sale.version),
            size: String(sale.size || 'M'),
            quantity: Math.max(1, Math.floor(sale.quantity || 1)),
            unitPrice: safeNonNegAmount(
              Math.max(1, Math.floor(sale.quantity || 1)) > 0
                ? finalPrice / Math.max(1, Math.floor(sale.quantity || 1))
                : finalPrice,
            ),
            subtotal: finalPrice,
          },
        ];

  const bcvRate =
    typeof options?.bcvRate === 'number' &&
    Number.isFinite(options.bcvRate) &&
    options.bcvRate > 0
      ? options.bcvRate
      : undefined;

  return {
    type: 'sale',
    receiptCode: invoiceCode,
    invoiceNumber: invoiceCode,
    saleDate: sale.saleDate,
    createdAt: sale.createdAt || new Date().toISOString(),
    operatorName: resolveVoucherOperator(
      sale.createdBy,
      sale.operatorName,
      sale.userName,
      options?.operatorFallback,
    ),
    seller: sale.seller || 'Sin Asignar',
    customerName: sale.customerName?.trim() || sale.debtorName?.trim() || 'Cliente Mostrador',
    customerPhone: sale.customerPhone?.trim() || undefined,
    customerCity: sale.customerCity?.trim() || undefined,
    paymentStatus: sale.paymentStatus,
    paymentMethod: sale.paymentMethod || 'Efectivo ($)',
    paymentSplits: sale.paymentSplits,
    finalPrice,
    returnedAmount,
    paidAmount,
    pendingBalance,
    isVoided: Boolean(sale.voided || options?.forceVoided),
    voidReason: sale.voidReason?.trim() || undefined,
    convertedToCredit: Boolean(sale.convertedToCreditAt || options?.forceConvertedToCredit),
    bcvRate,
    items,
  };
}

/**
 * Construye AL VUELO (100% puro y sin efectos secundarios) un comprobante dinámico 1:1
 * a partir del registro existente en `warehouseMovements`.
 * No persiste copias estáticas, base64 ni registros espejo en Firebase.
 */
export function buildWarehouseTransferVoucher(
  movement: WarehouseMovementRecord,
  options?: {
    warehouses?: readonly WarehouseRecord[];
    inventory?: readonly InventoryItem[];
    operatorFallback?: string;
  },
): WarehouseTransferVoucherData {
  const whMap = new Map<string, string>();
  for (const w of options?.warehouses ?? []) {
    whMap.set(w.id, w.name);
  }
  const invMap = new Map<string, InventoryItem>();
  for (const it of options?.inventory ?? []) {
    invMap.set(it.id, it);
  }

  const originWarehouseId = movement.warehouseId;
  const destinationWarehouseId = movement.targetWarehouseId || '';
  const originWarehouseName =
    movement.originWarehouseName?.trim() ||
    whMap.get(originWarehouseId) ||
    originWarehouseId;
  const destinationWarehouseName =
    movement.destinationWarehouseName?.trim() ||
    (destinationWarehouseId ? whMap.get(destinationWarehouseId) : undefined) ||
    destinationWarehouseId ||
    'No especificado';

  const items: WarehouseTransferVoucherItem[] =
    movement.items && movement.items.length > 0
      ? movement.items.map((line) => {
          const rawVer = line.version || invMap.get(line.skuId)?.version;
          return {
            skuId: line.skuId,
            team: line.team,
            modelLabel: line.modelLabel || invMap.get(line.skuId)?.model || line.skuId,
            version: rawVer
              ? normalizeVersionDisplay(rawVer as 'Player' | 'Fan' | 'Retro')
              : '—',
            size: line.size || invMap.get(line.skuId)?.size || '—',
            quantity: Math.max(1, Math.floor(Number(line.quantity) || 1)),
          };
        })
      : (() => {
          const sku = invMap.get(movement.skuId);
          return [
            {
              skuId: movement.skuId,
              team: sku?.team,
              modelLabel: sku?.model || movement.skuId,
              version: sku?.version ? normalizeVersionDisplay(sku.version) : '—',
              size: sku?.size || '—',
              quantity: Math.max(1, Math.floor(Number(movement.quantity) || 1)),
            },
          ];
        })();

  const totalUnits = items.reduce((sum, it) => sum + it.quantity, 0);
  const shortId = movement.id
    .replace(/^wmov-/, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-6)
    .toUpperCase();

  return {
    type: 'warehouse_transfer',
    movementId: movement.id,
    receiptCode: `TRS-${shortId || 'MOV'}`,
    clientOperationId: movement.clientOperationId || movement.id,
    createdAt: movement.createdAt,
    operatorName: resolveVoucherOperator(
      movement.createdBy,
      options?.operatorFallback,
    ),
    originWarehouseId,
    originWarehouseName,
    destinationWarehouseId,
    destinationWarehouseName,
    ...(movement.note?.trim() ? { note: movement.note.trim() } : {}),
    totalUnits,
    items,
  };
}
