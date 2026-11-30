import type {
  AppState,
  AuditMovement,
  CapitalInjectionRecord,
  InventoryAdjustmentRecord,
  MatrixConfigParams,
  OperatingExpenseRecord,
  PurchaseBatchRecord,
  PurchaseRecord,
  ReceivableItem,
  ReturnExchangeRecord,
  SaleRecord,
} from '../types/erp';
import {
  detectExpenseCategoryFromDescription,
  normalizeVersionDisplay,
  round2,
} from './finance';
import {
  buildCapitalInjectionVoucher,
  buildCxcPaymentVoucher,
  buildExpenseVoucher,
  buildPartnerPayoutVoucher,
  buildPartnerReinvestmentVoucher,
  buildPurchaseVoucher,
  buildReturnOrExchangeVoucher,
  buildSaleVoucher,
  formatFullPartnerName,
  resolveVoucherOperator,
  safeNonNegAmount,
  safeNumber,
  type AdminMovementVoucherData,
  type PurchaseDirectVoucherData,
  type VoucherReceiptData,
} from './voucherBuilders';

export interface MovementVoucherResolverOptions {
  matrixParams?: MatrixConfigParams;
  fallbackOperator?: string;
}

export interface InventoryMovementVoucherSource {
  id: string;
  timestamp: string;
  dateStr: string;
  category: 'compra' | 'venta' | 'devolucion' | 'ajuste';
  typeLabel: string;
  reference: string;
  productTeam: string;
  version: string;
  size: string;
  flow: 'Entrada' | 'Salida';
  signedUnits: number;
  unitAmountUsd: number;
  totalAmountUsd: number;
  counterpartyOrReason: string;
  responsible: string;
  status: string;
  isVoided?: boolean;
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseTsMs(iso?: string): number {
  if (!iso) return Number.NaN;
  return Date.parse(iso);
}

function closestByTime<T>(
  candidates: T[],
  targetIso: string,
  getTs: (item: T) => string | undefined,
  maxDiffMs = 180_000,
): T | undefined {
  if (candidates.length === 0) return undefined;
  const targetMs = parseTsMs(targetIso);
  if (!Number.isFinite(targetMs)) return candidates[0];

  let best: T | undefined;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const item of candidates) {
    const ms = parseTsMs(getTs(item));
    if (!Number.isFinite(ms)) continue;
    const diff = Math.abs(ms - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = item;
    }
  }
  if (best && bestDiff <= maxDiffMs) {
    return best;
  }
  return undefined;
}

function extractInvoiceCode(description: string): string | null {
  const match = /(#\d{2,6}|FAC-\d{2,6})/i.exec(description);
  return match ? match[1].toUpperCase() : null;
}

function extractPartnerFromDescription(description: string): string {
  const lower = normalizeText(description);
  if (lower.includes('jesus')) return 'Jesús';
  if (lower.includes('josue')) return 'Josué';
  if (lower.includes('gabriel')) return 'Gabriel';
  if (lower.includes('capital externo') || lower.includes('externo')) {
    return 'Capital Externo';
  }
  return 'X4SPORT';
}

function getBcvRate(state: AppState): number | undefined {
  const bcv = state.exchangeRates?.bcv;
  return typeof bcv === 'number' && Number.isFinite(bcv) && bcv > 0
    ? bcv
    : undefined;
}

function shortCode(prefix: string, rawId?: string): string {
  const clean = (rawId ?? '').replace(/[^a-zA-Z0-9]/g, '');
  const tail = (clean || 'DOC').slice(-6).toUpperCase();
  return `${prefix}-${tail}`;
}

function buildAdjustmentVoucher(
  adj: InventoryAdjustmentRecord,
  movActor?: string,
): AdminMovementVoucherData {
  const isUncross = adj.adjustmentType === 'descruce';
  const operatorName = resolveVoucherOperator(movActor, adj.userName);
  const deltaLabel = adj.delta >= 0 ? `+${adj.delta}` : `${adj.delta}`;
  const fifoLoss = safeNonNegAmount(adj.fifoLossCost);

  return {
    type: 'admin_movement',
    subType: 'adjustment',
    receiptCode: shortCode('AJU', adj.id),
    createdAt: adj.createdAt || new Date().toISOString(),
    operatorName,
    headerTitle: isUncross
      ? 'COMPROBANTE DE DESCRUCE DE INVENTARIO'
      : 'COMPROBANTE DE AJUSTE DE INVENTARIO',
    modalLabel: `${isUncross ? 'Descruce' : 'Ajuste'} · ${adj.modelLabel} (${adj.size})`,
    statusBadge: isUncross
      ? 'DESCRUCE FIFO AUDITADO'
      : adj.delta >= 0
        ? `ENTRADA MANUAL (${deltaLabel} UDS)`
        : `SALIDA MANUAL (${deltaLabel} UDS)`,
    badgeTone: isUncross ? 'sky' : adj.delta >= 0 ? 'emerald' : 'amber',
    signedAmount: fifoLoss > 0 ? -fifoLoss : 0,
    amountLabel: fifoLoss > 0 ? 'Merma / Costo FIFO' : 'Impacto Financiero',
    reference: shortCode('AJU', adj.id),
    description: adj.reason?.trim() || 'Ajuste operativo de inventario',
    details: [
      {
        label: 'Tipo de ajuste',
        value: isUncross
          ? 'Descruce entre tallas/modelos'
          : adj.delta >= 0
            ? 'Entrada de stock'
            : 'Salida / Merma de stock',
      },
      {
        label: 'Modo auditoría',
        value: adj.auditMode || 'manual',
      },
    ],
    itemSummary: {
      modelLabel: adj.modelLabel,
      version: normalizeVersionDisplay(adj.version),
      size: String(adj.size),
      deltaUnits: adj.delta,
      previousStock: adj.previousStock,
      newStock: adj.newStock,
      targetInfo: adj.targetModelLabel
        ? `Destino compensado: +${Math.abs(adj.delta)}x ${adj.targetModelLabel} (${normalizeVersionDisplay(adj.targetVersion ?? adj.version)} · Talla ${adj.targetSize || adj.size})`
        : undefined,
    },
  };
}

function buildLegacyPurchaseVoucher(
  pur: PurchaseRecord,
  operatorFallback?: string,
): PurchaseDirectVoucherData {
  const qty = Math.max(1, Math.floor(pur.quantity || 1));
  const unit = safeNonNegAmount(pur.unitCostWithFreight);
  const total = safeNonNegAmount(pur.totalCost || qty * unit);
  return {
    type: 'purchase_direct',
    receiptCode: shortCode('CMP', pur.id),
    createdAt: pur.createdAt || new Date().toISOString(),
    operatorName: resolveVoucherOperator(operatorFallback),
    referenceName: `${pur.model || pur.team} (${pur.size})`,
    receivedDate: (pur.createdAt || new Date().toISOString()).slice(0, 10),
    shippingType: 'Directo / Inventario',
    totalUnits: qty,
    totalPaid: total,
    debitedFundLabel: 'Fondo de Reposición / Caja',
    items: [
      {
        modelLabel: `${pur.model || pur.team} (${normalizeVersionDisplay(pur.version)})`,
        size: String(pur.size),
        quantity: qty,
        unitCost: unit,
        landedUnitCost: unit,
        subtotal: total,
      },
    ],
  };
}

function findMatchingSale(
  movement: AuditMovement,
  sales: SaleRecord[],
): SaleRecord | undefined {
  const invCode = extractInvoiceCode(movement.description);
  if (invCode) {
    const byInvoice = sales.filter(
      (s) => normalizeText(s.invoiceNumber) === normalizeText(invCode),
    );
    if (byInvoice.length === 1) return byInvoice[0];
    if (byInvoice.length > 1) {
      return (
        closestByTime(byInvoice, movement.createdAt, (s) =>
          movement.type === 'sale_void'
            ? s.voidedAt || s.createdAt
            : movement.type === 'sale_to_cxc'
              ? s.convertedToCreditAt || s.createdAt
              : s.createdAt,
        ) ?? byInvoice[0]
      );
    }
  }

  const absAmt = Math.abs(safeNumber(movement.amount));
  const descNorm = normalizeText(movement.description);
  const candidates = sales.filter((s) => {
    const customerMatch =
      s.customerName && descNorm.includes(normalizeText(s.customerName));
    const amtMatch =
      absAmt > 0 &&
      (Math.abs(s.finalPrice - absAmt) < 0.05 ||
        Math.abs((s.paidAmount ?? 0) - absAmt) < 0.05);
    return customerMatch || amtMatch;
  });

  return closestByTime(
    candidates.length > 0 ? candidates : sales,
    movement.createdAt,
    (s) =>
      movement.type === 'sale_void'
        ? s.voidedAt || s.createdAt
        : movement.type === 'sale_to_cxc'
          ? s.convertedToCreditAt || s.createdAt
          : s.createdAt,
    120_000,
  );
}

function findMatchingReceivableAndInstallment(
  movement: AuditMovement,
  erpState: AppState,
): {
  receivable?: ReceivableItem;
  previousBalance: number;
  remainingBalance: number;
  paymentMethod: string;
  operatorName?: string;
} {
  const paidAmount = safeNonNegAmount(Math.abs(movement.amount));
  const allRecs = [
    ...(erpState.receivables ?? []),
    ...(erpState.settledReceivables ?? []),
  ];
  const descNorm = normalizeText(movement.description);
  const invCode = extractInvoiceCode(movement.description);

  const matchingRecs = allRecs.filter((r) => {
    if (r.debtor && descNorm.includes(normalizeText(r.debtor))) return true;
    if (invCode && r.note && normalizeText(r.note).includes(normalizeText(invCode))) {
      return true;
    }
    return false;
  });

  const pool = matchingRecs.length > 0 ? matchingRecs : allRecs;
  const targetMs = parseTsMs(movement.createdAt);

  let bestRec: ReceivableItem | undefined;
  let bestInstIdx = -1;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (const rec of pool) {
    const insts = rec.installments ?? [];
    for (let i = 0; i < insts.length; i += 1) {
      const inst = insts[i];
      if (paidAmount > 0 && Math.abs(inst.amount - paidAmount) > 0.05) continue;
      const ms = parseTsMs(inst.createdAt);
      const diff =
        Number.isFinite(ms) && Number.isFinite(targetMs)
          ? Math.abs(ms - targetMs)
          : 999_999;
      if (diff < bestDiff) {
        bestDiff = diff;
        bestRec = rec;
        bestInstIdx = i;
      }
    }
  }

  if (bestRec && bestInstIdx >= 0 && bestDiff <= 180_000) {
    const insts = bestRec.installments ?? [];
    const inst = insts[bestInstIdx];
    const originalTotal = safeNonNegAmount(
      bestRec.originalAmount ?? bestRec.amount + (bestRec.paidAmount ?? 0),
    );
    const paidBefore = insts
      .slice(0, bestInstIdx)
      .reduce((sum, item) => sum + safeNonNegAmount(item.amount), 0);
    const previousBalance = safeNonNegAmount(Math.max(paidAmount, originalTotal - paidBefore));
    const remainingBalance = safeNonNegAmount(Math.max(0, previousBalance - paidAmount));
    return {
      receivable: bestRec,
      previousBalance,
      remainingBalance,
      paymentMethod: inst.paymentMethod || bestRec.paymentMethod || 'Efectivo ($)',
      operatorName: inst.collectedBy || inst.operatorName || bestRec.lastCollectedBy,
    };
  }

  const fallbackRec =
    closestByTime(
      pool,
      movement.createdAt,
      (r) => r.settledAt || r.createdAt,
      180_000,
    ) ?? matchingRecs[0];

  if (fallbackRec) {
    const remainingBalance = safeNonNegAmount(fallbackRec.amount);
    const previousBalance = safeNonNegAmount(remainingBalance + paidAmount);
    return {
      receivable: fallbackRec,
      previousBalance,
      remainingBalance,
      paymentMethod: fallbackRec.paymentMethod || 'Efectivo ($)',
      operatorName: fallbackRec.lastCollectedBy,
    };
  }

  return {
    receivable: undefined,
    previousBalance: paidAmount,
    remainingBalance: 0,
    paymentMethod: 'Efectivo ($)',
    operatorName: undefined,
  };
}

function findMatchingBatch(
  movement: AuditMovement,
  batches: PurchaseBatchRecord[],
): PurchaseBatchRecord | undefined {
  const descNorm = normalizeText(movement.description);
  const absAmt = Math.abs(safeNumber(movement.amount));

  const byRef = batches.filter(
    (b) => b.referenceName && descNorm.includes(normalizeText(b.referenceName)),
  );
  if (byRef.length === 1) return byRef[0];
  if (byRef.length > 1) {
    return (
      closestByTime(byRef, movement.createdAt, (b) => b.receivedAt || b.createdAt) ??
      byRef[0]
    );
  }

  const byAmount = batches.filter(
    (b) =>
      absAmt > 0 &&
      (Math.abs(b.totalLandedCost - absAmt) < 0.05 ||
        Math.abs(b.totalFactoryCost - absAmt) < 0.05 ||
        Math.abs(b.totalFreightCost - absAmt) < 0.05),
  );
  return closestByTime(
    byAmount.length > 0 ? byAmount : batches,
    movement.createdAt,
    (b) => b.receivedAt || b.createdAt,
    180_000,
  );
}

export function resolveVoucherFromMovement(
  movement: AuditMovement,
  erpState: AppState,
  options?: MovementVoucherResolverOptions,
): VoucherReceiptData {
  const movActor =
    movement.registeredBy ||
    movement.operatorName ||
    movement.performedBy ||
    options?.fallbackOperator;
  const resolvedActor = resolveVoucherOperator(movActor);
  const createdAt = movement.createdAt || new Date().toISOString();
  const bcvRate = getBcvRate(erpState);
  const desc = movement.description?.trim() || 'Operación registrada en X4SPORT ERP';
  const signedAmount = safeNumber(movement.amount, 0);
  const absAmount = safeNonNegAmount(Math.abs(signedAmount));

  switch (movement.type) {
    case 'sale':
    case 'sale_void':
    case 'sale_to_cxc': {
      const matchedSale = findMatchingSale(movement, erpState.sales ?? []);
      if (matchedSale) {
        return buildSaleVoucher(matchedSale, {
          bcvRate,
          operatorFallback: movActor,
          forceVoided: movement.type === 'sale_void',
          forceConvertedToCredit: movement.type === 'sale_to_cxc',
        });
      }
      const invCode = extractInvoiceCode(desc) || shortCode('FAC', movement.id);
      const isVoided = movement.type === 'sale_void';
      const isCredit = movement.type === 'sale_to_cxc' || normalizeText(desc).includes('credito');
      return {
        type: 'sale',
        receiptCode: invCode,
        invoiceNumber: invCode,
        createdAt,
        operatorName: resolvedActor,
        seller: extractPartnerFromDescription(desc) !== 'X4SPORT'
          ? extractPartnerFromDescription(desc)
          : 'Sin Asignar',
        customerName: 'Cliente X4SPORT',
        paymentStatus: isCredit ? 'Pendiente' : 'Cobrado',
        paymentMethod: 'Efectivo ($)',
        finalPrice: absAmount,
        returnedAmount: 0,
        paidAmount: isVoided || isCredit ? 0 : absAmount,
        pendingBalance: isCredit ? absAmount : 0,
        isVoided,
        convertedToCredit: movement.type === 'sale_to_cxc',
        bcvRate,
        items: [
          {
            modelLabel: desc,
            version: 'X4SPORT',
            size: 'N/A',
            quantity: 1,
            unitPrice: absAmount,
            subtotal: absAmount,
          },
        ],
      };
    }

    case 'collection': {
      const match = findMatchingReceivableAndInstallment(movement, erpState);
      const synthRec: ReceivableItem = match.receivable ?? {
        id: movement.id || 'cxc-mov',
        debtor: 'Cliente CxC',
        amount: match.remainingBalance,
        originalAmount: match.previousBalance,
        paidAmount: absAmount,
        createdAt,
        note: desc,
      };
      return buildCxcPaymentVoucher(erpState, synthRec, {
        receiptCode: shortCode('CXC', movement.id),
        createdAt,
        operatorName: resolveVoucherOperator(movActor, match.operatorName),
        previousBalance: match.previousBalance,
        paidAmount: absAmount,
        remainingBalance: match.remainingBalance,
        paymentMethod: match.paymentMethod,
      });
    }

    case 'purchase': {
      const matchedBatch = findMatchingBatch(movement, erpState.purchaseBatches ?? []);
      if (matchedBatch) {
        return buildPurchaseVoucher(matchedBatch, movActor);
      }

      const matchedLegacy = closestByTime(
        erpState.purchases ?? [],
        createdAt,
        (p) => p.createdAt,
        120_000,
      );
      if (matchedLegacy) {
        return buildLegacyPurchaseVoucher(matchedLegacy, movActor);
      }

      return {
        type: 'purchase_direct',
        receiptCode: shortCode('CMP', movement.id),
        createdAt,
        operatorName: resolvedActor,
        referenceName: desc,
        receivedDate: createdAt.slice(0, 10),
        shippingType: normalizeText(desc).includes('maritim') ? 'Marítimo' : 'Aéreo',
        totalUnits: 0,
        totalPaid: absAmount,
        debitedFundLabel: 'Fondo de Reposición / Caja',
        usdtRate: erpState.exchangeRates?.usdt,
        items: [
          {
            modelLabel: desc,
            size: 'Lote',
            quantity: 1,
            unitCost: absAmount,
            landedUnitCost: absAmount,
            subtotal: absAmount,
          },
        ],
      };
    }

    case 'return_exchange': {
      const returns = erpState.returns ?? [];
      const invCode = extractInvoiceCode(desc);
      const byInv = invCode
        ? returns.filter(
            (r) => normalizeText(r.invoiceNumber) === normalizeText(invCode),
          )
        : returns;
      const matchedReturn: ReturnExchangeRecord | undefined =
        closestByTime(byInv.length > 0 ? byInv : returns, createdAt, (r) => r.createdAt) ??
        (byInv.length === 1 ? byInv[0] : undefined);

      if (matchedReturn) {
        return buildReturnOrExchangeVoucher(matchedReturn, {
          operatorName: movActor,
          bcvRate,
        });
      }

      const isExchange = normalizeText(desc).includes('cambio');
      if (isExchange) {
        return {
          type: 'exchange_item',
          receiptCode: shortCode('CAM', movement.id),
          createdAt,
          operatorName: resolvedActor,
          customerName: 'Cliente X4SPORT',
          invoiceReference: invCode || 'Sin factura asociada',
          returnedModelLabel: 'Prenda devuelta',
          returnedSize: 'N/A',
          returnedQuantity: 1,
          returnedTotal: 0,
          replacementModelLabel: 'Prenda reemplazo',
          replacementSize: 'N/A',
          replacementQuantity: 1,
          replacementTotal: absAmount,
          differenceUsd: signedAmount,
          paymentMethod: 'Efectivo ($)',
          bcvRate,
          reason: desc,
        };
      }

      return {
        type: 'return_refund',
        receiptCode: shortCode('DEV', movement.id),
        createdAt,
        operatorName: resolvedActor,
        customerName: 'Cliente X4SPORT',
        invoiceReference: invCode || 'Sin factura asociada',
        returnedModelLabel: desc,
        returnedSize: 'N/A',
        returnedQuantity: 1,
        returnedUnitPrice: absAmount,
        refundedAmount: absAmount,
        paymentMethod: 'Efectivo ($)',
        bcvRate,
        reason: desc,
      };
    }

    case 'expense': {
      const expenses = erpState.operatingExpenses ?? [];
      const byMatch = expenses.filter(
        (e) =>
          Math.abs(e.amount - absAmount) < 0.05 ||
          (e.concept && normalizeText(desc).includes(normalizeText(e.concept))),
      );
      const matchedExpense: OperatingExpenseRecord | undefined =
        closestByTime(
          byMatch.length > 0 ? byMatch : expenses,
          createdAt,
          (e) => e.createdAt,
          180_000,
        ) ?? (byMatch.length === 1 ? byMatch[0] : undefined);

      if (matchedExpense) {
        return buildExpenseVoucher(matchedExpense, {
          recordedBy: movActor,
          matrixParams: options?.matrixParams,
        });
      }

      return buildExpenseVoucher(
        {
          id: movement.id || 'exp-mov',
          concept: desc,
          category:
            detectExpenseCategoryFromDescription(desc)?.category ??
            'Logística/Producción',
          amount: absAmount,
          source: 'cashOnHand',
          paymentMethod: 'Efectivo ($)',
          createdAt,
          registeredBy: movActor,
        },
        {
          recordedBy: movActor,
          matrixParams: options?.matrixParams,
        },
      );
    }

    case 'capital_injection': {
      const injections = erpState.capitalInjections ?? [];
      const byMatch = injections.filter(
        (c) =>
          Math.abs(c.amount - absAmount) < 0.05 ||
          (c.concept && normalizeText(desc).includes(normalizeText(c.concept))),
      );
      const matchedInj: CapitalInjectionRecord | undefined =
        closestByTime(
          byMatch.length > 0 ? byMatch : injections,
          createdAt,
          (c) => c.createdAt,
          180_000,
        ) ?? (byMatch.length === 1 ? byMatch[0] : undefined);

      if (matchedInj) {
        return buildCapitalInjectionVoucher(matchedInj, {
          operatorName: movActor,
          matrixParams: options?.matrixParams,
        });
      }

      return buildCapitalInjectionVoucher(
        {
          id: movement.id || 'cap-mov',
          contributor: extractPartnerFromDescription(desc),
          concept: desc,
          amount: absAmount,
          paymentMethod: 'Efectivo ($)',
          destination: 'cashOnly',
          createdAt,
          registeredBy: movActor,
        },
        {
          operatorName: movActor,
          matrixParams: options?.matrixParams,
        },
      );
    }

    case 'dividend_withdrawal': {
      return buildPartnerPayoutVoucher({
        receiptCode: shortCode('PAG', movement.id),
        createdAt,
        authorizedBy: movActor,
        partnerName: extractPartnerFromDescription(desc),
        concept: desc || 'Retiro de Dividendos',
        paidAmount: absAmount,
        paymentMethod: 'Efectivo / Caja Física',
      });
    }

    case 'reinvestment': {
      const growthPct = options?.matrixParams?.growthReinvestmentPct ?? 80;
      return buildPartnerReinvestmentVoucher({
        receiptCode: shortCode('REI', movement.id),
        createdAt,
        operatorName: movActor,
        partnerName: extractPartnerFromDescription(desc),
        reinvestedAmount: absAmount,
        destinationFund: `Fondo de Reinversión ${growthPct}%`,
        concept: desc || 'Reinversión de dividendos acumulados',
      });
    }

    case 'adjustment': {
      const adjustments = erpState.inventoryAdjustments ?? [];
      const matchedAdj = closestByTime(
        adjustments,
        createdAt,
        (a) => a.createdAt,
        180_000,
      );
      if (matchedAdj && normalizeText(desc).includes(normalizeText(matchedAdj.modelLabel))) {
        return buildAdjustmentVoucher(matchedAdj, movActor);
      }
      return {
        type: 'admin_movement',
        subType: 'adjustment',
        receiptCode: shortCode('AJU', movement.id),
        createdAt,
        operatorName: resolvedActor,
        headerTitle: 'COMPROBANTE DE AJUSTE OPERATIVO',
        modalLabel: `Ajuste · ${shortCode('AJU', movement.id)}`,
        statusBadge: 'AJUSTE AUDITADO DE SISTEMA',
        badgeTone: 'amber',
        signedAmount,
        amountLabel: 'Impacto en Caja / Costo',
        reference: shortCode('AJU', movement.id),
        description: desc,
        details: [
          {
            label: 'Clasificación',
            value: 'Ajuste administrativo / Inventario',
          },
        ],
      };
    }

    case 'reconciliation': {
      return {
        type: 'admin_movement',
        subType: 'reconciliation',
        receiptCode: shortCode('ARQ', movement.id),
        createdAt,
        operatorName: resolvedActor,
        headerTitle: 'COMPROBANTE DE ARQUEO DE CAJA',
        modalLabel: `Arqueo de Caja · ${shortCode('ARQ', movement.id)}`,
        statusBadge:
          signedAmount === 0
            ? 'ARQUEO CUADRADO ($0.00 DIFERENCIA)'
            : signedAmount > 0
              ? 'ARQUEO CON SOBRANTE EN CAJA'
              : 'ARQUEO CON FALTANTE EN CAJA',
        badgeTone: signedAmount === 0 ? 'emerald' : signedAmount > 0 ? 'sky' : 'amber',
        signedAmount,
        amountLabel: 'Diferencia Conciliada en Caja',
        reference: shortCode('ARQ', movement.id),
        description: desc,
        details: [
          {
            label: 'Operación',
            value: 'Arqueo y conciliación de caja física',
          },
        ],
      };
    }

    case 'funds_sync': {
      return {
        type: 'admin_movement',
        subType: 'funds_sync',
        receiptCode: shortCode('SYN', movement.id),
        createdAt,
        operatorName: resolvedActor,
        headerTitle: 'COMPROBANTE DE SINCRONIZACIÓN DE FONDOS',
        modalLabel: `Sincronización · ${shortCode('SYN', movement.id)}`,
        statusBadge: 'ASIGNACIÓN DE CAJA LIBRE A FONDOS',
        badgeTone: 'sky',
        signedAmount,
        amountLabel: 'Monto Sincronizado',
        reference: shortCode('SYN', movement.id),
        description: desc,
        details: [
          {
            label: 'Operación',
            value: 'Sincronización de excedente hacia fondos',
          },
        ],
      };
    }

    default: {
      return {
        type: 'admin_movement',
        subType: 'generic',
        receiptCode: shortCode('MOV', movement.id),
        createdAt,
        operatorName: resolvedActor,
        headerTitle: 'COMPROBANTE DE MOVIMIENTO OPERATIVO',
        modalLabel: `Movimiento · ${shortCode('MOV', movement.id)}`,
        statusBadge: 'MOVIMIENTO AUDITADO X4SPORT',
        badgeTone: 'slate',
        signedAmount,
        amountLabel: 'Monto del Movimiento',
        reference: shortCode('MOV', movement.id),
        description: desc,
        details: [
          {
            label: 'Tipo de registro',
            value: String(movement.type || 'Operación'),
          },
        ],
      };
    }
  }
}

export function resolveVoucherFromInventoryMovement(
  invMov: InventoryMovementVoucherSource,
  erpState: AppState,
  options?: MovementVoucherResolverOptions,
): VoucherReceiptData {
  const bcvRate = getBcvRate(erpState);
  const movActor = invMov.responsible || options?.fallbackOperator;

  if (invMov.category === 'compra') {
    const matchedBatch = (erpState.purchaseBatches ?? []).find((b) =>
      invMov.id.startsWith(`mov-compra-batch-${b.id}-`),
    );
    if (matchedBatch) {
      return buildPurchaseVoucher(matchedBatch, movActor);
    }

    const matchedLegacy = (erpState.purchases ?? []).find(
      (p) => invMov.id === `mov-compra-leg-${p.id}`,
    );
    if (matchedLegacy) {
      return buildLegacyPurchaseVoucher(matchedLegacy, movActor);
    }

    return {
      type: 'purchase_direct',
      receiptCode: shortCode('CMP', invMov.id),
      createdAt: invMov.timestamp || new Date().toISOString(),
      operatorName: resolveVoucherOperator(movActor),
      referenceName: invMov.reference || invMov.productTeam,
      receivedDate: invMov.dateStr || (invMov.timestamp || new Date().toISOString()).slice(0, 10),
      shippingType: 'Bodega FIFO',
      totalUnits: Math.abs(invMov.signedUnits),
      totalPaid: safeNonNegAmount(invMov.totalAmountUsd),
      debitedFundLabel: 'Fondo de Reposición / Caja',
      items: [
        {
          modelLabel: `${invMov.productTeam} (${invMov.version})`,
          size: invMov.size,
          quantity: Math.max(1, Math.abs(invMov.signedUnits)),
          unitCost: safeNonNegAmount(invMov.unitAmountUsd),
          landedUnitCost: safeNonNegAmount(invMov.unitAmountUsd),
          subtotal: safeNonNegAmount(invMov.totalAmountUsd),
        },
      ],
    };
  }

  if (invMov.category === 'venta') {
    const matchedSale = (erpState.sales ?? []).find(
      (s) =>
        invMov.id === `mov-venta-${s.id}` ||
        invMov.id.startsWith(`mov-venta-${s.id}-`),
    );
    if (matchedSale) {
      return buildSaleVoucher(matchedSale, {
        bcvRate,
        operatorFallback: movActor,
      });
    }

    return {
      type: 'sale',
      receiptCode: invMov.reference || shortCode('FAC', invMov.id),
      invoiceNumber: invMov.reference || shortCode('FAC', invMov.id),
      saleDate: invMov.dateStr,
      createdAt: invMov.timestamp || new Date().toISOString(),
      operatorName: resolveVoucherOperator(movActor),
      seller: formatFullPartnerName(invMov.responsible),
      customerName: invMov.counterpartyOrReason || 'Cliente Mostrador',
      paymentStatus: invMov.status === 'Pendiente' ? 'Pendiente' : 'Cobrado',
      paymentMethod: 'Efectivo ($)',
      finalPrice: safeNonNegAmount(invMov.totalAmountUsd),
      returnedAmount: 0,
      paidAmount:
        invMov.isVoided || invMov.status === 'Pendiente'
          ? 0
          : safeNonNegAmount(invMov.totalAmountUsd),
      pendingBalance:
        invMov.status === 'Pendiente' ? safeNonNegAmount(invMov.totalAmountUsd) : 0,
      isVoided: invMov.isVoided,
      bcvRate,
      items: [
        {
          modelLabel: invMov.productTeam,
          version: invMov.version,
          size: invMov.size,
          quantity: Math.max(1, Math.abs(invMov.signedUnits)),
          unitPrice: safeNonNegAmount(invMov.unitAmountUsd),
          subtotal: safeNonNegAmount(invMov.totalAmountUsd),
        },
      ],
    };
  }

  if (invMov.category === 'devolucion') {
    const matchedReturn = (erpState.returns ?? []).find(
      (r) =>
        invMov.id === `mov-dev-in-${r.id}` || invMov.id === `mov-dev-out-${r.id}`,
    );
    if (matchedReturn) {
      return buildReturnOrExchangeVoucher(matchedReturn, {
        operatorName: movActor,
        bcvRate,
      });
    }

    return {
      type: 'return_refund',
      receiptCode: shortCode('DEV', invMov.id),
      createdAt: invMov.timestamp || new Date().toISOString(),
      operatorName: resolveVoucherOperator(movActor),
      customerName: 'Cliente X4SPORT',
      invoiceReference: invMov.reference || 'Sin factura asociada',
      returnedModelLabel: `${invMov.productTeam} (${invMov.version})`,
      returnedSize: invMov.size,
      returnedQuantity: Math.max(1, Math.abs(invMov.signedUnits)),
      returnedUnitPrice: safeNonNegAmount(invMov.unitAmountUsd),
      refundedAmount: safeNonNegAmount(invMov.totalAmountUsd),
      paymentMethod: 'Efectivo ($)',
      bcvRate,
      reason: invMov.counterpartyOrReason || 'Devolución / Cambio',
    };
  }

  // ajuste
  const matchedAdj = (erpState.inventoryAdjustments ?? []).find(
    (a) =>
      invMov.id === `mov-adj-${a.id}` || invMov.id === `mov-adj-target-${a.id}`,
  );
  if (matchedAdj) {
    return buildAdjustmentVoucher(matchedAdj, movActor);
  }

  return {
    type: 'admin_movement',
    subType: 'adjustment',
    receiptCode: shortCode('AJU', invMov.id),
    createdAt: invMov.timestamp || new Date().toISOString(),
    operatorName: resolveVoucherOperator(movActor),
    headerTitle: 'COMPROBANTE DE AJUSTE DE INVENTARIO',
    modalLabel: `${invMov.typeLabel} · ${invMov.productTeam}`,
    statusBadge: `${invMov.typeLabel.toUpperCase()} (${invMov.signedUnits >= 0 ? `+${invMov.signedUnits}` : invMov.signedUnits} UDS)`,
    badgeTone: invMov.signedUnits >= 0 ? 'emerald' : 'amber',
    signedAmount: round2(invMov.totalAmountUsd > 0 ? -invMov.totalAmountUsd : 0),
    amountLabel: invMov.totalAmountUsd > 0 ? 'Merma / Costo FIFO' : 'Impacto Financiero',
    reference: invMov.reference || shortCode('AJU', invMov.id),
    description: invMov.counterpartyOrReason || invMov.typeLabel,
    details: [
      { label: 'Estado', value: invMov.status },
      { label: 'Flujo', value: invMov.flow },
    ],
    itemSummary: {
      modelLabel: invMov.productTeam,
      version: invMov.version,
      size: invMov.size,
      deltaUnits: invMov.signedUnits,
    },
  };
}
