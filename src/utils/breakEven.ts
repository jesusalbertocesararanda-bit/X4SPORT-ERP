import type {
  InventoryItem,
  MatrixConfigParams,
  OperatingExpenseRecord,
  SaleRecord,
} from '../types/erp';

export type BreakEvenPeriod = 'month' | '30d' | 'all';

export const HISTORICAL_BASE_EXPENSE_ID = 'exp-hist-base';

/**
 * Capital base referencial editable en pantalla (NO se suma automáticamente desde
 * `capitalInjections` para evitar contaminar con registros de migración/ajustes).
 * Jesús $1,112.92 + Josué $838.62 + Gabriel $122.76 = $2,074.30.
 */
export const DEFAULT_REFERENCE_CAPITAL_BASE_USD = 2074.3;

export const DEFAULT_AIR_FIFO_COST = 14.35;
export const DEFAULT_MARITIME_FIFO_COST = 7.12;
export const DEFAULT_SIMULATOR_FIXED_COSTS = 100;
export const DEFAULT_SIMULATOR_PRICE = 20;

export interface NormalizedMatrixRates {
  commissionRate: number; // decimal en [0, 1), ej. 0.04
  operatingFundRate: number; // decimal en [0, 1), ej. 0.10
  commissionPctLabel: string; // ej. "4"
  operatingFundPctLabel: string; // ej. "10"
}

export interface UnitEconomicsResult {
  price: number;
  fifoCost: number;
  grossProfit: number;
  commissionL2: number;
  contributionMargin: number;
  contributionMarginPct: number; // decimal en [0, 1]
  l3PerUnitExact: number; // SIN redondear para divisiones precisas de meta L3
}

export interface BreakEvenThresholds {
  unidades: number | null;
  ventasUsd: number | null;
  ventasUnidadesUsd: number | null;
  unidadesL3: number | null;
  ventasL3Usd: number | null;
}

export interface PaybackSummary {
  capitalBase: number;
  contribucionAcumulada: number;
  capitalRestante: number;
  porcentajeRecuperado: number | null;
  isRecovered: boolean;
  unidadesRestantes: number | null;
  ventasRestantesUsd: number | null;
}

export interface BreakEvenPeriodSummary {
  period: BreakEvenPeriod;
  periodLabel: string;
  ventasPeriodo: number;
  unidadesPeriodo: number;
  contribucionNetaPeriodo: number;
  l3GeneradoPeriodo: number;
  gastosOperativosPeriodo: number;
  ticketPromedioUnidad: number;
  mcPromedioUnidad: number;
  mcPctPeriodo: number;
  coberturaPct: number | null;
  equilibrioVentasUsd: number | null;
  equilibrioUnidades: number | null;
  metaL3VentasUsd: number | null;
  metaL3Unidades: number | null;
  faltanteContribucion: number;
  faltanteVentasUsd: number | null;
  faltanteUnidades: number | null;
  excedenteContribucion: number;
  l3FaltanteUsd: number;
  includesHistoricalBaseExpense: boolean;
  voidedSalesExcluded: number;
}

export interface ComparisonScenario {
  id: string;
  label: string;
  price: number;
  fifoCost: number;
  note?: string;
}

export const COMPARISON_SCENARIOS: readonly ComparisonScenario[] = [
  {
    id: 'player-20-air',
    label: 'Player $20 · Aéreo',
    price: 20,
    fifoCost: 14.35,
  },
  {
    id: 'player-20-maritime',
    label: 'Player $20 · Marítimo',
    price: 20,
    fifoCost: 7.12,
  },
  {
    id: 'player-20-maritime-768',
    label: 'Player $20 · Marítimo (lote $7.68)',
    price: 20,
    fifoCost: 7.68,
  },
  {
    id: 'combo-15-maritime',
    label: 'Combo 3x ($15/ud) · Marítimo',
    price: 15,
    fifoCost: 7.12,
  },
  {
    id: 'combo-15-air',
    label: 'Combo 3x ($15/ud) · Aéreo',
    price: 15,
    fifoCost: 14.35,
  },
  {
    id: 'promo-15-air-1472',
    label: 'Promo $15 · Aéreo',
    price: 15,
    fifoCost: 14.72,
  },
];

// ---------------------------------------------------------------------------
// Helpers puros numéricos y de fecha local (sin efectos secundarios)
// ---------------------------------------------------------------------------

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function sanitizeNonNegative(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

/**
 * Redondeo hacia arriba tolerante a ruido binario IEEE 754
 * (ej. 14.55 / 4.85 = 3.0000000000000004 → 3, nunca 4).
 */
export function ceilSafe(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (numerator <= 0) return 0;
  if (denominator <= 0) return null;
  const result = Math.ceil(numerator / denominator - 1e-9);
  return Number.isFinite(result) ? Math.max(0, result) : null;
}

function formatPctLabel(decimalRate: number): string {
  const pct = round2(decimalRate * 100);
  if (Number.isInteger(pct)) return String(pct);
  return pct.toFixed(2).replace(/\.?0+$/, '');
}

function normalizeSingleRate(raw: unknown, fallbackDecimal: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num < 0) return fallbackDecimal;
  const decimal = num > 1 ? num / 100 : num;
  if (decimal >= 1) return 0.9999;
  return decimal;
}

/**
 * Normaliza tasas de `matrixParams` aceptando escala entera (4, 10)
 * o decimal (0.04, 0.10).
 */
export function normalizeMatrixRates(
  matrixParams?: Partial<Pick<MatrixConfigParams, 'commissionPct' | 'operatingFundPct'>> | null,
): NormalizedMatrixRates {
  const commissionRate = normalizeSingleRate(matrixParams?.commissionPct, 0.04);
  const operatingFundRate = normalizeSingleRate(matrixParams?.operatingFundPct, 0.1);
  return {
    commissionRate,
    operatingFundRate,
    commissionPctLabel: formatPctLabel(commissionRate),
    operatingFundPctLabel: formatPctLabel(operatingFundRate),
  };
}

/**
 * Parsea fecha sin usar `new Date('YYYY-MM-DD')` para evitar desfases UTC
 * en zonas horarias negativas (ej. Venezuela UTC-4).
 * Devuelve clave local `'YYYY-MM-DD'` o `null` si no es válida.
 */
export function parseLocalDateKey(raw: unknown): string | null {
  if (!raw) return null;
  const str = String(raw).trim();
  if (!str) return null;

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const local = new Date(year, month - 1, day);
    if (
      local.getFullYear() === year &&
      local.getMonth() === month - 1 &&
      local.getDate() === day
    ) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return toLocalDateKey(parsed);
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalMonthStartKey(ref: Date): string {
  return toLocalDateKey(new Date(ref.getFullYear(), ref.getMonth(), 1));
}

function getLocalDaysAgoKey(ref: Date, calendarDaysInclusive: number): string {
  // 30 días calendario inclusive: hoy - 29 días hasta hoy
  const offset = Math.max(0, calendarDaysInclusive - 1);
  return toLocalDateKey(
    new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - offset),
  );
}

function isDateKeyInPeriod(
  dateKey: string | null,
  period: BreakEvenPeriod,
  referenceDate: Date,
): boolean {
  if (period === 'all') return true;
  if (!dateKey) return false;
  const endKey = toLocalDateKey(referenceDate);
  if (dateKey > endKey) return false;
  const startKey =
    period === 'month'
      ? getLocalMonthStartKey(referenceDate)
      : getLocalDaysAgoKey(referenceDate, 30);
  return dateKey >= startKey;
}

// ---------------------------------------------------------------------------
// Economía unitaria, umbrales y Payback
// ---------------------------------------------------------------------------

export function computeUnitEconomics(
  rawPrice: number,
  rawFifoCost: number,
  rates: Pick<NormalizedMatrixRates, 'commissionRate' | 'operatingFundRate'>,
): UnitEconomicsResult {
  const price = sanitizeNonNegative(rawPrice);
  const fifoCost = sanitizeNonNegative(rawFifoCost);
  const commissionRate = normalizeSingleRate(rates.commissionRate, 0.04);
  const operatingFundRate = normalizeSingleRate(rates.operatingFundRate, 0.1);

  const grossProfit = round2(Math.max(0, price - fifoCost));
  const rawCommission = round2(price * commissionRate);
  const commissionL2 = round2(Math.min(rawCommission, grossProfit));
  const contributionMargin = round2(Math.max(0, grossProfit - commissionL2));
  const contributionMarginPct = price > 0 ? contributionMargin / price : 0;
  // Mantener exacto sin redondear para divisor de unidades L3 (ej. 4.85 * 0.10 = 0.485)
  const l3PerUnitExact = contributionMargin * operatingFundRate;

  return {
    price,
    fifoCost,
    grossProfit,
    commissionL2,
    contributionMargin,
    contributionMarginPct,
    l3PerUnitExact,
  };
}

export function computeBreakEvenThresholds(
  rawFixedCosts: number,
  unitEconomics: UnitEconomicsResult,
  operatingFundRate: number,
): BreakEvenThresholds {
  const fixedCosts = sanitizeNonNegative(rawFixedCosts);
  const safeOpRate = normalizeSingleRate(operatingFundRate, 0.1);
  const { price, contributionMargin: mc, contributionMarginPct: mcPct } = unitEconomics;

  const unidades = fixedCosts === 0 ? 0 : mc > 0 ? ceilSafe(fixedCosts, mc) : null;
  const ventasUsd =
    fixedCosts === 0 ? 0 : mcPct > 0 ? round2(fixedCosts / mcPct) : null;
  const ventasUnidadesUsd = unidades === null ? null : round2(unidades * price);

  const l3UnitExact = mc * safeOpRate;
  const l3PctExact = mcPct * safeOpRate;

  const unidadesL3 =
    fixedCosts === 0 ? 0 : l3UnitExact > 0 ? ceilSafe(fixedCosts, l3UnitExact) : null;
  const ventasL3Usd =
    fixedCosts === 0 ? 0 : l3PctExact > 0 ? round2(fixedCosts / l3PctExact) : null;

  return {
    unidades,
    ventasUsd,
    ventasUnidadesUsd,
    unidadesL3,
    ventasL3Usd,
  };
}

export function computePayback(
  rawCapitalBase: number,
  rawCumulativeContribution: number,
  unitEconomics: Pick<UnitEconomicsResult, 'price' | 'contributionMargin'>,
): PaybackSummary {
  const capitalBase = sanitizeNonNegative(rawCapitalBase);
  const contribucionAcumulada = round2(sanitizeNonNegative(rawCumulativeContribution));
  const capitalRestante = round2(Math.max(0, capitalBase - contribucionAcumulada));
  const porcentajeRecuperado =
    capitalBase > 0 ? (contribucionAcumulada / capitalBase) * 100 : null;
  const isRecovered = capitalBase > 0 && contribucionAcumulada >= capitalBase;

  const mc = sanitizeNonNegative(unitEconomics.contributionMargin);
  const price = sanitizeNonNegative(unitEconomics.price);

  const unidadesRestantes =
    capitalBase === 0
      ? null
      : capitalRestante === 0
        ? 0
        : mc > 0
          ? ceilSafe(capitalRestante, mc)
          : null;

  const ventasRestantesUsd =
    unidadesRestantes === null ? null : round2(unidadesRestantes * price);

  return {
    capitalBase,
    contribucionAcumulada,
    capitalRestante,
    porcentajeRecuperado,
    isRecovered,
    unidadesRestantes,
    ventasRestantesUsd,
  };
}

// ---------------------------------------------------------------------------
// Extracción segura de ventas, gastos y stock FIFO ponderado
// ---------------------------------------------------------------------------

export function getSaleTotalUnits(sale: SaleRecord): number {
  if (sale.items && sale.items.length > 0) {
    return sale.items.reduce(
      (sum, item) => sum + sanitizeNonNegative(item.quantity),
      0,
    );
  }
  return sanitizeNonNegative(sale.quantity);
}

export function getSaleRevenueUsd(sale: SaleRecord): number {
  if (Number.isFinite(sale.finalPrice) && sale.finalPrice >= 0) {
    return round2(sale.finalPrice);
  }
  if (Number.isFinite(sale.breakdown?.grossRevenue) && sale.breakdown.grossRevenue >= 0) {
    return round2(sale.breakdown.grossRevenue);
  }
  if (sale.items && sale.items.length > 0) {
    return round2(
      sale.items.reduce((sum, item) => sum + sanitizeNonNegative(item.subtotal), 0),
    );
  }
  return 0;
}

export function getSaleNetContribution(sale: SaleRecord): number {
  const b = sale.breakdown;
  if (b && Number.isFinite(b.netProfit)) {
    return round2(Math.max(0, b.netProfit));
  }
  const grossRevenue =
    b && Number.isFinite(b.grossRevenue)
      ? sanitizeNonNegative(b.grossRevenue)
      : getSaleRevenueUsd(sale);
  const costL1 = b ? sanitizeNonNegative(b.layer1CostRecovery) : 0;
  const grossProfit =
    b && Number.isFinite(b.grossProfit)
      ? sanitizeNonNegative(b.grossProfit)
      : round2(Math.max(0, grossRevenue - costL1));
  const l2Total = b
    ? sanitizeNonNegative(b.layer2Commission) +
      sanitizeNonNegative(b.layer2ToReinvestment)
    : 0;
  return round2(Math.max(0, grossProfit - l2Total));
}

export function getSaleLayer3Fund(
  sale: SaleRecord,
  operatingFundRate: number,
): number {
  const b = sale.breakdown;
  if (b && Number.isFinite(b.layer3OperatingFund)) {
    return round2(Math.max(0, b.layer3OperatingFund));
  }
  return round2(getSaleNetContribution(sale) * normalizeSingleRate(operatingFundRate, 0.1));
}

export function computeHistoricalCumulativeContribution(
  sales: readonly SaleRecord[] = [],
): number {
  return round2(
    sales.reduce((sum, sale) => {
      if (sale.voided) return sum;
      return sum + getSaleNetContribution(sale);
    }, 0),
  );
}

/**
 * Promedio ponderado por unidades disponibles (`stock > 0 && costoFifo > 0`).
 * Devuelve `null` si no existe inventario válido.
 */
export function computeWeightedStockFifoCost(
  inventory?: readonly InventoryItem[] | null,
): number | null {
  if (!inventory || inventory.length === 0) return null;

  let totalWeightedCost = 0;
  let totalUnits = 0;

  for (const item of inventory) {
    const stock = sanitizeNonNegative(item.stock);
    if (stock <= 0) continue;

    const activeBatches = (item.fifoBatches ?? []).filter(
      (b) =>
        sanitizeNonNegative(b.remainingQuantity) > 0 &&
        sanitizeNonNegative(b.unitCost) > 0,
    );

    if (activeBatches.length > 0) {
      for (const batch of activeBatches) {
        const qty = sanitizeNonNegative(batch.remainingQuantity);
        const cost = sanitizeNonNegative(batch.unitCost);
        totalWeightedCost += qty * cost;
        totalUnits += qty;
      }
    } else {
      const cogs = sanitizeNonNegative(item.cogs);
      if (cogs > 0) {
        totalWeightedCost += stock * cogs;
        totalUnits += stock;
      }
    }
  }

  if (totalUnits <= 0) return null;
  return round2(totalWeightedCost / totalUnits);
}

// ---------------------------------------------------------------------------
// Resumen del período (solo lectura, determinista y seguro)
// ---------------------------------------------------------------------------

const PERIOD_LABELS: Record<BreakEvenPeriod, string> = {
  month: 'Este mes',
  '30d': 'Últimos 30 días',
  all: 'Todo el historial',
};

export function summarizeBreakEvenPeriod(params: {
  sales?: readonly SaleRecord[];
  operatingExpenses?: readonly OperatingExpenseRecord[];
  period: BreakEvenPeriod;
  rates: Pick<NormalizedMatrixRates, 'commissionRate' | 'operatingFundRate'>;
  referenceDate?: Date;
}): BreakEvenPeriodSummary {
  const {
    sales = [],
    operatingExpenses = [],
    period,
    rates,
    referenceDate = new Date(),
  } = params;

  const operatingFundRate = normalizeSingleRate(rates.operatingFundRate, 0.1);

  let ventasPeriodo = 0;
  let unidadesPeriodo = 0;
  let contribucionNetaPeriodo = 0;
  let l3GeneradoPeriodo = 0;
  let voidedSalesExcluded = 0;

  for (const sale of sales) {
    if (sale.voided) {
      voidedSalesExcluded += 1;
      continue;
    }
    const saleKey = parseLocalDateKey(sale.saleDate || sale.createdAt);
    if (!isDateKeyInPeriod(saleKey, period, referenceDate)) continue;

    ventasPeriodo += getSaleRevenueUsd(sale);
    unidadesPeriodo += getSaleTotalUnits(sale);
    contribucionNetaPeriodo += getSaleNetContribution(sale);
    l3GeneradoPeriodo += getSaleLayer3Fund(sale, operatingFundRate);
  }

  ventasPeriodo = round2(ventasPeriodo);
  contribucionNetaPeriodo = round2(contribucionNetaPeriodo);
  l3GeneradoPeriodo = round2(l3GeneradoPeriodo);

  let gastosOperativosPeriodo = 0;
  let includesHistoricalBaseExpense = false;

  for (const exp of operatingExpenses) {
    const isHistBase = exp.id === HISTORICAL_BASE_EXPENSE_ID;
    if (isHistBase && period !== 'all') continue;
    const expKey = parseLocalDateKey(exp.createdAt);
    if (!isDateKeyInPeriod(expKey, period, referenceDate)) continue;

    gastosOperativosPeriodo += sanitizeNonNegative(exp.amount);
    if (isHistBase) {
      includesHistoricalBaseExpense = true;
    }
  }

  gastosOperativosPeriodo = round2(gastosOperativosPeriodo);

  const ticketPromedioUnidad =
    unidadesPeriodo > 0 ? round2(ventasPeriodo / unidadesPeriodo) : 0;
  const mcPromedioUnidad =
    unidadesPeriodo > 0 ? round2(contribucionNetaPeriodo / unidadesPeriodo) : 0;
  const mcPctPeriodo =
    ventasPeriodo > 0 ? contribucionNetaPeriodo / ventasPeriodo : 0;

  const coberturaPct =
    gastosOperativosPeriodo === 0
      ? null
      : (contribucionNetaPeriodo / gastosOperativosPeriodo) * 100;

  const equilibrioVentasUsd =
    gastosOperativosPeriodo === 0
      ? 0
      : mcPctPeriodo > 0
        ? round2(gastosOperativosPeriodo / mcPctPeriodo)
        : null;

  const equilibrioUnidades =
    gastosOperativosPeriodo === 0
      ? 0
      : mcPromedioUnidad > 0
        ? ceilSafe(gastosOperativosPeriodo, mcPromedioUnidad)
        : null;

  const metaL3VentasUsd =
    gastosOperativosPeriodo === 0
      ? 0
      : mcPctPeriodo * operatingFundRate > 0
        ? round2(gastosOperativosPeriodo / (mcPctPeriodo * operatingFundRate))
        : null;

  const metaL3Unidades =
    gastosOperativosPeriodo === 0
      ? 0
      : mcPromedioUnidad * operatingFundRate > 0
        ? ceilSafe(gastosOperativosPeriodo, mcPromedioUnidad * operatingFundRate)
        : null;

  const faltanteContribucion = round2(
    Math.max(0, gastosOperativosPeriodo - contribucionNetaPeriodo),
  );
  const faltanteVentasUsd =
    faltanteContribucion === 0
      ? 0
      : mcPctPeriodo > 0
        ? round2(faltanteContribucion / mcPctPeriodo)
        : null;
  const faltanteUnidades =
    faltanteContribucion === 0
      ? 0
      : mcPromedioUnidad > 0
        ? ceilSafe(faltanteContribucion, mcPromedioUnidad)
        : null;

  const excedenteContribucion = round2(
    Math.max(0, contribucionNetaPeriodo - gastosOperativosPeriodo),
  );
  const l3FaltanteUsd = round2(
    Math.max(0, gastosOperativosPeriodo - l3GeneradoPeriodo),
  );

  return {
    period,
    periodLabel: PERIOD_LABELS[period],
    ventasPeriodo,
    unidadesPeriodo,
    contribucionNetaPeriodo,
    l3GeneradoPeriodo,
    gastosOperativosPeriodo,
    ticketPromedioUnidad,
    mcPromedioUnidad,
    mcPctPeriodo,
    coberturaPct,
    equilibrioVentasUsd,
    equilibrioUnidades,
    metaL3VentasUsd,
    metaL3Unidades,
    faltanteContribucion,
    faltanteVentasUsd,
    faltanteUnidades,
    excedenteContribucion,
    l3FaltanteUsd,
    includesHistoricalBaseExpense,
    voidedSalesExcluded,
  };
}
