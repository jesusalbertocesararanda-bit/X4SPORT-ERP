import type { ReceivableItem, SaleRecord } from '../types/erp';

export interface MatchedSaleRowInput {
  id?: string;
  saleId: string;
  quantity?: number | string | null;
  subtotal?: number | string | null;
}

export interface SummarizeSalesLayersOptions {
  /**
   * Filas filtradas a nivel de ítem/línea (como devuelve `filterSalesMulti` en ReportsView).
   * Cuando se omite, se asume filtro por factura completa (sin prorrateo).
   */
  matchedRows?: readonly MatchedSaleRowInput[];
  /**
   * Cuentas por cobrar vivas para calcular saldo CxC pendiente exacto por `saleId`.
   */
  receivables?: readonly ReceivableItem[];
}

export interface SalesLayerSummary {
  salesCount: number;
  unitsCount: number;
  billedUsd: number;

  layer1CostUsd: number;
  grossProfitUsd: number;

  layer2AssignedUsd: number;
  layer2UnassignedUsd: number;
  layer2TotalUsd: number;

  netProfitUsd: number;
  layer3OperatingUsd: number;
  layer4aReinvestmentUsd: number;
  layer4bDividendsUsd: number;

  /**
   * Verificado en `src/utils/finance.ts` (líneas 878-885 y 1003-1008):
   * `layer4GrowthReinvestment` (L4a) YA incluye `layer2ToReinvestment` (L2 s/a).
   */
  layer2UnassignedIncludedInL4a: boolean;
  totalReinvestmentEffectiveUsd: number;

  cxcPendingUsd: number | null;

  grossMarginPct: number | null;
  netMarginPct: number | null;
  netProfitPerUnitUsd: number | null;

  layer1OfBilledPct: number | null;
  layer2OfGrossPct: number | null;
  layer3OfNetPct: number | null;
  layer4aOfPoolPct: number | null;
  layer4bOfPoolPct: number | null;

  excludedVoidedCount: number;
  missingBreakdownCount: number;
  lossSalesCount: number;
  proratedInvoiceCount: number;
  isEstimated: boolean;
  returnedLinkedCount: number;
  roundingDeltaUsd: number;
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const v =
    Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100;
  return v === 0 ? 0 : v;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function hasValidBreakdownObject(sale: SaleRecord): boolean {
  const b = (sale as { breakdown?: unknown }).breakdown;
  return Boolean(b && typeof b === 'object');
}

function resolveFullInvoiceSubtotal(sale: SaleRecord): number {
  if (Array.isArray(sale.items) && sale.items.length > 0) {
    let itemsTotal = 0;
    for (const item of sale.items) {
      itemsTotal += toFiniteNumber(item?.subtotal, 0);
    }
    if (itemsTotal > 0) {
      return itemsTotal;
    }
  }
  const finalPrice = toFiniteNumber(sale.finalPrice, 0);
  if (finalPrice > 0) return finalPrice;
  if (hasValidBreakdownObject(sale)) {
    const gross = toFiniteNumber(sale.breakdown.grossRevenue, 0);
    if (gross > 0) return gross;
  }
  return 0;
}

function resolveFullInvoiceUnits(sale: SaleRecord): number {
  if (Array.isArray(sale.items) && sale.items.length > 0) {
    let units = 0;
    for (const item of sale.items) {
      units += Math.max(0, toFiniteNumber(item?.quantity, 0));
    }
    if (units > 0) return units;
  }
  return Math.max(0, toFiniteNumber(sale.quantity, 0));
}

function isReturnLinked(sale: SaleRecord): boolean {
  if (sale.returnStatus === 'Parcial' || sale.returnStatus === 'Total') {
    return true;
  }
  return toFiniteNumber(sale.returnedAmount, 0) > 0;
}

/**
 * Resume las 4 Capas (L1-L4b) en modo 100% solo lectura a partir de los valores
 * persistidos en `sale.breakdown` (sin recalcular tasas desde `matrixParams`).
 *
 * Identidad verificada en `src/utils/finance.ts`:
 * - `layer4GrowthReinvestment` (L4a) YA suma `layer2ToReinvestment` (L2 s/a).
 * - Por lo tanto `totalReinvestmentEffectiveUsd = round2(layer4aReinvestmentUsd)` (cero doble conteo).
 * - En ventas sin pérdida con breakdown válido:
 *   `L1 + L2_asignada + L3 + L4a + L4b === grossRevenue`.
 */
export function summarizeSalesLayers(
  input: readonly SaleRecord[],
  options?: SummarizeSalesLayersOptions,
): SalesLayerSummary {
  const safeInput = Array.isArray(input) ? input : [];
  const hasMatchedRowsFilter = options?.matchedRows !== undefined;

  // Deduplicación por sale.id sin mutar la entrada
  const uniqueSalesById = new Map<string, SaleRecord>();
  for (const sale of safeInput) {
    if (!sale || typeof sale !== 'object') continue;
    const id = typeof sale.id === 'string' ? sale.id : '';
    if (!id || uniqueSalesById.has(id)) continue;
    uniqueSalesById.set(id, sale);
  }

  // Agrupación de filas coincidentes cuando el reporte filtra por ítem/línea (Caso B)
  const matchedBySaleId = new Map<
    string,
    { subtotal: number; units: number; rowCount: number }
  >();
  if (hasMatchedRowsFilter && Array.isArray(options?.matchedRows)) {
    const seenRowIds = new Set<string>();
    for (const row of options.matchedRows) {
      if (!row || typeof row !== 'object') continue;
      if (typeof row.id === 'string' && row.id) {
        if (seenRowIds.has(row.id)) continue;
        seenRowIds.add(row.id);
      }
      const saleId = typeof row.saleId === 'string' ? row.saleId : '';
      if (!saleId) continue;

      const current = matchedBySaleId.get(saleId) ?? {
        subtotal: 0,
        units: 0,
        rowCount: 0,
      };
      current.subtotal += toFiniteNumber(row.subtotal, 0);
      current.units += Math.max(0, toFiniteNumber(row.quantity, 0));
      current.rowCount += 1;
      matchedBySaleId.set(saleId, current);
    }
  }

  // Mapa de CxC vivas por saleId (solo si se pasan `receivables`)
  const hasReceivablesArray = Array.isArray(options?.receivables);
  const receivableBySaleId = new Map<string, number>();
  if (hasReceivablesArray) {
    const seenReceivableIds = new Set<string>();
    for (const rec of options!.receivables!) {
      if (!rec || typeof rec !== 'object') continue;
      if (typeof rec.id === 'string' && rec.id) {
        if (seenReceivableIds.has(rec.id)) continue;
        seenReceivableIds.add(rec.id);
      }
      if (rec.settledAt) continue;
      const saleId = typeof rec.saleId === 'string' ? rec.saleId : '';
      if (!saleId) continue;
      const pending = toFiniteNumber(rec.amount, 0);
      if (pending <= 0) continue;
      receivableBySaleId.set(
        saleId,
        (receivableBySaleId.get(saleId) ?? 0) + pending,
      );
    }
  }

  let salesCount = 0;
  let unitsCount = 0;
  let billedAcc = 0;

  let l1Acc = 0;
  let grossProfitAcc = 0;
  let l2AssignedAcc = 0;
  let l2UnassignedAcc = 0;
  let netProfitAcc = 0;
  let l3Acc = 0;
  let l4aAcc = 0;
  let l4bAcc = 0;

  let excludedVoidedCount = 0;
  let missingBreakdownCount = 0;
  let lossSalesCount = 0;
  let proratedInvoiceCount = 0;
  let returnedLinkedCount = 0;
  let roundingDeltaAcc = 0;

  let cxcPendingAcc = 0;
  let hasCxcData = false;

  for (const [saleId, sale] of uniqueSalesById) {
    const matched = hasMatchedRowsFilter ? matchedBySaleId.get(saleId) : undefined;

    if (sale.voided === true) {
      if (!hasMatchedRowsFilter || matched) {
        excludedVoidedCount += 1;
      }
      continue;
    }

    if (hasMatchedRowsFilter && !matched) {
      continue;
    }

    salesCount += 1;
    if (isReturnLinked(sale)) {
      returnedLinkedCount += 1;
    }

    const fullSubtotal = resolveFullInvoiceSubtotal(sale);
    const totalItemsCount = Array.isArray(sale.items) ? sale.items.length : 0;

    let isPartialMatch = false;
    let ratio = 1;
    let saleBilled = 0;
    let saleUnits = 0;

    if (hasMatchedRowsFilter && matched) {
      saleBilled = matched.subtotal;
      saleUnits = matched.units;

      const isMultiItemMissingLines =
        totalItemsCount > 1 && matched.rowCount < totalItemsCount;
      const isSubtotalLower = matched.subtotal < fullSubtotal - 0.009;

      if (
        (totalItemsCount > 1 && isSubtotalLower) ||
        (isMultiItemMissingLines && fullSubtotal === 0)
      ) {
        isPartialMatch = true;
        ratio = fullSubtotal > 0 ? matched.subtotal / fullSubtotal : 0;
        if (!Number.isFinite(ratio) || ratio < 0) {
          ratio = 0;
        }
        proratedInvoiceCount += 1;
      }
    } else {
      saleUnits = resolveFullInvoiceUnits(sale);
      saleBilled = hasValidBreakdownObject(sale)
        ? toFiniteNumber(
            sale.breakdown.grossRevenue,
            toFiniteNumber(sale.finalPrice, 0),
          )
        : toFiniteNumber(sale.finalPrice, 0);
    }

    unitsCount += saleUnits;
    billedAcc += saleBilled;

    // CxC pendiente (a nivel de factura para no confundir devengado con caja)
    if (receivableBySaleId.has(saleId)) {
      hasCxcData = true;
      cxcPendingAcc += receivableBySaleId.get(saleId) ?? 0;
    } else if (
      hasReceivablesArray ||
      sale.paymentStatus === 'Pendiente' ||
      sale.paymentStatus === 'Cobrado' ||
      sale.paidAmount !== undefined
    ) {
      hasCxcData = true;
      if (sale.paymentStatus === 'Pendiente' && !hasReceivablesArray) {
        const netSale = Math.max(
          0,
          toFiniteNumber(sale.finalPrice, 0) -
            Math.max(0, toFiniteNumber(sale.returnedAmount, 0)),
        );
        if (sale.paidAmount !== undefined && sale.paidAmount !== null) {
          cxcPendingAcc += Math.max(
            0,
            netSale - Math.max(0, toFiniteNumber(sale.paidAmount, 0)),
          );
        } else {
          cxcPendingAcc += netSale;
        }
      }
    }

    if (!hasValidBreakdownObject(sale)) {
      missingBreakdownCount += 1;
      continue;
    }

    const b = sale.breakdown;
    const rawGrossRevenue = toFiniteNumber(
      b.grossRevenue,
      toFiniteNumber(sale.finalPrice, 0),
    );
    const rawL1 = toFiniteNumber(b.layer1CostRecovery, 0);
    const rawGrossProfit =
      b.grossProfit !== undefined && b.grossProfit !== null
        ? toFiniteNumber(b.grossProfit, rawGrossRevenue - rawL1)
        : rawGrossRevenue - rawL1;
    const rawL2Assigned = toFiniteNumber(b.layer2Commission, 0);
    const rawL2Unassigned = toFiniteNumber(b.layer2ToReinvestment, 0);
    const rawNetProfit = toFiniteNumber(
      b.netProfit,
      rawGrossProfit - (rawL2Assigned + rawL2Unassigned),
    );
    const rawL3 = toFiniteNumber(b.layer3OperatingFund, 0);
    const rawL4a = toFiniteNumber(b.layer4GrowthReinvestment, 0);
    const rawL4b = toFiniteNumber(b.layer4TotalDividends, 0);

    const scale = isPartialMatch ? ratio : 1;

    const sGrossRev = rawGrossRevenue * scale;
    const sL1 = rawL1 * scale;
    const sGrossProfit = rawGrossProfit * scale;
    const sL2Assigned = rawL2Assigned * scale;
    const sL2Unassigned = rawL2Unassigned * scale;
    const sNetProfit = rawNetProfit * scale;
    const sL3 = rawL3 * scale;
    const sL4a = rawL4a * scale;
    const sL4b = rawL4b * scale;

    l1Acc += sL1;
    grossProfitAcc += sGrossProfit;
    l2AssignedAcc += sL2Assigned;
    l2UnassignedAcc += sL2Unassigned;
    netProfitAcc += sNetProfit;
    l3Acc += sL3;
    l4aAcc += sL4a;
    l4bAcc += sL4b;

    if (rawNetProfit < 0) {
      lossSalesCount += 1;
    } else {
      // Identidad verificada: L4a ya incluye L2 sin asignar
      const distributed = sL1 + sL2Assigned + sL3 + sL4a + sL4b;
      roundingDeltaAcc += sGrossRev - distributed;
    }
  }

  const billedUsd = round2(billedAcc);
  const layer1CostUsd = round2(l1Acc);
  const grossProfitUsd = round2(grossProfitAcc);
  const layer2AssignedUsd = round2(l2AssignedAcc);
  const layer2UnassignedUsd = round2(l2UnassignedAcc);
  const layer2TotalUsd = round2(l2AssignedAcc + l2UnassignedAcc);
  const netProfitUsd = round2(netProfitAcc);
  const layer3OperatingUsd = round2(l3Acc);
  const layer4aReinvestmentUsd = round2(l4aAcc);
  const layer4bDividendsUsd = round2(l4bAcc);

  // En `finance.ts`, `layer4GrowthReinvestment` YA incluye `layer2ToReinvestment`
  const layer2UnassignedIncludedInL4a = true;
  const totalReinvestmentEffectiveUsd = round2(layer4aReinvestmentUsd);

  const l4PoolAcc = l4aAcc + l4bAcc;

  return {
    salesCount,
    unitsCount: round2(unitsCount),
    billedUsd,

    layer1CostUsd,
    grossProfitUsd,

    layer2AssignedUsd,
    layer2UnassignedUsd,
    layer2TotalUsd,

    netProfitUsd,
    layer3OperatingUsd,
    layer4aReinvestmentUsd,
    layer4bDividendsUsd,

    layer2UnassignedIncludedInL4a,
    totalReinvestmentEffectiveUsd,

    cxcPendingUsd: hasCxcData ? round2(cxcPendingAcc) : null,

    grossMarginPct: billedAcc > 0 ? round2((grossProfitAcc / billedAcc) * 100) : null,
    netMarginPct: billedAcc > 0 ? round2((netProfitAcc / billedAcc) * 100) : null,
    netProfitPerUnitUsd:
      unitsCount > 0 ? round2(netProfitAcc / unitsCount) : null,

    layer1OfBilledPct: billedAcc > 0 ? round2((l1Acc / billedAcc) * 100) : null,
    layer2OfGrossPct:
      grossProfitAcc > 0
        ? round2(((l2AssignedAcc + l2UnassignedAcc) / grossProfitAcc) * 100)
        : null,
    layer3OfNetPct: netProfitAcc > 0 ? round2((l3Acc / netProfitAcc) * 100) : null,
    layer4aOfPoolPct: l4PoolAcc > 0 ? round2((l4aAcc / l4PoolAcc) * 100) : null,
    layer4bOfPoolPct: l4PoolAcc > 0 ? round2((l4bAcc / l4PoolAcc) * 100) : null,

    excludedVoidedCount,
    missingBreakdownCount,
    lossSalesCount,
    proratedInvoiceCount,
    isEstimated: proratedInvoiceCount > 0,
    returnedLinkedCount,
    roundingDeltaUsd: round2(roundingDeltaAcc),
  };
}
