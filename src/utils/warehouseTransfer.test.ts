import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  InventoryItem,
  WarehouseMovementRecord,
  WarehouseRecord,
} from '../types/erp';
import type { ERPUser } from './auth';
import {
  DEFAULT_AVAILABLE_WAREHOUSE_ID,
  DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
  getActiveTransferWarehouses,
  getSkuStockInWarehouse,
  normalizeWarehouseMovements,
  planMultiItemWarehouseTransfer,
} from './warehouses';
import {
  buildWarehouseTransferVoucher,
  getVoucherFilename,
} from './voucherBuilders';

const MAIN_ADMIN: ERPUser = {
  id: 'u-main',
  email: 'jesusalbertocesararanda@gmail.com',
  name: 'Jesús César',
  role: 'admin',
  title: 'Admin Principal',
  phone: '',
  avatarBg: 'bg-blue-600',
};

const SECONDARY_ADMIN: ERPUser = {
  id: 'u-other',
  email: 'x4sportvefutbol@gmail.com',
  name: 'Admin Secundario',
  role: 'admin',
  title: 'Admin Secundario',
  phone: '',
  avatarBg: 'bg-blue-600',
};

const PARTNER_JOSUE: ERPUser = {
  id: 'u-josue',
  email: 'josue@x4sport.app',
  name: 'Josué Ojeda',
  role: 'partner',
  title: 'Socio',
  phone: '',
  avatarBg: 'bg-emerald-600',
};

const WAREHOUSES: WarehouseRecord[] = [
  {
    id: DEFAULT_AVAILABLE_WAREHOUSE_ID,
    name: 'Almacén Principal',
    type: 'disponible',
    active: true,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: MAIN_ADMIN.email,
  },
  {
    id: 'wh-casa-jesus',
    name: 'Casa de Jesús',
    type: 'disponible',
    active: true,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: MAIN_ADMIN.email,
  },
  {
    id: 'wh-casa-gabriel',
    name: 'Casa de Gabriel',
    type: 'disponible',
    active: true,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: MAIN_ADMIN.email,
  },
  {
    id: 'wh-inactivo',
    name: 'Depósito Cerrado',
    type: 'disponible',
    active: false,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: MAIN_ADMIN.email,
  },
  {
    id: DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
    name: 'Almacén de Dañados / Mermas',
    type: 'no_movilizable',
    active: true,
    createdAt: '2026-12-01T00:00:00Z',
    createdBy: MAIN_ADMIN.email,
  },
];

function makeInventory(): InventoryItem[] {
  return [
    {
      id: 'sku-rm-m',
      team: 'Real Madrid',
      model: 'Real Madrid Local 25/26',
      version: 'Player',
      size: 'M',
      stock: 6,
      cogs: 12,
      salePrice: 30,
      stockByWarehouse: {
        'wh-casa-jesus': 4,
        'wh-casa-gabriel': 2,
      },
      fifoBatches: [
        {
          batchId: 'b-1',
          batchName: 'Lote Base',
          entryDate: '2026-12-01',
          initialQuantity: 6,
          remainingQuantity: 6,
          unitCost: 12,
        },
      ],
    },
    {
      id: 'sku-fcb-l',
      team: 'FC Barcelona',
      model: 'Barcelona Local 25/26',
      version: 'Fan',
      size: 'L',
      stock: 5,
      cogs: 10,
      salePrice: 25,
      stockByWarehouse: {
        'wh-casa-jesus': 5,
      },
      fifoBatches: [
        {
          batchId: 'b-2',
          batchName: 'Lote Base',
          entryDate: '2026-12-01',
          initialQuantity: 5,
          remainingQuantity: 5,
          unitCost: 10,
        },
      ],
    },
  ];
}

test('planMultiItemWarehouseTransfer moves multiple SKUs atomically preserving total global stock', () => {
  const inventory = makeInventory();
  const origin = WAREHOUSES.find((w) => w.id === 'wh-casa-jesus')!;
  const dest = WAREHOUSES.find((w) => w.id === 'wh-casa-gabriel')!;

  const res = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: dest,
    lines: [
      { skuId: 'sku-rm-m', quantity: 3 },
      { skuId: 'sku-fcb-l', quantity: 2 },
    ],
    note: 'Reposición para stand del fin de semana',
    actor: MAIN_ADMIN,
    clientOperationId: 'op-tr-multi-001',
    nowIso: '2026-12-25T18:00:00.000Z',
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  const rmAfter = res.updatedInventory.find((i) => i.id === 'sku-rm-m')!;
  const fcbAfter = res.updatedInventory.find((i) => i.id === 'sku-fcb-l')!;

  assert.equal(getSkuStockInWarehouse(rmAfter, 'wh-casa-jesus'), 1);
  assert.equal(getSkuStockInWarehouse(rmAfter, 'wh-casa-gabriel'), 5);
  assert.equal(rmAfter.stock, 6);

  assert.equal(getSkuStockInWarehouse(fcbAfter, 'wh-casa-jesus'), 3);
  assert.equal(getSkuStockInWarehouse(fcbAfter, 'wh-casa-gabriel'), 2);
  assert.equal(fcbAfter.stock, 5);

  // Registro inmutable único con origen y destino explícitos y detalle multi-ítem
  assert.equal(res.movement.id, 'wmov-op-tr-multi-001');
  assert.equal(res.movement.type, 'transferencia');
  assert.equal(res.movement.warehouseId, 'wh-casa-jesus');
  assert.equal(res.movement.targetWarehouseId, 'wh-casa-gabriel');
  assert.equal(res.movement.originWarehouseName, 'Casa de Jesús');
  assert.equal(res.movement.destinationWarehouseName, 'Casa de Gabriel');
  assert.equal(res.movement.quantity, 5);
  assert.equal(res.movement.items?.length, 2);
  assert.equal(res.movement.clientOperationId, 'op-tr-multi-001');
  assert.equal(res.movement.note, 'Reposición para stand del fin de semana');

  // El inventario original no se mutó
  assert.equal(getSkuStockInWarehouse(inventory[0], 'wh-casa-jesus'), 4);
});

test('planMultiItemWarehouseTransfer rolls back everything when any line lacks stock, duplicates exceed stock, origin === dest, or qty <= 0', () => {
  const inventory = makeInventory();
  const origin = WAREHOUSES.find((w) => w.id === 'wh-casa-jesus')!;
  const dest = WAREHOUSES.find((w) => w.id === 'wh-casa-gabriel')!;
  const inactive = WAREHOUSES.find((w) => w.id === 'wh-inactivo')!;

  // 1) Primera línea válida (rm: 1), segunda excede stock en origen (fcb: 6 > 5) -> rechazo total
  const partialFail = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: dest,
    lines: [
      { skuId: 'sku-rm-m', quantity: 1 },
      { skuId: 'sku-fcb-l', quantity: 6 },
    ],
    actor: MAIN_ADMIN,
    clientOperationId: 'op-fail-1',
  });
  assert.equal(partialFail.ok, false);
  assert.match(partialFail.ok ? '' : partialFail.error, /insuficiente/i);
  assert.equal(getSkuStockInWarehouse(inventory[0], 'wh-casa-jesus'), 4);

  // 2) Líneas duplicadas del mismo SKU cuya suma excede el stock (3 + 2 = 5 > 4)
  const dupExceed = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: dest,
    lines: [
      { skuId: 'sku-rm-m', quantity: 3 },
      { skuId: 'sku-rm-m', quantity: 2 },
    ],
    actor: MAIN_ADMIN,
    clientOperationId: 'op-fail-dup',
  });
  assert.equal(dupExceed.ok, false);
  assert.match(dupExceed.ok ? '' : dupExceed.error, /insuficiente/i);

  // 3) Origen === destino prohibido
  const sameWh = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: origin,
    lines: [{ skuId: 'sku-rm-m', quantity: 1 }],
    actor: MAIN_ADMIN,
    clientOperationId: 'op-fail-same',
  });
  assert.equal(sameWh.ok, false);
  assert.match(sameWh.ok ? '' : sameWh.error, /distintos/i);

  // 4) Cantidad <= 0 o no entera prohibida
  const zeroQty = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: dest,
    lines: [{ skuId: 'sku-rm-m', quantity: 0 }],
    actor: MAIN_ADMIN,
    clientOperationId: 'op-fail-zero',
  });
  assert.equal(zeroQty.ok, false);

  const floatQty = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: dest,
    lines: [{ skuId: 'sku-rm-m', quantity: 1.5 }],
    actor: MAIN_ADMIN,
    clientOperationId: 'op-fail-float',
  });
  assert.equal(floatQty.ok, false);

  // 5) Almacén inactivo prohibido
  const inactiveWh = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: inactive,
    lines: [{ skuId: 'sku-rm-m', quantity: 1 }],
    actor: MAIN_ADMIN,
    clientOperationId: 'op-fail-inactive',
  });
  assert.equal(inactiveWh.ok, false);
  assert.match(inactiveWh.ok ? '' : inactiveWh.error, /inactivo/i);
});

test('RBAC restricts no_movilizable warehouse transfers strictly to jesusalbertocesararanda@gmail.com', () => {
  const inventory = makeInventory();
  const origin = WAREHOUSES.find((w) => w.id === 'wh-casa-jesus')!;
  const restricted = WAREHOUSES.find(
    (w) => w.id === DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
  )!;

  // UI helper oculta no_movilizable para usuarios no autorizados
  assert.equal(
    getActiveTransferWarehouses(WAREHOUSES, SECONDARY_ADMIN).some(
      (w) => w.id === DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
    ),
    false,
  );
  assert.equal(
    getActiveTransferWarehouses(WAREHOUSES, PARTNER_JOSUE).some(
      (w) => w.id === DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
    ),
    false,
  );
  assert.equal(
    getActiveTransferWarehouses(WAREHOUSES, MAIN_ADMIN).some(
      (w) => w.id === DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
    ),
    true,
  );

  // Dominio bloquea destino no_movilizable para admin secundario y socio
  for (const actor of [SECONDARY_ADMIN, PARTNER_JOSUE]) {
    const denied = planMultiItemWarehouseTransfer({
      inventory,
      sourceWarehouse: origin,
      targetWarehouse: restricted,
      lines: [{ skuId: 'sku-rm-m', quantity: 1 }],
      actor,
      clientOperationId: `op-rbac-denied-${actor.id}`,
    });
    assert.equal(denied.ok, false);
    assert.match(denied.ok ? '' : denied.error, /jesusalbertocesararanda/i);
  }

  // Dominio permite traslado hacia no_movilizable únicamente al admin principal
  const allowed = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: restricted,
    lines: [{ skuId: 'sku-rm-m', quantity: 1 }],
    note: 'Separación por defecto de fábrica',
    actor: MAIN_ADMIN,
    clientOperationId: 'op-rbac-main-ok',
  });
  assert.equal(allowed.ok, true);
  if (!allowed.ok) return;
  const rm = allowed.updatedInventory.find((i) => i.id === 'sku-rm-m')!;
  assert.equal(getSkuStockInWarehouse(rm, DEFAULT_NON_MOVABLE_WAREHOUSE_ID), 1);
  assert.equal(getSkuStockInWarehouse(rm, 'wh-casa-jesus'), 3);
  assert.equal(rm.stock, 6);
});

test('normalizeWarehouseMovements preserves origin/destination names and multi-item lines and enforces idempotency by id', () => {
  const mov: WarehouseMovementRecord = {
    id: 'wmov-op-dup-1',
    warehouseId: 'wh-casa-jesus',
    targetWarehouseId: 'wh-casa-gabriel',
    originWarehouseName: 'Casa de Jesús',
    destinationWarehouseName: 'Casa de Gabriel',
    skuId: 'sku-rm-m',
    type: 'transferencia',
    quantity: 4,
    items: [
      {
        skuId: 'sku-rm-m',
        team: 'Real Madrid',
        modelLabel: 'Real Madrid Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 2,
      },
      {
        skuId: 'sku-fcb-l',
        team: 'FC Barcelona',
        modelLabel: 'Barcelona Local 25/26',
        version: 'Fan',
        size: 'L',
        quantity: 2,
      },
    ],
    note: 'Evento deportivo',
    createdAt: '2026-12-25T19:00:00.000Z',
    createdBy: 'Jesús César',
    clientOperationId: 'op-dup-1',
  };

  // Pasar dos veces el mismo movimiento debe deduplicarse por id
  const normalized = normalizeWarehouseMovements([mov, { ...mov }]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].originWarehouseName, 'Casa de Jesús');
  assert.equal(normalized[0].destinationWarehouseName, 'Casa de Gabriel');
  assert.equal(normalized[0].items?.length, 2);
  assert.equal(normalized[0].note, 'Evento deportivo');
});

test('buildWarehouseTransferVoucher generates deterministic 1:1 dynamic receipt without mutating state or storing base64', () => {
  const inventory = makeInventory();
  const origin = WAREHOUSES.find((w) => w.id === 'wh-casa-jesus')!;
  const dest = WAREHOUSES.find((w) => w.id === 'wh-casa-gabriel')!;

  const plan = planMultiItemWarehouseTransfer({
    inventory,
    sourceWarehouse: origin,
    targetWarehouse: dest,
    lines: [
      { skuId: 'sku-rm-m', quantity: 2 },
      { skuId: 'sku-fcb-l', quantity: 1 },
    ],
    note: 'Reposición showroom',
    actor: MAIN_ADMIN,
    clientOperationId: 'op-voucher-123456',
    nowIso: '2026-12-25T20:00:00.000Z',
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;

  const movSnapshot = JSON.stringify(plan.movement);
  const invSnapshot = JSON.stringify(plan.updatedInventory);

  // Invocar múltiples veces genera exactamente el mismo comprobante 1:1
  const v1 = buildWarehouseTransferVoucher(plan.movement, {
    warehouses: WAREHOUSES,
    inventory: plan.updatedInventory,
  });
  const v2 = buildWarehouseTransferVoucher(plan.movement, {
    warehouses: WAREHOUSES,
    inventory: plan.updatedInventory,
  });

  assert.deepEqual(v1, v2);
  assert.equal(v1.type, 'warehouse_transfer');
  assert.equal(v1.movementId, plan.movement.id);
  assert.equal(v1.originWarehouseName, 'Casa de Jesús');
  assert.equal(v1.destinationWarehouseName, 'Casa de Gabriel');
  assert.equal(v1.operatorName, 'Jesús César');
  assert.equal(v1.note, 'Reposición showroom');
  assert.equal(v1.totalUnits, 3);
  assert.equal(v1.items.length, 2);

  // Nombre de archivo consistente para descarga JPG
  const filename = getVoucherFilename(v1);
  assert.match(filename, /^X4SPORT_Traslado_TRS-.*_2026-12-25\.jpg$/);

  // Cero mutación y cero almacenamiento redundante (sin base64/imágenes embebidas)
  assert.equal(JSON.stringify(plan.movement), movSnapshot);
  assert.equal(JSON.stringify(plan.updatedInventory), invSnapshot);
  assert.equal(JSON.stringify(v1).includes('data:image'), false);
});
