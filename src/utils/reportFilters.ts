import type { AppState, SaleRecord } from '../types/erp';
import {
  isUnassignedSeller,
  normalizeCanonicalTeam,
  round2,
} from './finance';
import {
  buildAdjustmentsReportRows,
  buildAvailableStockExcelPayload,
  buildAvailableStockReportRows,
  buildBulkImportsReportRows,
  buildPurchasesReportRows,
  buildReturnsReportRows,
  buildSalesReportRows,
  buildStockMovementsReportRows,
  extractDateOnly,
  normalizeReportText,
  type AdjustmentReportRow,
  type AvailableStockReportRow,
  type BulkImportReportRow,
  type CustomerReportRow,
  type ExcelSheetPayload,
  type PurchaseReportRow,
  type ReportFilters,
  type ReportSummaryTotals,
  type ReportType,
  type ReturnReportRow,
  type SalesReportRow,
  type StockMovementReportRow,
} from './reports';

export type SortDirection = 'asc' | 'desc';

export interface TableSortConfig {
  key: string;
  direction: SortDirection;
}

export type ReportSortState = Record<ReportType, TableSortConfig | null>;

export const EMPTY_REPORT_SORT_STATE: ReportSortState = {
  ventas: null,
  compras: null,
  clientes: null,
  devoluciones: null,
  ajustes: null,
  movimientos: null,
  cargas: null,
  inventario: null,
};

export interface MultiReportFilters {
  dateFrom: string;
  dateTo: string;
  search: string;
  teams: string[];
  sizes: string[];
  versions: string[];
  customer: string;
  city: string;
  sellers: string[];
  paymentConditions: string[];
  shippingTypes: string[];
  amountMin: string;
  amountMax: string;
}

export const DEFAULT_MULTI_REPORT_FILTERS: MultiReportFilters = {
  dateFrom: '',
  dateTo: '',
  search: '',
  teams: [],
  sizes: [],
  versions: [],
  customer: '',
  city: '',
  sellers: [],
  paymentConditions: [],
  shippingTypes: [],
  amountMin: '',
  amountMax: '',
};

export const NO_TEAM_VALUE = '__NO_TEAM__';
export const NO_TEAM_LABEL = 'Sin equipo';

export interface MultiSelectOption {
  value: string;
  label: string;
}

// ---------------------------------------------------------------------------
// Normalización de texto y equipos canónicos
// ---------------------------------------------------------------------------

export function normalizeSearchKey(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeTeamKey(value: unknown): string {
  return normalizeSearchKey(value);
}

/**
 * Resuelve la etiqueta visible canónica del equipo reutilizando
 * `normalizeCanonicalTeam` de `src/utils/finance.ts`.
 * Devuelve '' cuando no existe ni equipo ni modelo detectable.
 */
export function resolveReportTeam(rawTeam?: string, modelName = ''): string {
  const cleanTeam = String(rawTeam ?? '').replace(/\s+/g, ' ').trim();
  const cleanModel = String(modelName ?? '').replace(/\s+/g, ' ').trim();
  if (!cleanTeam && !cleanModel) return '';
  const canonical = normalizeCanonicalTeam(cleanTeam, cleanModel);
  const cleanCanonical = String(canonical ?? '').replace(/\s+/g, ' ').trim();
  if (!cleanCanonical) return '';
  return cleanCanonical;
}

function scoreLabelQuality(label: string): number {
  const trimmed = label.trim();
  if (!trimmed) return 0;
  const hasLower = /[a-záéíóúüñ]/.test(trimmed);
  const hasUpper = /[A-ZÁÉÍÓÚÜÑ]/.test(trimmed);
  if (hasLower && hasUpper) return 3; // Title Case / Mixed Case ideal
  if (hasLower && !hasUpper) return 1; // todo minúsculas
  return 2; // TODO MAYÚSCULAS (e.g. PSG o REAL MADRID)
}

/**
 * Deduplica equipos por clave normalizada (sin acentos, espacios colapsados,
 * minúsculas) preservando la mejor etiqueta visible y ordenándolos en español.
 * Agrega "Sin equipo" al final solo si hay registros sin equipo detectable.
 */
export function buildCanonicalTeamOptions(
  rawEntries: Array<string | { team?: string; model?: string }>,
): MultiSelectOption[] {
  const byKey = new Map<string, string>();
  let hasEmptyTeam = false;

  for (const entry of rawEntries) {
    const resolved =
      typeof entry === 'string'
        ? resolveReportTeam(entry, '')
        : resolveReportTeam(entry.team, entry.model ?? '');

    if (!resolved) {
      hasEmptyTeam = true;
      continue;
    }

    const key = normalizeTeamKey(resolved);
    if (!key) {
      hasEmptyTeam = true;
      continue;
    }

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, resolved);
    } else if (scoreLabelQuality(resolved) > scoreLabelQuality(existing)) {
      byKey.set(key, resolved);
    }
  }

  const options: MultiSelectOption[] = Array.from(byKey.values())
    .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
    .map((label) => ({ value: label, label }));

  if (hasEmptyTeam) {
    options.push({ value: NO_TEAM_VALUE, label: NO_TEAM_LABEL });
  }

  return options;
}

// ---------------------------------------------------------------------------
// Helpers de coincidencia OR (dentro del filtro) / AND (entre filtros)
// ---------------------------------------------------------------------------

function matchesDateRange(
  dateStr: string,
  dateFrom: string,
  dateTo: string,
): boolean {
  if (!dateFrom && !dateTo) return true;
  if (!dateStr) return false;
  if (dateFrom && dateStr < dateFrom) return false;
  if (dateTo && dateStr > dateTo) return false;
  return true;
}

function parseAmountBound(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function matchesAmountBounds(
  values: number[],
  amountMin: string,
  amountMax: string,
): boolean {
  const min = parseAmountBound(amountMin);
  const max = parseAmountBound(amountMax);
  if (min === null && max === null) return true;
  return values.some((val) => {
    if (!Number.isFinite(val)) return false;
    if (min !== null && val < min - 0.0001) return false;
    if (max !== null && val > max + 0.0001) return false;
    return true;
  });
}

function matchesTextQuery(query: string, haystacks: unknown[]): boolean {
  const q = normalizeReportText(query);
  if (!q) return true;
  return haystacks.some((h) => normalizeReportText(h).includes(q));
}

export function matchesTeamMulti(
  rawTeam: unknown,
  selectedTeams: string[],
  modelFallback = '',
): boolean {
  if (!selectedTeams || selectedTeams.length === 0) return true;
  const resolved = resolveReportTeam(String(rawTeam ?? ''), modelFallback);
  const itemKey = normalizeTeamKey(resolved);

  return selectedTeams.some((target) => {
    if (target === NO_TEAM_VALUE) return !itemKey;
    return itemKey !== '' && itemKey === normalizeTeamKey(target);
  });
}

export function matchesSizeMulti(
  rawSize: unknown,
  selectedSizes: string[],
): boolean {
  if (!selectedSizes || selectedSizes.length === 0) return true;
  const target = String(rawSize ?? '').trim().toUpperCase();
  if (!target) return false;
  return selectedSizes.some((s) => s.trim().toUpperCase() === target);
}

export function matchesVersionMulti(
  rawVersion: unknown,
  selectedVersions: string[],
): boolean {
  if (!selectedVersions || selectedVersions.length === 0) return true;
  const v = normalizeReportText(rawVersion);
  return selectedVersions.some((sel) => {
    const f = normalizeReportText(sel);
    if (f === 'fans' || f === 'fan') {
      return v === 'fans' || v === 'fan';
    }
    return v === f;
  });
}

export function matchesSellerMulti(
  rawSeller: unknown,
  selectedSellers: string[],
): boolean {
  if (!selectedSellers || selectedSellers.length === 0) return true;
  const s = String(rawSeller ?? '').trim();
  return selectedSellers.some((target) => {
    if (target === 'Sin Asignar') {
      return !s || isUnassignedSeller(s as never);
    }
    return normalizeReportText(s) === normalizeReportText(target);
  });
}

export function matchesSimpleMulti(
  rawValue: unknown,
  selectedValues: string[],
): boolean {
  if (!selectedValues || selectedValues.length === 0) return true;
  const val = normalizeReportText(rawValue);
  if (!val) return false;
  return selectedValues.some((sel) => normalizeReportText(sel) === val);
}

export interface GarmentCandidate {
  team?: string;
  model?: string;
  version?: string;
  size?: string;
}

/**
 * Evalúa filtros de prenda de forma CONJUNTA por ítem para impedir falsos
 * positivos en registros con múltiples prendas (ej. un ítem coincide en equipo
 * y otro ítem distinto coincide en talla).
 */
export function matchesAnyGarmentJointly(
  garments: GarmentCandidate[],
  filters: Pick<MultiReportFilters, 'teams' | 'sizes' | 'versions'>,
): boolean {
  const hasTeam = filters.teams.length > 0;
  const hasSize = filters.sizes.length > 0;
  const hasVersion = filters.versions.length > 0;
  if (!hasTeam && !hasSize && !hasVersion) return true;

  return garments.some((g) => {
    if (hasTeam && !matchesTeamMulti(g.team, filters.teams, g.model ?? '')) {
      return false;
    }
    if (hasSize && !matchesSizeMulti(g.size, filters.sizes)) {
      return false;
    }
    if (hasVersion && !matchesVersionMulti(g.version, filters.versions)) {
      return false;
    }
    return true;
  });
}

export function countActiveMultiReportFilters(
  filters: MultiReportFilters,
  applicableKeys?: (keyof MultiReportFilters)[],
): number {
  const keys =
    applicableKeys ??
    (Object.keys(DEFAULT_MULTI_REPORT_FILTERS) as (keyof MultiReportFilters)[]);
  let count = 0;
  for (const key of keys) {
    const val = filters[key];
    if (Array.isArray(val)) {
      if (val.length > 0) count += 1;
    } else if (val && val.trim() !== '') {
      count += 1;
    }
  }
  return count;
}

/**
 * Adaptador compatible con `ReportFilters` legado (ej. `ReportDocumentModal`),
 * conservando selección única cuando hay exactamente 1 elemento elegido.
 */
export function toLegacyReportFilters(
  filters: MultiReportFilters,
): ReportFilters {
  return {
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    search: filters.search,
    size: filters.sizes.length === 1 ? filters.sizes[0] : 'ALL',
    version: filters.versions.length === 1 ? filters.versions[0] : 'ALL',
    customer: filters.customer,
    city: filters.city,
    seller: filters.sellers.length === 1 ? filters.sellers[0] : 'ALL',
    paymentCondition:
      filters.paymentConditions.length === 1
        ? filters.paymentConditions[0]
        : 'ALL',
    shippingType:
      filters.shippingTypes.length === 1 ? filters.shippingTypes[0] : 'ALL',
    amountMin: filters.amountMin,
    amountMax: filters.amountMax,
  };
}

// ---------------------------------------------------------------------------
// Comparadores de ordenamiento reales (vacíos siempre al final)
// ---------------------------------------------------------------------------

export function isEmptySortValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'number') return !Number.isFinite(value);
  const str = String(value).trim();
  return str === '' || str === '—' || str === 'N/D' || str === 'S/N';
}

const CLOTHING_SIZE_ORDER: Record<string, number> = {
  XXS: 0,
  '2XS': 0,
  XS: 1,
  S: 2,
  M: 3,
  L: 4,
  XL: 5,
  XXL: 6,
  '2XL': 6,
  XXXL: 7,
  '3XL': 7,
  XXXXL: 8,
  '4XL': 8,
};

export function compareClothingSizes(
  a: unknown,
  b: unknown,
  direction: SortDirection = 'asc',
): number {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  const normA = String(a).trim().toUpperCase();
  const normB = String(b).trim().toUpperCase();
  const rankA = CLOTHING_SIZE_ORDER[normA];
  const rankB = CLOTHING_SIZE_ORDER[normB];

  let cmp = 0;
  if (rankA !== undefined && rankB !== undefined) {
    cmp = rankA - rankB;
    if (cmp === 0 && normA !== normB) {
      // Mantiene orden estable/predecible entre equivalentes (ej. XXL antes de 2XL)
      cmp = normA === 'XXL' ? -1 : normB === 'XXL' ? 1 : normA.localeCompare(normB);
    }
  } else if (rankA !== undefined) {
    cmp = -1;
  } else if (rankB !== undefined) {
    cmp = 1;
  } else {
    cmp = normA.localeCompare(normB, 'es', { sensitivity: 'base', numeric: true });
  }

  return direction === 'asc' ? cmp : -cmp;
}

export function parseNumericSortValue(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const raw = String(value).trim();
  if (!raw || raw === '—' || raw === 'N/D' || raw === 'S/N') return null;
  // Quita símbolos de moneda, espacios y "uds"
  let cleaned = raw.replace(/[^0-9,.\-+]/g, '');
  if (!cleaned) return null;
  // Manejo seguro de separadores de miles (ej. "$1,200.00" vs "1.200,50")
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    cleaned =
      parts.length === 2 && parts[1].length <= 2
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '');
  }
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function compareNumbers(
  a: unknown,
  b: unknown,
  direction: SortDirection = 'asc',
): number {
  const numA = parseNumericSortValue(a);
  const numB = parseNumericSortValue(b);
  if (numA === null && numB === null) return 0;
  if (numA === null) return 1;
  if (numB === null) return -1;
  const cmp = numA - numB;
  return direction === 'asc' ? cmp : -cmp;
}

export function parseInvoiceSortNumber(invoice: unknown): number | null {
  const raw = String(invoice ?? '').trim();
  if (!raw || raw === 'S/N' || raw === 'N/D' || raw === '—') return null;
  const match = /(\d+)/.exec(raw);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) ? n : null;
}

export function parseDateTimestamp(rawDate: unknown): number | null {
  const raw = String(rawDate ?? '').trim();
  if (!raw || raw === 'N/D' || raw === '—') return null;
  const ts = Date.parse(raw);
  return Number.isNaN(ts) ? null : ts;
}

export function compareDates(
  a: unknown,
  b: unknown,
  direction: SortDirection = 'asc',
): number {
  const tsA = parseDateTimestamp(a);
  const tsB = parseDateTimestamp(b);
  if (tsA === null && tsB === null) return 0;
  if (tsA === null) return 1;
  if (tsB === null) return -1;
  const cmp = tsA - tsB;
  return direction === 'asc' ? cmp : -cmp;
}

export function compareTexts(
  a: unknown,
  b: unknown,
  direction: SortDirection = 'asc',
): number {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;
  const cmp = String(a)
    .trim()
    .localeCompare(String(b).trim(), 'es', { sensitivity: 'base', numeric: true });
  return direction === 'asc' ? cmp : -cmp;
}

export function compareInvoiceRefs(
  a: unknown,
  b: unknown,
  direction: SortDirection = 'asc',
): number {
  const numA = parseInvoiceSortNumber(a);
  const numB = parseInvoiceSortNumber(b);
  if (numA !== null && numB !== null && numA !== numB) {
    return direction === 'asc' ? numA - numB : numB - numA;
  }
  return compareTexts(a, b, direction);
}

/**
 * Ordenamiento inmutable y determinista con desempate por índice original.
 */
export function sortRowsWithComparator<T>(
  rows: readonly T[],
  compare: (a: T, b: T) => number,
): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const cmp = compare(a.row, b.row);
      return cmp !== 0 ? cmp : a.index - b.index;
    })
    .map((entry) => entry.row);
}

export function getNextSortConfig(
  current: TableSortConfig | null,
  columnKey: string,
  defaultDirection: SortDirection,
): TableSortConfig {
  if (current && current.key === columnKey) {
    return {
      key: columnKey,
      direction: current.direction === 'asc' ? 'desc' : 'asc',
    };
  }
  return {
    key: columnKey,
    direction: defaultDirection,
  };
}

// ---------------------------------------------------------------------------
// Pipelines filtrados (Multi-selección OR interna + AND cruzado + Equipo(s))
// ---------------------------------------------------------------------------

export function filterSalesMulti(
  allRows: SalesReportRow[],
  filters: MultiReportFilters,
): { rows: SalesReportRow[]; totals: ReportSummaryTotals } {
  const rows = allRows.filter((r) => {
    if (!matchesDateRange(r.date, filters.dateFrom, filters.dateTo)) return false;
    if (
      !matchesTextQuery(filters.search, [
        r.modelLabel,
        r.team,
        r.invoiceNumber,
        r.customerName,
        r.customerCity,
        r.paymentMethod,
      ])
    ) {
      return false;
    }
    if (!matchesTeamMulti(r.team, filters.teams, r.modelLabel)) return false;
    if (!matchesSizeMulti(r.size, filters.sizes)) return false;
    if (!matchesVersionMulti(r.version, filters.versions)) return false;
    if (!matchesTextQuery(filters.customer, [r.customerName])) return false;
    if (!matchesTextQuery(filters.city, [r.customerCity])) return false;
    if (!matchesSellerMulti(r.seller, filters.sellers)) return false;
    if (!matchesSimpleMulti(r.paymentCondition, filters.paymentConditions)) {
      return false;
    }
    if (
      !matchesAmountBounds(
        [r.unitPrice, r.subtotal],
        filters.amountMin,
        filters.amountMax,
      )
    ) {
      return false;
    }
    return true;
  });

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits: rows.reduce((sum, r) => sum + r.quantity, 0),
      totalUsd: round2(rows.reduce((sum, r) => sum + r.subtotal, 0)),
    },
  };
}

export function filterPurchasesMulti(
  allRows: PurchaseReportRow[],
  filters: MultiReportFilters,
): { rows: PurchaseReportRow[]; totals: ReportSummaryTotals } {
  const rows = allRows.filter((r) => {
    if (!matchesDateRange(r.date, filters.dateFrom, filters.dateTo)) return false;
    if (
      !matchesTextQuery(filters.search, [
        r.model,
        r.team,
        r.referenceName,
        r.supplier,
        r.status,
      ])
    ) {
      return false;
    }
    if (!matchesTeamMulti(r.team, filters.teams, r.model)) return false;
    if (!matchesSizeMulti(r.size, filters.sizes)) return false;
    if (!matchesVersionMulti(r.version, filters.versions)) return false;
    if (!matchesSimpleMulti(r.shippingType, filters.shippingTypes)) return false;
    if (
      !matchesAmountBounds(
        [r.landedUnitCost, r.lineLandedTotal],
        filters.amountMin,
        filters.amountMax,
      )
    ) {
      return false;
    }
    return true;
  });

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits: rows.reduce((sum, r) => sum + r.quantity, 0),
      totalUsd: round2(rows.reduce((sum, r) => sum + r.lineLandedTotal, 0)),
    },
  };
}

interface ClientBucket {
  id: string;
  customerName: string;
  city: string;
  phone: string;
  social: string;
  createdDate: string;
  sales: SaleRecord[];
  pendingCxcUsd: number;
  receivableDates: string[];
}

export function filterCustomersMulti(
  state: AppState,
  filters: MultiReportFilters,
): { rows: CustomerReportRow[]; totals: ReportSummaryTotals } {
  const buckets = new Map<string, ClientBucket>();

  const ensureBucket = (
    rawName: string,
    fallbackId: string,
    createdDate = '',
  ): ClientBucket => {
    const cleanName = rawName.trim() || 'Cliente Mostrador';
    const key = normalizeReportText(cleanName);
    const existing = buckets.get(key);
    if (existing) {
      if (!existing.createdDate && createdDate) existing.createdDate = createdDate;
      return existing;
    }
    const created: ClientBucket = {
      id: fallbackId,
      customerName: cleanName,
      city: '',
      phone: '',
      social: '',
      createdDate,
      sales: [],
      pendingCxcUsd: 0,
      receivableDates: [],
    };
    buckets.set(key, created);
    return created;
  };

  for (const c of state.customers ?? []) {
    const b = ensureBucket(c.name, c.id, extractDateOnly(c.createdAt));
    if (c.city) b.city = c.city;
    if (c.phone) b.phone = c.phone;
    if (c.social) b.social = c.social;
  }

  for (const s of state.sales ?? []) {
    if (s.voided) continue;
    const name = s.customerName || s.debtorName || 'Cliente Mostrador';
    const b = ensureBucket(
      name,
      `cust-sale-${s.id}`,
      extractDateOnly(s.saleDate || s.createdAt),
    );
    if (!b.city && s.customerCity) b.city = s.customerCity;
    if (!b.phone && s.customerPhone) b.phone = s.customerPhone;
    if (!b.social && s.customerSocial) b.social = s.customerSocial;
    b.sales.push(s);
  }

  for (const r of state.receivables ?? []) {
    if ((r.amount ?? 0) <= 0) continue;
    const b = ensureBucket(
      r.debtor,
      `cust-rec-${r.id}`,
      extractDateOnly(r.createdAt),
    );
    b.pendingCxcUsd = round2(b.pendingCxcUsd + r.amount);
    const rDate = extractDateOnly(r.createdAt);
    if (rDate) b.receivableDates.push(rDate);
  }

  const hasProductOrSellerFilter =
    filters.teams.length > 0 ||
    filters.sizes.length > 0 ||
    filters.versions.length > 0 ||
    filters.sellers.length > 0;

  const rows: CustomerReportRow[] = [];

  for (const bucket of buckets.values()) {
    const displayCity = bucket.city || 'N/D';
    const displayPhone = bucket.phone || 'N/D';
    const displaySocial = bucket.social || 'N/D';

    if (!matchesTextQuery(filters.customer, [bucket.customerName])) continue;
    if (!matchesTextQuery(filters.city, [displayCity])) continue;

    const identityMatchesSearch =
      !filters.search.trim() ||
      matchesTextQuery(filters.search, [
        bucket.customerName,
        displayCity,
        displayPhone,
        displaySocial,
      ]);

    const matchingSalesData: Array<{
      sale: SaleRecord;
      date: string;
      units: number;
      amount: number;
      models: string[];
    }> = [];

    for (const s of bucket.sales) {
      const sDate = extractDateOnly(s.saleDate || s.createdAt);
      if (!matchesDateRange(sDate, filters.dateFrom, filters.dateTo)) continue;
      if (!matchesSellerMulti(s.seller, filters.sellers)) continue;
      const cond: 'Contado' | 'Crédito' =
        s.paymentStatus === 'Pendiente' ? 'Crédito' : 'Contado';
      if (!matchesSimpleMulti(cond, filters.paymentConditions)) continue;

      if (s.items && s.items.length > 0) {
        // Evaluación conjunta por ítem (evita falsos positivos entre prendas)
        const matchedItems = s.items.filter((it) => {
          const itemTeam = it.team || s.team || '';
          if (!matchesTeamMulti(itemTeam, filters.teams, it.modelLabel)) {
            return false;
          }
          if (!matchesSizeMulti(it.size, filters.sizes)) return false;
          if (!matchesVersionMulti(it.version, filters.versions)) return false;
          if (
            !identityMatchesSearch &&
            !matchesTextQuery(filters.search, [
              it.modelLabel,
              itemTeam,
              s.invoiceNumber,
            ])
          ) {
            return false;
          }
          return true;
        });
        if (matchedItems.length === 0) continue;
        matchingSalesData.push({
          sale: s,
          date: sDate,
          units: matchedItems.reduce(
            (acc, it) => acc + (Number(it.quantity) || 0),
            0,
          ),
          amount: round2(
            matchedItems.reduce((acc, it) => acc + (Number(it.subtotal) || 0), 0),
          ),
          models: matchedItems.map((it) => `${it.modelLabel} (${it.size})`),
        });
      } else {
        if (!matchesTeamMulti(s.team, filters.teams, s.modelLabel)) continue;
        if (!matchesSizeMulti(s.size, filters.sizes)) continue;
        if (!matchesVersionMulti(s.version, filters.versions)) continue;
        if (
          !identityMatchesSearch &&
          !matchesTextQuery(filters.search, [
            s.modelLabel,
            s.team,
            s.invoiceNumber,
          ])
        ) {
          continue;
        }
        matchingSalesData.push({
          sale: s,
          date: sDate,
          units: Math.max(1, Number(s.quantity) || 1),
          amount: round2(Number(s.finalPrice) || 0),
          models: [`${s.modelLabel} (${s.size})`],
        });
      }
    }

    if (matchingSalesData.length === 0) {
      if (hasProductOrSellerFilter) continue;
      if (!identityMatchesSearch) continue;
      const allowsCredit =
        filters.paymentConditions.length === 0 ||
        filters.paymentConditions.includes('Crédito');
      const onlyCash =
        filters.paymentConditions.length === 1 &&
        filters.paymentConditions[0] === 'Contado';
      if (onlyCash) continue;
      if (allowsCredit && filters.paymentConditions.length > 0 && bucket.pendingCxcUsd <= 0) {
        continue;
      }
      const fallbackDate =
        bucket.receivableDates[0] || bucket.createdDate || '';
      if (!matchesDateRange(fallbackDate, filters.dateFrom, filters.dateTo)) {
        continue;
      }
    }

    const totalSpentUsd = round2(
      matchingSalesData.reduce((sum, item) => sum + item.amount, 0),
    );
    const unitsBought = matchingSalesData.reduce(
      (sum, item) => sum + item.units,
      0,
    );
    const cashSpentUsd = round2(
      matchingSalesData
        .filter((i) => i.sale.paymentStatus !== 'Pendiente')
        .reduce((sum, i) => sum + i.amount, 0),
    );
    const creditSpentUsd = round2(
      matchingSalesData
        .filter((i) => i.sale.paymentStatus === 'Pendiente')
        .reduce((sum, i) => sum + i.amount, 0),
    );

    if (
      !matchesAmountBounds(
        totalSpentUsd > 0
          ? [
              totalSpentUsd,
              ...(bucket.pendingCxcUsd > 0 ? [bucket.pendingCxcUsd] : []),
            ]
          : [bucket.pendingCxcUsd],
        filters.amountMin,
        filters.amountMax,
      )
    ) {
      continue;
    }

    const allDates = [
      ...matchingSalesData.map((i) => i.date),
      ...bucket.receivableDates,
      bucket.createdDate,
    ].filter(Boolean);
    allDates.sort((a, b) => b.localeCompare(a));

    const sellers = Array.from(
      new Set(
        matchingSalesData
          .map((i) => i.sale.seller)
          .filter((s) => s && !isUnassignedSeller(s)),
      ),
    );

    const models = Array.from(
      new Set(matchingSalesData.flatMap((i) => i.models)),
    ).slice(0, 4);

    rows.push({
      id: bucket.id,
      customerName: bucket.customerName,
      city: displayCity,
      phone: displayPhone,
      social: displaySocial,
      purchasesCount: matchingSalesData.length,
      unitsBought,
      totalSpentUsd,
      cashSpentUsd,
      creditSpentUsd,
      pendingCxcUsd: bucket.pendingCxcUsd,
      lastPurchaseDate: allDates[0] || 'N/D',
      sellersSummary:
        sellers.length > 0
          ? sellers.join(', ')
          : matchingSalesData.length > 0
            ? 'Sin Asignar'
            : 'CxC Histórica',
      favoriteModels:
        models.length > 0 ? models.join(' · ') : 'Saldo inicial CxC',
    });
  }

  rows.sort((a, b) => {
    if (b.totalSpentUsd !== a.totalSpentUsd) return b.totalSpentUsd - a.totalSpentUsd;
    return b.pendingCxcUsd - a.pendingCxcUsd;
  });

  const totalUnits = rows.reduce((sum, r) => sum + r.unitsBought, 0);
  const totalUsd = round2(rows.reduce((sum, r) => sum + r.totalSpentUsd, 0));
  const totalCxc = round2(rows.reduce((sum, r) => sum + r.pendingCxcUsd, 0));

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits,
      totalUsd,
      extraNote:
        totalCxc > 0 ? `CxC Pendiente: $${totalCxc.toFixed(2)} USDT` : undefined,
    },
  };
}

export function filterReturnsMulti(
  allRows: ReturnReportRow[],
  filters: MultiReportFilters,
): { rows: ReturnReportRow[]; totals: ReportSummaryTotals } {
  const rows = allRows.filter((r) => {
    if (!matchesDateRange(r.date, filters.dateFrom, filters.dateTo)) return false;

    const garments: GarmentCandidate[] = [
      {
        model: r.returnedModelLabel,
        version: r.returnedVersion,
        size: r.returnedSize,
      },
    ];
    if (r.replacementModelLabel) {
      garments.push({
        model: r.replacementModelLabel,
        version: r.replacementVersion || r.returnedVersion,
        size: r.replacementSize || r.returnedSize,
      });
    }

    if (
      !matchesTextQuery(filters.search, [
        r.returnedModelLabel,
        r.replacementModelLabel,
        r.customerName,
        r.invoiceNumber,
        r.reason,
        r.type,
      ])
    ) {
      return false;
    }
    if (!matchesAnyGarmentJointly(garments, filters)) return false;
    if (!matchesTextQuery(filters.customer, [r.customerName])) return false;
    if (!matchesTextQuery(filters.city, [r.customerCity])) return false;
    if (!matchesSellerMulti(r.seller, filters.sellers)) return false;
    if (
      !matchesAmountBounds(
        [r.returnedTotal, r.differenceUsd, Math.abs(r.differenceUsd)],
        filters.amountMin,
        filters.amountMax,
      )
    ) {
      return false;
    }
    return true;
  });

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits: rows.reduce((sum, r) => sum + r.returnedQuantity, 0),
      totalUsd: round2(rows.reduce((sum, r) => sum + r.differenceUsd, 0)),
    },
  };
}

export function filterAdjustmentsMulti(
  allRows: AdjustmentReportRow[],
  filters: MultiReportFilters,
): { rows: AdjustmentReportRow[]; totals: ReportSummaryTotals } {
  const rows = allRows.filter((r) => {
    if (!matchesDateRange(r.date, filters.dateFrom, filters.dateTo)) return false;

    const garments: GarmentCandidate[] = [
      { model: r.modelLabel, version: r.version, size: r.size },
    ];
    if (r.targetModelLabel) {
      garments.push({
        model: r.targetModelLabel,
        version: r.targetVersion || r.version,
        size: r.targetSize || r.size,
      });
    }

    if (
      !matchesTextQuery(filters.search, [
        r.modelLabel,
        r.targetModelLabel,
        r.reason,
        r.userName,
        r.adjustmentType,
      ])
    ) {
      return false;
    }
    if (!matchesAnyGarmentJointly(garments, filters)) return false;
    if (
      !matchesAmountBounds([r.fifoLossCost], filters.amountMin, filters.amountMax)
    ) {
      return false;
    }
    return true;
  });

  const totalUnits = rows.reduce((sum, r) => sum + r.delta, 0);
  const totalMoved = rows.reduce((sum, r) => sum + Math.abs(r.delta), 0);
  const totalUsd = round2(rows.reduce((sum, r) => sum + r.fifoLossCost, 0));

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits,
      totalUsd,
      extraNote: `Unidades movidas: ${totalMoved} uds`,
    },
  };
}

export function filterStockMovementsMulti(
  allRows: StockMovementReportRow[],
  filters: MultiReportFilters,
): { rows: StockMovementReportRow[]; totals: ReportSummaryTotals } {
  const rows = allRows.filter((r) => {
    if (!matchesDateRange(r.date, filters.dateFrom, filters.dateTo)) return false;
    if (
      !matchesTextQuery(filters.search, [
        r.modelLabel,
        r.team,
        r.reference,
        r.counterparty,
        r.sourceType,
        r.detail,
      ])
    ) {
      return false;
    }
    if (!matchesTeamMulti(r.team, filters.teams, r.modelLabel)) return false;
    if (!matchesSizeMulti(r.size, filters.sizes)) return false;
    if (!matchesVersionMulti(r.version, filters.versions)) return false;
    if (!matchesTextQuery(filters.customer, [r.counterparty])) return false;
    if (!matchesTextQuery(filters.city, [r.city])) return false;
    if (
      filters.sellers.length > 0 &&
      !matchesSellerMulti(r.seller, filters.sellers)
    ) {
      return false;
    }
    if (!matchesSimpleMulti(r.paymentCondition, filters.paymentConditions)) {
      return false;
    }
    if (!matchesSimpleMulti(r.shippingType, filters.shippingTypes)) return false;
    if (
      !matchesAmountBounds([r.amountUsd], filters.amountMin, filters.amountMax)
    ) {
      return false;
    }
    return true;
  });

  const entriesUnits = rows
    .filter((r) => r.signedUnits > 0)
    .reduce((sum, r) => sum + r.signedUnits, 0);
  const exitsUnits = rows
    .filter((r) => r.signedUnits < 0)
    .reduce((sum, r) => sum + Math.abs(r.signedUnits), 0);
  const totalMoved = rows.reduce((sum, r) => sum + r.absUnits, 0);
  const netUnits = entriesUnits - exitsUnits;
  const totalUsd = round2(rows.reduce((sum, r) => sum + r.amountUsd, 0));

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits: totalMoved,
      totalUsd,
      extraNote: `+${entriesUnits} entradas / -${exitsUnits} salidas (Neto: ${netUnits >= 0 ? `+${netUnits}` : netUnits})`,
    },
  };
}

export function filterBulkImportsMulti(
  allRows: BulkImportReportRow[],
  filters: MultiReportFilters,
): { rows: BulkImportReportRow[]; totals: ReportSummaryTotals } {
  const rows = allRows.filter((r) => {
    if (!matchesDateRange(r.importDate, filters.dateFrom, filters.dateTo)) {
      return false;
    }
    if (
      !matchesTextQuery(filters.search, [
        r.fileName,
        r.userName,
        r.sheetsText,
        r.notes,
        r.status,
      ])
    ) {
      return false;
    }
    if (
      !matchesAmountBounds(
        [
          r.comprasCostUsd,
          r.ventasRevenueUsd,
          round2(r.comprasCostUsd + r.ventasRevenueUsd),
          r.cashOnHandUsd,
        ],
        filters.amountMin,
        filters.amountMax,
      )
    ) {
      return false;
    }
    return true;
  });

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits: rows.reduce(
        (sum, r) => sum + r.comprasUnits + r.ventasUnits,
        0,
      ),
      totalUsd: round2(
        rows.reduce((sum, r) => sum + r.comprasCostUsd + r.ventasRevenueUsd, 0),
      ),
    },
  };
}

export function filterAvailableStockMulti(
  allRows: AvailableStockReportRow[],
  filters: MultiReportFilters,
): { rows: AvailableStockReportRow[]; totals: ReportSummaryTotals } {
  const rows = allRows.filter((r) => {
    if (
      !matchesTextQuery(filters.search, [
        r.team,
        r.model,
        r.version,
        r.extraSizesText,
      ])
    ) {
      return false;
    }
    if (!matchesTeamMulti(r.team, filters.teams, r.model)) return false;
    if (!matchesVersionMulti(r.version, filters.versions)) return false;
    if (filters.sizes.length > 0) {
      const hasAnySize = filters.sizes.some((rawSize) => {
        const targetSize = rawSize.trim().toUpperCase();
        if (targetSize in r.sizes) {
          return (r.sizes[targetSize as keyof typeof r.sizes] ?? 0) > 0;
        }
        return r.extraSizes.some(
          (ex) => ex.size.trim().toUpperCase() === targetSize && ex.stock > 0,
        );
      });
      if (!hasAnySize) return false;
    }
    if (
      !matchesAmountBounds(
        [r.salePrice, r.totalFifoValue],
        filters.amountMin,
        filters.amountMax,
      )
    ) {
      return false;
    }
    return true;
  });

  const sumS = rows.reduce((s, r) => s + r.sizes.S, 0);
  const sumM = rows.reduce((s, r) => s + r.sizes.M, 0);
  const sumL = rows.reduce((s, r) => s + r.sizes.L, 0);
  const sumXL = rows.reduce((s, r) => s + r.sizes.XL, 0);
  const sumXXL = rows.reduce((s, r) => s + r.sizes.XXL, 0);
  const totalUnits = rows.reduce((s, r) => s + r.totalStock, 0);
  const totalUsd = round2(rows.reduce((s, r) => s + r.totalFifoValue, 0));

  return {
    rows,
    totals: {
      filteredCount: rows.length,
      totalUnits,
      totalUsd,
      extraNote: `S: ${sumS} · M: ${sumM} · L: ${sumL} · XL: ${sumXL} · XXL: ${sumXXL}`,
    },
  };
}

// ---------------------------------------------------------------------------
// Funciones de ordenamiento por pestaña (1 por cada una de las 8 pestañas)
// ---------------------------------------------------------------------------

export function sortSalesReportRows(
  rows: readonly SalesReportRow[],
  sort: TableSortConfig | null,
): SalesReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'invoiceDate':
        return (
          compareDates(a.date || a.createdAt, b.date || b.createdAt, direction) ||
          compareInvoiceRefs(a.invoiceNumber, b.invoiceNumber, direction)
        );
      case 'customer':
        return (
          compareTexts(a.customerName, b.customerName, direction) ||
          compareTexts(a.customerCity, b.customerCity, direction)
        );
      case 'garment':
        return (
          compareTexts(a.modelLabel, b.modelLabel, direction) ||
          compareClothingSizes(a.size, b.size, direction)
        );
      case 'quantity':
        return compareNumbers(a.quantity, b.quantity, direction);
      case 'unitPrice':
        return compareNumbers(a.unitPrice, b.unitPrice, direction);
      case 'seller':
        return compareTexts(a.seller, b.seller, direction);
      case 'payment':
        return (
          compareTexts(a.paymentCondition, b.paymentCondition, direction) ||
          compareTexts(a.paymentMethod, b.paymentMethod, direction)
        );
      case 'subtotal':
        return compareNumbers(a.subtotal, b.subtotal, direction);
      default:
        return 0;
    }
  });
}

export function sortPurchasesReportRows(
  rows: readonly PurchaseReportRow[],
  sort: TableSortConfig | null,
): PurchaseReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'batchDate':
        return (
          compareDates(a.date || a.entryDate, b.date || b.entryDate, direction) ||
          compareTexts(a.referenceName, b.referenceName, direction)
        );
      case 'shippingStatus':
        return (
          compareTexts(a.shippingType, b.shippingType, direction) ||
          compareTexts(a.status, b.status, direction)
        );
      case 'model':
        return (
          compareTexts(a.model, b.model, direction) ||
          compareClothingSizes(a.size, b.size, direction)
        );
      case 'quantity':
        return compareNumbers(a.quantity, b.quantity, direction);
      case 'landedUnitCost':
        return compareNumbers(a.landedUnitCost, b.landedUnitCost, direction);
      case 'usdtRate':
        return compareNumbers(
          a.usdtRate > 0 ? a.usdtRate : null,
          b.usdtRate > 0 ? b.usdtRate : null,
          direction,
        );
      case 'lineLandedTotal':
        return compareNumbers(a.lineLandedTotal, b.lineLandedTotal, direction);
      default:
        return 0;
    }
  });
}

export function sortCustomersReportRows(
  rows: readonly CustomerReportRow[],
  sort: TableSortConfig | null,
): CustomerReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'customer':
        return (
          compareTexts(a.customerName, b.customerName, direction) ||
          compareTexts(a.phone, b.phone, direction)
        );
      case 'city':
        return compareTexts(a.city, b.city, direction);
      case 'purchasesCount':
        return compareNumbers(a.purchasesCount, b.purchasesCount, direction);
      case 'unitsBought':
        return compareNumbers(a.unitsBought, b.unitsBought, direction);
      case 'sellersModels':
        return (
          compareTexts(a.sellersSummary, b.sellersSummary, direction) ||
          compareTexts(a.favoriteModels, b.favoriteModels, direction)
        );
      case 'pendingCxcUsd':
        return compareNumbers(
          a.pendingCxcUsd > 0 ? a.pendingCxcUsd : null,
          b.pendingCxcUsd > 0 ? b.pendingCxcUsd : null,
          direction,
        );
      case 'totalSpentUsd':
        return compareNumbers(a.totalSpentUsd, b.totalSpentUsd, direction);
      default:
        return 0;
    }
  });
}

export function sortReturnsReportRows(
  rows: readonly ReturnReportRow[],
  sort: TableSortConfig | null,
): ReturnReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'typeDate':
        return (
          compareDates(a.date || a.createdAt, b.date || b.createdAt, direction) ||
          compareTexts(a.type, b.type, direction)
        );
      case 'customerInvoice':
        return (
          compareTexts(a.customerName, b.customerName, direction) ||
          compareInvoiceRefs(a.invoiceNumber, b.invoiceNumber, direction)
        );
      case 'returned':
        return (
          compareTexts(a.returnedModelLabel, b.returnedModelLabel, direction) ||
          compareClothingSizes(a.returnedSize, b.returnedSize, direction)
        );
      case 'replacement':
        return (
          compareTexts(
            a.replacementModelLabel || null,
            b.replacementModelLabel || null,
            direction,
          ) ||
          compareClothingSizes(a.replacementSize, b.replacementSize, direction)
        );
      case 'reason':
        return compareTexts(a.reason, b.reason, direction);
      case 'differenceUsd':
        return compareNumbers(a.differenceUsd, b.differenceUsd, direction);
      default:
        return 0;
    }
  });
}

export function sortAdjustmentsReportRows(
  rows: readonly AdjustmentReportRow[],
  sort: TableSortConfig | null,
): AdjustmentReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'date':
        return compareDates(
          a.date || a.createdAt,
          b.date || b.createdAt,
          direction,
        );
      case 'adjustmentType':
        return compareTexts(a.adjustmentType, b.adjustmentType, direction);
      case 'model':
        return (
          compareTexts(a.modelLabel, b.modelLabel, direction) ||
          compareClothingSizes(a.size, b.size, direction)
        );
      case 'delta':
        return compareNumbers(a.delta, b.delta, direction);
      case 'newStock':
        return (
          compareNumbers(a.newStock, b.newStock, direction) ||
          compareNumbers(a.previousStock, b.previousStock, direction)
        );
      case 'fifoLossCost':
        return compareNumbers(
          a.fifoLossCost > 0 ? a.fifoLossCost : null,
          b.fifoLossCost > 0 ? b.fifoLossCost : null,
          direction,
        );
      case 'reasonUser':
        return (
          compareTexts(a.reason, b.reason, direction) ||
          compareTexts(a.userName, b.userName, direction)
        );
      default:
        return 0;
    }
  });
}

export function sortStockMovementsReportRows(
  rows: readonly StockMovementReportRow[],
  sort: TableSortConfig | null,
): StockMovementReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'dateRef':
        return (
          compareDates(a.date || a.createdAt, b.date || b.createdAt, direction) ||
          compareInvoiceRefs(a.reference, b.reference, direction)
        );
      case 'sourceType':
        return (
          compareTexts(a.sourceType, b.sourceType, direction) ||
          compareTexts(a.shippingType, b.shippingType, direction)
        );
      case 'model':
        return (
          compareTexts(a.modelLabel, b.modelLabel, direction) ||
          compareClothingSizes(a.size, b.size, direction)
        );
      case 'signedUnits':
        return compareNumbers(a.signedUnits, b.signedUnits, direction);
      case 'counterparty':
        return (
          compareTexts(a.counterparty, b.counterparty, direction) ||
          compareTexts(a.seller, b.seller, direction)
        );
      case 'detail':
        return compareTexts(a.detail, b.detail, direction);
      case 'amountUsd':
        return compareNumbers(a.amountUsd, b.amountUsd, direction);
      default:
        return 0;
    }
  });
}

export function sortBulkImportsReportRows(
  rows: readonly BulkImportReportRow[],
  sort: TableSortConfig | null,
): BulkImportReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'dateStatus':
        return (
          compareDates(
            a.importDate || a.createdAt,
            b.importDate || b.createdAt,
            direction,
          ) || compareTexts(a.status, b.status, direction)
        );
      case 'fileName':
        return (
          compareTexts(a.fileName, b.fileName, direction) ||
          compareTexts(a.notes, b.notes, direction)
        );
      case 'userSheets':
        return (
          compareTexts(a.userName, b.userName, direction) ||
          compareTexts(a.sheetsText, b.sheetsText, direction)
        );
      case 'comprasUnits':
        return (
          compareNumbers(a.comprasUnits, b.comprasUnits, direction) ||
          compareNumbers(a.comprasCostUsd, b.comprasCostUsd, direction)
        );
      case 'ventasUnits':
        return (
          compareNumbers(a.ventasUnits, b.ventasUnits, direction) ||
          compareNumbers(a.ventasRevenueUsd, b.ventasRevenueUsd, direction)
        );
      case 'resultingStockUnits':
        return (
          compareNumbers(a.resultingStockUnits, b.resultingStockUnits, direction) ||
          compareNumbers(a.resultingSkusCount, b.resultingSkusCount, direction)
        );
      case 'cashOnHandUsd':
        return (
          compareNumbers(a.cashOnHandUsd, b.cashOnHandUsd, direction) ||
          compareNumbers(a.usdtRate, b.usdtRate, direction)
        );
      default:
        return 0;
    }
  });
}

export function sortAvailableStockReportRows(
  rows: readonly AvailableStockReportRow[],
  sort: TableSortConfig | null,
): AvailableStockReportRow[] {
  if (!sort) return [...rows];
  const { key, direction } = sort;
  return sortRowsWithComparator(rows, (a, b) => {
    switch (key) {
      case 'team':
        return (
          compareTexts(a.team, b.team, direction) ||
          compareTexts(a.model, b.model, direction)
        );
      case 'modelVersion':
        return (
          compareTexts(a.model, b.model, direction) ||
          compareTexts(a.version, b.version, direction)
        );
      case 'sizeS':
        return compareNumbers(a.sizes.S, b.sizes.S, direction);
      case 'sizeM':
        return compareNumbers(a.sizes.M, b.sizes.M, direction);
      case 'sizeL':
        return compareNumbers(a.sizes.L, b.sizes.L, direction);
      case 'sizeXL':
        return compareNumbers(a.sizes.XL, b.sizes.XL, direction);
      case 'sizeXXL':
        return compareNumbers(a.sizes.XXL, b.sizes.XXL, direction);
      case 'extraSizesText':
        return compareTexts(a.extraSizesText, b.extraSizesText, direction);
      case 'totalStock':
        return compareNumbers(a.totalStock, b.totalStock, direction);
      case 'salePrice':
        return compareNumbers(a.salePrice, b.salePrice, direction);
      case 'totalFifoValue':
        return compareNumbers(a.totalFifoValue, b.totalFifoValue, direction);
      default:
        return 0;
    }
  });
}

// ---------------------------------------------------------------------------
// Exportación Excel respetando filtros multi-selección, Equipo(s) y ordenamiento
// ---------------------------------------------------------------------------

export function buildMultiReportExcelSheetData(
  reportType: ReportType,
  state: AppState,
  filters: MultiReportFilters,
  sortState: ReportSortState,
): ExcelSheetPayload {
  const today = new Date().toISOString().slice(0, 10);

  if (reportType === 'inventario') {
    const filtered = filterAvailableStockMulti(
      buildAvailableStockReportRows(state),
      filters,
    );
    const sortedRows = sortAvailableStockReportRows(
      filtered.rows,
      sortState.inventario,
    );
    return buildAvailableStockExcelPayload(
      sortedRows,
      state.exchangeRates?.usdt ?? 0,
      today,
    );
  }

  if (reportType === 'ventas') {
    const filtered = filterSalesMulti(buildSalesReportRows(state), filters);
    const rows = sortSalesReportRows(filtered.rows, sortState.ventas);
    const { totals } = filtered;
    const headers = [
      'Factura',
      'Fecha',
      'Cliente',
      'Ciudad / Ubicación',
      'Teléfono',
      'Equipo',
      'Modelo',
      'Versión',
      'Talla',
      'Cantidad',
      'Precio Unit. (USDT)',
      'Total (USDT)',
      'Vendedor',
      'Condición Pago',
      'Estatus',
      'Método Pago',
    ];
    return {
      sheetName: 'Reporte Ventas',
      fileName: `X4SPORT_Reporte_Ventas_${today}.xlsx`,
      headers,
      rows: rows.map((r) => [
        r.invoiceNumber,
        r.date,
        r.customerName,
        r.customerCity,
        r.customerPhone,
        r.team,
        r.modelLabel,
        r.version,
        r.size,
        r.quantity,
        r.unitPrice,
        r.subtotal,
        r.seller,
        r.paymentCondition,
        r.paymentStatus,
        r.paymentMethod,
      ]),
      totalsRow: [
        'TOTALES',
        `${totals.filteredCount} registros`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        totals.totalUnits,
        '',
        totals.totalUsd,
        '',
        '',
        '',
        '',
      ],
    };
  }

  if (reportType === 'compras') {
    const filtered = filterPurchasesMulti(
      buildPurchasesReportRows(state),
      filters,
    );
    const rows = sortPurchasesReportRows(filtered.rows, sortState.compras);
    const { totals } = filtered;
    return {
      sheetName: 'Reporte Compras',
      fileName: `X4SPORT_Reporte_Compras_${today}.xlsx`,
      headers: [
        'Lote / Referencia',
        'Fecha',
        'Tipo Importación',
        'Estatus',
        'Proveedor',
        'Equipo',
        'Modelo',
        'Versión',
        'Talla',
        'Cantidad',
        'Costo Fábrica (USDT)',
        'Flete Prorr. (USDT)',
        'Costo Landed Unit. (USDT)',
        'Total Landed (USDT)',
        'Tasa USDT',
      ],
      rows: rows.map((r) => [
        r.referenceName,
        r.date,
        r.shippingType,
        r.status,
        r.supplier,
        r.team,
        r.model,
        r.version,
        r.size,
        r.quantity,
        r.factoryUnitCost,
        r.proratedFreightPerUnit,
        r.landedUnitCost,
        r.lineLandedTotal,
        r.usdtRate,
      ]),
      totalsRow: [
        'TOTALES',
        `${totals.filteredCount} registros`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        totals.totalUnits,
        '',
        '',
        '',
        totals.totalUsd,
        '',
      ],
    };
  }

  if (reportType === 'clientes') {
    const filtered = filterCustomersMulti(state, filters);
    const rows = sortCustomersReportRows(filtered.rows, sortState.clientes);
    const { totals } = filtered;
    const sumPurchases = rows.reduce((s, r) => s + r.purchasesCount, 0);
    const sumCash = round2(rows.reduce((s, r) => s + r.cashSpentUsd, 0));
    const sumCredit = round2(rows.reduce((s, r) => s + r.creditSpentUsd, 0));
    const sumCxc = round2(rows.reduce((s, r) => s + r.pendingCxcUsd, 0));
    return {
      sheetName: 'Reporte Clientes',
      fileName: `X4SPORT_Reporte_Clientes_${today}.xlsx`,
      headers: [
        'Cliente',
        'Ciudad / Ubicación',
        'Teléfono',
        'Red Social',
        'Compras (#)',
        'Unidades',
        'Contado (USDT)',
        'Crédito (USDT)',
        'Total Comprado (USDT)',
        'Saldo CxC Pendiente (USDT)',
        'Última Compra',
        'Vendedores',
      ],
      rows: rows.map((r) => [
        r.customerName,
        r.city,
        r.phone,
        r.social,
        r.purchasesCount,
        r.unitsBought,
        r.cashSpentUsd,
        r.creditSpentUsd,
        r.totalSpentUsd,
        r.pendingCxcUsd,
        r.lastPurchaseDate,
        r.sellersSummary,
      ]),
      totalsRow: [
        'TOTALES',
        `${totals.filteredCount} clientes`,
        '',
        '',
        sumPurchases,
        totals.totalUnits,
        sumCash,
        sumCredit,
        totals.totalUsd,
        sumCxc,
        '',
        '',
      ],
    };
  }

  if (reportType === 'devoluciones') {
    const filtered = filterReturnsMulti(buildReturnsReportRows(state), filters);
    const rows = sortReturnsReportRows(filtered.rows, sortState.devoluciones);
    const { totals } = filtered;
    const sumReturnedUsd = round2(
      rows.reduce((s, r) => s + r.returnedTotal, 0),
    );
    return {
      sheetName: 'Devoluciones y Cambios',
      fileName: `X4SPORT_Reporte_Devoluciones_${today}.xlsx`,
      headers: [
        'Fecha',
        'Tipo',
        'Factura Ref.',
        'Cliente',
        'Ciudad',
        'Prenda Devuelta',
        'Versión',
        'Talla',
        'Cant. Devuelta',
        'Valor Devuelto (USDT)',
        'Reemplazo',
        'Diferencia Neta (USDT)',
        'Método Pago',
        'Motivo',
      ],
      rows: rows.map((r) => [
        r.date,
        r.type,
        r.invoiceNumber,
        r.customerName,
        r.customerCity,
        r.returnedModelLabel,
        r.returnedVersion,
        r.returnedSize,
        r.returnedQuantity,
        r.returnedTotal,
        r.replacementModelLabel
          ? `${r.replacementQuantity}x ${r.replacementModelLabel} (${r.replacementSize})`
          : 'Reembolso',
        r.differenceUsd,
        r.paymentMethod,
        r.reason,
      ]),
      totalsRow: [
        'TOTALES',
        `${totals.filteredCount} operaciones`,
        '',
        '',
        '',
        '',
        '',
        '',
        totals.totalUnits,
        sumReturnedUsd,
        '',
        totals.totalUsd,
        '',
        '',
      ],
    };
  }

  if (reportType === 'ajustes') {
    const filtered = filterAdjustmentsMulti(
      buildAdjustmentsReportRows(state),
      filters,
    );
    const rows = sortAdjustmentsReportRows(filtered.rows, sortState.ajustes);
    const { totals } = filtered;
    return {
      sheetName: 'Ajustes de Inventario',
      fileName: `X4SPORT_Reporte_Ajustes_${today}.xlsx`,
      headers: [
        'Fecha',
        'Tipo Ajuste',
        'Modelo',
        'Versión',
        'Talla',
        'Destino (Descruce)',
        'Stock Previo',
        'Nuevo Stock',
        'Variación (uds)',
        'Costo Merma FIFO (USDT)',
        'Motivo',
        'Responsable',
      ],
      rows: rows.map((r) => [
        r.date,
        r.adjustmentType,
        r.modelLabel,
        r.version,
        r.size,
        r.targetModelLabel
          ? `${r.targetModelLabel} (${r.targetVersion || r.version} · ${r.targetSize})`
          : 'N/A',
        r.previousStock,
        r.newStock,
        r.delta,
        r.fifoLossCost,
        r.reason,
        r.userName,
      ]),
      totalsRow: [
        'TOTALES',
        `${totals.filteredCount} ajustes`,
        '',
        '',
        '',
        '',
        '',
        '',
        totals.totalUnits,
        totals.totalUsd,
        '',
        '',
      ],
    };
  }

  if (reportType === 'movimientos') {
    const filtered = filterStockMovementsMulti(
      buildStockMovementsReportRows(state),
      filters,
    );
    const rows = sortStockMovementsReportRows(
      filtered.rows,
      sortState.movimientos,
    );
    const { totals } = filtered;
    const netUnits = rows.reduce((s, r) => s + r.signedUnits, 0);
    return {
      sheetName: 'Salidas y Entradas',
      fileName: `X4SPORT_Reporte_Salidas_Entradas_${today}.xlsx`,
      headers: [
        'Fecha',
        'Dirección',
        'Origen',
        'Referencia',
        'Modelo',
        'Versión',
        'Talla',
        'Variación (+/-)',
        'Unidades Movidas',
        'Valor (USDT)',
        'Cliente / Proveedor',
        'Ciudad',
        'Vendedor',
        'Condición Pago',
        'Importación',
        'Detalle',
      ],
      rows: rows.map((r) => [
        r.date,
        r.direction,
        r.sourceType,
        r.reference,
        r.modelLabel,
        r.version,
        r.size,
        r.signedUnits,
        r.absUnits,
        r.amountUsd,
        r.counterparty,
        r.city,
        r.seller || 'N/A',
        r.paymentCondition || 'N/A',
        r.shippingType || 'N/A',
        r.detail,
      ]),
      totalsRow: [
        'TOTALES',
        `${totals.filteredCount} movimientos`,
        '',
        '',
        '',
        '',
        '',
        netUnits,
        totals.totalUnits,
        totals.totalUsd,
        '',
        '',
        '',
        '',
        '',
        '',
      ],
    };
  }

  // cargas
  const filtered = filterBulkImportsMulti(
    buildBulkImportsReportRows(state),
    filters,
  );
  const rows = sortBulkImportsReportRows(filtered.rows, sortState.cargas);
  const { totals } = filtered;
  const sumComprasUnits = rows.reduce((s, r) => s + r.comprasUnits, 0);
  const sumComprasUsd = round2(rows.reduce((s, r) => s + r.comprasCostUsd, 0));
  const sumVentasUnits = rows.reduce((s, r) => s + r.ventasUnits, 0);
  const sumVentasUsd = round2(rows.reduce((s, r) => s + r.ventasRevenueUsd, 0));

  return {
    sheetName: 'Cargas Masivas',
    fileName: `X4SPORT_Reporte_Cargas_Masivas_${today}.xlsx`,
    headers: [
      'Fecha Carga',
      'Archivo (.xlsx)',
      'Usuario',
      'Estado',
      'Hojas Detectadas',
      'Filas Compras',
      'Uds Compras',
      'Costo Compras (USDT)',
      'Filas Ventas',
      'Uds Ventas',
      'Ingresos Ventas (USDT)',
      'SKUs Resultantes',
      'Stock Final (uds)',
      'Caja (USDT)',
      'Tasa USDT',
      'Notas',
    ],
    rows: rows.map((r) => [
      r.importDate,
      r.fileName,
      r.userName,
      r.status,
      r.sheetsText,
      r.comprasRows,
      r.comprasUnits,
      r.comprasCostUsd,
      r.ventasRows,
      r.ventasUnits,
      r.ventasRevenueUsd,
      r.resultingSkusCount,
      r.resultingStockUnits,
      r.cashOnHandUsd,
      r.usdtRate,
      r.notes,
    ]),
    totalsRow: [
      'TOTALES',
      `${totals.filteredCount} cargas`,
      '',
      '',
      '',
      '',
      sumComprasUnits,
      sumComprasUsd,
      '',
      sumVentasUnits,
      sumVentasUsd,
      '',
      '',
      '',
      '',
      `Volumen Total: $${totals.totalUsd.toFixed(2)} USDT (${totals.totalUnits} uds)`,
    ],
  };
}
