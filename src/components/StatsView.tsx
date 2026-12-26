import { useEffect, useMemo, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import {
  BarChart3,
  Boxes,
  CalendarRange,
  CheckCircle2,
  Clock,
  Layers,
  LayoutDashboard,
  Lock,
  Shirt,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { AppState, TeamCategory } from '../types/erp';
import {
  formatUSD,
  getTodayLocalDateIso,
  getTotalReceivables,
  round2,
} from '../utils/finance';
import {
  computeModelCostHistory,
  computeSalesRanking,
  getAvailableModelsForCostHistory,
  type RankingPeriodMode,
} from '../utils/statistics';
import {
  computeBatchCostTrendStats,
  computeDetailedSellerStats,
  computeFulfillmentConversionStats,
  computeInventoryRotationStats,
  computeProfitabilityByGroup,
  type DateFilterRange,
  type ProfitabilityGroupBy,
} from '../utils/statsAnalytics';
import type { ResolvedTheme } from '../utils/theme';
import {
  ALL_WAREHOUSES_FILTER_VALUE,
  getFilteredStateForWarehouse,
  getWarehouseFilterOptions,
  isAllWarehousesFilter,
} from '../utils/warehouses';

interface StatsViewProps {
  state: AppState;
  resolvedTheme?: ResolvedTheme;
}

type StatsSubTab = 'generales' | 'inventario' | 'modelos' | 'comercial';
type GlobalDateMode = 'all' | 'month' | 'week' | 'custom';

const CHART_TEAMS: TeamCategory[] = [
  'Barcelona',
  'Real Madrid',
  'Manchester City',
  'PSG',
  'Selecciones',
  'Otro',
];

const SUB_TABS: Array<{
  id: StatsSubTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'generales',
    label: 'Estadísticas Generales',
    shortLabel: 'Generales',
    icon: LayoutDashboard,
  },
  {
    id: 'inventario',
    label: 'Inventario',
    shortLabel: 'Inventario',
    icon: Boxes,
  },
  {
    id: 'modelos',
    label: 'Por Modelo / Talla',
    shortLabel: 'Modelos / Talla',
    icon: Shirt,
  },
  {
    id: 'comercial',
    label: 'Rendimiento Comercial y Comisiones',
    shortLabel: 'Comercial / 4%',
    icon: Users,
  },
];

function getRotationBadgeClass(
  label: 'Alta' | 'Media' | 'Baja' | 'Agotado' | 'Sin rotación',
): string {
  switch (label) {
    case 'Alta':
      return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    case 'Media':
      return 'border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300';
    case 'Baja':
      return 'border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300';
    case 'Agotado':
      return 'border-purple-500/35 bg-purple-500/10 text-purple-700 dark:text-purple-300';
    case 'Sin rotación':
      return 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300';
  }
}

export function StatsView({ state, resolvedTheme = 'dark' }: StatsViewProps) {
  const isLightMode = resolvedTheme === 'light';
  const chartTextColor = isLightMode ? '#334155' : '#CBD5E1';
  const chartTickColor = isLightMode ? '#475569' : '#94A3B8';
  const chartAxisLabelColor = isLightMode ? '#1E293B' : '#E2E8F0';
  const chartGridColor = isLightMode
    ? 'rgba(15, 23, 42, 0.08)'
    : 'rgba(148, 163, 184, 0.1)';
  const chartSurfaceBorder = isLightMode ? '#FFFFFF' : '#0D1526';

  const todayIso = useMemo(() => getTodayLocalDateIso(), []);
  const currentMonthIso = useMemo(() => todayIso.slice(0, 7), [todayIso]);

  // Sub-tab activo (4 sub-módulos claros)
  const [activeTab, setActiveTab] = useState<StatsSubTab>('generales');

  // Filtro global de Almacén / Ubicación (Fase 3)
  const [warehouseFilter, setWarehouseFilter] = useState<string>(
    ALL_WAREHOUSES_FILTER_VALUE,
  );
  const warehouseFilterOptions = useMemo(
    () => getWarehouseFilterOptions(state.warehouses),
    [state.warehouses],
  );
  const effectiveState = useMemo(
    () => getFilteredStateForWarehouse(state, warehouseFilter),
    [state, warehouseFilter],
  );
  const isAllWh = isAllWarehousesFilter(warehouseFilter);

  // Filtro global de fechas (lógica AND con almacén)
  const [dateMode, setDateMode] = useState<GlobalDateMode>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthIso);
  const [customFrom, setCustomFrom] = useState<string>(`${currentMonthIso}-01`);
  const [customTo, setCustomTo] = useState<string>(todayIso);

  const activeDateRange = useMemo<DateFilterRange>(() => {
    if (dateMode === 'all') return {};
    if (dateMode === 'week') {
      const endMs = Date.parse(`${todayIso}T00:00:00Z`);
      const from = Number.isFinite(endMs)
        ? new Date(endMs - 6 * 86_400_000).toISOString().slice(0, 10)
        : todayIso;
      return { dateFrom: from, dateTo: todayIso };
    }
    if (dateMode === 'month') {
      const m = /^\d{4}-\d{2}$/.test(selectedMonth)
        ? selectedMonth
        : currentMonthIso;
      const [y, mo] = m.split('-').map(Number);
      const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      return {
        dateFrom: `${m}-01`,
        dateTo: `${m}-${String(lastDay).padStart(2, '0')}`,
      };
    }
    return {
      dateFrom: customFrom.trim() || undefined,
      dateTo: customTo.trim() || undefined,
    };
  }, [currentMonthIso, customFrom, customTo, dateMode, selectedMonth, todayIso]);

  // Agrupación de Rentabilidad (Equipo / Liga / Versión)
  const [profitGroupBy, setProfitGroupBy] =
    useState<ProfitabilityGroupBy>('team');

  // Ranking Semanal/Mensual (pestaña Modelos / Talla)
  const rankingMode: RankingPeriodMode =
    dateMode === 'week' ? 'week' : dateMode === 'month' ? 'month' : 'custom';

  // Selector de modelo para Historial de Costos
  const availableModels = useMemo(
    () => getAvailableModelsForCostHistory(effectiveState),
    [effectiveState],
  );
  const [selectedModelKey, setSelectedModelKey] = useState<string>('');
  const effectiveModelKey = useMemo(() => {
    if (
      selectedModelKey &&
      availableModels.some((m) => m.key === selectedModelKey)
    ) {
      return selectedModelKey;
    }
    return availableModels[0]?.key ?? '';
  }, [availableModels, selectedModelKey]);

  // Chart refs
  const matrixCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const generalPerfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inventoryCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const batchTrendCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRankingCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const costHistoryCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sellerComparisonCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // =========================================================================
  // CÁLCULOS MEMOIZADOS 100% SOLO LECTURA (CERO ESCRITURAS EN FIREBASE)
  // =========================================================================
  const totalReceivables = useMemo(
    () => getTotalReceivables(effectiveState),
    [effectiveState],
  );

  // KPI 1: Rotación y Días en Bodega (con segregación estricta de 'no_movilizable')
  const rotationSummary = useMemo(
    () =>
      computeInventoryRotationStats(effectiveState, {
        anchorDate: todayIso,
        dateRange: activeDateRange,
        warehouseFilter,
        originalWarehouses: state.warehouses,
        originalInventory: isAllWh ? state.inventory : undefined,
      }),
    [
      activeDateRange,
      effectiveState,
      isAllWh,
      state.inventory,
      state.warehouses,
      todayIso,
      warehouseFilter,
    ],
  );

  // KPI 2: Rentabilidad por Equipo / Liga / Versión
  const profitabilityRows = useMemo(
    () =>
      computeProfitabilityByGroup(
        effectiveState.sales,
        profitGroupBy,
        activeDateRange,
      ),
    [activeDateRange, effectiveState.sales, profitGroupBy],
  );

  // KPI 3: Tasa de Conversión de Preventas / Pedidos y Envíos (Lotes)
  const conversionSummary = useMemo(
    () =>
      computeFulfillmentConversionStats(
        effectiveState.sales,
        effectiveState.purchaseBatches,
        activeDateRange,
      ),
    [activeDateRange, effectiveState.purchaseBatches, effectiveState.sales],
  );

  // KPI 4: Tendencia de Costos y Flete por Lotes Históricos
  const batchCostTrend = useMemo(
    () =>
      computeBatchCostTrendStats(
        effectiveState.purchaseBatches,
        activeDateRange,
      ),
    [activeDateRange, effectiveState.purchaseBatches],
  );

  // KPI 5: Comisiones (4%) y Rendimiento Detallado por Vendedor (incl. Sin asignar)
  const detailedSellerStats = useMemo(
    () =>
      computeDetailedSellerStats(effectiveState, {
        dateRange: activeDateRange,
        includeAccumulatedFund: isAllWh && dateMode === 'all',
      }),
    [activeDateRange, dateMode, effectiveState, isAllWh],
  );

  const periodTotals = useMemo(() => {
    const revenue = round2(
      detailedSellerStats.reduce((s, r) => s + r.revenueUsd, 0),
    );
    const grossMargin = round2(
      detailedSellerStats.reduce((s, r) => s + r.grossMarginUsd, 0),
    );
    const commission4 = round2(
      detailedSellerStats.reduce((s, r) => s + r.commission4PctPeriodUsd, 0),
    );
    const units = detailedSellerStats.reduce((s, r) => s + r.unitsSold, 0);
    const grossMarginPct =
      revenue > 0 ? round2((grossMargin / revenue) * 100) : 0;
    return { revenue, grossMargin, commission4, units, grossMarginPct };
  }, [detailedSellerStats]);

  const ranking = useMemo(
    () =>
      computeSalesRanking(effectiveState, rankingMode, {
        anchorDate: todayIso,
        monthStr: selectedMonth,
        customFrom: dateMode === 'all' ? '' : activeDateRange.dateFrom,
        customTo: dateMode === 'all' ? '' : activeDateRange.dateTo,
      }),
    [
      activeDateRange.dateFrom,
      activeDateRange.dateTo,
      dateMode,
      effectiveState,
      rankingMode,
      selectedMonth,
      todayIso,
    ],
  );

  const modelCostHistory = useMemo(
    () => computeModelCostHistory(effectiveState, effectiveModelKey),
    [effectiveModelKey, effectiveState],
  );

  // =========================================================================
  // GRÁFICAS CHART.JS (limpias y re-inicializadas al cambiar de pestaña)
  // =========================================================================

  // Generales: Matriz de 4 Capas
  useEffect(() => {
    if (activeTab !== 'generales') return;
    const canvas = matrixCanvasRef.current;
    if (!canvas) return;

    const dividendsTotal = round2(
      state.funds.dividendsByPartner.Jesús +
        state.funds.dividendsByPartner.Josué +
        state.funds.dividendsByPartner.Gabriel,
    );

    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: ['Reposición', 'Comisiones', 'Operativo', 'Reinversión', 'Dividendos'],
        datasets: [
          {
            label: 'Acumulado (USDT)',
            data: [
              state.funds.replacement,
              state.funds.commissions,
              state.funds.operatingAndAds,
              state.funds.growthReinvestment,
              dividendsTotal,
            ],
            backgroundColor: ['#3B82F6', '#60A5FA', '#93C5FD', '#10B981', '#F59E0B'],
            borderRadius: 6,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ticks: { color: chartTextColor, font: { size: 11 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: {
              color: chartTickColor,
              callback: (val) => `$${val}`,
            },
            grid: { color: chartGridColor },
          },
        },
        plugins: { legend: { display: false } },
      },
    });
    return () => chart.destroy();
  }, [activeTab, chartGridColor, chartTextColor, chartTickColor, state.funds]);

  // Generales: Resumen por vendedor o CxC
  useEffect(() => {
    if (activeTab !== 'generales') return;
    const canvas = generalPerfCanvasRef.current;
    if (!canvas) return;

    const hasSales = periodTotals.units > 0;
    const labels = hasSales
      ? detailedSellerStats.map((s) => s.label)
      : state.receivables.map((r) => r.debtor);
    const values = hasSales
      ? detailedSellerStats.map((s) => s.revenueUsd)
      : state.receivables.map((r) => r.amount);

    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: hasSales ? 'Ventas (USDT)' : 'Por Cobrar (USDT)',
            data: values,
            backgroundColor: hasSales ? '#2563EB' : '#F59E0B',
            borderRadius: 6,
          },
        ],
      },
      options: {
        animation: false,
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            beginAtZero: true,
            ticks: { color: chartTickColor, callback: (val) => `$${val}` },
            grid: { color: chartGridColor },
          },
          y: {
            ticks: { color: chartAxisLabelColor, font: { size: 11 } },
            grid: { display: false },
          },
        },
        plugins: { legend: { display: false } },
      },
    });
    return () => chart.destroy();
  }, [
    activeTab,
    chartAxisLabelColor,
    chartGridColor,
    chartTickColor,
    detailedSellerStats,
    periodTotals.units,
    state.receivables,
  ]);

  // Inventario: Distribución de stock comercializable por equipo
  useEffect(() => {
    if (activeTab !== 'inventario') return;
    const canvas = inventoryCanvasRef.current;
    if (!canvas) return;

    const dynamicTeams = Array.from(
      new Set([
        ...CHART_TEAMS,
        ...rotationSummary.rows.map((r) => r.team).filter(Boolean),
      ]),
    );
    const activePairs = dynamicTeams
      .map((label) => ({
        label,
        value: rotationSummary.rows
          .filter((r) => r.team === label)
          .reduce((sum, r) => sum + r.sellableStock, 0),
      }))
      .filter((p) => p.value > 0);

    if (activePairs.length === 0) return;

    const chart = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: activePairs.map((p) => p.label),
        datasets: [
          {
            data: activePairs.map((p) => p.value),
            backgroundColor: [
              '#2563EB',
              isLightMode ? '#CBD5E1' : '#F8FAFC',
              '#38BDF8',
              '#6366F1',
              '#10B981',
              '#94A3B8',
            ],
            borderColor: chartSurfaceBorder,
            borderWidth: 2,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: chartTextColor,
              padding: 12,
              font: { family: 'Plus Jakarta Sans', size: 11 },
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [
    activeTab,
    chartSurfaceBorder,
    chartTextColor,
    isLightMode,
    rotationSummary.rows,
  ]);

  // Inventario: Tendencia de Flete y Costo Landed por Lote Histórico
  useEffect(() => {
    if (activeTab !== 'inventario' || !batchCostTrend.hasEnoughData) return;
    const canvas = batchTrendCanvasRef.current;
    if (!canvas) return;

    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels: batchCostTrend.points.map(
          (p) => `${p.dateIso} · ${p.referenceName.slice(0, 14)}`,
        ),
        datasets: [
          {
            label: 'Costo Landed / Ud (USDT)',
            data: batchCostTrend.points.map((p) => p.landedUnitCost),
            borderColor: '#3B82F6',
            backgroundColor: 'rgba(59, 130, 246, 0.14)',
            tension: 0.25,
            pointRadius: 4,
          },
          {
            label: 'Flete / Ud (USDT)',
            data: batchCostTrend.points.map((p) => p.freightPerUnit),
            borderColor: '#F59E0B',
            backgroundColor: 'rgba(245, 158, 11, 0.14)',
            tension: 0.25,
            pointRadius: 4,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ticks: { color: chartTextColor, font: { size: 10 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: chartTickColor, callback: (v) => `$${v}` },
            grid: { color: chartGridColor },
          },
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: chartTextColor,
              font: { family: 'Plus Jakarta Sans', size: 11 },
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [activeTab, batchCostTrend, chartGridColor, chartTextColor, chartTickColor]);

  // Modelos / Talla: Ranking de Tallas
  useEffect(() => {
    if (activeTab !== 'modelos') return;
    const canvas = sizeRankingCanvasRef.current;
    if (!canvas) return;

    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: ranking.sizeRanking.map((r) => `Talla ${r.size}`),
        datasets: [
          {
            label: 'Unidades Vendidas',
            data: ranking.sizeRanking.map((r) => r.unitsSold),
            backgroundColor: '#3B82F6',
            borderRadius: 6,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ticks: { color: chartTextColor, font: { size: 11 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { precision: 0, color: chartTickColor },
            grid: { color: chartGridColor },
          },
        },
        plugins: { legend: { display: false } },
      },
    });
    return () => chart.destroy();
  }, [activeTab, chartGridColor, chartTextColor, chartTickColor, ranking.sizeRanking]);

  // Modelos / Talla: Evolución de Costo vs Venta
  useEffect(() => {
    if (activeTab !== 'modelos') return;
    const canvas = costHistoryCanvasRef.current;
    if (!canvas || !modelCostHistory || modelCostHistory.entries.length === 0) {
      return;
    }

    const chart = new Chart(canvas, {
      type: 'line',
      data: {
        labels: modelCostHistory.entries.map((e) => `${e.entryDate} (${e.size})`),
        datasets: [
          {
            label: 'Costo Import. Landed (USDT)',
            data: modelCostHistory.entries.map((e) => e.landedUnitCost),
            borderColor: '#F59E0B',
            tension: 0.25,
            pointRadius: 4,
          },
          {
            label: 'Precio de Venta (USDT)',
            data: modelCostHistory.entries.map((e) => e.salePrice),
            borderColor: '#10B981',
            tension: 0.25,
            pointRadius: 4,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ticks: { color: chartTextColor, font: { size: 10 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: chartTickColor, callback: (v) => `$${v}` },
            grid: { color: chartGridColor },
          },
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: chartTextColor,
              font: { family: 'Plus Jakarta Sans', size: 11 },
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [activeTab, chartGridColor, chartTextColor, chartTickColor, modelCostHistory]);

  // Comercial: Comparativa Ventas vs Comisión 4% por Vendedor
  useEffect(() => {
    if (activeTab !== 'comercial') return;
    const canvas = sellerComparisonCanvasRef.current;
    if (!canvas) return;

    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: detailedSellerStats.map((s) => s.label),
        datasets: [
          {
            label: 'Ventas Totales (USDT)',
            data: detailedSellerStats.map((s) => s.revenueUsd),
            backgroundColor: '#3B82F6',
            borderRadius: 6,
          },
          {
            label: 'Comisión 4% s/ Margen Bruto (USDT)',
            data: detailedSellerStats.map((s) => s.commission4PctPeriodUsd),
            backgroundColor: '#10B981',
            borderRadius: 6,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            ticks: { color: chartTextColor, font: { size: 11 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: chartTickColor, callback: (v) => `$${v}` },
            grid: { color: chartGridColor },
          },
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: chartTextColor,
              font: { family: 'Plus Jakarta Sans', size: 11 },
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [activeTab, chartGridColor, chartTextColor, chartTickColor, detailedSellerStats]);

  const maxSellerRev = useMemo(
    () => Math.max(1, ...detailedSellerStats.map((s) => s.revenueUsd)),
    [detailedSellerStats],
  );

  return (
    <div className="space-y-6 pb-8" data-testid="stats-view-root">
      {/* Encabezado + Filtros Globales (Almacén + Fecha en lógica AND) */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Estadísticas y Análisis Comercial
            </h1>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
              Analítica de solo lectura · Respeta FIFO, comisión 4% sobre margen bruto y segregación de almacenes.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] shrink-0">
            <label
              htmlFor="stats-warehouse-filter"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              Almacén:
            </label>
            <select
              id="stats-warehouse-filter"
              data-testid="filter-stats-warehouse"
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none dark:text-white"
            >
              <option value={ALL_WAREHOUSES_FILTER_VALUE} className="bg-white dark:bg-[#0D1526]">
                Todos
              </option>
              {warehouseFilterOptions.map((wh) => (
                <option key={wh.id} value={wh.id} className="bg-white dark:bg-[#0D1526]">
                  {wh.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Barra de sub-pestañas (4 sub-módulos) + Filtro de período */}
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Submódulos de estadísticas"
            className="flex gap-1.5 overflow-x-auto pb-0.5 lg:pb-0"
          >
            {SUB_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`stats-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800 lg:border-t-0 lg:pt-0">
            <select
              aria-label="Período de análisis"
              data-testid="filter-stats-period"
              value={dateMode}
              onChange={(e) => setDateMode(e.target.value as GlobalDateMode)}
              className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200"
            >
              <option value="all">Período: Todo el histórico</option>
              <option value="month">Período: Por mes</option>
              <option value="week">Período: Últimos 7 días</option>
              <option value="custom">Período: Rango personalizado</option>
            </select>

            {dateMode === 'month' && (
              <input
                type="month"
                aria-label="Seleccionar mes"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200"
              />
            )}

            {dateMode === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <CalendarRange className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <input
                  type="date"
                  aria-label="Fecha desde"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200"
                />
                <span className="text-slate-400">—</span>
                <input
                  type="date"
                  aria-label="Fecha hasta"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* SUB-MÓDULO 1: ESTADÍSTICAS GENERALES                                 */}
      {/* ==================================================================== */}
      {activeTab === 'generales' && (
        <div className="space-y-6" data-testid="stats-panel-generales">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Stock Comercializable
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                {rotationSummary.totalSellableUnits}
              </p>
              {rotationSummary.totalNonMovableUnits > 0 && (
                <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                  <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {rotationSummary.totalNonMovableUnits} no mov. excluidas
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Valor COGS FIFO Disp.
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                {formatUSD(rotationSummary.totalFifoValueUsd)}
              </p>
              <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                Excluye almacenes dañados/mermas
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Ingresos del Período
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-blue-600 dark:text-blue-300">
                {formatUSD(periodTotals.revenue)}
              </p>
              <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                Margen bruto: {formatUSD(periodTotals.grossMargin)} ({periodTotals.grossMarginPct.toFixed(1)}%)
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Cartera por Cobrar
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
                {formatUSD(totalReceivables)}
              </p>
              <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                {periodTotals.units} uds vendidas en período
              </p>
            </div>
          </div>

          {/* KPI 3: Tasa de Conversión de Preventas / Pedidos y Envíos */}
          <section
            aria-labelledby="conversion-heading"
            data-testid="stats-conversion-section"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] space-y-4"
          >
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden="true" />
                <h2
                  id="conversion-heading"
                  className="font-display text-base font-semibold text-slate-900 dark:text-white"
                >
                  Tasa de Conversión de Pedidos y Envíos
                </h2>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Registros únicos sin doble conteo al cerrar o recibir
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Pedidos / Ventas de clientes */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#080E1C]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Pedidos de Clientes (Ventas)
                  </span>
                  <span className="font-mono-num text-xl font-bold text-emerald-600 dark:text-emerald-400">
                    {conversionSummary.salesCompletionRatePct !== null
                      ? `${conversionSummary.salesCompletionRatePct.toFixed(1)}%`
                      : 'Sin datos'}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{
                      width: `${Math.min(100, conversionSummary.salesCompletionRatePct ?? 0)}%`,
                    }}
                  />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="rounded-lg bg-white p-2 dark:bg-[#0D1526]">
                    <span className="block text-slate-500 dark:text-slate-400">Completados</span>
                    <strong className="font-mono-num text-sm text-emerald-600 dark:text-emerald-400">
                      {conversionSummary.completedSalesCount}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-[#0D1526]">
                    <span className="block text-slate-500 dark:text-slate-400">Pend. / CxC</span>
                    <strong className="font-mono-num text-sm text-amber-600 dark:text-amber-400">
                      {conversionSummary.pendingSalesCount}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-[#0D1526]">
                    <span className="block text-slate-500 dark:text-slate-400">Anulados</span>
                    <strong className="font-mono-num text-sm text-red-600 dark:text-red-400">
                      {conversionSummary.voidedSalesCount}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Órdenes de Importación / Envíos */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#080E1C]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Envíos y Lotes de Importación
                  </span>
                  <span className="font-mono-num text-xl font-bold text-blue-600 dark:text-blue-400">
                    {conversionSummary.batchCompletionRatePct !== null
                      ? `${conversionSummary.batchCompletionRatePct.toFixed(1)}%`
                      : 'Sin datos'}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-blue-500 transition-all"
                    style={{
                      width: `${Math.min(100, conversionSummary.batchCompletionRatePct ?? 0)}%`,
                    }}
                  />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="rounded-lg bg-white p-2 dark:bg-[#0D1526]">
                    <span className="block text-slate-500 dark:text-slate-400">Recibidos</span>
                    <strong className="font-mono-num text-sm text-blue-600 dark:text-blue-400">
                      {conversionSummary.receivedBatchesCount}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-[#0D1526]">
                    <span className="block text-slate-500 dark:text-slate-400">En Tránsito</span>
                    <strong className="font-mono-num text-sm text-amber-600 dark:text-amber-400">
                      {conversionSummary.inTransitBatchesCount}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-white p-2 dark:bg-[#0D1526]">
                    <span className="block text-slate-500 dark:text-slate-400">Total Lotes</span>
                    <strong className="font-mono-num text-sm text-slate-900 dark:text-white">
                      {conversionSummary.totalBatches}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Acumulado de la Matriz de 4 Capas (USDT)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Distribución contable acumulada de fondos globales.
              </p>
              <div className="relative mt-4 h-64 w-full">
                <canvas
                  ref={matrixCanvasRef}
                  data-testid="chart-matrix"
                  aria-label="Gráfico de acumulado de la matriz de 4 capas"
                />
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {periodTotals.units > 0
                  ? 'Ingresos por Vendedor en Período (USDT)'
                  : 'Distribución Actual de Cuentas por Cobrar (USDT)'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {periodTotals.units > 0
                  ? 'Volumen comercial filtrado por almacén y fechas.'
                  : 'Refleja la cartera pendiente actual.'}
              </p>
              <div className="relative mt-4 h-64 w-full">
                <canvas
                  ref={generalPerfCanvasRef}
                  data-testid="chart-performance"
                  aria-label="Gráfico de rendimiento comercial y cuentas por cobrar"
                />
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-MÓDULO 2: INVENTARIO (ROTACIÓN + SEGREGACIÓN + LOTES)            */}
      {/* ==================================================================== */}
      {activeTab === 'inventario' && (
        <div className="space-y-6" data-testid="stats-panel-inventario">
          {/* KPIs de segregación y rotación */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Stock Disponible
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {rotationSummary.totalSellableUnits}
              </p>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                Valor FIFO: {formatUSD(rotationSummary.totalFifoValueUsd)}
              </span>
            </div>

            <div className="rounded-xl border border-amber-300/60 bg-amber-50/70 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
              <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                Stock No Movilizable
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300">
                {rotationSummary.totalNonMovableUnits}
              </p>
              <span className="text-[10px] text-amber-700/80 dark:text-amber-200/80">
                Excluido de rotación comercial
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Rotación Promedio
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-blue-600 dark:text-blue-300">
                {rotationSummary.avgRotationRate !== null
                  ? `${rotationSummary.avgRotationRate.toFixed(2)}x`
                  : 'N/A'}
              </p>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                {rotationSummary.skusWithoutRotation} SKUs sin rotación
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Promedio Días en Bodega
              </span>
              <p className="font-mono-num mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                {rotationSummary.avgDaysInWarehouse !== null
                  ? `${rotationSummary.avgDaysInWarehouse.toFixed(0)} d`
                  : 'N/A'}
              </p>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                Ponderado por lotes FIFO activos
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Tabla KPI 1: Rotación por SKU */}
            <section
              data-testid="stats-rotation-section"
              className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-blue-500" aria-hidden="true" />
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Rotación de Inventario y Días en Bodega por SKU
                  </h2>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {rotationSummary.rows.length} SKUs
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-[#080E1C] dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Modelo / Versión / Talla</th>
                      <th className="px-3 py-2.5 text-right">Disp.</th>
                      <th className="px-3 py-2.5 text-right">Vend.</th>
                      <th className="px-3 py-2.5 text-right">Rotación</th>
                      <th className="px-3 py-2.5 text-right">Días Bod.</th>
                      <th className="px-3 py-2.5">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                    {rotationSummary.rows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                          Sin inventario ni movimientos para los filtros seleccionados.
                        </td>
                      </tr>
                    ) : (
                      rotationSummary.rows.slice(0, 30).map((row) => (
                        <tr key={row.skuId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="px-3 py-2.5">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {row.model}
                            </span>
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {row.version} · Talla {row.size}
                              {row.nonMovableStock > 0
                                ? ` · (${row.nonMovableStock} no mov. aparte)`
                                : ''}
                            </span>
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right font-semibold text-slate-900 dark:text-white">
                            {row.sellableStock}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right text-blue-600 dark:text-blue-300">
                            {row.unitsSold}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                            {row.rotationRate !== null
                              ? `${row.rotationRate.toFixed(2)}x`
                              : 'N/A'}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                            {row.avgDaysInWarehouse !== null
                              ? `${row.avgDaysInWarehouse.toFixed(0)} d`
                              : 'N/A'}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${getRotationBadgeClass(
                                row.rotationLabel,
                              )}`}
                            >
                              {row.rotationLabel}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Doughnut de equipo */}
            <section className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Distribución Comercializable por Equipo
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Unidades disponibles para la venta.
              </p>
              {rotationSummary.totalSellableUnits === 0 ? (
                <p className="mt-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Sin stock disponible para graficar.
                </p>
              ) : (
                <div className="relative mt-4 h-64 w-full">
                  <canvas
                    ref={inventoryCanvasRef}
                    data-testid="chart-inventory"
                    aria-label="Distribución de inventario por equipo"
                  />
                </div>
              )}
            </section>
          </div>

          {/* KPI 4: Análisis de Lotes Históricos con Tendencia de Costos y Flete */}
          <section
            data-testid="stats-batch-trend-section"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] space-y-4"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-5 w-5 text-amber-500" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Análisis de Lotes Históricos y Tendencia de Costos
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Variación porcentual del flete y costo landed por unidad a lo largo de tus compras.
                  </p>
                </div>
              </div>

              {batchCostTrend.hasEnoughData && (
                <div className="flex flex-wrap gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono-num font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200">
                    Flete prom.: {formatUSD(batchCostTrend.avgFreightPerUnit)}/ud
                    {batchCostTrend.overallFreightDeltaPct !== null && (
                      <span
                        className={
                          batchCostTrend.overallFreightDeltaPct > 0
                            ? 'text-red-500'
                            : 'text-emerald-500'
                        }
                      >
                        ({batchCostTrend.overallFreightDeltaPct > 0 ? '+' : ''}
                        {batchCostTrend.overallFreightDeltaPct.toFixed(1)}%)
                      </span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono-num font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200">
                    Landed prom.: {formatUSD(batchCostTrend.avgLandedUnitCost)}/ud
                    {batchCostTrend.overallLandedDeltaPct !== null && (
                      <span
                        className={
                          batchCostTrend.overallLandedDeltaPct > 0
                            ? 'text-red-500'
                            : 'text-emerald-500'
                        }
                      >
                        ({batchCostTrend.overallLandedDeltaPct > 0 ? '+' : ''}
                        {batchCostTrend.overallLandedDeltaPct.toFixed(1)}%)
                      </span>
                    )}
                  </span>
                </div>
              )}
            </div>

            {!batchCostTrend.hasEnoughData ? (
              <div
                data-testid="batch-trend-insufficient"
                className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-600 dark:border-slate-800 dark:bg-[#080E1C] dark:text-slate-400"
              >
                <strong className="text-slate-900 dark:text-white">
                  Sin datos suficientes
                </strong>{' '}
                — Se requieren al menos 2 lotes registrados para calcular la tendencia porcentual de flete y costo landed (actualmente: {batchCostTrend.points.length}).
              </div>
            ) : (
              <>
                <div className="relative h-56 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-[#080E1C]">
                  <canvas
                    ref={batchTrendCanvasRef}
                    aria-label="Tendencia de flete y costo landed por lote"
                  />
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-[#080E1C] dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2.5">Fecha</th>
                        <th className="px-3 py-2.5">Lote</th>
                        <th className="px-3 py-2.5">Envío</th>
                        <th className="px-3 py-2.5 text-right">Uds</th>
                        <th className="px-3 py-2.5 text-right">Flete / Ud</th>
                        <th className="px-3 py-2.5 text-right">Var. Flete</th>
                        <th className="px-3 py-2.5 text-right">Landed / Ud</th>
                        <th className="px-3 py-2.5 text-right">Var. Landed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                      {batchCostTrend.points.map((pt) => (
                        <tr key={pt.batchId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="font-mono-num px-3 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {pt.dateIso}
                          </td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">
                            {pt.referenceName}
                          </td>
                          <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400">
                            {pt.shippingType}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                            {pt.totalUnits}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right text-amber-600 dark:text-amber-300">
                            {formatUSD(pt.freightPerUnit)}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right">
                            {pt.freightDeltaPct === null ? (
                              <span className="text-slate-400">Base</span>
                            ) : (
                              <span
                                className={
                                  pt.freightDeltaPct > 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : pt.freightDeltaPct < 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-500'
                                }
                              >
                                {pt.freightDeltaPct > 0 ? '+' : ''}
                                {pt.freightDeltaPct.toFixed(1)}%
                              </span>
                            )}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right font-semibold text-blue-600 dark:text-blue-300">
                            {formatUSD(pt.landedUnitCost)}
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right">
                            {pt.landedDeltaPct === null ? (
                              <span className="text-slate-400">Base</span>
                            ) : (
                              <span
                                className={
                                  pt.landedDeltaPct > 0
                                    ? 'text-red-600 dark:text-red-400'
                                    : pt.landedDeltaPct < 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-500'
                                }
                              >
                                {pt.landedDeltaPct > 0 ? '+' : ''}
                                {pt.landedDeltaPct.toFixed(1)}%
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-MÓDULO 3: POR MODELO / TALLA                                     */}
      {/* ==================================================================== */}
      {activeTab === 'modelos' && (
        <div className="space-y-6" data-testid="stats-panel-modelos">
          {/* KPI 2: Rentabilidad por Categoría / Equipo / Liga */}
          <section
            data-testid="stats-profitability-section"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] space-y-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Rentabilidad por Equipo / Liga / Categoría
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Margen bruto FIFO menos comisión del 4% sobre margen bruto positivo.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-[#080E1C]">
                {(
                  [
                    { id: 'team', label: 'Equipo' },
                    { id: 'league', label: 'Liga' },
                    { id: 'version', label: 'Versión' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`profit-group-${opt.id}`}
                    onClick={() => setProfitGroupBy(opt.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      profitGroupBy === opt.id
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-[#080E1C] dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Grupo</th>
                    <th className="px-3 py-2.5 text-right">Uds</th>
                    <th className="px-3 py-2.5 text-right">Ingresos</th>
                    <th className="px-3 py-2.5 text-right">COGS FIFO</th>
                    <th className="px-3 py-2.5 text-right">Margen Bruto</th>
                    <th className="px-3 py-2.5 text-right">Com. 4%</th>
                    <th className="px-3 py-2.5 text-right">Utilidad Neta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {profitabilityRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                        Sin ventas registradas para este filtro de almacén y fechas.
                      </td>
                    </tr>
                  ) : (
                    profitabilityRows.map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">
                          {row.label}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                          {row.unitsSold}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-slate-900 dark:text-white">
                          {formatUSD(row.revenueUsd)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-slate-500 dark:text-slate-400">
                          {formatUSD(row.cogsUsd)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-blue-600 dark:text-blue-300">
                          {formatUSD(row.grossMarginUsd)} ({row.grossMarginPct.toFixed(1)}%)
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-amber-600 dark:text-amber-300">
                          {formatUSD(row.commission4PctUsd)}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                          {formatUSD(row.netProfitUsd)} ({row.netMarginPct.toFixed(1)}%)
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Ranking de Franelas y Tallas */}
          <section
            aria-labelledby="ranking-section-heading"
            data-testid="stats-ranking-section"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-blue-500" aria-hidden="true" />
                <h2
                  id="ranking-section-heading"
                  className="font-display text-base font-semibold text-slate-900 dark:text-white"
                >
                  Ranking de Franelas y Tallas Más Vendidas
                </h2>
              </div>
              <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                {ranking.totalUnitsSold} uds · {formatUSD(ranking.totalRevenueUsd)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full min-w-[460px] text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-[#080E1C] dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Modelo / Versión</th>
                      <th className="px-3 py-2.5 text-right">Uds</th>
                      <th className="px-3 py-2.5 w-32">% Partic.</th>
                      <th className="px-3 py-2.5 text-right">Ingresos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                    {ranking.topModels.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                          Sin ventas registradas en este período.
                        </td>
                      </tr>
                    ) : (
                      ranking.topModels.slice(0, 10).map((row, idx) => (
                        <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="font-mono-num px-3 py-2.5 text-slate-400">{idx + 1}</td>
                          <td className="px-3 py-2.5">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {row.modelLabel}
                            </span>
                            <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {row.version}
                            </span>
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right font-bold text-slate-900 dark:text-white">
                            {row.unitsSold}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full bg-blue-500"
                                  style={{ width: `${Math.min(100, row.pct)}%` }}
                                />
                              </div>
                              <span className="font-mono-num w-10 text-right text-[11px] font-semibold text-blue-600 dark:text-blue-300">
                                {row.pct.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="font-mono-num px-3 py-2.5 text-right text-emerald-600 dark:text-emerald-300">
                            {formatUSD(row.revenueUsd)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#080E1C] space-y-3">
                {ranking.sizeRanking.map((sz) => (
                  <div key={sz.size} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Talla {sz.size}
                      </span>
                      <span className="font-mono-num text-slate-600 dark:text-slate-300">
                        <strong className="text-slate-900 dark:text-white">
                          {sz.unitsSold} uds
                        </strong>{' '}
                        <span className="text-blue-600 dark:text-blue-300">
                          ({sz.pct.toFixed(1)}%)
                        </span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-500"
                        style={{ width: `${Math.min(100, sz.pct)}%` }}
                      />
                    </div>
                  </div>
                ))}
                <div className="relative mt-4 h-36 w-full border-t border-slate-200 pt-3 dark:border-slate-800">
                  <canvas
                    ref={sizeRankingCanvasRef}
                    aria-label="Gráfico de tallas más vendidas"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Historial de Precios y Costos por Modelo */}
          <section
            aria-labelledby="cost-history-heading"
            data-testid="stats-cost-history-section"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] space-y-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2
                  id="cost-history-heading"
                  className="font-display text-base font-semibold text-slate-900 dark:text-white"
                >
                  Evolución de Precios y Costos por Modelo
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Costo importado landed frente a precio de venta y margen real.
                </p>
              </div>
              <select
                aria-label="Seleccionar modelo para historial de costos"
                value={effectiveModelKey}
                onChange={(e) => setSelectedModelKey(e.target.value)}
                className="w-full sm:w-auto sm:min-w-[240px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-[#080E1C] dark:text-white"
              >
                {availableModels.length === 0 ? (
                  <option value="">Sin modelos registrados</option>
                ) : (
                  availableModels.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.model} ({opt.version})
                    </option>
                  ))
                )}
              </select>
            </div>

            {!modelCostHistory ? (
              <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                Registra compras o inventario para visualizar el historial de precios y costos por modelo.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#080E1C]">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Último Costo Landed
                    </span>
                    <p className="font-mono-num mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
                      {formatUSD(modelCostHistory.lastLandedCost)}
                    </p>
                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                      {modelCostHistory.costDeltaUsd > 0 ? (
                        <TrendingUp className="h-3 w-3 text-amber-500" aria-hidden="true" />
                      ) : modelCostHistory.costDeltaUsd < 0 ? (
                        <TrendingDown className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                      ) : null}
                      Var: {modelCostHistory.costDeltaPct}%
                    </span>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#080E1C]">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Costo Prom. Import.
                    </span>
                    <p className="font-mono-num mt-0.5 text-lg font-bold text-blue-600 dark:text-blue-300">
                      {formatUSD(modelCostHistory.avgLandedCost)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#080E1C]">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Precio Venta Prom.
                    </span>
                    <p className="font-mono-num mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
                      {formatUSD(modelCostHistory.realAvgSalePrice)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      Margen Unitario Real
                    </span>
                    <p className="font-mono-num mt-0.5 text-lg font-bold text-emerald-700 dark:text-emerald-300">
                      {formatUSD(modelCostHistory.currentMarginUsd)} ({modelCostHistory.currentMarginPct.toFixed(1)}%)
                    </p>
                  </div>
                </div>

                {modelCostHistory.entries.length > 0 && (
                  <div className="relative h-52 w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-[#080E1C]">
                    <canvas
                      ref={costHistoryCanvasRef}
                      aria-label="Evolución de costo landed frente a precio de venta"
                    />
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-MÓDULO 4: RENDIMIENTO COMERCIAL Y COMISIONES (4%)                */}
      {/* ==================================================================== */}
      {activeTab === 'comercial' && (
        <div className="space-y-6" data-testid="stats-panel-comercial">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {detailedSellerStats.map((row) => (
              <article
                key={row.sellerKey}
                data-testid={`seller-card-${row.sellerKey}`}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526]"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {row.label}
                  </h3>
                  <span className="font-mono-num rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {row.salesCount} {row.salesCount === 1 ? 'venta' : 'ventas'} · {row.unitsSold} uds
                  </span>
                </div>

                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-blue-500"
                    style={{
                      width: `${Math.min(100, (row.revenueUsd / maxSellerRev) * 100)}%`,
                    }}
                  />
                </div>

                <div className="mt-3 flex items-baseline justify-between border-t border-slate-200 pt-3 dark:border-slate-800/80">
                  <div>
                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                      Total Vendido ({row.revenueSharePct.toFixed(1)}%)
                    </span>
                    <span className="font-mono-num text-lg font-bold text-slate-900 dark:text-white">
                      {formatUSD(row.revenueUsd)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                      Comisión 4%
                    </span>
                    <span className="font-mono-num text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {formatUSD(row.commission4PctPeriodUsd)}
                    </span>
                  </div>
                </div>
                {row.accumulatedFundCommissionUsd !== null && (
                  <p className="mt-1.5 text-right text-[10px] text-slate-500 dark:text-slate-400">
                    Saldo fondo Capa 2:{' '}
                    <strong className="font-mono-num text-emerald-600 dark:text-emerald-400">
                      {formatUSD(row.accumulatedFundCommissionUsd)}
                    </strong>
                  </p>
                )}
              </article>
            ))}
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] space-y-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Comparativa de Ventas y Comisión 4% (sobre Margen Bruto)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Desglose filtrado por almacén y período activo.
                </p>
              </div>
              <span className="font-mono-num text-xs text-slate-600 dark:text-slate-300">
                Total Comisiones período:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {formatUSD(periodTotals.commission4)}
                </strong>
              </span>
            </div>

            <div className="relative h-64 w-full">
              <canvas
                ref={sellerComparisonCanvasRef}
                data-testid="chart-seller-comparison"
                aria-label="Comparativa de ventas y comisiones por vendedor"
              />
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full min-w-[660px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-[#080E1C] dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Vendedor</th>
                    <th className="px-3 py-2.5 text-right">Ventas</th>
                    <th className="px-3 py-2.5 text-right">Uds</th>
                    <th className="px-3 py-2.5 text-right">Ingresos</th>
                    <th className="px-3 py-2.5 text-right">Ticket Prom.</th>
                    <th className="px-3 py-2.5 text-right">Margen Bruto</th>
                    <th className="px-3 py-2.5 text-right">Comisión 4%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {detailedSellerStats.map((row) => (
                    <tr key={row.sellerKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">
                        {row.label}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                        {row.salesCount}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                        {row.unitsSold}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right font-semibold text-blue-600 dark:text-blue-300">
                        {formatUSD(row.revenueUsd)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                        {formatUSD(row.avgTicketUsd)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-slate-700 dark:text-slate-200">
                        {formatUSD(row.grossMarginUsd)}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                        {formatUSD(row.commission4PctPeriodUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
