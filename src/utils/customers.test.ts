import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoSeedState } from '../data/initialState';
import {
  buildCustomerDirectory,
  buildCustomerManagementDirectory,
  evaluateCustomerStatus,
  normalizeCustomerName,
  searchCustomerDirectory,
  searchCustomerManagementDirectory,
} from './customers';
import {
  normalizeAppState,
  prepareCustomerProfileUpdate,
  registerMultiItemSale,
  sanitizeForFirebase,
  upsertCustomerProfile,
} from './finance';
import { SUBMODULE_ROUTES } from './navigation';
import {
  getUnseenAlertCount,
  markAllAlertsSeenIds,
  pruneSeenAlertIds,
  toggleAlertSeenId,
} from './notifications';

test('customer directory aggregates sales, ignores walk-in customers, and distinguishes new vs frequent', () => {
  let state = createDemoSeedState();

  // Register a walk-in sale (Cliente Mostrador) - must NOT appear as frequent customer
  const walkInRes = registerMultiItemSale(state, {
    items: [{ skuId: 'sku-fcb-1', quantity: 1, unitPrice: 30 }],
    customerName: 'Cliente Mostrador',
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
  });
  assert.equal(walkInRes.ok, true);
  state = walkInRes.state;

  // Register 2 sales for María Rodríguez (one with accent, one without accent & matching phone)
  const sale1 = registerMultiItemSale(state, {
    items: [{ skuId: 'sku-fcb-1', quantity: 1, unitPrice: 30 }],
    customerName: 'María Rodríguez',
    customerPhone: '0414-5551234',
    customerCity: 'Guacara',
    customerSocial: '@maria_fut',
    customerIdDoc: 'V-24111222',
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
  });
  assert.equal(sale1.ok, true);
  state = sale1.state;

  const sale2 = registerMultiItemSale(state, {
    items: [{ skuId: 'sku-rma-1', quantity: 2, unitPrice: 28 }],
    customerName: 'Maria Rodriguez',
    customerPhone: '04145551234',
    seller: 'Josué',
    paymentStatus: 'Cobrado',
  });
  assert.equal(sale2.ok, true);
  state = sale2.state;

  // Save a brand-new customer profile directly without any purchase yet
  const upsertRes = upsertCustomerProfile(state, {
    name: 'Carlos Mendoza',
    phone: '0412-9998877',
    city: 'Valencia',
    social: '@cmendoza',
    idDoc: 'V-20999888',
  });
  assert.equal(upsertRes.ok, true);
  state = upsertRes.state;

  const directory = buildCustomerDirectory(state.sales, state.customers);
  assert.equal(directory.length, 2);

  // Search by partial phone digits finds María
  const byPhone = searchCustomerDirectory(directory, '5551234');
  assert.equal(byPhone.length, 1);
  assert.equal(byPhone[0].purchaseCount, 2);
  assert.equal(byPhone[0].totalSpentUsd, 86);
  assert.equal(byPhone[0].social, '@maria_fut');
  assert.equal(byPhone[0].idDoc, 'V-24111222');

  // Search by social handle finds Carlos
  const bySocial = searchCustomerDirectory(directory, '@cmendoza');
  assert.equal(bySocial.length, 1);
  assert.equal(bySocial[0].name, 'Carlos Mendoza');
  assert.equal(bySocial[0].purchaseCount, 0);

  // Status evaluation: empty / walk-in -> anonymous
  assert.equal(evaluateCustomerStatus(directory, '').status, 'anonymous');
  assert.equal(
    evaluateCustomerStatus(directory, 'Cliente Mostrador').status,
    'anonymous',
  );

  // Status evaluation: saved profile with 0 sales -> new
  const statusSavedNew = evaluateCustomerStatus(
    directory,
    'Carlos Mendoza',
    '0412-9998877',
  );
  assert.equal(statusSavedNew.status, 'new');
  assert.equal(statusSavedNew.purchaseCount, 0);

  // Status evaluation: completely unseen customer -> new
  const statusBrandNew = evaluateCustomerStatus(directory, 'Lucía Fernández');
  assert.equal(statusBrandNew.status, 'new');
  assert.equal(statusBrandNew.matchedCustomer, null);

  // Status evaluation: frequent customer matched by name or phone
  const statusFreqByName = evaluateCustomerStatus(directory, 'maría rodríguez');
  assert.equal(statusFreqByName.status, 'frequent');
  assert.equal(statusFreqByName.purchaseCount, 2);
  assert.equal(statusFreqByName.totalSpentUsd, 86);

  const statusFreqByPhone = evaluateCustomerStatus(
    directory,
    '',
    '0414-555-1234',
  );
  assert.equal(statusFreqByPhone.status, 'frequent');
  assert.equal(statusFreqByPhone.purchaseCount, 2);
});

test('notification alert seen/strikethrough helpers track unseen count accurately', () => {
  const alerts = [
    {
      id: 'alert-stock-1',
      kind: 'low_stock' as const,
      severity: 'critical' as const,
      title: 'Stock bajo A',
      description: 'Solo 2 uds',
      targetTab: 'inventario' as const,
    },
    {
      id: 'alert-stock-2',
      kind: 'low_stock' as const,
      severity: 'critical' as const,
      title: 'Stock bajo B',
      description: 'Solo 1 ud',
      targetTab: 'inventario' as const,
    },
    {
      id: 'alert-transit-1',
      kind: 'transit_delay' as const,
      severity: 'critical' as const,
      title: 'Envío retrasado',
      description: '10 días',
      targetTab: 'compras' as const,
    },
  ];

  assert.equal(getUnseenAlertCount(alerts, []), 3);

  const afterOne = toggleAlertSeenId([], 'alert-stock-1');
  assert.deepEqual(afterOne, ['alert-stock-1']);
  assert.equal(getUnseenAlertCount(alerts, afterOne), 2);

  // Toggling again unmarks it
  const afterToggleBack = toggleAlertSeenId(afterOne, 'alert-stock-1');
  assert.deepEqual(afterToggleBack, []);
  assert.equal(getUnseenAlertCount(alerts, afterToggleBack), 3);

  // Mark all seen
  const allSeen = markAllAlertsSeenIds(['alert-stock-1'], alerts);
  assert.equal(getUnseenAlertCount(alerts, allSeen), 0);

  // Prune removes stale alert IDs that are no longer active
  const pruned = pruneSeenAlertIds([...allSeen, 'alert-resolved-old'], alerts);
  assert.equal(pruned.includes('alert-resolved-old'), false);
  assert.equal(pruned.length, 3);
});

test('Ventas > Clientes submodule routes directly under Ventas and updates profile without touching sales, CxC or FIFO', () => {
  // 1. Submodule location check: directly inside Ventas, not CxC
  assert.equal(SUBMODULE_ROUTES['ventas-clientes'].tab, 'ventas');
  assert.equal(SUBMODULE_ROUTES['ventas-clientes'].moduleLabel, 'Ventas');
  assert.equal(SUBMODULE_ROUTES['ventas-clientes'].subModuleLabel, 'Clientes');

  let state = createDemoSeedState();
  const baseDirCount = buildCustomerManagementDirectory(state).length;

  // Create a cash sale and a credit (CxC) sale for the same customer
  const saleCash = registerMultiItemSale(state, {
    items: [{ skuId: 'sku-fcb-1', quantity: 1, unitPrice: 30 }],
    customerName: 'Ana Morales',
    customerPhone: '0414-2223344',
    customerCity: 'Guacara',
    customerSocial: '@anamorales',
    seller: 'Jesús',
    paymentStatus: 'Cobrado',
  });
  assert.equal(saleCash.ok, true);
  state = saleCash.state;

  const saleCredit = registerMultiItemSale(state, {
    items: [{ skuId: 'sku-rma-1', quantity: 1, unitPrice: 35 }],
    customerName: 'Ana Morales',
    customerPhone: '0414-2223344',
    seller: 'Josué',
    paymentStatus: 'Pendiente',
    paidAmount: 10,
  });
  assert.equal(saleCredit.ok, true);
  state = saleCredit.state;

  // Create a customer with 0 purchases
  const zeroSaleCust = upsertCustomerProfile(state, {
    name: 'Luis Herrera',
    phone: '0412-7778899',
    city: 'Valencia',
  });
  assert.equal(zeroSaleCust.ok, true);
  state = zeroSaleCust.state;

  const snapshotSalesBefore = JSON.stringify(state.sales);
  const snapshotReceivablesBefore = JSON.stringify(state.receivables);
  const snapshotInventoryBefore = JSON.stringify(state.inventory);
  const snapshotCashBefore = state.cashOnHand;
  const snapshotFundsBefore = JSON.stringify(state.funds);

  const initialDir = buildCustomerManagementDirectory(state);
  assert.equal(initialDir.length, baseDirCount + 2);

  const anaEntry = initialDir.find((c) => c.name === 'Ana Morales');
  assert.ok(anaEntry);
  assert.equal(anaEntry.purchaseCount, 2);
  assert.equal(anaEntry.totalUnits, 2);
  assert.equal(anaEntry.totalSpentUsd, 65);
  assert.equal(anaEntry.pendingCxcUsd, 25);
  assert.equal(anaEntry.sales.length, 2);
  assert.equal(anaEntry.activeReceivables.length, 1);

  // Edit Ana Morales' personal/contact fields ONLY (including renaming & adding internal notes)
  const updateRes = prepareCustomerProfileUpdate(
    state.customers,
    {
      profileId: anaEntry.profileId,
      name: 'Ana Morales VIP',
      alias: 'Capitana Guacara',
      phone: '0424-9990000',
      social: '@ana_vip',
      city: 'Guacara, Carabobo',
      notes: 'Prefiere talla M versión Player',
    },
    {
      previousNames: anaEntry.knownNames,
      previousPhones: anaEntry.knownPhones,
      now: '2099-01-01T12:00:00.000Z',
    },
  );
  assert.equal(updateRes.ok, true);
  if (!updateRes.ok) return;

  state = {
    ...state,
    customers: updateRes.nextCustomers,
  };

  // Historical sales, CxC, FIFO inventory, cash, and funds must remain 100% untouched
  assert.equal(JSON.stringify(state.sales), snapshotSalesBefore);
  assert.equal(JSON.stringify(state.receivables), snapshotReceivablesBefore);
  assert.equal(JSON.stringify(state.inventory), snapshotInventoryBefore);
  assert.equal(state.cashOnHand, snapshotCashBefore);
  assert.equal(JSON.stringify(state.funds), snapshotFundsBefore);

  // Directory must stay deduplicated (same count as initialDir) and keep all historical sales linked!
  const afterDir = buildCustomerManagementDirectory(state);
  assert.equal(afterDir.length, initialDir.length);

  const updatedAna = afterDir.find((c) => c.name === 'Ana Morales VIP');
  assert.ok(updatedAna);
  assert.equal(updatedAna.alias, 'Capitana Guacara');
  assert.equal(updatedAna.phone, '0424-9990000');
  assert.equal(updatedAna.social, '@ana_vip');
  assert.equal(updatedAna.city, 'Guacara, Carabobo');
  assert.equal(updatedAna.notes, 'Prefiere talla M versión Player');
  assert.equal(updatedAna.purchaseCount, 2);
  assert.equal(updatedAna.totalSpentUsd, 65);
  assert.equal(updatedAna.pendingCxcUsd, 25);

  // Search works across notes, alias, sector, invoice number, and zero-purchase customers
  assert.equal(searchCustomerManagementDirectory(afterDir, 'Player').length, 1);
  assert.equal(
    searchCustomerManagementDirectory(afterDir, 'Capitana').length,
    1,
  );
  assert.equal(
    searchCustomerManagementDirectory(afterDir, 'Luis Herrera').length,
    1,
  );

  // Duplicate prevention: cannot rename Luis Herrera to collide with Ana Morales VIP
  const luisEntry = afterDir.find((c) => c.name === 'Luis Herrera')!;
  const dupAttempt = prepareCustomerProfileUpdate(state.customers, {
    profileId: luisEntry.profileId,
    name: 'Ana Morales VIP',
  });
  assert.equal(dupAttempt.ok, false);
});

test('two distinct customers sharing the same phone (Valeria arenas #0089 $20 CxC vs Dreimer Ruiz #0090 $0) stay separate without overwriting or crossing debts', () => {
  // Null-safety of normalizeCustomerName
  assert.equal(normalizeCustomerName(undefined), '');
  assert.equal(normalizeCustomerName(null), '');
  assert.equal(normalizeCustomerName('  Valeria   arenas '), 'valeria arenas');

  let state = createDemoSeedState();

  // 1. Venta #0089 (crédito $20.00 pendientes) para Valeria arenas con teléfono 04122970188
  const saleValeria = registerMultiItemSale(state, {
    items: [{ skuId: 'sku-fcb-1', quantity: 1, unitPrice: 20 }],
    customerName: 'Valeria arenas',
    customerPhone: '04122970188',
    seller: 'Jesús',
    paymentStatus: 'Pendiente',
    paidAmount: 0,
  });
  assert.equal(saleValeria.ok, true);
  state = saleValeria.state;

  // 2. Venta #0090 (contado $0 pendientes) para Dreimer Ruiz con el MISMO teléfono 04122970188
  const saleDreimer = registerMultiItemSale(state, {
    items: [{ skuId: 'sku-rma-1', quantity: 1, unitPrice: 25 }],
    customerName: 'Dreimer Ruiz',
    customerPhone: '04122970188',
    seller: 'Josué',
    paymentStatus: 'Cobrado',
  });
  assert.equal(saleDreimer.ok, true);
  state = saleDreimer.state;

  // Ambas fichas deben coexistir separadas en state.customers sin sobrescribirse
  const valeriaProfile = state.customers?.find(
    (c) => normalizeCustomerName(c.name) === 'valeria arenas',
  );
  const dreimerProfile = state.customers?.find(
    (c) => normalizeCustomerName(c.name) === 'dreimer ruiz',
  );
  assert.ok(valeriaProfile);
  assert.ok(dreimerProfile);
  assert.notEqual(valeriaProfile.id, dreimerProfile.id);

  // upsertCustomerProfile por nombre exacto conserva id, name y createdAt originales y completa city
  const upsertValeria = upsertCustomerProfile(state, {
    name: '  valeria   ARENAS ',
    city: 'Valencia',
  });
  assert.equal(upsertValeria.ok, true);
  state = upsertValeria.state;
  const valeriaUpdated = state.customers?.find((c) => c.id === valeriaProfile.id);
  assert.equal(valeriaUpdated?.name, 'Valeria arenas');
  assert.equal(valeriaUpdated?.createdAt, valeriaProfile.createdAt);
  assert.equal(valeriaUpdated?.city, 'Valencia');
  assert.equal(valeriaUpdated?.phone, '04122970188');

  // prepareCustomerProfileUpdate permite editar Dreimer Ruiz conservando el mismo teléfono 04122970188
  const editDreimer = prepareCustomerProfileUpdate(state.customers, {
    profileId: dreimerProfile.id,
    name: 'Dreimer Ruiz',
    phone: '04122970188',
    city: 'Guacara',
  });
  assert.equal(editDreimer.ok, true);

  // Directorio de Ventas y Directorio de Clientes mantienen separados a ambos y no cruzan deudas
  const salesDir = buildCustomerDirectory(state.sales, state.customers);
  assert.equal(
    salesDir.filter((c) => c.phone === '04122970188').length,
    2,
  );

  const mgmtDir = buildCustomerManagementDirectory(state);
  const valeriaMgmt = mgmtDir.find(
    (c) => normalizeCustomerName(c.name) === 'valeria arenas',
  );
  const dreimerMgmt = mgmtDir.find(
    (c) => normalizeCustomerName(c.name) === 'dreimer ruiz',
  );
  assert.ok(valeriaMgmt);
  assert.ok(dreimerMgmt);
  assert.equal(valeriaMgmt.purchaseCount, 1);
  assert.equal(valeriaMgmt.totalSpentUsd, 20);
  assert.equal(valeriaMgmt.pendingCxcUsd, 20);
  assert.equal(dreimerMgmt.purchaseCount, 1);
  assert.equal(dreimerMgmt.totalSpentUsd, 25);
  assert.equal(dreimerMgmt.pendingCxcUsd, 0);

  // Coincidencia exacta no mezcla "Charles" con "Hermano de Charles"
  const charlesEntry = mgmtDir.find(
    (c) => normalizeCustomerName(c.name) === 'charles',
  );
  const hermanoEntry = mgmtDir.find(
    (c) => normalizeCustomerName(c.name) === 'hermano de charles',
  );
  assert.equal(charlesEntry?.pendingCxcUsd, 45);
  assert.equal(hermanoEntry?.pendingCxcUsd, 20);

  // Auto-reparación idempotente al hidratar cuando falta Valeria arenas en state.customers
  const damagedSnapshot = sanitizeForFirebase({
    ...state,
    customers: state.customers?.filter((c) => c.id !== valeriaProfile.id),
  });
  const salesBefore = JSON.stringify(damagedSnapshot.sales);
  const recBefore = JSON.stringify(damagedSnapshot.receivables);
  const cashBefore = damagedSnapshot.cashOnHand;

  const repaired = normalizeAppState(damagedSnapshot);
  assert.ok(
    repaired.customers?.some(
      (c) => normalizeCustomerName(c.name) === 'valeria arenas',
    ),
  );
  assert.ok(
    repaired.customers?.some(
      (c) => normalizeCustomerName(c.name) === 'dreimer ruiz',
    ),
  );
  assert.equal(JSON.stringify(repaired.sales), salesBefore);
  assert.equal(JSON.stringify(repaired.receivables), recBefore);
  assert.equal(repaired.cashOnHand, cashBefore);

  // Segunda pasada idempotente: no agrega duplicados ni cambia referencia si ya está completo
  const secondPass = normalizeAppState(repaired);
  assert.equal(secondPass.customers?.length, repaired.customers?.length);
});
