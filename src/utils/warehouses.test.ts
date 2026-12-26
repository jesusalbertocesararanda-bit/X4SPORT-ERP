import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppState, InventoryItem, WarehouseRecord } from '../types/erp';
import type { ERPUser } from './auth';
import { buildPublicCatalogSnapshot } from './firebaseRealtime';
import {
  assertCanManageWarehouseType,
  assertCanMoveWarehouseStock,
  buildInitialWarehouses,
  canManageWarehouseType,
  canMoveWarehouseStock,
  computeSkuStockSegregation,
  computeWarehouseStockSummaries,
  DEFAULT_AVAILABLE_WAREHOUSE_ID,
  DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
  ensureSeededWarehouses,
  getSellableSkuStock,
  isRestrictedWarehouseAdmin,
  planWarehouseStockMovement,
  validateAndApplyWarehouseUpdate,
  validateAndBuildNewWarehouse,
} from './warehouses';

const MAIN_ADMIN: ERPUser = {
  id: 'u-main',
  email: 'jesusalbertocesararanda@gmail.com',
  name: 'Jesús César',
  role: 'admin',
  title: 'Admin Principal',
  phone: '',
  avatarBg: 'bg-blue-600',
};

const OTHER_ADMIN: ERPUser = {
  id: 'u-other-admin',
  email: 'x4sportvefutbol@gmail.com',
  name: 'Admin Secundario',
  role: 'admin',
  title: 'Admin Secundario',
  phone: '',
  avatarBg: 'bg-blue-600',
};

const ALIAS_ADMIN: ERPUser = {
  id: 'u-alias',
  email: 'jesus@x4sport.app',
  name: 'Alias Admin',
  role: 'admin',
  title: 'Admin',
  phone: '',
  avatarBg: 'bg-blue-600',
};

const PARTNER_JOSUE: ERPUser = {
  id: 'u-josue',
  email: 'josue@x4sport.app',
  name: 'Josué Ojeda',
  role: 'partner',
  title: 'Socio Operativo',
  phone: '',
  avatarBg: 'bg-emerald-600',
};

function makeSku(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: 'sku-rm-m',
    team: 'Real Madrid',
    model: 'Real Madrid Local 25/26',
    version: 'Player',
    size: 'M',
    stock: 10,
    cogs: 12,
    salePrice: 30,
    fifoBatches: [
      {
        batchId: 'b-1',
        batchName: 'Lote Base',
        entryDate: '2026-12-01',
        initialQuantity: 10,
        remainingQuantity: 10,
        unitCost: 12,
      },
    ],
    ...overrides,
  };
}

test('ensureSeededWarehouses creates base disponible and no_movilizable warehouses idempotently', () => {
  const first = ensureSeededWarehouses(undefined, '2026-12-25T00:00:00Z');
  assert.equal(first.warehouses.length, 2);
  assert.deepEqual(
    first.addedSeedIds.sort(),
    [DEFAULT_AVAILABLE_WAREHOUSE_ID, DEFAULT_NON_MOVABLE_WAREHOUSE_ID].sort(),
  );

  // Editar nombre del almacén principal y volver a ejecutar seed
  const edited: WarehouseRecord[] = first.warehouses.map((w) =>
    w.id === DEFAULT_AVAILABLE_WAREHOUSE_ID
      ? { ...w, name: 'Casa de Jesús (Principal)' }
      : w,
  );
  const second = ensureSeededWarehouses(edited, '2026-12-26T00:00:00Z');
  assert.equal(second.warehouses.length, 2);
  assert.equal(second.addedSeedIds.length, 0);
  assert.equal(
    second.warehouses.find((w) => w.id === DEFAULT_AVAILABLE_WAREHOUSE_ID)?.name,
    'Casa de Jesús (Principal)',
  );
});

test('RBAC restricts no_movilizable strictly to jesusalbertocesararanda@gmail.com', () => {
  assert.equal(isRestrictedWarehouseAdmin(MAIN_ADMIN), true);
  assert.equal(
    isRestrictedWarehouseAdmin('  JesusAlbertoCesarAranda@GMAIL.com '),
    true,
  );
  assert.equal(isRestrictedWarehouseAdmin(OTHER_ADMIN), false);
  assert.equal(isRestrictedWarehouseAdmin(ALIAS_ADMIN), false);
  assert.equal(isRestrictedWarehouseAdmin(PARTNER_JOSUE), false);
  assert.equal(isRestrictedWarehouseAdmin(null), false);

  const [disp, noMov] = buildInitialWarehouses();

  assert.equal(canManageWarehouseType(MAIN_ADMIN, 'no_movilizable'), true);
  assert.equal(canManageWarehouseType(OTHER_ADMIN, 'no_movilizable'), false);
  assert.equal(canManageWarehouseType(ALIAS_ADMIN, 'no_movilizable'), false);
  assert.equal(canManageWarehouseType(PARTNER_JOSUE, 'no_movilizable'), false);
  assert.equal(canManageWarehouseType(OTHER_ADMIN, 'disponible'), true);
  assert.equal(canManageWarehouseType(PARTNER_JOSUE, 'disponible'), false);

  assert.equal(canMoveWarehouseStock(MAIN_ADMIN, disp, noMov), true);
  assert.equal(canMoveWarehouseStock(MAIN_ADMIN, noMov, disp), true);
  assert.equal(canMoveWarehouseStock(OTHER_ADMIN, disp, noMov), false);
  assert.equal(canMoveWarehouseStock(OTHER_ADMIN, noMov, disp), false);
  assert.equal(canMoveWarehouseStock(PARTNER_JOSUE, disp, noMov), false);

  assert.throws(() => assertCanManageWarehouseType(OTHER_ADMIN, 'no_movilizable'));
  assert.throws(() => assertCanMoveWarehouseStock(ALIAS_ADMIN, disp, noMov));
});

test('stock segregation strictly excludes no_movilizable units without double counting', () => {
  const warehouses = buildInitialWarehouses();

  // Legacy sin stockByWarehouse -> 100% disponible
  const legacy = makeSku({ stock: 10, stockByWarehouse: undefined });
  assert.equal(getSellableSkuStock(legacy, warehouses), 10);

  // Mixto: 7 disponible + 3 no_movilizable
  const mixed = makeSku({
    stock: 10,
    stockByWarehouse: {
      [DEFAULT_AVAILABLE_WAREHOUSE_ID]: 7,
      [DEFAULT_NON_MOVABLE_WAREHOUSE_ID]: 3,
    },
  });
  const seg = computeSkuStockSegregation(mixed, warehouses);
  assert.equal(seg.totalStock, 10);
  assert.equal(seg.sellableStock, 7);
  assert.equal(seg.nonMovableStock, 3);
  assert.equal(getSellableSkuStock(mixed, warehouses), 7);

  // 100% en no_movilizable -> 0 comercializable
  const allDamaged = makeSku({
    id: 'sku-dmg',
    stock: 4,
    stockByWarehouse: {
      [DEFAULT_NON_MOVABLE_WAREHOUSE_ID]: 4,
    },
  });
  assert.equal(getSellableSkuStock(allDamaged, warehouses), 0);
});

test('buildPublicCatalogSnapshot excludes non-movable stock and omits SKUs with 0 sellable units', () => {
  const warehouses = buildInitialWarehouses();
  const state: AppState = {
    cashOnHand: 0,
    collectedReceivablesCount: 0,
    exchangeRates: { bcv: 50, usdt: 50, updatedAt: '', source: 'manual' },
    inventory: [
      makeSku({
        id: 'sku-mixed',
        stock: 10,
        stockByWarehouse: {
          [DEFAULT_AVAILABLE_WAREHOUSE_ID]: 6,
          [DEFAULT_NON_MOVABLE_WAREHOUSE_ID]: 4,
        },
      }),
      makeSku({
        id: 'sku-only-damaged',
        stock: 5,
        stockByWarehouse: {
          [DEFAULT_NON_MOVABLE_WAREHOUSE_ID]: 5,
        },
      }),
    ],
    warehouses,
    receivables: [],
    sales: [],
    purchases: [],
    purchaseBatches: [],
    operatingExpenses: [],
    capitalInjections: [],
    inventoryAdjustments: [],
    funds: {
      replacement: 0,
      commissions: 0,
      commissionsBySeller: { Jesús: 0, Josué: 0, Gabriel: 0 },
      operatingAndAds: 0,
      growthReinvestment: 0,
      dividendsByPartner: { Jesús: 0, Josué: 0, Gabriel: 0 },
      reinvestedFromDividendsTotal: 0,
    },
    movements: [],
  };

  const snapshot = buildPublicCatalogSnapshot(state);
  assert.equal(snapshot.inventory.length, 1);
  assert.equal(snapshot.inventory[0].id, 'sku-mixed');
  assert.equal(snapshot.inventory[0].stock, 6);
});

test('validates idempotency, immutable id, logical deactivation, and duplicate names', () => {
  const base = buildInitialWarehouses();

  // Otro admin no puede crear no_movilizable
  const denied = validateAndBuildNewWarehouse(
    { name: 'Mermas 2', type: 'no_movilizable', clientOperationId: 'op-1' },
    base,
    OTHER_ADMIN,
  );
  assert.equal(denied.ok, false);

  // Admin autorizado crea almacén disponible con idempotencia
  const created = validateAndBuildNewWarehouse(
    { name: 'Casa de Josué', type: 'disponible', clientOperationId: 'op-josue' },
    base,
    MAIN_ADMIN,
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const withNew = [...base, created.record];
  // Reintento con misma clave de idempotencia retorna duplicate: true sin duplicar
  const retry = validateAndBuildNewWarehouse(
    { name: 'Casa de Josué', type: 'disponible', clientOperationId: 'op-josue' },
    withNew,
    MAIN_ADMIN,
  );
  assert.equal(retry.ok, true);
  if (retry.ok) {
    assert.equal(retry.duplicate, true);
    assert.equal(retry.record.id, created.record.id);
  }

  // No permite cambiar ID
  const changeId = validateAndApplyWarehouseUpdate(
    created.record,
    { id: 'otro-id' },
    withNew,
    { warehouseId: created.record.id, totalUnits: 0, skuCount: 0, hasHistory: false },
    MAIN_ADMIN,
  );
  assert.equal(changeId.ok, false);

  // Bloquea desactivar si stock > 0
  const summaries = computeWarehouseStockSummaries(
    withNew,
    [
      makeSku({
        stock: 5,
        stockByWarehouse: { [created.record.id]: 5 },
      }),
    ],
    [],
  );
  const blockDeactivate = validateAndApplyWarehouseUpdate(
    created.record,
    { active: false },
    withNew,
    summaries[created.record.id],
    MAIN_ADMIN,
  );
  assert.equal(blockDeactivate.ok, false);

  // Permite desactivar lógicamente si stock === 0
  const allowDeactivate = validateAndApplyWarehouseUpdate(
    created.record,
    { active: false },
    withNew,
    { warehouseId: created.record.id, totalUnits: 0, skuCount: 0, hasHistory: true },
    MAIN_ADMIN,
  );
  assert.equal(allowDeactivate.ok, true);
  if (allowDeactivate.ok) {
    assert.equal(allowDeactivate.record.active, false);
    assert.equal(allowDeactivate.record.id, created.record.id);
  }
});

test('planWarehouseStockMovement transfers atomically with RBAC and zero double counting', () => {
  const [disp, noMov] = buildInitialWarehouses();
  const sku = makeSku({ stock: 10, stockByWarehouse: undefined });

  // Bloqueado para otro admin hacia no_movilizable
  const denied = planWarehouseStockMovement({
    item: sku,
    sourceWarehouse: disp,
    targetWarehouse: noMov,
    type: 'transferencia',
    quantity: 3,
    actor: OTHER_ADMIN,
    clientOperationId: 'mov-denied',
  });
  assert.equal(denied.ok, false);

  // Permitido para jesusalbertocesararanda@gmail.com
  const allowed = planWarehouseStockMovement({
    item: sku,
    sourceWarehouse: disp,
    targetWarehouse: noMov,
    type: 'transferencia',
    quantity: 3,
    note: 'Franela con costura abierta',
    actor: MAIN_ADMIN,
    clientOperationId: 'mov-ok-1',
  });
  assert.equal(allowed.ok, true);
  if (!allowed.ok) return;

  assert.equal(allowed.updatedItem.stock, 10); // Total físico intacto
  assert.equal(getSellableSkuStock(allowed.updatedItem, [disp, noMov]), 7);
  assert.equal(
    allowed.updatedItem.stockByWarehouse?.[DEFAULT_NON_MOVABLE_WAREHOUSE_ID],
    3,
  );
  assert.equal(allowed.movement.id, 'wmov-mov-ok-1');
  assert.equal(allowed.movement.clientOperationId, 'mov-ok-1');

  // Stock insuficiente rechazado
  const insufficient = planWarehouseStockMovement({
    item: allowed.updatedItem,
    sourceWarehouse: noMov,
    targetWarehouse: disp,
    type: 'transferencia',
    quantity: 5,
    actor: MAIN_ADMIN,
    clientOperationId: 'mov-bad',
  });
  assert.equal(insufficient.ok, false);
});
