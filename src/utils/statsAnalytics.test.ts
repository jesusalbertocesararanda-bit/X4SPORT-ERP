import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../data/initialState';
import type {
  AppState,
  InventoryItem,
  PurchaseBatchRecord,
  SaleRecord,
  WarehouseRecord,
} from '../types/erp';
import {
  computeBatchCostTrendStats,
  computeDetailedSellerStats,
  computeFulfillmentConversionStats,
  computeInventoryRotationStats,
  computeProfitabilityByGroup,
} from './statsAnalytics';
import {
  DEFAULT_AVAILABLE_WAREHOUSE_ID,
  DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
} from './warehouses';

const WAREHOUSES: WarehouseRecord[] = [
  {
    id: DEFAULT_AVAILABLE_WAREHOUSE_ID,
    name: 'Almacén Principal',
    type: 'disponible',
    active: true,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: 'jesusalbertocesararanda@gmail.com',
  },
  {
    id: DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
    name: 'Almacén de Dañados / Mermas',
    type: 'no_movilizable',
    active: true,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: 'jesusalbertocesararanda@gmail.com',
  },
];

function makeState(): AppState {
  const base = createInitialState();
  const inv: InventoryItem[] = [
    {
      id: 'sku-rm',
      team: 'Real Madrid',
      model: 'Real Madrid Local 25/26',
      version: 'Player',
      size: 'M',
      stock: 13,
      cogs: 12,
      salePrice: 30,
      stockByWarehouse: {
        [DEFAULT_AVAILABLE_WAREHOUSE_ID]: 10,
        [DEFAULT_NON_MOVABLE_WAREHOUSE_ID]: 3, // DEBE excluirse de rotación comercial
      },
      fifoBatches: [
        {
          batchId: 'b-1',
          batchName: 'Lote 1',
          entryDate: '2026-12-05',
          initialQuantity: 13,
          remainingQuantity: 13,
          unitCost: 12,
        },
      ],
    },
    {
      id: 'sku-slow',
      team: 'PSG',
      model: 'PSG Visitante 25/26',
      version: 'Fan',
      size: 'L',
      stock: 4,
      cogs: 10,
      salePrice: 25,
      stockByWarehouse: {
        [DEFAULT_AVAILABLE_WAREHOUSE_ID]: 4,
      },
      fifoBatches: [
        {
          batchId: 'b-2',
          batchName: 'Lote 1',
          entryDate: '2026-11-25',
          initialQuantity: 4,
          remainingQuantity: 4,
          unitCost: 10,
        },
      ],
    },
    {
      id: 'sku-soldout',
      team: 'Barcelona',
      model: 'Barcelona Local 25/26',
      version: 'Player',
      size: 'M',
      stock: 0,
      cogs: 12,
      salePrice: 30,
      stockByWarehouse: {},
      fifoBatches: [],
    },
  ];

  const sales: SaleRecord[] = [
    {
      id: 'sale-1',
      invoiceNumber: '#0001',
      saleDate: '2026-12-10',
      skuId: 'sku-rm',
      modelLabel: 'Real Madrid Local 25/26',
      team: 'Real Madrid',
      version: 'Player',
      size: 'M',
      quantity: 5,
      unitCogs: 12,
      finalPrice: 150,
      customerName: 'Cliente A',
      seller: 'Jesús',
      paymentStatus: 'Cobrado',
      paymentMethod: 'Efectivo ($)',
      items: [
        {
          skuId: 'sku-rm',
          team: 'Real Madrid',
          modelLabel: 'Real Madrid Local 25/26',
          version: 'Player',
          size: 'M',
          quantity: 5,
          unitPrice: 30,
          subtotal: 150,
          unitCogs: 12,
          totalLineCogs: 60,
        },
      ],
      breakdown: {
        grossRevenue: 150,
        layer1CostRecovery: 60,
        layer2Commission: 3.6, // 4% de (150 - 60) = 90 * 0.04 = 3.60
        netProfit: 86.4,
        layer3OperatingFund: 0,
        remainingNetProfit: 86.4,
        layer4GrowthReinvestment: 0,
        layer4TotalDividends: 86.4,
        partnerSplits: { Jesús: 28.8, Josué: 28.8, Gabriel: 28.8 },
      },
      createdAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'sale-2',
      invoiceNumber: '#0002',
      saleDate: '2026-12-15',
      skuId: 'sku-soldout',
      modelLabel: 'Barcelona Local 25/26',
      team: 'Barcelona',
      version: 'Player',
      size: 'M',
      quantity: 2,
      unitCogs: 12,
      finalPrice: 60,
      customerName: 'Cliente B',
      seller: 'Sin Asignar',
      paymentStatus: 'Pendiente',
      paymentMethod: 'Zelle',
      items: [
        {
          skuId: 'sku-soldout',
          team: 'Barcelona',
          modelLabel: 'Barcelona Local 25/26',
          version: 'Player',
          size: 'M',
          quantity: 2,
          unitPrice: 30,
          subtotal: 60,
          unitCogs: 12,
          totalLineCogs: 24,
        },
      ],
      breakdown: {
        grossRevenue: 60,
        layer1CostRecovery: 24,
        layer2Commission: 0, // Sin asignar -> comisión $0
        netProfit: 36,
        layer3OperatingFund: 0,
        remainingNetProfit: 36,
        layer4GrowthReinvestment: 0,
        layer4TotalDividends: 36,
        partnerSplits: { Jesús: 12, Josué: 12, Gabriel: 12 },
      },
      createdAt: '2026-12-15T10:00:00Z',
    },
    {
      id: 'sale-void',
      invoiceNumber: '#0003',
      saleDate: '2026-12-16',
      skuId: 'sku-rm',
      modelLabel: 'Real Madrid Local 25/26',
      team: 'Real Madrid',
      version: 'Player',
      size: 'M',
      quantity: 1,
      unitCogs: 12,
      finalPrice: 30,
      customerName: 'Cliente C',
      seller: 'Josué',
      paymentStatus: 'Cobrado',
      paymentMethod: 'Efectivo ($)',
      voided: true,
      breakdown: {
        grossRevenue: 30,
        layer1CostRecovery: 12,
        layer2Commission: 0.72,
        netProfit: 17.28,
        layer3OperatingFund: 0,
        remainingNetProfit: 17.28,
        layer4GrowthReinvestment: 0,
        layer4TotalDividends: 17.28,
        partnerSplits: { Jesús: 5.76, Josué: 5.76, Gabriel: 5.76 },
      },
      createdAt: '2026-12-16T10:00:00Z',
    },
  ];

  const batches: PurchaseBatchRecord[] = [
    {
      id: 'batch-1',
      status: 'RECIBIDO EN BODEGA',
      fundingSource: 'replacement',
      entryDate: '2026-11-01',
      receivedDate: '2026-11-10',
      referenceName: 'Lote Noviembre',
      shippingType: 'Aéreo',
      orderedTotalUnits: 10,
      totalUnits: 10,
      totalFactoryCost: 100,
      estimatedFreightCost: 20,
      totalFreightCost: 20,
      freightPerUnit: 2,
      totalLandedCost: 120,
      items: [],
      createdAt: '2026-11-01T00:00:00Z',
    },
    {
      id: 'batch-2',
      status: 'EN TRÁNSITO',
      fundingSource: 'replacement',
      entryDate: '2026-12-01',
      referenceName: 'Lote Diciembre',
      shippingType: 'Aéreo',
      orderedTotalUnits: 20,
      totalUnits: 20,
      totalFactoryCost: 200,
      estimatedFreightCost: 60,
      totalFreightCost: 60,
      freightPerUnit: 3,
      totalLandedCost: 260,
      items: [],
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  return {
    ...base,
    warehouses: WAREHOUSES,
    inventory: inv,
    sales,
    purchaseBatches: batches,
  };
}

test('KPI 1: inventory rotation strictly excludes no_movilizable stock and avoids div/0 or NaN', () => {
  const state = makeState();
  const rot = computeInventoryRotationStats(state, { anchorDate: '2026-12-25' });

  // Stock comercializable: 10 (RM) + 4 (PSG) = 14 (las 3 de no_movilizable se excluyen!)
  assert.equal(rot.totalSellableUnits, 14);
  assert.equal(rot.totalNonMovableUnits, 3);
  assert.equal(rot.totalUnitsSold, 7); // 5 RM + 2 BCN (venta anulada excluida)
  assert.equal(rot.avgRotationRate, 0.5); // 7 / 14 = 0.50

  const rmRow = rot.rows.find((r) => r.skuId === 'sku-rm')!;
  assert.equal(rmRow.sellableStock, 10);
  assert.equal(rmRow.nonMovableStock, 3);
  assert.equal(rmRow.rotationRate, 0.5); // 5 / 10 (NO 5 / 13)
  assert.equal(rmRow.avgDaysInWarehouse, 20); // 2026-12-05 -> 2026-12-25 = 20 días

  const slowRow = rot.rows.find((r) => r.skuId === 'sku-slow')!;
  assert.equal(slowRow.rotationRate, null);
  assert.equal(slowRow.rotationLabel, 'Sin rotación');

  const soldOutRow = rot.rows.find((r) => r.skuId === 'sku-soldout')!;
  assert.equal(soldOutRow.rotationRate, null);
  assert.equal(soldOutRow.rotationLabel, 'Agotado');

  assert.equal(rot.skusWithoutRotation, 1);

  // Lista vacía sin NaN ni Infinity
  const emptyRot = computeInventoryRotationStats(
    { ...state, inventory: [], sales: [] },
    { anchorDate: '2026-12-25' },
  );
  assert.equal(emptyRot.avgRotationRate, null);
  assert.equal(emptyRot.avgDaysInWarehouse, null);
  assert.equal(emptyRot.totalSellableUnits, 0);
});

test('KPI 2: profitability by team/league/version respects FIFO and 4% commission strictly on gross margin', () => {
  const state = makeState();
  const byTeam = computeProfitabilityByGroup(state.sales, 'team');
  assert.equal(byTeam.length, 2); // RM y Barcelona (venta anulada excluida)

  const rm = byTeam.find((r) => r.label === 'Real Madrid')!;
  assert.equal(rm.revenueUsd, 150);
  assert.equal(rm.cogsUsd, 60);
  assert.equal(rm.grossMarginUsd, 90);
  assert.equal(rm.commission4PctUsd, 3.6); // 4% de $90
  assert.equal(rm.netProfitUsd, 86.4);

  const bcn = byTeam.find((r) => r.label === 'Barcelona')!;
  assert.equal(bcn.commission4PctUsd, 0); // Sin asignar -> $0
  assert.equal(bcn.netProfitUsd, 36);

  const byLeague = computeProfitabilityByGroup(state.sales, 'league');
  assert.equal(byLeague.length, 1);
  assert.equal(byLeague[0].label, 'LaLiga');
  assert.equal(byLeague[0].revenueUsd, 210);
  assert.equal(byLeague[0].grossMarginUsd, 126);
  assert.equal(byLeague[0].commission4PctUsd, 3.6);
});

test('KPI 3: fulfillment conversion deduplicates ids and handles empty lists gracefully', () => {
  const state = makeState();
  const conv = computeFulfillmentConversionStats(
    [...state.sales, state.sales[0]], // duplicado intencional
    [...state.purchaseBatches, state.purchaseBatches[0]], // duplicado intencional
  );

  assert.equal(conv.totalSalesOrders, 3);
  assert.equal(conv.completedSalesCount, 1);
  assert.equal(conv.pendingSalesCount, 1);
  assert.equal(conv.voidedSalesCount, 1);
  assert.equal(conv.salesCompletionRatePct, 33.33);

  assert.equal(conv.totalBatches, 2);
  assert.equal(conv.receivedBatchesCount, 1);
  assert.equal(conv.inTransitBatchesCount, 1);
  assert.equal(conv.batchCompletionRatePct, 50);

  const empty = computeFulfillmentConversionStats([], []);
  assert.equal(empty.salesCompletionRatePct, null);
  assert.equal(empty.batchCompletionRatePct, null);
  assert.equal(empty.overallConversionRatePct, null);
});

test('KPI 4: batch cost trend flags insufficient data for 0 or 1 batch and computes exact % deltas for 2+', () => {
  const state = makeState();

  const none = computeBatchCostTrendStats([]);
  assert.equal(none.hasEnoughData, false);
  assert.equal(none.overallFreightDeltaPct, null);

  const single = computeBatchCostTrendStats([state.purchaseBatches[0]]);
  assert.equal(single.hasEnoughData, false);
  assert.equal(single.overallLandedDeltaPct, null);
  assert.equal(single.points.length, 1);

  const trend = computeBatchCostTrendStats(state.purchaseBatches);
  assert.equal(trend.hasEnoughData, true);
  // Lote 1: freight $2/ud, landed $12/ud. Lote 2: freight $3/ud (+50%), landed $13/ud (+8.33%)
  assert.equal(trend.overallFreightDeltaPct, 50);
  assert.equal(trend.overallLandedDeltaPct, 8.33);
  assert.equal(trend.points[0].freightDeltaPct, null);
  assert.equal(trend.points[1].freightDeltaPct, 50);
  assert.equal(trend.points[1].landedDeltaPct, 8.33);
});

test('KPI 5: detailed seller stats include Jesús, Josué, Gabriel, and Sin asignar without voided sales', () => {
  const state = makeState();
  const rows = computeDetailedSellerStats(state, { includeAccumulatedFund: true });
  assert.equal(rows.length, 4);

  const jesus = rows.find((r) => r.sellerKey === 'Jesús')!;
  assert.equal(jesus.salesCount, 1);
  assert.equal(jesus.unitsSold, 5);
  assert.equal(jesus.revenueUsd, 150);
  assert.equal(jesus.commission4PctPeriodUsd, 3.6);
  assert.equal(jesus.avgTicketUsd, 150);

  const josue = rows.find((r) => r.sellerKey === 'Josué')!;
  // Única venta de Josué está anulada -> 0
  assert.equal(josue.salesCount, 0);
  assert.equal(josue.revenueUsd, 0);

  const unassigned = rows.find((r) => r.sellerKey === 'Sin asignar')!;
  assert.equal(unassigned.salesCount, 1);
  assert.equal(unassigned.revenueUsd, 60);
  assert.equal(unassigned.commission4PctPeriodUsd, 0);
  assert.equal(unassigned.accumulatedFundCommissionUsd, null);

  // Filtro de fechas excluye ventas fuera del rango
  const dec1To12 = computeDetailedSellerStats(state, {
    dateRange: { dateFrom: '2026-12-01', dateTo: '2026-12-12' },
  });
  assert.equal(dec1To12.find((r) => r.sellerKey === 'Jesús')!.revenueUsd, 150);
  assert.equal(dec1To12.find((r) => r.sellerKey === 'Sin asignar')!.revenueUsd, 0);
});
