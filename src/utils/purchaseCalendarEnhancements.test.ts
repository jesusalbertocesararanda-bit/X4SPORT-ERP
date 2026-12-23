import assert from 'node:assert/strict';
import test from 'node:test';
import type { SaleRecord } from '../types/erp';
import {
  aggregateDailySaleLines,
  aggregateDailySales,
  buildSalesHeatmapGradientCss,
  getMonthSalesRange,
  getSalesHeatStyle,
  SALES_HEATMAP_PALETTE,
  type CalendarDayCell,
} from './purchaseCalendar';

const HEX_COLOR_REGEX = /^#[0-9a-f]{6}$/i;

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (
    0.2126 * srgbToLinear(r) +
    0.7152 * srgbToLinear(g) +
    0.0722 * srgbToLinear(b)
  );
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function makeSale(overrides: Partial<SaleRecord> = {}): SaleRecord {
  return {
    id: 'sale-1',
    invoiceNumber: '#0101',
    saleDate: '2026-12-18',
    skuId: 'sku-1',
    modelLabel: 'RM Home 26/27',
    team: 'Real Madrid',
    version: 'Fans',
    size: 'M',
    quantity: 1,
    unitCogs: 7,
    finalPrice: 25,
    customerName: 'Carlos Pérez',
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
    createdAt: '2026-12-18T14:00:00.000Z',
    ...overrides,
  } as SaleRecord;
}

test('SALES_HEATMAP_PALETTE has 27 unique valid hex tones all meeting WCAG AA >= 4.5:1', () => {
  assert.equal(SALES_HEATMAP_PALETTE.length, 27);
  assert.equal(SALES_HEATMAP_PALETTE.length >= 25, true);

  const uniqueBgs = new Set(SALES_HEATMAP_PALETTE.map((s) => s.bg.toLowerCase()));
  assert.equal(uniqueBgs.size, 27);

  let worstContrast = Number.POSITIVE_INFINITY;
  for (let i = 0; i < SALES_HEATMAP_PALETTE.length; i += 1) {
    const step = SALES_HEATMAP_PALETTE[i];
    assert.match(step.bg, HEX_COLOR_REGEX, `Invalid bg hex at index ${i}`);
    assert.match(step.text, HEX_COLOR_REGEX, `Invalid text hex at index ${i}`);
    assert.match(step.border, HEX_COLOR_REGEX, `Invalid border hex at index ${i}`);
    const ratio = contrastRatio(step.bg, step.text);
    if (ratio < worstContrast) worstContrast = ratio;
    assert.equal(
      ratio >= 4.5,
      true,
      `Step ${i} (${step.bg} / ${step.text}) contrast ${ratio.toFixed(2)}:1 < 4.5:1`,
    );
  }
  assert.equal(worstContrast >= 4.5, true);

  const gradient = buildSalesHeatmapGradientCss();
  assert.ok(gradient.startsWith('linear-gradient(to right, '));
  assert.ok(gradient.includes(SALES_HEATMAP_PALETTE[0].bg));
  assert.ok(gradient.includes(SALES_HEATMAP_PALETTE[26].bg));
});

test('getSalesHeatStyle handles 0, single value, December scale progression, and spillover clamp', () => {
  assert.equal(getSalesHeatStyle(0, { minUnitsSold: 1, maxUnitsSold: 11 }), null);
  assert.equal(getSalesHeatStyle(-2, { minUnitsSold: 1, maxUnitsSold: 11 }), null);
  assert.equal(getSalesHeatStyle(5, null), null);

  // When min === max -> emerald index 26
  const single = getSalesHeatStyle(4, { minUnitsSold: 4, maxUnitsSold: 4 });
  assert.ok(single);
  assert.equal(single.index, 26);
  assert.equal(single.bg, SALES_HEATMAP_PALETTE[26].bg);

  // Real December scale: 1 -> 0, 2 -> 3, 3 -> 5, 4 -> 8, 5 -> 10, 7 -> 16, 11 -> 26
  const range = { minUnitsSold: 1, maxUnitsSold: 11 };
  const expected: Array<[number, number]> = [
    [1, 0],
    [2, 3],
    [3, 5],
    [4, 8],
    [5, 10],
    [7, 16],
    [11, 26],
  ];

  const indices: number[] = [];
  for (const [units, expIdx] of expected) {
    const style = getSalesHeatStyle(units, range);
    assert.ok(style);
    assert.equal(style.index, expIdx, `Expected ${units} uds -> index ${expIdx}`);
    indices.push(style.index);
  }
  for (let i = 1; i < indices.length; i += 1) {
    assert.equal(indices[i] > indices[i - 1], true);
  }

  // Spillover > max clamps to 26
  const overMax = getSalesHeatStyle(25, range);
  assert.ok(overMax);
  assert.equal(overMax.index, 26);

  // getMonthSalesRange ignores !isCurrentMonth cells
  const cells: CalendarDayCell[] = [
    {
      dateKey: '2026-11-30',
      dayOfMonth: 30,
      isCurrentMonth: false,
      isToday: false,
      arrivals: [],
      totalArrivalUnits: 0,
      priorityStatus: null,
      priorityShippingCategory: null,
      sales: { dateKey: '2026-11-30', unitsSold: 99, salesCount: 1, revenueUsd: 990 },
    },
    {
      dateKey: '2026-12-05',
      dayOfMonth: 5,
      isCurrentMonth: true,
      isToday: false,
      arrivals: [],
      totalArrivalUnits: 0,
      priorityStatus: null,
      priorityShippingCategory: null,
      sales: { dateKey: '2026-12-05', unitsSold: 2, salesCount: 1, revenueUsd: 50 },
    },
    {
      dateKey: '2026-12-10',
      dayOfMonth: 10,
      isCurrentMonth: true,
      isToday: false,
      arrivals: [],
      totalArrivalUnits: 0,
      priorityStatus: null,
      priorityShippingCategory: null,
      sales: { dateKey: '2026-12-10', unitsSold: 8, salesCount: 2, revenueUsd: 160 },
    },
  ];
  assert.deepEqual(getMonthSalesRange(cells), {
    minUnitsSold: 2,
    maxUnitsSold: 8,
  });
});

test('aggregateDailySaleLines reconciles totals, detects combo discount mismatch, excludes voided, and never mutates input', () => {
  const frozenSales = Object.freeze([
    Object.freeze(
      makeSale({
        id: 'sale-multi',
        invoiceNumber: '#0105',
        customerName: 'Ana Torres',
        paymentStatus: 'Pendiente CxC' as never,
        paymentMethod: 'Crédito (CxC)' as never,
        finalPrice: 60, // Combo discount: sum of subtotals is 75
        quantity: 3,
        items: [
          {
            skuId: 'sku-a',
            modelLabel: 'Barça Home 26/27',
            team: 'Barcelona',
            version: 'Fans',
            size: 'S',
            quantity: 1,
            unitCogs: 7,
            totalLineCogs: 7,
            unitPrice: 25,
            subtotal: 25,
          },
          {
            skuId: 'sku-b',
            modelLabel: 'RM Away 26/27',
            team: 'Real Madrid',
            version: 'Player',
            size: 'M',
            quantity: 1,
            unitCogs: 9,
            totalLineCogs: 9,
            unitPrice: 25,
            subtotal: 25,
          },
          {
            skuId: 'sku-c',
            modelLabel: 'Milan Home 26/27',
            team: 'AC Milan',
            version: 'Retro',
            size: 'L',
            quantity: 1,
            unitCogs: 8,
            totalLineCogs: 8,
            unitPrice: 25,
            subtotal: 25,
          },
        ],
      }),
    ),
    Object.freeze(
      makeSale({
        id: 'sale-legacy',
        invoiceNumber: '#0106',
        customerName: 'Luis Gómez',
        paymentStatus: 'Pagado' as never,
        paymentMethod: 'Zelle',
        modelLabel: 'Liverpool Home 26/27',
        size: 'XL',
        quantity: 2,
        finalPrice: 44,
        items: undefined,
      }),
    ),
    Object.freeze(
      makeSale({
        id: 'sale-void',
        invoiceNumber: '#0107',
        voided: true,
        quantity: 5,
        finalPrice: 125,
      }),
    ),
  ]);

  const detailMap = aggregateDailySaleLines(frozenSales);
  const summaryMap = aggregateDailySales(frozenSales);

  const dayDetail = detailMap['2026-12-18'];
  const daySummary = summaryMap['2026-12-18'];

  assert.ok(dayDetail);
  assert.ok(daySummary);
  assert.equal(dayDetail.unitsSold, daySummary.unitsSold);
  assert.equal(dayDetail.salesCount, daySummary.salesCount);
  assert.equal(dayDetail.revenueUsd, daySummary.revenueUsd);
  assert.equal(dayDetail.unitsSold, 5);
  assert.equal(dayDetail.salesCount, 2);
  assert.equal(dayDetail.revenueUsd, 104);
  assert.equal(dayDetail.lines.length, 4);

  // First 3 lines belong to multi-item CxC combo with mismatch flag
  assert.equal(dayDetail.lines[0].invoiceLabel, '#0105');
  assert.equal(dayDetail.lines[0].paymentLabel, 'CxC');
  assert.equal(dayDetail.lines[0].customerName, 'Ana Torres');
  assert.equal(dayDetail.lines[0].size, 'S');
  assert.equal(dayDetail.lines[0].hasInvoiceDiscountMismatch, true);
  assert.equal(dayDetail.lines[0].invoiceFinalPrice, 60);

  // 4th line is legacy single-item Contado sale
  assert.equal(dayDetail.lines[3].invoiceLabel, '#0106');
  assert.equal(dayDetail.lines[3].paymentLabel, 'Contado');
  assert.equal(dayDetail.lines[3].modelLabel, 'Liverpool Home 26/27');
  assert.equal(dayDetail.lines[3].size, 'XL');
  assert.equal(dayDetail.lines[3].quantity, 2);
  assert.equal(dayDetail.lines[3].unitPrice, 22);
  assert.equal(dayDetail.lines[3].lineSubtotal, 44);
  assert.equal(dayDetail.lines[3].hasInvoiceDiscountMismatch, false);
});
