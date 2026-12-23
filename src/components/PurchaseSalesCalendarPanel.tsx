import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Plane,
  Ship,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import type { PurchaseBatchRecord, SaleRecord } from '../types/erp';
import { formatUSD } from '../utils/finance';
import {
  aggregateDailySaleLines,
  buildMonthCalendar,
  buildSalesHeatmapGradientCss,
  formatSpanishFullDate,
  formatSpanishMonthYear,
  formatSpanishShortDate,
  getLocalTodayKey,
  getMonthSalesRange,
  getSalesHeatStyle,
  type ArrivalStatus,
  type ResolvedPurchaseArrival,
  type ShippingCategory,
} from '../utils/purchaseCalendar';
import { DaySalesDetailModal } from './DaySalesDetailModal';
import {
  buildCalendarExportModel,
  detectCalendarTheme,
  downloadPurchaseCalendarJpg,
} from '../utils/purchaseCalendarImage';

type CalendarFilterMode = 'all' | 'arrivals' | 'sales';

export interface PurchaseSalesCalendarPanelProps {
  purchases: readonly PurchaseBatchRecord[];
  sales: readonly SaleRecord[];
  todayKey?: string;
  headerAction?: ReactNode;
  className?: string;
  variant?: 'card' | 'modal';
}

const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

function parseYearMonth(dateKey: string): { year: number; month: number } {
  const [yStr, mStr] = dateKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    month >= 1 &&
    month <= 12
  ) {
    return { year, month };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function getArrivalPillClasses(
  status: ArrivalStatus,
  shippingCategory: ShippingCategory | null,
): string {
  switch (status) {
    case 'delayed':
      return 'border-red-500/40 bg-red-500/15 text-red-300';
    case 'arriving_today':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    case 'received':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'in_transit':
      if (shippingCategory === 'air') {
        return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
      }
      return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300';
    case 'missing_date':
    default:
      return 'border-slate-700 bg-slate-800/70 text-slate-300';
  }
}

function getArrivalStatusLabel(status: ArrivalStatus): string {
  switch (status) {
    case 'delayed':
      return 'Atrasada';
    case 'arriving_today':
      return 'Llega hoy';
    case 'received':
      return 'Recibida';
    case 'in_transit':
      return 'En tránsito';
    case 'missing_date':
    default:
      return 'Sin fecha';
  }
}

function getShippingIcon(shippingCategory: ShippingCategory) {
  if (shippingCategory === 'air') {
    return <Plane className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (shippingCategory === 'sea') {
    return <Ship className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

function formatDeltaLabel(arrival: ResolvedPurchaseArrival): string | null {
  if (arrival.isReceived || arrival.daysDeltaFromToday === null) return null;
  if (arrival.daysDeltaFromToday < 0) {
    const abs = Math.abs(arrival.daysDeltaFromToday);
    return `${abs} ${abs === 1 ? 'día de atraso' : 'días de atraso'}`;
  }
  if (arrival.daysDeltaFromToday === 0) return 'Entrega estimada hoy';
  return `En ${arrival.daysDeltaFromToday} ${
    arrival.daysDeltaFromToday === 1 ? 'día' : 'días'
  }`;
}

export function PurchaseSalesCalendarPanel({
  purchases,
  sales,
  todayKey,
  headerAction,
  className = '',
  variant = 'card',
}: PurchaseSalesCalendarPanelProps) {
  const effectiveTodayKey = useMemo(
    () => todayKey ?? getLocalTodayKey(),
    [todayKey],
  );
  const initialPeriod = useMemo(
    () => parseYearMonth(effectiveTodayKey),
    [effectiveTodayKey],
  );

  const [viewPeriod, setViewPeriod] = useState(initialPeriod);
  const [selectedDateKey, setSelectedDateKey] = useState(effectiveTodayKey);
  const [filterMode, setFilterMode] = useState<CalendarFilterMode>('all');
  const [detailModalDateKey, setDetailModalDateKey] = useState<string | null>(
    null,
  );
  const [pressingDateKey, setPressingDateKey] = useState<string | null>(null);
  const [gridTranslateX, setGridTranslateX] = useState(0);
  const [gridTransitionEnabled, setGridTransitionEnabled] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const panelRef = useRef<HTMLElement | null>(null);
  const exportingRef = useRef(false);
  const isMountedRef = useRef(true);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const touchStartRef = useRef<{
    x: number;
    y: number;
    dx: number;
    axisLock: 'none' | 'x' | 'y';
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const suppressClickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressFiredRef = useRef(false);
  const activePointerRef = useRef<{
    id: number;
    x: number;
    y: number;
    dateKey: string;
  } | null>(null);
  const enterRafRef = useRef<number | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    activePointerRef.current = null;
    setPressingDateKey(null);
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (longPressTimerRef.current !== null) {
        clearTimeout(longPressTimerRef.current);
      }
      if (suppressClickTimerRef.current !== null) {
        clearTimeout(suppressClickTimerRef.current);
      }
      if (feedbackTimerRef.current !== null) {
        clearTimeout(feedbackTimerRef.current);
      }
      if (enterRafRef.current !== null) {
        cancelAnimationFrame(enterRafRef.current);
      }
    };
  }, []);

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const calendarData = useMemo(
    () =>
      buildMonthCalendar({
        year: viewPeriod.year,
        month: viewPeriod.month,
        purchases,
        sales,
        todayKey: effectiveTodayKey,
      }),
    [viewPeriod.year, viewPeriod.month, purchases, sales, effectiveTodayKey],
  );

  const flatCalendarCells = useMemo(
    () => calendarData.weeks.flat(),
    [calendarData.weeks],
  );

  const monthSalesRange = useMemo(
    () => getMonthSalesRange(flatCalendarCells),
    [flatCalendarCells],
  );

  const heatmapGradientCss = useMemo(
    () => buildSalesHeatmapGradientCss(),
    [],
  );

  const dailySaleLinesMap = useMemo(
    () => aggregateDailySaleLines(sales),
    [sales],
  );

  const triggerMonthEntrance = (direction: 'next' | 'prev') => {
    if (prefersReducedMotion()) {
      setGridTransitionEnabled(false);
      setGridTranslateX(0);
      return;
    }
    if (enterRafRef.current !== null) {
      cancelAnimationFrame(enterRafRef.current);
    }
    setGridTransitionEnabled(false);
    setGridTranslateX(direction === 'next' ? 28 : -28);
    enterRafRef.current = requestAnimationFrame(() => {
      enterRafRef.current = requestAnimationFrame(() => {
        setGridTransitionEnabled(true);
        setGridTranslateX(0);
      });
    });
  };

  const jumpToMonth = (nextYear: number, nextMonth: number) => {
    setViewPeriod({ year: nextYear, month: nextMonth });
    const todayPeriod = parseYearMonth(effectiveTodayKey);
    if (todayPeriod.year === nextYear && todayPeriod.month === nextMonth) {
      setSelectedDateKey(effectiveTodayKey);
      return;
    }

    const preview = buildMonthCalendar({
      year: nextYear,
      month: nextMonth,
      purchases,
      sales,
      todayKey: effectiveTodayKey,
    });
    const firstActive = preview.weeks
      .flat()
      .find(
        (cell) =>
          cell.isCurrentMonth &&
          (cell.arrivals.length > 0 || (cell.sales?.unitsSold ?? 0) > 0),
      );
    if (firstActive) {
      setSelectedDateKey(firstActive.dateKey);
      return;
    }
    setSelectedDateKey(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01`);
  };

  const handlePrevMonth = (withEntrance = false) => {
    if (viewPeriod.month === 1) {
      jumpToMonth(viewPeriod.year - 1, 12);
    } else {
      jumpToMonth(viewPeriod.year, viewPeriod.month - 1);
    }
    if (withEntrance) triggerMonthEntrance('prev');
  };

  const handleNextMonth = (withEntrance = false) => {
    if (viewPeriod.month === 12) {
      jumpToMonth(viewPeriod.year + 1, 1);
    } else {
      jumpToMonth(viewPeriod.year, viewPeriod.month + 1);
    }
    if (withEntrance) triggerMonthEntrance('next');
  };

  const suppressNextClickBriefly = () => {
    suppressNextClickRef.current = true;
    if (suppressClickTimerRef.current !== null) {
      clearTimeout(suppressClickTimerRef.current);
    }
    suppressClickTimerRef.current = setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 350);
  };

  const handleGridTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length > 1) {
      touchStartRef.current = null;
      clearLongPressTimer();
      setGridTransitionEnabled(true);
      setGridTranslateX(0);
      return;
    }
    const touch = e.touches[0];
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      dx: 0,
      axisLock: 'none',
    };
    setGridTransitionEnabled(false);
  };

  const handleGridTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length > 1) {
      touchStartRef.current = null;
      clearLongPressTimer();
      setGridTransitionEnabled(true);
      setGridTranslateX(0);
      return;
    }
    const state = touchStartRef.current;
    if (!state) return;
    const touch = e.touches[0];
    const dx = touch.clientX - state.x;
    const dy = touch.clientY - state.y;
    state.dx = dx;

    if (state.axisLock === 'none') {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        state.axisLock = 'y';
        clearLongPressTimer();
      } else if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        state.axisLock = 'x';
        clearLongPressTimer();
      }
    }

    if (state.axisLock === 'x') {
      const clampedOffset = Math.max(-90, Math.min(90, dx * 0.65));
      setGridTranslateX(clampedOffset);
    }
  };

  const handleGridTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const state = touchStartRef.current;
    touchStartRef.current = null;
    if (!state) return;

    if (state.axisLock === 'x' && Math.abs(state.dx) >= 56) {
      e.stopPropagation();
      suppressNextClickBriefly();
      if (state.dx < 0) {
        handleNextMonth(true);
      } else {
        handlePrevMonth(true);
      }
      return;
    }

    setGridTransitionEnabled(!prefersReducedMotion());
    setGridTranslateX(0);
  };

  const handleGridTouchCancel = () => {
    touchStartRef.current = null;
    clearLongPressTimer();
    setGridTransitionEnabled(!prefersReducedMotion());
    setGridTranslateX(0);
  };

  const handleDayPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    dateKey: string,
  ) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPressTimer();
    longPressFiredRef.current = false;
    activePointerRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      dateKey,
    };
    detailTriggerRef.current = e.currentTarget;
    setPressingDateKey(dateKey);

    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      if (touchStartRef.current && touchStartRef.current.axisLock !== 'none') {
        setPressingDateKey(null);
        return;
      }
      longPressFiredRef.current = true;
      setPressingDateKey(null);
      setSelectedDateKey(dateKey);
      try {
        navigator.vibrate?.(15);
      } catch {
        // Ignore unsupported vibration API errors
      }
      setDetailModalDateKey(dateKey);
    }, 500);
  };

  const handleDayPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = activePointerRef.current;
    if (!active) return;
    if (active.id !== e.pointerId) {
      clearLongPressTimer();
      return;
    }
    if (touchStartRef.current && touchStartRef.current.axisLock !== 'none') {
      clearLongPressTimer();
      return;
    }
    const moveX = Math.abs(e.clientX - active.x);
    const moveY = Math.abs(e.clientY - active.y);
    if (moveX > 8 || moveY > 8) {
      clearLongPressTimer();
    }
  };

  const handleDayPointerEnd = () => {
    clearLongPressTimer();
  };

  const handleDayClick = (
    e: React.MouseEvent<HTMLButtonElement>,
    dateKey: string,
  ) => {
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      e.preventDefault();
      return;
    }
    if (suppressNextClickRef.current) {
      e.preventDefault();
      return;
    }
    setSelectedDateKey(dateKey);
  };

  const handleGoToday = () => {
    const todayPeriod = parseYearMonth(effectiveTodayKey);
    setViewPeriod(todayPeriod);
    setSelectedDateKey(effectiveTodayKey);
  };

  const handleJumpToDate = (targetDateKey: string) => {
    const period = parseYearMonth(targetDateKey);
    setViewPeriod(period);
    setSelectedDateKey(targetDateKey);
  };

  const selectedCell = calendarData.dayMap[selectedDateKey] ?? null;
  const selectedArrivals = selectedCell?.arrivals ?? [];
  const selectedSales = selectedCell?.sales ?? null;
  const showArrivals = filterMode !== 'sales';
  const showSales = filterMode !== 'arrivals';

  const visibleSelectedArrivals = showArrivals ? selectedArrivals : [];
  const visibleSelectedSales =
    showSales && selectedSales && selectedSales.salesCount > 0
      ? selectedSales
      : null;

  const delayedCount = calendarData.delayedPurchases.length;
  const arrivingTodayCount = calendarData.arrivingTodayPurchases.length;
  const oldestDelayed = delayedCount > 0 ? calendarData.delayedPurchases[0] : null;
  const nextArrival = calendarData.nextArrival;

  const scheduleFeedbackClear = () => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setExportFeedback(null);
      }
    }, 2500);
  };

  const handleExportPhotoClick = async (
    e: React.MouseEvent<HTMLButtonElement>,
  ) => {
    e.stopPropagation();
    if (exportingRef.current) return;
    exportingRef.current = true;
    if (isMountedRef.current) {
      setIsExporting(true);
      setExportFeedback(null);
    }

    try {
      const themeMode = detectCalendarTheme(panelRef.current);
      const alertKpi =
        delayedCount > 0 && oldestDelayed?.arrivalDateKey
          ? {
              alertTitle: 'Llegadas atrasadas',
              alertLabel: `${delayedCount} ${delayedCount === 1 ? 'lote' : 'lotes'}`,
              alertSub: `Más antigua: ${formatSpanishShortDate(oldestDelayed.arrivalDateKey)}`,
            }
          : arrivingTodayCount > 0
            ? {
                alertTitle: 'Llegan hoy',
                alertLabel: `${arrivingTodayCount} ${
                  arrivingTodayCount === 1 ? 'lote' : 'lotes'
                }`,
                alertSub: `Fecha: ${formatSpanishShortDate(effectiveTodayKey)}`,
              }
            : nextArrival?.arrivalDateKey
              ? {
                  alertTitle: 'Próxima llegada',
                  alertLabel: formatSpanishShortDate(nextArrival.arrivalDateKey),
                  alertSub: `${nextArrival.referenceName} · ${nextArrival.totalUnits} uds`,
                }
              : {
                  alertTitle: 'Próxima llegada',
                  alertLabel: 'Sin pendientes',
                  alertSub: 'Sin importaciones futuras',
                };

      const alertSummary =
        delayedCount > 0
          ? `${delayedCount} ${
              delayedCount === 1
                ? 'importación atrasada:'
                : 'importaciones atrasadas:'
            } ${calendarData.delayedPurchases
              .slice(0, 3)
              .map((item) => item.referenceName)
              .join(', ')}${delayedCount > 3 ? ` y ${delayedCount - 3} más` : ''}`
          : nextArrival?.arrivalDateKey
            ? `Próxima llegada: ${formatSpanishShortDate(nextArrival.arrivalDateKey)} · ${nextArrival.referenceName} (${nextArrival.totalUnits} uds)`
            : null;

      const model = buildCalendarExportModel({
        year: calendarData.year,
        month: calendarData.month,
        monthLabel: formatSpanishMonthYear(calendarData.year, calendarData.month),
        filter: filterMode,
        todayKey: effectiveTodayKey,
        cells: flatCalendarCells,
        kpis: {
          arrivalsLabel: `${calendarData.arrivalsThisMonth.batchesCount} ${
            calendarData.arrivalsThisMonth.batchesCount === 1 ? 'lote' : 'lotes'
          } · ${calendarData.arrivalsThisMonth.unitsCount} uds`,
          arrivalsSub: `${calendarData.arrivalsThisMonth.receivedBatchesCount} recib. · ${calendarData.arrivalsThisMonth.pendingBatchesCount} pend.`,
          salesLabel: `${calendarData.totalUnitsSold} uds`,
          salesSub: calendarData.bestSalesDay
            ? `Mejor día: ${formatSpanishShortDate(calendarData.bestSalesDay.dateKey)} (${calendarData.bestSalesDay.unitsSold} uds)`
            : 'Sin ventas este mes',
          ...alertKpi,
        },
        alertSummary,
      });

      await downloadPurchaseCalendarJpg(model, themeMode);
      if (isMountedRef.current) {
        setExportFeedback({ type: 'success', text: 'Foto descargada' });
        scheduleFeedbackClear();
      }
    } catch {
      if (isMountedRef.current) {
        setExportFeedback({
          type: 'error',
          text: 'No se pudo generar la foto',
        });
        scheduleFeedbackClear();
      }
    } finally {
      exportingRef.current = false;
      if (isMountedRef.current) {
        setIsExporting(false);
      }
    }
  };

  const wrapperClasses =
    variant === 'modal'
      ? `p-4 sm:p-5 space-y-4 ${className}`
      : `rounded-xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 space-y-4 ${className}`;

  const renderAlertKpiCard = () => {
    if (delayedCount > 0 && oldestDelayed?.arrivalDateKey) {
      return (
        <button
          type="button"
          onClick={() => handleJumpToDate(oldestDelayed.arrivalDateKey!)}
          className="w-full rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-left transition-colors hover:bg-red-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
        >
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-red-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Llegadas atrasadas
          </p>
          <p className="font-mono-num tabular-nums mt-1 text-lg font-bold text-white">
            {delayedCount} {delayedCount === 1 ? 'lote' : 'lotes'}
          </p>
          <p className="mt-0.5 text-[11px] text-red-300/90">
            Más antigua: {formatSpanishShortDate(oldestDelayed.arrivalDateKey)} · Ver
          </p>
        </button>
      );
    }

    if (arrivingTodayCount > 0) {
      return (
        <button
          type="button"
          onClick={handleGoToday}
          className="w-full rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-left transition-colors hover:bg-amber-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Llegan hoy
          </p>
          <p className="font-mono-num tabular-nums mt-1 text-lg font-bold text-white">
            {arrivingTodayCount}{' '}
            {arrivingTodayCount === 1 ? 'lote' : 'lotes'}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-300/90">
            Programado para {formatSpanishShortDate(effectiveTodayKey)} · Ver
          </p>
        </button>
      );
    }

    if (nextArrival?.arrivalDateKey) {
      return (
        <button
          type="button"
          onClick={() => handleJumpToDate(nextArrival.arrivalDateKey!)}
          className="w-full rounded-lg border border-sky-500/35 bg-sky-500/10 p-3 text-left transition-colors hover:bg-sky-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
        >
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
            {getShippingIcon(nextArrival.shippingCategory)}
            Próxima llegada
          </p>
          <p className="font-mono-num tabular-nums mt-1 text-lg font-bold text-white">
            {formatSpanishShortDate(nextArrival.arrivalDateKey)}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-slate-300">
            {nextArrival.referenceName} · {nextArrival.totalUnits} uds
          </p>
        </button>
      );
    }

    return (
      <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-3">
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          Próxima llegada
        </p>
        <p className="mt-1 text-lg font-bold text-white">Sin pendientes</p>
        <p className="mt-0.5 text-[11px] text-slate-400">
          No hay importaciones con fecha futura
        </p>
      </div>
    );
  };

  return (
    <section
      ref={panelRef}
      aria-label="Calendario de Llegadas Estimadas y Unidades Vendidas"
      className={wrapperClasses}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-white">
            <CalendarDays
              className="h-5 w-5 shrink-0 text-blue-400"
              aria-hidden="true"
            />
            <span className="truncate">
              Calendario de Llegadas y Ventas
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Seguimiento de importaciones estimadas o recibidas y unidades vendidas por día (solo lectura).
          </p>
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>

      {/* Controls: Month Navigation + Quick Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handlePrevMonth(false)}
            aria-label="Mes anterior"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#080E1C] text-slate-200 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <span className="min-w-[144px] text-center font-display text-sm font-semibold text-white sm:text-base">
            {formatSpanishMonthYear(calendarData.year, calendarData.month)}
          </span>

          <button
            type="button"
            onClick={() => handleNextMonth(false)}
            aria-label="Mes siguiente"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#080E1C] text-slate-200 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleGoToday}
            className="ml-1 inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#080E1C] px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            Hoy
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtrar eventos del calendario"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#080E1C] p-1"
          >
            {(
              [
                { id: 'all', label: 'Todo' },
                { id: 'arrivals', label: 'Solo llegadas' },
                { id: 'sales', label: 'Solo ventas' },
              ] as const
            ).map((option) => {
              const active = filterMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilterMode(option.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isExporting}
            aria-label="Descargar foto del calendario"
            onClick={handleExportPhotoClick}
            className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#080E1C] px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-60 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <Camera className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
            <span>{isExporting ? 'Generando...' : 'Foto'}</span>
          </button>
        </div>
      </div>

      {exportFeedback && (
        <p
          role={exportFeedback.type === 'error' ? 'alert' : 'status'}
          className={`text-xs font-medium ${
            exportFeedback.type === 'error'
              ? 'text-red-400'
              : 'text-emerald-400'
          }`}
        >
          {exportFeedback.text}
        </p>
      )}

      {/* 3 Mini-KPIs */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-3">
          <p className="text-[11px] font-medium text-slate-400">
            Llegadas del mes
          </p>
          <p className="font-mono-num tabular-nums mt-1 text-lg font-bold text-white">
            {calendarData.arrivalsThisMonth.batchesCount}{' '}
            <span className="text-sm font-medium text-slate-300">
              {calendarData.arrivalsThisMonth.batchesCount === 1
                ? 'lote'
                : 'lotes'}
            </span>{' '}
            <span className="text-sm font-medium text-slate-400">
              · {calendarData.arrivalsThisMonth.unitsCount} uds
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {calendarData.arrivalsThisMonth.receivedBatchesCount} recib. ·{' '}
            {calendarData.arrivalsThisMonth.pendingBatchesCount} pend.
          </p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-3">
          <p className="text-[11px] font-medium text-slate-400">
            Unidades vendidas
          </p>
          <p className="font-mono-num tabular-nums mt-1 text-lg font-bold text-white">
            {calendarData.totalUnitsSold}{' '}
            <span className="text-sm font-medium text-slate-300">uds</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {calendarData.bestSalesDay ? (
              <>
                Mejor día:{' '}
                <button
                  type="button"
                  onClick={() => handleJumpToDate(calendarData.bestSalesDay!.dateKey)}
                  className="font-mono-num font-semibold text-blue-400 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-400 rounded"
                >
                  {formatSpanishShortDate(calendarData.bestSalesDay.dateKey)} (
                  {calendarData.bestSalesDay.unitsSold} uds)
                </button>
              </>
            ) : (
              'Sin ventas registradas este mes'
            )}
          </p>
        </div>

        {renderAlertKpiCard()}
      </div>

      {/* Global Alerts */}
      {calendarData.delayedPurchases.length > 0 && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2 text-red-300">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <div>
              <span className="font-semibold">
                {calendarData.delayedPurchases.length}{' '}
                {calendarData.delayedPurchases.length === 1
                  ? 'importación atrasada:'
                  : 'importaciones atrasadas:'}
              </span>{' '}
              <span className="text-slate-200">
                {calendarData.delayedPurchases
                  .slice(0, 3)
                  .map((item) => item.referenceName)
                  .join(', ')}
                {calendarData.delayedPurchases.length > 3
                  ? ` y ${calendarData.delayedPurchases.length - 3} más`
                  : ''}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 pl-6 sm:pl-0">
            {calendarData.delayedPurchases.slice(0, 2).map(
              (item) =>
                item.arrivalDateKey && (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleJumpToDate(item.arrivalDateKey!)}
                    className="rounded border border-red-500/40 bg-red-500/15 px-2 py-1 text-[11px] font-semibold text-red-200 transition-colors hover:bg-red-500/25 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    Ver {formatSpanishShortDate(item.arrivalDateKey)}
                  </button>
                ),
            )}
          </div>
        </div>
      )}

      {calendarData.missingDatePurchases.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <span className="font-semibold">
              {calendarData.missingDatePurchases.length}{' '}
              {calendarData.missingDatePurchases.length === 1
                ? 'lote en tránsito sin fecha estimada:'
                : 'lotes en tránsito sin fecha estimada:'}
            </span>{' '}
            <span className="text-slate-200">
              {calendarData.missingDatePurchases
                .map((b) => b.referenceName)
                .join(', ')}
            </span>
          </div>
        </div>
      )}

      {/* Monday–Sunday Calendar Grid (with horizontal swipe + long-press) */}
      <div className="w-full overflow-hidden">
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {WEEKDAY_HEADERS.map((label) => (
            <div
              key={label}
              className="py-1 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400 sm:text-xs"
            >
              {label}
            </div>
          ))}
        </div>

        <div
          className="mt-1 overflow-hidden touch-pan-y"
          onTouchStart={handleGridTouchStart}
          onTouchMove={handleGridTouchMove}
          onTouchEnd={handleGridTouchEnd}
          onTouchCancel={handleGridTouchCancel}
        >
          <div
            style={{
              transform: `translate3d(${gridTranslateX}px, 0, 0)`,
              transition: gridTransitionEnabled
                ? 'transform 220ms ease-out'
                : 'none',
            }}
            className="grid grid-cols-7 gap-1 sm:gap-1.5 motion-reduce:transition-none"
          >
            {flatCalendarCells.map((cell) => {
              const isSelected = cell.dateKey === selectedDateKey;
              const isPressing = cell.dateKey === pressingDateKey;
              const hasVisibleArrivals =
                showArrivals && cell.arrivals.length > 0 && cell.priorityStatus;
              const hasVisibleSales =
                showSales && cell.sales !== null && cell.sales.unitsSold > 0;
              const salesHeatStyle =
                hasVisibleSales && cell.sales
                  ? getSalesHeatStyle(cell.sales.unitsSold, monthSalesRange)
                  : null;

              const ariaParts = [formatSpanishFullDate(cell.dateKey)];
              if (cell.isToday) ariaParts.push('Hoy');
              if (hasVisibleArrivals) {
                ariaParts.push(
                  `${cell.arrivals.length} ${
                    cell.arrivals.length === 1 ? 'llegada' : 'llegadas'
                  }, ${cell.totalArrivalUnits} unidades`,
                );
              }
              if (hasVisibleSales && cell.sales) {
                ariaParts.push(`${cell.sales.unitsSold} unidades vendidas`);
              }

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  aria-label={ariaParts.join(', ')}
                  aria-pressed={isSelected}
                  style={{ WebkitTouchCallout: 'none' }}
                  onContextMenu={(e) => e.preventDefault()}
                  onPointerDown={(e) => handleDayPointerDown(e, cell.dateKey)}
                  onPointerMove={handleDayPointerMove}
                  onPointerUp={handleDayPointerEnd}
                  onPointerCancel={handleDayPointerEnd}
                  onPointerLeave={handleDayPointerEnd}
                  onClick={(e) => handleDayClick(e, cell.dateKey)}
                  className={`select-none flex min-h-[54px] w-full min-w-0 flex-col justify-between rounded-lg border p-1 text-left transition-[colors,transform] duration-150 sm:min-h-[76px] sm:p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    isPressing ? 'scale-[0.97] ring-1 ring-blue-400/70' : ''
                  } ${
                    isSelected
                      ? 'border-blue-400 bg-blue-500/15'
                      : cell.isToday
                        ? 'border-blue-500/70 bg-[#080E1C] ring-1 ring-blue-500/60 hover:bg-slate-800/60'
                        : cell.isCurrentMonth
                          ? 'border-slate-800 bg-[#080E1C] hover:border-slate-700 hover:bg-slate-800/50'
                          : 'border-slate-800/50 bg-[#080E1C]/40 opacity-45 hover:opacity-75'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span
                      className={`font-mono-num tabular-nums text-[11px] font-semibold leading-none sm:text-xs ${
                        cell.isToday
                          ? 'text-blue-400'
                          : cell.isCurrentMonth
                            ? 'text-white'
                            : 'text-slate-400'
                      }`}
                    >
                      {cell.dayOfMonth}
                    </span>
                    {hasVisibleArrivals && cell.arrivals.length > 1 && (
                      <span className="hidden font-mono-num text-[9px] font-semibold text-slate-400 sm:inline">
                        {cell.arrivals.length}L
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex w-full flex-col gap-0.5 sm:gap-1">
                    {hasVisibleArrivals && cell.priorityStatus && (
                      <span
                        title={`${cell.arrivals.length} ${
                          cell.arrivals.length === 1 ? 'lote' : 'lotes'
                        } · ${cell.totalArrivalUnits} uds (${getArrivalStatusLabel(
                          cell.priorityStatus,
                        )})`}
                        className={`font-mono-num tabular-nums inline-flex w-full items-center justify-center truncate rounded border px-0.5 py-0.5 text-[9px] font-semibold leading-none sm:justify-start sm:px-1.5 sm:text-[10px] ${getArrivalPillClasses(
                          cell.priorityStatus,
                          cell.priorityShippingCategory,
                        )}`}
                      >
                        <span className="sm:hidden">+{cell.totalArrivalUnits}</span>
                        <span className="hidden truncate sm:inline">
                          +{cell.totalArrivalUnits} uds
                        </span>
                      </span>
                    )}

                    {hasVisibleSales && cell.sales && (
                      <span
                        title={`${cell.sales.unitsSold} uds vendidas en ${
                          cell.sales.salesCount
                        } ${cell.sales.salesCount === 1 ? 'venta' : 'ventas'} · Mantén presionado para ver detalle`}
                        style={
                          salesHeatStyle
                            ? {
                                backgroundColor: salesHeatStyle.bg,
                                color: salesHeatStyle.text,
                                borderColor: salesHeatStyle.border,
                              }
                            : undefined
                        }
                        className={`font-mono-num tabular-nums inline-flex w-full items-center justify-center truncate rounded border px-0.5 py-0.5 text-[9px] font-semibold leading-none sm:justify-start sm:px-1.5 sm:text-[10px] ${
                          salesHeatStyle
                            ? cell.isCurrentMonth
                              ? ''
                              : 'opacity-60'
                            : 'border-slate-700/80 bg-slate-800/80 text-slate-200'
                        }`}
                      >
                        <span className="sm:hidden">{cell.sales.unitsSold}</span>
                        <span className="hidden truncate sm:inline">
                          {cell.sales.unitsSold}{' '}
                          {cell.sales.unitsSold === 1 ? 'ud' : 'uds'}
                        </span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Legend */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-red-500/50 bg-red-500/25" />
            Atrasada
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-amber-500/50 bg-amber-500/25" />
            Llega hoy
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-sky-500/50 bg-sky-500/25" />
            En tránsito (Aéreo)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-indigo-500/50 bg-indigo-500/25" />
            En tránsito (Marítimo)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-emerald-500/50 bg-emerald-500/25" />
            Recibida
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              style={{ backgroundImage: heatmapGradientCss }}
              className="h-2.5 w-16 rounded-full border border-slate-600/60"
            />
            {monthSalesRange
              ? `Ventas: ${monthSalesRange.minUnitsSold} → ${monthSalesRange.maxUnitsSold} uds`
              : 'Ventas (sin datos este mes)'}
          </span>
        </div>
      </div>

      {/* Selected Day Detail */}
      <div className="border-t border-slate-800 pt-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-white sm:text-base">
            {formatSpanishFullDate(selectedDateKey)}
          </h3>
          {selectedDateKey === effectiveTodayKey && (
            <span className="rounded border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[11px] font-semibold text-blue-300">
              Hoy
            </span>
          )}
        </div>

        {visibleSelectedArrivals.length === 0 && !visibleSelectedSales ? (
          <div className="rounded-lg border border-slate-800 bg-[#080E1C] px-4 py-5 text-center text-xs text-slate-400">
            No hay{' '}
            {filterMode === 'arrivals'
              ? 'llegadas'
              : filterMode === 'sales'
                ? 'ventas'
                : 'llegadas ni ventas'}{' '}
            registradas para este día.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {showArrivals && visibleSelectedArrivals.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-300">
                  Importaciones ({visibleSelectedArrivals.length})
                </p>
                {visibleSelectedArrivals.map((arrival) => {
                  const deltaLabel = formatDeltaLabel(arrival);
                  return (
                    <div
                      key={arrival.id}
                      className="rounded-lg border border-slate-800 bg-[#080E1C] p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-white">
                            {arrival.referenceName}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              {getShippingIcon(arrival.shippingCategory)}
                              {arrival.shippingType}
                            </span>
                            {arrival.supplier && (
                              <span>· {arrival.supplier}</span>
                            )}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold ${getArrivalPillClasses(
                            arrival.status,
                            arrival.shippingCategory,
                          )}`}
                        >
                          {getArrivalStatusLabel(arrival.status)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px]">
                        <span className="font-mono-num tabular-nums font-semibold text-slate-200">
                          {arrival.totalUnits} uds
                        </span>
                        {deltaLabel && (
                          <span className="text-slate-300">{deltaLabel}</span>
                        )}
                      </div>

                      <p className="mt-1 text-[11px] text-slate-400">
                        {arrival.calculationNote}
                        {arrival.orderDateKey
                          ? ` · Pedido el ${formatSpanishShortDate(arrival.orderDateKey)}`
                          : ''}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {showSales && visibleSelectedSales && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-300">
                  Resumen de ventas del día
                </p>
                <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-blue-400">
                      <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="text-xs font-semibold text-white">
                        Actividad comercial registrada
                      </span>
                    </div>
                    {visibleSelectedSales.unitsSold > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          detailTriggerRef.current = e.currentTarget;
                          setDetailModalDateKey(selectedDateKey);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-blue-500/40 bg-blue-500/15 px-2 py-1 text-[11px] font-semibold text-blue-300 transition-colors hover:bg-blue-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 whitespace-nowrap"
                      >
                        <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                        Ver franelas
                      </button>
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div>
                      <p className="text-[10px] text-slate-400">Unidades</p>
                      <p className="font-mono-num tabular-nums mt-0.5 text-base font-bold text-white">
                        {visibleSelectedSales.unitsSold}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400">Facturas</p>
                      <p className="font-mono-num tabular-nums mt-0.5 text-base font-bold text-white">
                        {visibleSelectedSales.salesCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400">Total (USD)</p>
                      <p className="font-mono-num tabular-nums mt-0.5 text-base font-bold text-emerald-400">
                        {formatUSD(visibleSelectedSales.revenueUsd)}
                      </p>
                    </div>
                  </div>
                  <p className="mt-2.5 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                    Calculado desde ventas vigentes (excluye facturas anuladas).
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <DaySalesDetailModal
        isOpen={detailModalDateKey !== null}
        dateKey={detailModalDateKey}
        detail={
          detailModalDateKey
            ? (dailySaleLinesMap[detailModalDateKey] ?? null)
            : null
        }
        arrivals={
          detailModalDateKey
            ? (calendarData.dayMap[detailModalDateKey]?.arrivals ?? [])
            : []
        }
        onClose={() => setDetailModalDateKey(null)}
        returnFocusRef={detailTriggerRef}
      />
    </section>
  );
}
