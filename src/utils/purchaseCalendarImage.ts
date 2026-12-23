import {
  formatSpanishMonthYear,
  formatSpanishShortDate,
  getSalesHeatStyle,
  SALES_HEATMAP_PALETTE,
  type ArrivalStatus,
  type CalendarDayCell,
  type MonthSalesRange,
  type ResolvedPurchaseArrival,
  type SalesHeatStyle,
  type ShippingCategory,
} from './purchaseCalendar';

export type CalendarExportFilter = 'all' | 'arrivals' | 'sales';
export type CalendarThemeMode = 'light' | 'dark';
export type ExportArrivalCategory =
  | 'delayed'
  | 'today'
  | 'air'
  | 'sea'
  | 'received';

export interface CalendarExportKpis {
  arrivalsLabel: string;
  arrivalsSub: string;
  salesLabel: string;
  salesSub: string;
  alertTitle: string;
  alertLabel: string;
  alertSub: string;
}

export interface CalendarExportArrivalPill {
  text: string;
  totalUnits: number;
  category: ExportArrivalCategory;
  batchesCount: number;
}

export interface CalendarExportSalesPill {
  text: string;
  unitsSold: number;
  style: SalesHeatStyle;
  index: number;
}

export interface CalendarExportCell {
  dateKey: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  arrivalPill: CalendarExportArrivalPill | null;
  salesPill: CalendarExportSalesPill | null;
}

export interface CalendarExportBestDay {
  dateKey: string;
  dayLabel: string;
  unitsSold: number;
  revenueUsd: number;
  tieCount: number;
}

export interface CalendarExportSalesRange {
  min: number;
  max: number;
  label: string;
}

export interface CalendarExportModel {
  fileName: string;
  title: string;
  monthLabel: string;
  filter: CalendarExportFilter;
  filterLabel: string | null;
  generatedAtLabel: string;
  kpis: CalendarExportKpis;
  alertSummary: string | null;
  bestDay: CalendarExportBestDay | null;
  monthUnitsSold: number;
  monthRevenueUsd: number;
  monthArrivalsCount: number;
  monthArrivalsUnits: number;
  monthArrivalLines: readonly string[];
  remainingArrivalsCount: number;
  salesRange: CalendarExportSalesRange | null;
  cells: readonly CalendarExportCell[];
}

export interface BuildCalendarExportModelInput {
  year: number;
  /** 1-indexed month (1 = Enero .. 12 = Diciembre) */
  month: number;
  title?: string;
  monthLabel?: string;
  filter: CalendarExportFilter;
  todayKey: string;
  cells: readonly CalendarDayCell[];
  kpis: CalendarExportKpis;
  alertSummary?: string | null;
  now?: Date;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function truncateCodePoints(text: string, maxChars: number): string {
  const chars = Array.from(text.trim());
  if (chars.length <= maxChars) return chars.join('');
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

function mapArrivalCategory(
  status: ArrivalStatus,
  shippingCategory: ShippingCategory | null,
): ExportArrivalCategory {
  switch (status) {
    case 'delayed':
      return 'delayed';
    case 'arriving_today':
      return 'today';
    case 'received':
      return 'received';
    case 'in_transit':
      return shippingCategory === 'air' ? 'air' : 'sea';
    case 'missing_date':
    default:
      return 'sea';
  }
}

function getArrivalStatusShortLabel(status: ArrivalStatus): string {
  switch (status) {
    case 'delayed':
      return 'Atrasada';
    case 'arriving_today':
      return 'Hoy';
    case 'received':
      return 'Recibida';
    case 'in_transit':
      return 'Tránsito';
    case 'missing_date':
    default:
      return 'Sin fecha';
  }
}

/**
 * Formats a Date in `America/Caracas` (`UTC-4`) using ASCII digits and spaces only
 * (zero `\u202f` / `\u00a0` narrow/non-breaking spaces):
 * `"Generado: DD/MM/YYYY HH:MM a. m."` or `"Generado: DD/MM/YYYY HH:MM p. m."`.
 */
export function formatCaracasTimestamp(date: Date): string {
  const safeDate =
    date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const parts = formatter.formatToParts(safeDate);
    const map: Record<string, string> = {};
    for (const part of parts) {
      map[part.type] = part.value;
    }
    if (map.day && map.month && map.year && map.hour && map.minute && map.dayPeriod) {
      const period = map.dayPeriod.toUpperCase().startsWith('P')
        ? 'p. m.'
        : 'a. m.';
      const hourNum = Number(map.hour);
      const hourStr = String(hourNum === 0 ? 12 : hourNum).padStart(2, '0');
      const minuteStr = String(map.minute).padStart(2, '0');
      return `Generado: ${map.day.padStart(2, '0')}/${map.month.padStart(2, '0')}/${map.year} ${hourStr}:${minuteStr} ${period}`;
    }
  } catch {
    // Fallback below if Intl timeZone support fails
  }

  // Manual UTC-4 fallback (Venezuela has no DST)
  const utcMs = safeDate.getTime() + safeDate.getTimezoneOffset() * 60_000;
  const caracas = new Date(utcMs - 4 * 3_600_000);
  const dd = String(caracas.getDate()).padStart(2, '0');
  const mm = String(caracas.getMonth() + 1).padStart(2, '0');
  const yyyy = String(caracas.getFullYear());
  const h24 = caracas.getHours();
  const period = h24 >= 12 ? 'p. m.' : 'a. m.';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hh = String(h12).padStart(2, '0');
  const min = String(caracas.getMinutes()).padStart(2, '0');
  return `Generado: ${dd}/${mm}/${yyyy} ${hh}:${min} ${period}`;
}

/**
 * Pure, immutable export model builder for the monthly calendar JPG.
 * Contains zero DOM/window/canvas references so it runs cleanly in Node unit tests.
 */
export function buildCalendarExportModel(
  input: BuildCalendarExportModelInput,
): CalendarExportModel {
  const safeYear = Math.floor(input.year);
  const safeMonth = Math.max(1, Math.min(12, Math.floor(input.month)));
  const monthStr = String(safeMonth).padStart(2, '0');
  const filterSuffix =
    input.filter === 'arrivals'
      ? '-llegadas'
      : input.filter === 'sales'
        ? '-ventas'
        : '';
  const fileName = `calendario-x4sport-${safeYear}-${monthStr}${filterSuffix}.jpg`;

  const filterLabel =
    input.filter === 'arrivals'
      ? 'Solo llegadas'
      : input.filter === 'sales'
        ? 'Solo ventas'
        : null;

  const title = input.title?.trim() || 'Calendario de Llegadas y Ventas';
  const monthLabel =
    input.monthLabel?.trim() || formatSpanishMonthYear(safeYear, safeMonth);
  const generatedAtLabel = formatCaracasTimestamp(input.now ?? new Date());

  // Compute monthly stats strictly on isCurrentMonth === true cells
  let minUnits = Number.POSITIVE_INFINITY;
  let maxUnits = Number.NEGATIVE_INFINITY;
  let monthUnitsSold = 0;
  let monthRevenueUsd = 0;
  let monthArrivalsCount = 0;
  let monthArrivalsUnits = 0;

  const currentMonthArrivals: ResolvedPurchaseArrival[] = [];
  const currentMonthSaleDays: Array<{
    dateKey: string;
    unitsSold: number;
    revenueUsd: number;
  }> = [];

  for (const cell of input.cells) {
    if (!cell || !cell.isCurrentMonth) continue;
    const units = cell.sales?.unitsSold ?? 0;
    const revenue = cell.sales?.revenueUsd ?? 0;

    if (Number.isFinite(units) && units > 0) {
      if (units < minUnits) minUnits = units;
      if (units > maxUnits) maxUnits = units;
      monthUnitsSold += units;
      currentMonthSaleDays.push({
        dateKey: cell.dateKey,
        unitsSold: units,
        revenueUsd: Number.isFinite(revenue) ? roundMoney(revenue) : 0,
      });
    }
    if (Number.isFinite(revenue) && revenue > 0) {
      monthRevenueUsd = roundMoney(monthRevenueUsd + revenue);
    }

    if (Array.isArray(cell.arrivals) && cell.arrivals.length > 0) {
      monthArrivalsCount += cell.arrivals.length;
      for (const arrival of cell.arrivals) {
        monthArrivalsUnits += Number.isFinite(arrival.totalUnits)
          ? Math.max(0, arrival.totalUnits)
          : 0;
        currentMonthArrivals.push(arrival);
      }
    }
  }

  const rawSalesRange: MonthSalesRange | null =
    Number.isFinite(minUnits) && Number.isFinite(maxUnits)
      ? { minUnitsSold: minUnits, maxUnitsSold: maxUnits }
      : null;

  const salesRange: CalendarExportSalesRange | null =
    input.filter === 'arrivals' || !rawSalesRange
      ? null
      : rawSalesRange.minUnitsSold === rawSalesRange.maxUnitsSold
        ? {
            min: rawSalesRange.minUnitsSold,
            max: rawSalesRange.maxUnitsSold,
            label: `Ventas: ${rawSalesRange.minUnitsSold} ${
              rawSalesRange.minUnitsSold === 1 ? 'ud' : 'uds'
            } (único nivel)`,
          }
        : {
            min: rawSalesRange.minUnitsSold,
            max: rawSalesRange.maxUnitsSold,
            label: `Ventas: ${rawSalesRange.minUnitsSold} → ${rawSalesRange.maxUnitsSold} uds`,
          };

  // Best day with deterministic tie-breaker: unitsSold desc -> revenueUsd desc -> dateKey desc
  let bestDay: CalendarExportBestDay | null = null;
  if (input.filter !== 'arrivals' && currentMonthSaleDays.length > 0) {
    const sorted = [...currentMonthSaleDays].sort((a, b) => {
      if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
      if (b.revenueUsd !== a.revenueUsd) return b.revenueUsd - a.revenueUsd;
      return b.dateKey.localeCompare(a.dateKey);
    });
    const winner = sorted[0];
    const tieCount =
      sorted.filter((d) => d.unitsSold === winner.unitsSold).length - 1;
    bestDay = {
      dateKey: winner.dateKey,
      dayLabel: formatSpanishShortDate(winner.dateKey),
      unitsSold: winner.unitsSold,
      revenueUsd: winner.revenueUsd,
      tieCount: Math.max(0, tieCount),
    };
  }

  // Month arrival lines (up to 4 compact lines)
  let monthArrivalLines: string[] = [];
  let remainingArrivalsCount = 0;
  if (input.filter !== 'sales' && currentMonthArrivals.length > 0) {
    const sortedArrivals = [...currentMonthArrivals].sort((a, b) => {
      const ka = a.arrivalDateKey ?? '9999-12-31';
      const kb = b.arrivalDateKey ?? '9999-12-31';
      if (ka !== kb) return ka.localeCompare(kb);
      return a.referenceName.localeCompare(b.referenceName);
    });
    const maxLines = 4;
    monthArrivalLines = sortedArrivals.slice(0, maxLines).map((arrival) => {
      const dateStr = arrival.arrivalDateKey
        ? formatSpanishShortDate(arrival.arrivalDateKey)
        : 's/f';
      const statusStr = getArrivalStatusShortLabel(arrival.status);
      const nameStr = truncateCodePoints(arrival.referenceName || 'Lote', 34);
      return `${dateStr} · +${arrival.totalUnits} uds · ${statusStr} · ${nameStr}`;
    });
    remainingArrivalsCount = Math.max(0, sortedArrivals.length - maxLines);
  }

  const alertSummary =
    input.filter === 'sales'
      ? null
      : input.alertSummary && input.alertSummary.trim()
        ? input.alertSummary.trim()
        : null;

  // Map 35 or 42 cells immutably
  const exportCells: CalendarExportCell[] = input.cells.map((cell) => {
    const arrivalPill: CalendarExportArrivalPill | null =
      input.filter === 'sales' || !cell.arrivals || cell.arrivals.length === 0
        ? null
        : {
            text: `+${cell.totalArrivalUnits}`,
            totalUnits: cell.totalArrivalUnits,
            category: mapArrivalCategory(
              cell.priorityStatus ?? cell.arrivals[0].status,
              cell.priorityShippingCategory ??
                cell.arrivals[0].shippingCategory,
            ),
            batchesCount: cell.arrivals.length,
          };

    const unitsSold = cell.sales?.unitsSold ?? 0;
    const heat =
      input.filter === 'arrivals' || unitsSold <= 0
        ? null
        : getSalesHeatStyle(unitsSold, rawSalesRange);

    const salesPill: CalendarExportSalesPill | null =
      heat && unitsSold > 0
        ? {
            text: `${unitsSold} ${unitsSold === 1 ? 'ud' : 'uds'}`,
            unitsSold,
            style: { bg: heat.bg, text: heat.text, border: heat.border },
            index: heat.index,
          }
        : null;

    return {
      dateKey: cell.dateKey,
      dayNumber: cell.dayOfMonth,
      isCurrentMonth: cell.isCurrentMonth,
      isToday: cell.isToday,
      arrivalPill,
      salesPill,
    };
  });

  return {
    fileName,
    title,
    monthLabel,
    filter: input.filter,
    filterLabel,
    generatedAtLabel,
    kpis: { ...input.kpis },
    alertSummary,
    bestDay,
    monthUnitsSold,
    monthRevenueUsd,
    monthArrivalsCount,
    monthArrivalsUnits,
    monthArrivalLines,
    remainingArrivalsCount,
    salesRange,
    cells: exportCells,
  };
}

interface CanvasThemePalette {
  bg: string;
  card: string;
  cardBorder: string;
  subCard: string;
  subCardBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  cellBg: string;
  cellBorder: string;
  cellOutsideBg: string;
  todayRing: string;
  todayText: string;
  alertBg: string;
  alertBorder: string;
  alertText: string;
  brandBg: string;
  brandText: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  arrivals: Record<
    ExportArrivalCategory,
    { bg: string; border: string; text: string; dot: string }
  >;
}

const DARK_THEME: CanvasThemePalette = {
  bg: '#060b16',
  card: '#0d1526',
  cardBorder: '#1e293b',
  subCard: '#080e1c',
  subCardBorder: '#1e293b',
  textPrimary: '#f8fafc',
  textSecondary: '#cbd5e1',
  textMuted: '#94a3b8',
  cellBg: '#080e1c',
  cellBorder: '#1e293b',
  cellOutsideBg: '#070c17',
  todayRing: '#3b82f6',
  todayText: '#60a5fa',
  alertBg: '#2b1218',
  alertBorder: '#991b1b',
  alertText: '#fecaca',
  brandBg: '#1d4ed8',
  brandText: '#ffffff',
  pillBg: '#1e293b',
  pillBorder: '#334155',
  pillText: '#e2e8f0',
  arrivals: {
    delayed: { bg: '#3b1219', border: '#dc2626', text: '#fca5a5', dot: '#ef4444' },
    today: { bg: '#36220a', border: '#d97706', text: '#fcd34d', dot: '#f59e0b' },
    air: { bg: '#0c273b', border: '#0284c7', text: '#7dd3fc', dot: '#38bdf8' },
    sea: { bg: '#1e1b4b', border: '#6366f1', text: '#c7d2fe', dot: '#818cf8' },
    received: { bg: '#082f22', border: '#059669', text: '#6ee7b7', dot: '#10b981' },
  },
};

const LIGHT_THEME: CanvasThemePalette = {
  bg: '#f1f5f9',
  card: '#ffffff',
  cardBorder: '#e2e8f0',
  subCard: '#f8fafc',
  subCardBorder: '#cbd5e1',
  textPrimary: '#0f172a',
  textSecondary: '#334155',
  textMuted: '#64748b',
  cellBg: '#ffffff',
  cellBorder: '#e2e8f0',
  cellOutsideBg: '#f8fafc',
  todayRing: '#2563eb',
  todayText: '#1d4ed8',
  alertBg: '#fef2f2',
  alertBorder: '#fca5a5',
  alertText: '#991b1b',
  brandBg: '#2563eb',
  brandText: '#ffffff',
  pillBg: '#e2e8f0',
  pillBorder: '#cbd5e1',
  pillText: '#1e293b',
  arrivals: {
    delayed: { bg: '#fee2e2', border: '#ef4444', text: '#991b1b', dot: '#dc2626' },
    today: { bg: '#fef3c7', border: '#f59e0b', text: '#92400e', dot: '#d97706' },
    air: { bg: '#e0f2fe', border: '#0ea5e9', text: '#075985', dot: '#0284c7' },
    sea: { bg: '#e0e7ff', border: '#6366f1', text: '#3730a3', dot: '#4f46e5' },
    received: { bg: '#d1fae5', border: '#10b981', text: '#065f46', dot: '#059669' },
  },
};

function parseRgbaLuminance(bgColor: string): number | null {
  const match =
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(
      bgColor,
    );
  if (!match) return null;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const alpha = match[4] !== undefined ? Number(match[4]) : 1;
  if (!Number.isFinite(alpha) || alpha < 0.5) return null;
  const toLin = (c: number) => {
    const n = Math.max(0, Math.min(255, c)) / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

/**
 * Detects whether the active calendar renders in dark or light mode.
 * Checks explicit ERP signals (`.dark` / `data-theme`) first, then walks up `parentElement`
 * ignoring transparent computed backgrounds (`alpha < 0.5`).
 */
export function detectCalendarTheme(el: HTMLElement | null): CalendarThemeMode {
  if (typeof document === 'undefined') return 'light';

  if (
    el?.closest('.dark') ||
    el?.closest('[data-theme="dark"]') ||
    document.documentElement.classList.contains('dark') ||
    document.documentElement.getAttribute('data-theme') === 'dark' ||
    document.body.classList.contains('dark') ||
    document.body.getAttribute('data-theme') === 'dark'
  ) {
    return 'dark';
  }

  if (
    document.documentElement.getAttribute('data-theme') === 'light' ||
    el?.closest('[data-theme="light"]')
  ) {
    return 'light';
  }

  let cursor: HTMLElement | null = el;
  while (cursor && typeof window !== 'undefined') {
    const bg = window.getComputedStyle(cursor).backgroundColor;
    const lum = parseRgbaLuminance(bg);
    if (lum !== null) {
      return lum < 0.45 ? 'dark' : 'light';
    }
    cursor = cursor.parentElement;
  }

  return 'light';
}

const FONT_STACK = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (maxWidth <= 0) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  let best = '…';
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${chars.slice(0, mid).join('')}…`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = /data:(.*?);base64/.exec(parts[0]);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function triggerAnchorDownload(href: string, fileName: string, revoke: boolean): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    anchor.remove();
    if (revoke) {
      URL.revokeObjectURL(href);
    }
  }, 1500);
}

/**
 * Renders the calendar export model into a crisp 2x native HTML5 Canvas (`960px` logical -> `1920px` real)
 * and safely triggers a `.jpg` download compatible with Android Chrome & standalone bundles.
 */
export async function downloadPurchaseCalendarJpg(
  model: CalendarExportModel,
  themeMode: CalendarThemeMode,
): Promise<void> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas export requires a browser environment.');
  }

  // Wait up to 150ms for loaded fonts without risking hanging offline
  if (document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready.catch(() => undefined),
      new Promise<void>((resolve) => {
        setTimeout(resolve, 150);
      }),
    ]);
  }

  const palette = themeMode === 'dark' ? DARK_THEME : LIGHT_THEME;
  const logicalWidth = 960;
  const scale = 2;
  const outerPad = 24;
  const cardPad = 24;
  const contentX = outerPad + cardPad;
  const contentW = logicalWidth - (outerPad + cardPad) * 2;
  const weeksCount = Math.max(5, Math.ceil(model.cells.length / 7));

  // Calculate exact logical height BEFORE allocating canvas
  const headerH = 82;
  const kpiH = 84;
  const kpiGap = 16;
  const alertH = model.alertSummary ? 46 : 0;
  const alertGap = model.alertSummary ? 14 : 0;
  const weekdayH = 30;
  const cellH = 86;
  const gridGap = 8;
  const gridH = weeksCount * cellH + (weeksCount - 1) * gridGap;
  const legendH = 44;

  const hasSalesFooter = model.filter !== 'arrivals' && model.monthUnitsSold > 0;
  const hasArrivalsFooter =
    model.filter !== 'sales' && model.monthArrivalLines.length > 0;
  let footerContentH = 0;
  if (hasSalesFooter) footerContentH += 26;
  if (hasArrivalsFooter) {
    footerContentH += model.monthArrivalLines.length * 22;
    if (model.remainingArrivalsCount > 0) footerContentH += 20;
    if (hasSalesFooter) footerContentH += 10;
  }
  const hasFooter = footerContentH > 0;
  const footerBoxH = hasFooter ? footerContentH + 24 : 0;
  const footerGap = hasFooter ? 16 : 0;

  const cardHeight =
    cardPad +
    headerH +
    16 +
    kpiH +
    kpiGap +
    alertH +
    alertGap +
    weekdayH +
    gridH +
    14 +
    legendH +
    footerGap +
    footerBoxH +
    cardPad;
  const logicalHeight = outerPad * 2 + cardHeight;

  const canvas = document.createElement('canvas');
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('Could not initialize 2D canvas context.');
  }

  try {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // Mandatory opaque JPEG background fill
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, logicalWidth, logicalHeight);

    // Main Card
    drawRoundedRect(ctx, outerPad, outerPad, logicalWidth - outerPad * 2, cardHeight, 18);
    ctx.fillStyle = palette.card;
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = palette.cardBorder;
    ctx.stroke();

    let cursorY = outerPad + cardPad;

    // Header: Brand Badge + Title + Month/Filter Pills + Timestamp
    drawRoundedRect(ctx, contentX, cursorY, 108, 24, 6);
    ctx.fillStyle = palette.brandBg;
    ctx.fill();
    ctx.font = `700 11px ${FONT_STACK}`;
    ctx.fillStyle = palette.brandText;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText('X4SPORT ERP', contentX + 54, cursorY + 12.5);

    // Right side pills
    let rightEdge = contentX + contentW;
    ctx.textAlign = 'left';
    if (model.filterLabel) {
      ctx.font = `700 12px ${FONT_STACK}`;
      const fW = ctx.measureText(model.filterLabel).width + 22;
      drawRoundedRect(ctx, rightEdge - fW, cursorY, fW, 28, 7);
      ctx.fillStyle = palette.pillBg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.pillBorder;
      ctx.stroke();
      ctx.fillStyle = palette.pillText;
      ctx.textAlign = 'center';
      ctx.fillText(model.filterLabel, rightEdge - fW / 2, cursorY + 14.5);
      rightEdge -= fW + 8;
    }

    ctx.font = `700 13px ${FONT_STACK}`;
    const mW = ctx.measureText(model.monthLabel).width + 26;
    drawRoundedRect(ctx, rightEdge - mW, cursorY, mW, 28, 7);
    ctx.fillStyle = palette.todayRing;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(model.monthLabel, rightEdge - mW / 2, cursorY + 14.5);

    // Title
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 24px ${FONT_STACK}`;
    ctx.fillStyle = palette.textPrimary;
    ctx.fillText(
      truncateCanvasText(ctx, model.title, contentW - 260),
      contentX,
      cursorY + 32,
    );

    // Timestamp
    ctx.font = `500 12px ${FONT_STACK}`;
    ctx.fillStyle = palette.textMuted;
    ctx.fillText(model.generatedAtLabel, contentX, cursorY + 62);

    cursorY += headerH + 16;

    // 3 KPIs row
    const kpiBoxW = (contentW - 24) / 3;
    const kpiEntries = [
      {
        title: 'Llegadas del mes',
        value: model.kpis.arrivalsLabel,
        sub: model.kpis.arrivalsSub,
      },
      {
        title: 'Unidades vendidas',
        value: model.kpis.salesLabel,
        sub: model.kpis.salesSub,
      },
      {
        title: model.kpis.alertTitle,
        value: model.kpis.alertLabel,
        sub: model.kpis.alertSub,
      },
    ];

    kpiEntries.forEach((kpi, idx) => {
      const x = contentX + idx * (kpiBoxW + 12);
      drawRoundedRect(ctx, x, cursorY, kpiBoxW, kpiH, 10);
      ctx.fillStyle = palette.subCard;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.subCardBorder;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `600 12px ${FONT_STACK}`;
      ctx.fillStyle = palette.textMuted;
      ctx.fillText(truncateCanvasText(ctx, kpi.title, kpiBoxW - 28), x + 14, cursorY + 13);

      ctx.font = `700 20px ${FONT_STACK}`;
      ctx.fillStyle = palette.textPrimary;
      ctx.fillText(truncateCanvasText(ctx, kpi.value, kpiBoxW - 28), x + 14, cursorY + 32);

      ctx.font = `500 12px ${FONT_STACK}`;
      ctx.fillStyle = palette.textSecondary;
      ctx.fillText(truncateCanvasText(ctx, kpi.sub, kpiBoxW - 28), x + 14, cursorY + 59);
    });

    cursorY += kpiH + kpiGap;

    // Optional Alert Banner
    if (model.alertSummary) {
      drawRoundedRect(ctx, contentX, cursorY, contentW, alertH, 9);
      ctx.fillStyle = palette.alertBg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.alertBorder;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `600 12px ${FONT_STACK}`;
      ctx.fillStyle = palette.alertText;
      ctx.fillText(
        truncateCanvasText(ctx, model.alertSummary, contentW - 28),
        contentX + 14,
        cursorY + alertH / 2,
      );
      cursorY += alertH + alertGap;
    }

    // Weekday Headers
    const weekdays = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
    const cellW = (contentW - 6 * gridGap) / 7;
    ctx.font = `700 12px ${FONT_STACK}`;
    ctx.fillStyle = palette.textMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    weekdays.forEach((wd, col) => {
      const cx = contentX + col * (cellW + gridGap) + cellW / 2;
      ctx.fillText(wd, cx, cursorY + weekdayH / 2);
    });
    cursorY += weekdayH;

    // Calendar Grid Cells
    model.cells.forEach((cell, idx) => {
      const row = Math.floor(idx / 7);
      const col = idx % 7;
      const x = contentX + col * (cellW + gridGap);
      const y = cursorY + row * (cellH + gridGap);

      ctx.save();
      if (!cell.isCurrentMonth) {
        ctx.globalAlpha = 0.6;
      }

      drawRoundedRect(ctx, x, y, cellW, cellH, 9);
      ctx.fillStyle = cell.isCurrentMonth ? palette.cellBg : palette.cellOutsideBg;
      ctx.fill();
      ctx.lineWidth = cell.isToday ? 2 : 1;
      ctx.strokeStyle = cell.isToday ? palette.todayRing : palette.cellBorder;
      ctx.stroke();

      // Day number top-left
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `700 13px ${FONT_STACK}`;
      ctx.fillStyle = cell.isToday
        ? palette.todayText
        : cell.isCurrentMonth
          ? palette.textPrimary
          : palette.textMuted;
      ctx.fillText(String(cell.dayNumber), x + 9, y + 8);

      // Multi-batch indicator top-right
      if (cell.arrivalPill && cell.arrivalPill.batchesCount > 1) {
        ctx.textAlign = 'right';
        ctx.font = `600 11px ${FONT_STACK}`;
        ctx.fillStyle = palette.textMuted;
        ctx.fillText(`·${cell.arrivalPill.batchesCount}`, x + cellW - 8, y + 9);
      }

      // Stack pills cleanly from bottom upward
      const pillH = 22;
      const pillPadX = 6;
      const pillW = cellW - pillPadX * 2;
      let pillBottomY = y + cellH - 7;

      if (cell.salesPill) {
        const py = pillBottomY - pillH;
        drawRoundedRect(ctx, x + pillPadX, py, pillW, pillH, 5);
        ctx.fillStyle = cell.salesPill.style.bg;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = cell.salesPill.style.border;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 12px ${FONT_STACK}`;
        ctx.fillStyle = cell.salesPill.style.text;
        ctx.fillText(
          truncateCanvasText(ctx, cell.salesPill.text, pillW - 6),
          x + cellW / 2,
          py + pillH / 2 + 0.5,
        );
        pillBottomY = py - 5;
      }

      if (cell.arrivalPill) {
        const style = palette.arrivals[cell.arrivalPill.category];
        const py = pillBottomY - pillH;
        drawRoundedRect(ctx, x + pillPadX, py, pillW, pillH, 5);
        ctx.fillStyle = style.bg;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = style.border;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 12px ${FONT_STACK}`;
        ctx.fillStyle = style.text;
        ctx.fillText(
          truncateCanvasText(ctx, cell.arrivalPill.text, pillW - 6),
          x + cellW / 2,
          py + pillH / 2 + 0.5,
        );
      }

      ctx.restore();
    });

    cursorY += gridH + 14;

    // Legend Row
    let lx = contentX;
    const ly = cursorY + legendH / 2;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const legendItems: Array<{ label: string; category: ExportArrivalCategory }> = [
      { label: 'Atrasada', category: 'delayed' },
      { label: 'Hoy', category: 'today' },
      { label: 'Aéreo', category: 'air' },
      { label: 'Marítimo', category: 'sea' },
      { label: 'Recibida', category: 'received' },
    ];

    ctx.save();
    if (model.filter === 'sales') {
      ctx.globalAlpha = 0.35;
    }
    ctx.font = `600 12px ${FONT_STACK}`;
    legendItems.forEach((item) => {
      const sw = palette.arrivals[item.category];
      drawRoundedRect(ctx, lx, ly - 6, 12, 12, 3);
      ctx.fillStyle = sw.dot;
      ctx.fill();
      lx += 18;
      ctx.fillStyle = palette.textSecondary;
      ctx.fillText(item.label, lx, ly + 0.5);
      lx += ctx.measureText(item.label).width + 18;
    });
    ctx.restore();

    // Real 27-tone gradient bar
    const gradW = 96;
    const gradH = 11;
    const gradX = contentX + contentW - gradW;
    const rangeLabel =
      model.salesRange?.label ??
      (model.filter === 'arrivals'
        ? 'Ventas ocultas por filtro'
        : 'Ventas: sin datos este mes');
    ctx.font = `600 12px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.textSecondary;
    ctx.fillText(rangeLabel, gradX - 10, ly + 0.5);

    const grad = ctx.createLinearGradient(gradX, 0, gradX + gradW, 0);
    const maxIdx = SALES_HEATMAP_PALETTE.length - 1;
    SALES_HEATMAP_PALETTE.forEach((step, idx) => {
      grad.addColorStop(idx / maxIdx, step.bg);
    });
    drawRoundedRect(ctx, gradX, ly - gradH / 2, gradW, gradH, 5.5);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.subCardBorder;
    ctx.stroke();

    cursorY += legendH;

    // Compact Summary Footer
    if (hasFooter) {
      cursorY += footerGap;
      drawRoundedRect(ctx, contentX, cursorY, contentW, footerBoxH, 10);
      ctx.fillStyle = palette.subCard;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.subCardBorder;
      ctx.stroke();

      let fy = cursorY + 12;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      if (hasSalesFooter) {
        const bestText = model.bestDay
          ? ` · Mejor día: ${model.bestDay.dayLabel} (${model.bestDay.unitsSold} ${
              model.bestDay.unitsSold === 1 ? 'ud' : 'uds'
            }${model.bestDay.tieCount > 0 ? ` · +${model.bestDay.tieCount} empate` : ''})`
          : '';
        const summaryLine = `Total mes: ${model.monthUnitsSold} ${
          model.monthUnitsSold === 1 ? 'ud' : 'uds'
        } · $${model.monthRevenueUsd.toFixed(2)} USDT${bestText}`;
        ctx.font = `700 12px ${FONT_STACK}`;
        ctx.fillStyle = palette.textPrimary;
        ctx.fillText(
          truncateCanvasText(ctx, summaryLine, contentW - 28),
          contentX + 14,
          fy + 2,
        );
        fy += hasArrivalsFooter ? 30 : 26;
      }

      if (hasArrivalsFooter) {
        ctx.font = `500 12px ${FONT_STACK}`;
        ctx.fillStyle = palette.textSecondary;
        for (const line of model.monthArrivalLines) {
          ctx.fillText(
            truncateCanvasText(ctx, line, contentW - 28),
            contentX + 14,
            fy + 2,
          );
          fy += 22;
        }
        if (model.remainingArrivalsCount > 0) {
          ctx.font = `600 12px ${FONT_STACK}`;
          ctx.fillStyle = palette.textMuted;
          ctx.fillText(
            `+${model.remainingArrivalsCount} ${
              model.remainingArrivalsCount === 1 ? 'lote más' : 'lotes más'
            }`,
            contentX + 14,
            fy + 2,
          );
        }
      }
    }

    // Export as JPG (toBlob preferred, fallback to toDataURL)
    const blob = await new Promise<Blob | null>((resolve) => {
      if (typeof canvas.toBlob === 'function') {
        try {
          canvas.toBlob((res) => resolve(res), 'image/jpeg', 0.92);
        } catch {
          resolve(null);
        }
      } else {
        resolve(null);
      }
    });

    if (blob) {
      const objectUrl = URL.createObjectURL(blob);
      triggerAnchorDownload(objectUrl, model.fileName, true);
      return;
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const fallbackBlob = dataUrlToBlob(dataUrl);
    if (fallbackBlob) {
      const objectUrl = URL.createObjectURL(fallbackBlob);
      triggerAnchorDownload(objectUrl, model.fileName, true);
    } else {
      triggerAnchorDownload(dataUrl, model.fileName, false);
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
