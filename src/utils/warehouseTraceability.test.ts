import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../data/initialState';
import type { AppState, InventoryItem, SaleRecord, WarehouseRecord } from '../types/erp';
import {
  createImportOrder,
  receiveImportBatch,
  registerDirectPurchaseBatch,
  registerMultiItemSale,
  voidSaleTransaction,
} from './finance';
import { buildSaleVoucher, buildSaleVoucherSummary } from './voucherBuilders';
import {
  ALL_WAREHOUSES_FILTER_VALUE,
  DEFAULT_AVAILABLE_WAREHOUSE_ID,
  DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
  getActiveDestinationWarehouses,
  getAvailableOriginWarehousesForSku,
  getFilteredStateForWarehouse,
  getSkuStockInWarehouse,
} from './warehouses';

const MAIN_ADMIN_EMAIL = 'jesusalbertocesararanda@gmail.com';
const SECONDARY_EMAIL = 'josue@x4sport.app';

function buildFixtureState(): AppState {
  const base = createInitialState();
  const warehouses: WarehouseRecord[] = [
    {
      id: DEFAULT_AVAILABLE_WAREHOUSE_ID,
      name: 'Almacén Principal',
      type: 'disponible',
      active: true,
      createdAt: '2026-12-01T00:00:00Z',
      createdBy: MAIN_ADMIN_EMAIL,
    },
    {
      id: 'wh-casa-jesus',
      name: 'Casa de Jesús',
      type: 'disponible',
      active: true,
      createdAt: '2026-12-01T00:00:00Z',
      createdBy: MAIN_ADMIN_EMAIL,
    },
    {
      id: 'wh-casa-gabriel',
      name: 'Casa de Gabriel',
      type: 'disponible',
      active: true,
      createdAt: '2026-12-01T00:00:00Z',
      createdBy: MAIN_ADMIN_EMAIL,
    },
    {
      id: 'wh-inactivo',
      name: 'Depósito Cerrado',
      type: 'disponible',
      active: false,
      createdAt: '2026-12-01T00:00:00Z',
      createdBy: MAIN_ADMIN_EMAIL,
    },
    {
      id: DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
      name: 'Almacén de Dañados / Mermas',
      type: 'no_movilizable',
      active: true,
      createdAt: '2026-12-01T00:00:00Z',
      createdBy: MAIN_ADMIN_EMAIL,
    },
  ];

  const skuA: InventoryItem = {
    id: 'sku-rm-local-m',
    team: 'Real Madrid',
    model: 'Real Madrid Local 25/26',
    version: 'Player',
    size: 'M',
    stock: 9,
    cogs: 12,
    salePrice: 30,
    stockByWarehouse: {
      'wh-casa-jesus': 4,
      'wh-casa-gabriel': 3,
      [DEFAULT_NON_MOVABLE_WAREHOUSE_ID]: 2,
    },
    fifoBatches: [
      {
        batchId: 'b-init-1',
        batchName: 'Lote Inicial',
        entryDate: '2026-12-01',
        initialQuantity: 9,
        remainingQuantity: 9,
        unitCost: 12,
      },
    ],
  };

  const skuB: InventoryItem = {
    id: 'sku-fcb-local-l',
    team: 'FC Barcelona',
    model: 'Barcelona Local 25/26',
    version: 'Fan',
    size: 'L',
    stock: 5,
    cogs: 10,
    salePrice: 25,
    stockByWarehouse: {
      'wh-casa-gabriel': 5,
    },
    fifoBatches: [
      {
        batchId: 'b-init-2',
        batchName: 'Lote Inicial',
        entryDate: '2026-12-01',
        initialQuantity: 5,
        remainingQuantity: 5,
        unitCost: 10,
      },
    ],
  };

  return {
    ...base,
    warehouses,
    warehouseMovements: [],
    inventory: [skuA, skuB],
    sales: [],
    purchases: [],
    purchaseBatches: [],
    movements: [],
    receivables: [],
    funds: {
      ...base.funds,
      replacement: 500,
    },
  };
}

test('getAvailableOriginWarehousesForSku excludes inactive, zero-stock, and no_movilizable warehouses', () => {
  const state = buildFixtureState();
  const skuA = state.inventory[0];
  const options = getAvailableOriginWarehousesForSku(skuA, state.warehouses);
  assert.deepEqual(
    options.map((o) => ({ id: o.warehouse.id, stock: o.stock })),
    [
      { id: 'wh-casa-gabriel', stock: 3 },
      { id: 'wh-casa-jesus', stock: 4 },
    ],
  );
});

test('multi-item sale deducts exact stockByWarehouse per item, records internal movements, and hides warehouse from customer invoice', () => {
  const state = buildFixtureState();
  const res = registerMultiItemSale(state, {
    saleDate: '2026-12-20',
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
    paymentMethod: 'Efectivo ($)',
    customerName: 'Carlos Pérez',
    clientOperationId: 'op-multi-wh-1',
    actorName: 'Jesús César',
    actorEmail: MAIN_ADMIN_EMAIL,
    items: [
      {
        skuId: 'sku-rm-local-m',
        quantity: 2,
        unitPrice: 30,
        originWarehouseId: 'wh-casa-jesus',
        originWarehouseName: 'Casa de Jesús',
      },
      {
        skuId: 'sku-fcb-local-l',
        quantity: 1,
        unitPrice: 25,
        originWarehouseId: 'wh-casa-gabriel',
        originWarehouseName: 'Casa de Gabriel',
      },
    ],
  });

  assert.equal(res.ok, true, res.error);
  const next = res.state;
  const skuA = next.inventory.find((i) => i.id === 'sku-rm-local-m')!;
  const skuB = next.inventory.find((i) => i.id === 'sku-fcb-local-l')!;

  // Deducción exacta por almacén (sin tocar no_movilizable ni otros almacenes)
  assert.equal(getSkuStockInWarehouse(skuA, 'wh-casa-jesus'), 2);
  assert.equal(getSkuStockInWarehouse(skuA, 'wh-casa-gabriel'), 3);
  assert.equal(getSkuStockInWarehouse(skuA, DEFAULT_NON_MOVABLE_WAREHOUSE_ID), 2);
  assert.equal(skuA.stock, 7);

  assert.equal(getSkuStockInWarehouse(skuB, 'wh-casa-gabriel'), 4);
  assert.equal(skuB.stock, 4);

  // Trazabilidad interna por línea en la venta
  const sale = next.sales[0];
  assert.equal(sale.items?.length, 2);
  assert.equal(sale.items?.[0].originWarehouseId, 'wh-casa-jesus');
  assert.equal(sale.items?.[0].originWarehouseName, 'Casa de Jesús');
  assert.equal(sale.items?.[1].originWarehouseId, 'wh-casa-gabriel');
  assert.equal(sale.items?.[1].originWarehouseName, 'Casa de Gabriel');

  // Movimientos internos de almacén (type: 'venta')
  const wMovs = next.warehouseMovements ?? [];
  assert.equal(wMovs.length, 2);
  assert.ok(wMovs.every((m) => m.type === 'venta'));
  assert.deepEqual(
    wMovs.map((m) => ({ wh: m.warehouseId, qty: m.quantity })).sort((a, b) => a.wh.localeCompare(b.wh)),
    [
      { wh: 'wh-casa-gabriel', qty: 1 },
      { wh: 'wh-casa-jesus', qty: 2 },
    ],
  );

  // Visibilidad interna en historial AuditMovement
  const saleAudit = next.movements.find((m) => m.type === 'sale');
  assert.ok(saleAudit, 'Debe existir AuditMovement tipo sale');
  assert.match(saleAudit.description, /Venta \(Salida\) — Origen:/);
  assert.match(saleAudit.description, /Casa de Jesús/);
  assert.match(saleAudit.description, /Casa de Gabriel/);
  assert.deepEqual(
    [...(saleAudit.warehouseIds ?? [])].sort(),
    ['wh-casa-gabriel', 'wh-casa-jesus'],
  );

  // PRIVACIDAD ESTRICTA: la factura / comprobante del cliente JAMÁS expone almacén de origen
  const voucherJson = JSON.stringify(buildSaleVoucher(sale, { bcvRate: 50 }));
  const summaryJson = JSON.stringify(buildSaleVoucherSummary(sale));
  for (const forbidden of [
    'wh-casa-jesus',
    'wh-casa-gabriel',
    'Casa de Jesús',
    'Casa de Gabriel',
    'originWarehouse',
    'Origen:',
  ]) {
    assert.equal(
      voucherJson.includes(forbidden),
      false,
      `buildSaleVoucher filtró información interna: ${forbidden}`,
    );
    assert.equal(
      summaryJson.includes(forbidden),
      false,
      `buildSaleVoucherSummary filtró información interna: ${forbidden}`,
    );
  }

  // Anular la venta restaura cada unidad a su almacén de origen exacto
  const voidRes = voidSaleTransaction(next, {
    saleId: sale.id,
    reason: 'Error de prueba',
    actorName: 'Jesús César',
    actorRole: 'admin',
  });
  assert.equal(voidRes.ok, true, voidRes.error);
  const restoredA = voidRes.state.inventory.find((i) => i.id === 'sku-rm-local-m')!;
  const restoredB = voidRes.state.inventory.find((i) => i.id === 'sku-fcb-local-l')!;
  assert.equal(getSkuStockInWarehouse(restoredA, 'wh-casa-jesus'), 4);
  assert.equal(getSkuStockInWarehouse(restoredA, 'wh-casa-gabriel'), 3);
  assert.equal(getSkuStockInWarehouse(restoredB, 'wh-casa-gabriel'), 5);
});

test('sale rejects insufficient stock in a single warehouse and rejects no_movilizable origin even for main admin', () => {
  const state = buildFixtureState();

  // Stock total de skuA es 9 (7 comercializable), pero Casa de Gabriel solo tiene 3
  const lowWh = registerMultiItemSale(state, {
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
    paymentMethod: 'Efectivo ($)',
    actorEmail: MAIN_ADMIN_EMAIL,
    items: [
      {
        skuId: 'sku-rm-local-m',
        quantity: 4,
        unitPrice: 30,
        originWarehouseId: 'wh-casa-gabriel',
      },
    ],
  });
  assert.equal(lowWh.ok, false);
  assert.match(lowWh.error ?? '', /insuficiente|disponible/i);

  // Almacén no_movilizable siempre bloqueado para ventas
  const restricted = registerMultiItemSale(state, {
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
    paymentMethod: 'Efectivo ($)',
    actorEmail: MAIN_ADMIN_EMAIL,
    items: [
      {
        skuId: 'sku-rm-local-m',
        quantity: 1,
        unitPrice: 30,
        originWarehouseId: DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
      },
    ],
  });
  assert.equal(restricted.ok, false);
  assert.match(restricted.error ?? '', /no movilizable|comercializables|disponible/i);
});

test('purchases increment stockByWarehouse[destination], enforce RBAC for no_movilizable, and log entrada movements', () => {
  const state = buildFixtureState();

  // Usuario secundario NO ve ni puede usar no_movilizable
  const secondaryOptions = getActiveDestinationWarehouses(state.warehouses, SECONDARY_EMAIL);
  assert.equal(
    secondaryOptions.some((w) => w.id === DEFAULT_NON_MOVABLE_WAREHOUSE_ID),
    false,
  );
  const deniedDirect = registerDirectPurchaseBatch(state, {
    entryDate: '2026-12-20',
    referenceName: 'Ingreso Mermas No Autorizado',
    shippingType: 'Aéreo',
    totalFreightCost: 0,
    fundingSource: 'replacement',
    isDirectReception: true,
    destinationWarehouseId: DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
    actorEmail: SECONDARY_EMAIL,
    items: [
      {
        team: 'Real Madrid',
        model: 'Real Madrid Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 2,
        factoryUnitCost: 10,
        salePrice: 30,
      },
    ],
  });
  assert.equal(deniedDirect.ok, false);
  assert.match(deniedDirect.error ?? '', /jesusalbertocesararanda|restringido|autoriz|permiso/i);

  // Admin principal SÍ puede ingresar compra directa a Casa de Jesús
  const directOk = registerDirectPurchaseBatch(state, {
    entryDate: '2026-12-20',
    referenceName: 'Reposición Casa Jesús',
    shippingType: 'Aéreo',
    totalFreightCost: 0,
    fundingSource: 'replacement',
    isDirectReception: true,
    destinationWarehouseId: 'wh-casa-jesus',
    destinationWarehouseName: 'Casa de Jesús',
    clientOperationId: 'op-purchase-direct-1',
    actorEmail: MAIN_ADMIN_EMAIL,
    actorName: 'Jesús César',
    items: [
      {
        team: 'Real Madrid',
        model: 'Real Madrid Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 3,
        factoryUnitCost: 11,
        salePrice: 30,
      },
    ],
  });
  assert.equal(directOk.ok, true, directOk.error);
  const skuAfterDirect = directOk.state.inventory.find((i) => i.id === 'sku-rm-local-m')!;
  assert.equal(getSkuStockInWarehouse(skuAfterDirect, 'wh-casa-jesus'), 7);
  assert.equal(skuAfterDirect.stock, 12);
  assert.equal(directOk.state.purchaseBatches[0].destinationWarehouseId, 'wh-casa-jesus');
  assert.equal(directOk.state.purchases[0].destinationWarehouseId, 'wh-casa-jesus');
  assert.equal(
    (directOk.state.warehouseMovements ?? []).some(
      (m) => m.type === 'entrada' && m.warehouseId === 'wh-casa-jesus' && m.quantity === 3,
    ),
    true,
  );

  // Recepción de lote en tránsito hacia almacén no_movilizable autorizada para Admin Principal
  const orderRes = createImportOrder(directOk.state, {
    entryDate: '2026-12-21',
    referenceName: 'Lote Tránsito Test',
    shippingType: 'Aéreo',
    totalFreightCost: 10,
    fundingSource: 'replacement',
    actorEmail: MAIN_ADMIN_EMAIL,
    items: [
      {
        team: 'FC Barcelona',
        model: 'Barcelona Local 25/26',
        version: 'Fan',
        size: 'L',
        quantity: 2,
        factoryUnitCost: 10,
        salePrice: 25,
      },
    ],
  });
  assert.equal(orderRes.ok, true, orderRes.error);
  const batchId = orderRes.state.purchaseBatches[0].id;

  const recvRes = receiveImportBatch(orderRes.state, {
    batchId,
    receivedDate: '2026-12-22',
    actualFreightCost: 10,
    destinationWarehouseId: DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
    destinationWarehouseName: 'Almacén de Dañados / Mermas',
    clientOperationId: 'op-recv-wh-1',
    actorEmail: MAIN_ADMIN_EMAIL,
    actorName: 'Jesús César',
    receivedItems: [{ itemIndex: 0, receivedQuantity: 2, salePrice: 25 }],
  });
  assert.equal(recvRes.ok, true, recvRes.error);
  const skuB = recvRes.state.inventory.find((i) => i.id === 'sku-fcb-local-l')!;
  assert.equal(getSkuStockInWarehouse(skuB, DEFAULT_NON_MOVABLE_WAREHOUSE_ID), 2);
  assert.equal(getSkuStockInWarehouse(skuB, 'wh-casa-gabriel'), 5);
  assert.equal(skuB.stock, 7);
  const recvBatch = recvRes.state.purchaseBatches.find((b) => b.id === batchId)!;
  assert.equal(recvBatch.destinationWarehouseId, DEFAULT_NON_MOVABLE_WAREHOUSE_ID);
});

test('getFilteredStateForWarehouse preserves exact state ref on Todos and slices multi-warehouse sales without double counting', () => {
  const state = buildFixtureState();
  // Venta multi-almacén (2u Casa de Jesús = $60, 1u Casa de Gabriel = $25 -> total $85, 3u)
  const saleRes = registerMultiItemSale(state, {
    saleDate: '2026-12-20',
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
    paymentMethod: 'Efectivo ($)',
    actorEmail: MAIN_ADMIN_EMAIL,
    items: [
      {
        skuId: 'sku-rm-local-m',
        quantity: 2,
        unitPrice: 30,
        originWarehouseId: 'wh-casa-jesus',
        originWarehouseName: 'Casa de Jesús',
      },
      {
        skuId: 'sku-fcb-local-l',
        quantity: 1,
        unitPrice: 25,
        originWarehouseId: 'wh-casa-gabriel',
        originWarehouseName: 'Casa de Gabriel',
      },
    ],
  });
  assert.equal(saleRes.ok, true, saleRes.error);

  // Venta legacy sin originWarehouseId -> debe atribuirse a wh-principal
  const legacySale: SaleRecord = {
    ...saleRes.state.sales[0],
    id: 'sale-legacy-1',
    invoiceNumber: '#LEG1',
    quantity: 1,
    finalPrice: 30,
    items: [
      {
        skuId: 'sku-rm-local-m',
        team: 'Real Madrid',
        modelLabel: 'Real Madrid Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 1,
        unitPrice: 30,
        subtotal: 30,
        unitCogs: 12,
        totalLineCogs: 12,
      },
    ],
  };

  const fullState: AppState = {
    ...saleRes.state,
    sales: [...saleRes.state.sales, legacySale],
  };

  // En 'Todos' devuelve exactamente la misma referencia y totales globales intactos
  const allView = getFilteredStateForWarehouse(fullState, ALL_WAREHOUSES_FILTER_VALUE);
  assert.equal(allView, fullState);

  const totalUnitsAll = allView.sales.reduce((s, x) => s + x.quantity, 0);
  const totalRevAll = allView.sales.reduce((s, x) => s + x.finalPrice, 0);
  assert.equal(totalUnitsAll, 4);
  assert.equal(totalRevAll, 115);

  // Suma entre almacenes individuales === total global (cero doble conteo)
  const jesusView = getFilteredStateForWarehouse(fullState, 'wh-casa-jesus');
  const gabrielView = getFilteredStateForWarehouse(fullState, 'wh-casa-gabriel');
  const principalView = getFilteredStateForWarehouse(fullState, DEFAULT_AVAILABLE_WAREHOUSE_ID);

  assert.equal(jesusView.sales.reduce((s, x) => s + x.quantity, 0), 2);
  assert.equal(jesusView.sales.reduce((s, x) => s + x.finalPrice, 0), 60);

  assert.equal(gabrielView.sales.reduce((s, x) => s + x.quantity, 0), 1);
  assert.equal(gabrielView.sales.reduce((s, x) => s + x.finalPrice, 0), 25);

  assert.equal(principalView.sales.reduce((s, x) => s + x.quantity, 0), 1);
  assert.equal(principalView.sales.reduce((s, x) => s + x.finalPrice, 0), 30);

  assert.equal(
    jesusView.sales.reduce((s, x) => s + x.finalPrice, 0) +
      gabrielView.sales.reduce((s, x) => s + x.finalPrice, 0) +
      principalView.sales.reduce((s, x) => s + x.finalPrice, 0),
    totalRevAll,
  );
  assert.equal(
    jesusView.sales.reduce((s, x) => s + x.quantity, 0) +
      gabrielView.sales.reduce((s, x) => s + x.quantity, 0) +
      principalView.sales.reduce((s, x) => s + x.quantity, 0),
    totalUnitsAll,
  );

  // Inventario filtrado muestra únicamente el stock de ese almacén
  assert.equal(
    jesusView.inventory.reduce((s, i) => s + i.stock, 0),
    2,
  );
  assert.equal(
    gabrielView.inventory.reduce((s, i) => s + i.stock, 0),
    7,
  );
});
