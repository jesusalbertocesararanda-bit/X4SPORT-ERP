import test from 'node:test';
import assert from 'node:assert/strict';
import type { InventoryItem, PurchaseBatchRecord } from '../types/erp.ts';
import {
  buildPlayerComboAuditDetails,
  calculatePlayerComboCart,
  DEFAULT_PLAYER_COMBO_SETTINGS,
  evaluateSaleMarginFloor,
  getSellerCommissionRate,
  normalizePlayerComboSettings,
} from './playerComboPricing.ts';
import {
  buildWhatsAppMultiItemMessage,
  calculatePublicCartTotals,
  type PublicCartItem,
} from './publicCatalog.ts';

test('2 Player + 1 Retro (3 total prendas) NO activa promo Player y conserva precios normales', () => {
  const result = calculatePlayerComboCart(
    [
      {
        id: 'rm-player-m',
        model: 'Real Madrid Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 2,
        unitPrice: 28,
      },
      {
        id: 'fcb-retro-l',
        model: 'Barcelona Retro 1999',
        version: 'Retro',
        size: 'L',
        quantity: 1,
        unitPrice: 35,
      },
    ],
    DEFAULT_PLAYER_COMBO_SETTINGS,
  );

  assert.equal(result.isComboActive, false);
  assert.equal(result.totalPlayerUnits, 2);
  assert.equal(result.missingForCombo, 1);
  assert.equal(result.subtotalOriginalUsd, 91);
  assert.equal(result.subtotalFinalUsd, 91);
  assert.equal(result.totalSavingsUsd, 0);
  assert.equal(result.pricedItems[0].promoApplied, false);
  assert.equal(result.pricedItems[0].effectiveUnitPrice, 28);
  assert.equal(result.pricedItems[1].promoApplied, false);
  assert.equal(result.pricedItems[1].effectiveUnitPrice, 35);
});

test('3 Player de distintos equipos/tallas activa $15.00 c/u ($45.00 total)', () => {
  const result = calculatePlayerComboCart(
    [
      {
        id: 'rm-m',
        model: 'Real Madrid Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 1,
        unitPrice: 28,
      },
      {
        id: 'fcb-l',
        model: 'Barcelona Visitante 25/26',
        version: 'Player',
        size: 'L',
        quantity: 1,
        unitPrice: 30,
      },
      {
        id: 'psg-xl',
        model: 'PSG Tercera 25/26',
        version: 'Player',
        size: 'XL',
        quantity: 1,
        unitPrice: 26,
      },
    ],
    DEFAULT_PLAYER_COMBO_SETTINGS,
  );

  assert.equal(result.isComboActive, true);
  assert.equal(result.totalPlayerUnits, 3);
  assert.equal(result.missingForCombo, 0);
  assert.equal(result.subtotalOriginalUsd, 84);
  assert.equal(result.subtotalFinalUsd, 45);
  assert.equal(result.totalSavingsUsd, 39);
  for (const item of result.pricedItems) {
    assert.equal(item.promoApplied, true);
    assert.equal(item.effectiveUnitPrice, 15);
    assert.equal(item.lineFinalTotal, 15);
  }
});

test('3 Player + 1 Retro descuenta SOLO las 3 Player ($45) y mantiene Retro a precio normal ($35)', () => {
  const result = calculatePlayerComboCart(
    [
      {
        id: 'rm-m',
        model: 'Real Madrid Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 2,
        unitPrice: 28,
      },
      {
        id: 'mci-l',
        model: 'Manchester City Local 25/26',
        version: 'Player',
        size: 'L',
        quantity: 1,
        unitPrice: 29,
      },
      {
        id: 'mil-retro-m',
        model: 'AC Milan Retro 2007',
        version: 'Retro',
        size: 'M',
        quantity: 1,
        unitPrice: 35,
      },
    ],
    DEFAULT_PLAYER_COMBO_SETTINGS,
  );

  assert.equal(result.isComboActive, true);
  assert.equal(result.totalPlayerUnits, 3);
  assert.equal(result.pricedItems[0].promoApplied, true);
  assert.equal(result.pricedItems[0].lineFinalTotal, 30);
  assert.equal(result.pricedItems[1].promoApplied, true);
  assert.equal(result.pricedItems[1].lineFinalTotal, 15);
  assert.equal(result.pricedItems[2].promoApplied, false);
  assert.equal(result.pricedItems[2].effectiveUnitPrice, 35);
  assert.equal(result.pricedItems[2].lineFinalTotal, 35);
  assert.equal(result.subtotalOriginalUsd, 120);
  assert.equal(result.subtotalFinalUsd, 80);
  assert.equal(result.totalSavingsUsd, 40);
});

test('PublicCatalog totals y mensaje WhatsApp aplican Promo 3+ Player con ahorro y Tasa USDT sin BCV', () => {
  const cartItems: PublicCartItem[] = [
    {
      id: 'k1::M',
      modelKey: 'k1',
      team: 'Real Madrid',
      model: 'Real Madrid Local 25/26',
      player: 'Bellingham #5',
      version: 'Player',
      size: 'M',
      quantity: 3,
      unitPrice: 28,
      maxStock: 5,
    },
    {
      id: 'k2::L',
      modelKey: 'k2',
      team: 'Barcelona',
      model: 'Barcelona Retro 1999',
      version: 'Retro',
      size: 'L',
      quantity: 1,
      unitPrice: 32,
      maxStock: 2,
    },
  ];

  const totals = calculatePublicCartTotals(
    cartItems,
    55,
    DEFAULT_PLAYER_COMBO_SETTINGS,
  );
  assert.equal(totals.isPlayerComboActive, true);
  assert.equal(totals.totalPlayerUnits, 3);
  assert.equal(totals.subtotalOriginalUsd, 116);
  assert.equal(totals.totalUsd, 77); // 3 * 15 + 32 = 77
  assert.equal(totals.totalSavingsUsd, 39);
  assert.equal(totals.usdtRate, 55);
  assert.equal(totals.totalBs, 4235);
  assert.equal(totals.comboEvaluation.subtotalFinalBs, 4235);

  const msg = buildWhatsAppMultiItemMessage({
    items: cartItems,
    usdtRate: 55,
    customerName: 'Luis Méndez',
    deliveryZone: 'Valencia',
    playerComboSettings: DEFAULT_PLAYER_COMBO_SETTINGS,
  });

  assert.equal(msg.includes('Promo 3+ Player'), true);
  assert.equal(msg.includes('$45.00 USD'), true);
  assert.equal(msg.includes('$32.00 USD'), true);
  assert.equal(msg.includes('Ahorro aplicado'), true);
  assert.equal(msg.includes('-$39.00 USD'), true);
  assert.equal(msg.includes('Total USD: $77.00 USD'), true);
  assert.equal(
    msg.includes('Total en Bolívares (Tasa del día Bs. 55,00): Bs. 4.235,00'),
    true,
  );
  assert.equal(/bcv/i.test(msg), false);
});

test('evaluateSaleMarginFloor calcula FIFO más antiguo primero, comisión 4% (Jesús/Josué/Gabriel) vs 0% (Sin Asignar) y semáforo Verde/Ámbar/Rojo', () => {
  assert.equal(getSellerCommissionRate('Jesús'), 0.04);
  assert.equal(getSellerCommissionRate('Jesús César'), 0.04);
  assert.equal(getSellerCommissionRate('jesus'), 0.04);
  assert.equal(getSellerCommissionRate('Josué'), 0.04);
  assert.equal(getSellerCommissionRate('Gabriel'), 0.04);
  assert.equal(getSellerCommissionRate('Sin Asignar'), 0);
  assert.equal(getSellerCommissionRate('Sin Vendedor'), 0);
  assert.equal(getSellerCommissionRate('Jesús', 5), 0.05);

  const inventory: InventoryItem[] = [
    {
      id: 'sku-player-1',
      team: 'Real Madrid',
      model: 'Real Madrid Local',
      version: 'Player',
      size: 'M',
      stock: 5,
      salePrice: 28,
      cogs: 12,
      fifoBatches: [
        {
          batchId: 'b-old',
          batchName: 'Lote Antiguo',
          entryDate: '2026-09-01',
          initialQuantity: 2,
          remainingQuantity: 2,
          unitCost: 11.5,
        },
        {
          batchId: 'b-new',
          batchName: 'Lote Reciente',
          entryDate: '2026-10-15',
          initialQuantity: 3,
          remainingQuantity: 3,
          unitCost: 14.0,
        },
      ],
    },
  ];

  const combo = calculatePlayerComboCart(
    [
      {
        skuId: 'sku-player-1',
        version: 'Player',
        size: 'M',
        quantity: 3,
        unitPrice: 28,
      },
    ],
    DEFAULT_PLAYER_COMBO_SETTINGS,
  );

  // 2 * 11.50 + 1 * 14.00 = 37.00 costo FIFO; Venta = 45.00
  // Sin Asignar (0% comisión): utilidad = 8.00 -> 8/45 = 17.78% >= 15% => healthy
  const healthyRes = evaluateSaleMarginFloor(
    combo.pricedItems,
    inventory,
    'Sin Asignar',
    15,
  );
  assert.equal(healthyRes.fifoCostTotal, 37);
  assert.equal(healthyRes.commissionAmount, 0);
  assert.equal(healthyRes.status, 'healthy');
  assert.equal(healthyRes.marginPercent, 17.78);

  // Con Jesús (4% comisión = 1.80): utilidad = 45 - 37 - 1.80 = 6.20 -> 13.78% (< 15%, > 0) => warning
  const jesusWarningRes = evaluateSaleMarginFloor(
    combo.pricedItems,
    inventory,
    'Jesús',
    15,
  );
  assert.equal(jesusWarningRes.commissionRate, 0.04);
  assert.equal(jesusWarningRes.commissionAmount, 1.8);
  assert.equal(jesusWarningRes.status, 'warning');
  assert.equal(jesusWarningRes.marginPercent, 13.78);

  // Con Josué (4% comisión = 1.80): idéntico a Jesús
  const warningRes = evaluateSaleMarginFloor(
    combo.pricedItems,
    inventory,
    'Josué',
    15,
  );
  assert.equal(warningRes.commissionAmount, 1.8);
  assert.equal(warningRes.status, 'warning');
  assert.equal(warningRes.marginPercent, 13.78);

  // Con PurchaseBatchRecord[] caro (landedUnitCost = 14.80 -> 3 * 14.80 = 44.40) + Josué (4% = 1.80) => breakEven 46.20 > 45 => critical
  const expensiveBatches: PurchaseBatchRecord[] = [
    {
      id: 'pb-1',
      status: 'RECIBIDO EN BODEGA',
      fundingSource: 'replacement',
      entryDate: '2026-10-01',
      receivedDate: '2026-10-10',
      referenceName: 'Lote Aéreo',
      shippingType: 'Aéreo',
      orderedTotalUnits: 5,
      totalUnits: 5,
      totalFactoryCost: 50,
      estimatedFreightCost: 24,
      totalFreightCost: 24,
      freightPerUnit: 4.8,
      totalLandedCost: 74,
      createdAt: '2026-10-01T00:00:00Z',
      items: [
        {
          skuId: 'sku-player-1',
          team: 'Real Madrid',
          model: 'Real Madrid Local',
          version: 'Player',
          size: 'M',
          orderedQuantity: 5,
          quantity: 5,
          receivedQuantity: 5,
          factoryUnitCost: 10,
          proratedFreightPerUnit: 4.8,
          landedUnitCost: 14.8,
          lineFactoryTotal: 50,
          lineLandedTotal: 74,
        },
      ],
    },
  ];

  const criticalRes = evaluateSaleMarginFloor(
    combo.pricedItems,
    expensiveBatches,
    'Josué',
    15,
  );
  assert.equal(criticalRes.fifoCostTotal, 44.4);
  assert.equal(criticalRes.commissionAmount, 1.8);
  assert.equal(criticalRes.breakEvenTotal, 46.2);
  assert.equal(criticalRes.status, 'critical');
  assert.equal(criticalRes.shortfallToBreakEvenUsd, 1.2);
});

test('normalizePlayerComboSettings, disabled toggle y auditoría de cambios', () => {
  const normalized = normalizePlayerComboSettings({
    enabled: false,
    minPlayerQty: 4,
    promoUnitPriceUsd: 16.5,
    minMarginFloorPercent: 18,
  });
  assert.equal(normalized.enabled, false);
  assert.equal(normalized.minPlayerQty, 4);
  assert.equal(normalized.promoUnitPriceUsd, 16.5);
  assert.equal(normalized.minMarginFloorPercent, 18);

  const disabledEval = calculatePlayerComboCart(
    [{ version: 'Player', quantity: 4, unitPrice: 28 }],
    normalized,
  );
  assert.equal(disabledEval.isComboActive, false);
  assert.equal(disabledEval.subtotalFinalUsd, 112);

  const diff = buildPlayerComboAuditDetails(
    DEFAULT_PLAYER_COMBO_SETTINGS,
    normalized,
  );
  assert.equal(Boolean(diff && diff.includes('Precio Promo')), true);
});
