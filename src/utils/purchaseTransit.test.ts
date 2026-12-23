import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../data/initialState';
import type { PurchaseBatchRecord } from '../types/erp';
import { registerImportBatch } from './finance';
import {
  diffLocalDays,
  resolvePurchaseArrival,
  sanitizeEstimatedDays,
  syncPurchaseTransitDates,
} from './purchaseCalendar';

function makeBatch(
  overrides: Partial<PurchaseBatchRecord> = {},
): PurchaseBatchRecord {
  return {
    id: 'batch-t1',
    status: 'EN TRÁNSITO',
    fundingSource: 'replacement',
    entryDate: '2026-12-22',
    referenceName: 'Lote Prueba Tránsito',
    shippingType: 'Aéreo',
    orderedTotalUnits: 10,
    totalUnits: 10,
    totalFactoryCost: 55,
    estimatedFreightCost: 15,
    totalFreightCost: 15,
    freightPerUnit: 1.5,
    totalLandedCost: 70,
    items: [],
    createdAt: '2026-12-22T12:00:00.000Z',
    ...overrides,
  };
}

test('diffLocalDays handles same day, month/year rollover, leap years, negative diff, and invalid dates', () => {
  assert.equal(diffLocalDays('2026-12-22', '2026-12-22'), 0);
  assert.equal(diffLocalDays('2026-11-28', '2026-12-03'), 5);
  assert.equal(diffLocalDays('2026-12-20', '2027-01-04'), 15);
  assert.equal(diffLocalDays('2028-02-25', '2028-03-01'), 5);
  assert.equal(diffLocalDays('2027-02-25', '2027-03-02'), 5);
  assert.equal(diffLocalDays('2026-12-22', '2026-12-10'), -12);
  assert.equal(diffLocalDays('invalid', '2026-12-10'), null);
  assert.equal(diffLocalDays('2026-12-10', '2026-02-30'), null);
});

test('sanitizeEstimatedDays enforces strict integer range [0, 3650] and preserves 0', () => {
  assert.equal(sanitizeEstimatedDays('0'), 0);
  assert.equal(sanitizeEstimatedDays(0), 0);
  assert.equal(sanitizeEstimatedDays('15'), 15);
  assert.equal(sanitizeEstimatedDays(' 15 '), 15);
  assert.equal(sanitizeEstimatedDays(3650), 3650);
  assert.equal(sanitizeEstimatedDays(''), undefined);
  assert.equal(sanitizeEstimatedDays('   '), undefined);
  assert.equal(sanitizeEstimatedDays(null), undefined);
  assert.equal(sanitizeEstimatedDays(undefined), undefined);
  assert.equal(sanitizeEstimatedDays(true as unknown as number), undefined);
  assert.equal(sanitizeEstimatedDays('-3'), undefined);
  assert.equal(sanitizeEstimatedDays(-3), undefined);
  assert.equal(sanitizeEstimatedDays('15.5'), undefined);
  assert.equal(sanitizeEstimatedDays(15.5), undefined);
  assert.equal(sanitizeEstimatedDays('1e3'), undefined);
  assert.equal(sanitizeEstimatedDays('12abc'), undefined);
  assert.equal(sanitizeEstimatedDays(9999), undefined);
  assert.equal(sanitizeEstimatedDays('9999'), undefined);
  assert.equal(sanitizeEstimatedDays(Number.NaN), undefined);
  assert.equal(sanitizeEstimatedDays(Number.POSITIVE_INFINITY), undefined);
});

test('syncPurchaseTransitDates handles bidirectional updates safely without inventing dates', () => {
  // Changing days updates ETA across year boundary
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'estimatedDays',
      entryDate: '2026-12-22',
      estimatedDaysInput: '15',
      estimatedArrivalDate: '',
    }),
    {
      entryDate: '2026-12-22',
      estimatedDaysInput: '15',
      estimatedArrivalDate: '2027-01-06',
      etaBeforeEntry: false,
    },
  );

  // estimatedDays = '0' sets same-day arrival
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'estimatedDays',
      entryDate: '2026-12-22',
      estimatedDaysInput: '0',
      estimatedArrivalDate: '',
    }),
    {
      entryDate: '2026-12-22',
      estimatedDaysInput: '0',
      estimatedArrivalDate: '2026-12-22',
      etaBeforeEntry: false,
    },
  );

  // Clearing days preserves existing ETA
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'estimatedDays',
      entryDate: '2026-12-22',
      estimatedDaysInput: '',
      estimatedArrivalDate: '2027-01-10',
    }),
    {
      entryDate: '2026-12-22',
      estimatedDaysInput: '',
      estimatedArrivalDate: '2027-01-10',
      etaBeforeEntry: false,
    },
  );

  // Changing entryDate with days loaded shifts ETA
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'entryDate',
      entryDate: '2026-12-25',
      estimatedDaysInput: '15',
      estimatedArrivalDate: '2027-01-06',
    }),
    {
      entryDate: '2026-12-25',
      estimatedDaysInput: '15',
      estimatedArrivalDate: '2027-01-09',
      etaBeforeEntry: false,
    },
  );

  // Changing entryDate with empty days preserves ETA
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'entryDate',
      entryDate: '2026-12-25',
      estimatedDaysInput: '',
      estimatedArrivalDate: '2027-01-10',
    }),
    {
      entryDate: '2026-12-25',
      estimatedDaysInput: '',
      estimatedArrivalDate: '2027-01-10',
      etaBeforeEntry: false,
    },
  );

  // Changing ETA manually recalculates days
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'estimatedArrivalDate',
      entryDate: '2026-12-22',
      estimatedDaysInput: '',
      estimatedArrivalDate: '2027-01-06',
    }),
    {
      entryDate: '2026-12-22',
      estimatedDaysInput: '15',
      estimatedArrivalDate: '2027-01-06',
      etaBeforeEntry: false,
    },
  );

  // Clearing ETA clears days
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'estimatedArrivalDate',
      entryDate: '2026-12-22',
      estimatedDaysInput: '15',
      estimatedArrivalDate: '',
    }),
    {
      entryDate: '2026-12-22',
      estimatedDaysInput: '',
      estimatedArrivalDate: '',
      etaBeforeEntry: false,
    },
  );

  // ETA before entryDate clears days and flags etaBeforeEntry
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'estimatedArrivalDate',
      entryDate: '2026-12-22',
      estimatedDaysInput: '15',
      estimatedArrivalDate: '2026-12-10',
    }),
    {
      entryDate: '2026-12-22',
      estimatedDaysInput: '',
      estimatedArrivalDate: '2026-12-10',
      etaBeforeEntry: true,
    },
  );

  // Changing days with empty entryDate keeps text without inventing dates
  assert.deepEqual(
    syncPurchaseTransitDates({
      changedField: 'estimatedDays',
      entryDate: '',
      estimatedDaysInput: '30',
      estimatedArrivalDate: '',
    }),
    {
      entryDate: '',
      estimatedDaysInput: '30',
      estimatedArrivalDate: '',
      etaBeforeEntry: false,
    },
  );
});

test('resolvePurchaseArrival applies estimated_days vs explicit_eta compatibility rule and preserves 0 and received status', () => {
  const today = '2026-12-22';

  // Matching entryDate + estimatedDays === estimatedArrivalDate -> estimated_days
  const matched = resolvePurchaseArrival(
    makeBatch({
      entryDate: '2026-12-22',
      estimatedDays: 15,
      estimatedArrivalDate: '2027-01-06',
    }),
    today,
  );
  assert.ok(matched);
  assert.equal(matched.dateSource, 'estimated_days');
  assert.equal(matched.estimatedDaysUsed, 15);
  assert.equal(matched.arrivalDateKey, '2027-01-06');

  // Divergent explicit ETA -> preserves explicit_eta
  const divergent = resolvePurchaseArrival(
    makeBatch({
      entryDate: '2026-12-22',
      estimatedDays: 15,
      estimatedArrivalDate: '2027-01-12',
    }),
    today,
  );
  assert.ok(divergent);
  assert.equal(divergent.dateSource, 'explicit_eta');
  assert.equal(divergent.arrivalDateKey, '2027-01-12');

  // estimatedDays === 0 works (not lost as falsy)
  const sameDay = resolvePurchaseArrival(
    makeBatch({
      entryDate: '2026-12-22',
      estimatedDays: 0,
      estimatedArrivalDate: '2026-12-22',
    }),
    today,
  );
  assert.ok(sameDay);
  assert.equal(sameDay.dateSource, 'estimated_days');
  assert.equal(sameDay.estimatedDaysUsed, 0);
  assert.equal(sameDay.status, 'arriving_today');

  // Received batch with estimatedDays 15 or 0 ALWAYS keeps status 'received'
  for (const days of [15, 0]) {
    const rec = resolvePurchaseArrival(
      makeBatch({
        status: 'RECIBIDO EN BODEGA',
        receivedDate: '2026-12-20',
        estimatedDays: days,
      }),
      today,
    );
    assert.ok(rec);
    assert.equal(rec.status, 'received');
    assert.equal(rec.isReceived, true);
  }
});

test('RTDB-safe payload builder includes estimatedDays: 0 and omits undefined key', () => {
  const buildOptionalDays = (rawInput: string): { estimatedDays?: number } => {
    const parsed = sanitizeEstimatedDays(rawInput);
    return parsed !== undefined ? { estimatedDays: parsed } : {};
  };

  const payloadZero = buildOptionalDays('0');
  assert.equal('estimatedDays' in payloadZero, true);
  assert.equal(payloadZero.estimatedDays, 0);

  const payloadEmpty = buildOptionalDays('');
  assert.equal('estimatedDays' in payloadEmpty, false);

  const payloadInvalid = buildOptionalDays('12.5');
  assert.equal('estimatedDays' in payloadInvalid, false);
});

function makeFundedState() {
  const base = createInitialState();
  return {
    ...base,
    cashOnHand: 1000,
    funds: {
      ...base.funds,
      replacement: 1000,
    },
  };
}

function makeBaseRegisterInput(overrides: Record<string, unknown> = {}) {
  return {
    entryDate: '2026-12-22',
    referenceName: 'Lote Persistencia',
    shippingType: 'Aéreo' as const,
    totalFreightCost: 10,
    fundingSource: 'replacement' as const,
    items: [
      {
        team: 'Real Madrid',
        model: 'RM Home 26/27',
        version: 'Fans' as const,
        size: 'M' as const,
        quantity: 2,
        factoryUnitCost: 10,
        salePrice: 25,
      },
    ],
    ...overrides,
  };
}

test('registerImportBatch preserves estimatedDays: 15 on PurchaseBatchRecord', () => {
  const res = registerImportBatch(
    makeFundedState(),
    makeBaseRegisterInput({
      estimatedDays: 15,
      estimatedArrivalDate: '2027-01-06',
    }),
  );
  assert.equal(res.ok, true);
  assert.ok(res.createdBatch);
  assert.equal(res.createdBatch.estimatedDays, 15);
  assert.equal(res.state.purchaseBatches[0].estimatedDays, 15);
});

test('registerImportBatch preserves estimatedDays: 0 cleanly (Object.is === 0)', () => {
  const res = registerImportBatch(
    makeFundedState(),
    makeBaseRegisterInput({
      estimatedDays: 0,
      estimatedArrivalDate: '2026-12-22',
    }),
  );
  assert.equal(res.ok, true);
  assert.ok(res.createdBatch);
  assert.equal(
    Object.prototype.hasOwnProperty.call(res.createdBatch, 'estimatedDays'),
    true,
  );
  assert.equal(Object.is(res.createdBatch.estimatedDays, 0), true);
  assert.equal(Object.is(res.state.purchaseBatches[0].estimatedDays, 0), true);
});

test('registerImportBatch normalizes estimatedDays: -0 to +0', () => {
  const res = registerImportBatch(
    makeFundedState(),
    makeBaseRegisterInput({
      estimatedDays: -0,
    }),
  );
  assert.equal(res.ok, true);
  assert.ok(res.createdBatch);
  assert.equal(Object.is(res.createdBatch.estimatedDays, 0), true);
  assert.equal(Object.is(res.createdBatch.estimatedDays, -0), false);
});

test('registerImportBatch omits estimatedDays property entirely when undefined, missing, or invalid', () => {
  const invalidValues: Array<unknown> = [
    undefined,
    -3,
    15.5,
    3651,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    '15',
  ];

  // Omitted key
  const omittedRes = registerImportBatch(
    makeFundedState(),
    makeBaseRegisterInput(),
  );
  assert.equal(omittedRes.ok, true);
  assert.ok(omittedRes.createdBatch);
  assert.equal(
    Object.prototype.hasOwnProperty.call(
      omittedRes.createdBatch,
      'estimatedDays',
    ),
    false,
  );

  for (const val of invalidValues) {
    const res = registerImportBatch(
      makeFundedState(),
      makeBaseRegisterInput({ estimatedDays: val }),
    );
    assert.equal(res.ok, true);
    assert.ok(res.createdBatch);
    assert.equal(
      Object.prototype.hasOwnProperty.call(res.createdBatch, 'estimatedDays'),
      false,
    );
    assert.equal(
      Object.prototype.hasOwnProperty.call(
        res.state.purchaseBatches[0],
        'estimatedDays',
      ),
      false,
    );
  }
});

test('registerImportBatch preserves both values when estimatedArrivalDate differs from entryDate + estimatedDays', () => {
  const res = registerImportBatch(
    makeFundedState(),
    makeBaseRegisterInput({
      entryDate: '2026-12-22',
      estimatedDays: 15,
      estimatedArrivalDate: '2027-01-12',
    }),
  );
  assert.equal(res.ok, true);
  assert.ok(res.createdBatch);
  assert.equal(res.createdBatch.estimatedDays, 15);
  assert.equal(res.createdBatch.estimatedArrivalDate, '2027-01-12');
});
