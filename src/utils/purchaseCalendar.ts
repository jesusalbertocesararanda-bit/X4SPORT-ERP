import type { PurchaseBatchRecord, SaleRecord } from '../types/erp';

export type ShippingCategory = 'air' | 'sea' | 'other';
export type ArrivalDateSource =
  | 'received'
  | 'explicit_eta'
  | 'estimated_days'
  | 'missing';
export type ArrivalStatus =
  | 'received'
  | 'delayed'
  | 'arriving_today'
  | 'in_transit'
  | 'missing_date';

export interface ResolvedPurchaseArrival {
  id: string;
  referenceName: string;
  supplier: string;
  shippingType: string;
  shippingCategory: ShippingCategory;
  status: ArrivalStatus;
  rawStatus: string;
  isReceived: boolean;
  orderDateKey: string | null;
  arrivalDateKey: string | null;
  dateSource: ArrivalDateSource;
  estimatedDaysUsed: number | null;
  totalUnits: number;
  daysDeltaFromToday: number | null;
  calculationNote: string;
}

export interface DailySalesSummary {
  dateKey: string;
  unitsSold: number;
  salesCount: number;
  revenueUsd: number;
}

export interface CalendarDayCell {
  dateKey: string;
  dayOfMonth: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  arrivals: ResolvedPurchaseArrival[];
  totalArrivalUnits: number;
  priorityStatus: ArrivalStatus | null;
  priorityShippingCategory: ShippingCategory | null;
  sales: DailySalesSummary | null;
}

export interface MonthCalendarParams {
  year: number;
  /** 1-indexed month (1 = Enero .. 12 = Diciembre) */
  month: number;
  purchases: readonly PurchaseBatchRecord[];
  sales: readonly SaleRecord[];
  todayKey?: string;
}

export interface MonthCalendarData {
  year: number;
  month: number;
  todayKey: string;
  weeks: CalendarDayCell[][];
  dayMap: Record<string, CalendarDayCell>;
  arrivalsThisMonth: {
    batchesCount: number;
    unitsCount: number;
    receivedBatchesCount: number;
    pendingBatchesCount: number;
  };
  totalUnitsSold: number;
  totalSalesCount: number;
  totalRevenueUsd: number;
  bestSalesDay: DailySalesSummary | null;
  delayedPurchases: ResolvedPurchaseArrival[];
  arrivingTodayPurchases: ResolvedPurchaseArrival[];
  missingDatePurchases: ResolvedPurchaseArrival[];
  receivedWithoutDatePurchases: ResolvedPurchaseArrival[];
  nextArrival: ResolvedPurchaseArrival | null;
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

const MONTH_SHORT_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

const WEEKDAY_NAMES_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatKeyFromParts(year: number, month1: number, day: number): string {
  return `${year}-${pad2(month1)}-${pad2(day)}`;
}

function splitDateKey(
  dateKey: string,
): { year: number; month1: number; day: number } | null {
  const match = DATE_ONLY_REGEX.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month1 = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month1) ||
    !Number.isInteger(day) ||
    month1 < 1 ||
    month1 > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const probe = new Date(year, month1 - 1, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month1 - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return { year, month1, day };
}

/**
 * Returns today's calendar key (`YYYY-MM-DD`) in the **local** timezone.
 * Never uses `toISOString().slice(0, 10)` so late-night UTC-4 stays on the local day.
 */
export function getLocalTodayKey(now: Date = new Date()): string {
  return formatKeyFromParts(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate(),
  );
}

/**
 * Parses either a `YYYY-MM-DD` string (in local calendar semantics without UTC shift)
 * or a full ISO datetime string (converted to local date).
 */
export function parseLocalDateKey(
  raw: string | null | undefined,
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const exactParts = splitDateKey(trimmed);
  if (exactParts) {
    return formatKeyFromParts(
      exactParts.year,
      exactParts.month1,
      exactParts.day,
    );
  }

  // Only attempt Date parsing when the string has an explicit time component
  if (!/[T\s]\d{1,2}:/.test(trimmed)) {
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return getLocalTodayKey(parsed);
}

/**
 * Adds a non-negative number of calendar days to a `YYYY-MM-DD` key using local dates.
 * Returns `null` for invalid base dates, non-finite values, or negative days.
 */
export function addLocalDays(
  dateKey: string | null | undefined,
  days: number,
): string | null {
  const parsedKey = parseLocalDateKey(dateKey);
  if (!parsedKey) return null;
  if (typeof days !== 'number' || !Number.isFinite(days) || days < 0) {
    return null;
  }
  const parts = splitDateKey(parsedKey);
  if (!parts) return null;
  const dt = new Date(parts.year, parts.month1 - 1, parts.day);
  dt.setDate(dt.getDate() + Math.floor(days));
  return getLocalTodayKey(dt);
}

/**
 * Signed whole-day difference (`toDateKey - fromDateKey`) immune to DST shifts.
 * Returns `null` if either date key is invalid.
 */
export function diffLocalDays(
  fromDateKey: string,
  toDateKey: string,
): number | null {
  const fromKey = parseLocalDateKey(fromDateKey);
  const toKey = parseLocalDateKey(toDateKey);
  if (!fromKey || !toKey) return null;
  const from = splitDateKey(fromKey);
  const to = splitDateKey(toKey);
  if (!from || !to) return null;
  const utcFrom = Date.UTC(from.year, from.month1 - 1, from.day);
  const utcTo = Date.UTC(to.year, to.month1 - 1, to.day);
  return Math.round((utcTo - utcFrom) / 86_400_000);
}

const MAX_ESTIMATED_DAYS = 3650;
const STRICT_INTEGER_REGEX = /^\d+$/;

/**
 * Sanitizes an optional transit-days value into an integer in `[0, 3650]`.
 * - `0` is valid (same-day delivery).
 * - Strings must contain digits only (no decimals, signs, or scientific notation).
 * - Returns `undefined` for empty, null, boolean, out-of-range, or invalid inputs.
 */
export function sanitizeEstimatedDays(
  raw: string | number | null | undefined,
): number | undefined {
  if (raw === null || raw === undefined || typeof raw === 'boolean') {
    return undefined;
  }
  if (typeof raw === 'number') {
    if (
      !Number.isFinite(raw) ||
      !Number.isInteger(raw) ||
      raw < 0 ||
      raw > MAX_ESTIMATED_DAYS
    ) {
      return undefined;
    }
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || !STRICT_INTEGER_REGEX.test(trimmed)) {
      return undefined;
    }
    const parsed = Number(trimmed);
    if (
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < 0 ||
      parsed > MAX_ESTIMATED_DAYS
    ) {
      return undefined;
    }
    return parsed;
  }
  return undefined;
}

export interface SyncPurchaseTransitDatesInput {
  changedField: 'entryDate' | 'estimatedDays' | 'estimatedArrivalDate';
  entryDate: string;
  estimatedDaysInput: string;
  estimatedArrivalDate: string;
}

export interface SyncPurchaseTransitDatesResult {
  entryDate: string;
  estimatedDaysInput: string;
  estimatedArrivalDate: string;
  etaBeforeEntry: boolean;
}

/**
 * Pure bidirectional synchronization helper between `entryDate`, `estimatedDaysInput`,
 * and `estimatedArrivalDate` (intended to run inside `onChange` handlers without `useEffect`).
 */
export function syncPurchaseTransitDates(
  input: SyncPurchaseTransitDatesInput,
): SyncPurchaseTransitDatesResult {
  const entryDate = input.entryDate;
  let estimatedDaysInput = input.estimatedDaysInput;
  let estimatedArrivalDate = input.estimatedArrivalDate;

  const validEntryKey = parseLocalDateKey(entryDate);
  const parsedDays = sanitizeEstimatedDays(estimatedDaysInput);

  if (input.changedField === 'estimatedDays') {
    if (parsedDays !== undefined && validEntryKey) {
      estimatedArrivalDate =
        addLocalDays(validEntryKey, parsedDays) ?? estimatedArrivalDate;
    }
  } else if (input.changedField === 'entryDate') {
    if (parsedDays !== undefined && validEntryKey) {
      estimatedArrivalDate =
        addLocalDays(validEntryKey, parsedDays) ?? estimatedArrivalDate;
    }
  } else if (input.changedField === 'estimatedArrivalDate') {
    const validEtaKey = parseLocalDateKey(estimatedArrivalDate);
    if (!estimatedArrivalDate.trim()) {
      estimatedDaysInput = '';
    } else if (validEntryKey && validEtaKey) {
      const diff = diffLocalDays(validEntryKey, validEtaKey);
      if (diff !== null && diff >= 0 && diff <= MAX_ESTIMATED_DAYS) {
        estimatedDaysInput = String(diff);
      } else {
        estimatedDaysInput = '';
      }
    }
  }

  const finalEntryKey = parseLocalDateKey(entryDate);
  const finalEtaKey = parseLocalDateKey(estimatedArrivalDate);
  const finalDiff =
    finalEntryKey && finalEtaKey
      ? diffLocalDays(finalEntryKey, finalEtaKey)
      : null;

  return {
    entryDate,
    estimatedDaysInput,
    estimatedArrivalDate,
    etaBeforeEntry: finalDiff !== null && finalDiff < 0,
  };
}

export function formatSpanishMonthYear(year: number, month1: number): string {
  const safeIndex = Math.max(0, Math.min(11, month1 - 1));
  return `${MONTH_NAMES_ES[safeIndex]} ${year}`;
}

export function formatSpanishShortDate(dateKey: string): string {
  const parts = splitDateKey(dateKey);
  if (!parts) return dateKey;
  return `${parts.day} ${MONTH_SHORT_ES[parts.month1 - 1]}`;
}

export function formatSpanishFullDate(dateKey: string): string {
  const parts = splitDateKey(dateKey);
  if (!parts) return dateKey;
  const dt = new Date(parts.year, parts.month1 - 1, parts.day);
  const weekday = WEEKDAY_NAMES_ES[dt.getDay()];
  const monthName = MONTH_NAMES_ES[parts.month1 - 1].toLowerCase();
  return `${weekday}, ${parts.day} de ${monthName} de ${parts.year}`;
}

export function classifyShippingCategory(
  shippingType: string | null | undefined,
): ShippingCategory {
  if (typeof shippingType !== 'string') return 'other';
  const norm = shippingType
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (norm.includes('aer') || norm.includes('air') || norm.includes('avion')) {
    return 'air';
  }
  if (
    norm.includes('mar') ||
    norm.includes('sea') ||
    norm.includes('barco') ||
    norm.includes('ocean')
  ) {
    return 'sea';
  }
  return 'other';
}

function getBatchEstimatedDays(batch: PurchaseBatchRecord): number | null {
  const candidateObj = batch as unknown as Record<string, unknown>;
  for (const field of ['estimatedDays', 'transitDays', 'leadTimeDays']) {
    const raw = candidateObj[field];
    const sanitized = sanitizeEstimatedDays(
      raw as string | number | null | undefined,
    );
    if (sanitized !== undefined) {
      return sanitized;
    }
  }
  return null;
}

function isBatchCancelledOrVoided(batch: PurchaseBatchRecord): boolean {
  const raw = batch as unknown as Record<string, unknown>;
  if (raw.voided === true || raw.cancelled === true || raw.canceled === true) {
    return true;
  }
  const statusNorm = String(batch.status ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return (
    statusNorm.includes('CANCEL') ||
    statusNorm.includes('ANULAD') ||
    statusNorm.includes('ELIMINAD')
  );
}

function getBatchTotalUnits(
  batch: PurchaseBatchRecord,
  isReceived: boolean,
): number {
  if (
    typeof batch.totalUnits === 'number' &&
    Number.isFinite(batch.totalUnits) &&
    batch.totalUnits > 0
  ) {
    return batch.totalUnits;
  }
  if (Array.isArray(batch.items) && batch.items.length > 0) {
    const summed = batch.items.reduce((acc, item) => {
      const qty = isReceived
        ? (item?.receivedQuantity ?? item?.quantity ?? 0)
        : (item?.orderedQuantity ?? item?.quantity ?? 0);
      return acc + (Number.isFinite(Number(qty)) ? Math.max(0, Number(qty)) : 0);
    }, 0);
    if (summed > 0) return summed;
  }
  if (
    typeof batch.orderedTotalUnits === 'number' &&
    Number.isFinite(batch.orderedTotalUnits) &&
    batch.orderedTotalUnits > 0
  ) {
    return batch.orderedTotalUnits;
  }
  return 0;
}

/**
 * Resolves a single purchase batch into a calendar arrival record.
 * - Excludes voided/cancelled batches (returns `null`).
 * - Received batches ALWAYS keep status `'received'` (even without a recorded date).
 * - Never mutates `batch` or its nested arrays.
 */
export function resolvePurchaseArrival(
  batch: PurchaseBatchRecord,
  todayKey: string = getLocalTodayKey(),
): ResolvedPurchaseArrival | null {
  if (!batch || isBatchCancelledOrVoided(batch)) {
    return null;
  }

  const rawStatus = String(batch.status ?? '');
  const statusNorm = rawStatus
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
  const isReceived =
    statusNorm === 'RECIBIDO EN BODEGA' || statusNorm === 'RECIBIDO';

  const orderDateKey =
    parseLocalDateKey(batch.entryDate) ?? parseLocalDateKey(batch.createdAt);
  const shippingType = String(batch.shippingType ?? 'Otro');
  const shippingCategory = classifyShippingCategory(shippingType);
  const totalUnits = getBatchTotalUnits(batch, isReceived);
  const referenceName = batch.referenceName?.trim() || `Lote ${batch.id}`;
  const supplier = batch.supplier?.trim() || '';

  if (isReceived) {
    const receivedKey =
      parseLocalDateKey(batch.receivedDate) ??
      parseLocalDateKey(batch.receivedAt);

    if (receivedKey) {
      return {
        id: batch.id,
        referenceName,
        supplier,
        shippingType,
        shippingCategory,
        status: 'received',
        rawStatus,
        isReceived: true,
        orderDateKey,
        arrivalDateKey: receivedKey,
        dateSource: 'received',
        estimatedDaysUsed: null,
        totalUnits,
        daysDeltaFromToday: diffLocalDays(todayKey, receivedKey),
        calculationNote: `Recibido en bodega el ${formatSpanishShortDate(receivedKey)}`,
      };
    }

    return {
      id: batch.id,
      referenceName,
      supplier,
      shippingType,
      shippingCategory,
      status: 'received',
      rawStatus,
      isReceived: true,
      orderDateKey,
      arrivalDateKey: null,
      dateSource: 'missing',
      estimatedDaysUsed: null,
      totalUnits,
      daysDeltaFromToday: null,
      calculationNote: 'Recibido en bodega sin fecha real registrada',
    };
  }

  const explicitEta = parseLocalDateKey(batch.estimatedArrivalDate);
  const estDays = getBatchEstimatedDays(batch);
  const computedFromDays =
    estDays !== null && orderDateKey ? addLocalDays(orderDateKey, estDays) : null;

  let arrivalDateKey: string | null = null;
  let dateSource: ArrivalDateSource = 'missing';
  let estimatedDaysUsed: number | null = null;
  let calculationNote = 'Sin fecha estimada de llegada';

  if (
    estDays !== null &&
    computedFromDays &&
    (!explicitEta || computedFromDays === explicitEta)
  ) {
    arrivalDateKey = computedFromDays;
    dateSource = 'estimated_days';
    estimatedDaysUsed = estDays;
    calculationNote = `Calculado: pedido ${formatSpanishShortDate(orderDateKey!)} + ${estDays} ${estDays === 1 ? 'día' : 'días'}`;
  } else if (explicitEta) {
    arrivalDateKey = explicitEta;
    dateSource = 'explicit_eta';
    calculationNote = `Fecha estimada directa del lote (${formatSpanishShortDate(explicitEta)})`;
  }

  if (!arrivalDateKey) {
    return {
      id: batch.id,
      referenceName,
      supplier,
      shippingType,
      shippingCategory,
      status: 'missing_date',
      rawStatus,
      isReceived: false,
      orderDateKey,
      arrivalDateKey: null,
      dateSource: 'missing',
      estimatedDaysUsed: null,
      totalUnits,
      daysDeltaFromToday: null,
      calculationNote,
    };
  }

  const delta = diffLocalDays(todayKey, arrivalDateKey) ?? 0;
  const status: ArrivalStatus =
    delta < 0 ? 'delayed' : delta === 0 ? 'arriving_today' : 'in_transit';

  return {
    id: batch.id,
    referenceName,
    supplier,
    shippingType,
    shippingCategory,
    status,
    rawStatus,
    isReceived: false,
    orderDateKey,
    arrivalDateKey,
    dateSource,
    estimatedDaysUsed,
    totalUnits,
    daysDeltaFromToday: delta,
    calculationNote,
  };
}

/**
 * Aggregates non-voided sales by local `YYYY-MM-DD`.
 * Uses `sale.items[].quantity` when present, falling back to legacy `sale.quantity`.
 */
export function aggregateDailySales(
  sales: readonly SaleRecord[],
): Record<string, DailySalesSummary> {
  const map: Record<string, DailySalesSummary> = {};
  if (!Array.isArray(sales)) return map;

  for (const sale of sales) {
    if (!sale || sale.voided === true) continue;
    const dateKey =
      parseLocalDateKey(sale.saleDate) ?? parseLocalDateKey(sale.createdAt);
    if (!dateKey) continue;

    const units =
      Array.isArray(sale.items) && sale.items.length > 0
        ? sale.items.reduce((acc: number, item: { quantity?: number }) => {
            const qty = Number(item?.quantity);
            return acc + (Number.isFinite(qty) && qty > 0 ? qty : 0);
          }, 0)
        : Number.isFinite(Number(sale.quantity)) && Number(sale.quantity) > 0
          ? Number(sale.quantity)
          : 0;

    const revenue =
      Number.isFinite(Number(sale.finalPrice)) && Number(sale.finalPrice) > 0
        ? Number(sale.finalPrice)
        : 0;

    const current = map[dateKey];
    if (current) {
      map[dateKey] = {
        dateKey,
        unitsSold: current.unitsSold + units,
        salesCount: current.salesCount + 1,
        revenueUsd: roundMoney(current.revenueUsd + revenue),
      };
    } else {
      map[dateKey] = {
        dateKey,
        unitsSold: units,
        salesCount: 1,
        revenueUsd: roundMoney(revenue),
      };
    }
  }

  return map;
}

const ARRIVAL_PRIORITY_RANK: Record<ArrivalStatus, number> = {
  delayed: 5,
  arriving_today: 4,
  in_transit: 3,
  received: 2,
  missing_date: 1,
};

/**
 * Returns the highest-priority status for a calendar day cell:
 * `delayed > arriving_today > in_transit > received > missing_date`.
 */
export function getCellPriorityArrivalStatus(
  arrivals: readonly ResolvedPurchaseArrival[],
): ArrivalStatus | null {
  if (!arrivals || arrivals.length === 0) return null;
  let best: ArrivalStatus = arrivals[0].status;
  for (let i = 1; i < arrivals.length; i += 1) {
    const candidate = arrivals[i].status;
    if (ARRIVAL_PRIORITY_RANK[candidate] > ARRIVAL_PRIORITY_RANK[best]) {
      best = candidate;
    }
  }
  return best;
}

function getCellPriorityShippingCategory(
  arrivals: readonly ResolvedPurchaseArrival[],
  priorityStatus: ArrivalStatus | null,
): ShippingCategory | null {
  if (!priorityStatus || arrivals.length === 0) return null;
  const matching = arrivals.filter((a) => a.status === priorityStatus);
  if (matching.length === 0) return arrivals[0].shippingCategory;
  if (matching.some((a) => a.shippingCategory === 'air')) return 'air';
  if (matching.some((a) => a.shippingCategory === 'sea')) return 'sea';
  return matching[0].shippingCategory;
}

function sortArrivalsByDateAsc(
  items: readonly ResolvedPurchaseArrival[],
): ResolvedPurchaseArrival[] {
  return [...items].sort((a, b) => {
    const ka = a.arrivalDateKey ?? '9999-12-31';
    const kb = b.arrivalDateKey ?? '9999-12-31';
    if (ka !== kb) return ka.localeCompare(kb);
    return a.referenceName.localeCompare(b.referenceName);
  });
}

/**
 * Builds the complete Monday–Sunday monthly calendar matrix along with:
 * - Current-month-only KPIs (`arrivalsThisMonth`, `totalUnitsSold`, `bestSalesDay`)
 * - Global alerts (`delayedPurchases`, `arrivingTodayPurchases`, `missingDatePurchases`, `nextArrival`)
 */
export function buildMonthCalendar({
  year,
  month,
  purchases,
  sales,
  todayKey = getLocalTodayKey(),
}: MonthCalendarParams): MonthCalendarData {
  const safeMonth = Math.max(1, Math.min(12, Math.floor(month)));
  const safeYear = Math.floor(year);
  const monthPrefix = `${safeYear}-${pad2(safeMonth)}-`;

  const resolvedAll: ResolvedPurchaseArrival[] = [];
  if (Array.isArray(purchases)) {
    for (const batch of purchases) {
      const resolved = resolvePurchaseArrival(batch, todayKey);
      if (resolved) resolvedAll.push(resolved);
    }
  }

  const arrivalsByDate: Record<string, ResolvedPurchaseArrival[]> = {};
  const delayedRaw: ResolvedPurchaseArrival[] = [];
  const arrivingTodayRaw: ResolvedPurchaseArrival[] = [];
  const missingDateRaw: ResolvedPurchaseArrival[] = [];
  const receivedWithoutDateRaw: ResolvedPurchaseArrival[] = [];
  const futurePendingRaw: ResolvedPurchaseArrival[] = [];

  for (const arrival of resolvedAll) {
    if (arrival.arrivalDateKey) {
      const list = arrivalsByDate[arrival.arrivalDateKey];
      if (list) {
        list.push(arrival);
      } else {
        arrivalsByDate[arrival.arrivalDateKey] = [arrival];
      }
    }

    if (arrival.isReceived) {
      if (!arrival.arrivalDateKey) {
        receivedWithoutDateRaw.push(arrival);
      }
      continue;
    }

    if (arrival.status === 'delayed') {
      delayedRaw.push(arrival);
    } else if (arrival.status === 'arriving_today') {
      arrivingTodayRaw.push(arrival);
    } else if (arrival.status === 'missing_date') {
      missingDateRaw.push(arrival);
    } else if (arrival.status === 'in_transit') {
      futurePendingRaw.push(arrival);
    }
  }

  const delayedPurchases = sortArrivalsByDateAsc(delayedRaw);
  const arrivingTodayPurchases = sortArrivalsByDateAsc(arrivingTodayRaw);
  const missingDatePurchases = sortArrivalsByDateAsc(missingDateRaw);
  const receivedWithoutDatePurchases = sortArrivalsByDateAsc(
    receivedWithoutDateRaw,
  );
  const futurePendingSorted = sortArrivalsByDateAsc(futurePendingRaw);
  const nextArrival =
    futurePendingSorted.length > 0 ? futurePendingSorted[0] : null;

  const salesByDate = aggregateDailySales(sales);

  // Build Monday–Sunday weeks covering the entire target month
  const firstOfMonth = new Date(safeYear, safeMonth - 1, 1);
  // JS getDay(): 0 = Sun, 1 = Mon .. 6 = Sat -> offset from Monday: 0 = Mon .. 6 = Sun
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(safeYear, safeMonth - 1, 1 - mondayOffset);
  const lastOfMonth = new Date(safeYear, safeMonth, 0);
  const totalDaysNeeded = mondayOffset + lastOfMonth.getDate();
  const weekCount = Math.ceil(totalDaysNeeded / 7);

  const weeks: CalendarDayCell[][] = [];
  const dayMap: Record<string, CalendarDayCell> = {};

  let arrivalsBatchesCount = 0;
  let arrivalsUnitsCount = 0;
  let receivedBatchesCount = 0;
  let pendingBatchesCount = 0;
  let totalUnitsSold = 0;
  let totalSalesCount = 0;
  let totalRevenueUsd = 0;
  let bestSalesDay: DailySalesSummary | null = null;

  for (let w = 0; w < weekCount; w += 1) {
    const row: CalendarDayCell[] = [];
    for (let d = 0; d < 7; d += 1) {
      const cellDate = new Date(
        gridStart.getFullYear(),
        gridStart.getMonth(),
        gridStart.getDate() + w * 7 + d,
      );
      const dateKey = getLocalTodayKey(cellDate);
      const isCurrentMonth = dateKey.startsWith(monthPrefix);
      const cellArrivals = arrivalsByDate[dateKey]
        ? sortArrivalsByDateAsc(arrivalsByDate[dateKey])
        : [];
      const totalArrivalUnits = cellArrivals.reduce(
        (acc, a) => acc + a.totalUnits,
        0,
      );
      const priorityStatus = getCellPriorityArrivalStatus(cellArrivals);
      const priorityShippingCategory = getCellPriorityShippingCategory(
        cellArrivals,
        priorityStatus,
      );
      const cellSales = salesByDate[dateKey] ?? null;

      const cell: CalendarDayCell = {
        dateKey,
        dayOfMonth: cellDate.getDate(),
        isCurrentMonth,
        isToday: dateKey === todayKey,
        arrivals: cellArrivals,
        totalArrivalUnits,
        priorityStatus,
        priorityShippingCategory,
        sales: cellSales,
      };
      row.push(cell);
      dayMap[dateKey] = cell;

      if (isCurrentMonth) {
        if (cellArrivals.length > 0) {
          arrivalsBatchesCount += cellArrivals.length;
          arrivalsUnitsCount += totalArrivalUnits;
          for (const a of cellArrivals) {
            if (a.isReceived) {
              receivedBatchesCount += 1;
            } else {
              pendingBatchesCount += 1;
            }
          }
        }
        if (cellSales) {
          totalUnitsSold += cellSales.unitsSold;
          totalSalesCount += cellSales.salesCount;
          totalRevenueUsd = roundMoney(totalRevenueUsd + cellSales.revenueUsd);
          if (
            cellSales.unitsSold > 0 &&
            (!bestSalesDay ||
              cellSales.unitsSold > bestSalesDay.unitsSold ||
              (cellSales.unitsSold === bestSalesDay.unitsSold &&
                cellSales.revenueUsd > bestSalesDay.revenueUsd))
          ) {
            bestSalesDay = cellSales;
          }
        }
      }
    }
    weeks.push(row);
  }

  return {
    year: safeYear,
    month: safeMonth,
    todayKey,
    weeks,
    dayMap,
    arrivalsThisMonth: {
      batchesCount: arrivalsBatchesCount,
      unitsCount: arrivalsUnitsCount,
      receivedBatchesCount,
      pendingBatchesCount,
    },
    totalUnitsSold,
    totalSalesCount,
    totalRevenueUsd,
    bestSalesDay,
    delayedPurchases,
    arrivingTodayPurchases,
    missingDatePurchases,
    receivedWithoutDatePurchases,
    nextArrival,
  };
}

export interface SalesHeatStyle {
  bg: string;
  text: string;
  border: string;
}

/**
 * 27-step continuous heatmap palette (near-red -> orange -> amber -> yellow -> lime -> emerald).
 * Every step guarantees WCAG AA contrast >= 4.5:1 between `bg` and `text` (worst case 4.85:1).
 */
export const SALES_HEATMAP_PALETTE: readonly SalesHeatStyle[] = [
  { bg: '#c82914', text: '#ffffff', border: '#931b0b' }, // 0  (7°,  5.55:1)
  { bg: '#d13513', text: '#ffffff', border: '#9c250b' }, // 1  (11°, 4.96:1)
  { bg: '#cb3f11', text: '#ffffff', border: '#962c09' }, // 2  (15°, 4.93:1)
  { bg: '#e85412', text: '#0f172a', border: '#b23e0a' }, // 3  (19°, 4.85:1)
  { bg: '#ec6310', text: '#0f172a', border: '#b74a09' }, // 4  (23°, 5.41:1)
  { bg: '#f07514', text: '#0f172a', border: '#c05908' }, // 5  (26°, 6.17:1)
  { bg: '#f2871b', text: '#0f172a', border: '#c96907' }, // 6  (30°, 7.02:1)
  { bg: '#f49921', text: '#0f172a', border: '#c87305' }, // 7  (34°, 8.01:1)
  { bg: '#f6aa28', text: '#0f172a', border: '#c47d04' }, // 8  (38°, 9.10:1)
  { bg: '#f6b72c', text: '#0f172a', border: '#bf8504' }, // 9  (41°, 9.97:1)
  { bg: '#f6c230', text: '#0f172a', border: '#ba8c04' }, // 10 (44°, 10.78:1)
  { bg: '#f7ce34', text: '#0f172a', border: '#b89404' }, // 11 (47°, 11.76:1)
  { bg: '#f7d938', text: '#0f172a', border: '#b39a04' }, // 12 (51°, 12.70:1)
  { bg: '#f7e33d', text: '#0f172a', border: '#ada004' }, // 13 (54°, 13.61:1)
  { bg: '#f7ee41', text: '#0f172a', border: '#a8a304' }, // 14 (57°, 14.67:1)
  { bg: '#f7f745', text: '#0f172a', border: '#9e9e05' }, // 15 (60°, 15.60:1)
  { bg: '#d7eb48', text: '#0f172a', border: '#8b9e0d' }, // 16 (67°, 13.49:1)
  { bg: '#bfe842', text: '#0f172a', border: '#7aa00f' }, // 17 (75°, 12.61:1)
  { bg: '#a7e63c', text: '#0f172a', border: '#6b9d12' }, // 18 (82°, 11.92:1)
  { bg: '#8de337', text: '#0f172a', border: '#5c9c15' }, // 19 (90°, 11.20:1)
  { bg: '#73df31', text: '#0f172a', border: '#4b9817' }, // 20 (97°, 10.48:1)
  { bg: '#59dc2c', text: '#0f172a', border: '#3a9418' }, // 21 (105°, 9.95:1)
  { bg: '#3ed926', text: '#0f172a', border: '#279118' }, // 22 (112°, 9.49:1)
  { bg: '#25d123', text: '#0f172a', border: '#188d17' }, // 23 (120°, 8.69:1)
  { bg: '#21ca35', text: '#0f172a', border: '#158824' }, // 24 (127°, 8.13:1)
  { bg: '#1ec246', text: '#0f172a', border: '#138231' }, // 25 (135°, 7.53:1)
  { bg: '#1cba56', text: '#0f172a', border: '#117d39' }, // 26 (142°, 6.98:1)
] as const;

export interface MonthSalesRange {
  minUnitsSold: number;
  maxUnitsSold: number;
}

/**
 * Computes min/max positive `unitsSold` strictly over `isCurrentMonth === true` cells.
 * Returns `null` if the visible month has no days with sales.
 */
export function getMonthSalesRange(
  cells: readonly CalendarDayCell[],
): MonthSalesRange | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const cell of cells) {
    if (!cell || !cell.isCurrentMonth) continue;
    const units = cell.sales?.unitsSold ?? 0;
    if (units > 0) {
      if (units < min) min = units;
      if (units > max) max = units;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { minUnitsSold: min, maxUnitsSold: max };
}

/**
 * Maps a day's `unitsSold` onto `SALES_HEATMAP_PALETTE` relative to the visible month's min/max.
 * - `unitsSold <= 0` -> `null`
 * - `min === max` -> index `26` (emerald green)
 * - Clamps ratio to `[0, 1]` so spillover cells never go out of bounds.
 */
export function getSalesHeatStyle(
  unitsSold: number,
  range: MonthSalesRange | null,
): (SalesHeatStyle & { index: number }) | null {
  if (!Number.isFinite(unitsSold) || unitsSold <= 0 || !range) {
    return null;
  }
  const maxIndex = SALES_HEATMAP_PALETTE.length - 1;
  if (range.maxUnitsSold <= range.minUnitsSold) {
    return { ...SALES_HEATMAP_PALETTE[maxIndex], index: maxIndex };
  }
  const rawRatio =
    (unitsSold - range.minUnitsSold) /
    (range.maxUnitsSold - range.minUnitsSold);
  const clamped = Math.max(0, Math.min(1, rawRatio));
  const index = Math.round(clamped * maxIndex);
  return { ...SALES_HEATMAP_PALETTE[index], index };
}

/**
 * Builds a CSS `linear-gradient(to right, ...)` string directly from `SALES_HEATMAP_PALETTE`.
 */
export function buildSalesHeatmapGradientCss(): string {
  const stops = [0, 4, 8, 12, 15, 19, 23, 26].map(
    (idx) => SALES_HEATMAP_PALETTE[idx].bg,
  );
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

export interface DailySaleLineEntry {
  saleId: string;
  invoiceLabel: string;
  customerName: string;
  seller: string;
  paymentLabel: 'Contado' | 'CxC';
  modelLabel: string;
  team: string;
  version: string;
  size: string;
  quantity: number;
  unitPrice: number;
  lineSubtotal: number;
  invoiceFinalPrice: number;
  hasInvoiceDiscountMismatch: boolean;
}

export interface DailySaleLinesDetail {
  dateKey: string;
  unitsSold: number;
  salesCount: number;
  revenueUsd: number;
  lines: DailySaleLineEntry[];
}

function resolvePaymentLabel(sale: SaleRecord): 'Contado' | 'CxC' {
  const statusNorm = String(sale.paymentStatus ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const methodNorm = String(sale.paymentMethod ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  if (
    statusNorm.includes('PENDIENTE') ||
    statusNorm.includes('CREDITO') ||
    statusNorm.includes('PARCIAL') ||
    statusNorm.includes('CXC') ||
    methodNorm.includes('CREDITO') ||
    methodNorm.includes('CXC')
  ) {
    return 'CxC';
  }
  return 'Contado';
}

function buildReadableModelLabel(
  rawObj: Record<string, unknown>,
  fallbackLabel: string,
): string {
  const baseName = String(
    rawObj.modelLabel ??
      rawObj.modelName ??
      rawObj.name ??
      rawObj.description ??
      fallbackLabel ??
      'Modelo sin nombre',
  ).trim();
  const player =
    typeof rawObj.player === 'string' && rawObj.player.trim()
      ? rawObj.player.trim()
      : typeof rawObj.playerName === 'string' && rawObj.playerName.trim()
        ? rawObj.playerName.trim()
        : '';
  if (player && !baseName.toLowerCase().includes(player.toLowerCase())) {
    return `${baseName} · ${player}`;
  }
  return baseName || 'Modelo sin nombre';
}

/**
 * Pure read-only breakdown of sold garments/models per local `YYYY-MM-DD`.
 * Keeps `aggregateDailySales` completely untouched and reconciles exact totals.
 */
export function aggregateDailySaleLines(
  sales: readonly SaleRecord[],
): Record<string, DailySaleLinesDetail> {
  const map: Record<string, DailySaleLinesDetail> = {};
  if (!Array.isArray(sales)) return map;

  for (const sale of sales) {
    if (!sale || sale.voided === true) continue;
    const dateKey =
      parseLocalDateKey(sale.saleDate) ?? parseLocalDateKey(sale.createdAt);
    if (!dateKey) continue;

    const invoiceLabel = sale.invoiceNumber?.trim() || sale.id;
    const customerName = sale.customerName?.trim() || 'Cliente general';
    const seller = String(sale.seller ?? '').trim() || 'N/A';
    const paymentLabel = resolvePaymentLabel(sale);
    const invoiceFinalPrice =
      Number.isFinite(Number(sale.finalPrice)) && Number(sale.finalPrice) > 0
        ? roundMoney(Number(sale.finalPrice))
        : 0;

    const saleLines: DailySaleLineEntry[] = [];
    let saleUnits = 0;

    if (Array.isArray(sale.items) && sale.items.length > 0) {
      const normalizedItems = sale.items.map(
        (item: NonNullable<SaleRecord['items']>[number]) => {
          const rawItem = (item ?? {}) as unknown as Record<string, unknown>;
          const qtyRaw = Number(item?.quantity);
          const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 0;
          const unitRaw = Number(item?.unitPrice);
          const subRaw = Number(item?.subtotal);
          const unitPrice =
            Number.isFinite(unitRaw) && unitRaw >= 0
              ? roundMoney(unitRaw)
              : Number.isFinite(subRaw) && subRaw >= 0 && quantity > 0
                ? roundMoney(subRaw / quantity)
                : 0;
          const lineSubtotal =
            Number.isFinite(subRaw) && subRaw >= 0
              ? roundMoney(subRaw)
              : roundMoney(quantity * unitPrice);
          return { item, rawItem, quantity, unitPrice, lineSubtotal };
        },
      );

      const itemsSubtotal = roundMoney(
        normalizedItems.reduce(
          (acc: number, row: { lineSubtotal: number }) =>
            acc + row.lineSubtotal,
          0,
        ),
      );
      const hasMismatch = Math.abs(itemsSubtotal - invoiceFinalPrice) > 0.01;

      for (const row of normalizedItems) {
        saleUnits += row.quantity;
        saleLines.push({
          saleId: sale.id,
          invoiceLabel,
          customerName,
          seller,
          paymentLabel,
          modelLabel: buildReadableModelLabel(row.rawItem, sale.modelLabel),
          team: String(row.item?.team ?? sale.team ?? '').trim(),
          version: String(row.item?.version ?? sale.version ?? '').trim(),
          size: String(row.item?.size ?? sale.size ?? '').trim() || '—',
          quantity: row.quantity,
          unitPrice: row.unitPrice,
          lineSubtotal: row.lineSubtotal,
          invoiceFinalPrice,
          hasInvoiceDiscountMismatch: hasMismatch,
        });
      }
    } else {
      const rawSale = sale as unknown as Record<string, unknown>;
      const qtyRaw = Number(sale.quantity);
      const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 0;
      const unitPrice =
        quantity > 0 ? roundMoney(invoiceFinalPrice / quantity) : invoiceFinalPrice;
      saleUnits = quantity;
      saleLines.push({
        saleId: sale.id,
        invoiceLabel,
        customerName,
        seller,
        paymentLabel,
        modelLabel: buildReadableModelLabel(rawSale, sale.modelLabel),
        team: String(sale.team ?? '').trim(),
        version: String(sale.version ?? '').trim(),
        size: String(sale.size ?? '').trim() || '—',
        quantity,
        unitPrice,
        lineSubtotal: invoiceFinalPrice,
        invoiceFinalPrice,
        hasInvoiceDiscountMismatch: false,
      });
    }

    const current = map[dateKey];
    if (current) {
      map[dateKey] = {
        dateKey,
        unitsSold: current.unitsSold + saleUnits,
        salesCount: current.salesCount + 1,
        revenueUsd: roundMoney(current.revenueUsd + invoiceFinalPrice),
        lines: [...current.lines, ...saleLines],
      };
    } else {
      map[dateKey] = {
        dateKey,
        unitsSold: saleUnits,
        salesCount: 1,
        revenueUsd: invoiceFinalPrice,
        lines: saleLines,
      };
    }
  }

  return map;
}
