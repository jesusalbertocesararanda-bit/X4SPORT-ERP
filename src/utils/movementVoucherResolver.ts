import type {
  AppState,
  AuditMovement,
  CapitalInjectionRecord,
  InventoryAdjustmentRecord,
  MatrixConfigParams,
  OperatingExpenseRecord,
  PurchaseBatchRecord,
  PurchaseRecord,
  ReceivableInstallment,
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
  buildCommissionPayoutVoucher,
  buildCxcPaymentVoucher,
  buildExpenseVoucher,
  buildPartnerPayoutVoucher,
  buildPartnerReinvestmentVoucher,
  buildPurchaseVoucher,
  buildReturnOrExchangeVoucher,
  buildSaleVoucher,
  buildWarehouseTransferVoucher,
  formatFullPartnerName,
  resolveVoucherOperator,
  safeNonNegAmount,
  safeNumber,
  type AdminMovementVoucherData,
  type PurchaseDirectVoucherData,
  type VoucherReceiptData,
} from './voucherBuilders';
import type {
  AdjustmentReportRow,
  BulkImportReportRow,
  CustomerReportRow,
  PurchaseReportRow,
  ReturnReportRow,
  SalesReportRow,
  StockMovementReportRow,
} from './reports';

export interface MovementVoucherResolverOptions {
  matrixParams?: MatrixConfigParams;
  fallbackOperator?: string;
  sourceRecordId?: string;
}

export interface InventoryMovementVoucherSource {
  id: string;
  timestamp: string;
  dateStr: string;
  category: 'compra' | 'venta' | 'devolucion' | 'ajuste' | 'traslado';
  typeLabel: string;
  reference: string;
  productTeam: string;
  version: string;
  size: string;
  flow: 'Entrada' | 'Salida' | 'Traslado';
  signedUnits: number;
  unitAmountUsd: number;
  totalAmountUsd: number;
  counterpartyOrReason: string;
  responsible: string;
  status: string;
  isVoided?: boolean;
  warehouseMovementId?: string;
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
  const operatorName = resolveVoucherOperator(adj.userName, movActor);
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

function sortInstallmentsNewestFirst(
  insts: ReceivableInstallment[],
): ReceivableInstallment[] {
  return insts
    .map((inst, idx) => ({ inst, idx, ms: parseTsMs(inst.createdAt) }))
    .sort((a, b) => {
      if (Number.isFinite(a.ms) && Number.isFinite(b.ms) && a.ms !== b.ms) {
        return b.ms - a.ms;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.inst);
}

function computeInstallmentBalances(
  rec: ReceivableItem,
  orderedInsts: ReceivableInstallment[],
  targetIdx: number,
): {
  inst: ReceivableInstallment;
  paidAmount: number;
  previousBalance: number;
  remainingBalance: number;
} {
  const inst = orderedInsts[targetIdx];
  const instPaid = safeNonNegAmount(inst.amount);
  const originalTotal = safeNonNegAmount(
    rec.originalAmount ?? rec.amount + (rec.paidAmount ?? 0),
  );
  const totalRecorded = orderedInsts.reduce(
    (sum, item) => sum + safeNonNegAmount(item.amount),
    0,
  );
  const impliedTotalPaid = safeNonNegAmount(
    rec.paidAmount ?? Math.max(0, originalTotal - rec.amount),
  );
  const unrecordedPriorPaid = safeNonNegAmount(
    Math.max(0, impliedTotalPaid - totalRecorded),
  );
  const earlierInstsPaid = orderedInsts
    .slice(targetIdx + 1)
    .reduce((sum, item) => sum + safeNonNegAmount(item.amount), 0);
  const paidBefore = round2(earlierInstsPaid + unrecordedPriorPaid);
  const previousBalance = safeNonNegAmount(
    Math.max(instPaid, originalTotal - paidBefore),
  );
  const remainingBalance = safeNonNegAmount(
    Math.max(0, previousBalance - instPaid),
  );
  return {
    inst,
    paidAmount: instPaid,
    previousBalance,
    remainingBalance,
  };
}

function findBestInstallmentIndex(
  orderedInsts: ReceivableInstallment[],
  targetIso: string,
  paidAmount: number,
): number {
  if (orderedInsts.length === 0) return -1;
  const targetMs = parseTsMs(targetIso);

  const amountMatches: number[] = [];
  for (let i = 0; i < orderedInsts.length; i += 1) {
    if (paidAmount <= 0 || Math.abs(orderedInsts[i].amount - paidAmount) <= 0.05) {
      amountMatches.push(i);
    }
  }

  const candidateIndices =
    amountMatches.length > 0
      ? amountMatches
      : orderedInsts.map((_, idx) => idx);

  if (Number.isFinite(targetMs)) {
    let bestIdx = -1;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const idx of candidateIndices) {
      const ms = parseTsMs(orderedInsts[idx].createdAt);
      if (!Number.isFinite(ms)) continue;
      const diff = Math.abs(ms - targetMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = idx;
      }
    }
    if (bestIdx >= 0 && (bestDiff <= 180_000 || amountMatches.length > 0)) {
      return bestIdx;
    }
  }

  return candidateIndices[0] ?? 0;
}

function findMatchingReceivableAndInstallment(
  movement: AuditMovement,
  erpState: AppState,
  sourceRecordId?: string,
): {
  receivable?: ReceivableItem;
  paidAmount: number;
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

  if (sourceRecordId) {
    for (const rec of allRecs) {
      const orderedInsts = sortInstallmentsNewestFirst(rec.installments ?? []);
      const instIdx = orderedInsts.findIndex((inst) => inst.id === sourceRecordId);
      if (instIdx >= 0) {
        const linkedSale = rec.saleId
          ? (erpState.sales ?? []).find((s) => s.id === rec.saleId)
          : undefined;
        const linkedSaleOp =
          linkedSale?.createdBy || linkedSale?.operatorName || linkedSale?.userName;
        const computed = computeInstallmentBalances(rec, orderedInsts, instIdx);
        return {
          receivable: rec,
          paidAmount: computed.paidAmount,
          previousBalance: computed.previousBalance,
          remainingBalance: computed.remainingBalance,
          paymentMethod:
            computed.inst.paymentMethod || rec.paymentMethod || 'Efectivo ($)',
          operatorName:
            computed.inst.collectedBy ||
            computed.inst.operatorName ||
            rec.lastCollectedBy ||
            linkedSaleOp,
        };
      }
    }

    const recById = allRecs.find((r) => r.id === sourceRecordId);
    if (recById) {
      const linkedSale = recById.saleId
        ? (erpState.sales ?? []).find((s) => s.id === recById.saleId)
        : undefined;
      const linkedSaleOp =
        linkedSale?.createdBy || linkedSale?.operatorName || linkedSale?.userName;
      const orderedInsts = sortInstallmentsNewestFirst(recById.installments ?? []);
      if (orderedInsts.length > 0) {
        const targetIdx = findBestInstallmentIndex(
          orderedInsts,
          movement.createdAt,
          paidAmount,
        );
        const computed = computeInstallmentBalances(recById, orderedInsts, targetIdx);
        return {
          receivable: recById,
          paidAmount: computed.paidAmount,
          previousBalance: computed.previousBalance,
          remainingBalance: computed.remainingBalance,
          paymentMethod:
            computed.inst.paymentMethod || recById.paymentMethod || 'Efectivo ($)',
          operatorName:
            computed.inst.collectedBy ||
            computed.inst.operatorName ||
            recById.lastCollectedBy ||
            linkedSaleOp,
        };
      }
      const remainingBalance = safeNonNegAmount(recById.amount);
      const collected = safeNonNegAmount(
        paidAmount > 0 ? paidAmount : recById.paidAmount ?? 0,
      );
      const previousBalance = safeNonNegAmount(
        recById.originalAmount ?? remainingBalance + collected,
      );
      return {
        receivable: recById,
        paidAmount: collected,
        previousBalance,
        remainingBalance,
        paymentMethod: recById.paymentMethod || 'Efectivo ($)',
        operatorName: recById.lastCollectedBy || linkedSaleOp,
      };
    }
  }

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
  let bestOrderedInsts: ReceivableInstallment[] = [];
  let bestInstIdx = -1;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (const rec of pool) {
    const orderedInsts = sortInstallmentsNewestFirst(rec.installments ?? []);
    for (let i = 0; i < orderedInsts.length; i += 1) {
      const inst = orderedInsts[i];
      if (paidAmount > 0 && Math.abs(inst.amount - paidAmount) > 0.05) continue;
      const ms = parseTsMs(inst.createdAt);
      const diff =
        Number.isFinite(ms) && Number.isFinite(targetMs)
          ? Math.abs(ms - targetMs)
          : 999_999;
      if (diff < bestDiff) {
        bestDiff = diff;
        bestRec = rec;
        bestOrderedInsts = orderedInsts;
        bestInstIdx = i;
      }
    }
  }

  if (bestRec && bestInstIdx >= 0 && bestDiff <= 180_000) {
    const computed = computeInstallmentBalances(
      bestRec,
      bestOrderedInsts,
      bestInstIdx,
    );
    return {
      receivable: bestRec,
      paidAmount: computed.paidAmount,
      previousBalance: computed.previousBalance,
      remainingBalance: computed.remainingBalance,
      paymentMethod:
        computed.inst.paymentMethod || bestRec.paymentMethod || 'Efectivo ($)',
      operatorName:
        computed.inst.collectedBy ||
        computed.inst.operatorName ||
        bestRec.lastCollectedBy,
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
    const orderedInsts = sortInstallmentsNewestFirst(fallbackRec.installments ?? []);
    if (orderedInsts.length > 0) {
      const targetIdx =
        paidAmount > 0
          ? orderedInsts.findIndex(
              (inst) => Math.abs(inst.amount - paidAmount) <= 0.05,
            )
          : 0;
      if (targetIdx >= 0) {
        const computed = computeInstallmentBalances(
          fallbackRec,
          orderedInsts,
          targetIdx,
        );
        return {
          receivable: fallbackRec,
          paidAmount: computed.paidAmount,
          previousBalance: computed.previousBalance,
          remainingBalance: computed.remainingBalance,
          paymentMethod:
            computed.inst.paymentMethod ||
            fallbackRec.paymentMethod ||
            'Efectivo ($)',
          operatorName:
            computed.inst.collectedBy ||
            computed.inst.operatorName ||
            fallbackRec.lastCollectedBy,
        };
      }
    }
    const remainingBalance = safeNonNegAmount(fallbackRec.amount);
    const previousBalance = safeNonNegAmount(remainingBalance + paidAmount);
    return {
      receivable: fallbackRec,
      paidAmount,
      previousBalance,
      remainingBalance,
      paymentMethod: fallbackRec.paymentMethod || 'Efectivo ($)',
      operatorName: fallbackRec.lastCollectedBy,
    };
  }

  return {
    receivable: undefined,
    paidAmount,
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
      const sales = erpState.sales ?? [];
      const matchedSale =
        (options?.sourceRecordId
          ? sales.find((s) => s.id === options.sourceRecordId)
          : undefined) ?? findMatchingSale(movement, sales);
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
      const match = findMatchingReceivableAndInstallment(
        movement,
        erpState,
        options?.sourceRecordId,
      );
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
        operatorName: resolveVoucherOperator(match.operatorName, movActor),
        previousBalance: match.previousBalance,
        paidAmount: match.paidAmount,
        remainingBalance: match.remainingBalance,
        paymentMethod: match.paymentMethod,
      });
    }

    case 'purchase': {
      const batches = erpState.purchaseBatches ?? [];
      const matchedBatch =
        (options?.sourceRecordId
          ? batches.find((b) => b.id === options.sourceRecordId)
          : undefined) ?? findMatchingBatch(movement, batches);
      if (matchedBatch) {
        return buildPurchaseVoucher(matchedBatch, movActor);
      }

      const legacyPurchases = erpState.purchases ?? [];
      const matchedLegacy =
        (options?.sourceRecordId
          ? legacyPurchases.find((p) => p.id === options.sourceRecordId)
          : undefined) ??
        closestByTime(legacyPurchases, createdAt, (p) => p.createdAt, 120_000);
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
      const matchedById = options?.sourceRecordId
        ? returns.find((r) => r.id === options.sourceRecordId)
        : undefined;
      const invCode = extractInvoiceCode(desc);
      const byInv = invCode
        ? returns.filter(
            (r) => normalizeText(r.invoiceNumber) === normalizeText(invCode),
          )
        : returns;
      const matchedReturn: ReturnExchangeRecord | undefined =
        matchedById ??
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
      const matchedById = options?.sourceRecordId
        ? expenses.find((e) => e.id === options.sourceRecordId)
        : undefined;
      const byMatch = expenses.filter(
        (e) =>
          Math.abs(e.amount - absAmount) < 0.05 ||
          (e.concept && normalizeText(desc).includes(normalizeText(e.concept))),
      );
      const matchedExpense: OperatingExpenseRecord | undefined =
        matchedById ??
        closestByTime(
          byMatch.length > 0 ? byMatch : expenses,
          createdAt,
          (e) => e.createdAt,
          180_000,
        ) ??
        (byMatch.length === 1 ? byMatch[0] : undefined);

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
      const matchedById = options?.sourceRecordId
        ? injections.find((c) => c.id === options.sourceRecordId)
        : undefined;
      const byMatch = injections.filter(
        (c) =>
          Math.abs(c.amount - absAmount) < 0.05 ||
          (c.concept && normalizeText(desc).includes(normalizeText(c.concept))),
      );
      const matchedInj: CapitalInjectionRecord | undefined =
        matchedById ??
        closestByTime(
          byMatch.length > 0 ? byMatch : injections,
          createdAt,
          (c) => c.createdAt,
          180_000,
        ) ??
        (byMatch.length === 1 ? byMatch[0] : undefined);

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

    case 'commission_withdrawal': {
      const withdrawals = erpState.commissionWithdrawals ?? [];
      const sellerFromDesc = extractPartnerFromDescription(desc);
      const matchedById = options?.sourceRecordId
        ? withdrawals.find((w) => w.id === options.sourceRecordId)
        : undefined;
      const candidates = withdrawals.filter(
        (w) =>
          Math.abs(w.amount - absAmount) < 0.05 &&
          (sellerFromDesc === 'Socio X4SPORT' || w.seller === sellerFromDesc),
      );
      const matched =
        matchedById ??
        closestByTime(
          candidates.length > 0 ? candidates : withdrawals,
          createdAt,
          (w) => w.createdAt,
          180_000,
        ) ??
        (candidates.length === 1 ? candidates[0] : undefined);

      const fallbackMethod = desc.includes('Binance USDT')
        ? 'Binance USDT'
        : desc.includes('Zelle')
          ? 'Zelle'
          : desc.includes('Pago Móvil')
            ? 'Pago Móvil / Bs'
            : 'Efectivo ($)';
      const noteMatch = desc.match(/·\s*Nota:\s*(.+)$/);
      const fallbackNote = noteMatch ? noteMatch[1].trim() : undefined;

      return buildCommissionPayoutVoucher({
        receiptCode: shortCode('COM', matched?.id ?? movement.id),
        createdAt: matched?.createdAt ?? createdAt,
        authorizedBy: resolveVoucherOperator(
          matched?.operatorName || matched?.registeredBy,
          movActor,
        ),
        partnerName: matched?.seller ?? sellerFromDesc,
        previousBalance: matched?.previousBalance,
        paidAmount: matched?.amount ?? absAmount,
        remainingBalance: matched?.remainingBalance,
        paymentMethod: matched?.paymentMethod ?? fallbackMethod,
        note: matched?.note ?? fallbackNote,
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
      const matchedById = options?.sourceRecordId
        ? adjustments.find((a) => a.id === options.sourceRecordId)
        : undefined;
      if (matchedById) {
        return buildAdjustmentVoucher(matchedById, movActor);
      }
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

    case 'loan_repayment': {
      const repayments = erpState.loanRepayments ?? [];
      const matchedById = options?.sourceRecordId
        ? repayments.find((r) => r.id === options.sourceRecordId)
        : undefined;
      const byMatch = repayments.filter(
        (r) =>
          Math.abs(r.amount - absAmount) < 0.05 ||
          (r.concept && normalizeText(desc).includes(normalizeText(r.concept))),
      );
      const matchedRepayment =
        matchedById ??
        closestByTime(
          byMatch.length > 0 ? byMatch : repayments,
          createdAt,
          (r) => r.createdAt,
          180_000,
        ) ??
        (byMatch.length === 1 ? byMatch[0] : undefined);

      const details: Array<{ label: string; value: string }> = matchedRepayment
        ? [
            { label: 'Modalidad', value: matchedRepayment.modality },
            { label: 'Vía de pago', value: matchedRepayment.paymentMethod },
            {
              label: 'Fondo Reposición',
              value: `-$${safeNonNegAmount(matchedRepayment.montoReposicion).toFixed(2)} USDT`,
            },
            {
              label: 'Fondo Reinversión',
              value: `-$${safeNonNegAmount(matchedRepayment.montoReinversion).toFixed(2)} USDT`,
            },
            ...(matchedRepayment.note
              ? [{ label: 'Nota interna', value: matchedRepayment.note }]
              : []),
          ]
        : [
            {
              label: 'Clasificación',
              value: 'Devolución de préstamo de capital (sin intereses)',
            },
          ];

      return {
        type: 'admin_movement',
        subType: 'generic',
        receiptCode: shortCode('CAP', matchedRepayment?.id ?? movement.id),
        createdAt: matchedRepayment?.createdAt ?? createdAt,
        operatorName: resolveVoucherOperator(
          matchedRepayment?.operatorName || matchedRepayment?.registeredBy,
          movActor,
        ),
        headerTitle: 'COMPROBANTE DE DEVOLUCIÓN DE PRÉSTAMO (CAPITAL)',
        modalLabel: `Devolución Capital · ${matchedRepayment?.concept ?? shortCode('CAP', movement.id)}`,
        statusBadge: matchedRepayment
          ? `${matchedRepayment.modality.toUpperCase()} · SIN INTERESES`
          : 'DEVOLUCIÓN DE CAPITAL',
        badgeTone: 'sky',
        signedAmount: -absAmount,
        amountLabel: 'Capital Devuelto',
        reference: shortCode('CAP', matchedRepayment?.id ?? movement.id),
        description: matchedRepayment?.concept ?? desc,
        details,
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

  if (invMov.category === 'traslado' || invMov.warehouseMovementId) {
    const targetId = invMov.warehouseMovementId;
    const matched = (erpState.warehouseMovements ?? []).find(
      (wm) => wm.id === targetId || invMov.id.startsWith(`mov-traslado-${wm.id}`),
    );
    if (matched) {
      return buildWarehouseTransferVoucher(matched, {
        warehouses: erpState.warehouses,
        inventory: erpState.inventory,
        operatorFallback: movActor,
      });
    }
  }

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

export type ReportRowVoucherSource =
  | { kind: 'ventas'; row: SalesReportRow }
  | { kind: 'compras'; row: PurchaseReportRow }
  | { kind: 'clientes'; row: CustomerReportRow }
  | { kind: 'devoluciones'; row: ReturnReportRow }
  | { kind: 'ajustes'; row: AdjustmentReportRow }
  | { kind: 'movimientos'; row: StockMovementReportRow }
  | { kind: 'cargas'; row: BulkImportReportRow };

function toIsoFromDateHint(rawCreatedAt?: string, rawDate?: string): string {
  if (rawCreatedAt && !Number.isNaN(Date.parse(rawCreatedAt))) {
    return rawCreatedAt;
  }
  if (rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return `${rawDate}T12:00:00.000Z`;
  }
  return new Date().toISOString();
}

export function resolveVoucherFromReportRow(
  source: ReportRowVoucherSource,
  erpState: AppState,
  options?: MovementVoucherResolverOptions,
): VoucherReceiptData | null {
  switch (source.kind) {
    case 'ventas': {
      const r = source.row;
      const hasLinkedSale = (erpState.sales ?? []).some((s) => s.id === r.saleId);
      const voucher = resolveVoucherFromMovement(
        {
          id: r.id,
          type: r.paymentCondition === 'Crédito' ? 'sale_to_cxc' : 'sale',
          description: `Venta ${r.invoiceNumber} · ${r.customerName} · ${r.modelLabel}`,
          amount: r.subtotal,
          createdAt: toIsoFromDateHint(r.createdAt, r.date),
        },
        erpState,
        {
          ...options,
          sourceRecordId: r.saleId,
        },
      );
      if (!hasLinkedSale && voucher.type === 'sale') {
        return {
          ...voucher,
          invoiceNumber: r.invoiceNumber || voucher.invoiceNumber,
          receiptCode: r.invoiceNumber || voucher.receiptCode,
          saleDate: r.date || voucher.saleDate,
          seller: r.seller || voucher.seller,
          customerName: r.customerName || voucher.customerName,
          customerCity: r.customerCity !== 'N/D' ? r.customerCity : undefined,
          customerPhone: r.customerPhone !== 'N/D' ? r.customerPhone : undefined,
          paymentMethod: r.paymentMethod || voucher.paymentMethod,
          items: [
            {
              modelLabel: r.modelLabel,
              version: normalizeVersionDisplay(r.version),
              size: String(r.size),
              quantity: Math.max(1, r.quantity),
              unitPrice: safeNonNegAmount(r.unitPrice),
              subtotal: safeNonNegAmount(r.subtotal),
            },
          ],
        };
      }
      return voucher;
    }

    case 'compras': {
      const r = source.row;
      const hasLinkedBatch = (erpState.purchaseBatches ?? []).some(
        (b) => b.id === r.batchId,
      );
      const voucher = resolveVoucherFromMovement(
        {
          id: r.id,
          type: 'purchase',
          description: `${r.shippingType} · ${r.referenceName} · ${r.model} (${r.size})`,
          amount: -r.lineLandedTotal,
          createdAt: toIsoFromDateHint(r.receivedDate || r.entryDate, r.date),
        },
        erpState,
        {
          ...options,
          sourceRecordId: r.batchId,
        },
      );
      if (!hasLinkedBatch && voucher.type === 'purchase_direct') {
        return {
          ...voucher,
          referenceName: r.referenceName || voucher.referenceName,
          supplier: r.supplier || undefined,
          receivedDate: r.receivedDate || r.date || voucher.receivedDate,
          shippingType: r.shippingType || voucher.shippingType,
          totalUnits: Math.max(1, r.quantity),
          totalPaid: safeNonNegAmount(r.lineLandedTotal),
          usdtRate: r.usdtRate > 0 ? r.usdtRate : voucher.usdtRate,
          items: [
            {
              modelLabel: `${r.model} (${normalizeVersionDisplay(r.version)})`,
              size: String(r.size),
              quantity: Math.max(1, r.quantity),
              unitCost: safeNonNegAmount(r.factoryUnitCost || r.landedUnitCost),
              landedUnitCost: safeNonNegAmount(r.landedUnitCost),
              subtotal: safeNonNegAmount(r.lineLandedTotal),
            },
          ],
        };
      }
      return voucher;
    }

    case 'clientes': {
      const r = source.row;
      const normCustomer = normalizeText(r.customerName);
      const activeRec = (erpState.receivables ?? []).find(
        (rec) => normalizeText(rec.debtor) === normCustomer && rec.amount > 0,
      );
      const settledRec = (erpState.settledReceivables ?? []).find(
        (rec) => normalizeText(rec.debtor) === normCustomer,
      );
      const customerSales = (erpState.sales ?? [])
        .filter(
          (s) =>
            !s.voided &&
            normalizeText(s.customerName || s.debtorName) === normCustomer,
        )
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      const latestSale = customerSales[0];

      if (activeRec) {
        const insts = activeRec.installments ?? [];
        if (insts.length === 0 && activeRec.saleId) {
          const linkedSale = (erpState.sales ?? []).find(
            (s) => s.id === activeRec.saleId,
          );
          if (linkedSale) {
            return resolveVoucherFromMovement(
              {
                id: `rep-cli-sale-${linkedSale.id}`,
                type: 'sale_to_cxc',
                description: `Venta CxC ${linkedSale.invoiceNumber || ''} · ${r.customerName}`,
                amount: linkedSale.finalPrice,
                registeredBy:
                  linkedSale.createdBy || linkedSale.operatorName || linkedSale.userName,
                createdAt: linkedSale.createdAt,
              },
              erpState,
              { ...options, sourceRecordId: linkedSale.id },
            );
          }
        }

        const orderedInsts = sortInstallmentsNewestFirst(insts);
        const latestInst = orderedInsts[0];
        return resolveVoucherFromMovement(
          {
            id: `rep-cli-cxc-${activeRec.id}`,
            type: 'collection',
            description: `CxC ${activeRec.debtor} · ${activeRec.note || ''}`,
            amount: latestInst?.amount ?? activeRec.paidAmount ?? activeRec.amount,
            registeredBy:
              latestInst?.collectedBy ||
              latestInst?.operatorName ||
              activeRec.lastCollectedBy,
            createdAt: latestInst?.createdAt || activeRec.createdAt,
          },
          erpState,
          { ...options, sourceRecordId: latestInst?.id ?? activeRec.id },
        );
      }

      if (latestSale) {
        return resolveVoucherFromMovement(
          {
            id: `rep-cli-sale-${latestSale.id}`,
            type:
              latestSale.paymentStatus === 'Pendiente' ? 'sale_to_cxc' : 'sale',
            description: `Venta ${latestSale.invoiceNumber || ''} · ${r.customerName}`,
            amount: latestSale.finalPrice,
            registeredBy:
              latestSale.createdBy || latestSale.operatorName || latestSale.userName,
            createdAt: latestSale.createdAt,
          },
          erpState,
          { ...options, sourceRecordId: latestSale.id },
        );
      }

      if (settledRec) {
        const orderedInsts = sortInstallmentsNewestFirst(
          settledRec.installments ?? [],
        );
        const latestInst = orderedInsts[0];
        return resolveVoucherFromMovement(
          {
            id: `rep-cli-cxc-${settledRec.id}`,
            type: 'collection',
            description: `CxC Cancelada ${settledRec.debtor} · ${settledRec.note || ''}`,
            amount:
              latestInst?.amount ??
              settledRec.paidAmount ??
              settledRec.originalAmount ??
              0,
            registeredBy:
              latestInst?.collectedBy ||
              latestInst?.operatorName ||
              settledRec.lastCollectedBy,
            createdAt:
              latestInst?.createdAt || settledRec.settledAt || settledRec.createdAt,
          },
          erpState,
          { ...options, sourceRecordId: latestInst?.id ?? settledRec.id },
        );
      }

      return null;
    }

    case 'devoluciones': {
      const r = source.row;
      const hasLinkedReturn = (erpState.returns ?? []).some((ret) => ret.id === r.id);
      const voucher = resolveVoucherFromMovement(
        {
          id: r.id,
          type: 'return_exchange',
          description: `${r.type} ${r.invoiceNumber} · ${r.customerName} · ${r.reason}`,
          amount: r.differenceUsd,
          createdAt: toIsoFromDateHint(r.createdAt, r.date),
        },
        erpState,
        {
          ...options,
          sourceRecordId: r.id,
        },
      );
      if (!hasLinkedReturn && (voucher.type === 'return_refund' || voucher.type === 'exchange_item')) {
        if (voucher.type === 'exchange_item') {
          return {
            ...voucher,
            customerName: r.customerName || voucher.customerName,
            invoiceReference: r.invoiceNumber || voucher.invoiceReference,
            returnedModelLabel: `${r.returnedModelLabel} (${normalizeVersionDisplay(r.returnedVersion)})`,
            returnedSize: String(r.returnedSize),
            returnedQuantity: Math.max(1, r.returnedQuantity),
            returnedTotal: safeNonNegAmount(r.returnedTotal),
            replacementModelLabel: r.replacementModelLabel || voucher.replacementModelLabel,
            replacementSize: r.replacementSize || voucher.replacementSize,
            replacementQuantity: Math.max(1, r.replacementQuantity || 1),
            replacementTotal: safeNonNegAmount(r.replacementTotal),
            differenceUsd: safeNumber(r.differenceUsd, 0),
            paymentMethod: r.paymentMethod || voucher.paymentMethod,
            reason: r.reason || voucher.reason,
          };
        }
        return {
          ...voucher,
          customerName: r.customerName || voucher.customerName,
          invoiceReference: r.invoiceNumber || voucher.invoiceReference,
          returnedModelLabel: `${r.returnedModelLabel} (${normalizeVersionDisplay(r.returnedVersion)})`,
          returnedSize: String(r.returnedSize),
          returnedQuantity: Math.max(1, r.returnedQuantity),
          returnedUnitPrice:
            r.returnedQuantity > 0
              ? safeNonNegAmount(r.returnedTotal / r.returnedQuantity)
              : safeNonNegAmount(r.returnedTotal),
          refundedAmount: safeNonNegAmount(Math.abs(r.differenceUsd || r.returnedTotal)),
          paymentMethod: r.paymentMethod || voucher.paymentMethod,
          reason: r.reason || voucher.reason,
        };
      }
      return voucher;
    }

    case 'ajustes': {
      const r = source.row;
      const hasLinkedAdj = (erpState.inventoryAdjustments ?? []).some(
        (a) => a.id === r.id,
      );
      const voucher = resolveVoucherFromMovement(
        {
          id: r.id,
          type: 'adjustment',
          description: `${r.adjustmentType} ${r.modelLabel} (${r.size}) · ${r.reason}`,
          amount: r.fifoLossCost > 0 ? -r.fifoLossCost : 0,
          registeredBy: r.userName && r.userName !== 'Admin' ? r.userName : undefined,
          createdAt: toIsoFromDateHint(r.createdAt, r.date),
        },
        erpState,
        {
          ...options,
          sourceRecordId: r.id,
        },
      );
      if (!hasLinkedAdj && voucher.type === 'admin_movement') {
        return {
          ...voucher,
          headerTitle:
            r.adjustmentType === 'descruce'
              ? 'COMPROBANTE DE DESCRUCE DE INVENTARIO'
              : 'COMPROBANTE DE AJUSTE DE INVENTARIO',
          modalLabel: `${r.adjustmentType === 'descruce' ? 'Descruce' : 'Ajuste'} · ${r.modelLabel} (${r.size})`,
          statusBadge:
            r.adjustmentType === 'descruce'
              ? 'DESCRUCE FIFO AUDITADO'
              : r.delta >= 0
                ? `ENTRADA MANUAL (+${r.delta} UDS)`
                : `SALIDA MANUAL (${r.delta} UDS)`,
          badgeTone:
            r.adjustmentType === 'descruce'
              ? 'sky'
              : r.delta >= 0
                ? 'emerald'
                : 'amber',
          description: r.reason || voucher.description,
          itemSummary: {
            modelLabel: r.modelLabel,
            version: normalizeVersionDisplay(r.version),
            size: String(r.size),
            deltaUnits: r.delta,
            previousStock: r.previousStock,
            newStock: r.newStock,
            targetInfo: r.targetModelLabel
              ? `Destino compensado: +${Math.abs(r.delta)}x ${r.targetModelLabel} (${normalizeVersionDisplay((r.targetVersion || r.version) as typeof r.version)} · Talla ${r.targetSize || r.size})`
              : undefined,
          },
        };
      }
      return voucher;
    }

    case 'movimientos': {
      const r = source.row;
      if (r.sourceType === 'Entrada · Compra') {
        const matchedBatch = (erpState.purchaseBatches ?? []).find((b) =>
          r.id.startsWith(`mov-pur-${b.id}-`),
        );
        return resolveVoucherFromMovement(
          {
            id: r.id,
            type: 'purchase',
            description: `${r.shippingType || 'Aéreo'} · ${r.reference} · ${r.modelLabel} (${r.size})`,
            amount: -r.amountUsd,
            createdAt: toIsoFromDateHint(r.createdAt, r.date),
          },
          erpState,
          {
            ...options,
            sourceRecordId: matchedBatch?.id,
          },
        );
      }

      if (r.sourceType === 'Salida · Venta') {
        const matchedSale = (erpState.sales ?? []).find(
          (s) => r.id === `mov-sale-${s.id}` || r.id.startsWith(`mov-sale-${s.id}-`),
        );
        return resolveVoucherFromMovement(
          {
            id: r.id,
            type: r.paymentCondition === 'Crédito' ? 'sale_to_cxc' : 'sale',
            description: `Venta ${r.reference} · ${r.counterparty} · ${r.modelLabel}`,
            amount: r.amountUsd,
            createdAt: toIsoFromDateHint(r.createdAt, r.date),
          },
          erpState,
          {
            ...options,
            sourceRecordId: matchedSale?.id,
          },
        );
      }

      if (
        r.sourceType === 'Entrada · Devolución' ||
        r.sourceType === 'Salida · Cambio'
      ) {
        const matchedRet = (erpState.returns ?? []).find(
          (ret) =>
            r.id === `mov-ret-in-${ret.id}` || r.id === `mov-ret-out-${ret.id}`,
        );
        return resolveVoucherFromMovement(
          {
            id: r.id,
            type: 'return_exchange',
            description: `${r.sourceType} ${r.reference} · ${r.counterparty} · ${r.detail}`,
            amount: r.amountUsd,
            createdAt: toIsoFromDateHint(r.createdAt, r.date),
          },
          erpState,
          {
            ...options,
            sourceRecordId: matchedRet?.id,
          },
        );
      }

      const matchedAdj = (erpState.inventoryAdjustments ?? []).find(
        (a) => r.id === `mov-adj-${a.id}` || r.id === `mov-adj-target-${a.id}`,
      );
      return resolveVoucherFromMovement(
        {
          id: r.id,
          type: 'adjustment',
          description: `${r.sourceType} · ${r.modelLabel} (${r.size}) · ${r.detail}`,
          amount: r.amountUsd > 0 ? -r.amountUsd : 0,
          registeredBy:
            r.counterparty && r.counterparty !== 'Admin'
              ? r.counterparty
              : undefined,
          createdAt: toIsoFromDateHint(r.createdAt, r.date),
        },
        erpState,
        {
          ...options,
          sourceRecordId: matchedAdj?.id,
        },
      );
    }

    case 'cargas': {
      const r = source.row;
      const matchedImport = (erpState.bulkImports ?? []).find((b) => b.id === r.id);
      const operatorName = resolveVoucherOperator(
        matchedImport?.userName,
        r.userName && r.userName !== 'Admin' ? r.userName : undefined,
        options?.fallbackOperator,
      );
      const code = shortCode('XLS', r.id);
      return {
        type: 'admin_movement',
        subType: 'generic',
        receiptCode: code,
        createdAt: toIsoFromDateHint(r.createdAt, r.importDate),
        operatorName,
        headerTitle: 'COMPROBANTE DE CARGA MASIVA (.XLSX)',
        modalLabel: `Carga Masiva · ${r.fileName}`,
        statusBadge: `IMPORTACIÓN ${r.status.toUpperCase()}`,
        badgeTone: 'sky',
        signedAmount: safeNonNegAmount(r.cashOnHandUsd),
        amountLabel: 'Caja Reportada Post-Carga',
        reference: r.fileName || code,
        description: r.notes || 'Sincronización de inventario y operaciones vía Excel FIFO',
        details: [
          { label: 'Hojas detectadas', value: r.sheetsText },
          {
            label: 'Compras importadas',
            value: `${r.comprasUnits} uds (${r.comprasRows} filas · $${safeNonNegAmount(r.comprasCostUsd).toFixed(2)})`,
          },
          {
            label: 'Ventas importadas',
            value: `${r.ventasUnits} uds (${r.ventasRows} filas · $${safeNonNegAmount(r.ventasRevenueUsd).toFixed(2)})`,
          },
          {
            label: 'Stock final resultante',
            value: `${r.resultingStockUnits} uds (${r.resultingSkusCount} SKUs)`,
          },
          {
            label: 'Tasas aplicadas',
            value: `USDT ${r.usdtRate.toFixed(2)} · BCV ${r.bcvRate.toFixed(2)}`,
          },
        ],
      };
    }
  }
}

