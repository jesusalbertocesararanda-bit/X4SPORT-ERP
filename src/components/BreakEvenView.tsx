import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Package,
  Plane,
  RotateCcw,
  Scale,
  Ship,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import type {
  InventoryItem,
  MatrixConfigParams,
  OperatingExpenseRecord,
  SaleRecord,
} from '../types/erp';
import {
  COMPARISON_SCENARIOS,
  computeBreakEvenThresholds,
  computeHistoricalCumulativeContribution,
  computePayback,
  computeUnitEconomics,
  computeWeightedStockFifoCost,
  DEFAULT_AIR_FIFO_COST,
  DEFAULT_MARITIME_FIFO_COST,
  DEFAULT_REFERENCE_CAPITAL_BASE_USD,
  DEFAULT_SIMULATOR_FIXED_COSTS,
  DEFAULT_SIMULATOR_PRICE,
  normalizeMatrixRates,
  sanitizeNonNegative,
  summarizeBreakEvenPeriod,
  type BreakEvenPeriod,
} from '../utils/breakEven';
import { formatUSD } from '../utils/finance';

export interface BreakEvenViewProps {
  sales?: readonly SaleRecord[];
  operatingExpenses?: readonly OperatingExpenseRecord[];
  inventory?: readonly InventoryItem[];
  matrixParams?: Partial<MatrixConfigParams> | null;
}

const PERIOD_OPTIONS: Array<{ id: BreakEvenPeriod; label: string }> = [
  { id: 'month', label: 'Este mes' },
  { id: '30d', label: 'Últimos 30 días' },
  { id: 'all', label: 'Todo el historial' },
];

const PAYBACK_REFERENCE_CARDS = [
  {
    id: 'pb-maritime',
    label: 'Player $20 · Marítimo',
    subtitle: 'L1 FIFO $7.12',
    price: 20,
    fifoCost: 7.12,
    accentClass: 'text-emerald-400',
    borderClass: 'border-emerald-500/25',
  },
  {
    id: 'pb-air',
    label: 'Player $20 · Aéreo',
    subtitle: 'L1 FIFO $14.35',
    price: 20,
    fifoCost: 14.35,
    accentClass: 'text-sky-400',
    borderClass: 'border-sky-500/25',
  },
  {
    id: 'pb-combo',
    label: 'Combo 3x $15/ud · Marítimo',
    subtitle: 'L1 FIFO $7.12',
    price: 15,
    fifoCost: 7.12,
    accentClass: 'text-blue-400',
    borderClass: 'border-blue-500/25',
  },
] as const;

function formatPct(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function BreakEvenView({
  sales = [],
  operatingExpenses = [],
  inventory,
  matrixParams,
}: BreakEvenViewProps) {
  const [period, setPeriod] = useState<BreakEvenPeriod>('month');

  // Estado local nullable/override para no quedar estancado si Firebase hidrata tarde
  const [fixedOverride, setFixedOverride] = useState<string | null>(null);
  const [priceOverride, setPriceOverride] = useState<string | null>(null);
  const [fifoInput, setFifoInput] = useState<string>(
    DEFAULT_AIR_FIFO_COST.toFixed(2),
  );
  const [capitalInput, setCapitalInput] = useState<string>(
    DEFAULT_REFERENCE_CAPITAL_BASE_USD.toFixed(2),
  );

  const rates = useMemo(
    () => normalizeMatrixRates(matrixParams),
    [matrixParams],
  );

  const summary = useMemo(
    () =>
      summarizeBreakEvenPeriod({
        sales,
        operatingExpenses,
        period,
        rates,
      }),
    [sales, operatingExpenses, period, rates],
  );

  const weightedStockFifo = useMemo(
    () => computeWeightedStockFifoCost(inventory),
    [inventory],
  );

  const cumulativeContribution = useMemo(
    () => computeHistoricalCumulativeContribution(sales),
    [sales],
  );

  // Valores efectivos del simulador
  const defaultSimFixed =
    summary.gastosOperativosPeriodo > 0
      ? summary.gastosOperativosPeriodo
      : DEFAULT_SIMULATOR_FIXED_COSTS;
  const defaultSimPrice =
    summary.ticketPromedioUnidad > 0
      ? summary.ticketPromedioUnidad
      : DEFAULT_SIMULATOR_PRICE;

  const fixedDisplayValue =
    fixedOverride !== null ? fixedOverride : String(defaultSimFixed);
  const priceDisplayValue =
    priceOverride !== null ? priceOverride : String(defaultSimPrice);

  const simFixedCosts = sanitizeNonNegative(fixedDisplayValue);
  const simPrice = sanitizeNonNegative(priceDisplayValue);
  const simFifoCost = sanitizeNonNegative(fifoInput);
  const hasSimOverride = fixedOverride !== null || priceOverride !== null;

  const simEconomics = useMemo(
    () => computeUnitEconomics(simPrice, simFifoCost, rates),
    [simPrice, simFifoCost, rates],
  );

  const simThresholds = useMemo(
    () =>
      computeBreakEvenThresholds(
        simFixedCosts,
        simEconomics,
        rates.operatingFundRate,
      ),
    [simFixedCosts, simEconomics, rates.operatingFundRate],
  );

  // Escenarios comparativos en vivo usando el gasto fijo del simulador
  const scenarioRows = useMemo(
    () =>
      COMPARISON_SCENARIOS.map((sc) => {
        const econ = computeUnitEconomics(sc.price, sc.fifoCost, rates);
        const thresholds = computeBreakEvenThresholds(
          simFixedCosts,
          econ,
          rates.operatingFundRate,
        );
        return {
          ...sc,
          econ,
          thresholds,
          mcPctDisplay: econ.contributionMarginPct * 100,
        };
      }),
    [simFixedCosts, rates],
  );

  // Payback independiente del equilibrio mensual
  const capitalBase = sanitizeNonNegative(capitalInput);
  const paybackOverall = useMemo(
    () => computePayback(capitalBase, cumulativeContribution, simEconomics),
    [capitalBase, cumulativeContribution, simEconomics],
  );

  const paybackCards = useMemo(
    () =>
      PAYBACK_REFERENCE_CARDS.map((card) => {
        const econ = computeUnitEconomics(card.price, card.fifoCost, rates);
        const pb = computePayback(capitalBase, cumulativeContribution, econ);
        return { ...card, pb };
      }),
    [capitalBase, cumulativeContribution, rates],
  );

  const progressClampedPct =
    summary.coberturaPct === null
      ? 0
      : Math.min(100, Math.max(0, summary.coberturaPct));

  const paybackClampedPct =
    paybackOverall.porcentajeRecuperado === null
      ? 0
      : Math.min(100, Math.max(0, paybackOverall.porcentajeRecuperado));

  const isOnOrAboveBreakEven =
    summary.gastosOperativosPeriodo > 0 &&
    summary.contribucionNetaPeriodo >= summary.gastosOperativosPeriodo;

  return (
    <div className="space-y-6" data-testid="break-even-view">
      {/* Encabezado + Bloque 1: Equilibrio Operativo del Período */}
      <section
        aria-labelledby="break-even-period-heading"
        className="rounded-2xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 shadow-xl space-y-5"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="break-even-period-heading"
                className="font-display flex items-center gap-2 text-lg sm:text-xl font-bold text-white"
              >
                <Scale className="h-5 w-5 text-blue-400 shrink-0" aria-hidden="true" />
                Punto de Equilibrio
              </h2>

              {summary.gastosOperativosPeriodo === 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
                  Sin gastos fijos registrados
                </span>
              ) : isOnOrAboveBreakEven ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Sobre el equilibrio (+{formatUSD(summary.excedenteContribucion)})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {summary.faltanteVentasUsd !== null &&
                  summary.faltanteUnidades !== null
                    ? `Faltan ${formatUSD(summary.faltanteVentasUsd)} de venta (~${summary.faltanteUnidades} franelas)`
                    : `Faltan ${formatUSD(summary.faltanteContribucion)} de margen`}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Análisis 100% de solo lectura con tasas activas: L2 comisión{' '}
              <span className="font-mono-num text-slate-300">
                {rates.commissionPctLabel}%
              </span>{' '}
              · L3 fondo operativo{' '}
              <span className="font-mono-num text-slate-300">
                {rates.operatingFundPctLabel}%
              </span>
              .
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Período de análisis de equilibrio"
            className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-800 bg-[#080E1C] p-1 shrink-0"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPeriod(opt.id)}
                  className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {summary.includesHistoricalBaseExpense && (
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <span>
              <strong>Aviso histórico:</strong> esta vista incluye el registro
              base <code className="font-mono-num">exp-hist-base</code>, que
              puede contener fletes de importación ya sumados dentro del costo
              FIFO (<code className="font-mono-num">L1</code>).
            </span>
          </div>
        )}

        {/* 3 Tarjetas KPI */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* KPI 1: Punto de equilibrio (ventas) */}
          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Punto de equilibrio (ventas)
            </p>
            {summary.gastosOperativosPeriodo === 0 ? (
              <>
                <p className="font-mono-num text-2xl font-bold text-white">
                  {formatUSD(0)}
                </p>
                <p className="text-xs text-slate-400">
                  No hay gastos fijos cargados en {summary.periodLabel.toLowerCase()}.
                </p>
              </>
            ) : summary.unidadesPeriodo === 0 ? (
              <>
                <p className="font-mono-num text-xl font-bold text-slate-300">
                  Sin ventas en este período
                </p>
                <p className="text-xs text-slate-400">
                  Gastos del período:{' '}
                  <span className="font-mono-num text-slate-200">
                    {formatUSD(summary.gastosOperativosPeriodo)}
                  </span>
                </p>
              </>
            ) : (
              <>
                <p className="font-mono-num text-2xl font-bold text-white">
                  {summary.equilibrioVentasUsd !== null
                    ? formatUSD(summary.equilibrioVentasUsd)
                    : '—'}
                </p>
                <p className="text-xs text-slate-300">
                  {summary.equilibrioUnidades !== null
                    ? `~${summary.equilibrioUnidades} franelas`
                    : 'Sin margen positivo'}{' '}
                  ·{' '}
                  <span className="font-mono-num text-blue-400">
                    MC {formatPct(summary.mcPctPeriodo * 100)}
                  </span>
                </p>
              </>
            )}
          </div>

          {/* KPI 2: Avance del período */}
          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Avance del período
              </p>
              <span
                className={`font-mono-num text-xs font-bold ${
                  summary.coberturaPct === null
                    ? 'text-slate-400'
                    : summary.coberturaPct >= 100
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                }`}
              >
                {formatPct(summary.coberturaPct)}
              </span>
            </div>
            <p className="font-mono-num text-2xl font-bold text-white">
              {formatUSD(summary.contribucionNetaPeriodo)}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {formatUSD(summary.gastosOperativosPeriodo)}
              </span>
            </p>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
              aria-hidden="true"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  summary.coberturaPct !== null && summary.coberturaPct >= 100
                    ? 'bg-emerald-500'
                    : 'bg-amber-500'
                }`}
                style={{ width: `${progressClampedPct}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-400">
              {summary.gastosOperativosPeriodo === 0
                ? `${summary.unidadesPeriodo} uds vendidas · ${formatUSD(summary.ventasPeriodo)} facturados`
                : isOnOrAboveBreakEven
                  ? `Excedente de contribución: +${formatUSD(summary.excedenteContribucion)}`
                  : `Faltante de margen: ${formatUSD(summary.faltanteContribucion)}`}
            </p>
          </div>

          {/* KPI 3: Meta autosuficiente L3 */}
          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-4 space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Meta autosuficiente L3 ({rates.operatingFundPctLabel}%)
            </p>
            <p className="font-mono-num text-2xl font-bold text-sky-400">
              {summary.metaL3VentasUsd !== null
                ? formatUSD(summary.metaL3VentasUsd)
                : summary.gastosOperativosPeriodo === 0
                  ? formatUSD(0)
                  : '—'}
            </p>
            <p className="text-xs text-slate-300">
              {summary.metaL3Unidades !== null
                ? `~${summary.metaL3Unidades} franelas`
                : summary.gastosOperativosPeriodo === 0
                  ? '0 franelas'
                  : 'No alcanzable con L3/MC actual'}{' '}
              · L3 real:{' '}
              <span className="font-mono-num text-white">
                {formatUSD(summary.l3GeneradoPeriodo)}
              </span>{' '}
              / {formatUSD(summary.gastosOperativosPeriodo)}
            </p>
            <p className="text-[11px] text-slate-400">
              Para cubrir gastos sin tocar L4a Reinversión.
            </p>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          Incluye ventas facturadas no anuladas (contado y CxC).
          {summary.unidadesPeriodo > 0 && (
            <>
              {' '}
              Ticket prom.{' '}
              <span className="font-mono-num text-slate-300">
                {formatUSD(summary.ticketPromedioUnidad)}
              </span>{' '}
              · MC prom.{' '}
              <span className="font-mono-num text-slate-300">
                {formatUSD(summary.mcPromedioUnidad)}/ud
              </span>
              .
            </>
          )}
        </p>
      </section>

      {/* Bloque 2: Simulador "¿Qué pasaría si...?" */}
      <section
        aria-labelledby="break-even-sim-heading"
        className="rounded-2xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 shadow-xl space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3
              id="break-even-sim-heading"
              className="font-display flex items-center gap-2 text-base font-bold text-white"
            >
              <SlidersHorizontal
                className="h-4 w-4 text-sky-400 shrink-0"
                aria-hidden="true"
              />
              Simulador &ldquo;¿Qué pasaría si...?&rdquo;
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Ajusta gasto fijo, precio y costo FIFO en memoria local (no altera
              el ERP).
            </p>
          </div>

          {hasSimOverride && (
            <button
              type="button"
              onClick={() => {
                setFixedOverride(null);
                setPriceOverride(null);
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#080E1C] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Usar datos del período
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="be-sim-fixed"
              className="mb-1 block text-[11px] font-medium text-slate-300"
            >
              Gasto fijo mensual (USDT)
            </label>
            <input
              id="be-sim-fixed"
              type="number"
              min="0"
              step="0.01"
              value={fixedDisplayValue}
              onChange={(e) => setFixedOverride(e.target.value)}
              className="font-mono-num w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="be-sim-price"
              className="mb-1 block text-[11px] font-medium text-slate-300"
            >
              Precio promedio (USDT)
            </label>
            <input
              id="be-sim-price"
              type="number"
              min="0"
              step="0.01"
              value={priceDisplayValue}
              onChange={(e) => setPriceOverride(e.target.value)}
              className="font-mono-num w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="be-sim-fifo"
              className="block text-[11px] font-medium text-slate-300"
            >
              Costo FIFO unitario (USDT)
            </label>
            <input
              id="be-sim-fifo"
              type="number"
              min="0"
              step="0.01"
              value={fifoInput}
              onChange={(e) => setFifoInput(e.target.value)}
              className="font-mono-num w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFifoInput(DEFAULT_AIR_FIFO_COST.toFixed(2))}
                className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-slate-700 bg-[#080E1C] px-2 py-1 text-[10px] font-semibold text-slate-300 transition-colors hover:border-sky-500/50 hover:text-white"
              >
                <Plane className="h-3 w-3 text-sky-400" aria-hidden="true" />
                Aéreo ($14.35)
              </button>
              <button
                type="button"
                onClick={() =>
                  setFifoInput(DEFAULT_MARITIME_FIFO_COST.toFixed(2))
                }
                className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-slate-700 bg-[#080E1C] px-2 py-1 text-[10px] font-semibold text-slate-300 transition-colors hover:border-emerald-500/50 hover:text-white"
              >
                <Ship className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                Marítimo ($7.12)
              </button>
              <button
                type="button"
                disabled={weightedStockFifo === null || weightedStockFifo <= 0}
                onClick={() => {
                  if (weightedStockFifo !== null && weightedStockFifo > 0) {
                    setFifoInput(weightedStockFifo.toFixed(2));
                  }
                }}
                title={
                  weightedStockFifo !== null
                    ? `Usar costo FIFO ponderado actual: ${formatUSD(weightedStockFifo)}`
                    : 'Sin stock disponible con costo FIFO válido'
                }
                className="inline-flex min-h-[28px] items-center gap-1 rounded-md border border-slate-700 bg-[#080E1C] px-2 py-1 text-[10px] font-semibold text-slate-300 transition-colors hover:border-blue-500/50 hover:text-white disabled:opacity-40 disabled:pointer-events-none"
              >
                <Package className="h-3 w-3 text-blue-400" aria-hidden="true" />
                {weightedStockFifo !== null
                  ? `Stock real (${formatUSD(weightedStockFifo)})`
                  : 'Stock real (N/D)'}
              </button>
            </div>
          </div>
        </div>

        {simEconomics.contributionMargin <= 0 && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
            <span>
              Con precio {formatUSD(simPrice)} y costo FIFO{' '}
              {formatUSD(simFifoCost)}, el margen de contribución es $0.00 (no
              aporta para cubrir gastos fijos).
            </span>
          </div>
        )}

        {/* Tira de resultados en vivo */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
              MC / franela
            </p>
            <p className="font-mono-num mt-1 text-base font-bold text-white">
              {formatUSD(simEconomics.contributionMargin)}
            </p>
            <p className="font-mono-num text-[11px] text-slate-400">
              {formatPct(simEconomics.contributionMarginPct * 100)} · L2{' '}
              {formatUSD(simEconomics.commissionL2)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
              Equilibrio contable
            </p>
            <p className="font-mono-num mt-1 text-base font-bold text-emerald-400">
              {simThresholds.unidades !== null
                ? `${simThresholds.unidades} uds`
                : 'No alcanza'}
            </p>
            <p className="font-mono-num text-[11px] text-slate-400">
              {simThresholds.ventasUnidadesUsd !== null
                ? `Enteras: ${formatUSD(simThresholds.ventasUnidadesUsd)}`
                : 'Sin MC positivo'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
              Ventas mínimas (USDT)
            </p>
            <p className="font-mono-num mt-1 text-base font-bold text-white">
              {simThresholds.ventasUsd !== null
                ? formatUSD(simThresholds.ventasUsd)
                : '—'}
            </p>
            <p className="text-[10px] text-slate-400">
              {simThresholds.ventasUsd !== null &&
              simThresholds.ventasUnidadesUsd !== null &&
              Math.abs(
                simThresholds.ventasUnidadesUsd - simThresholds.ventasUsd,
              ) > 0.01
                ? 'Teórico (antes de redondear uds)'
                : 'Exacto'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
              Meta L3 ({rates.operatingFundPctLabel}%)
            </p>
            <p className="font-mono-num mt-1 text-base font-bold text-sky-400">
              {simThresholds.unidadesL3 !== null
                ? `${simThresholds.unidadesL3} uds`
                : 'No alcanza'}
            </p>
            <p className="font-mono-num text-[11px] text-slate-400">
              {simThresholds.ventasL3Usd !== null
                ? formatUSD(simThresholds.ventasL3Usd)
                : 'Sin aporte L3'}
            </p>
          </div>
        </div>
      </section>

      {/* Bloque 3: Comparativa Aéreo vs. Marítimo vs. Combo */}
      <section
        aria-labelledby="break-even-comp-heading"
        className="rounded-2xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 shadow-xl space-y-4"
      >
        <div>
          <h3
            id="break-even-comp-heading"
            className="font-display flex items-center gap-2 text-base font-bold text-white"
          >
            <TrendingUp
              className="h-4 w-4 text-emerald-400 shrink-0"
              aria-hidden="true"
            />
            Comparativa: Aéreo vs. Marítimo vs. Combo
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Calculada en vivo con el gasto fijo del simulador (
            <span className="font-mono-num text-slate-200">
              {formatUSD(simFixedCosts)}/mes
            </span>
            ), L2 {rates.commissionPctLabel}% y L3 {rates.operatingFundPctLabel}
            %.
          </p>
        </div>

        {/* Escritorio: tabla compacta */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="p-3">Modalidad</th>
                <th className="p-3 text-right">Precio</th>
                <th className="p-3 text-right">L1 FIFO</th>
                <th className="p-3 text-right">
                  L2 ({rates.commissionPctLabel}%)
                </th>
                <th className="p-3 text-right">MC/ud (%)</th>
                <th className="p-3 text-right">Equil. (uds)</th>
                <th className="p-3 text-right">Meta L3 (uds)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {scenarioRows.map((row) => {
                const isZero = row.econ.contributionMargin <= 0;
                const isHigh = row.mcPctDisplay >= 45;
                const isLow = !isZero && row.mcPctDisplay < 10;
                return (
                  <tr key={row.id} className="hover:bg-slate-800/40">
                    <td className="p-3 font-semibold text-white">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{row.label}</span>
                        {isZero && (
                          <span className="rounded border border-red-500/35 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">
                            No aporta
                          </span>
                        )}
                        {isHigh && (
                          <span className="rounded border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            Alta eficiencia
                          </span>
                        )}
                        {isLow && (
                          <span className="rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            Margen bajo
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 text-right font-mono-num text-slate-200">
                      {formatUSD(row.price)}
                    </td>
                    <td className="p-3 text-right font-mono-num text-slate-300">
                      {formatUSD(row.fifoCost)}
                    </td>
                    <td className="p-3 text-right font-mono-num text-slate-400">
                      {formatUSD(row.econ.commissionL2)}
                    </td>
                    <td
                      className={`p-3 text-right font-mono-num font-semibold ${
                        isZero
                          ? 'text-red-400'
                          : isHigh
                            ? 'text-emerald-400'
                            : isLow
                              ? 'text-amber-400'
                              : 'text-white'
                      }`}
                    >
                      {formatUSD(row.econ.contributionMargin)}{' '}
                      <span className="text-[10px] opacity-80">
                        ({formatPct(row.mcPctDisplay)})
                      </span>
                    </td>
                    <td className="p-3 text-right font-mono-num font-bold text-white">
                      {row.thresholds.unidades !== null
                        ? row.thresholds.unidades
                        : '—'}
                    </td>
                    <td className="p-3 text-right font-mono-num font-bold text-sky-400">
                      {row.thresholds.unidadesL3 !== null
                        ? row.thresholds.unidadesL3
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Móvil (< sm): tarjetas apiladas limpias */}
        <div className="space-y-2.5 sm:hidden">
          {scenarioRows.map((row) => {
            const isZero = row.econ.contributionMargin <= 0;
            const isHigh = row.mcPctDisplay >= 45;
            const isLow = !isZero && row.mcPctDisplay < 10;
            return (
              <div
                key={row.id}
                className="rounded-xl border border-slate-800 bg-[#080E1C] p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    {row.label}
                  </span>
                  {isZero ? (
                    <span className="shrink-0 rounded border border-red-500/35 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">
                      No aporta
                    </span>
                  ) : isHigh ? (
                    <span className="shrink-0 rounded border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Alta
                    </span>
                  ) : isLow ? (
                    <span className="shrink-0 rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                      Baja
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <p className="text-slate-400">Precio / L1</p>
                    <p className="font-mono-num text-slate-200">
                      {formatUSD(row.price)} / {formatUSD(row.fifoCost)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">MC/ud</p>
                    <p
                      className={`font-mono-num font-semibold ${
                        isZero
                          ? 'text-red-400'
                          : isHigh
                            ? 'text-emerald-400'
                            : isLow
                              ? 'text-amber-400'
                              : 'text-white'
                      }`}
                    >
                      {formatUSD(row.econ.contributionMargin)} (
                      {formatPct(row.mcPctDisplay, 0)})
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-slate-400">Eq. / L3</p>
                    <p className="font-mono-num font-bold text-white">
                      {row.thresholds.unidades !== null
                        ? row.thresholds.unidades
                        : '—'}{' '}
                      /{' '}
                      <span className="text-sky-400">
                        {row.thresholds.unidadesL3 !== null
                          ? row.thresholds.unidadesL3
                          : '—'}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bloque 4: Recuperación de Capital (Payback) */}
      <section
        aria-labelledby="break-even-payback-heading"
        className="rounded-2xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 shadow-xl space-y-5"
      >
        <div className="border-b border-slate-800 pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3
              id="break-even-payback-heading"
              className="font-display text-base font-bold text-white"
            >
              Recuperación de Capital (Payback)
            </h3>
            {paybackOverall.isRecovered && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Capital recuperado
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Independiente del equilibrio mensual: mide el retorno acumulado
            sobre el capital aportado.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-5 space-y-1">
            <label
              htmlFor="be-capital-base"
              className="block text-[11px] font-medium text-slate-300"
            >
              Capital base referencial (USDT)
            </label>
            <input
              id="be-capital-base"
              type="number"
              min="0"
              step="0.01"
              value={capitalInput}
              onChange={(e) => setCapitalInput(e.target.value)}
              className="font-mono-num w-full min-h-[40px] rounded-lg border border-slate-700 bg-[#070D19] px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
            />
            <p className="text-[11px] text-slate-400">
              Ref. socios: Jesús $1,112.92 · Josué $838.62 · Gabriel $122.76 —
              editable en pantalla, no altera el ERP.
            </p>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-[#080E1C] p-4 space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Contribución neta acumulada histórica
                </p>
                <p className="font-mono-num text-xl font-bold text-white">
                  {formatUSD(paybackOverall.contribucionAcumulada)}{' '}
                  <span className="text-xs font-normal text-slate-400">
                    de {formatUSD(paybackOverall.capitalBase)}
                  </span>
                </p>
              </div>
              <span className="font-mono-num text-lg font-bold text-blue-400">
                {formatPct(paybackOverall.porcentajeRecuperado)}
              </span>
            </div>

            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800"
              aria-hidden="true"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  paybackOverall.isRecovered ? 'bg-emerald-500' : 'bg-blue-500'
                }`}
                style={{ width: `${paybackClampedPct}%` }}
              />
            </div>

            <p className="text-xs text-slate-300">
              {paybackOverall.isRecovered
                ? 'Se ha cubierto el 100% del capital base referencial.'
                : paybackOverall.capitalBase === 0
                  ? 'Ingresa un capital base mayor a $0.00 para calcular el avance.'
                  : `Restante por recuperar: ${formatUSD(paybackOverall.capitalRestante)}`}
            </p>
          </div>
        </div>

        {/* 3 mini-tarjetas de referencia */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {paybackCards.map((card) => (
            <div
              key={card.id}
              className={`rounded-xl border ${card.borderClass} bg-[#080E1C] p-3.5 space-y-1`}
            >
              <p className="text-xs font-semibold text-white">{card.label}</p>
              <p className="text-[11px] text-slate-400">{card.subtitle}</p>
              <p className={`font-mono-num text-xl font-bold ${card.accentClass}`}>
                {card.pb.unidadesRestantes !== null
                  ? `${card.pb.unidadesRestantes} uds`
                  : '—'}
              </p>
              <p className="font-mono-num text-[11px] text-slate-300">
                {card.pb.ventasRestantesUsd !== null
                  ? `Equiv. ${formatUSD(card.pb.ventasRestantesUsd)}`
                  : 'Ingresa capital > $0.00'}
              </p>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-slate-400">
          Se calcula con la contribución neta acumulada de ventas (tras L1 y
          L2), sin restar <code className="font-mono-num">exp-hist-base</code>.
          En ventas &lsquo;Sin Asignar&rsquo;, la porción L2 permanece dentro de
          L4a Reinversión.
        </p>
      </section>
    </div>
  );
}
