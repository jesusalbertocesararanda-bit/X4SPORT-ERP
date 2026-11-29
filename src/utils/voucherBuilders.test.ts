import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../data/initialState';
import type {
  CapitalInjectionRecord,
  OperatingExpenseRecord,
  PurchaseBatchRecord,
  ReceivableItem,
  ReturnExchangeRecord,
} from '../types/erp';
import {
  buildCapitalInjectionVoucher,
  buildCxcPaymentVoucher,
  buildExpenseVoucher,
  buildPartnerPayoutVoucher,
  buildPartnerReinvestmentVoucher,
  buildPurchaseVoucher,
  buildReturnOrExchangeVoucher,
  buildSaleVoucherSummary,
  formatFullPartnerName,
  formatVoucherNetAmount,
  formatVoucherSignedAmount,
  getVoucherFilename,
  isCxcVoucherPaidInFull,
  LEGACY_VOUCHER_OPERATOR_FALLBACK,
  resolveVoucherOperator,
  safeNonNegAmount,
} from './voucherBuilders';

test('Seguridad numérica: nunca genera $NaN ni -$0.00 y normaliza nombres de socios', () => {
  assert.equal(safeNonNegAmount(Number.NaN), 0);
  assert.equal(safeNonNegAmount(Number.POSITIVE_INFINITY), 0);
  assert.equal(safeNonNegAmount(-15), 0);
  assert.equal(formatVoucherSignedAmount('-', 0), '$0.00 USDT');
  assert.equal(formatVoucherSignedAmount('-', -0), '$0.00 USDT');
  assert.equal(formatVoucherSignedAmount('-', Number.NaN), '$0.00 USDT');
  assert.equal(formatVoucherSignedAmount('+', 42.5), '+$42.50 USDT');
  assert.equal(formatVoucherSignedAmount('-', 18.75), '-$18.75 USDT');
  assert.equal(formatVoucherNetAmount(0), '$0.00 USDT');
  assert.equal(formatVoucherNetAmount(-0.001), '$0.00 USDT');
  assert.equal(formatVoucherNetAmount(10), '+$10.00 USDT');
  assert.equal(formatVoucherNetAmount(-7.25), '-$7.25 USDT');

  assert.equal(formatFullPartnerName('Jesús'), 'Jesús César');
  assert.equal(formatFullPartnerName('Josué'), 'Josué Ojeda');
  assert.equal(formatFullPartnerName('Gabriel'), 'Gabriel Guevara');
  assert.equal(formatFullPartnerName('Capital Externo'), 'Capital Externo');
});

test('1. Ventas: buildSaleVoucherSummary genera resumen limpio para contado y crédito', () => {
  const baseState = createInitialState();
  const sale = {
    ...baseState.sales[0],
    id: 'sale-100',
    invoiceNumber: '#0042',
    customerName: 'Carlos Mendoza',
    finalPrice: 50,
    paidAmount: 20,
    paymentStatus: 'Pendiente' as const,
    quantity: 2,
    items: [
      {
        skuId: 'sku-1',
        modelLabel: 'Real Madrid 24/25',
        team: 'Real Madrid',
        version: 'Player' as const,
        size: 'M' as const,
        quantity: 2,
        unitCogs: 10,
        totalLineCogs: 20,
        unitPrice: 25,
        subtotal: 50,
      },
    ],
  };

  const summary = buildSaleVoucherSummary(sale);
  assert.equal(summary.invoiceCode, '#0042');
  assert.equal(summary.customerName, 'Carlos Mendoza');
  assert.equal(summary.finalPrice, 50);
  assert.equal(summary.paidAmount, 20);
  assert.equal(summary.pendingBalance, 30);
  assert.equal(summary.totalUnits, 2);
  assert.equal(summary.filename, 'Factura-0042.jpg');
});

test('2. Cobros CxC: distingue abono parcial vs cuenta cancelada por completo ($0.00)', () => {
  const baseState = createInitialState();
  const rec: ReceivableItem = {
    id: 'rec-abc123',
    debtor: 'Luis Rojas',
    amount: 30,
    originalAmount: 50,
    paidAmount: 20,
    createdAt: '2026-11-28T10:00:00.000Z',
    note: 'Factura #0015 · 2x Barcelona Home (L)',
  };

  const partial = buildCxcPaymentVoucher(baseState, rec, {
    receiptCode: 'CXC-001',
    createdAt: '2026-11-29T12:00:00.000Z',
    operatorName: 'Jesús César',
    previousBalance: 30,
    paidAmount: 15,
    remainingBalance: 15,
    paymentMethod: 'Pago Móvil / Bs',
  });

  assert.equal(partial.type, 'cxc_payment');
  assert.equal(partial.paidAmount, 15);
  assert.equal(partial.remainingBalance, 15);
  assert.equal(isCxcVoucherPaidInFull(partial.remainingBalance), false);
  assert.equal(getVoucherFilename(partial), 'X4SPORT_Abono_CxC_2026-11-29.jpg');

  const settled = buildCxcPaymentVoucher(baseState, rec, {
    receiptCode: 'CXC-002',
    createdAt: '2026-11-29T13:00:00.000Z',
    operatorName: 'Jesús César',
    previousBalance: 15,
    paidAmount: 15,
    remainingBalance: 0,
    paymentMethod: 'Efectivo ($)',
  });

  assert.equal(settled.remainingBalance, 0);
  assert.equal(isCxcVoucherPaidInFull(settled.remainingBalance), true);
});

test('3. Compras e Importaciones: cubre Compra Directa, Orden en Tránsito y Recepción con prorrateo', () => {
  const directBatch: PurchaseBatchRecord = {
    id: 'batch-direct-1',
    status: 'RECIBIDO EN BODEGA',
    isDirectReception: true,
    fundingSource: 'replacement',
    entryDate: '2026-11-25',
    receivedDate: '2026-11-25',
    supplier: 'Proveedor Caracas',
    referenceName: 'Compra Directa Local',
    shippingType: 'Aéreo',
    orderedTotalUnits: 10,
    totalUnits: 10,
    totalFactoryCost: 70,
    estimatedFreightCost: 0,
    totalFreightCost: 0,
    freightPerUnit: 0,
    totalLandedCost: 70,
    createdAt: '2026-11-25T10:00:00.000Z',
    items: [
      {
        team: 'Real Madrid',
        model: 'Real Madrid 24/25',
        version: 'Fans',
        size: 'M',
        orderedQuantity: 10,
        quantity: 10,
        factoryUnitCost: 7,
        proratedFreightPerUnit: 0,
        landedUnitCost: 7,
        lineFactoryTotal: 70,
        lineLandedTotal: 70,
      },
    ],
  };

  const directVoucher = buildPurchaseVoucher(directBatch, 'Jesús César');
  assert.equal(directVoucher.type, 'purchase_direct');
  if (directVoucher.type === 'purchase_direct') {
    assert.equal(directVoucher.totalPaid, 70);
    assert.equal(directVoucher.debitedFundLabel, 'Fondo de Reposición');
    assert.equal(getVoucherFilename(directVoucher), 'X4SPORT_Compra_Directa_2026-11-25.jpg');
  }

  const transitBatch: PurchaseBatchRecord = {
    ...directBatch,
    id: 'batch-transit-2',
    status: 'EN TRÁNSITO',
    isDirectReception: false,
    shippingType: 'Marítimo',
    estimatedArrivalDate: '2027-02-20',
    totalFactoryCost: 200,
    estimatedFreightCost: 60,
    totalLandedCost: 260,
    fundingSource: 'growthReinvestment',
    createdAt: '2026-11-29T09:00:00.000Z',
  };

  const transitVoucher = buildPurchaseVoucher(transitBatch, 'Josué Ojeda');
  assert.equal(transitVoucher.type, 'purchase_transit');
  if (transitVoucher.type === 'purchase_transit') {
    assert.equal(transitVoucher.modalityLabel, 'Marítimo ~90d');
    assert.equal(transitVoucher.totalFactoryPaid, 200);
    assert.equal(transitVoucher.estimatedArrivalDate, '2027-02-20');
    assert.equal(transitVoucher.debitedFundLabel, 'Fondo de Reinversión');
    assert.equal(getVoucherFilename(transitVoucher), 'X4SPORT_Orden_Transito_2026-11-29.jpg');
  }

  const receivedBatch: PurchaseBatchRecord = {
    ...transitBatch,
    id: 'batch-recv-3',
    status: 'RECIBIDO EN BODEGA',
    isDirectReception: false,
    shippingType: 'Aéreo',
    entryDate: '2026-11-10',
    receivedDate: '2026-11-29',
    diasTranscurridos: 19,
    totalUnits: 10,
    totalFactoryCost: 200,
    totalFreightCost: 50,
    freightPerUnit: 5,
    totalLandedCost: 250,
    receivedAt: '2026-11-29T16:00:00.000Z',
    items: [
      {
        team: 'Real Madrid',
        model: 'Real Madrid 24/25',
        version: 'Player',
        size: 'L',
        orderedQuantity: 10,
        quantity: 10,
        receivedQuantity: 10,
        factoryUnitCost: 20,
        proratedFreightPerUnit: 5,
        landedUnitCost: 25,
        lineFactoryTotal: 200,
        lineLandedTotal: 250,
      },
    ],
  };

  const recvVoucher = buildPurchaseVoucher(receivedBatch, 'Jesús César');
  assert.equal(recvVoucher.type, 'purchase_received');
  if (recvVoucher.type === 'purchase_received') {
    assert.equal(recvVoucher.modalityLabel, 'Aéreo ~18d');
    assert.equal(recvVoucher.totalFactoryCost, 200);
    assert.equal(recvVoucher.totalFreightCost, 50);
    assert.equal(recvVoucher.totalLandedCost, 250);
    assert.equal(recvVoucher.items[0].landedUnitCost, 25);
    assert.equal(getVoucherFilename(recvVoucher), 'X4SPORT_Recepcion_Carga_2026-11-29.jpg');
  }
});

test('4 y 5. Devoluciones y Cambios: genera return_refund y exchange_item con diferencia positiva, negativa o $0.00', () => {
  const returnRec: ReturnExchangeRecord = {
    id: 'ret-1',
    type: 'Devolución',
    invoiceNumber: '#0010',
    returnedSkuId: 'sku-1',
    returnedModelLabel: 'Inter Miami 24/25',
    returnedVersion: 'Fans',
    returnedSize: 'M',
    returnedQuantity: 1,
    returnedUnitPrice: 25,
    returnedTotal: 25,
    differenceUsd: -25,
    paymentMethod: 'Efectivo ($)',
    reason: 'Talla no le quedó al cliente',
    customerName: 'Ana Pérez',
    createdAt: '2026-11-29T11:00:00.000Z',
  };

  const retVoucher = buildReturnOrExchangeVoucher(returnRec, {
    operatorName: 'Jesús César',
    bcvRate: 52.4,
  });
  assert.equal(retVoucher.type, 'return_refund');
  if (retVoucher.type === 'return_refund') {
    assert.equal(retVoucher.refundedAmount, 25);
    assert.equal(retVoucher.invoiceReference, '#0010');
    assert.equal(getVoucherFilename(retVoucher), 'X4SPORT_Devolucion_2026-11-29.jpg');
  }

  const exchangeEven: ReturnExchangeRecord = {
    id: 'exc-1',
    type: 'Cambio',
    invoiceNumber: '#0011',
    returnedSkuId: 'sku-1',
    returnedModelLabel: 'Argentina 2026',
    returnedVersion: 'Fans',
    returnedSize: 'M',
    returnedQuantity: 1,
    returnedUnitPrice: 25,
    returnedTotal: 25,
    replacementSkuId: 'sku-2',
    replacementModelLabel: 'Argentina 2026',
    replacementVersion: 'Fans',
    replacementSize: 'L',
    replacementQuantity: 1,
    replacementUnitPrice: 25,
    replacementTotal: 25,
    differenceUsd: 0,
    paymentMethod: 'Efectivo ($)',
    reason: 'Cambio de talla M por L',
    customerName: 'Pedro Gómez',
    createdAt: '2026-11-29T11:30:00.000Z',
  };

  const excEvenVoucher = buildReturnOrExchangeVoucher(exchangeEven);
  assert.equal(excEvenVoucher.type, 'exchange_item');
  if (excEvenVoucher.type === 'exchange_item') {
    assert.equal(excEvenVoucher.differenceUsd, 0);
    assert.equal(excEvenVoucher.returnedSize, 'M');
    assert.equal(excEvenVoucher.replacementSize, 'L');
    assert.equal(getVoucherFilename(excEvenVoucher), 'X4SPORT_Cambio_2026-11-29.jpg');
  }

  const exchangeUpgrade: ReturnExchangeRecord = {
    ...exchangeEven,
    id: 'exc-2',
    replacementVersion: 'Player',
    replacementUnitPrice: 35,
    replacementTotal: 35,
    differenceUsd: 10,
  };
  const excUpVoucher = buildReturnOrExchangeVoucher(exchangeUpgrade);
  assert.equal(excUpVoucher.type, 'exchange_item');
  if (excUpVoucher.type === 'exchange_item') {
    assert.equal(excUpVoucher.differenceUsd, 10);
  }
});

test('6. Inyección de Capital: distingue los 3 destinos contables correctamente', () => {
  const cashOnlyInj: CapitalInjectionRecord = {
    id: 'inj-1',
    contributor: 'Capital Externo',
    concept: 'Liquidez caja física',
    amount: 100,
    paymentMethod: 'Efectivo ($)',
    destination: 'cashOnly',
    createdAt: '2026-11-29T14:00:00.000Z',
  };

  const v1 = buildCapitalInjectionVoucher(cashOnlyInj, {
    operatorName: 'Jesús César',
    resultingCashBalance: 450,
  });
  assert.equal(v1.type, 'capital_injection');
  assert.equal(v1.destinationLabel, 'Solo Caja Operativa');
  assert.equal(v1.amount, 100);
  assert.equal(v1.resultingCashBalance, 450);
  assert.equal(getVoucherFilename(v1), 'X4SPORT_Inyeccion_Capital_2026-11-29.jpg');

  const v2 = buildCapitalInjectionVoucher({
    ...cashOnlyInj,
    contributor: 'Jesús',
    destination: 'growthReinvestment',
  });
  assert.equal(v2.contributor, 'Jesús César');
  assert.equal(v2.destinationLabel, 'Caja + Fondo Reinversión 80%');

  const v3 = buildCapitalInjectionVoucher({
    ...cashOnlyInj,
    destination: 'operatingFund',
  });
  assert.equal(v3.destinationLabel, 'Caja + Fondo Operativo 10%');
});

test('7, 8 y 9. Pago a Socio, Reinversión de Socio y Gastos Operativos', () => {
  const payout = buildPartnerPayoutVoucher({
    receiptCode: 'PAG-001',
    createdAt: '2026-11-29T15:00:00.000Z',
    authorizedBy: 'Jesús César',
    partnerName: 'Josué',
    concept: 'Comisiones 4%',
    previousBalance: 80,
    paidAmount: 50,
    remainingBalance: 30,
    paymentMethod: 'Binance USDT',
  });
  assert.equal(payout.type, 'partner_payout');
  assert.equal(payout.partnerName, 'Josué Ojeda');
  assert.equal(payout.paidAmount, 50);
  assert.equal(payout.remainingBalance, 30);
  assert.equal(getVoucherFilename(payout), 'X4SPORT_Pago_Socio_2026-11-29.jpg');

  const reinv = buildPartnerReinvestmentVoucher({
    receiptCode: 'REI-001',
    createdAt: '2026-11-29T15:10:00.000Z',
    partnerName: 'Gabriel',
    reinvestedAmount: 25,
    destinationFund: 'Fondo de Reinversión 80%',
    concept: 'Reinversión de dividendos',
  });
  assert.equal(reinv.type, 'partner_reinvestment');
  assert.equal(reinv.partnerName, 'Gabriel Guevara');
  assert.equal(reinv.reinvestedAmount, 25);
  assert.equal(getVoucherFilename(reinv), 'X4SPORT_Reinversion_Socio_2026-11-29.jpg');

  const expRec: OperatingExpenseRecord = {
    id: 'exp-123',
    concept: 'Bolsas y etiquetas',
    category: 'Logística/Producción',
    amount: 18,
    source: 'operatingFund',
    paymentMethod: 'Pago Móvil / Bs',
    deficitCoveredByFunds: 5,
    createdAt: '2026-11-29T15:20:00.000Z',
  };
  const expVoucher = buildExpenseVoucher(expRec, {
    recordedBy: 'Jesús César',
    resultingCashBalance: 212,
  });
  assert.equal(expVoucher.type, 'expense');
  assert.equal(expVoucher.amount, 18);
  assert.equal(expVoucher.debitedFundsLabel, 'Fondo Operativo 10%');
  assert.ok(expVoucher.bridgeOrOverdraftDetail?.includes('$5.00'));
  assert.equal(expVoucher.resultingCashBalance, 212);
  assert.equal(getVoucherFilename(expVoucher), 'X4SPORT_Gasto_2026-11-29.jpg');
});

test('10. Trazabilidad de usuario en comprobantes .JPG y respaldo histórico seguro (sin undefined/null)', () => {
  assert.equal(LEGACY_VOUCHER_OPERATOR_FALLBACK, 'Jesús César (Admin)');
  assert.equal(resolveVoucherOperator(undefined, null, '', 'undefined', 'null'), 'Jesús César (Admin)');
  assert.equal(resolveVoucherOperator('undefined', 'Josué Ojeda', 'Jesús César'), 'Josué Ojeda');

  const baseState = createInitialState();

  // Venta con vendedor distinto al operador que registró
  const saleWithDistinctActor = {
    ...baseState.sales[0],
    id: 'sale-trace-1',
    invoiceNumber: '#0099',
    seller: 'Gabriel' as const,
    createdBy: 'Josué Ojeda',
    operatorName: 'Josué Ojeda',
  };
  const saleSummary = buildSaleVoucherSummary(saleWithDistinctActor);
  assert.equal(saleSummary.registeredBy, 'Josué Ojeda');

  // Venta histórica sin metadatos usa respaldo seguro
  const legacySale = {
    ...baseState.sales[0],
    id: 'sale-legacy-1',
    createdBy: undefined,
    operatorName: undefined,
    userName: undefined,
  };
  assert.equal(buildSaleVoucherSummary(legacySale).registeredBy, 'Jesús César (Admin)');

  // CxC: reimpresión histórica sin operador usa respaldo seguro
  const legacyRec: ReceivableItem = {
    id: 'rec-legacy-1',
    debtor: 'Cliente Antiguo',
    amount: 10,
    createdAt: '2026-10-01T10:00:00.000Z',
  };
  const cxcLegacy = buildCxcPaymentVoucher(baseState, legacyRec, {
    receiptCode: 'CXC-LEG',
    createdAt: '2026-10-02T10:00:00.000Z',
    previousBalance: 20,
    paidAmount: 10,
    remainingBalance: 10,
    paymentMethod: 'Efectivo ($)',
  });
  assert.equal(cxcLegacy.operatorName, 'Jesús César (Admin)');

  // Compra recibida prioriza receivedBy cuando está presente, y respaldo en histórico
  const recvWithActors: PurchaseBatchRecord = {
    id: 'batch-trace-1',
    status: 'RECIBIDO EN BODEGA',
    isDirectReception: false,
    fundingSource: 'replacement',
    entryDate: '2026-11-01',
    receivedDate: '2026-11-20',
    referenceName: 'Lote Trazable',
    shippingType: 'Aéreo',
    orderedTotalUnits: 5,
    totalUnits: 5,
    totalFactoryCost: 40,
    estimatedFreightCost: 10,
    totalFreightCost: 10,
    freightPerUnit: 2,
    totalLandedCost: 50,
    createdAt: '2026-11-01T10:00:00.000Z',
    createdBy: 'Josué Ojeda',
    receivedBy: 'Gabriel Guevara',
    items: [],
  };
  assert.equal(buildPurchaseVoucher(recvWithActors).operatorName, 'Gabriel Guevara');
  const legacyBatch: PurchaseBatchRecord = {
    ...recvWithActors,
    createdBy: undefined,
    receivedBy: undefined,
    operatorName: undefined,
    userName: undefined,
  };
  assert.equal(buildPurchaseVoucher(legacyBatch).operatorName, 'Jesús César (Admin)');

  // Devolución, inyección, gasto, pago a socio y reinversión
  const retWithActor: ReturnExchangeRecord = {
    id: 'ret-trace-1',
    type: 'Devolución',
    invoiceNumber: '#0050',
    returnedSkuId: 'sku-1',
    returnedModelLabel: 'Bayern 25/26',
    returnedVersion: 'Fans',
    returnedSize: 'L',
    returnedQuantity: 1,
    returnedUnitPrice: 25,
    returnedTotal: 25,
    differenceUsd: -25,
    paymentMethod: 'Efectivo ($)',
    reason: 'Defecto',
    customerName: 'Luis',
    createdAt: '2026-11-29T10:00:00.000Z',
    processedBy: 'Josué Ojeda',
  };
  assert.equal(buildReturnOrExchangeVoucher(retWithActor).operatorName, 'Josué Ojeda');
  assert.equal(
    buildReturnOrExchangeVoucher({ ...retWithActor, processedBy: undefined }).operatorName,
    'Jesús César (Admin)',
  );

  const injWithActor: CapitalInjectionRecord = {
    id: 'inj-trace-1',
    contributor: 'Jesús',
    concept: 'Aporte',
    amount: 50,
    paymentMethod: 'Zelle',
    destination: 'cashOnly',
    createdAt: '2026-11-29T10:00:00.000Z',
    registeredBy: 'Gabriel Guevara',
  };
  assert.equal(buildCapitalInjectionVoucher(injWithActor).operatorName, 'Gabriel Guevara');
  assert.equal(
    buildCapitalInjectionVoucher({ ...injWithActor, registeredBy: undefined }).operatorName,
    'Jesús César (Admin)',
  );

  const expWithActor: OperatingExpenseRecord = {
    id: 'exp-trace-1',
    concept: 'Flete local',
    category: 'Logística/Producción',
    amount: 12,
    source: 'operatingFund',
    paymentMethod: 'Efectivo ($)',
    createdAt: '2026-11-29T10:00:00.000Z',
    registeredBy: 'Josué Ojeda',
  };
  assert.equal(buildExpenseVoucher(expWithActor).recordedBy, 'Josué Ojeda');
  assert.equal(
    buildExpenseVoucher({ ...expWithActor, registeredBy: undefined }).recordedBy,
    'Jesús César (Admin)',
  );

  const reinvWithActor = buildPartnerReinvestmentVoucher({
    receiptCode: 'REI-T1',
    createdAt: '2026-11-29T10:00:00.000Z',
    operatorName: 'Josué Ojeda',
    partnerName: 'Josué',
    reinvestedAmount: 30,
    destinationFund: 'Fondo de Reinversión 80%',
    concept: 'Reinversión',
  });
  assert.equal(reinvWithActor.operatorName, 'Josué Ojeda');

  const reinvLegacy = buildPartnerReinvestmentVoucher({
    receiptCode: 'REI-LEG',
    createdAt: '2026-11-29T10:00:00.000Z',
    partnerName: 'Gabriel',
    reinvestedAmount: 15,
    destinationFund: 'Fondo de Reinversión 80%',
    concept: 'Reinversión histórica',
  });
  assert.equal(reinvLegacy.operatorName, 'Jesús César (Admin)');

  const payoutLegacy = buildPartnerPayoutVoucher({
    receiptCode: 'PAG-LEG',
    createdAt: '2026-11-29T10:00:00.000Z',
    partnerName: 'Gabriel',
    concept: 'Retiro histórico',
    paidAmount: 20,
  });
  assert.equal(payoutLegacy.authorizedBy, 'Jesús César (Admin)');
});

