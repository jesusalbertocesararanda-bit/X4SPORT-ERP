import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppState } from '../types/erp';
import {
  buildCanonicalTeamOptions,
  compareClothingSizes,
  compareDates,
  compareInvoiceRefs,
  compareNumbers,
  compareTexts,
  countActiveMultiReportFilters,
  DEFAULT_MULTI_REPORT_FILTERS,
  filterCustomersMulti,
  filterReturnsMulti,
  filterSalesMulti,
  getNextSortConfig,
  matchesAnyGarmentJointly,
  NO_TEAM_LABEL,
  NO_TEAM_VALUE,
  sortRowsWithComparator,
  sortSalesReportRows,
  type MultiReportFilters,
} from './reportFilters';
import type { ReturnReportRow, SalesReportRow } from './reports';

function makeFilters(
  overrides: Partial<MultiReportFilters> = {},
): MultiReportFilters {
  return {
    ...DEFAULT_MULTI_REPORT_FILTERS,
    ...overrides,
  };
}

test('buildCanonicalTeamOptions deduplica variantes de mayúsculas, espacios y tildes y solo agrega "Sin equipo" si aplica', () => {
  const withoutEmpty = buildCanonicalTeamOptions([
    'REAL MADRID',
    '  real   madrid  ',
    'Real Madrid',
    'barcelona',
    'Barcelona',
    'PSG',
  ]);
  assert.deepEqual(
    withoutEmpty.map((o) => o.label),
    ['Barcelona', 'PSG', 'Real Madrid'],
  );
  assert.equal(
    withoutEmpty.some((o) => o.value === NO_TEAM_VALUE),
    false,
  );

  const withEmpty = buildCanonicalTeamOptions([
    { team: 'Real Madrid', model: 'Real Madrid Local 26/27' },
    { team: '', model: '' },
  ]);
  assert.equal(withEmpty.length, 2);
  assert.equal(withEmpty[0].label, 'Real Madrid');
  assert.equal(withEmpty[1].value, NO_TEAM_VALUE);
  assert.equal(withEmpty[1].label, NO_TEAM_LABEL);
});

test('filterSalesMulti aplica OR dentro del mismo filtro y AND entre filtros distintos', () => {
  const rows: SalesReportRow[] = [
    {
      id: 's1',
      saleId: 'sale-1',
      invoiceNumber: '#0009',
      date: '2026-01-10',
      createdAt: '2026-01-10T10:00:00Z',
      customerName: 'Ana',
      customerCity: 'Guacara',
      customerPhone: '0412',
      team: 'Real Madrid',
      modelLabel: 'Real Madrid Local',
      version: 'Player',
      size: 'S',
      quantity: 1,
      unitPrice: 20,
      subtotal: 20,
      unitCogs: 10,
      seller: 'Jesús',
      paymentCondition: 'Contado',
      paymentStatus: 'Pagado',
      paymentMethod: 'Zelle',
    },
    {
      id: 's2',
      saleId: 'sale-2',
      invoiceNumber: '#0010',
      date: '2026-01-11',
      createdAt: '2026-01-11T10:00:00Z',
      customerName: 'Luis',
      customerCity: 'Valencia',
      customerPhone: '0414',
      team: 'Barcelona',
      modelLabel: 'Barcelona Visitante',
      version: 'Retro',
      size: 'M',
      quantity: 2,
      unitPrice: 22,
      subtotal: 44,
      unitCogs: 11,
      seller: 'Josué',
      paymentCondition: 'Crédito',
      paymentStatus: 'Pendiente',
      paymentMethod: 'CxC',
    },
    {
      id: 's3',
      saleId: 'sale-3',
      invoiceNumber: '#0100',
      date: '2026-01-12',
      createdAt: '2026-01-12T10:00:00Z',
      customerName: 'Carla',
      customerCity: 'Guacara',
      customerPhone: '0424',
      team: 'PSG',
      modelLabel: 'PSG Cuarta',
      version: 'Fans',
      size: 'L',
      quantity: 1,
      unitPrice: 18,
      subtotal: 18,
      unitCogs: 9,
      seller: 'Gabriel',
      paymentCondition: 'Contado',
      paymentStatus: 'Pagado',
      paymentMethod: 'Efectivo USD',
    },
  ];

  // OR dentro de Equipo y Talla, AND entre ellos y Vendedor
  const res = filterSalesMulti(
    rows,
    makeFilters({
      teams: ['Real Madrid', 'Barcelona'],
      sizes: ['S', 'M'],
      sellers: ['Jesús', 'Josué'],
    }),
  );
  assert.deepEqual(
    res.rows.map((r) => r.id),
    ['s1', 's2'],
  );
  assert.equal(res.totals.filteredCount, 2);
  assert.equal(res.totals.totalUnits, 3);
  assert.equal(res.totals.totalUsd, 64);

  // Restricción cruzada estricta: Real Madrid + M no debe coincidir
  const none = filterSalesMulti(
    rows,
    makeFilters({
      teams: ['Real Madrid'],
      sizes: ['M'],
    }),
  );
  assert.equal(none.rows.length, 0);
});

test('matchesAnyGarmentJointly y filtros multi-ítem evitan falsos positivos entre prendas', () => {
  const garments = [
    { team: 'Real Madrid', model: 'Real Madrid Local', version: 'Player', size: 'S' },
    { team: 'Barcelona', model: 'Barcelona Local', version: 'Retro', size: 'M' },
  ];

  // Falso positivo evitado: ninguna prenda individual es Real Madrid Y talla M
  assert.equal(
    matchesAnyGarmentJointly(garments, {
      teams: ['Real Madrid'],
      sizes: ['M'],
      versions: [],
    }),
    false,
  );

  // Coincidencia válida conjunta: la segunda prenda es Barcelona + M + Retro
  assert.equal(
    matchesAnyGarmentJointly(garments, {
      teams: ['Barcelona'],
      sizes: ['M'],
      versions: ['Retro'],
    }),
    true,
  );

  // Caso real en Devoluciones y Cambios: devuelve Real Madrid (S) y recibe Barcelona (M)
  const returnRow: ReturnReportRow = {
    id: 'ret-1',
    date: '2026-01-15',
    createdAt: '2026-01-15T12:00:00Z',
    type: 'Cambio',
    invoiceNumber: '#0015',
    customerName: 'Pedro',
    customerCity: 'Guacara',
    seller: 'Jesús',
    returnedModelLabel: 'Real Madrid Local 26/27',
    returnedVersion: 'Player',
    returnedSize: 'S',
    returnedQuantity: 1,
    returnedTotal: 25,
    replacementModelLabel: 'Barcelona Visitante 26/27',
    replacementVersion: 'Retro',
    replacementSize: 'M',
    replacementQuantity: 1,
    replacementTotal: 25,
    differenceUsd: 0,
    paymentMethod: 'N/A',
    reason: 'Cambio de talla',
  };

  assert.equal(
    filterReturnsMulti([returnRow], makeFilters({ teams: ['Real Madrid'], sizes: ['M'] }))
      .rows.length,
    0,
  );
  assert.equal(
    filterReturnsMulti([returnRow], makeFilters({ teams: ['Barcelona'], sizes: ['M'] }))
      .rows.length,
    1,
  );

  // Caso real en Clientes con venta multi-ítem
  const mockState = {
    customers: [{ id: 'c1', name: 'Carlos', city: 'Guacara', phone: '0412', social: '', createdAt: '2026-01-01' }],
    sales: [
      {
        id: 'sale-multi',
        invoiceNumber: '#0020',
        saleDate: '2026-01-20',
        createdAt: '2026-01-20T10:00:00Z',
        customerName: 'Carlos',
        customerCity: 'Guacara',
        customerPhone: '0412',
        team: 'Real Madrid',
        modelLabel: 'Real Madrid Local',
        version: 'Player',
        size: 'S',
        quantity: 2,
        finalPrice: 45,
        unitCogs: 10,
        seller: 'Jesús',
        paymentStatus: 'Pagado',
        paymentMethod: 'Zelle',
        items: [
          {
            team: 'Real Madrid',
            modelLabel: 'Real Madrid Local 26/27',
            version: 'Player',
            size: 'S',
            quantity: 1,
            unitPrice: 20,
            subtotal: 20,
            unitCogs: 10,
          },
          {
            team: 'Barcelona',
            modelLabel: 'Barcelona Local 26/27',
            version: 'Retro',
            size: 'M',
            quantity: 1,
            unitPrice: 25,
            subtotal: 25,
            unitCogs: 12,
          },
        ],
      },
    ],
    receivables: [],
  } as unknown as AppState;

  assert.equal(
    filterCustomersMulti(mockState, makeFilters({ teams: ['Real Madrid'], sizes: ['M'] }))
      .rows.length,
    0,
  );
  const custMatch = filterCustomersMulti(
    mockState,
    makeFilters({ teams: ['Barcelona'], sizes: ['M'] }),
  );
  assert.equal(custMatch.rows.length, 1);
  assert.equal(custMatch.rows[0].unitsBought, 1);
  assert.equal(custMatch.rows[0].totalSpentUsd, 25);
});

test('comparador de tallas ordena XS < S < M < L < XL < XXL < 2XL < 3XL y deja vacíos siempre al final', () => {
  const input = ['3XL', '', 'XL', 'M', '—', 'XS', '2XL', 'L', 'S', 'XXL'];
  const asc = sortRowsWithComparator(input, (a, b) =>
    compareClothingSizes(a, b, 'asc'),
  );
  assert.deepEqual(asc, ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '', '—']);

  const desc = sortRowsWithComparator(input, (a, b) =>
    compareClothingSizes(a, b, 'desc'),
  );
  assert.deepEqual(desc, ['3XL', '2XL', 'XXL', 'XL', 'L', 'M', 'S', 'XS', '', '—']);
});

test('comparadores numéricos, de moneda, fechas y facturas ordenan por valor real y dejan vacíos al final', () => {
  const nums = ['$1,200.00', '', 20, null, '$9.50', 100, '—'];
  assert.deepEqual(
    sortRowsWithComparator(nums, (a, b) => compareNumbers(a, b, 'asc')),
    ['$9.50', 20, 100, '$1,200.00', '', null, '—'],
  );
  assert.deepEqual(
    sortRowsWithComparator(nums, (a, b) => compareNumbers(a, b, 'desc')),
    ['$1,200.00', 100, 20, '$9.50', '', null, '—'],
  );

  const invoices = ['#0100', '#0009', 'S/N', '#0010'];
  assert.deepEqual(
    sortRowsWithComparator(invoices, (a, b) => compareInvoiceRefs(a, b, 'asc')),
    ['#0009', '#0010', '#0100', 'S/N'],
  );
  assert.deepEqual(
    sortRowsWithComparator(invoices, (a, b) => compareInvoiceRefs(a, b, 'desc')),
    ['#0100', '#0010', '#0009', 'S/N'],
  );

  const dates = ['2026-01-02', 'N/D', '2026-02-15', '2025-12-31'];
  assert.deepEqual(
    sortRowsWithComparator(dates, (a, b) => compareDates(a, b, 'asc')),
    ['2025-12-31', '2026-01-02', '2026-02-15', 'N/D'],
  );
  assert.deepEqual(
    sortRowsWithComparator(dates, (a, b) => compareDates(a, b, 'desc')),
    ['2026-02-15', '2026-01-02', '2025-12-31', 'N/D'],
  );

  const texts = ['Carlos', '', 'Ángel', 'Beatriz'];
  assert.deepEqual(
    sortRowsWithComparator(texts, (a, b) => compareTexts(a, b, 'asc')),
    ['Ángel', 'Beatriz', 'Carlos', ''],
  );
  assert.deepEqual(
    sortRowsWithComparator(texts, (a, b) => compareTexts(a, b, 'desc')),
    ['Carlos', 'Beatriz', 'Ángel', ''],
  );
});

test('sortSalesReportRows no muta el arreglo original y getNextSortConfig / countActiveMultiReportFilters funcionan bien', () => {
  const rows: SalesReportRow[] = [
    {
      id: 'a',
      saleId: '1',
      invoiceNumber: '#0002',
      date: '2026-01-02',
      createdAt: '2026-01-02T00:00:00Z',
      customerName: 'Zoe',
      customerCity: 'Valencia',
      customerPhone: '',
      team: 'PSG',
      modelLabel: 'PSG Local',
      version: 'Fans',
      size: 'XL',
      quantity: 1,
      unitPrice: 20,
      subtotal: 20,
      unitCogs: 10,
      seller: 'Jesús',
      paymentCondition: 'Contado',
      paymentStatus: 'Pagado',
      paymentMethod: 'Zelle',
    },
    {
      id: 'b',
      saleId: '2',
      invoiceNumber: '#0010',
      date: '2026-01-02',
      createdAt: '2026-01-02T00:00:00Z',
      customerName: 'Ana',
      customerCity: 'Guacara',
      customerPhone: '',
      team: 'Real Madrid',
      modelLabel: 'PSG Local',
      version: 'Player',
      size: 'S',
      quantity: 3,
      unitPrice: 20,
      subtotal: 60,
      unitCogs: 10,
      seller: 'Josué',
      paymentCondition: 'Crédito',
      paymentStatus: 'Pendiente',
      paymentMethod: 'CxC',
    },
  ];
  const originalOrder = rows.map((r) => r.id);

  // Empate de fecha -> desempate por número de factura (#0010 > #0002 en desc)
  const byInvDesc = sortSalesReportRows(rows, { key: 'invoiceDate', direction: 'desc' });
  assert.deepEqual(
    byInvDesc.map((r) => r.id),
    ['b', 'a'],
  );
  // Empate de modelo -> desempate lógico de talla (S < XL en asc)
  const byGarmentAsc = sortSalesReportRows(rows, { key: 'garment', direction: 'asc' });
  assert.deepEqual(
    byGarmentAsc.map((r) => r.id),
    ['b', 'a'],
  );
  // Original intacto
  assert.deepEqual(
    rows.map((r) => r.id),
    originalOrder,
  );

  // Toggle de ordenamiento
  const first = getNextSortConfig(null, 'subtotal', 'desc');
  assert.deepEqual(first, { key: 'subtotal', direction: 'desc' });
  const second = getNextSortConfig(first, 'subtotal', 'desc');
  assert.deepEqual(second, { key: 'subtotal', direction: 'asc' });
  const third = getNextSortConfig(second, 'customer', 'asc');
  assert.deepEqual(third, { key: 'customer', direction: 'asc' });

  // Contador de filtros activos
  const activeCount = countActiveMultiReportFilters(
    makeFilters({
      teams: ['Real Madrid', 'Barcelona'],
      sizes: ['S'],
      search: 'Local',
    }),
    ['teams', 'sizes', 'versions', 'search'],
  );
  assert.equal(activeCount, 3);
});
