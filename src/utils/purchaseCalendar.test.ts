import assert from 'node:assert/strict';
import test from 'node:test';
import type { PurchaseBatchRecord, SaleRecord } from '../types/erp';
import {
  addLocalDays,
  aggregateDailySales,
  buildMonthCalendar,
  getCellPriorityArrivalStatus,
  getLocalTodayKey,
  parseLocalDateKey,
  resolvePurchaseArrival,
} from './purchaseCalendar';

function makeBatch(
  overrides: Partial<PurchaseBatchRecord> & Record<string, unknown> = {},
): PurchaseBatchRecord {
  return {
    id: 'batch-1',
    status: 'EN TRÁNSITO',
    fundingSource: 'replacement',
    entryDate: '2026-12-01',
    referenceName: 'Lote Aéreo Dic',
    shippingType: 'Aéreo',
    orderedTotalUnits: 10,
    totalUnits: 10,
    totalFactoryCost: 55,
    estimatedFreightCost: 15,
    totalFreightCost: 15,
    freightPerUnit: 1.5,
    totalLandedCost: 70,
    items: [
      {
        team: 'Real Madrid',
        model: 'RM Home 26/27',
        version: 'Fans',
        size: 'M',
        orderedQuantity: 10,
        quantity: 10,
        factoryUnitCost: 5.5,
        proratedFreightPerUnit: 1.5,
        landedUnitCost: 7,
        lineFactoryTotal: 55,
        lineLandedTotal: 70,
      },
    ],
    createdAt: '2026-12-01T14:00:00.000Z',
    ...overrides,
  } as PurchaseBatchRecord;
}

function makeSale(overrides: Partial<SaleRecord> = {}): SaleRecord {
  return {
    id: 'sale-1',
    saleDate: '2026-12-10',
    skuId: 'sku-1',
    modelLabel: 'RM Home 26/27',
    team: 'Real Madrid',
    version: 'Fans',
    size: 'M',
    quantity: 1,
    unitCogs: 7,
    finalPrice: 25,
    customerName: 'Cliente Prueba',
    seller: 'Jesús César',
    paymentStatus: 'Pagada',
    paymentMethod: 'Zelle',
    breakdown: {
      cogs: 7,
      grossProfit: 18,
      sellerCommission: 0.72,
      operatingFund: 1.8,
      netProfit: 15.48,
      replacementPool: 7,
      commissionRate: 0.04,
      operatingFundRate: 0.1,
    },
    createdAt: '2026-12-10T15:00:00.000Z',
    ...overrides,
  } as SaleRecord;
}

test('getLocalTodayKey keeps late-night local date without shifting to UTC next day', () => {
  const localNight = new Date(2026, 11, 22, 23, 30, 0);
  assert.equal(getLocalTodayKey(localNight), '2026-12-22');
});

test('parseLocalDateKey preserves YYYY-MM-DD in local semantics and rejects invalid dates', () => {
  assert.equal(parseLocalDateKey('2026-12-01'), '2026-12-01');
  assert.equal(parseLocalDateKey('  2026-12-01  '), '2026-12-01');
  assert.equal(parseLocalDateKey('2026-02-30'), null);
  assert.equal(parseLocalDateKey(''), null);
  assert.equal(parseLocalDateKey(null), null);
  assert.equal(parseLocalDateKey('not-a-date'), null);
  const localFromIso = new Date(2026, 11, 15, 18, 0, 0);
  assert.equal(parseLocalDateKey(localFromIso.toISOString()), '2026-12-15');
});

test('addLocalDays handles month, year, leap/non-leap rollovers and rejects invalid/negative days', () => {
  assert.equal(addLocalDays('2026-12-20', 15), '2027-01-04');
  assert.equal(addLocalDays('2027-02-25', 5), '2027-03-02');
  assert.equal(addLocalDays('2028-02-25', 5), '2028-03-01');
  assert.equal(addLocalDays('2026-12-10', 0), '2026-12-10');
  assert.equal(addLocalDays('2026-12-10', -1), null);
  assert.equal(addLocalDays('2026-12-10', Number.NaN), null);
  assert.equal(addLocalDays('2026-12-10', Number.POSITIVE_INFINITY), null);
  assert.equal(addLocalDays('bad-date', 5), null);
});

test('resolvePurchaseArrival handles received, delayed, today, in-transit, estimatedDays, missing and cancelled batches', () => {
  const today = '2026-12-22';

  // Received with real date
  const receivedWithDate = resolvePurchaseArrival(
    makeBatch({
      id: 'b-rec-1',
      status: 'RECIBIDO EN BODEGA',
      receivedDate: '2026-12-18',
      estimatedArrivalDate: '2026-12-10',
    }),
    today,
  );
  assert.ok(receivedWithDate);
  assert.equal(receivedWithDate.status, 'received');
  assert.equal(receivedWithDate.arrivalDateKey, '2026-12-18');
  assert.equal(receivedWithDate.dateSource, 'received');

  // Received WITHOUT real date MUST stay received (never delayed/missing_date)
  const receivedNoDate = resolvePurchaseArrival(
    makeBatch({
      id: 'b-rec-2',
      status: 'RECIBIDO EN BODEGA',
      receivedDate: undefined,
      receivedAt: undefined,
      estimatedArrivalDate: '2026-12-01',
    }),
    today,
  );
  assert.ok(receivedNoDate);
  assert.equal(receivedNoDate.status, 'received');
  assert.equal(receivedNoDate.arrivalDateKey, null);
  assert.equal(receivedNoDate.isReceived, true);

  // Delayed explicit ETA
  const delayed = resolvePurchaseArrival(
    makeBatch({
      id: 'b-del',
      estimatedArrivalDate: '2026-12-15',
    }),
    today,
  );
  assert.ok(delayed);
  assert.equal(delayed.status, 'delayed');
  assert.equal(delayed.daysDeltaFromToday, -7);

  // Arriving today
  const arrivingToday = resolvePurchaseArrival(
    makeBatch({
      id: 'b-today',
      estimatedArrivalDate: '2026-12-22',
    }),
    today,
  );
  assert.ok(arrivingToday);
  assert.equal(arrivingToday.status, 'arriving_today');
  assert.equal(arrivingToday.daysDeltaFromToday, 0);

  // Future in transit via estimatedDays fallback
  const byEstDays = resolvePurchaseArrival(
    makeBatch({
      id: 'b-est',
      entryDate: '2026-12-15',
      estimatedArrivalDate: undefined,
      estimatedDays: 14,
    }),
    today,
  );
  assert.ok(byEstDays);
  assert.equal(byEstDays.status, 'in_transit');
  assert.equal(byEstDays.arrivalDateKey, '2026-12-29');
  assert.equal(byEstDays.dateSource, 'estimated_days');
  assert.equal(byEstDays.estimatedDaysUsed, 14);

  // Missing ETA & missing estimatedDays
  const missing = resolvePurchaseArrival(
    makeBatch({
      id: 'b-miss',
      estimatedArrivalDate: undefined,
    }),
    today,
  );
  assert.ok(missing);
  assert.equal(missing.status, 'missing_date');
  assert.equal(missing.arrivalDateKey, null);

  // Cancelled / voided excluded
  assert.equal(
    resolvePurchaseArrival(makeBatch({ id: 'b-void', voided: true }), today),
    null,
  );
  assert.equal(
    resolvePurchaseArrival(
      makeBatch({ id: 'b-cancel', status: 'CANCELADO' as never }),
      today,
    ),
    null,
  );
});

test('aggregateDailySales excludes voided sales and sums multi-item quantities', () => {
  const map = aggregateDailySales([
    makeSale({
      id: 's1',
      saleDate: '2026-12-10',
      finalPrice: 50.1,
      quantity: 1,
      items: [
        {
          skuId: 'sku-1',
          modelLabel: 'A',
          team: 'Real Madrid',
          version: 'Fans',
          size: 'M',
          quantity: 2,
          unitPrice: 15,
          unitCogs: 7,
          subtotal: 30,
          totalLineCogs: 14,
        },
        {
          skuId: 'sku-2',
          modelLabel: 'B',
          team: 'Barcelona',
          version: 'Player',
          size: 'L',
          quantity: 1,
          unitPrice: 20.1,
          unitCogs: 9,
          subtotal: 20.1,
          totalLineCogs: 9,
        },
      ],
    }),
    makeSale({
      id: 's2',
      saleDate: '2026-12-10',
      quantity: 2,
      finalPrice: 40.25,
    }),
    makeSale({
      id: 's-void',
      saleDate: '2026-12-10',
      quantity: 9,
      finalPrice: 999,
      voided: true,
    }),
  ]);

  assert.deepEqual(map['2026-12-10'], {
    dateKey: '2026-12-10',
    unitsSold: 5,
    salesCount: 2,
    revenueUsd: 90.35,
  });
});

test('getCellPriorityArrivalStatus respects strict priority hierarchy', () => {
  const today = '2026-12-22';
  const delayed = resolvePurchaseArrival(
    makeBatch({ id: 'd', estimatedArrivalDate: '2026-12-10' }),
    today,
  )!;
  const arrivingToday = resolvePurchaseArrival(
    makeBatch({ id: 't', estimatedArrivalDate: '2026-12-22' }),
    today,
  )!;
  const transit = resolvePurchaseArrival(
    makeBatch({ id: 'tr', estimatedArrivalDate: '2026-12-28' }),
    today,
  )!;
  const received = resolvePurchaseArrival(
    makeBatch({
      id: 'r',
      status: 'RECIBIDO EN BODEGA',
      receivedDate: '2026-12-20',
    }),
    today,
  )!;

  assert.equal(
    getCellPriorityArrivalStatus([received, transit, arrivingToday, delayed]),
    'delayed',
  );
  assert.equal(
    getCellPriorityArrivalStatus([received, transit, arrivingToday]),
    'arriving_today',
  );
  assert.equal(getCellPriorityArrivalStatus([received, transit]), 'in_transit');
  assert.equal(getCellPriorityArrivalStatus([received]), 'received');
  assert.equal(getCellPriorityArrivalStatus([]), null);
});

test('buildMonthCalendar builds Lun-Dom grid, isolates current-month KPIs, tracks global alerts, and never mutates inputs', () => {
  const purchases = Object.freeze([
    Object.freeze(
      makeBatch({
        id: 'b-delayed-nov',
        referenceName: 'Aéreo Noviembre Atrasado',
        estimatedArrivalDate: '2026-11-30', // Spillover cell in Dec 2026 grid
        totalUnits: 12,
      }),
    ),
    Object.freeze(
      makeBatch({
        id: 'b-today',
        referenceName: 'Aéreo Hoy',
        estimatedArrivalDate: '2026-12-22',
        totalUnits: 8,
      }),
    ),
    Object.freeze(
      makeBatch({
        id: 'b-next',
        referenceName: 'Marítimo Enero',
        shippingType: 'Marítimo',
        estimatedArrivalDate: '2027-01-03', // Spillover cell in Dec 2026 grid
        totalUnits: 20,
      }),
    ),
    Object.freeze(
      makeBatch({
        id: 'b-rec-nodate',
        referenceName: 'Recibido Histórico',
        status: 'RECIBIDO EN BODEGA',
        receivedDate: undefined,
        receivedAt: undefined,
      }),
    ),
    Object.freeze(
      makeBatch({
        id: 'b-pending-nodate',
        referenceName: 'Sin Fecha Pendiente',
        estimatedArrivalDate: undefined,
      }),
    ),
  ]);

  const sales = Object.freeze([
    Object.freeze(
      makeSale({
        id: 's-nov',
        saleDate: '2026-11-30', // Monday spillover of Dec 2026 grid
        quantity: 7,
        finalPrice: 140,
      }),
    ),
    Object.freeze(
      makeSale({
        id: 's-dec-1',
        saleDate: '2026-12-05',
        quantity: 3,
        finalPrice: 75,
      }),
    ),
    Object.freeze(
      makeSale({
        id: 's-dec-2',
        saleDate: '2026-12-18',
        quantity: 6,
        finalPrice: 150,
      }),
    ),
  ]);

  const calendar = buildMonthCalendar({
    year: 2026,
    month: 12,
    purchases,
    sales,
    todayKey: '2026-12-22',
  });

  // Dec 1, 2026 is Tuesday -> Monday spillover is 2026-11-30
  assert.equal(calendar.weeks[0][0].dateKey, '2026-11-30');
  assert.equal(calendar.weeks[0][0].isCurrentMonth, false);
  assert.equal(calendar.weeks[0][1].dateKey, '2026-12-01');
  assert.equal(calendar.weeks[0][1].isCurrentMonth, true);
  assert.equal(calendar.weeks.every((row) => row.length === 7), true);

  // Current-month-only KPIs exclude Nov 30 and Jan 3 spillovers
  assert.deepEqual(calendar.arrivalsThisMonth, {
    batchesCount: 1,
    unitsCount: 8,
    receivedBatchesCount: 0,
    pendingBatchesCount: 1,
  });
  assert.equal(calendar.totalUnitsSold, 9);
  assert.equal(calendar.bestSalesDay?.dateKey, '2026-12-18');
  assert.equal(calendar.bestSalesDay?.unitsSold, 6);

  // Global alerts across all months
  assert.equal(calendar.delayedPurchases.length, 1);
  assert.equal(calendar.delayedPurchases[0].id, 'b-delayed-nov');
  assert.equal(calendar.arrivingTodayPurchases.length, 1);
  assert.equal(calendar.arrivingTodayPurchases[0].id, 'b-today');
  assert.equal(calendar.nextArrival?.id, 'b-next');
  assert.equal(calendar.missingDatePurchases.length, 1);
  assert.equal(calendar.missingDatePurchases[0].id, 'b-pending-nodate');
  assert.equal(calendar.receivedWithoutDatePurchases.length, 1);
  assert.equal(calendar.receivedWithoutDatePurchases[0].id, 'b-rec-nodate');

  // Empty state safety
  const emptyCal = buildMonthCalendar({
    year: 2026,
    month: 12,
    purchases: [],
    sales: [],
    todayKey: '2026-12-22',
  });
  assert.equal(emptyCal.totalUnitsSold, 0);
  assert.equal(emptyCal.arrivalsThisMonth.batchesCount, 0);
  assert.equal(emptyCal.delayedPurchases.length, 0);
  assert.equal(emptyCal.nextArrival, null);
  assert.equal(emptyCal.bestSalesDay, null);
});
