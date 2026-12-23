import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SALES_HEATMAP_PALETTE,
  type CalendarDayCell,
  type ResolvedPurchaseArrival,
} from './purchaseCalendar';
import {
  buildCalendarExportModel,
  formatCaracasTimestamp,
} from './purchaseCalendarImage';

function makeArrival(
  overrides: Partial<ResolvedPurchaseArrival> = {},
): ResolvedPurchaseArrival {
  return {
    id: 'arr-1',
    referenceName: 'Lote Aéreo Dic',
    supplier: 'Proveedor X',
    shippingType: 'Aéreo',
    shippingCategory: 'air',
    status: 'in_transit',
    rawStatus: 'EN TRÁNSITO',
    isReceived: false,
    orderDateKey: '2026-12-01',
    arrivalDateKey: '2026-12-15',
    dateSource: 'explicit_eta',
    estimatedDaysUsed: 14,
    totalUnits: 12,
    daysDeltaFromToday: 5,
    calculationNote: 'Fecha estimada directa del lote (15 dic)',
    ...overrides,
  };
}

function makeCell(overrides: Partial<CalendarDayCell> = {}): CalendarDayCell {
  return {
    dateKey: '2026-12-10',
    dayOfMonth: 10,
    isCurrentMonth: true,
    isToday: false,
    arrivals: [],
    totalArrivalUnits: 0,
    priorityStatus: null,
    priorityShippingCategory: null,
    sales: null,
    ...overrides,
  };
}

const DEFAULT_KPIS = {
  arrivalsLabel: '2 lotes · 52 uds',
  arrivalsSub: '1 recib. · 1 pend.',
  salesLabel: '12 uds',
  salesSub: 'Mejor día: 18 dic (11 uds)',
  alertTitle: 'Llegadas atrasadas',
  alertLabel: '1 lote',
  alertSub: 'Más antigua: 05 dic',
};

test('formatCaracasTimestamp converts UTC-4 accurately with ASCII spaces only', () => {
  const ts = formatCaracasTimestamp(new Date('2026-12-23T02:30:00Z'));
  assert.equal(ts, 'Generado: 22/12/2026 10:30 p. m.');
  assert.equal(ts.includes('\u202f'), false);
  assert.equal(ts.includes('\u00a0'), false);

  const morning = formatCaracasTimestamp(new Date('2026-12-22T12:05:00Z'));
  assert.equal(morning, 'Generado: 22/12/2026 08:05 a. m.');
});

test('buildCalendarExportModel generates clean lowercase filenames per filter', () => {
  const base = {
    year: 2026,
    month: 12,
    todayKey: '2026-12-22',
    cells: [] as CalendarDayCell[],
    kpis: DEFAULT_KPIS,
    now: new Date('2026-12-23T02:30:00Z'),
  };

  assert.equal(
    buildCalendarExportModel({ ...base, filter: 'all' }).fileName,
    'calendario-x4sport-2026-12.jpg',
  );
  assert.equal(
    buildCalendarExportModel({ ...base, filter: 'arrivals' }).fileName,
    'calendario-x4sport-2026-12-llegadas.jpg',
  );
  assert.equal(
    buildCalendarExportModel({ ...base, filter: 'sales' }).fileName,
    'calendario-x4sport-2026-12-ventas.jpg',
  );
});

test('buildCalendarExportModel respects filter modes, singular/plural, and unique-level salesRange', () => {
  const cells = [
    makeCell({
      dateKey: '2026-12-05',
      dayOfMonth: 5,
      arrivals: [
        makeArrival({
          id: 'a1',
          arrivalDateKey: '2026-12-05',
          status: 'received',
          isReceived: true,
          totalUnits: 40,
          referenceName: 'Recibido Dic',
        }),
      ],
      totalArrivalUnits: 40,
      priorityStatus: 'received',
      priorityShippingCategory: 'air',
      sales: {
        dateKey: '2026-12-05',
        unitsSold: 1,
        salesCount: 1,
        revenueUsd: 25,
      },
    }),
  ];

  // Filter: arrivals
  const arrModel = buildCalendarExportModel({
    year: 2026,
    month: 12,
    filter: 'arrivals',
    todayKey: '2026-12-22',
    cells,
    kpis: DEFAULT_KPIS,
    alertSummary: '1 importación atrasada',
    now: new Date('2026-12-23T02:30:00Z'),
  });
  assert.equal(arrModel.filterLabel, 'Solo llegadas');
  assert.equal(arrModel.cells[0].salesPill, null);
  assert.ok(arrModel.cells[0].arrivalPill);
  assert.equal(arrModel.cells[0].arrivalPill.text, '+40');
  assert.equal(arrModel.bestDay, null);
  assert.equal(arrModel.salesRange, null);
  assert.equal(arrModel.monthArrivalLines.length, 1);

  // Filter: sales
  const salesModel = buildCalendarExportModel({
    year: 2026,
    month: 12,
    filter: 'sales',
    todayKey: '2026-12-22',
    cells,
    kpis: DEFAULT_KPIS,
    alertSummary: '1 importación atrasada',
    now: new Date('2026-12-23T02:30:00Z'),
  });
  assert.equal(salesModel.filterLabel, 'Solo ventas');
  assert.equal(salesModel.cells[0].arrivalPill, null);
  assert.equal(salesModel.alertSummary, null);
  assert.equal(salesModel.monthArrivalLines.length, 0);
  assert.equal(salesModel.cells[0].salesPill?.text, '1 ud');
  assert.equal(salesModel.salesRange?.label, 'Ventas: 1 ud (único nivel)');
  assert.equal(salesModel.cells[0].salesPill?.index, 26);
});

test('buildCalendarExportModel reuses 27-tone heatmap, excludes spillover cells, resolves bestDay ties deterministically, caps arrival lines at 4, handles empty months, and never mutates input', () => {
  const cells = Object.freeze([
    Object.freeze(
      makeCell({
        dateKey: '2026-11-30',
        dayOfMonth: 30,
        isCurrentMonth: false,
        sales: Object.freeze({
          dateKey: '2026-11-30',
          unitsSold: 99,
          salesCount: 1,
          revenueUsd: 999,
        }),
      }),
    ),
    Object.freeze(
      makeCell({
        dateKey: '2026-12-01',
        dayOfMonth: 1,
        sales: Object.freeze({
          dateKey: '2026-12-01',
          unitsSold: 1,
          salesCount: 1,
          revenueUsd: 25,
        }),
        arrivals: Object.freeze([
          Object.freeze(
            makeArrival({
              id: 'b1',
              arrivalDateKey: '2026-12-01',
              referenceName: 'Lote 1',
              totalUnits: 10,
            }),
          ),
          Object.freeze(
            makeArrival({
              id: 'b2',
              arrivalDateKey: '2026-12-01',
              referenceName: 'Lote 2',
              totalUnits: 15,
            }),
          ),
        ]) as unknown as ResolvedPurchaseArrival[],
        totalArrivalUnits: 25,
        priorityStatus: 'in_transit',
        priorityShippingCategory: 'air',
      }),
    ),
    Object.freeze(
      makeCell({
        dateKey: '2026-12-04',
        dayOfMonth: 4,
        sales: Object.freeze({
          dateKey: '2026-12-04',
          unitsSold: 11,
          salesCount: 2,
          revenueUsd: 200,
        }),
        arrivals: Object.freeze([
          Object.freeze(makeArrival({ id: 'b3', arrivalDateKey: '2026-12-04', referenceName: 'Lote 3', totalUnits: 5 })),
        ]) as unknown as ResolvedPurchaseArrival[],
        totalArrivalUnits: 5,
        priorityStatus: 'in_transit',
        priorityShippingCategory: 'sea',
      }),
    ),
    Object.freeze(
      makeCell({
        dateKey: '2026-12-10',
        dayOfMonth: 10,
        sales: Object.freeze({
          dateKey: '2026-12-10',
          unitsSold: 11,
          salesCount: 3,
          revenueUsd: 275, // Same units (11) but higher revenue -> wins tie!
        }),
        arrivals: Object.freeze([
          Object.freeze(makeArrival({ id: 'b4', arrivalDateKey: '2026-12-10', referenceName: 'Lote 4', totalUnits: 6 })),
        ]) as unknown as ResolvedPurchaseArrival[],
        totalArrivalUnits: 6,
        priorityStatus: 'in_transit',
        priorityShippingCategory: 'air',
      }),
    ),
    Object.freeze(
      makeCell({
        dateKey: '2026-12-12',
        dayOfMonth: 12,
        arrivals: Object.freeze([
          Object.freeze(makeArrival({ id: 'b5', arrivalDateKey: '2026-12-12', referenceName: 'Lote 5', totalUnits: 7 })),
          Object.freeze(makeArrival({ id: 'b6', arrivalDateKey: '2026-12-12', referenceName: 'Lote 6', totalUnits: 8 })),
        ]) as unknown as ResolvedPurchaseArrival[],
        totalArrivalUnits: 15,
        priorityStatus: 'received',
        priorityShippingCategory: 'sea',
      }),
    ),
  ]);

  const model = buildCalendarExportModel({
    year: 2026,
    month: 12,
    filter: 'all',
    todayKey: '2026-12-22',
    cells,
    kpis: DEFAULT_KPIS,
    now: new Date('2026-12-23T02:30:00Z'),
  });

  // Spillover excluded from totals, range, and bestDay
  assert.equal(model.monthUnitsSold, 23);
  assert.equal(model.monthRevenueUsd, 500);
  assert.equal(model.salesRange?.min, 1);
  assert.equal(model.salesRange?.max, 11);
  assert.equal(model.salesRange?.label, 'Ventas: 1 → 11 uds');

  // Heatmap indices match 27-tone palette
  assert.equal(model.cells[1].salesPill?.index, 0);
  assert.equal(model.cells[1].salesPill?.style.bg, SALES_HEATMAP_PALETTE[0].bg);
  assert.equal(model.cells[3].salesPill?.index, 26);
  assert.equal(model.cells[3].salesPill?.style.bg, SALES_HEATMAP_PALETTE[26].bg);

  // Both pills & multi-batch count on 2026-12-01
  assert.ok(model.cells[1].arrivalPill);
  assert.ok(model.cells[1].salesPill);
  assert.equal(model.cells[1].arrivalPill.batchesCount, 2);
  assert.equal(model.cells[1].arrivalPill.text, '+25');
  assert.equal(model.cells[1].salesPill.text, '1 ud');

  // Best day deterministic tie-breaker
  assert.deepEqual(model.bestDay, {
    dateKey: '2026-12-10',
    dayLabel: '10 dic',
    unitsSold: 11,
    revenueUsd: 275,
    tieCount: 1,
  });

  // 6 arrivals -> 4 lines + remainingArrivalsCount === 2
  assert.equal(model.monthArrivalsCount, 6);
  assert.equal(model.monthArrivalsUnits, 51);
  assert.equal(model.monthArrivalLines.length, 4);
  assert.equal(model.remainingArrivalsCount, 2);

  // Empty month safety
  const empty = buildCalendarExportModel({
    year: 2026,
    month: 12,
    filter: 'all',
    todayKey: '2026-12-22',
    cells: [],
    kpis: DEFAULT_KPIS,
    now: new Date('2026-12-23T02:30:00Z'),
  });
  assert.equal(empty.bestDay, null);
  assert.equal(empty.salesRange, null);
  assert.equal(empty.monthRevenueUsd, 0);
  assert.equal(empty.monthUnitsSold, 0);
  assert.equal(Number.isNaN(empty.monthRevenueUsd), false);
});
