import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReceivableItem, SaleRecord } from '../types/erp';
import { summarizeSalesLayers } from './salesLayerBreakdown';

function makeSale(overrides: Partial<SaleRecord> = {}): SaleRecord {
  return {
    id: 'sale-1',
    invoiceNumber: '#0001',
    saleDate: '2026-12-10',
    skuId: 'sku-1',
    modelLabel: 'Real Madrid Local',
    team: 'Real Madrid',
    version: 'Player',
    size: 'M',
    quantity: 1,
    unitCogs: 40,
    finalPrice: 100,
    customerName: 'Cliente Prueba',
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
    paymentMethod: 'Zelle',
    createdAt: '2026-12-10T12:00:00Z',
    breakdown: {
      grossRevenue: 100,
      layer1CostRecovery: 40,
      grossProfit: 60,
      layer2Commission: 4,
      layer2ToReinvestment: 0,
      netProfit: 56,
      layer3OperatingFund: 5.6,
      remainingNetProfit: 50.4,
      layer4GrowthReinvestment: 40.32,
      layer4TotalDividends: 10.08,
      partnerSplits: { Jesús: 5.41, Josué: 4.08, Gabriel: 0.59 },
    },
    ...overrides,
  };
}

test('summarizeSalesLayers matches finance.ts identity without double-counting L2 Sin Asignar', () => {
  const assigned = makeSale({ id: 'sale-assigned' });
  const unassigned = makeSale({
    id: 'sale-unassigned',
    seller: 'Sin Asignar',
    breakdown: {
      grossRevenue: 100,
      layer1CostRecovery: 40,
      grossProfit: 60,
      layer2Commission: 0,
      layer2ToReinvestment: 4,
      netProfit: 56,
      layer3OperatingFund: 5.6,
      remainingNetProfit: 50.4,
      // En finance.ts: baseGrowth (40.32) + layer2ToReinvestment (4.00) = 44.32
      layer4GrowthReinvestment: 44.32,
      layer4TotalDividends: 10.08,
      partnerSplits: { Jesús: 5.41, Josué: 4.08, Gabriel: 0.59 },
    },
  });

  const summary = summarizeSalesLayers([assigned, unassigned]);

  assert.equal(summary.salesCount, 2);
  assert.equal(summary.unitsCount, 2);
  assert.equal(summary.billedUsd, 200);
  assert.equal(summary.layer1CostUsd, 80);
  assert.equal(summary.grossProfitUsd, 120);
  assert.equal(summary.layer2AssignedUsd, 4);
  assert.equal(summary.layer2UnassignedUsd, 4);
  assert.equal(summary.layer2TotalUsd, 8);
  assert.equal(summary.netProfitUsd, 112);
  assert.equal(summary.layer3OperatingUsd, 11.2);
  assert.equal(summary.layer4aReinvestmentUsd, 84.64);
  assert.equal(summary.layer4bDividendsUsd, 20.16);

  assert.equal(summary.layer2UnassignedIncludedInL4a, true);
  // CERO doble conteo: no debe sumar los $4 de L2 s/a otra vez sobre $84.64
  assert.equal(summary.totalReinvestmentEffectiveUsd, 84.64);
  assert.equal(summary.roundingDeltaUsd, 0);
  assert.equal(summary.lossSalesCount, 0);
});

test('deduplicates repeated sale.id and excludes voided === true', () => {
  const active = makeSale({ id: 'sale-dup' });
  const voided = makeSale({ id: 'sale-void', voided: true });

  const summary = summarizeSalesLayers([active, active, voided]);

  assert.equal(summary.salesCount, 1);
  assert.equal(summary.billedUsd, 100);
  assert.equal(summary.excludedVoidedCount, 1);
});

test('preserves negative netProfit on loss sales without triggering false rounding delta', () => {
  const lossSale = makeSale({
    id: 'sale-loss',
    finalPrice: 30,
    unitCogs: 50,
    breakdown: {
      grossRevenue: 30,
      layer1CostRecovery: 50,
      grossProfit: -20,
      layer2Commission: 0,
      layer2ToReinvestment: 0,
      netProfit: -20,
      layer3OperatingFund: 0,
      remainingNetProfit: -20,
      layer4GrowthReinvestment: 0,
      layer4TotalDividends: 0,
      partnerSplits: { Jesús: 0, Josué: 0, Gabriel: 0 },
    },
  });

  const summary = summarizeSalesLayers([lossSale]);

  assert.equal(summary.lossSalesCount, 1);
  assert.equal(summary.grossProfitUsd, -20);
  assert.equal(summary.netProfitUsd, -20);
  assert.equal(summary.netMarginPct, -66.67);
  assert.equal(summary.roundingDeltaUsd, 0);
});

test('prorates mixed multi-item invoices and guards fullSubtotal === 0', () => {
  const mixed = makeSale({
    id: 'sale-mixed',
    finalPrice: 100,
    quantity: 2,
    items: [
      {
        skuId: 'sku-a',
        modelLabel: 'Camisa A',
        team: 'Real Madrid',
        version: 'Player',
        size: 'M',
        quantity: 1,
        unitCogs: 20,
        totalLineCogs: 20,
        unitPrice: 50,
        subtotal: 50,
      },
      {
        skuId: 'sku-b',
        modelLabel: 'Camisa B',
        team: 'Barcelona',
        version: 'Fan',
        size: 'L',
        quantity: 1,
        unitCogs: 20,
        totalLineCogs: 20,
        unitPrice: 50,
        subtotal: 50,
      },
    ],
  });

  const zeroMixed = makeSale({
    id: 'sale-zero-mixed',
    finalPrice: 0,
    quantity: 2,
    items: [
      {
        skuId: 'sku-z1',
        modelLabel: 'Promo 1',
        team: 'Vinotinto',
        version: 'Fan',
        size: 'S',
        quantity: 1,
        unitCogs: 0,
        totalLineCogs: 0,
        unitPrice: 0,
        subtotal: 0,
      },
      {
        skuId: 'sku-z2',
        modelLabel: 'Promo 2',
        team: 'Vinotinto',
        version: 'Fan',
        size: 'M',
        quantity: 1,
        unitCogs: 0,
        totalLineCogs: 0,
        unitPrice: 0,
        subtotal: 0,
      },
    ],
    breakdown: {
      grossRevenue: 0,
      layer1CostRecovery: 0,
      grossProfit: 0,
      layer2Commission: 0,
      layer2ToReinvestment: 0,
      netProfit: 0,
      layer3OperatingFund: 0,
      remainingNetProfit: 0,
      layer4GrowthReinvestment: 0,
      layer4TotalDividends: 0,
      partnerSplits: { Jesús: 0, Josué: 0, Gabriel: 0 },
    },
  });

  const summary = summarizeSalesLayers([mixed, zeroMixed], {
    matchedRows: [
      { id: 'sale-mixed-line-0', saleId: 'sale-mixed', quantity: 1, subtotal: 50 },
      { id: 'sale-zero-mixed-line-0', saleId: 'sale-zero-mixed', quantity: 1, subtotal: 0 },
    ],
  });

  assert.equal(summary.proratedInvoiceCount, 2);
  assert.equal(summary.isEstimated, true);
  assert.equal(summary.billedUsd, 50);
  assert.equal(summary.unitsCount, 2);
  assert.equal(summary.layer1CostUsd, 20);
  assert.equal(summary.netProfitUsd, 28);
  assert.equal(summary.layer3OperatingUsd, 2.8);
  assert.equal(summary.layer4aReinvestmentUsd, 20.16);
  assert.equal(summary.layer4bDividendsUsd, 5.04);
  assert.equal(summary.roundingDeltaUsd, 0);
  assert.equal(Number.isFinite(summary.netMarginPct), true);
});

test('handles legacy undefined/NaN/numeric-string fields and missing breakdown safely', () => {
  const missingBreakdown = {
    ...makeSale({ id: 'sale-missing', finalPrice: 50 }),
    breakdown: undefined as unknown as SaleRecord['breakdown'],
  };

  const legacyNumbers = makeSale({
    id: 'sale-legacy',
    quantity: '2' as unknown as number,
    breakdown: {
      grossRevenue: '100' as unknown as number,
      layer1CostRecovery: '40' as unknown as number,
      grossProfit: undefined,
      layer2Commission: Number.NaN,
      layer2ToReinvestment: undefined,
      netProfit: '60' as unknown as number,
      layer3OperatingFund: '6' as unknown as number,
      remainingNetProfit: 54,
      layer4GrowthReinvestment: '43.2' as unknown as number,
      layer4TotalDividends: '10.8' as unknown as number,
      partnerSplits: { Jesús: 5.8, Josué: 4.36, Gabriel: 0.64 },
    },
  });

  const summary = summarizeSalesLayers([missingBreakdown, legacyNumbers]);

  assert.equal(summary.salesCount, 2);
  assert.equal(summary.missingBreakdownCount, 1);
  assert.equal(summary.billedUsd, 150);
  assert.equal(summary.unitsCount, 3);
  assert.equal(summary.layer1CostUsd, 40);
  assert.equal(summary.grossProfitUsd, 60);
  assert.equal(summary.layer2TotalUsd, 0);
  assert.equal(summary.netProfitUsd, 60);
  assert.equal(summary.roundingDeltaUsd, 0);
  assert.equal(Number.isNaN(summary.netMarginPct), false);
});

test('normalizes -0 to +0 and returns null netProfitPerUnitUsd when unitsCount === 0', () => {
  const zeroUnits = makeSale({
    id: 'sale-neg-zero',
    quantity: 0,
    finalPrice: -0,
    breakdown: {
      grossRevenue: -0,
      layer1CostRecovery: -0,
      grossProfit: -0,
      layer2Commission: -0,
      layer2ToReinvestment: -0,
      netProfit: -0,
      layer3OperatingFund: -0,
      remainingNetProfit: -0,
      layer4GrowthReinvestment: -0,
      layer4TotalDividends: -0,
      partnerSplits: { Jesús: 0, Josué: 0, Gabriel: 0 },
    },
  });

  const summary = summarizeSalesLayers([zeroUnits]);

  assert.equal(Object.is(summary.billedUsd, 0), true);
  assert.equal(Object.is(summary.netProfitUsd, 0), true);
  assert.equal(Object.is(summary.layer1CostUsd, 0), true);
  assert.equal(summary.netProfitPerUnitUsd, null);
  assert.equal(summary.grossMarginPct, null);
  assert.equal(summary.netMarginPct, null);
});

test('returns clean zeroes and null margins for empty array []', () => {
  const summary = summarizeSalesLayers([]);

  assert.equal(summary.salesCount, 0);
  assert.equal(summary.unitsCount, 0);
  assert.equal(summary.billedUsd, 0);
  assert.equal(summary.netProfitUsd, 0);
  assert.equal(summary.grossMarginPct, null);
  assert.equal(summary.netMarginPct, null);
  assert.equal(summary.netProfitPerUnitUsd, null);
  assert.equal(summary.layer1OfBilledPct, null);
  assert.equal(summary.layer2OfGrossPct, null);
  assert.equal(summary.layer3OfNetPct, null);
  assert.equal(summary.layer4aOfPoolPct, null);
  assert.equal(summary.layer4bOfPoolPct, null);
  assert.equal(summary.cxcPendingUsd, null);
  assert.equal(summary.isEstimated, false);
});

test('computes real effective percentages from persisted mixed rates, links returns and CxC pending', () => {
  // Venta 1 con tasa histórica L3 = 10%, L4a = 80% / L4b = 20%
  const rateA = makeSale({
    id: 'sale-rate-a',
    paymentStatus: 'Pendiente',
    returnStatus: 'Parcial',
    returnedAmount: 10,
  });
  // Venta 2 con tasa distinta L3 = 20%, L4a = 50% / L4b = 50%
  const rateB = makeSale({
    id: 'sale-rate-b',
    paymentStatus: 'Cobrado',
    breakdown: {
      grossRevenue: 100,
      layer1CostRecovery: 40,
      grossProfit: 60,
      layer2Commission: 4,
      layer2ToReinvestment: 0,
      netProfit: 56,
      layer3OperatingFund: 11.2, // 20%
      remainingNetProfit: 44.8,
      layer4GrowthReinvestment: 22.4, // 50%
      layer4TotalDividends: 22.4, // 50%
      partnerSplits: { Jesús: 12.02, Josué: 9.06, Gabriel: 1.32 },
    },
  });

  const receivables: ReceivableItem[] = [
    {
      id: 'rec-1',
      saleId: 'sale-rate-a',
      debtor: 'Cliente Prueba',
      amount: 35,
      createdAt: '2026-12-10T12:00:00Z',
    },
  ];

  const summary = summarizeSalesLayers([rateA, rateB], { receivables });

  // L3 real = (5.6 + 11.2) / 112 = 15%
  assert.equal(summary.layer3OfNetPct, 15);
  // L4a pool = (40.32 + 22.4) / (62.72 + 32.48) = 62.72 / 95.2 = 65.88%
  assert.equal(summary.layer4aOfPoolPct, 65.88);
  assert.equal(summary.layer4bOfPoolPct, 34.12);
  assert.equal(summary.returnedLinkedCount, 1);
  assert.equal(summary.cxcPendingUsd, 35);
});

test('never mutates deeply frozen sales, matchedRows, or receivables', () => {
  const frozenSale = Object.freeze(
    makeSale({
      id: 'sale-frozen',
      breakdown: Object.freeze({
        grossRevenue: 100,
        layer1CostRecovery: 40,
        grossProfit: 60,
        layer2Commission: 4,
        layer2ToReinvestment: 0,
        netProfit: 56,
        layer3OperatingFund: 5.6,
        remainingNetProfit: 50.4,
        layer4GrowthReinvestment: 40.32,
        layer4TotalDividends: 10.08,
        partnerSplits: Object.freeze({ Jesús: 5.41, Josué: 4.08, Gabriel: 0.59 }),
      }),
    }),
  );
  const frozenInput = Object.freeze([frozenSale]);
  const frozenMatched = Object.freeze([
    Object.freeze({ id: 'r1', saleId: 'sale-frozen', quantity: 1, subtotal: 100 }),
  ]);

  const summary = summarizeSalesLayers(frozenInput, { matchedRows: frozenMatched });
  assert.equal(summary.salesCount, 1);
  assert.equal(summary.billedUsd, 100);
});
