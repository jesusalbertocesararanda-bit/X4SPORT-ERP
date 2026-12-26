import type {
  AppState,
  InventoryItem,
  PartnerName,
  PurchaseBatchRecord,
  SaleRecord,
  WarehouseRecord,
} from '../types/erp';
import {
  extractTeamFromModel,
  isUnassignedSeller,
  normalizeVersionDisplay,
  round2,
} from './finance';
import {
  computeSkuStockSegregation,
  resolveEffectiveWarehouses,
  resolveWarehouseById,
} from './warehouses';

export type ProfitabilityGroupBy = 'team' | 'league' | 'version';

export interface DateFilterRange {
  dateFrom?: string;
  dateTo?: string;
}

export interface InventoryRotationRow {
  skuId: string;
  model: string;
  team: string;
  version: string;
  size: string;
  /** Stock estrictamente comercializable (excluye almacenes 'no_movilizable'). */
  sellableStock: number;
  /** Unidades excluidas en almacenes 'no_movilizable' (solo informativo). */
  nonMovableStock: number;
  unitsSold: number;
  /** unitsSold / sellableStock; null si no hay ventas o no hay stock comercializable. */
  rotationRate: number | null;
  rotationLabel: 'Alta' | 'Media' | 'Baja' | 'Agotado' | 'Sin rotación';
  /** Promedio ponderado de días en bodega de las unidades disponibles (desde fifoBatches). */
  avgDaysInWarehouse: number | null;
  daysSinceLastSale: number | null;
  fifoValueUsd: number;
}

export interface InventoryRotationSummary {
  rows: InventoryRotationRow[];
  totalSellableUnits: number;
  totalNonMovableUnits: number;
  totalFifoValueUsd: number;
  totalUnitsSold: number;
  avgRotationRate: number | null;
  avgDaysInWarehouse: number | null;
  skusWithoutRotation: number;
}

export interface ProfitabilityGroupRow {
  key: string;
  label: string;
  unitsSold: number;
  salesLinesCount: number;
  revenueUsd: number;
  cogsUsd: number;
  grossMarginUsd: number;
  grossMarginPct: number;
  commission4PctUsd: number;
  netProfitUsd: number;
  netMarginPct: number;
}

export interface FulfillmentConversionSummary {
  // Ventas / Pedidos de clientes (sin contar dos veces una venta a crédito o pagada)
  totalSalesOrders: number;
  completedSalesCount: number;
  pendingSalesCount: number;
  voidedSalesCount: number;
  salesCompletionRatePct: number | null;
  salesVoidRatePct: number | null;
  // Órdenes de importación / envíos (lotes)
  totalBatches: number;
  receivedBatchesCount: number;
  inTransitBatchesCount: number;
  batchCompletionRatePct: number | null;
  // Combinado informativo
  overallTotalOrders: number;
  overallCompletedCount: number;
  overallConversionRatePct: number | null;
}

export interface BatchCostTrendPoint {
  batchId: string;
  referenceName: string;
  dateIso: string;
  shippingType: string;
  status: string;
  totalUnits: number;
  totalFactoryCost: number;
  totalFreightCost: number;
  totalLandedCost: number;
  freightPerUnit: number;
  landedUnitCost: number;
  freightSharePct: number;
  /** Variación % del flete por unidad vs el lote anterior (null en el 1er lote o div/0). */
  freightDeltaPct: number | null;
  /** Variación % del costo landed por unidad vs el lote anterior (null en el 1er lote o div/0). */
  landedDeltaPct: number | null;
}

export interface BatchCostTrendSummary {
  points: BatchCostTrendPoint[];
  hasEnoughData: boolean;
  overallFreightDeltaPct: number | null;
  overallLandedDeltaPct: number | null;
  avgFreightPerUnit: number;
  avgLandedUnitCost: number;
}

export interface DetailedSellerStatRow {
  sellerKey: PartnerName | 'Sin asignar';
  label: string;
  salesCount: number;
  unitsSold: number;
  revenueUsd: number;
  cogsUsd: number;
  grossMarginUsd: number;
  commission4PctPeriodUsd: number;
  accumulatedFundCommissionUsd: number | null;
  revenueSharePct: number;
  avgTicketUsd: number;
}

const SELLERS_ORDER: PartnerName[] = ['Jesús', 'Josué', 'Gabriel'];

function safeDivide(num: number, den: number): number | null {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
  const val = num / den;
  return Number.isFinite(val) ? val : null;
}

function pctChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }
  const val = ((current - previous) / previous) * 100;
  return Number.isFinite(val) ? round2(val) : null;
}

function extractIsoDate(raw?: string): string {
  if (!raw) return '';
  const clean = raw.trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(clean);
  if (m) return m[1];
  const parsed = new Date(clean);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

function diffDaysUtc(fromIso: string, toIso: string): number | null {
  if (!fromIso || !toIso) return null;
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const diff = Math.floor((b - a) / 86_400_000);
  return diff >= 0 ? diff : 0;
}

function isInDateRange(dateIso: string, range?: DateFilterRange): boolean {
  if (!range?.dateFrom && !range?.dateTo) return true;
  if (!dateIso) return false;
  if (range.dateFrom && dateIso < range.dateFrom) return false;
  if (range.dateTo && dateIso > range.dateTo) return false;
  return true;
}

export function inferLeagueFromTeam(rawTeam?: string, rawModel?: string): string {
  const hay = `${rawTeam ?? ''} ${rawModel ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (
    /\b(real madrid|barcelona|fcb|atletico|sevilla|valencia|betis|athletic|villarreal)\b/.test(
      hay,
    )
  ) {
    return 'LaLiga';
  }
  if (
    /\b(manchester city|manchester united|liverpool|arsenal|chelsea|tottenham|newcastle|aston villa)\b/.test(
      hay,
    )
  ) {
    return 'Premier League';
  }
  if (/\b(psg|paris|marseille|monaco|lyon)\b/.test(hay)) {
    return 'Ligue 1';
  }
  if (
    /\b(inter|milan|juventus|napoli|roma|lazio|atalanta)\b/.test(hay)
  ) {
    return 'Serie A';
  }
  if (/\b(bayern|dortmund|leverkusen|leipzig)\b/.test(hay)) {
    return 'Bundesliga';
  }
  if (
    /\b(venezuela|vinotinto|argentina|brasil|brazil|espana|spain|francia|france|portugal|inglaterra|england|alemania|germany|colombia|uruguay|seleccion|selecciones|mexico|eeuu|usa)\b/.test(
      hay,
    )
  ) {
    return 'Selecciones';
  }
  return 'Otros / Clubes';
}

interface NormalizedSaleLine {
  saleId: string;
  skuId: string;
  dateIso: string;
  team: string;
  league: string;
  version: string;
  quantity: number;
  revenueUsd: number;
  cogsUsd: number;
  grossMarginUsd: number;
  commission4PctUsd: number;
  seller: SaleRecord['seller'];
}

function expandActiveSaleLines(
  sales: readonly SaleRecord[] | undefined,
  range?: DateFilterRange,
): NormalizedSaleLine[] {
  const out: NormalizedSaleLine[] = [];
  for (const sale of sales ?? []) {
    if (sale.voided) continue;
    const dateIso = extractIsoDate(sale.saleDate || sale.createdAt);
    if (!isInDateRange(dateIso, range)) continue;

    const hasItems = Array.isArray(sale.items) && sale.items.length > 0;
    const saleGrossRev = Math.max(0, Number(sale.finalPrice) || 0);
    const saleLayer2Comm = Number(sale.breakdown?.layer2Commission);
    const hasExplicitCommission = Number.isFinite(saleLayer2Comm);

    if (hasItems) {
      const items = sale.items!;
      const totalLineSub = items.reduce(
        (sum, l) => sum + Math.max(0, Number(l.subtotal) || 0),
        0,
      );
      for (const line of items) {
        const qty = Math.max(0, Math.floor(Number(line.quantity) || 0));
        if (qty <= 0) continue;
        const rev = round2(Math.max(0, Number(line.subtotal) || 0));
        const cogs = round2(
          Number.isFinite(Number(line.totalLineCogs))
            ? Math.max(0, Number(line.totalLineCogs))
            : Math.max(0, Number(line.unitCogs) || Number(sale.unitCogs) || 0) * qty,
        );
        const grossMargin = round2(rev - cogs);
        const team = (
          line.team ||
          sale.team ||
          extractTeamFromModel(line.modelLabel || sale.modelLabel) ||
          'Otro'
        ).trim();
        const version = normalizeVersionDisplay(line.version || sale.version);
        const league = inferLeagueFromTeam(team, line.modelLabel || sale.modelLabel);

        // Regla X4SPORT ERP: comisión del 4% únicamente sobre margen bruto positivo (para vendedores asignados)
        let comm = 0;
        if (!isUnassignedSeller(sale.seller)) {
          if (hasExplicitCommission && saleLayer2Comm >= 0 && totalLineSub > 0 && saleGrossRev > 0) {
            const share = Math.min(1, Math.max(0, rev / totalLineSub));
            comm = round2(saleLayer2Comm * share);
          } else if (grossMargin > 0) {
            comm = round2(grossMargin * 0.04);
          }
        }

        out.push({
          saleId: sale.id,
          skuId: line.skuId || sale.skuId,
          dateIso,
          team,
          league,
          version,
          quantity: qty,
          revenueUsd: rev,
          cogsUsd: cogs,
          grossMarginUsd: grossMargin,
          commission4PctUsd: comm,
          seller: sale.seller,
        });
      }
    } else {
      const qty = Math.max(0, Math.floor(Number(sale.quantity) || 0));
      if (qty <= 0) continue;
      const rev = round2(saleGrossRev);
      const cogs = round2(Math.max(0, Number(sale.unitCogs) || 0) * qty);
      const grossMargin = round2(rev - cogs);
      const team = (
        sale.team ||
        extractTeamFromModel(sale.modelLabel) ||
        'Otro'
      ).trim();
      const version = normalizeVersionDisplay(sale.version);
      const league = inferLeagueFromTeam(team, sale.modelLabel);

      let comm = 0;
      if (!isUnassignedSeller(sale.seller)) {
        if (hasExplicitCommission && saleLayer2Comm >= 0) {
          comm = round2(saleLayer2Comm);
        } else if (grossMargin > 0) {
          comm = round2(grossMargin * 0.04);
        }
      }

      out.push({
        saleId: sale.id,
        skuId: sale.skuId,
        dateIso,
        team,
        league,
        version,
        quantity: qty,
        revenueUsd: rev,
        cogsUsd: cogs,
        grossMarginUsd: grossMargin,
        commission4PctUsd: comm,
        seller: sale.seller,
      });
    }
  }
  return out;
}

/**
 * KPI 1: Rotación de Inventario y Días en Bodega.
 * Segrega estrictamente el stock en almacenes 'no_movilizable' para no inflar la rotación comercial.
 */
export function computeInventoryRotationStats(
  state: AppState,
  options?: {
    anchorDate?: string;
    dateRange?: DateFilterRange;
    /** Almacén filtrado actualmente (undefined / 'Todos' evalúa segregación global). */
    warehouseFilter?: string;
    /** Mapa original de almacenes cuando `state` ya viene proyectado por almacén. */
    originalWarehouses?: readonly WarehouseRecord[];
    /** Inventario original sin filtrar para mostrar segregación 'no_movilizable' aparte si aplica. */
    originalInventory?: readonly InventoryItem[];
  },
): InventoryRotationSummary {
  const anchorIso =
    extractIsoDate(options?.anchorDate) || new Date().toISOString().slice(0, 10);
  const warehouses = resolveEffectiveWarehouses(
    options?.originalWarehouses ?? state.warehouses,
  );
  const isAllWh =
    !options?.warehouseFilter ||
    options.warehouseFilter.trim() === '' ||
    options.warehouseFilter === 'Todos' ||
    options.warehouseFilter === 'all';
  const filteredWh = !isAllWh
    ? resolveWarehouseById(options?.warehouseFilter, warehouses)
    : undefined;

  const activeLines = expandActiveSaleLines(state.sales, options?.dateRange);
  const soldBySku = new Map<string, { qty: number; lastSaleDate: string }>();
  for (const line of activeLines) {
    if (!line.skuId) continue;
    const prev = soldBySku.get(line.skuId);
    if (!prev) {
      soldBySku.set(line.skuId, { qty: line.quantity, lastSaleDate: line.dateIso });
    } else {
      prev.qty += line.quantity;
      if (line.dateIso && (!prev.lastSaleDate || line.dateIso > prev.lastSaleDate)) {
        prev.lastSaleDate = line.dateIso;
      }
    }
  }

  let totalSellableUnits = 0;
  let totalNonMovableUnits = 0;
  let totalFifoValueUsd = 0;
  let totalUnitsSold = 0;
  let weightedDaysSum = 0;
  let weightedDaysUnits = 0;
  let skusWithoutRotation = 0;

  const rows: InventoryRotationRow[] = [];

  for (const item of state.inventory ?? []) {
    // Segregación estricta: si se filtra un almacén específico, usamos ese tipo;
    // si es 'Todos', excluimos todo stock ubicado en almacenes 'no_movilizable'.
    let sellableStock = 0;
    let nonMovableStock = 0;

    if (filteredWh) {
      const unitsHere = Math.max(0, Math.floor(Number(item.stock) || 0));
      if (filteredWh.type === 'no_movilizable') {
        nonMovableStock = unitsHere;
      } else {
        sellableStock = unitsHere;
      }
    } else {
      const seg = computeSkuStockSegregation(item, warehouses);
      sellableStock = seg.sellableStock;
      nonMovableStock = seg.nonMovableStock;
    }

    const soldInfo = soldBySku.get(item.id);
    const unitsSold = soldInfo?.qty ?? 0;

    // Costo unitario FIFO promedio sobre lotes restantes o cogs actual
    const activeBatches = (item.fifoBatches ?? []).filter(
      (b) => (Number(b.remainingQuantity) || 0) > 0,
    );
    let itemAvgDays: number | null = null;
    if (activeBatches.length > 0) {
      let bDaysSum = 0;
      let bQtySum = 0;
      for (const b of activeBatches) {
        const d = diffDaysUtc(extractIsoDate(b.entryDate), anchorIso);
        const q = Math.max(0, Number(b.remainingQuantity) || 0);
        if (d !== null && q > 0) {
          bDaysSum += d * q;
          bQtySum += q;
        }
      }
      if (bQtySum > 0) {
        itemAvgDays = round2(bDaysSum / bQtySum);
      }
    }

    const fifoValueUsd = round2(sellableStock * Math.max(0, Number(item.cogs) || 0));
    const daysSinceLastSale = soldInfo?.lastSaleDate
      ? diffDaysUtc(soldInfo.lastSaleDate, anchorIso)
      : null;

    let rotationRate: number | null = null;
    let rotationLabel: InventoryRotationRow['rotationLabel'];

    if (unitsSold <= 0) {
      rotationRate = null;
      rotationLabel = 'Sin rotación';
      if (sellableStock > 0) skusWithoutRotation += 1;
    } else if (sellableStock <= 0) {
      rotationRate = null;
      rotationLabel = 'Agotado';
    } else {
      const rate = safeDivide(unitsSold, sellableStock);
      rotationRate = rate !== null ? round2(rate) : null;
      if (rotationRate === null) {
        rotationLabel = 'Sin rotación';
      } else if (rotationRate >= 1) {
        rotationLabel = 'Alta';
      } else if (rotationRate >= 0.4) {
        rotationLabel = 'Media';
      } else {
        rotationLabel = 'Baja';
      }
    }

    totalSellableUnits += sellableStock;
    totalNonMovableUnits += nonMovableStock;
    totalFifoValueUsd = round2(totalFifoValueUsd + fifoValueUsd);
    totalUnitsSold += unitsSold;

    if (itemAvgDays !== null && sellableStock > 0) {
      weightedDaysSum += itemAvgDays * sellableStock;
      weightedDaysUnits += sellableStock;
    }

    if (sellableStock > 0 || nonMovableStock > 0 || unitsSold > 0) {
      rows.push({
        skuId: item.id,
        model: item.model,
        team: item.team || 'Otro',
        version: normalizeVersionDisplay(item.version),
        size: item.size,
        sellableStock,
        nonMovableStock,
        unitsSold,
        rotationRate,
        rotationLabel,
        avgDaysInWarehouse: itemAvgDays,
        daysSinceLastSale,
        fifoValueUsd,
      });
    }
  }

  // Si estamos en filtro 'Todos' y se pasó inventario original, sumar no movilizables si algún SKU no estaba en el subconjunto
  if (!filteredWh && options?.originalInventory) {
    let origNonMov = 0;
    for (const item of options.originalInventory) {
      origNonMov += computeSkuStockSegregation(item, warehouses).nonMovableStock;
    }
    totalNonMovableUnits = origNonMov;
  }

  rows.sort((a, b) => {
    const rateA = a.rotationRate ?? -1;
    const rateB = b.rotationRate ?? -1;
    if (rateB !== rateA) return rateB - rateA;
    if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
    return b.sellableStock - a.sellableStock;
  });

  const avgRotation = safeDivide(totalUnitsSold, totalSellableUnits);
  const avgDays = safeDivide(weightedDaysSum, weightedDaysUnits);

  return {
    rows,
    totalSellableUnits,
    totalNonMovableUnits,
    totalFifoValueUsd,
    totalUnitsSold,
    avgRotationRate: avgRotation !== null ? round2(avgRotation) : null,
    avgDaysInWarehouse: avgDays !== null ? round2(avgDays) : null,
    skusWithoutRotation,
  };
}

/**
 * KPI 2: Rentabilidad por Categoría / Equipo / Liga.
 * Respeta FIFO y deducción de comisión del 4% únicamente sobre margen bruto positivo.
 */
export function computeProfitabilityByGroup(
  sales: readonly SaleRecord[] | undefined,
  groupBy: ProfitabilityGroupBy,
  dateRange?: DateFilterRange,
): ProfitabilityGroupRow[] {
  const lines = expandActiveSaleLines(sales, dateRange);
  const map = new Map<string, ProfitabilityGroupRow>();

  for (const line of lines) {
    const rawLabel =
      groupBy === 'team'
        ? line.team || 'Otro'
        : groupBy === 'league'
          ? line.league || 'Otros / Clubes'
          : line.version || 'Fan';
    const key = rawLabel.toLowerCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        label: rawLabel,
        unitsSold: line.quantity,
        salesLinesCount: 1,
        revenueUsd: line.revenueUsd,
        cogsUsd: line.cogsUsd,
        grossMarginUsd: line.grossMarginUsd,
        grossMarginPct: 0,
        commission4PctUsd: line.commission4PctUsd,
        netProfitUsd: round2(line.grossMarginUsd - line.commission4PctUsd),
        netMarginPct: 0,
      });
    } else {
      existing.unitsSold += line.quantity;
      existing.salesLinesCount += 1;
      existing.revenueUsd = round2(existing.revenueUsd + line.revenueUsd);
      existing.cogsUsd = round2(existing.cogsUsd + line.cogsUsd);
      existing.grossMarginUsd = round2(
        existing.grossMarginUsd + line.grossMarginUsd,
      );
      existing.commission4PctUsd = round2(
        existing.commission4PctUsd + line.commission4PctUsd,
      );
      existing.netProfitUsd = round2(
        existing.grossMarginUsd - existing.commission4PctUsd,
      );
    }
  }

  const rows = Array.from(map.values()).map((row) => {
    const gmPct = safeDivide(row.grossMarginUsd * 100, row.revenueUsd);
    const nmPct = safeDivide(row.netProfitUsd * 100, row.revenueUsd);
    return {
      ...row,
      grossMarginPct: gmPct !== null ? round2(gmPct) : 0,
      netMarginPct: nmPct !== null ? round2(nmPct) : 0,
    };
  });

  rows.sort((a, b) => b.netProfitUsd - a.netProfitUsd || b.revenueUsd - a.revenueUsd);
  return rows;
}

/**
 * KPI 3: Tasa de Conversión de Preventas y Envíos.
 * Opera sobre registros únicos (`sales` y `purchaseBatches`) evitando contar dos veces
 * un pedido convertido a venta cobrada o un lote recibido.
 */
export function computeFulfillmentConversionStats(
  sales: readonly SaleRecord[] | undefined,
  purchaseBatches: readonly PurchaseBatchRecord[] | undefined,
  dateRange?: DateFilterRange,
): FulfillmentConversionSummary {
  const seenSaleIds = new Set<string>();
  let completedSalesCount = 0;
  let pendingSalesCount = 0;
  let voidedSalesCount = 0;

  for (const sale of sales ?? []) {
    if (!sale?.id || seenSaleIds.has(sale.id)) continue;
    const dateIso = extractIsoDate(sale.saleDate || sale.createdAt);
    if (!isInDateRange(dateIso, dateRange)) continue;
    seenSaleIds.add(sale.id);

    if (sale.voided) {
      voidedSalesCount += 1;
    } else if (sale.paymentStatus === 'Cobrado') {
      completedSalesCount += 1;
    } else {
      pendingSalesCount += 1;
    }
  }

  const totalSalesOrders =
    completedSalesCount + pendingSalesCount + voidedSalesCount;
  const salesCompletion = safeDivide(completedSalesCount * 100, totalSalesOrders);
  const salesVoid = safeDivide(voidedSalesCount * 100, totalSalesOrders);

  const seenBatchIds = new Set<string>();
  let receivedBatchesCount = 0;
  let inTransitBatchesCount = 0;

  for (const batch of purchaseBatches ?? []) {
    if (!batch?.id || seenBatchIds.has(batch.id)) continue;
    const dateIso = extractIsoDate(
      batch.receivedDate || batch.entryDate || batch.createdAt,
    );
    if (!isInDateRange(dateIso, dateRange)) continue;
    seenBatchIds.add(batch.id);

    if (batch.status === 'RECIBIDO EN BODEGA') {
      receivedBatchesCount += 1;
    } else {
      inTransitBatchesCount += 1;
    }
  }

  const totalBatches = receivedBatchesCount + inTransitBatchesCount;
  const batchCompletion = safeDivide(receivedBatchesCount * 100, totalBatches);

  const overallTotalOrders = totalSalesOrders + totalBatches;
  const overallCompletedCount = completedSalesCount + receivedBatchesCount;
  const overallConversion = safeDivide(
    overallCompletedCount * 100,
    overallTotalOrders,
  );

  return {
    totalSalesOrders,
    completedSalesCount,
    pendingSalesCount,
    voidedSalesCount,
    salesCompletionRatePct: salesCompletion !== null ? round2(salesCompletion) : null,
    salesVoidRatePct: salesVoid !== null ? round2(salesVoid) : null,
    totalBatches,
    receivedBatchesCount,
    inTransitBatchesCount,
    batchCompletionRatePct: batchCompletion !== null ? round2(batchCompletion) : null,
    overallTotalOrders,
    overallCompletedCount,
    overallConversionRatePct:
      overallConversion !== null ? round2(overallConversion) : null,
  };
}

/**
 * KPI 4: Análisis de Lotes Históricos con Tendencia de Costos y Flete.
 * Si hay menos de 2 lotes, marca `hasEnoughData: false` para mostrar "Sin datos suficientes".
 */
export function computeBatchCostTrendStats(
  purchaseBatches: readonly PurchaseBatchRecord[] | undefined,
  dateRange?: DateFilterRange,
): BatchCostTrendSummary {
  const valid = (purchaseBatches ?? [])
    .filter((b) => {
      if (!b || !b.id) return false;
      const units = Math.max(0, Number(b.totalUnits || b.orderedTotalUnits) || 0);
      if (units <= 0) return false;
      const d = extractIsoDate(b.receivedDate || b.entryDate || b.createdAt);
      return isInDateRange(d, dateRange);
    })
    .map((b) => ({
      batch: b,
      dateIso: extractIsoDate(b.receivedDate || b.entryDate || b.createdAt),
    }))
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso));

  const points: BatchCostTrendPoint[] = [];
  let sumFreight = 0;
  let sumLanded = 0;
  let sumUnits = 0;

  for (let i = 0; i < valid.length; i++) {
    const { batch, dateIso } = valid[i];
    const totalUnits = Math.max(
      0,
      Number(batch.totalUnits || batch.orderedTotalUnits) || 0,
    );
    const totalFactoryCost = round2(Math.max(0, Number(batch.totalFactoryCost) || 0));
    const totalFreightCost = round2(
      Math.max(
        0,
        Number(batch.totalFreightCost ?? batch.estimatedFreightCost) || 0,
      ),
    );
    const totalLandedCost = round2(
      Math.max(
        0,
        Number(batch.totalLandedCost) || totalFactoryCost + totalFreightCost,
      ),
    );

    const fPerUnit = safeDivide(totalFreightCost, totalUnits);
    const lPerUnit = safeDivide(totalLandedCost, totalUnits);
    const freightPerUnit = fPerUnit !== null ? round2(fPerUnit) : 0;
    const landedUnitCost = lPerUnit !== null ? round2(lPerUnit) : 0;
    const share = safeDivide(totalFreightCost * 100, totalLandedCost);

    const prev = i > 0 ? points[i - 1] : null;
    points.push({
      batchId: batch.id,
      referenceName: batch.referenceName || batch.id,
      dateIso: dateIso || 'Sin fecha',
      shippingType: batch.shippingType || 'N/A',
      status: batch.status,
      totalUnits,
      totalFactoryCost,
      totalFreightCost,
      totalLandedCost,
      freightPerUnit,
      landedUnitCost,
      freightSharePct: share !== null ? round2(share) : 0,
      freightDeltaPct: prev ? pctChange(freightPerUnit, prev.freightPerUnit) : null,
      landedDeltaPct: prev ? pctChange(landedUnitCost, prev.landedUnitCost) : null,
    });

    sumFreight += totalFreightCost;
    sumLanded += totalLandedCost;
    sumUnits += totalUnits;
  }

  const hasEnoughData = points.length >= 2;
  const first = points[0];
  const last = points[points.length - 1];
  const avgFreight = safeDivide(sumFreight, sumUnits);
  const avgLanded = safeDivide(sumLanded, sumUnits);

  return {
    points,
    hasEnoughData,
    overallFreightDeltaPct:
      hasEnoughData && first && last
        ? pctChange(last.freightPerUnit, first.freightPerUnit)
        : null,
    overallLandedDeltaPct:
      hasEnoughData && first && last
        ? pctChange(last.landedUnitCost, first.landedUnitCost)
        : null,
    avgFreightPerUnit: avgFreight !== null ? round2(avgFreight) : 0,
    avgLandedUnitCost: avgLanded !== null ? round2(avgLanded) : 0,
  };
}

/**
 * KPI 5: Comisiones y Rendimiento Detallado por Vendedor (incluye 'Sin asignar').
 * Respeta filtro de fechas y almacén (vía `state` proyectado) sin alterar `state.funds`.
 */
export function computeDetailedSellerStats(
  state: AppState,
  options?: {
    dateRange?: DateFilterRange;
    includeAccumulatedFund?: boolean;
  },
): DetailedSellerStatRow[] {
  const activeLines = expandActiveSaleLines(state.sales, options?.dateRange);
  const buckets = new Map<
    PartnerName | 'Sin asignar',
    {
      saleIds: Set<string>;
      unitsSold: number;
      revenueUsd: number;
      cogsUsd: number;
      grossMarginUsd: number;
      commission4PctPeriodUsd: number;
    }
  >();

  const keys: Array<PartnerName | 'Sin asignar'> = [
    ...SELLERS_ORDER,
    'Sin asignar',
  ];
  for (const k of keys) {
    buckets.set(k, {
      saleIds: new Set(),
      unitsSold: 0,
      revenueUsd: 0,
      cogsUsd: 0,
      grossMarginUsd: 0,
      commission4PctPeriodUsd: 0,
    });
  }

  let totalRevenue = 0;
  for (const line of activeLines) {
    const key: PartnerName | 'Sin asignar' = isUnassignedSeller(line.seller)
      ? 'Sin asignar'
      : SELLERS_ORDER.includes(line.seller as PartnerName)
        ? (line.seller as PartnerName)
        : 'Sin asignar';

    const b = buckets.get(key)!;
    b.saleIds.add(line.saleId);
    b.unitsSold += line.quantity;
    b.revenueUsd = round2(b.revenueUsd + line.revenueUsd);
    b.cogsUsd = round2(b.cogsUsd + line.cogsUsd);
    b.grossMarginUsd = round2(b.grossMarginUsd + line.grossMarginUsd);
    b.commission4PctPeriodUsd = round2(
      b.commission4PctPeriodUsd + line.commission4PctUsd,
    );
    totalRevenue = round2(totalRevenue + line.revenueUsd);
  }

  return keys.map((key) => {
    const b = buckets.get(key)!;
    const salesCount = b.saleIds.size;
    const share = safeDivide(b.revenueUsd * 100, totalRevenue);
    const avgTicket = safeDivide(b.revenueUsd, salesCount);
    const accumulatedFund =
      options?.includeAccumulatedFund && key !== 'Sin asignar'
        ? round2(Number(state.funds?.commissionsBySeller?.[key]) || 0)
        : null;

    return {
      sellerKey: key,
      label: key,
      salesCount,
      unitsSold: b.unitsSold,
      revenueUsd: b.revenueUsd,
      cogsUsd: b.cogsUsd,
      grossMarginUsd: b.grossMarginUsd,
      commission4PctPeriodUsd: b.commission4PctPeriodUsd,
      accumulatedFundCommissionUsd: accumulatedFund,
      revenueSharePct: share !== null ? round2(share) : 0,
      avgTicketUsd: avgTicket !== null ? round2(avgTicket) : 0,
    };
  });
}
