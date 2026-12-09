import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../data/initialState';
import type {
  AppState,
  AuditMovement,
  CapitalInjectionRecord,
  InventoryAdjustmentRecord,
  OperatingExpenseRecord,
  PurchaseBatchRecord,
  ReceivableItem,
  ReturnExchangeRecord,
  SaleRecord,
} from '../types/erp';
import { calculateFourLayerMatrixConsolidated } from './finance';
import {
  DEFAULT_REPORT_FILTERS,
  filterAdjustmentsReportRows,
  filterBulkImportsReportRows,
  filterCustomersReportRows,
  filterPurchasesReportRows,
  filterReturnsReportRows,
  filterSalesReportRows,
  filterStockMovementsReportRows,
} from './reports';
import {
  resolveVoucherFromInventoryMovement,
  resolveVoucherFromMovement,
  resolveVoucherFromReportRow,
  type InventoryMovementVoucherSource,
} from './movementVoucherResolver';
import {
  getVoucherFilename,
  LEGACY_VOUCHER_OPERATOR_FALLBACK,
  type VoucherReceiptData,
} from './voucherBuilders';

function getActorFromVoucher(v: VoucherReceiptData): string {
  switch (v.type) {
    case 'expense':
      return v.recordedBy;
    case 'partner_payout':
      return v.authorizedBy;
    default:
      return v.operatorName;
  }
}

function makeRichTestState(): AppState {
  const base = createInitialState();
  const bd = calculateFourLayerMatrixConsolidated(50, 14, 'Gabriel');

  const saleActive: SaleRecord = {
    ...base.sales[0],
    id: 'sale-doc-101',
    invoiceNumber: '#0101',
    saleDate: '2026-11-28',
    customerName: 'Carlos Mendoza',
    customerCity: 'Guacara',
    customerPhone: '0414-1112233',
    seller: 'Gabriel',
    paymentStatus: 'Cobrado',
    paymentMethod: 'Pago Móvil / Bs',
    finalPrice: 50,
    paidAmount: 50,
    quantity: 2,
    createdBy: 'Josué Ojeda',
    breakdown: bd,
    createdAt: '2026-11-28T14:00:00.000Z',
    items: [
      {
        skuId: 'sku-fcb-m',
        modelLabel: 'Barcelona 25/26',
        team: 'Barcelona',
        version: 'Player',
        size: 'M',
        quantity: 2,
        unitCogs: 7,
        totalLineCogs: 14,
        unitPrice: 25,
        subtotal: 50,
      },
    ],
  };

  const saleVoided: SaleRecord = {
    ...saleActive,
    id: 'sale-doc-102',
    invoiceNumber: '#0102',
    voided: true,
    voidedAt: '2026-11-28T15:00:00.000Z',
    voidedBy: 'Jesús César',
    voidReason: 'Error de talla al facturar',
    createdAt: '2026-11-28T14:30:00.000Z',
  };

  const saleCredit: SaleRecord = {
    ...saleActive,
    id: 'sale-doc-103',
    invoiceNumber: '#0103',
    paymentStatus: 'Pendiente',
    paidAmount: 20,
    convertedToCreditAt: '2026-11-28T16:00:00.000Z',
    convertedToCreditBy: 'Jesús César',
    createdAt: '2026-11-28T15:30:00.000Z',
  };

  const directBatch: PurchaseBatchRecord = {
    id: 'batch-doc-direct',
    status: 'RECIBIDO EN BODEGA',
    isDirectReception: true,
    fundingSource: 'replacement',
    entryDate: '2026-11-26',
    receivedDate: '2026-11-26',
    supplier: 'Proveedor Caracas',
    referenceName: 'Compra Directa #26',
    shippingType: 'Aéreo',
    orderedTotalUnits: 5,
    totalUnits: 5,
    totalFactoryCost: 45,
    estimatedFreightCost: 0,
    totalFreightCost: 0,
    freightPerUnit: 0,
    totalLandedCost: 45,
    createdBy: 'Jesús César',
    createdAt: '2026-11-26T10:00:00.000Z',
    receivedAt: '2026-11-26T10:00:00.000Z',
    items: [
      {
        team: 'Real Madrid',
        model: 'Real Madrid 25/26',
        version: 'Player',
        size: 'L',
        orderedQuantity: 5,
        quantity: 5,
        factoryUnitCost: 9,
        proratedFreightPerUnit: 0,
        landedUnitCost: 9,
        lineFactoryTotal: 45,
        lineLandedTotal: 45,
      },
    ],
  };

  const transitBatch: PurchaseBatchRecord = {
    ...directBatch,
    id: 'batch-doc-transit',
    status: 'EN TRÁNSITO',
    isDirectReception: false,
    shippingType: 'Marítimo',
    referenceName: 'Importación Marítima Nov',
    estimatedArrivalDate: '2027-02-15',
    totalFactoryCost: 180,
    estimatedFreightCost: 40,
    totalLandedCost: 220,
    createdAt: '2026-11-27T10:00:00.000Z',
    receivedAt: undefined,
  };

  const receivedBatch: PurchaseBatchRecord = {
    ...directBatch,
    id: 'batch-doc-recv',
    status: 'RECIBIDO EN BODEGA',
    isDirectReception: false,
    referenceName: 'Lote Aéreo #88',
    diasTranscurridos: 14,
    totalFactoryCost: 100,
    totalFreightCost: 25,
    freightPerUnit: 5,
    totalLandedCost: 125,
    receivedBy: 'Gabriel Guevara',
    createdAt: '2026-11-14T10:00:00.000Z',
    receivedAt: '2026-11-28T11:00:00.000Z',
  };

  const recPartial: ReceivableItem = {
    id: 'rec-doc-1',
    debtor: 'María Pérez',
    amount: 15,
    originalAmount: 50,
    paidAmount: 35,
    saleId: 'sale-doc-103',
    paymentMethod: 'Efectivo ($)',
    lastCollectedBy: 'Josué Ojeda',
    createdAt: '2026-11-28T16:00:00.000Z',
    installments: [
      {
        id: 'inst-1',
        amount: 20,
        paymentMethod: 'Efectivo ($)',
        collectedBy: 'Jesús César',
        createdAt: '2026-11-28T16:00:00.000Z',
      },
      {
        id: 'inst-2',
        amount: 15,
        paymentMethod: 'Pago Móvil / Bs',
        collectedBy: 'Josué Ojeda',
        createdAt: '2026-11-29T12:00:00.000Z',
      },
    ],
  };

  const retRec: ReturnExchangeRecord = {
    id: 'ret-doc-1',
    type: 'Cambio',
    saleId: 'sale-doc-101',
    invoiceNumber: '#0101',
    returnedSkuId: 'sku-fcb-m',
    returnedModelLabel: 'Barcelona 25/26',
    returnedVersion: 'Player',
    returnedSize: 'M',
    returnedQuantity: 1,
    returnedUnitPrice: 25,
    returnedTotal: 25,
    replacementSkuId: 'sku-fcb-l',
    replacementModelLabel: 'Barcelona 25/26',
    replacementVersion: 'Player',
    replacementSize: 'L',
    replacementQuantity: 1,
    replacementUnitPrice: 25,
    replacementTotal: 25,
    differenceUsd: 0,
    paymentMethod: 'Efectivo ($)',
    reason: 'Cambio de talla M por L',
    customerName: 'Carlos Mendoza',
    processedBy: 'Gabriel Guevara',
    createdAt: '2026-11-29T13:00:00.000Z',
  };

  const expRec: OperatingExpenseRecord = {
    id: 'exp-doc-1',
    concept: 'Compra de bolsas empaque',
    category: 'Logística/Producción',
    amount: 18,
    source: 'operatingFund',
    paymentMethod: 'Efectivo ($)',
    registeredBy: 'Jesús César',
    createdAt: '2026-11-29T14:00:00.000Z',
  };

  const injRec: CapitalInjectionRecord = {
    id: 'inj-doc-1',
    contributor: 'Jesús',
    concept: 'Refuerzo de caja',
    amount: 120,
    paymentMethod: 'Binance USDT',
    destination: 'growthReinvestment',
    registeredBy: 'Jesús César',
    createdAt: '2026-11-29T14:30:00.000Z',
  };

  const adjRec: InventoryAdjustmentRecord = {
    id: 'adj-doc-1',
    skuId: 'sku-fcb-m',
    modelLabel: 'Barcelona 25/26',
    version: 'Player',
    size: 'M',
    previousStock: 8,
    newStock: 7,
    delta: -1,
    fifoLossCost: 7,
    adjustmentType: 'descruce',
    targetSkuId: 'sku-fcb-l',
    targetModelLabel: 'Barcelona 25/26',
    targetVersion: 'Player',
    targetSize: 'L',
    reason: 'Descruce de inventario físico',
    userName: 'Jesús César',
    createdAt: '2026-11-29T15:00:00.000Z',
  };

  return {
    ...base,
    exchangeRates: { ...base.exchangeRates, bcv: 53.4, usdt: 58.2 },
    sales: [saleActive, saleVoided, saleCredit],
    purchaseBatches: [directBatch, transitBatch, receivedBatch],
    receivables: [recPartial],
    returns: [retRec],
    operatingExpenses: [expRec],
    capitalInjections: [injRec],
    inventoryAdjustments: [adjRec],
  };
}

test('resolveVoucherFromMovement resuelve los 13 tipos de AuditMovement + fallback sin retornar null ni operador vacío', () => {
  const state = makeRichTestState();

  const cases: Array<{
    mov: AuditMovement;
    expectedType: VoucherReceiptData['type'];
    expectedActorContains?: string;
  }> = [
    {
      mov: {
        id: 'm1',
        type: 'sale',
        description: 'Venta #0101 · Carlos Mendoza',
        amount: 50,
        registeredBy: 'Josué Ojeda',
        createdAt: '2026-11-28T14:00:00.000Z',
      },
      expectedType: 'sale',
      expectedActorContains: 'Josué',
    },
    {
      mov: {
        id: 'm2',
        type: 'sale_void',
        description: 'Anulación factura #0102 · Error de talla',
        amount: -50,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-28T15:00:00.000Z',
      },
      expectedType: 'sale',
    },
    {
      mov: {
        id: 'm3',
        type: 'sale_to_cxc',
        description: 'Conversión a crédito CxC #0103 · Carlos Mendoza',
        amount: -30,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-28T16:00:00.000Z',
      },
      expectedType: 'sale',
    },
    {
      mov: {
        id: 'm4',
        type: 'purchase',
        description: 'Compra Directa #26 recibida en bodega',
        amount: -45,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-26T10:00:00.000Z',
      },
      expectedType: 'purchase_direct',
    },
    {
      mov: {
        id: 'm4b',
        type: 'purchase',
        description: 'Orden en tránsito Importación Marítima Nov',
        amount: -180,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-27T10:00:00.000Z',
      },
      expectedType: 'purchase_transit',
    },
    {
      mov: {
        id: 'm4c',
        type: 'purchase',
        description: 'Recepción de carga Lote Aéreo #88',
        amount: -125,
        registeredBy: 'Gabriel Guevara',
        createdAt: '2026-11-28T11:00:00.000Z',
      },
      expectedType: 'purchase_received',
    },
    {
      mov: {
        id: 'm5',
        type: 'collection',
        description: 'Cobro abono CxC María Pérez',
        amount: 15,
        registeredBy: 'Josué Ojeda',
        createdAt: '2026-11-29T12:00:00.000Z',
      },
      expectedType: 'cxc_payment',
    },
    {
      mov: {
        id: 'm6',
        type: 'return_exchange',
        description: 'Cambio factura #0101 · Carlos Mendoza',
        amount: 0,
        registeredBy: 'Gabriel Guevara',
        createdAt: '2026-11-29T13:00:00.000Z',
      },
      expectedType: 'exchange_item',
    },
    {
      mov: {
        id: 'm7',
        type: 'expense',
        description: 'Gasto: Compra de bolsas empaque',
        amount: -18,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-29T14:00:00.000Z',
      },
      expectedType: 'expense',
    },
    {
      mov: {
        id: 'm8',
        type: 'capital_injection',
        description: 'Inyección de capital Jesús · Refuerzo de caja',
        amount: 120,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-29T14:30:00.000Z',
      },
      expectedType: 'capital_injection',
    },
    {
      mov: {
        id: 'm9',
        type: 'dividend_withdrawal',
        description: 'Pago de dividendos a Josué',
        amount: -40,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-29T14:40:00.000Z',
      },
      expectedType: 'partner_payout',
    },
    {
      mov: {
        id: 'm10',
        type: 'reinvestment',
        description: 'Reinversión de dividendos Gabriel',
        amount: 22.5,
        registeredBy: 'Gabriel Guevara',
        createdAt: '2026-11-29T14:50:00.000Z',
      },
      expectedType: 'partner_reinvestment',
    },
    {
      mov: {
        id: 'm11',
        type: 'adjustment',
        description: 'Descruce Barcelona 25/26 M -> L',
        amount: -7,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-29T15:00:00.000Z',
      },
      expectedType: 'admin_movement',
    },
    {
      mov: {
        id: 'm12',
        type: 'reconciliation',
        description: 'Arqueo de caja físico',
        amount: 4.5,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-29T16:00:00.000Z',
      },
      expectedType: 'admin_movement',
    },
    {
      mov: {
        id: 'm13',
        type: 'funds_sync',
        description: 'Sincronización de caja libre a fondos',
        amount: 85,
        registeredBy: 'Jesús César',
        createdAt: '2026-11-29T17:00:00.000Z',
      },
      expectedType: 'admin_movement',
    },
    {
      mov: {
        id: 'm14',
        type: 'unknown_future_type' as AuditMovement['type'],
        description: 'Movimiento histórico genérico',
        amount: 0,
        createdAt: '2026-11-29T18:00:00.000Z',
      },
      expectedType: 'admin_movement',
    },
  ];

  for (const tc of cases) {
    const voucher = resolveVoucherFromMovement(tc.mov, state);
    assert.ok(voucher, `Debe devolver un comprobante para ${tc.mov.id}`);
    assert.equal(voucher.type, tc.expectedType, `Tipo esperado para ${tc.mov.id}`);
    assert.ok(voucher.receiptCode.trim().length > 0, `Código requerido en ${tc.mov.id}`);
    assert.ok(
      getActorFromVoucher(voucher).trim().length > 0,
      `Registrado por requerido en ${tc.mov.id}`,
    );
    if (tc.expectedActorContains) {
      assert.ok(
        getActorFromVoucher(voucher).includes(tc.expectedActorContains),
        `Operador esperado en ${tc.mov.id}`,
      );
    }
    assert.match(getVoucherFilename(voucher), /^X4SPORT_.*\.jpg$/);
  }
});

test('resolveVoucherFromMovement también reconstruye correctamente movimientos sin registro fuente enlazado', () => {
  const emptyState = createInitialState();
  emptyState.sales = [];
  emptyState.purchaseBatches = [];
  emptyState.purchases = [];
  emptyState.receivables = [];
  emptyState.returns = [];
  emptyState.operatingExpenses = [];
  emptyState.capitalInjections = [];
  emptyState.inventoryAdjustments = [];

  const orphanTypes: AuditMovement['type'][] = [
    'sale',
    'sale_void',
    'sale_to_cxc',
    'purchase',
    'collection',
    'return_exchange',
    'expense',
    'capital_injection',
    'dividend_withdrawal',
    'reinvestment',
    'adjustment',
    'reconciliation',
    'funds_sync',
  ];

  for (const type of orphanTypes) {
    const voucher = resolveVoucherFromMovement(
      {
        id: `orphan-${type}`,
        type,
        description: `Operación huérfana ${type} #0099`,
        amount: 25,
        createdAt: '2026-11-29T10:00:00.000Z',
      },
      emptyState,
    );
    assert.ok(voucher);
    assert.ok(getActorFromVoucher(voucher).length > 0);
    assert.match(getVoucherFilename(voucher), /\.jpg$/);
  }
});

test('resolveVoucherFromInventoryMovement resuelve compras, ventas, devoluciones y ajustes desde InventoryMovementsView', () => {
  const state = makeRichTestState();

  const invRows: InventoryMovementVoucherSource[] = [
    {
      id: 'mov-compra-batch-batch-doc-recv-0',
      timestamp: '2026-11-28T11:00:00.000Z',
      dateStr: '2026-11-28',
      category: 'compra',
      typeLabel: 'Compra (Entrada)',
      reference: 'Lote Aéreo #88',
      productTeam: 'Real Madrid 25/26',
      version: 'Player',
      size: 'L',
      flow: 'Entrada',
      signedUnits: 5,
      unitAmountUsd: 25,
      totalAmountUsd: 125,
      counterpartyOrReason: 'Proveedor Caracas',
      responsible: 'Gabriel Guevara',
      status: 'Recibido en Bodega',
    },
    {
      id: 'mov-venta-sale-doc-101-0',
      timestamp: '2026-11-28T14:00:00.000Z',
      dateStr: '2026-11-28',
      category: 'venta',
      typeLabel: 'Venta (Salida)',
      reference: '#0101',
      productTeam: 'Barcelona 25/26',
      version: 'Player',
      size: 'M',
      flow: 'Salida',
      signedUnits: -2,
      unitAmountUsd: 25,
      totalAmountUsd: 50,
      counterpartyOrReason: 'Carlos Mendoza · Pago Móvil / Bs',
      responsible: 'Gabriel',
      status: 'Cobrado',
    },
    {
      id: 'mov-dev-in-ret-doc-1',
      timestamp: '2026-11-29T13:00:00.000Z',
      dateStr: '2026-11-29',
      category: 'devolucion',
      typeLabel: 'Cambio (Reingreso)',
      reference: '#0101',
      productTeam: 'Barcelona 25/26',
      version: 'Player',
      size: 'M',
      flow: 'Entrada',
      signedUnits: 1,
      unitAmountUsd: 25,
      totalAmountUsd: 25,
      counterpartyOrReason: 'Carlos Mendoza · Cambio de talla M por L',
      responsible: 'Gabriel',
      status: 'Cambio',
    },
    {
      id: 'mov-adj-adj-doc-1',
      timestamp: '2026-11-29T15:00:00.000Z',
      dateStr: '2026-11-29',
      category: 'ajuste',
      typeLabel: 'Ajuste Descruce (-)',
      reference: 'Descruce Inv.',
      productTeam: 'Barcelona 25/26',
      version: 'Player',
      size: 'M',
      flow: 'Salida',
      signedUnits: -1,
      unitAmountUsd: 7,
      totalAmountUsd: 7,
      counterpartyOrReason: 'Descruce de inventario físico',
      responsible: 'Jesús César',
      status: 'Descruce',
    },
  ];

  const vCompra = resolveVoucherFromInventoryMovement(invRows[0], state);
  assert.equal(vCompra.type, 'purchase_received');
  assert.match(getVoucherFilename(vCompra), /\.jpg$/);

  const vVenta = resolveVoucherFromInventoryMovement(invRows[1], state);
  assert.equal(vVenta.type, 'sale');
  if (vVenta.type === 'sale') {
    assert.equal(vVenta.invoiceNumber, '#0101');
    assert.equal(vVenta.bcvRate, 53.4);
  }

  const vDev = resolveVoucherFromInventoryMovement(invRows[2], state);
  assert.equal(vDev.type, 'exchange_item');

  const vAdj = resolveVoucherFromInventoryMovement(invRows[3], state);
  assert.equal(vAdj.type, 'admin_movement');
  if (vAdj.type === 'admin_movement') {
    assert.equal(vAdj.subType, 'adjustment');
    assert.ok(vAdj.itemSummary?.targetInfo?.includes('Talla L'));
  }
});

test('resolveVoucherFromReportRow resuelve filas de todas las tablas transaccionales de ReportsView conservando Registrado por', () => {
  const state = makeRichTestState();
  state.bulkImports = [
    {
      id: 'bulk-doc-1',
      importDate: '2026-11-29',
      createdAt: '2026-11-29T18:00:00.000Z',
      fileName: 'X4SPORT_Respaldo_Nov.xlsx',
      userName: 'Josué Ojeda',
      status: 'Aplicada',
      sheetsDetected: ['Compras', 'Ventas'],
      comprasRows: 3,
      comprasUnits: 15,
      comprasCostUsd: 170,
      ventasRows: 2,
      ventasUnits: 4,
      ventasRevenueUsd: 100,
      resultingSkusCount: 12,
      resultingStockUnits: 40,
      cashOnHandUsd: 350,
      usdtRate: 58.2,
      bcvRate: 53.4,
      notes: 'Respaldo oficial noviembre',
    },
  ];

  // 1) Ventas
  const salesRows = filterSalesReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  const targetSaleRow = salesRows.find((r) => r.saleId === 'sale-doc-101');
  assert.ok(targetSaleRow);
  const vSale = resolveVoucherFromReportRow(
    { kind: 'ventas', row: targetSaleRow },
    state,
  );
  assert.ok(vSale);
  assert.equal(vSale.type, 'sale');
  assert.equal(getActorFromVoucher(vSale), 'Josué Ojeda');
  assert.match(getVoucherFilename(vSale), /^X4SPORT_Factura_0101_.*\.jpg$/);

  // 2) Compras
  const purchaseRows = filterPurchasesReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  const targetPurRow = purchaseRows.find((r) => r.batchId === 'batch-doc-recv');
  assert.ok(targetPurRow);
  const vPur = resolveVoucherFromReportRow(
    { kind: 'compras', row: targetPurRow },
    state,
  );
  assert.ok(vPur);
  assert.equal(vPur.type, 'purchase_received');
  assert.equal(getActorFromVoucher(vPur), 'Gabriel Guevara');

  // 3) Clientes (CxC activa con abono + cliente solo contado)
  const customerRows = filterCustomersReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  const cxcCustomer = customerRows.find((c) => c.customerName === 'María Pérez');
  assert.ok(cxcCustomer);
  const vCxc = resolveVoucherFromReportRow(
    { kind: 'clientes', row: cxcCustomer },
    state,
  );
  assert.ok(vCxc);
  assert.equal(vCxc.type, 'cxc_payment');
  assert.equal(getActorFromVoucher(vCxc), 'Josué Ojeda');

  const cashCustomer = customerRows.find((c) => c.customerName === 'Carlos Mendoza');
  assert.ok(cashCustomer);
  const vCashCust = resolveVoucherFromReportRow(
    { kind: 'clientes', row: cashCustomer },
    state,
  );
  assert.ok(vCashCust);
  assert.equal(vCashCust.type, 'sale');

  // 4) Devoluciones y Cambios
  const returnRows = filterReturnsReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  assert.ok(returnRows.length > 0);
  const vRet = resolveVoucherFromReportRow(
    { kind: 'devoluciones', row: returnRows[0] },
    state,
  );
  assert.ok(vRet);
  assert.equal(vRet.type, 'exchange_item');
  assert.equal(getActorFromVoucher(vRet), 'Gabriel Guevara');

  // 5) Ajustes
  const adjRows = filterAdjustmentsReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  const targetAdjRow = adjRows.find((a) => a.id === 'adj-doc-1');
  assert.ok(targetAdjRow);
  const vAdj = resolveVoucherFromReportRow(
    { kind: 'ajustes', row: targetAdjRow },
    state,
  );
  assert.ok(vAdj);
  assert.equal(vAdj.type, 'admin_movement');
  assert.equal(getActorFromVoucher(vAdj), 'Jesús César');

  // 6) Movimientos (Salidas y Entradas)
  const movRows = filterStockMovementsReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  const saleMov = movRows.find((m) => m.id.startsWith('mov-sale-sale-doc-101'));
  assert.ok(saleMov);
  const vMovSale = resolveVoucherFromReportRow(
    { kind: 'movimientos', row: saleMov },
    state,
  );
  assert.ok(vMovSale);
  assert.equal(vMovSale.type, 'sale');

  const purMov = movRows.find((m) => m.id.startsWith('mov-pur-batch-doc-recv-'));
  assert.ok(purMov);
  const vMovPur = resolveVoucherFromReportRow(
    { kind: 'movimientos', row: purMov },
    state,
  );
  assert.ok(vMovPur);
  assert.equal(vMovPur.type, 'purchase_received');

  // 7) Cargas Masivas
  const cargaRows = filterBulkImportsReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  assert.equal(cargaRows.length, 1);
  const vCarga = resolveVoucherFromReportRow(
    { kind: 'cargas', row: cargaRows[0] },
    state,
  );
  assert.ok(vCarga);
  assert.equal(vCarga.type, 'admin_movement');
  assert.equal(getActorFromVoucher(vCarga), 'Josué Ojeda');
  assert.match(getVoucherFilename(vCarga), /^X4SPORT_.*\.jpg$/);
});

test('resolveVoucherFromReportRow usa respaldo Jesús César (Admin) en registros históricos sin operador', () => {
  const state = createInitialState();
  state.sales = [
    {
      ...state.sales[0],
      id: 'sale-legacy-01',
      invoiceNumber: '#0010',
      saleDate: '2026-10-01',
      createdAt: '2026-10-01T10:00:00.000Z',
      createdBy: undefined,
      operatorName: undefined,
      userName: undefined,
      voided: false,
    },
  ];
  state.inventoryAdjustments = [
    {
      id: 'adj-legacy-01',
      skuId: 'sku-1',
      modelLabel: 'Vinotinto 25/26',
      version: 'Fans',
      size: 'M',
      previousStock: 10,
      newStock: 9,
      delta: -1,
      fifoLossCost: 6,
      adjustmentType: 'salida',
      reason: 'Prenda de muestra',
      userName: undefined as unknown as string,
      createdAt: '2026-10-02T10:00:00.000Z',
    },
  ];

  const saleRow = filterSalesReportRows(state, DEFAULT_REPORT_FILTERS).rows[0];
  const vSale = resolveVoucherFromReportRow({ kind: 'ventas', row: saleRow }, state);
  assert.ok(vSale);
  assert.equal(getActorFromVoucher(vSale), LEGACY_VOUCHER_OPERATOR_FALLBACK);

  const adjRow = filterAdjustmentsReportRows(state, DEFAULT_REPORT_FILTERS).rows[0];
  const vAdj = resolveVoucherFromReportRow({ kind: 'ajustes', row: adjRow }, state);
  assert.ok(vAdj);
  assert.equal(getActorFromVoucher(vAdj), LEGACY_VOUCHER_OPERATOR_FALLBACK);
});

test('resolveVoucherFromMovement y resolveVoucherFromReportRow resuelven correctamente CxC multi-abono ($15 inicial + $25 segundo abono)', () => {
  const base = createInitialState();

  // collectReceivable antepone cada nuevo abono al inicio: installments[0] = más reciente ($25), installments[1] = inicial ($15)
  const recMulti: ReceivableItem = {
    id: 'rec-multi-2abonos',
    debtor: 'Luisa Ramírez',
    amount: 10, // 50 - 15 - 25
    originalAmount: 50,
    paidAmount: 40,
    saleId: 'sale-multi-50',
    paymentMethod: 'Binance USDT',
    lastCollectedBy: 'Gabriel Guevara',
    createdAt: '2026-12-01T10:00:00.000Z',
    installments: [
      {
        id: 'inst-second-25',
        amount: 25,
        paymentMethod: 'Binance USDT',
        collectedBy: 'Gabriel Guevara',
        createdAt: '2026-12-03T15:30:00.000Z',
      },
      {
        id: 'inst-init-15',
        amount: 15,
        paymentMethod: 'Efectivo ($)',
        collectedBy: 'Jesús César',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
  };

  const linkedSale: SaleRecord = {
    ...base.sales[0],
    id: 'sale-multi-50',
    invoiceNumber: '#0250',
    saleDate: '2026-12-01',
    customerName: 'Luisa Ramírez',
    debtorName: 'Luisa Ramírez',
    seller: 'Gabriel',
    paymentStatus: 'Pendiente',
    paymentMethod: 'Efectivo ($)',
    finalPrice: 50,
    paidAmount: 40,
    createdBy: 'Jesús César',
    createdAt: '2026-12-01T10:00:00.000Z',
  };

  const state: AppState = {
    ...base,
    sales: [linkedSale],
    receivables: [recMulti],
  };

  const movSecond: AuditMovement = {
    id: 'mov-cxc-second-25',
    type: 'collection',
    description: 'Abono recibido de Luisa Ramírez (Binance USDT) · Resta $10.00',
    amount: 25,
    registeredBy: 'Gabriel Guevara',
    createdAt: '2026-12-03T15:30:00.000Z',
  };

  // 1) Sin sourceRecordId (desde Finanzas > Movimientos)
  const vFromMov = resolveVoucherFromMovement(movSecond, state);
  assert.equal(vFromMov.type, 'cxc_payment');
  if (vFromMov.type === 'cxc_payment') {
    assert.equal(vFromMov.paidAmount, 25);
    assert.equal(vFromMov.previousBalance, 35); // $50 original - $15 pagado previamente
    assert.equal(vFromMov.remainingBalance, 10);
    assert.equal(vFromMov.paymentMethod, 'Binance USDT');
    assert.equal(vFromMov.operatorName, 'Gabriel Guevara');
  }

  // 2) Con sourceRecordId apuntando al ID padre de la CxC
  const vByRecId = resolveVoucherFromMovement(movSecond, state, {
    sourceRecordId: 'rec-multi-2abonos',
  });
  assert.equal(vByRecId.type, 'cxc_payment');
  if (vByRecId.type === 'cxc_payment') {
    assert.equal(vByRecId.paidAmount, 25);
    assert.equal(vByRecId.previousBalance, 35);
    assert.equal(vByRecId.remainingBalance, 10);
  }

  // 3) Con sourceRecordId apuntando al ID del abono inicial ($15)
  const vFirstByInstId = resolveVoucherFromMovement(
    {
      id: 'mov-cxc-first-15',
      type: 'collection',
      description: 'Abono inicial Luisa Ramírez',
      amount: 15,
      registeredBy: 'Jesús César',
      createdAt: '2026-12-01T10:00:00.000Z',
    },
    state,
    { sourceRecordId: 'inst-init-15' },
  );
  assert.equal(vFirstByInstId.type, 'cxc_payment');
  if (vFirstByInstId.type === 'cxc_payment') {
    assert.equal(vFirstByInstId.paidAmount, 15);
    assert.equal(vFirstByInstId.previousBalance, 50);
    assert.equal(vFirstByInstId.remainingBalance, 35);
    assert.equal(vFirstByInstId.operatorName, 'Jesús César');
  }

  // 4) Desde Reportes > Clientes (debe emitir el abono más reciente de $25, nunca el inicial de $15)
  const customerRows = filterCustomersReportRows(state, DEFAULT_REPORT_FILTERS).rows;
  const luisaRow = customerRows.find((c) => c.customerName === 'Luisa Ramírez');
  assert.ok(luisaRow);
  const vReportCliente = resolveVoucherFromReportRow(
    { kind: 'clientes', row: luisaRow },
    state,
  );
  assert.ok(vReportCliente);
  assert.equal(vReportCliente.type, 'cxc_payment');
  if (vReportCliente.type === 'cxc_payment') {
    assert.equal(vReportCliente.paidAmount, 25);
    assert.equal(vReportCliente.previousBalance, 35);
    assert.equal(vReportCliente.remainingBalance, 10);
    assert.equal(vReportCliente.operatorName, 'Gabriel Guevara');
  }

  // 5) Con abono inicial previo de $15 registrado solo en paidAmount (no duplicado en installments)
  const recUnrecordedInit: ReceivableItem = {
    ...recMulti,
    id: 'rec-unrecorded-init',
    installments: [
      {
        id: 'inst-only-25',
        amount: 25,
        paymentMethod: 'Zelle',
        collectedBy: 'Josué Ojeda',
        createdAt: '2026-12-04T11:00:00.000Z',
      },
    ],
  };
  const vUnrecorded = resolveVoucherFromMovement(
    {
      id: 'mov-unrecorded-25',
      type: 'collection',
      description: 'Abono Luisa Ramírez',
      amount: 25,
      createdAt: '2026-12-04T11:00:00.000Z',
    },
    { ...state, receivables: [recUnrecordedInit] },
    { sourceRecordId: 'rec-unrecorded-init' },
  );
  assert.equal(vUnrecorded.type, 'cxc_payment');
  if (vUnrecorded.type === 'cxc_payment') {
    assert.equal(vUnrecorded.paidAmount, 25);
    assert.equal(vUnrecorded.previousBalance, 35);
    assert.equal(vUnrecorded.remainingBalance, 10);
  }
});
