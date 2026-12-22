import assert from 'node:assert/strict';
import test from 'node:test';
import type { InventoryItem, OperatingExpenseRecord, SaleRecord } from '../types/erp';
import {
  ceilSafe,
  computeBreakEvenThresholds,
  computeHistoricalCumulativeContribution,
  computePayback,
  computeUnitEconomics,
  computeWeightedStockFifoCost,
  DEFAULT_REFERENCE_CAPITAL_BASE_USD,
  HISTORICAL_BASE_EXPENSE_ID,
  normalizeMatrixRates,
  parseLocalDateKey,
  sanitizeNonNegative,
  summarizeBreakEvenPeriod,
} from './breakEven';

const DEFAULT_RATES = { commissionRate: 0.04, operatingFundRate: 0.1 };

function makeSale(overrides: Partial<SaleRecord> = {}): SaleRecord {
  const finalPrice = overrides.finalPrice ?? 20;
  const netProfit = overrides.breakdown?.netProfit ?? 12.08;
  return {
    id: overrides.id ?? 'sale-1',
    skuId: 'sku-1',
    modelLabel: 'Real Madrid Local',
    team: 'Real Madrid',
    version: 'Player',
    size: 'M',
    quantity: overrides.quantity ?? 1,
    unitCogs: 7.12,
    finalPrice,
    customerName: 'Cliente',
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
    paymentMethod: 'Zelle',
    createdAt: overrides.createdAt ?? '2026-12-01T12:00:00.000Z',
    saleDate: overrides.saleDate,
    voided: overrides.voided,
    items: overrides.items,
    breakdown: overrides.breakdown ?? {
      grossRevenue: finalPrice,
      layer1CostRecovery: 7.12,
      grossProfit: 12.88,
      layer2Commission: 0.8,
      layer2ToReinvestment: 0,
      netProfit,
      layer3OperatingFund: Math.round(netProfit * 0.1 * 100) / 100,
      remainingNetProfit: Math.round(netProfit * 0.9 * 100) / 100,
      layer4GrowthReinvestment: 0,
      layer4TotalDividends: 0,
      partnerSplits: { Jesús: 0, Josué: 0, Gabriel: 0 },
    },
  };
}

test('Player $20 aéreo ($14.35), marítimo ($7.12) y combo 3x $15/ud marítimo con $100 fijos', () => {
  // Aéreo: L1 $14.35, L2 $0.80 -> MC $4.85; $100 -> 21 contable, 207 L3 (usando 0.485 sin redondear)
  const airEcon = computeUnitEconomics(20, 14.35, DEFAULT_RATES);
  assert.equal(airEcon.grossProfit, 5.65);
  assert.equal(airEcon.commissionL2, 0.8);
  assert.equal(airEcon.contributionMargin, 4.85);
  assert.equal(airEcon.l3PerUnitExact, 4.85 * 0.1);
  const airTh = computeBreakEvenThresholds(100, airEcon, 0.1);
  assert.equal(airTh.unidades, 21);
  assert.equal(airTh.unidadesL3, 207);
  assert.equal(airTh.ventasUnidadesUsd, 420);

  // Marítimo: L1 $7.12, L2 $0.80 -> MC $12.08; $100 -> 9 contable, 83 L3
  const marEcon = computeUnitEconomics(20, 7.12, DEFAULT_RATES);
  assert.equal(marEcon.commissionL2, 0.8);
  assert.equal(marEcon.contributionMargin, 12.08);
  const marTh = computeBreakEvenThresholds(100, marEcon, 0.1);
  assert.equal(marTh.unidades, 9);
  assert.equal(marTh.unidadesL3, 83);
  assert.equal(marTh.ventasUnidadesUsd, 180);

  // Combo 3x $15/ud marítimo: L1 $7.12, L2 $0.60 -> MC $7.28; $100 -> 14 contable, 138 L3
  const comboEcon = computeUnitEconomics(15, 7.12, DEFAULT_RATES);
  assert.equal(comboEcon.commissionL2, 0.6);
  assert.equal(comboEcon.contributionMargin, 7.28);
  const comboTh = computeBreakEvenThresholds(100, comboEcon, 0.1);
  assert.equal(comboTh.unidades, 14);
  assert.equal(comboTh.unidadesL3, 138);
  assert.equal(comboTh.ventasUnidadesUsd, 210);
});

test('Margen cero ($15 con L1 $14.72), precisión IEEE 754 (ceilSafe), tasas y operatingFundRate = 0', () => {
  const zeroEcon = computeUnitEconomics(15, 14.72, DEFAULT_RATES);
  assert.equal(zeroEcon.grossProfit, 0.28);
  assert.equal(zeroEcon.commissionL2, 0.28); // topeado al margen bruto
  assert.equal(zeroEcon.contributionMargin, 0);
  const zeroTh = computeBreakEvenThresholds(100, zeroEcon, 0.1);
  assert.equal(zeroTh.unidades, null);
  assert.equal(zeroTh.ventasUsd, null);
  assert.equal(zeroTh.ventasUnidadesUsd, null);
  assert.equal(zeroTh.unidadesL3, null);
  assert.equal(zeroTh.ventasL3Usd, null);

  // IEEE 754: 14.55 / 4.85 = 3.0000000000000004 -> debe dar 3, nunca 4
  assert.equal(ceilSafe(14.55, 4.85), 3);

  // Normalización de tasas: 4 y 0.04 producen exactamente 0.04
  const intRates = normalizeMatrixRates({ commissionPct: 4, operatingFundPct: 10 });
  const decRates = normalizeMatrixRates({ commissionPct: 0.04, operatingFundPct: 0.1 });
  assert.equal(intRates.commissionRate, 0.04);
  assert.equal(decRates.commissionRate, 0.04);
  assert.equal(intRates.operatingFundRate, 0.1);
  assert.equal(intRates.commissionPctLabel, '4');
  assert.equal(intRates.operatingFundPctLabel, '10');

  // operatingFundRate = 0 devuelve null en L3 cuando hay gastos fijos
  const marEcon = computeUnitEconomics(20, 7.12, {
    commissionRate: 0.04,
    operatingFundRate: 0,
  });
  const noL3 = computeBreakEvenThresholds(100, marEcon, 0);
  assert.equal(noL3.unidades, 9);
  assert.equal(noL3.unidadesL3, null);
  assert.equal(noL3.ventasL3Usd, null);
});

test('Parseo local seguro de YYYY-MM-DD, exclusión de voided y exp-hist-base, y cálculo de faltanteVentasUsd', () => {
  // '2026-12-01' nunca se desvía a noviembre en zonas horarias negativas
  assert.equal(parseLocalDateKey('2026-12-01'), '2026-12-01');
  const refDate = new Date(2026, 11, 22, 12, 0, 0); // 22 dic 2026 local

  const sales: SaleRecord[] = [
    makeSale({
      id: 'dec-ok',
      saleDate: '2026-12-01',
      finalPrice: 40,
      quantity: 2,
      breakdown: {
        grossRevenue: 40,
        layer1CostRecovery: 20,
        grossProfit: 20,
        layer2Commission: 1.6,
        layer2ToReinvestment: 0,
        netProfit: 18.4,
        layer3OperatingFund: 1.84,
        remainingNetProfit: 16.56,
        layer4GrowthReinvestment: 13.25,
        layer4TotalDividends: 3.31,
        partnerSplits: { Jesús: 1.78, Josué: 1.34, Gabriel: 0.19 },
      },
    }),
    makeSale({
      id: 'dec-voided',
      saleDate: '2026-12-10',
      voided: true,
      finalPrice: 100,
    }),
    makeSale({
      id: 'nov-old',
      saleDate: '2026-11-28',
      finalPrice: 20,
    }),
  ];

  const expenses: OperatingExpenseRecord[] = [
    {
      id: HISTORICAL_BASE_EXPENSE_ID,
      concept: 'Base histórica',
      amount: 500,
      source: 'cashOnHand',
      paymentMethod: 'Binance USDT',
      createdAt: '2026-11-01T10:00:00.000Z',
    },
    {
      id: 'exp-dec',
      concept: 'Ads',
      amount: 100,
      source: 'operatingFund',
      paymentMethod: 'Binance USDT',
      createdAt: '2026-12-05T15:00:00.000Z',
    },
  ];

  const month = summarizeBreakEvenPeriod({
    sales,
    operatingExpenses: expenses,
    period: 'month',
    rates: DEFAULT_RATES,
    referenceDate: refDate,
  });
  assert.equal(month.includesHistoricalBaseExpense, false);
  assert.equal(month.voidedSalesExcluded, 1);
  assert.equal(month.ventasPeriodo, 40);
  assert.equal(month.unidadesPeriodo, 2);
  assert.equal(month.contribucionNetaPeriodo, 18.4);
  assert.equal(month.gastosOperativosPeriodo, 100);
  assert.equal(month.faltanteContribucion, 81.6);
  // mcPct = 18.4 / 40 = 0.46 -> faltanteVentasUsd = 81.6 / 0.46 = 177.39
  assert.equal(month.faltanteVentasUsd, 177.39);
  // mcPromedioUnidad = 9.2 -> ceilSafe(81.6, 9.2) = 9
  assert.equal(month.faltanteUnidades, 9);

  const last30 = summarizeBreakEvenPeriod({
    sales,
    operatingExpenses: expenses,
    period: '30d',
    rates: DEFAULT_RATES,
    referenceDate: refDate,
  });
  assert.equal(last30.includesHistoricalBaseExpense, false);
  assert.equal(last30.ventasPeriodo, 60); // incluye nov-old (28 nov -> dentro de 30 días)

  const all = summarizeBreakEvenPeriod({
    sales,
    operatingExpenses: expenses,
    period: 'all',
    rates: DEFAULT_RATES,
    referenceDate: refDate,
  });
  assert.equal(all.includesHistoricalBaseExpense, true);
  assert.equal(all.gastosOperativosPeriodo, 600);
});

test('Payback con capital $2,074.30 desde $0 y desde $524.37 acumulado', () => {
  const marEcon = computeUnitEconomics(20, 7.12, DEFAULT_RATES);
  const airEcon = computeUnitEconomics(20, 14.35, DEFAULT_RATES);
  const comboEcon = computeUnitEconomics(15, 7.12, DEFAULT_RATES);

  // Desde $0 acumulado
  const mar0 = computePayback(DEFAULT_REFERENCE_CAPITAL_BASE_USD, 0, marEcon);
  const air0 = computePayback(DEFAULT_REFERENCE_CAPITAL_BASE_USD, 0, airEcon);
  const combo0 = computePayback(DEFAULT_REFERENCE_CAPITAL_BASE_USD, 0, comboEcon);
  assert.equal(mar0.unidadesRestantes, 172);
  assert.equal(mar0.ventasRestantesUsd, 3440);
  assert.equal(air0.unidadesRestantes, 428);
  assert.equal(air0.ventasRestantesUsd, 8560);
  assert.equal(combo0.unidadesRestantes, 285);
  assert.equal(combo0.ventasRestantesUsd, 4275);

  // Desde $524.37 acumulado
  const marMid = computePayback(DEFAULT_REFERENCE_CAPITAL_BASE_USD, 524.37, marEcon);
  const airMid = computePayback(DEFAULT_REFERENCE_CAPITAL_BASE_USD, 524.37, airEcon);
  const comboMid = computePayback(DEFAULT_REFERENCE_CAPITAL_BASE_USD, 524.37, comboEcon);
  assert.equal(Number(marMid.porcentajeRecuperado?.toFixed(1)), 25.3);
  assert.equal(marMid.capitalRestante, 1549.93);
  assert.equal(marMid.isRecovered, false);
  assert.equal(marMid.unidadesRestantes, 129);
  assert.equal(marMid.ventasRestantesUsd, 2580);
  assert.equal(airMid.unidadesRestantes, 320);
  assert.equal(airMid.ventasRestantesUsd, 6400);
  assert.equal(comboMid.unidadesRestantes, 213);
  assert.equal(comboMid.ventasRestantesUsd, 3195);
});

test('Casos borde: fixedCosts = 0, capitalBase = 0, sales = [], FIFO ponderado y sanitización', () => {
  const econ = computeUnitEconomics(20, 7.12, DEFAULT_RATES);
  const zeroFixed = computeBreakEvenThresholds(0, econ, 0.1);
  assert.equal(zeroFixed.unidades, 0);
  assert.equal(zeroFixed.ventasUsd, 0);
  assert.equal(zeroFixed.unidadesL3, 0);

  const zeroCap = computePayback(0, 500, econ);
  assert.equal(zeroCap.isRecovered, false);
  assert.equal(zeroCap.porcentajeRecuperado, null);
  assert.equal(zeroCap.unidadesRestantes, null);
  assert.equal(zeroCap.ventasRestantesUsd, null);

  assert.equal(computeHistoricalCumulativeContribution([]), 0);

  const emptySummary = summarizeBreakEvenPeriod({
    sales: [],
    operatingExpenses: [],
    period: 'month',
    rates: DEFAULT_RATES,
  });
  assert.equal(emptySummary.ventasPeriodo, 0);
  assert.equal(emptySummary.coberturaPct, null);
  assert.equal(emptySummary.equilibrioVentasUsd, 0);

  // Sanitización de negativos / NaN / Infinity
  assert.equal(sanitizeNonNegative(-5), 0);
  assert.equal(sanitizeNonNegative(Number.NaN), 0);
  assert.equal(sanitizeNonNegative(Number.POSITIVE_INFINITY), 0);

  // FIFO promedio ponderado por unidades
  const inventory = [
    {
      id: 'i1',
      team: 'Barcelona',
      model: 'Local',
      version: 'Player',
      size: 'M',
      stock: 10,
      cogs: 7.12,
      salePrice: 20,
      fifoBatches: [],
    },
    {
      id: 'i2',
      team: 'Real Madrid',
      model: 'Local',
      version: 'Player',
      size: 'L',
      stock: 10,
      cogs: 14.35,
      salePrice: 20,
      fifoBatches: [],
    },
    {
      id: 'i3',
      team: 'PSG',
      model: 'Local',
      version: 'Fans',
      size: 'S',
      stock: 0,
      cogs: 50,
      salePrice: 20,
      fifoBatches: [],
    },
  ] as InventoryItem[];

  assert.equal(computeWeightedStockFifoCost(inventory), 10.74);
  assert.equal(computeWeightedStockFifoCost([]), null);
  assert.equal(computeWeightedStockFifoCost(undefined), null);
});
