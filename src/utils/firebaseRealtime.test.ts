import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialState } from '../data/initialState';
import { MAIN_ADMIN_EMAIL } from './auth';
import {
  createImportOrder,
  DEFAULT_GENERAL_CONFIG,
  receiveImportBatch,
  registerCapitalInjection,
} from './finance';
import {
  buildPublicCatalogSnapshot,
  commitCommissionWithdrawalToFirebase,
  commitImportBatchReceptionToFirebase,
  commitLoanRepaymentToFirebase,
  deleteSingleAuthorizedUserFromFirebase,
  ensureSilentFirebaseAuth,
  RTDB_AUTHORIZED_USERS_PATH,
  RTDB_CONFIG_PATH,
  RTDB_CUSTOMERS_PATH,
  RTDB_ERP_PATH,
  RTDB_PUBLIC_CATALOG_PATH,
  saveSingleAuthorizedUserToFirebase,
  saveSingleCustomerProfileToFirebase,
  subscribeErpState,
  subscribePublicCatalog,
  transactErpState,
  updateErpState,
  writeGeneralConfig,
  writePublicCatalogSnapshot,
} from './firebaseRealtime';

test('transactErpState devuelve source "unavailable" cuando Firebase no está disponible', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {};
  try {
    const fallback = createInitialState();
    const outcome = await transactErpState(
      (current) =>
        registerCapitalInjection(current, {
          contributor: 'Jesús',
          concept: 'Aporte prueba',
          amount: 50,
          paymentMethod: 'Efectivo ($)',
          destination: 'cashOnly',
        }),
      fallback,
    );
    assert.equal(outcome.ok, false);
    assert.equal(outcome.source, 'unavailable');
    assert.ok(outcome.error && outcome.error.length > 0);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('transactErpState evalúa el mutator sobre el snapshot remoto autoritativo y nunca ejecuta .set()', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalled = false;
  const staleLocal = createInitialState();
  const authoritativeRemote = {
    ...createInitialState(),
    cashOnHand: staleLocal.cashOnHand + 100,
  };

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      database: () => ({
        ref: (path: string) => {
          assert.equal(path, RTDB_ERP_PATH);
          return {
            set: async () => {
              setCalled = true;
            },
            update: async () => {},
            transaction: async (updater: (current: unknown) => unknown) => {
              const nextVal = updater(authoritativeRemote);
              assert.notEqual(nextVal, undefined);
              return {
                committed: true,
                snapshot: {
                  exists: () => true,
                  val: () => nextVal,
                },
              };
            },
          };
        },
      }),
    },
  };

  try {
    const outcome = await transactErpState(
      (current) =>
        registerCapitalInjection(current, {
          contributor: 'Josué',
          concept: 'Aporte concurrente',
          amount: 25,
          paymentMethod: 'Binance USDT',
          destination: 'cashOnly',
        }),
      staleLocal,
    );

    assert.equal(setCalled, false);
    assert.equal(outcome.ok, true);
    assert.equal(outcome.source, 'firebase');
    assert.equal(outcome.state?.cashOnHand, staleLocal.cashOnHand + 125);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('transactErpState devuelve source "unavailable" si RTDB no confirma la transacción sin rechazo lógico', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const fallback = createInitialState();

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      database: () => ({
        ref: () => ({
          transaction: async () => ({
            committed: false,
            snapshot: {
              exists: () => false,
              val: () => null,
            },
          }),
        }),
      }),
    },
  };

  try {
    const outcome = await transactErpState(
      (current) =>
        registerCapitalInjection(current, {
          contributor: 'Gabriel',
          concept: 'Prueba conflicto',
          amount: 10,
          paymentMethod: 'Efectivo ($)',
          destination: 'cashOnly',
        }),
      fallback,
    );
    assert.equal(outcome.ok, false);
    assert.equal(outcome.source, 'unavailable');
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('updateErpState ejecuta .update() parcial sin llamar .set()', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalled = false;
  let updatedPayload: Record<string, unknown> | null = null;

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      database: () => ({
        ref: (path: string) => {
          assert.equal(path, RTDB_ERP_PATH);
          return {
            set: async () => {
              setCalled = true;
            },
            update: async (values: Record<string, unknown>) => {
              updatedPayload = values;
            },
          };
        },
      }),
    },
  };

  try {
    await updateErpState({ catalogEnabled: false });
    assert.equal(setCalled, false);
    assert.deepEqual(updatedPayload, { catalogEnabled: false });
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('buildPublicCatalogSnapshot excluye ventas, finanzas, COGS, fifoBatches y costos de fábrica', () => {
  const state = createInitialState();
  state.catalogEnabled = true;
  state.catalogPhotos = { 'barca-home-2026__player': 'https://example.com/barca.jpg' };
  state.catalogKeywords = { 'barca-home-2026__player': 'lamine yamal' };
  state.inventory = [
    {
      id: 'sku-barca-m',
      team: 'Barcelona',
      model: 'Barcelona Home 25/26',
      version: 'Player',
      size: 'M',
      stock: 4,
      cogs: 19.5,
      salePrice: 35,
      fifoBatches: [
        {
          batchId: 'b-1',
          batchName: 'Lote Secreto',
          entryDate: '2026-11-01',
          initialQuantity: 4,
          remainingQuantity: 4,
          unitCost: 19.5,
        },
      ],
    },
  ];
  state.purchaseBatches = [
    {
      id: 'batch-transit-1',
      status: 'EN TRÁNSITO',
      fundingSource: 'replacement',
      entryDate: '2026-11-10',
      estimatedArrivalDate: '2026-11-25',
      supplier: 'Proveedor Confidencial Guangzhou',
      referenceName: 'Lote Aéreo Noviembre',
      shippingType: 'Aéreo',
      orderedTotalUnits: 10,
      totalUnits: 10,
      totalFactoryCost: 120,
      estimatedFreightCost: 45,
      totalFreightCost: 45,
      freightPerUnit: 4.5,
      totalLandedCost: 165,
      usdtRate: 54.2,
      createdAt: '2026-11-10T00:00:00.000Z',
      items: [
        {
          skuId: 'sku-rm-l',
          team: 'Real Madrid',
          model: 'Real Madrid Away 25/26',
          version: 'Fans',
          size: 'L',
          orderedQuantity: 10,
          quantity: 10,
          salePrice: 30,
          factoryUnitCost: 12,
          proratedFreightPerUnit: 4.5,
          landedUnitCost: 16.5,
          lineFactoryTotal: 120,
          lineLandedTotal: 165,
        },
      ],
    },
    {
      id: 'batch-received-2',
      status: 'RECIBIDO EN BODEGA',
      fundingSource: 'cashOnHand',
      entryDate: '2026-10-01',
      receivedDate: '2026-10-12',
      referenceName: 'Lote Ya Recibido',
      shippingType: 'Marítimo',
      orderedTotalUnits: 5,
      totalUnits: 5,
      totalFactoryCost: 50,
      estimatedFreightCost: 15,
      totalFreightCost: 15,
      freightPerUnit: 3,
      totalLandedCost: 65,
      createdAt: '2026-10-01T00:00:00.000Z',
      items: [],
    },
  ];

  const snapshot = buildPublicCatalogSnapshot(state);
  const topKeys = Object.keys(snapshot).sort();
  assert.deepEqual(topKeys, [
    'catalogEnabled',
    'catalogKeywords',
    'catalogPhotos',
    'exchangeRates',
    'inventory',
    'purchaseBatches',
  ]);

  assert.equal(snapshot.inventory.length, 1);
  assert.equal('cogs' in snapshot.inventory[0], false);
  assert.equal('fifoBatches' in snapshot.inventory[0], false);
  assert.equal(snapshot.inventory[0].salePrice, 35);
  assert.equal(snapshot.inventory[0].stock, 4);

  assert.equal(snapshot.purchaseBatches.length, 1);
  const transitBatch = snapshot.purchaseBatches[0] as unknown as Record<string, unknown>;
  assert.equal(transitBatch.id, 'batch-transit-1');
  assert.equal('totalFactoryCost' in transitBatch, false);
  assert.equal('totalFreightCost' in transitBatch, false);
  assert.equal('totalLandedCost' in transitBatch, false);
  assert.equal('supplier' in transitBatch, false);
  assert.equal('fundingSource' in transitBatch, false);

  const transitItem = snapshot.purchaseBatches[0].items[0] as unknown as Record<string, unknown>;
  assert.equal(transitItem.salePrice, 30);
  assert.equal('factoryUnitCost' in transitItem, false);
  assert.equal('proratedFreightPerUnit' in transitItem, false);
  assert.equal('landedUnitCost' in transitItem, false);
  assert.equal('lineFactoryTotal' in transitItem, false);
  assert.equal('lineLandedTotal' in transitItem, false);
});

test('writePublicCatalogSnapshot escribe el catálogo sanitizado en x4sport/publicCatalog', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let writtenPayload: Record<string, unknown> | null = null;

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      database: () => ({
        ref: (path: string) => {
          assert.equal(path, RTDB_PUBLIC_CATALOG_PATH);
          return {
            set: async (val: Record<string, unknown>) => {
              writtenPayload = val;
            },
          };
        },
      }),
    },
  };

  try {
    const state = createInitialState();
    await writePublicCatalogSnapshot(state);
    assert.ok(writtenPayload !== null);
    assert.equal('sales' in writtenPayload, false);
    assert.equal('funds' in writtenPayload, false);
    assert.equal('authorizedUsers' in writtenPayload, false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('subscribePublicCatalog ejecuta auth anónima silenciosa, se suscribe únicamente a x4sport/publicCatalog y nunca lee erpState ni escribe', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;
  const requestedPaths: string[] = [];
  const fetchedUrls: string[] = [];
  let signInCalls = 0;
  let setCalls = 0;

  const authMock = {
    currentUser: null as {
      uid: string;
      isAnonymous: boolean;
      getIdToken: () => Promise<string>;
    } | null,
    signInAnonymously: async () => {
      signInCalls += 1;
      authMock.currentUser = {
        uid: 'anon-catalog-reader',
        isAnonymous: true,
        getIdToken: async () => 'public-anon-token',
      };
      return { user: authMock.currentUser };
    },
  };

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetchedUrls.push(String(input));
    return {
      ok: false,
      json: async () => null,
    } as Response;
  }) as typeof fetch;

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => authMock,
      database: () => ({
        ref: (path: string) => {
          requestedPaths.push(path);
          return {
            set: async () => {
              setCalls += 1;
            },
            on: (
              _evt: 'value',
              cb: (snap: { exists: () => boolean; val: () => unknown }) => void,
            ) => {
              cb({
                exists: () => true,
                val: () => ({
                  catalogEnabled: true,
                  exchangeRates: { bcv: 48, usdt: 56, updatedAt: '2026-11-22', source: 'manual' },
                  catalogPhotos: { 'madrid-home__player': 'https://example.com/rm.jpg' },
                  catalogKeywords: {},
                  inventory: [
                    {
                      id: 'sku-rm-m',
                      team: 'Real Madrid',
                      model: 'Real Madrid Home',
                      version: 'Player',
                      size: 'M',
                      stock: 3,
                      salePrice: 35,
                    },
                  ],
                  purchaseBatches: [],
                }),
              });
              return cb;
            },
            off: () => {},
          };
        },
      }),
    },
  };

  try {
    const deliveredStates: ReturnType<typeof createInitialState>[] = [];
    const unsubscribe = subscribePublicCatalog(
      (s) => {
        deliveredStates.push(s);
      },
      () => {},
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    unsubscribe();

    assert.equal(signInCalls, 1);
    assert.equal(setCalls, 0);
    assert.deepEqual(requestedPaths, [RTDB_PUBLIC_CATALOG_PATH]);
    assert.ok(fetchedUrls.length >= 1);
    assert.ok(fetchedUrls.every((u) => u.includes(RTDB_PUBLIC_CATALOG_PATH)));
    assert.ok(fetchedUrls.every((u) => u.includes('?auth=public-anon-token')));
    assert.ok(fetchedUrls.every((u) => !u.includes(RTDB_ERP_PATH)));
    assert.equal(deliveredStates.length, 1);
    const receivedState = deliveredStates[0];
    assert.equal(receivedState.inventory.length, 1);
    assert.equal(receivedState.inventory[0].cogs, 0);
    assert.equal(receivedState.sales.length, 0);
    assert.equal(receivedState.customers?.length ?? 0, 0);
    assert.equal(receivedState.receivables.length, 0);
    assert.equal(receivedState.cashOnHand, 0);
    assert.equal(receivedState.authorizedUsers, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('ensureSilentFirebaseAuth ejecuta signInAnonymously cuando currentUser es null y evita re-autenticar si ya existe sesión', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let signInCalls = 0;
  const authMock = {
    currentUser: null as { uid: string; isAnonymous: boolean } | null,
    signInAnonymously: async () => {
      signInCalls += 1;
      authMock.currentUser = { uid: 'anon-uid-1', isAnonymous: true };
      return { user: authMock.currentUser };
    },
  };

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => authMock,
      database: () => ({ ref: () => ({}) }),
    },
  };

  try {
    const firstOk = await ensureSilentFirebaseAuth();
    assert.equal(firstOk, true);
    assert.equal(signInCalls, 1);

    const secondOk = await ensureSilentFirebaseAuth();
    assert.equal(secondOk, true);
    assert.equal(signInCalls, 1);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('ensureSilentFirebaseAuth captura errores si Anonymous Auth no está habilitado sin bloquear la app', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let signInCalls = 0;

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: null,
        signInAnonymously: async () => {
          signInCalls += 1;
          throw new Error('auth/operation-not-allowed');
        },
      }),
      database: () => ({ ref: () => ({}) }),
    },
  };

  try {
    const ok = await ensureSilentFirebaseAuth();
    assert.equal(ok, false);
    assert.equal(signInCalls, 1);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('subscribeErpState y updateErpState autentican silenciosamente antes de acceder a x4sport/erpState', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;
  const sequence: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    sequence.push(`fetch:${String(input)}`);
    return {
      ok: false,
      json: async () => null,
    } as Response;
  }) as typeof fetch;

  const authMock = {
    currentUser: null as {
      uid: string;
      getIdToken: () => Promise<string>;
    } | null,
    signInAnonymously: async () => {
      sequence.push('auth:signInAnonymously');
      authMock.currentUser = {
        uid: 'anon-uid-2',
        getIdToken: async () => 'tok-anon-123',
      };
      return { user: authMock.currentUser };
    },
  };

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => authMock,
      database: () => ({
        ref: (path: string) => {
          sequence.push(`db:ref:${path}`);
          return {
            on: (
              _evt: 'value',
              cb: (snap: { exists: () => boolean; val: () => unknown }) => void,
            ) => {
              cb({
                exists: () => true,
                val: () => createInitialState(),
              });
              return cb;
            },
            off: () => {},
            update: async () => {
              sequence.push('db:update');
            },
          };
        },
      }),
    },
  };

  try {
    let resolvedState = false;
    const unsubscribe = subscribeErpState(
      () => {
        resolvedState = true;
      },
      () => {},
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    unsubscribe();

    assert.equal(resolvedState, true);
    assert.equal(sequence[0], 'auth:signInAnonymously');
    assert.ok(sequence.some((s) => s.includes('?auth=tok-anon-123')));
    assert.ok(
      sequence.indexOf('auth:signInAnonymously') <
        sequence.indexOf(`db:ref:${RTDB_ERP_PATH}`),
    );

    await updateErpState({ catalogEnabled: true });
    assert.equal(sequence[sequence.length - 1], 'db:update');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('writeGeneralConfig y writePublicCatalogSnapshot ejecutan ensureSilentFirebaseAuth antes de escribir en db.ref', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const sequence: string[] = [];

  const authMock = {
    currentUser: null as { uid: string } | null,
    signInAnonymously: async () => {
      sequence.push('auth:signInAnonymously');
      authMock.currentUser = { uid: 'anon-uid-writes' };
      return { user: authMock.currentUser };
    },
  };

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => authMock,
      database: () => ({
        ref: (path: string) => {
          sequence.push(`db:ref:${path}`);
          return {
            set: async () => {
              sequence.push(`db:set:${path}`);
            },
          };
        },
      }),
    },
  };

  try {
    await writeGeneralConfig(DEFAULT_GENERAL_CONFIG);
    assert.equal(sequence[0], 'auth:signInAnonymously');
    assert.equal(sequence[1], `db:ref:${RTDB_CONFIG_PATH}`);
    assert.equal(sequence[2], `db:set:${RTDB_CONFIG_PATH}`);

    authMock.currentUser = null;
    await writePublicCatalogSnapshot(createInitialState());
    assert.equal(sequence[3], 'auth:signInAnonymously');
    assert.equal(sequence[4], `db:ref:${RTDB_PUBLIC_CATALOG_PATH}`);
    assert.equal(sequence[5], `db:set:${RTDB_PUBLIC_CATALOG_PATH}`);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('subscribeErpState reporta inmediatamente el error de dominio no autorizado si signInAnonymously falla y REST devuelve 401/403', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () =>
    ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Permission denied' }),
    }) as Response) as typeof fetch;

  (globalThis as { window?: unknown }).window = {
    location: { hostname: 'ais-dev-example.run.app' },
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: null,
        signInAnonymously: async () => {
          const err = new Error('Domain not authorized') as Error & { code: string };
          err.code = 'auth/unauthorized-domain';
          throw err;
        },
      }),
      database: () => ({
        ref: () => ({
          on: () => () => {},
          off: () => {},
        }),
      }),
    },
  };

  try {
    const errors: string[] = [];
    const unsubscribe = subscribeErpState(
      () => {},
      (msg) => errors.push(msg),
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    unsubscribe();

    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes('ais-dev-example.run.app'));
    assert.ok(errors[0].includes('auth/unauthorized-domain'));
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('saveSingleCustomerProfileToFirebase actualiza únicamente el nodo del cliente sin sobrescribir colecciones ni erpState global', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let rootSetCalls = 0;
  let rootUpdateCalls = 0;
  const updatedCalls: Array<{ path: string; payload: Record<string, unknown> }> = [];

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: (path: string) => ({
          once: async () => ({
            exists: () => true,
            val: () => [
              {
                id: 'cust-001',
                name: 'Pedro Pérez',
                phone: '0414-1112233',
                createdAt: '2026-11-01T10:00:00.000Z',
                updatedAt: '2026-11-01T10:00:00.000Z',
              },
              {
                id: 'cust-002',
                name: 'María Gómez',
                phone: '0412-4445566',
                createdAt: '2026-11-02T10:00:00.000Z',
                updatedAt: '2026-11-02T10:00:00.000Z',
              },
            ],
          }),
          set: async () => {
            rootSetCalls += 1;
          },
          update: async (payload: Record<string, unknown>) => {
            if (path === RTDB_ERP_PATH || path === RTDB_CUSTOMERS_PATH) {
              rootUpdateCalls += 1;
            }
            updatedCalls.push({ path, payload });
          },
        }),
      }),
    },
  };

  try {
    const outcome = await saveSingleCustomerProfileToFirebase({
      id: 'cust-002',
      name: 'María Gómez (VIP)',
      phone: '0412-4445566',
      city: 'Guacara, Carabobo',
      notes: 'Cliente frecuente talla M',
      createdAt: '2026-11-02T10:00:00.000Z',
      updatedAt: '2026-12-03T12:00:00.000Z',
      profileEditedAt: '2026-12-03T12:00:00.000Z',
    });

    assert.equal(rootSetCalls, 0);
    assert.equal(rootUpdateCalls, 0);
    assert.equal(outcome.targetKey, '1');
    assert.equal(outcome.targetPath, `${RTDB_CUSTOMERS_PATH}/1`);
    assert.equal(updatedCalls.length, 1);
    assert.equal(updatedCalls[0].path, `${RTDB_CUSTOMERS_PATH}/1`);
    assert.equal(updatedCalls[0].payload.name, 'María Gómez (VIP)');
    assert.equal(updatedCalls[0].payload.city, 'Guacara, Carabobo');
    assert.equal(updatedCalls[0].payload.notes, 'Cliente frecuente talla M');
    assert.equal(updatedCalls[0].payload.social, null);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('commitImportBatchReceptionToFirebase ejecuta .transaction() atómica sobre estado vivo del servidor sin llamar .set()/.once()/.update() y preserva ventas/clientes/lotes cerrados concurrentes', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalls = 0;
  let onceCalls = 0;
  let updateCalls = 0;
  const transactionPaths: string[] = [];

  const base = createInitialState();
  const seedWithStock = {
    ...base,
    inventory: [
      {
        id: 'sku-existing-untouched',
        team: 'Real Madrid',
        model: 'Real Madrid Local 25/26',
        version: 'Fans' as const,
        size: 'M',
        stock: 5,
        cogs: 10,
        salePrice: 30,
        fifoBatches: [
          {
            batchId: 'old-closed-batch',
            batchName: 'Lote Cerrado #0',
            entryDate: '2026-10-01',
            initialQuantity: 5,
            remainingQuantity: 5,
            unitCost: 10,
          },
        ],
      },
    ],
    purchaseBatches: [
      {
        id: 'closed-batch-0',
        status: 'RECIBIDO EN BODEGA' as const,
        fundingSource: 'cashOnHand' as const,
        entryDate: '2026-10-01',
        receivedDate: '2026-10-05',
        referenceName: 'Lote Cerrado #0',
        shippingType: 'Aéreo' as const,
        orderedTotalUnits: 5,
        totalUnits: 5,
        totalFactoryCost: 40,
        estimatedFreightCost: 10,
        totalFreightCost: 10,
        freightPerUnit: 2,
        totalLandedCost: 50,
        createdAt: '2026-10-01T00:00:00.000Z',
        items: [],
      },
    ],
  };

  const orderRes = createImportOrder(seedWithStock, {
    entryDate: '2026-11-28',
    referenceName: 'Lote En Tránsito #1',
    shippingType: 'Aéreo',
    totalFreightCost: 4,
    items: [
      {
        team: 'Barcelona',
        model: 'Barcelona Local 25/26 - Yamal',
        version: 'Player',
        size: 'M',
        quantity: 2,
        factoryUnitCost: 8,
        salePrice: 35,
      },
    ],
  });
  assert.equal(orderRes.ok, true);
  const staleLocalSnapshot = orderRes.state;
  const transitBatchId = orderRes.createdBatch!.id;

  // Simula operaciones concurrentes de otro socio ocurridas en RTDB después del snapshot local
  const authoritativeRemote = {
    ...staleLocalSnapshot,
    cashOnHand: staleLocalSnapshot.cashOnHand + 35,
    funds: {
      ...staleLocalSnapshot.funds,
      replacement: staleLocalSnapshot.funds.replacement + 10,
    },
    sales: [
      {
        id: 'sale-concurrent-0999',
        receiptNumber: '#0999',
        date: '2026-12-02',
        createdAt: '2026-12-02T11:30:00.000Z',
        customerName: 'Cliente Concurrente',
        seller: 'Josué' as const,
        paymentType: 'Contado' as const,
        paymentMethod: 'Efectivo ($)',
        items: [],
        subtotal: 35,
        discountPercent: 0,
        discountAmount: 0,
        total: 35,
        totalCogs: 10,
        commission: 1.4,
        netProfit: 23.6,
        operatingAndAdsAllocation: 2.36,
        growthReinvestmentAllocation: 17.0,
        dividendsAllocation: 4.24,
        paidAmount: 35,
        pendingAmount: 0,
      },
    ],
    customers: [
      {
        id: 'cust-concurrent-1',
        name: 'Cliente Concurrente',
        phone: '04140000000',
        createdAt: '2026-12-02T11:30:00.000Z',
        updatedAt: '2026-12-02T11:30:00.000Z',
      },
    ],
  };

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: (path: string) => ({
          once: async () => {
            onceCalls += 1;
            return { exists: () => true, val: () => authoritativeRemote };
          },
          set: async () => {
            setCalls += 1;
          },
          update: async () => {
            updateCalls += 1;
          },
          transaction: async (updater: (current: unknown) => unknown) => {
            transactionPaths.push(path);
            const nextVal = updater(authoritativeRemote);
            assert.notEqual(nextVal, undefined);
            return {
              committed: true,
              snapshot: {
                exists: () => true,
                val: () => nextVal,
              },
            };
          },
        }),
      }),
    },
  };

  try {
    const outcome = await commitImportBatchReceptionToFirebase({
      batchId: transitBatchId,
      fallbackState: staleLocalSnapshot,
      mutator: (current) => {
        const res = receiveImportBatch(current, {
          batchId: transitBatchId,
          receivedDate: '2026-12-02',
          actualFreightCost: 4, // igual al estimado -> caja/fondos concurrentes no deben alterarse
          receivedItems: [
            {
              itemIndex: 0,
              receivedQuantity: 2,
              team: 'Barcelona',
              model: 'Barcelona Local 25/26 - Pedri',
              version: 'Player',
              size: 'L',
              salePrice: 36,
            },
          ],
          addedItems: [
            {
              team: 'Selecciones',
              model: 'Venezuela Vinotinto 2026',
              version: 'Fans',
              size: 'M',
              receivedQuantity: 1,
              salePrice: 28,
            },
          ],
        });
        if (!res.ok) return res;
        return {
          ...res,
          state: {
            ...res.state,
            sensitiveAuditLogs: [
              {
                id: 'audit-rec-1',
                timestamp: '2026-12-02T12:00:00.000Z',
                actionType: 'AJUSTE_INVENTARIO',
                actorName: 'Jesús César',
                actorRole: 'admin',
                summary: 'Ajuste en recepción de lote en tránsito',
                details: 'Sustitución y adición en recepción',
                amountUsd: 30,
              },
              ...(res.state.sensitiveAuditLogs ?? []),
            ],
          },
        };
      },
    });

    assert.equal(outcome.ok, true);
    assert.equal(outcome.source, 'firebase');
    assert.deepEqual(outcome.updatedPaths, [RTDB_ERP_PATH]);
    assert.equal(setCalls, 0);
    assert.equal(onceCalls, 0);
    assert.equal(updateCalls, 0);
    assert.deepEqual(transactionPaths, [RTDB_ERP_PATH]);

    // Debe haber evaluado sobre authoritativeRemote preservando venta, cliente, caja y lote cerrado
    assert.equal(outcome.state?.cashOnHand, authoritativeRemote.cashOnHand);
    assert.equal(
      outcome.state?.funds.replacement,
      authoritativeRemote.funds.replacement,
    );
    assert.equal(outcome.state?.sales.length, 1);
    assert.equal(outcome.state?.sales[0]?.id, 'sale-concurrent-0999');
    assert.equal(outcome.state?.customers?.length, 1);
    assert.equal(outcome.state?.customers?.[0]?.id, 'cust-concurrent-1');
    assert.ok(
      outcome.state?.purchaseBatches.some((b) => b.id === 'closed-batch-0'),
    );

    const receivedBatch = outcome.state?.purchaseBatches.find(
      (b) => b.id === transitBatchId,
    );
    assert.equal(receivedBatch?.status, 'RECIBIDO EN BODEGA');
    assert.equal(receivedBatch?.totalUnits, 3);

    // Inventario conserva SKU previo + ingresa los 2 SKUs recibidos/agregados
    assert.equal(outcome.state?.inventory.length, 3);
    assert.ok(
      outcome.state?.inventory.some((s) => s.id === 'sku-existing-untouched'),
    );
    assert.ok(
      outcome.state?.inventory.some(
        (s) => s.model === 'Barcelona Local 25/26 - Pedri' && s.size === 'L' && s.stock === 2,
      ),
    );
    assert.ok(
      outcome.state?.inventory.some(
        (s) => s.model === 'Venezuela Vinotinto 2026' && s.size === 'M' && s.stock === 1,
      ),
    );
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('commitImportBatchReceptionToFirebase rechaza atómicamente si el lote ya fue recibido en el servidor por otro socio', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let mutatorCalled = false;

  const base = createInitialState();
  const orderRes = createImportOrder(base, {
    entryDate: '2026-11-28',
    referenceName: 'Lote En Tránsito #2',
    shippingType: 'Aéreo',
    totalFreightCost: 4,
    items: [
      {
        team: 'Barcelona',
        model: 'Barcelona Local 25/26',
        version: 'Player',
        size: 'M',
        quantity: 1,
        factoryUnitCost: 8,
        salePrice: 35,
      },
    ],
  });
  assert.equal(orderRes.ok, true);
  const staleLocal = orderRes.state;
  const transitBatchId = orderRes.createdBatch!.id;
  const alreadyReceivedRes = receiveImportBatch(staleLocal, {
    batchId: transitBatchId,
    receivedDate: '2026-12-01',
    actualFreightCost: 4,
    receivedItems: [{ itemIndex: 0, receivedQuantity: 1 }],
  });
  assert.equal(alreadyReceivedRes.ok, true);
  const authoritativeRemote = alreadyReceivedRes.state;

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: () => ({
          transaction: async (updater: (current: unknown) => unknown) => {
            const nextVal = updater(authoritativeRemote);
            assert.equal(nextVal, undefined);
            return {
              committed: false,
              snapshot: { exists: () => true, val: () => authoritativeRemote },
            };
          },
        }),
      }),
    },
  };

  try {
    const outcome = await commitImportBatchReceptionToFirebase({
      batchId: transitBatchId,
      fallbackState: staleLocal,
      mutator: (current) => {
        mutatorCalled = true;
        return receiveImportBatch(current, {
          batchId: transitBatchId,
          receivedDate: '2026-12-02',
          actualFreightCost: 4,
          receivedItems: [{ itemIndex: 0, receivedQuantity: 1 }],
        });
      },
    });

    assert.equal(outcome.ok, false);
    assert.equal(outcome.source, 'rejected');
    assert.match(outcome.error ?? '', /ya fue recibido/i);
    assert.equal(mutatorCalled, false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('saveSingleAuthorizedUserToFirebase actualiza o crea únicamente el nodo del usuario sin tocar configuracion/general ni sobrescribir otros usuarios/admins', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalls = 0;
  let touchedConfigPath = false;
  let touchedErpRoot = false;
  const updatedCalls: Array<{ path: string; payload: Record<string, unknown> }> = [];

  const remoteUsers = [
    {
      id: 'user-jesus-admin',
      email: MAIN_ADMIN_EMAIL,
      name: 'Jesús César',
      role: 'admin',
      firstLoginPending: false,
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'user-josue-partner',
      email: 'josue.socio@x4sport.app',
      name: 'Josué Gómez',
      role: 'partner',
      passwordHash: 'hash-anterior',
      firstLoginPending: false,
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ];

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: (path: string) => ({
          once: async () => ({
            exists: () => true,
            val: () => remoteUsers,
          }),
          set: async () => {
            setCalls += 1;
          },
          update: async (payload: Record<string, unknown>) => {
            if (path === RTDB_CONFIG_PATH) touchedConfigPath = true;
            if (path === RTDB_ERP_PATH) touchedErpRoot = true;
            updatedCalls.push({ path, payload });
          },
        }),
      }),
    },
  };

  try {
    // 1. Edición puntual de correo + reactivación OTP de usuario existente (índice 1)
    const editOutcome = await saveSingleAuthorizedUserToFirebase(
      {
        id: 'user-josue-partner',
        email: 'josue.real@gmail.com',
        name: 'Josué Gómez',
        role: 'partner',
        firstLoginPending: true,
        createdAt: '2026-11-01T00:00:00.000Z',
      },
      { oldEmail: 'josue.socio@x4sport.app' },
    );

    assert.equal(editOutcome.targetKey, '1');
    assert.equal(editOutcome.targetPath, `${RTDB_AUTHORIZED_USERS_PATH}/1`);
    assert.equal(setCalls, 0);
    assert.equal(touchedConfigPath, false);
    assert.equal(touchedErpRoot, false);
    assert.equal(updatedCalls.length, 1);
    assert.equal(updatedCalls[0].path, `${RTDB_AUTHORIZED_USERS_PATH}/1`);
    assert.equal(updatedCalls[0].payload.email, 'josue.real@gmail.com');
    assert.equal(updatedCalls[0].payload.firstLoginPending, true);
    assert.equal(updatedCalls[0].payload.passwordHash, null);

    // 2. Creación de un nuevo usuario sin tocar la colección raíz ni los admins previos
    const createOutcome = await saveSingleAuthorizedUserToFirebase({
      id: 'user-carlos-123',
      email: 'carlos@x4sport.app',
      name: 'Carlos Mendoza',
      role: 'partner',
      firstLoginPending: true,
      createdAt: '2026-12-05T10:00:00.000Z',
    });

    assert.equal(createOutcome.targetKey, 'user-carlos-123');
    assert.equal(
      createOutcome.targetPath,
      `${RTDB_AUTHORIZED_USERS_PATH}/user-carlos-123`,
    );
    assert.equal(setCalls, 0);
    assert.equal(touchedConfigPath, false);
    assert.equal(touchedErpRoot, false);
    assert.equal(updatedCalls.length, 2);
    assert.equal(
      updatedCalls[1].path,
      `${RTDB_AUTHORIZED_USERS_PATH}/user-carlos-123`,
    );
    assert.equal(updatedCalls[1].payload.email, 'carlos@x4sport.app');
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('saveSingleAuthorizedUserToFirebase inicializa authorizedUsers preservando al Administrador Principal cuando RTDB está vacío', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalls = 0;
  let touchedConfigPath = false;
  const updatedCalls: Array<{ path: string; payload: Record<string, unknown> }> = [];

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: (path: string) => ({
          once: async () => ({
            exists: () => false,
            val: () => null,
          }),
          set: async () => {
            setCalls += 1;
          },
          update: async (payload: Record<string, unknown>) => {
            if (path === RTDB_CONFIG_PATH) touchedConfigPath = true;
            updatedCalls.push({ path, payload });
          },
        }),
      }),
    },
  };

  try {
    await saveSingleAuthorizedUserToFirebase({
      id: 'user-nuevo-1',
      email: 'nuevo.colaborador@gmail.com',
      name: 'Nuevo Colaborador',
      role: 'partner',
      firstLoginPending: true,
      createdAt: '2026-12-05T10:00:00.000Z',
    });

    assert.equal(setCalls, 0);
    assert.equal(touchedConfigPath, false);
    assert.equal(updatedCalls.length, 1);
    assert.equal(updatedCalls[0].path, RTDB_AUTHORIZED_USERS_PATH);

    const patchValues = Object.values(updatedCalls[0].payload) as Array<{
      email?: string;
    }>;
    assert.ok(
      patchValues.some((u) => u.email === MAIN_ADMIN_EMAIL),
      'Debe preservar al Administrador Principal en la inicialización',
    );
    assert.ok(
      patchValues.some((u) => u.email === 'nuevo.colaborador@gmail.com'),
      'Debe incluir al usuario recién creado',
    );
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('deleteSingleAuthorizedUserFromFirebase elimina únicamente el nodo objetivo y protege al Administrador Principal', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalls = 0;
  let touchedConfigPath = false;
  const updatedCalls: Array<{ path: string; payload: Record<string, unknown> }> = [];

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: (path: string) => ({
          once: async () => ({
            exists: () => true,
            val: () => ({
              'user-jesus-admin': {
                id: 'user-jesus-admin',
                email: MAIN_ADMIN_EMAIL,
                name: 'Jesús César',
                role: 'admin',
              },
              'user-temp-1': {
                id: 'user-temp-1',
                email: 'temporal@x4sport.app',
                name: 'Usuario Temporal',
                role: 'partner',
              },
            }),
          }),
          set: async () => {
            setCalls += 1;
          },
          update: async (payload: Record<string, unknown>) => {
            if (path === RTDB_CONFIG_PATH) touchedConfigPath = true;
            updatedCalls.push({ path, payload });
          },
        }),
      }),
    },
  };

  try {
    await assert.rejects(
      () =>
        deleteSingleAuthorizedUserFromFirebase({
          targetUser: {
            id: 'user-jesus-admin',
            email: MAIN_ADMIN_EMAIL,
            name: 'Jesús César',
            role: 'admin',
            firstLoginPending: false,
            createdAt: '2026-11-01T00:00:00.000Z',
          },
        }),
      /Administrador Principal/,
    );
    assert.equal(updatedCalls.length, 0);

    const outcome = await deleteSingleAuthorizedUserFromFirebase({
      targetUser: {
        id: 'user-temp-1',
        email: 'temporal@x4sport.app',
        name: 'Usuario Temporal',
        role: 'partner',
        firstLoginPending: true,
        createdAt: '2026-12-05T00:00:00.000Z',
      },
    });

    assert.equal(setCalls, 0);
    assert.equal(touchedConfigPath, false);
    assert.equal(outcome.deletedKey, 'user-temp-1');
    assert.equal(updatedCalls.length, 1);
    assert.equal(updatedCalls[0].path, RTDB_AUTHORIZED_USERS_PATH);
    assert.deepEqual(updatedCalls[0].payload, { 'user-temp-1': null });
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('commitLoanRepaymentToFirebase ejecuta .transaction() atómica sobre estado vivo del servidor sin llamar .set()/.once()/.update() y preserva datos concurrentes', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalls = 0;
  let onceCalls = 0;
  let updateCalls = 0;
  let touchedConfigPath = false;
  const transactionPaths: string[] = [];

  const staleLocalSnapshot = {
    ...createInitialState(),
    cashOnHand: 220,
    funds: {
      replacement: 70,
      commissions: 12,
      commissionsBySeller: { Jesús: 12, Josué: 0, Gabriel: 0 },
      operatingAndAds: 25,
      growthReinvestment: 80,
      dividendsByPartner: { Jesús: 20, Josué: 10, Gabriel: 3 },
      reinvestedFromDividendsTotal: 0,
    },
  };

  // Estado autoritativo en servidor con venta y fondos concurrentes actualizados por otro socio
  const authoritativeRemote = {
    ...staleLocalSnapshot,
    cashOnHand: 320,
    funds: {
      ...staleLocalSnapshot.funds,
      replacement: 90,
      growthReinvestment: 100,
    },
    sales: [
      {
        id: 'sale-concurrent-1',
        receiptNumber: '#1005',
        date: '2026-12-05',
        createdAt: '2026-12-05T10:00:00.000Z',
        customerName: 'Cliente Concurrente',
        seller: 'Gabriel' as const,
        paymentType: 'Contado' as const,
        paymentMethod: 'Efectivo ($)',
        items: [],
        subtotal: 30,
        discountPercent: 0,
        discountAmount: 0,
        total: 30,
        totalCogs: 10,
        commission: 1.2,
        netProfit: 18.8,
        operatingAndAdsAllocation: 1.88,
        growthReinvestmentAllocation: 13.54,
        dividendsAllocation: 3.38,
        paidAmount: 30,
        pendingAmount: 0,
      },
    ],
    operatingExpenses: [
      {
        id: 'exp-concurrent-1',
        date: '2026-12-05',
        createdAt: '2026-12-05T09:00:00.000Z',
        category: 'Publicidad / Ads',
        description: 'Campaña IG',
        amount: 15,
        paymentMethod: 'Binance USDT',
        recordedBy: 'Josué Ojeda',
      },
    ],
  };

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: (path: string) => ({
          once: async () => {
            onceCalls += 1;
            return { exists: () => true, val: () => authoritativeRemote };
          },
          set: async () => {
            setCalls += 1;
          },
          update: async () => {
            if (path === RTDB_CONFIG_PATH) touchedConfigPath = true;
            updateCalls += 1;
          },
          transaction: async (updater: (current: unknown) => unknown) => {
            if (path === RTDB_CONFIG_PATH) touchedConfigPath = true;
            transactionPaths.push(path);
            const nextVal = updater(authoritativeRemote);
            assert.notEqual(nextVal, undefined);
            return {
              committed: true,
              snapshot: {
                exists: () => true,
                val: () => nextVal,
              },
            };
          },
        }),
      }),
    },
  };

  try {
    const outcome = await commitLoanRepaymentToFirebase({
      fallbackState: staleLocalSnapshot,
      actorName: 'Jesús César',
      actorRole: 'admin',
      input: {
        concept: 'Devolución capital inventario Q4',
        modality: 'Pago total',
        amount: 100, // En authoritativeRemote debe tomar $90 de Reposición + $10 de Reinversión
        source: 'combined',
        paymentMethod: 'Binance USDT',
        note: 'Pago completo sin intereses',
        clientOperationId: 'op-loan-firebase-1',
      },
    });

    assert.equal(outcome.ok, true);
    assert.equal(outcome.source, 'firebase');
    assert.deepEqual(outcome.updatedPaths, [RTDB_ERP_PATH]);
    assert.equal(setCalls, 0);
    assert.equal(onceCalls, 0);
    assert.equal(updateCalls, 0);
    assert.equal(touchedConfigPath, false);
    assert.deepEqual(transactionPaths, [RTDB_ERP_PATH]);

    // Verifica que dedujo sobre el estado vivo del servidor ($320 -> $220; $90 -> $0; $100 -> $90)
    assert.equal(outcome.state?.cashOnHand, 220);
    assert.equal(outcome.state?.funds.replacement, 0);
    assert.equal(outcome.state?.funds.growthReinvestment, 90);
    assert.equal(outcome.createdRepayment?.montoReposicion, 90);
    assert.equal(outcome.createdRepayment?.montoReinversion, 10);

    // Verifica que NO altera gastos, 10%, dividendos, ventas ni gastos concurrentes
    assert.equal(outcome.state?.funds.operatingAndAds, 25);
    assert.deepEqual(outcome.state?.funds.dividendsByPartner, {
      Jesús: 20,
      Josué: 10,
      Gabriel: 3,
    });
    assert.equal(outcome.state?.sales.length, 1);
    assert.equal(outcome.state?.sales[0]?.id, 'sale-concurrent-1');
    assert.equal(outcome.state?.operatingExpenses.length, 1);
    assert.equal(outcome.state?.operatingExpenses[0]?.id, 'exp-concurrent-1');
    assert.equal(
      outcome.state?.sensitiveAuditLogs?.[0]?.actionType,
      'DEVOLUCION_PRESTAMO_CAPITAL',
    );
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('commitLoanRepaymentToFirebase respeta idempotencia por clientOperationId y rechaza si fondos vivos del servidor son insuficientes', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  const base = {
    ...createInitialState(),
    cashOnHand: 200,
    funds: {
      replacement: 80,
      commissions: 0,
      commissionsBySeller: { Jesús: 0, Josué: 0, Gabriel: 0 },
      operatingAndAds: 10,
      growthReinvestment: 60,
      dividendsByPartner: { Jesús: 0, Josué: 0, Gabriel: 0 },
      reinvestedFromDividendsTotal: 0,
    },
    loanRepayments: [
      {
        id: 'loan-rep-existing',
        date: '2026-12-05',
        createdAt: '2026-12-05T08:00:00.000Z',
        concept: 'Abono previo',
        modality: 'Abono parcial' as const,
        amount: 40,
        source: 'combined' as const,
        montoReposicion: 40,
        montoReinversion: 0,
        paymentMethod: 'Binance USDT' as const,
        recordedBy: 'Jesús César',
        clientOperationId: 'op-loan-dup-1',
      },
    ],
  };

  let remoteServerState = base;

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: () => ({
          transaction: async (updater: (current: unknown) => unknown) => {
            const nextVal = updater(remoteServerState);
            if (nextVal === undefined) {
              return {
                committed: false,
                snapshot: { exists: () => true, val: () => remoteServerState },
              };
            }
            return {
              committed: true,
              snapshot: { exists: () => true, val: () => nextVal },
            };
          },
        }),
      }),
    },
  };

  try {
    // 1. Idempotencia: operación ya registrada en el servidor no vuelve a descontar
    const dupOutcome = await commitLoanRepaymentToFirebase({
      fallbackState: createInitialState(),
      actorName: 'Jesús César',
      actorRole: 'admin',
      input: {
        concept: 'Abono previo',
        modality: 'Abono parcial',
        amount: 40,
        source: 'combined',
        paymentMethod: 'Binance USDT',
        clientOperationId: 'op-loan-dup-1',
      },
    });

    assert.equal(dupOutcome.ok, true);
    assert.equal(dupOutcome.source, 'firebase');
    assert.deepEqual(dupOutcome.updatedPaths, []);
    assert.equal(dupOutcome.state?.cashOnHand, 200);
    assert.equal(dupOutcome.createdRepayment?.id, 'loan-rep-existing');

    // 2. Rechazo lógico cuando el servidor tiene fondos insuficientes
    remoteServerState = {
      ...base,
      cashOnHand: 30,
      funds: {
        ...base.funds,
        replacement: 10,
        growthReinvestment: 10,
      },
    };

    const rejectOutcome = await commitLoanRepaymentToFirebase({
      fallbackState: base,
      actorName: 'Jesús César',
      actorRole: 'admin',
      input: {
        concept: 'Excede saldo del servidor',
        modality: 'Pago total',
        amount: 100,
        source: 'combined',
        paymentMethod: 'Binance USDT',
        clientOperationId: 'op-loan-fail-1',
      },
    });

    assert.equal(rejectOutcome.ok, false);
    assert.equal(rejectOutcome.source, 'rejected');
    assert.ok(rejectOutcome.error && rejectOutcome.error.length > 0);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('commitCommissionWithdrawalToFirebase ejecuta .transaction() atómica sobre estado vivo del servidor sin llamar .set()/.once()/.update() y preserva datos concurrentes', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  let setCalls = 0;
  let onceCalls = 0;
  let updateCalls = 0;
  let touchedConfigPath = false;
  const transactionPaths: string[] = [];

  const staleLocalSnapshot = {
    ...createInitialState(),
    cashOnHand: 200,
    funds: {
      replacement: 90,
      commissions: 10,
      commissionsBySeller: { Jesús: 10, Josué: 0, Gabriel: 0 },
      operatingAndAds: 20,
      growthReinvestment: 60,
      dividendsByPartner: { Jesús: 10, Josué: 6, Gabriel: 4 },
      reinvestedFromDividendsTotal: 0,
    },
  };

  // Estado autoritativo en servidor con comisiones y ventas concurrentes de otro socio
  const authoritativeRemote = {
    ...staleLocalSnapshot,
    cashOnHand: 250,
    funds: {
      ...staleLocalSnapshot.funds,
      commissions: 34,
      commissionsBySeller: { Jesús: 24, Josué: 6, Gabriel: 4 },
    },
    sales: [
      {
        id: 'sale-concurrent-com-1',
        receiptNumber: '#1008',
        date: '2026-12-09',
        createdAt: '2026-12-09T10:00:00.000Z',
        customerName: 'Cliente Concurrente',
        seller: 'Jesús' as const,
        paymentType: 'Contado' as const,
        paymentMethod: 'Efectivo ($)',
        items: [],
        subtotal: 50,
        discountPercent: 0,
        discountAmount: 0,
        total: 50,
        totalCogs: 20,
        commission: 2,
        netProfit: 28,
        operatingAndAdsAllocation: 2.8,
        growthReinvestmentAllocation: 20.16,
        dividendsAllocation: 5.04,
        paidAmount: 50,
        pendingAmount: 0,
      },
    ],
  };

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: (path: string) => ({
          once: async () => {
            onceCalls += 1;
            return { exists: () => true, val: () => authoritativeRemote };
          },
          set: async () => {
            setCalls += 1;
          },
          update: async () => {
            if (path === RTDB_CONFIG_PATH) touchedConfigPath = true;
            updateCalls += 1;
          },
          transaction: async (updater: (current: unknown) => unknown) => {
            if (path === RTDB_CONFIG_PATH) touchedConfigPath = true;
            transactionPaths.push(path);
            const nextVal = updater(authoritativeRemote);
            assert.notEqual(nextVal, undefined);
            return {
              committed: true,
              snapshot: {
                exists: () => true,
                val: () => nextVal,
              },
            };
          },
        }),
      }),
    },
  };

  try {
    const outcome = await commitCommissionWithdrawalToFirebase({
      fallbackState: staleLocalSnapshot,
      actorName: 'Jesús César',
      actorRole: 'admin',
      input: {
        seller: 'Jesús',
        amount: 15,
        paymentMethod: 'Binance USDT',
        note: 'Liquidación parcial quincenal',
        clientOperationId: 'op-com-firebase-1',
      },
    });

    assert.equal(outcome.ok, true);
    assert.equal(outcome.source, 'firebase');
    assert.deepEqual(outcome.updatedPaths, [RTDB_ERP_PATH]);
    assert.equal(setCalls, 0);
    assert.equal(onceCalls, 0);
    assert.equal(updateCalls, 0);
    assert.equal(touchedConfigPath, false);
    assert.deepEqual(transactionPaths, [RTDB_ERP_PATH]);

    // Dedujo sobre el estado vivo del servidor ($250 -> $235; Jesús $24 -> $9; Capa 2 $34 -> $19)
    assert.equal(outcome.state?.cashOnHand, 235);
    assert.equal(outcome.state?.funds.commissionsBySeller.Jesús, 9);
    assert.equal(outcome.state?.funds.commissions, 19);
    assert.equal(outcome.createdWithdrawal?.previousBalance, 24);
    assert.equal(outcome.createdWithdrawal?.remainingBalance, 9);

    // Mantiene intactos Capa 1, Capa 3, Capa 4a, Capa 4b y ventas concurrentes
    assert.equal(outcome.state?.funds.replacement, 90);
    assert.equal(outcome.state?.funds.operatingAndAds, 20);
    assert.equal(outcome.state?.funds.growthReinvestment, 60);
    assert.deepEqual(outcome.state?.funds.dividendsByPartner, {
      Jesús: 10,
      Josué: 6,
      Gabriel: 4,
    });
    assert.equal(outcome.state?.sales.length, 1);
    assert.equal(outcome.state?.sales[0]?.id, 'sale-concurrent-com-1');
    assert.match(
      outcome.state?.sensitiveAuditLogs?.[0]?.summary ?? '',
      /Retiro Comisión 4%/i,
    );
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('commitCommissionWithdrawalToFirebase respeta idempotencia por clientOperationId y rechaza si comisión o caja viva del servidor son insuficientes', async () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  const base = {
    ...createInitialState(),
    cashOnHand: 180,
    funds: {
      replacement: 80,
      commissions: 20,
      commissionsBySeller: { Jesús: 20, Josué: 0, Gabriel: 0 },
      operatingAndAds: 20,
      growthReinvestment: 40,
      dividendsByPartner: { Jesús: 10, Josué: 5, Gabriel: 5 },
      reinvestedFromDividendsTotal: 0,
    },
    commissionWithdrawals: [
      {
        id: 'com-existing-1',
        seller: 'Jesús' as const,
        amount: 10,
        previousBalance: 30,
        remainingBalance: 20,
        paymentMethod: 'Efectivo ($)' as const,
        createdAt: '2026-12-08T10:00:00.000Z',
        clientOperationId: 'op-com-dup-1',
      },
    ],
  };

  let remoteServerState = base;

  (globalThis as { window?: unknown }).window = {
    firebase: {
      apps: [{}],
      initializeApp: () => ({}),
      app: () => ({}),
      auth: () => ({
        currentUser: { uid: 'uid-admin', isAnonymous: false },
      }),
      database: () => ({
        ref: () => ({
          transaction: async (updater: (current: unknown) => unknown) => {
            const nextVal = updater(remoteServerState);
            if (nextVal === undefined) {
              return {
                committed: false,
                snapshot: { exists: () => true, val: () => remoteServerState },
              };
            }
            return {
              committed: true,
              snapshot: { exists: () => true, val: () => nextVal },
            };
          },
        }),
      }),
    },
  };

  try {
    // 1. Idempotencia: operación ya registrada no vuelve a descontar
    const dupOutcome = await commitCommissionWithdrawalToFirebase({
      fallbackState: createInitialState(),
      actorName: 'Jesús César',
      actorRole: 'admin',
      input: {
        seller: 'Jesús',
        amount: 10,
        paymentMethod: 'Efectivo ($)',
        clientOperationId: 'op-com-dup-1',
      },
    });

    assert.equal(dupOutcome.ok, true);
    assert.equal(dupOutcome.source, 'firebase');
    assert.deepEqual(dupOutcome.updatedPaths, []);
    assert.equal(dupOutcome.state?.cashOnHand, 180);
    assert.equal(dupOutcome.createdWithdrawal?.id, 'com-existing-1');

    // 2. Rechazo lógico cuando el servidor tiene saldo insuficiente en Capa 2
    remoteServerState = {
      ...base,
      funds: {
        ...base.funds,
        commissions: 5,
        commissionsBySeller: { Jesús: 5, Josué: 0, Gabriel: 0 },
      },
    };

    const rejectOutcome = await commitCommissionWithdrawalToFirebase({
      fallbackState: base,
      actorName: 'Jesús César',
      actorRole: 'admin',
      input: {
        seller: 'Jesús',
        amount: 15,
        paymentMethod: 'Binance USDT',
        clientOperationId: 'op-com-fail-1',
      },
    });

    assert.equal(rejectOutcome.ok, false);
    assert.equal(rejectOutcome.source, 'rejected');
    assert.match(rejectOutcome.error ?? '', /supera las comisiones disponibles/i);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});





