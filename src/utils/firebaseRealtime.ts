import {
  createDemoSeedState,
  createEmptyCleanState,
  createInitialState,
} from '../data/initialState';
import type {
  AppState,
  AuthorizedUserRecord,
  CustomerProfile,
  ExchangeRates,
  GeneralConfig,
  InventoryItem,
  JerseySize,
  JerseyVersion,
  LoanRepaymentRecord,
  PurchaseBatchItemRecord,
  PurchaseBatchRecord,
  SaleRecord,
  ShippingType,
  TeamCategory,
} from '../types/erp';
import {
  getMergedAuthorizedUsers,
  isMainAdminEmail,
  MAIN_ADMIN_EMAIL,
} from './auth';
import {
  normalizeCustomerText,
  normalizePhoneDigits,
} from './customers';
import {
  type ActionResult,
  DEFAULT_GENERAL_CONFIG,
  formatUSD,
  isAccidentalDemoCatalogOnly,
  migrateLegacyStateToCurrent,
  normalizeAppState,
  normalizeGeneralConfig,
  recoverStartupErpState,
  registerLoanRepayment,
  type RegisterLoanRepaymentInput,
  sanitizeForFirebase,
  toArray,
} from './finance';
import {
  appendSensitiveAuditLog,
  createSensitiveAuditEntry,
} from './sensitiveAuditLog';

// Configuración de Firebase
export const firebaseConfig = {
  apiKey: 'AIzaSyAADvIq-w-2z9UGl3QEBMgQDOxCOI4VI9Q',
  authDomain: 'x4sport-sistem-maestro.firebaseapp.com',
  databaseURL: 'https://x4sport-sistem-maestro-default-rtdb.firebaseio.com',
  projectId: 'x4sport-sistem-maestro',
  storageBucket: 'x4sport-sistem-maestro.firebasestorage.app',
  messagingSenderId: '821669414352',
  appId: '1:821669414352:web:9f6205b3c60a23316565d5',
  measurementId: 'G-QZF6FCRGX8',
} as const;

export const RTDB_ERP_PATH = 'x4sport/erpState';
export const RTDB_AUTHORIZED_USERS_PATH = `${RTDB_ERP_PATH}/authorizedUsers`;
export const RTDB_CUSTOMERS_PATH = `${RTDB_ERP_PATH}/customers`;
export const RTDB_LOAN_REPAYMENTS_PATH = `${RTDB_ERP_PATH}/loanRepayments`;
export const RTDB_PUBLIC_CATALOG_PATH = 'x4sport/publicCatalog';
export const RTDB_CONFIG_PATH = 'configuracion/general';
export const LOCAL_BACKUP_KEY = 'x4sport_erp_backup_v2';
export const LOCAL_PUBLIC_CATALOG_BACKUP_KEY = 'x4sport_public_catalog_v1';
export const LOCAL_CONFIG_BACKUP_KEY = 'x4sport_general_config_v1';

export interface PublicCatalogInventoryItem {
  id: string;
  team: TeamCategory;
  model: string;
  version: JerseyVersion;
  size: JerseySize;
  stock: number;
  salePrice: number;
  imageUrl?: string;
}

export interface PublicCatalogBatchItem {
  skuId?: string;
  team: TeamCategory;
  model: string;
  version: JerseyVersion;
  size: JerseySize;
  orderedQuantity: number;
  quantity: number;
  salePrice?: number;
  imageUrl?: string;
}

export interface PublicCatalogBatch {
  id: string;
  status: 'EN TRÁNSITO';
  entryDate: string;
  estimatedArrivalDate?: string;
  shippingType: ShippingType;
  referenceName: string;
  orderedTotalUnits: number;
  totalUnits: number;
  items: PublicCatalogBatchItem[];
}

export interface PublicCatalogSnapshot {
  catalogEnabled: boolean;
  exchangeRates: ExchangeRates;
  catalogPhotos: Record<string, string>;
  catalogKeywords: Record<string, string>;
  inventory: PublicCatalogInventoryItem[];
  purchaseBatches: PublicCatalogBatch[];
}

interface FirebaseDataSnapshot {
  exists: () => boolean;
  val: () => unknown;
}

interface FirebaseDatabaseRef {
  on: (
    eventType: 'value',
    callback: (snapshot: FirebaseDataSnapshot) => void,
    cancelCallback?: (error: Error) => void,
  ) => (snapshot: FirebaseDataSnapshot) => void;
  off: (
    eventType: 'value',
    callback?: (snapshot: FirebaseDataSnapshot) => void,
  ) => void;
  once?: (eventType: 'value') => Promise<FirebaseDataSnapshot>;
  set: (value: unknown) => Promise<void>;
  update: (values: Record<string, unknown>) => Promise<void>;
  child: (path: string) => FirebaseDatabaseRef;
  transaction: (
    transactionUpdate: (currentData: unknown) => unknown,
  ) => Promise<{ committed: boolean; snapshot: FirebaseDataSnapshot }>;
}

interface FirebaseAuthCompat {
  currentUser?: {
    uid?: string;
    isAnonymous?: boolean;
    getIdToken?: () => Promise<string>;
  } | null;
  signInAnonymously?: () => Promise<{ user?: { uid?: string } | null }>;
}

interface FirebaseCompatGlobal {
  apps: unknown[];
  initializeApp: (config: Record<string, string>) => unknown;
  app: () => unknown;
  auth?: () => FirebaseAuthCompat;
  database: () => {
    ref: (path: string) => FirebaseDatabaseRef;
  };
}

declare global {
  interface Window {
    firebase?: FirebaseCompatGlobal;
  }
}

/**
 * Lee en modo SOLO LECTURA cualquier respaldo previo en localStorage (sin borrar ni sobrescribir nada)
 * para migrar automáticamente estructuras anteriores de X4SPORT al formato actual.
 */
export function readLocalStorageRecoveryCandidates(): unknown[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  const candidates: unknown[] = [];
  try {
    const primaryRaw = window.localStorage.getItem(LOCAL_BACKUP_KEY);
    if (primaryRaw) {
      candidates.push(primaryRaw);
    }
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || k === LOCAL_BACKUP_KEY) continue;
      const lower = k.toLowerCase();
      if (
        lower.includes('x4sport') ||
        lower.includes('erp') ||
        lower.includes('inventory') ||
        lower.includes('inventario') ||
        lower.includes('ventas') ||
        lower.includes('finanzas')
      ) {
        const raw = window.localStorage.getItem(k);
        if (raw) candidates.push(raw);
      }
    }
  } catch {
    // Lectura segura ante restricciones del navegador
  }
  return candidates;
}

/**
 * Persiste en localStorage el estado real completo de la app.
 * Nunca guarda ítems genéricos de prueba no autorizados ni sobrescribe un inventario
 * real previo con un arreglo vacío transitorio antes de hidratar Firebase.
 */
export function saveLocalStateBackup(
  state: AppState,
  options?: { allowOverwriteEmpty?: boolean },
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (isAccidentalDemoCatalogOnly(state)) return;

  if (
    !options?.allowOverwriteEmpty &&
    (!state.inventory || state.inventory.length === 0) &&
    !state.userPurgedEmpty
  ) {
    try {
      const existingRaw = window.localStorage.getItem(LOCAL_BACKUP_KEY);
      if (existingRaw) {
        const existingMigrated = migrateLegacyStateToCurrent(existingRaw);
        if (
          existingMigrated &&
          existingMigrated.inventory.length > 0 &&
          !isAccidentalDemoCatalogOnly(existingMigrated)
        ) {
          return;
        }
      }
    } catch {
      // Continuar con guardado seguro
    }
  }

  try {
    window.localStorage.setItem(
      LOCAL_BACKUP_KEY,
      JSON.stringify(sanitizeForFirebase(state)),
    );
  } catch {
    // Ignorar errores de cuota llena
  }
}

/**
 * Conservada por compatibilidad de API: ya no destruye localStorage automáticamente
 * para respetar el blindaje anti-borrado de datos del usuario.
 */
export function purgeLegacyLocalStorage(): number {
  return 0;
}

function getFirebaseDatabase(): { ref: (path: string) => FirebaseDatabaseRef } {
  if (typeof window === 'undefined' || !window.firebase) {
    throw new Error(
      'El SDK de Firebase CDN no está disponible en este navegador.',
    );
  }

  const fb = window.firebase;
  if (!fb.apps || fb.apps.length === 0) {
    fb.initializeApp({ ...firebaseConfig });
  }
  return fb.database();
}

let pendingSilentAuthPromise: Promise<boolean> | null = null;
let lastSilentAuthError: string | null = null;

function extractFirebaseAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) {
      return code.trim();
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  const str = String(err ?? '').trim();
  return str || 'auth/unknown-error';
}

/**
 * Garantiza una sesión anónima silenciosa en Firebase Auth antes de operar sobre
 * x4sport/erpState cuando las reglas RTDB exigen `"auth != null"`.
 * Captura cualquier error sin bloquear la aplicación si Anonymous Auth aún no está habilitado.
 */
export async function ensureSilentFirebaseAuth(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.firebase) {
    return false;
  }

  const fb = window.firebase;
  try {
    if (!fb.apps || fb.apps.length === 0) {
      fb.initializeApp({ ...firebaseConfig });
    }
    if (typeof fb.auth !== 'function') {
      return false;
    }

    const authInstance = fb.auth();
    if (!authInstance) {
      return false;
    }
    if (authInstance.currentUser) {
      lastSilentAuthError = null;
      return true;
    }
    if (typeof authInstance.signInAnonymously !== 'function') {
      return false;
    }

    if (!pendingSilentAuthPromise) {
      pendingSilentAuthPromise = Promise.resolve(authInstance.signInAnonymously())
        .then((cred) => {
          const ok = Boolean(cred?.user ?? authInstance.currentUser);
          if (ok) {
            lastSilentAuthError = null;
          }
          return ok;
        })
        .catch((err: unknown) => {
          lastSilentAuthError = extractFirebaseAuthErrorCode(err);
          return false;
        })
        .finally(() => {
          pendingSilentAuthPromise = null;
        });
    }

    return await pendingSilentAuthPromise;
  } catch (err: unknown) {
    lastSilentAuthError = extractFirebaseAuthErrorCode(err);
    return false;
  }
}

/**
 * Hook onValue en tiempo real contra Firebase Realtime Database (x4sport/erpState)
 * con hidratación REST rápida inicial y recuperación/migración automática no destructiva.
 */
export function subscribeErpState(
  onState: (state: AppState) => void,
  onError: (message: string) => void,
): () => void {
  let active = true;
  let seededOnce = false;
  let syncedRecoveryOnce = false;
  let receivedRealtimeSnapshot = false;
  let deliveredInitial = false;
  let detachRealtimeListener: (() => void) | null = null;

  const deliverState = (raw: unknown, fromRealtime: boolean) => {
    if (!active) return;
    if (fromRealtime) {
      receivedRealtimeSnapshot = true;
    } else if (receivedRealtimeSnapshot) {
      return;
    }
    deliveredInitial = true;

    const normalized = normalizeAppState(raw);
    const { state: recovered, needsFirebaseSync } = recoverStartupErpState(
      normalized,
      readLocalStorageRecoveryCandidates(),
    );

    saveLocalStateBackup(recovered, { allowOverwriteEmpty: needsFirebaseSync });

    onState(recovered);

    if (fromRealtime && needsFirebaseSync && !syncedRecoveryOnce) {
      syncedRecoveryOnce = true;
      void writeErpState(recovered).catch(() => {
        // Reintentará en la próxima escritura si la red está momentáneamente offline
      });
    }
  };

  const safetyTimer = setTimeout(() => {
    if (!active || deliveredInitial) return;
    deliveredInitial = true;
    const { state: fallbackRecovered, needsFirebaseSync } = recoverStartupErpState(
      createInitialState(),
      readLocalStorageRecoveryCandidates(),
    );
    saveLocalStateBackup(fallbackRecovered, { allowOverwriteEmpty: needsFirebaseSync });
    onState(fallbackRecovered);
    onError(
      'Conexión lenta con Firebase Realtime Database; mostrando datos recuperados mientras sincroniza.',
    );
  }, 6000);

  void ensureSilentFirebaseAuth()
    .then(async () => {
      if (!active) return;

      // Hidratación inicial rápida vía REST (~200ms) con token de Firebase Auth si está disponible
      let restAuthQuery = '';
      try {
        const token = await window.firebase?.auth?.()?.currentUser?.getIdToken?.();
        if (token) {
          restAuthQuery = `?auth=${encodeURIComponent(token)}`;
        }
      } catch {
        // Continuar sin token REST si falla la lectura del token
      }

      const restUrl = `${firebaseConfig.databaseURL}/${RTDB_ERP_PATH}.json${restAuthQuery}`;
      void fetch(restUrl, { cache: 'no-store' })
        .then(async (resp) => {
          if (!active || receivedRealtimeSnapshot) return;
          if (resp.status === 401 || resp.status === 403) {
            clearTimeout(safetyTimer);
            const currentHost =
              typeof window !== 'undefined' ? window.location?.hostname : '';
            if (
              lastSilentAuthError &&
              lastSilentAuthError.toLowerCase().includes('unauthorized-domain')
            ) {
              onError(
                `El dominio actual${currentHost ? ` (${currentHost})` : ''} no está autorizado en Firebase Authentication (${lastSilentAuthError}). Agrégalo en Firebase Console > Authentication > Settings > Authorized domains.`,
              );
            } else if (lastSilentAuthError) {
              onError(
                `Acceso denegado en Firebase Realtime Database (HTTP ${resp.status}). Detalle de Firebase Auth: ${lastSilentAuthError}.`,
              );
            } else {
              onError(
                `Permiso denegado en Firebase Realtime Database (HTTP ${resp.status}). Verifica las reglas de seguridad o habilita Anonymous Auth en Firebase Authentication.`,
              );
            }
            return;
          }
          if (!resp.ok) return;
          const data: unknown = await resp.json();
          if (!active || receivedRealtimeSnapshot) return;
          if (data !== null && data !== undefined) {
            deliverState(data, false);
          }
        })
        .catch(() => {
          // Fallback manejado por listener onValue / timeout
        });

      try {
        const db = getFirebaseDatabase();
        const stateRef = db.ref(RTDB_ERP_PATH);

        const listener = stateRef.on(
          'value',
          (snapshot) => {
            if (!active) return;
            clearTimeout(safetyTimer);
            try {
              if (!snapshot.exists() || snapshot.val() === null) {
                if (!seededOnce) {
                  seededOnce = true;
                  const { state: initialRecovered } = recoverStartupErpState(
                    createInitialState(),
                    readLocalStorageRecoveryCandidates(),
                  );
                  const initialPayload = sanitizeForFirebase(initialRecovered);
                  void stateRef
                    .transaction((current) => {
                      try {
                        return current === null ? initialPayload : current;
                      } catch {
                        return undefined;
                      }
                    })
                    .catch((err: unknown) => {
                      if (!active) return;
                      onError(formatFirebaseError(err));
                    });
                }
                return;
              }

              deliverState(snapshot.val(), true);
            } catch (err) {
              if (!active) return;
              onError(formatFirebaseError(err));
            }
          },
          (error) => {
            if (!active) return;
            clearTimeout(safetyTimer);
            onError(formatFirebaseError(error));
          },
        );

        detachRealtimeListener = () => {
          stateRef.off('value', listener);
        };
      } catch (err) {
        clearTimeout(safetyTimer);
        onError(formatFirebaseError(err));
      }
    })
    .catch((err: unknown) => {
      if (!active) return;
      clearTimeout(safetyTimer);
      onError(formatFirebaseError(err));
    });

  return () => {
    active = false;
    clearTimeout(safetyTimer);
    if (detachRealtimeListener) {
      detachRealtimeListener();
    }
  };
}

/**
 * Escritura completa atómica vía set() en Firebase RTDB + respaldo directo en localStorage.
 */
export async function writeErpState(nextState: AppState): Promise<void> {
  saveLocalStateBackup(nextState, { allowOverwriteEmpty: true });
  await ensureSilentFirebaseAuth();
  const db = getFirebaseDatabase();
  const payload = sanitizeForFirebase(nextState);
  await db.ref(RTDB_ERP_PATH).set(payload);
}

export interface TransactErpStateOutcome {
  ok: boolean;
  error?: string;
  state?: AppState;
  createdBatch?: PurchaseBatchRecord;
  createdSale?: SaleRecord;
  source: 'firebase' | 'rejected' | 'unavailable';
}

/**
 * Ejecuta una transacción atómica sobre x4sport/erpState en Firebase RTDB
 * para evitar condiciones de carrera y duplicados en compras o recepciones.
 */
export async function transactErpState(
  mutator: (current: AppState) => ActionResult,
  fallbackState: AppState,
): Promise<TransactErpStateOutcome> {
  let db: { ref: (path: string) => FirebaseDatabaseRef };
  try {
    await ensureSilentFirebaseAuth();
    db = getFirebaseDatabase();
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatFirebaseError(err),
      source: 'unavailable',
    };
  }

  let rejectedError: string | undefined;
  let lastActionResult: ActionResult | null = null;

  try {
    const txResult = await db.ref(RTDB_ERP_PATH).transaction((currentRaw) => {
      rejectedError = undefined;
      lastActionResult = null;
      try {
        const baseState =
          currentRaw !== null && currentRaw !== undefined
            ? normalizeAppState(currentRaw)
            : fallbackState;
        const res = mutator(baseState);
        if (!res.ok) {
          rejectedError = res.error ?? 'Operación rechazada por validación.';
          return undefined;
        }
        lastActionResult = res;
        return sanitizeForFirebase(res.state);
      } catch (err: unknown) {
        rejectedError = formatFirebaseError(err);
        return undefined;
      }
    });

    if (rejectedError) {
      return {
        ok: false,
        error: rejectedError,
        source: 'rejected',
      };
    }

    if (txResult.committed && lastActionResult) {
      const committedRes = lastActionResult as ActionResult;
      const finalState =
        txResult.snapshot && txResult.snapshot.exists()
          ? normalizeAppState(txResult.snapshot.val())
          : committedRes.state;
      saveLocalStateBackup(finalState, { allowOverwriteEmpty: true });
      return {
        ok: true,
        state: finalState,
        createdBatch: committedRes.createdBatch,
        createdSale: committedRes.createdSale,
        source: 'firebase',
      };
    }

    return {
      ok: false,
      error: 'No se pudo confirmar la transacción en Firebase RTDB. Intenta de nuevo.',
      source: 'unavailable',
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatFirebaseError(err),
      source: 'unavailable',
    };
  }
}

/**
 * Actualización parcial atómica vía update() en Firebase RTDB.
 */
export async function updateErpState(
  partial: Partial<AppState>,
): Promise<void> {
  await ensureSilentFirebaseAuth();
  const db = getFirebaseDatabase();
  const payload = sanitizeForFirebase(partial) as Record<string, unknown>;
  await db.ref(RTDB_ERP_PATH).update(payload);
}

export async function writeExchangeRatesOnly(
  rates: ExchangeRates,
): Promise<void> {
  await updateErpState({ exchangeRates: rates });
}

function inspectRtdbCollectionKeys(
  rawCollection: unknown,
): {
  idToKey: Map<string, string>;
  nextNumericIndex: number;
  hasNonNumericKeys: boolean;
} {
  const idToKey = new Map<string, string>();
  let maxNumeric = -1;
  let hasNonNumericKeys = false;

  if (!rawCollection || typeof rawCollection !== 'object') {
    return { idToKey, nextNumericIndex: 0, hasNonNumericKeys };
  }

  const entries = Array.isArray(rawCollection)
    ? rawCollection.map((val, idx) => [String(idx), val] as const)
    : Object.entries(rawCollection as Record<string, unknown>);

  for (const [key, val] of entries) {
    if (/^\d+$/.test(key)) {
      maxNumeric = Math.max(maxNumeric, Number(key));
    } else {
      hasNonNumericKeys = true;
    }
    if (val && typeof val === 'object' && 'id' in val) {
      const id = (val as { id?: unknown }).id;
      if (typeof id === 'string' && id.trim()) {
        idToKey.set(id, key);
      }
    }
  }

  return {
    idToKey,
    nextNumericIndex: maxNumeric + 1,
    hasNonNumericKeys,
  };
}

export interface TargetedReceptionOutcome {
  ok: boolean;
  error?: string;
  state?: AppState;
  createdBatch?: PurchaseBatchRecord;
  updatedPaths?: string[];
  source: 'firebase' | 'rejected' | 'unavailable';
}

/**
 * Persiste la recepción de un lote en tránsito en Firebase RTDB mediante
 * actualizaciones puntuales multi-ruta (`update()`) sin llamar nunca `.set()`
 * sobre `x4sport/erpState` ni sobrescribir ventas, clientes, CxC o compras cerradas.
 */
export async function commitImportBatchReceptionToFirebase(params: {
  batchId: string;
  mutator: (current: AppState) => ActionResult;
  fallbackState: AppState;
}): Promise<TargetedReceptionOutcome> {
  let db: { ref: (path: string) => FirebaseDatabaseRef };
  try {
    await ensureSilentFirebaseAuth();
    db = getFirebaseDatabase();
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatFirebaseError(err),
      source: 'unavailable',
    };
  }

  try {
    const rootRef = db.ref(RTDB_ERP_PATH);
    let rawRemote: Record<string, unknown> | null = null;
    if (typeof rootRef.once === 'function') {
      const snap = await rootRef.once('value');
      if (snap.exists() && snap.val() && typeof snap.val() === 'object') {
        rawRemote = snap.val() as Record<string, unknown>;
      }
    }

    const baseState =
      rawRemote !== null ? normalizeAppState(rawRemote) : params.fallbackState;

    const res = params.mutator(baseState);
    if (!res.ok) {
      return {
        ok: false,
        error: res.error ?? 'Operación rechazada por validación.',
        source: 'rejected',
      };
    }

    const patch: Record<string, unknown> = {};

    // 1. Lote puntual bajo purchaseBatches/<key>
    const batchKeys = inspectRtdbCollectionKeys(rawRemote?.purchaseBatches);
    const matchedBatchKey = batchKeys.idToKey.get(params.batchId);
    if (matchedBatchKey !== undefined && res.createdBatch) {
      patch[`purchaseBatches/${matchedBatchKey}`] = sanitizeForFirebase(
        res.createdBatch,
      );
    } else if (rawRemote !== null && res.createdBatch) {
      const safeBatchKey = batchKeys.hasNonNumericKeys
        ? params.batchId.replace(/[.#$/[\]]/g, '_')
        : String(batchKeys.nextNumericIndex);
      patch[`purchaseBatches/${safeBatchKey}`] = sanitizeForFirebase(
        res.createdBatch,
      );
    } else {
      patch.purchaseBatches = sanitizeForFirebase(res.state.purchaseBatches);
    }

    // 2. Únicamente SKUs tocados o creados bajo inventory/<key>
    const baseInvById = new Map(baseState.inventory.map((it) => [it.id, it]));
    const touchedInventory = res.state.inventory.filter((nextItem) => {
      const prevItem = baseInvById.get(nextItem.id);
      if (!prevItem) return true;
      return (
        prevItem.stock !== nextItem.stock ||
        prevItem.cogs !== nextItem.cogs ||
        prevItem.salePrice !== nextItem.salePrice ||
        (prevItem.fifoBatches?.length ?? 0) !== (nextItem.fifoBatches?.length ?? 0)
      );
    });

    if (touchedInventory.length > 0) {
      if (rawRemote !== null) {
        const invKeys = inspectRtdbCollectionKeys(rawRemote.inventory);
        let nextInvIdx = invKeys.nextNumericIndex;
        for (const sku of touchedInventory) {
          const existingKey = invKeys.idToKey.get(sku.id);
          if (existingKey !== undefined) {
            patch[`inventory/${existingKey}`] = sanitizeForFirebase(sku);
          } else {
            const newKey = invKeys.hasNonNumericKeys
              ? sku.id.replace(/[.#$/[\]]/g, '_')
              : String(nextInvIdx++);
            patch[`inventory/${newKey}`] = sanitizeForFirebase(sku);
          }
        }
      } else {
        patch.inventory = sanitizeForFirebase(res.state.inventory);
      }
    }

    // 3. Únicamente nuevas entradas de historial plano en purchases/<key>
    const basePurchaseIds = new Set(baseState.purchases.map((p) => p.id));
    const addedPurchases = res.state.purchases.filter(
      (p) => !basePurchaseIds.has(p.id),
    );
    if (addedPurchases.length > 0) {
      if (rawRemote !== null) {
        const purKeys = inspectRtdbCollectionKeys(rawRemote.purchases);
        let nextPurIdx = purKeys.nextNumericIndex;
        for (const pur of addedPurchases) {
          const newKey = purKeys.hasNonNumericKeys
            ? pur.id.replace(/[.#$/[\]]/g, '_')
            : String(nextPurIdx++);
          patch[`purchases/${newKey}`] = sanitizeForFirebase(pur);
        }
      } else {
        patch.purchases = sanitizeForFirebase(res.state.purchases);
      }
    }

    // 4. Movimientos de auditoría
    patch.movements = sanitizeForFirebase(res.state.movements);

    // 5. Caja y fondos SOLO si hubo diferencia de flete real vs estimado
    const cashChanged = res.state.cashOnHand !== baseState.cashOnHand;
    const fundsChanged =
      JSON.stringify(res.state.funds) !== JSON.stringify(baseState.funds);
    if (cashChanged || fundsChanged) {
      patch.cashOnHand = res.state.cashOnHand;
      patch.funds = sanitizeForFirebase(res.state.funds);
    }

    // 6. Fotos de catálogo SOLO si cambió algún modelo
    const prevPhotos = baseState.catalogPhotos ?? {};
    const nextPhotos = res.state.catalogPhotos ?? {};
    for (const [photoKey, photoVal] of Object.entries(nextPhotos)) {
      if (prevPhotos[photoKey] !== photoVal) {
        const safePhotoKey = photoKey.replace(/[.#$/[\]]/g, '_');
        if (safePhotoKey) {
          patch[`catalogPhotos/${safePhotoKey}`] = photoVal;
        }
      }
    }

    // 7. Bitácora sensible SOLO si se agregó entrada en recepción
    const prevAuditLen = baseState.sensitiveAuditLogs?.length ?? 0;
    const nextAuditLen = res.state.sensitiveAuditLogs?.length ?? 0;
    if (
      res.state.sensitiveAuditLogs &&
      (nextAuditLen !== prevAuditLen ||
        res.state.sensitiveAuditLogs[0]?.id !== baseState.sensitiveAuditLogs?.[0]?.id)
    ) {
      patch.sensitiveAuditLogs = sanitizeForFirebase(res.state.sensitiveAuditLogs);
    }

    await rootRef.update(patch);
    saveLocalStateBackup(res.state, { allowOverwriteEmpty: true });

    return {
      ok: true,
      state: res.state,
      createdBatch: res.createdBatch,
      updatedPaths: Object.keys(patch),
      source: 'firebase',
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatFirebaseError(err),
      source: 'unavailable',
    };
  }
}

export interface TargetedLoanRepaymentOutcome {
  ok: boolean;
  error?: string;
  state?: AppState;
  createdRepayment?: LoanRepaymentRecord;
  updatedPaths?: string[];
  source: 'firebase' | 'rejected' | 'unavailable';
}

/**
 * Registra puntualmente una devolución de préstamo de capital en Firebase RTDB
 * mediante `.update()` multi-ruta sobre `x4sport/erpState` sin llamar `.set()`
 * y sin tocar ventas, clientes, inventario, lotes FIFO, gastos operativos,
 * Fondo Operativo 10%, dividendos, comisiones ni `configuracion/general`.
 */
export async function commitLoanRepaymentToFirebase(params: {
  input: RegisterLoanRepaymentInput;
  fallbackState: AppState;
  actorName?: string;
  actorRole?: 'admin' | 'partner' | 'system';
}): Promise<TargetedLoanRepaymentOutcome> {
  let db: { ref: (path: string) => FirebaseDatabaseRef };
  try {
    await ensureSilentFirebaseAuth();
    db = getFirebaseDatabase();
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatFirebaseError(err),
      source: 'unavailable',
    };
  }

  try {
    const rootRef = db.ref(RTDB_ERP_PATH);
    let rawRemote: Record<string, unknown> | null = null;
    if (typeof rootRef.once === 'function') {
      const snap = await rootRef.once('value');
      if (snap.exists() && snap.val() && typeof snap.val() === 'object') {
        rawRemote = snap.val() as Record<string, unknown>;
      }
    }

    const baseState =
      rawRemote !== null ? normalizeAppState(rawRemote) : params.fallbackState;

    const existingDuplicate = params.input.clientOperationId
      ? (baseState.loanRepayments ?? []).find(
          (item) => item.clientOperationId === params.input.clientOperationId,
        )
      : undefined;
    if (existingDuplicate) {
      return {
        ok: true,
        state: baseState,
        createdRepayment: existingDuplicate,
        updatedPaths: [],
        source: 'firebase',
      };
    }

    const res = registerLoanRepayment(baseState, {
      ...params.input,
      actorName: params.actorName ?? params.input.actorName,
    });
    if (!res.ok) {
      return {
        ok: false,
        error: res.error ?? 'Operación rechazada por validación.',
        source: 'rejected',
      };
    }

    const created = res.state.loanRepayments?.[0];
    if (!created) {
      return {
        ok: false,
        error: 'No se pudo generar el registro de devolución de préstamo.',
        source: 'rejected',
      };
    }

    const auditEntry = createSensitiveAuditEntry({
      actionType: 'DEVOLUCION_PRESTAMO_CAPITAL',
      actorName: params.actorName,
      actorRole: params.actorRole,
      summary: `Devolución Préstamo Capital (${created.modality}): ${created.concept}`,
      details: `Monto: ${formatUSD(created.amount)} · Vía: ${created.paymentMethod} · Reposición: -${formatUSD(created.montoReposicion)} · Reinversión: -${formatUSD(created.montoReinversion)} · Caja: ${formatUSD(baseState.cashOnHand)} -> ${formatUSD(res.state.cashOnHand)}${created.note ? ` · Nota: ${created.note}` : ''}`,
      amountUsd: created.amount,
    });
    const nextAuditLogs = appendSensitiveAuditLog(
      res.state.sensitiveAuditLogs,
      auditEntry,
    );
    const nextState: AppState = {
      ...res.state,
      sensitiveAuditLogs: nextAuditLogs,
    };

    const loanKeys = inspectRtdbCollectionKeys(rawRemote?.loanRepayments);
    const targetLoanKey =
      rawRemote !== null &&
      !loanKeys.hasNonNumericKeys &&
      loanKeys.nextNumericIndex > 0
        ? String(loanKeys.nextNumericIndex)
        : created.id.replace(/[.#$/[\]]/g, '_');

    const patch: Record<string, unknown> = {
      [`loanRepayments/${targetLoanKey}`]: sanitizeForFirebase(created),
      cashOnHand: nextState.cashOnHand,
      'funds/replacement': nextState.funds.replacement,
      'funds/growthReinvestment': nextState.funds.growthReinvestment,
      movements: sanitizeForFirebase(nextState.movements),
      sensitiveAuditLogs: sanitizeForFirebase(nextAuditLogs),
    };

    await rootRef.update(patch);
    saveLocalStateBackup(nextState, { allowOverwriteEmpty: true });

    return {
      ok: true,
      state: nextState,
      createdRepayment: created,
      updatedPaths: Object.keys(patch),
      source: 'firebase',
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: formatFirebaseError(err),
      source: 'unavailable',
    };
  }
}

function findCustomerTargetKeyInRemoteMap(
  rawCustomers: unknown,
  targetIds: Set<string>,
  targetNames: Set<string>,
  targetPhones: Set<string>,
): string | null {
  if (!rawCustomers || typeof rawCustomers !== 'object') return null;
  const entries = Array.isArray(rawCustomers)
    ? rawCustomers.map((val, idx) => [String(idx), val] as const)
    : Object.entries(rawCustomers as Record<string, unknown>);

  // Pass 1: exact ID match
  for (const [key, val] of entries) {
    if (!val || typeof val !== 'object') continue;
    const item = val as Partial<CustomerProfile>;
    if (item.id && targetIds.has(item.id)) {
      return key;
    }
  }

  // Pass 2: normalized name / legacy alias / phone match
  for (const [key, val] of entries) {
    if (!val || typeof val !== 'object') continue;
    const item = val as Partial<CustomerProfile>;
    const cNames = [
      item.name ?? '',
      item.alias ?? '',
      ...(Array.isArray(item.legacyAliases) ? item.legacyAliases : []),
    ]
      .map((v) => normalizeCustomerText(v))
      .filter(Boolean);
    if (cNames.some((n) => targetNames.has(n))) {
      return key;
    }

    const cPhones = [
      item.phone ?? '',
      ...(Array.isArray(item.legacyPhones) ? item.legacyPhones : []),
    ]
      .map((p) => normalizePhoneDigits(p))
      .filter((d) => d.length >= 7);
    if (cPhones.some((d) => targetPhones.has(d))) {
      return key;
    }
  }

  return null;
}

/**
 * Actualiza únicamente el nodo específico de un cliente bajo `x4sport/erpState/customers/<key>`
 * sin sobrescribir la colección completa ni el estado global en Firebase RTDB.
 */
export async function saveSingleCustomerProfileToFirebase(
  profile: CustomerProfile,
  options?: {
    matchProfileId?: string;
    matchNames?: string[];
    matchPhones?: string[];
  },
): Promise<{ targetKey: string; targetPath: string }> {
  await ensureSilentFirebaseAuth();
  const db = getFirebaseDatabase();
  const customersRef = db.ref(RTDB_CUSTOMERS_PATH);

  const targetIds = new Set<string>(
    [profile.id, options?.matchProfileId ?? ''].filter(Boolean),
  );
  const targetNames = new Set<string>(
    [
      profile.name,
      ...(profile.legacyAliases ?? []),
      ...(options?.matchNames ?? []),
    ]
      .map((n) => normalizeCustomerText(n))
      .filter(Boolean),
  );
  const targetPhones = new Set<string>(
    [
      profile.phone ?? '',
      ...(profile.legacyPhones ?? []),
      ...(options?.matchPhones ?? []),
    ]
      .map((p) => normalizePhoneDigits(p))
      .filter((d) => d.length >= 7),
  );

  let rawCustomers: unknown = null;
  if (typeof customersRef.once === 'function') {
    const snap = await customersRef.once('value');
    rawCustomers = snap.exists() ? snap.val() : null;
  }

  const matchedKey = findCustomerTargetKeyInRemoteMap(
    rawCustomers,
    targetIds,
    targetNames,
    targetPhones,
  );
  const safeFallbackKey = profile.id.replace(/[.#$/[\]]/g, '_');
  const targetKey = matchedKey ?? safeFallbackKey;
  const targetPath = `${RTDB_CUSTOMERS_PATH}/${targetKey}`;

  const patchPayload = sanitizeForFirebase({
    id: profile.id,
    name: profile.name,
    alias: profile.alias ?? null,
    phone: profile.phone ?? null,
    city: profile.city ?? null,
    social: profile.social ?? null,
    idDoc: profile.idDoc ?? null,
    notes: profile.notes ?? null,
    legacyAliases:
      profile.legacyAliases && profile.legacyAliases.length > 0
        ? profile.legacyAliases
        : null,
    legacyPhones:
      profile.legacyPhones && profile.legacyPhones.length > 0
        ? profile.legacyPhones
        : null,
    profileEditedAt: profile.profileEditedAt ?? profile.updatedAt,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  }) as Record<string, unknown>;

  await db.ref(targetPath).update(patchPayload);
  return { targetKey, targetPath };
}

function findAuthorizedUserKeyInRemoteMap(
  rawUsers: unknown,
  target: { id?: string; email?: string; oldEmail?: string },
): string | null {
  if (!rawUsers || typeof rawUsers !== 'object') return null;
  const entries = Array.isArray(rawUsers)
    ? rawUsers.map((val, idx) => [String(idx), val] as const)
    : Object.entries(rawUsers as Record<string, unknown>);

  const targetId = target.id?.trim();
  const targetEmails = new Set(
    [target.oldEmail ?? '', target.email ?? '']
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );

  // Pass 1: exact ID match
  if (targetId) {
    for (const [key, val] of entries) {
      if (!val || typeof val !== 'object') continue;
      const item = val as Partial<AuthorizedUserRecord>;
      if (item.id && item.id === targetId) {
        return key;
      }
    }
  }

  // Pass 2: case-insensitive email / oldEmail match
  if (targetEmails.size > 0) {
    for (const [key, val] of entries) {
      if (!val || typeof val !== 'object') continue;
      const item = val as Partial<AuthorizedUserRecord>;
      if (
        typeof item.email === 'string' &&
        targetEmails.has(item.email.trim().toLowerCase())
      ) {
        return key;
      }
    }
  }

  return null;
}

function buildAuthorizedUserRtdbPayload(
  user: AuthorizedUserRecord,
): Record<string, unknown> {
  const cleanEmail = user.email.trim().toLowerCase();
  return sanitizeForFirebase({
    id: user.id,
    email: cleanEmail,
    name: user.name.trim(),
    role: user.role,
    title:
      user.title?.trim() ||
      (user.role === 'admin' ? 'Administrador Principal' : 'Socio Operativo'),
    phone: user.phone?.trim() || null,
    passwordHash: user.passwordHash?.trim() || null,
    password: user.password?.trim() || null,
    firstLoginPending: Boolean(user.firstLoginPending),
    avatarBg:
      user.avatarBg ||
      (user.role === 'admin' ? 'bg-blue-600' : 'bg-emerald-600'),
    createdAt: user.createdAt || new Date().toISOString(),
  }) as Record<string, unknown>;
}

/**
 * Crea o actualiza únicamente el nodo específico de un usuario bajo
 * `x4sport/erpState/authorizedUsers/<key>` sin sobrescribir la colección completa,
 * sin eliminar administradores existentes y sin tocar `configuracion/general`.
 */
export async function saveSingleAuthorizedUserToFirebase(
  user: AuthorizedUserRecord,
  options?: {
    oldEmail?: string;
    fallbackUsers?: AuthorizedUserRecord[];
  },
): Promise<{ targetKey: string; targetPath: string }> {
  const cleanEmail = user.email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('El correo electrónico del usuario es obligatorio.');
  }
  if (!user.name.trim()) {
    throw new Error('El nombre del usuario es obligatorio.');
  }
  if (
    options?.oldEmail &&
    isMainAdminEmail(options.oldEmail) &&
    cleanEmail !== MAIN_ADMIN_EMAIL
  ) {
    throw new Error(
      `La cuenta principal (${MAIN_ADMIN_EMAIL}) no puede cambiar su correo raíz de recuperación.`,
    );
  }

  await ensureSilentFirebaseAuth();
  const db = getFirebaseDatabase();
  const usersRef = db.ref(RTDB_AUTHORIZED_USERS_PATH);

  let rawUsers: unknown = null;
  if (typeof usersRef.once === 'function') {
    const snap = await usersRef.once('value');
    rawUsers = snap.exists() ? snap.val() : null;
  }

  const remoteEntries =
    rawUsers && typeof rawUsers === 'object'
      ? (Array.isArray(rawUsers)
          ? rawUsers
          : Object.values(rawUsers as Record<string, unknown>)
        ).filter(
          (item): item is Partial<AuthorizedUserRecord> =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof (item as Partial<AuthorizedUserRecord>).email === 'string',
            ),
        )
      : [];

  const normalizedUser: AuthorizedUserRecord = {
    ...user,
    email: cleanEmail,
    name: user.name.trim(),
  };
  const safeFallbackKey = normalizedUser.id.replace(/[.#$/[\]]/g, '_');
  const userPayload = buildAuthorizedUserRtdbPayload(normalizedUser);

  if (remoteEntries.length === 0) {
    const mergedBaseline = getMergedAuthorizedUsers(options?.fallbackUsers);
    const seedPatch: Record<string, unknown> = {};
    let replacedTarget = false;
    const oldLower = options?.oldEmail?.trim().toLowerCase();

    for (const existing of mergedBaseline) {
      const existingLower = existing.email.trim().toLowerCase();
      const isMatch =
        existing.id === normalizedUser.id ||
        existingLower === cleanEmail ||
        (Boolean(oldLower) && existingLower === oldLower);
      const recordToWrite = isMatch ? normalizedUser : existing;
      if (isMatch) replacedTarget = true;
      const key = recordToWrite.id.replace(/[.#$/[\]]/g, '_');
      seedPatch[key] = buildAuthorizedUserRtdbPayload(recordToWrite);
    }

    if (!replacedTarget) {
      seedPatch[safeFallbackKey] = userPayload;
    }

    await usersRef.update(seedPatch);
    return {
      targetKey: safeFallbackKey,
      targetPath: `${RTDB_AUTHORIZED_USERS_PATH}/${safeFallbackKey}`,
    };
  }

  const matchedKey = findAuthorizedUserKeyInRemoteMap(rawUsers, {
    id: normalizedUser.id,
    email: cleanEmail,
    oldEmail: options?.oldEmail,
  });
  const targetKey = matchedKey ?? safeFallbackKey;
  const targetPath = `${RTDB_AUTHORIZED_USERS_PATH}/${targetKey}`;

  await db.ref(targetPath).update(userPayload);
  return { targetKey, targetPath };
}

/**
 * Elimina únicamente el nodo del usuario específico bajo
 * `x4sport/erpState/authorizedUsers/<key>` protegiendo al Administrador Principal
 * y sin tocar `configuracion/general` ni el resto de la colección.
 */
export async function deleteSingleAuthorizedUserFromFirebase(params: {
  targetUser: AuthorizedUserRecord;
  remainingFallbackUsers?: AuthorizedUserRecord[];
}): Promise<{ deletedKey: string | null; targetPath: string }> {
  const cleanEmail = params.targetUser.email.trim().toLowerCase();
  if (isMainAdminEmail(cleanEmail)) {
    throw new Error(
      `No es posible eliminar la cuenta raíz del Administrador Principal (${MAIN_ADMIN_EMAIL}).`,
    );
  }

  await ensureSilentFirebaseAuth();
  const db = getFirebaseDatabase();
  const usersRef = db.ref(RTDB_AUTHORIZED_USERS_PATH);

  let rawUsers: unknown = null;
  if (typeof usersRef.once === 'function') {
    const snap = await usersRef.once('value');
    rawUsers = snap.exists() ? snap.val() : null;
  }

  const remoteEntries =
    rawUsers && typeof rawUsers === 'object'
      ? (Array.isArray(rawUsers)
          ? rawUsers
          : Object.values(rawUsers as Record<string, unknown>)
        ).filter(
          (item): item is Partial<AuthorizedUserRecord> =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof (item as Partial<AuthorizedUserRecord>).email === 'string',
            ),
        )
      : [];

  if (remoteEntries.length === 0) {
    const remaining = getMergedAuthorizedUsers(
      params.remainingFallbackUsers,
    ).filter(
      (u) =>
        u.id !== params.targetUser.id &&
        u.email.trim().toLowerCase() !== cleanEmail,
    );
    const seedPatch: Record<string, unknown> = {};
    for (const u of remaining) {
      const key = u.id.replace(/[.#$/[\]]/g, '_');
      seedPatch[key] = buildAuthorizedUserRtdbPayload(u);
    }
    await usersRef.update(seedPatch);
    const fallbackKey = params.targetUser.id.replace(/[.#$/[\]]/g, '_');
    return {
      deletedKey: fallbackKey,
      targetPath: `${RTDB_AUTHORIZED_USERS_PATH}/${fallbackKey}`,
    };
  }

  const matchedKey = findAuthorizedUserKeyInRemoteMap(rawUsers, {
    id: params.targetUser.id,
    email: cleanEmail,
  });

  if (matchedKey) {
    await usersRef.update({ [matchedKey]: null });
  }

  return {
    deletedKey: matchedKey,
    targetPath: matchedKey
      ? `${RTDB_AUTHORIZED_USERS_PATH}/${matchedKey}`
      : RTDB_AUTHORIZED_USERS_PATH,
  };
}

export async function resetBaselineStateInFirebase(): Promise<AppState> {
  const fresh = createInitialState();
  await writeErpState(fresh);
  return fresh;
}

export async function resetErpStateInFirebase(): Promise<AppState> {
  const demo = createDemoSeedState();
  await writeErpState(demo);
  return demo;
}

/**
 * Reinicia explícitamente la nube a un estado sin inventario manteniendo los saldos fijos iniciales
 * ($135.19 caja, $263.50 CxC desglosada, $1,912.35 capital, $624.00 gastos y $317.37 ganancia neta histórica),
 * sin borrar el respaldo histórico existente en localStorage.
 */
export async function purgeAllDataInFirebase(
  bcv = 46.5,
  usdt = 54.2,
  source: ExchangeRates['source'] = 'manual',
): Promise<AppState> {
  const clean = createEmptyCleanState(undefined, bcv, usdt);
  clean.exchangeRates.source = source;
  clean.userPurgedEmpty = true;
  await writeErpState(clean);
  return clean;
}

export function formatFirebaseError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (
    msg.toLowerCase().includes('permission_denied') ||
    msg.toLowerCase().includes('permission denied')
  ) {
    return 'Permiso denegado en Firebase Realtime Database. Verifica las reglas de lectura/escritura en tu consola de Firebase.';
  }
  return msg || 'Error de conexión con Firebase Realtime Database.';
}

export function readLocalGeneralConfigBackup(): GeneralConfig {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_GENERAL_CONFIG;
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_CONFIG_BACKUP_KEY);
    if (!raw) return DEFAULT_GENERAL_CONFIG;
    return normalizeGeneralConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_GENERAL_CONFIG;
  }
}

export function saveLocalGeneralConfigBackup(config: GeneralConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      LOCAL_CONFIG_BACKUP_KEY,
      JSON.stringify(sanitizeForFirebase(config)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Suscripción única en tiempo real a `configuracion/general` en Firebase RTDB.
 * Debe montarse una sola vez en App.tsx para evitar listeners duplicados.
 */
export function subscribeGeneralConfig(
  onConfig: (config: GeneralConfig) => void,
): () => void {
  let active = true;
  let receivedRealtime = false;
  let detachConfigListener: (() => void) | null = null;

  void ensureSilentFirebaseAuth()
    .then(async () => {
      if (!active) return;

      let restAuthQuery = '';
      try {
        const token = await window.firebase?.auth?.()?.currentUser?.getIdToken?.();
        if (token) {
          restAuthQuery = `?auth=${encodeURIComponent(token)}`;
        }
      } catch {
        // Continue without REST token if unavailable
      }

      const restUrl = `${firebaseConfig.databaseURL}/${RTDB_CONFIG_PATH}.json${restAuthQuery}`;
      void fetch(restUrl, { cache: 'no-store' })
        .then(async (resp) => {
          if (!active || receivedRealtime || !resp.ok) return;
          const data: unknown = await resp.json();
          if (!active || receivedRealtime) return;
          if (data !== null && data !== undefined) {
            const normalized = normalizeGeneralConfig(data);
            saveLocalGeneralConfigBackup(normalized);
            onConfig(normalized);
          }
        })
        .catch(() => {
          // Fallback handled by onValue listener or local backup
        });

      try {
        const db = getFirebaseDatabase();
        const configRef = db.ref(RTDB_CONFIG_PATH);

        const listener = configRef.on(
          'value',
          (snapshot) => {
            if (!active) return;
            receivedRealtime = true;
            try {
              if (!snapshot.exists() || snapshot.val() === null) {
                return;
              }
              const normalized = normalizeGeneralConfig(snapshot.val());
              saveLocalGeneralConfigBackup(normalized);
              onConfig(normalized);
            } catch {
              // Keep active local config cleanly if parsing fails
            }
          },
          () => {
            // Keep active local config cleanly if permission/network error occurs
          },
        );

        detachConfigListener = () => {
          configRef.off('value', listener);
        };
      } catch {
        // Keep active local config cleanly if Firebase SDK is unavailable
      }
    })
    .catch(() => {
      // Keep active local config cleanly
    });

  return () => {
    active = false;
    if (detachConfigListener) {
      detachConfigListener();
    }
  };
}

export async function writeGeneralConfig(config: GeneralConfig): Promise<void> {
  const clean = normalizeGeneralConfig(config);
  saveLocalGeneralConfigBackup(clean);
  await ensureSilentFirebaseAuth();
  const db = getFirebaseDatabase();
  await db.ref(RTDB_CONFIG_PATH).set(sanitizeForFirebase(clean));
}

function normalizePublicCatalogStringMap(rawMap: unknown): Record<string, string> {
  if (!rawMap || typeof rawMap !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawMap as Record<string, unknown>)) {
    if (typeof val !== 'string') continue;
    const safeKey = key.replace(/[.#$/[\]]/g, '_');
    if (!safeKey) continue;
    if (key !== safeKey && safeKey in out) continue;
    out[safeKey] = val;
  }
  return out;
}

export function buildPublicCatalogSnapshot(state: AppState): PublicCatalogSnapshot {
  const rawInventory = toArray<InventoryItem>(state.inventory);
  const publicInventory: PublicCatalogInventoryItem[] = rawInventory
    .filter((item) => Boolean(item && item.id))
    .map((item) => ({
      id: item.id,
      team: item.team,
      model: item.model,
      version: item.version,
      size: item.size,
      stock: Number.isFinite(item.stock) ? item.stock : 0,
      salePrice: Number.isFinite(item.salePrice) ? item.salePrice : 0,
      ...(item.imageUrl?.trim() ? { imageUrl: item.imageUrl.trim() } : {}),
    }));

  const rawBatches = toArray<PurchaseBatchRecord>(state.purchaseBatches);
  const publicTransitBatches: PublicCatalogBatch[] = rawBatches
    .filter((batch) => Boolean(batch && batch.status === 'EN TRÁNSITO'))
    .map((batch) => ({
      id: batch.id,
      status: 'EN TRÁNSITO' as const,
      entryDate: batch.entryDate ?? '',
      ...(batch.estimatedArrivalDate
        ? { estimatedArrivalDate: batch.estimatedArrivalDate }
        : {}),
      shippingType: batch.shippingType,
      referenceName: batch.referenceName ?? '',
      orderedTotalUnits: Number.isFinite(batch.orderedTotalUnits)
        ? batch.orderedTotalUnits
        : Number.isFinite(batch.totalUnits)
          ? batch.totalUnits
          : 0,
      totalUnits: Number.isFinite(batch.totalUnits) ? batch.totalUnits : 0,
      items: toArray<PurchaseBatchItemRecord>(batch.items).map((item) => ({
        ...(item.skuId ? { skuId: item.skuId } : {}),
        team: item.team,
        model: item.model,
        version: item.version,
        size: item.size,
        orderedQuantity: Number.isFinite(item.orderedQuantity)
          ? item.orderedQuantity
          : Number.isFinite(item.quantity)
            ? item.quantity
            : 0,
        quantity: Number.isFinite(item.quantity) ? item.quantity : 0,
        ...(typeof item.salePrice === 'number' && Number.isFinite(item.salePrice)
          ? { salePrice: item.salePrice }
          : {}),
        ...(item.imageUrl?.trim() ? { imageUrl: item.imageUrl.trim() } : {}),
      })),
    }));

  const snapshot: PublicCatalogSnapshot = {
    catalogEnabled: state.catalogEnabled !== false,
    exchangeRates: {
      bcv: Number.isFinite(state.exchangeRates?.bcv) ? state.exchangeRates.bcv : 0,
      usdt: Number.isFinite(state.exchangeRates?.usdt) ? state.exchangeRates.usdt : 0,
      updatedAt: state.exchangeRates?.updatedAt ?? '',
      source: state.exchangeRates?.source ?? 'seed',
    },
    catalogPhotos: normalizePublicCatalogStringMap(state.catalogPhotos),
    catalogKeywords: normalizePublicCatalogStringMap(state.catalogKeywords),
    inventory: publicInventory,
    purchaseBatches: publicTransitBatches,
  };

  return sanitizeForFirebase(snapshot);
}

export function normalizePublicCatalogToAppState(raw: unknown): AppState {
  const parsed =
    raw && typeof raw === 'object' ? (raw as Partial<PublicCatalogSnapshot>) : {};

  const exchangeRates: ExchangeRates = {
    bcv:
      typeof parsed.exchangeRates?.bcv === 'number' &&
      Number.isFinite(parsed.exchangeRates.bcv)
        ? parsed.exchangeRates.bcv
        : 0,
    usdt:
      typeof parsed.exchangeRates?.usdt === 'number' &&
      Number.isFinite(parsed.exchangeRates.usdt)
        ? parsed.exchangeRates.usdt
        : 0,
    updatedAt:
      typeof parsed.exchangeRates?.updatedAt === 'string'
        ? parsed.exchangeRates.updatedAt
        : '',
    source: parsed.exchangeRates?.source ?? 'seed',
  };

  const inventory: InventoryItem[] = toArray<PublicCatalogInventoryItem>(
    parsed.inventory,
  )
    .filter((item) => Boolean(item && item.id))
    .map((item) => ({
      id: item.id,
      team: item.team,
      model: item.model,
      version: item.version,
      size: item.size,
      stock: Number.isFinite(item.stock) ? item.stock : 0,
      salePrice: Number.isFinite(item.salePrice) ? item.salePrice : 0,
      cogs: 0,
      fifoBatches: [],
      ...(item.imageUrl?.trim() ? { imageUrl: item.imageUrl.trim() } : {}),
    }));

  const purchaseBatches: PurchaseBatchRecord[] = toArray<PublicCatalogBatch>(
    parsed.purchaseBatches,
  )
    .filter((batch) => Boolean(batch && batch.status === 'EN TRÁNSITO'))
    .map((batch) => ({
      id: batch.id,
      status: 'EN TRÁNSITO',
      fundingSource: 'cashOnHand',
      entryDate: batch.entryDate ?? '',
      ...(batch.estimatedArrivalDate
        ? { estimatedArrivalDate: batch.estimatedArrivalDate }
        : {}),
      shippingType: batch.shippingType ?? 'Aéreo',
      referenceName: batch.referenceName ?? '',
      orderedTotalUnits: Number.isFinite(batch.orderedTotalUnits)
        ? batch.orderedTotalUnits
        : Number.isFinite(batch.totalUnits)
          ? batch.totalUnits
          : 0,
      totalUnits: Number.isFinite(batch.totalUnits) ? batch.totalUnits : 0,
      totalFactoryCost: 0,
      estimatedFreightCost: 0,
      totalFreightCost: 0,
      freightPerUnit: 0,
      totalLandedCost: 0,
      createdAt: batch.entryDate ?? '',
      items: toArray<PublicCatalogBatchItem>(batch.items).map((item) => ({
        ...(item.skuId ? { skuId: item.skuId } : {}),
        team: item.team,
        model: item.model,
        version: item.version,
        size: item.size,
        orderedQuantity: Number.isFinite(item.orderedQuantity)
          ? item.orderedQuantity
          : Number.isFinite(item.quantity)
            ? item.quantity
            : 0,
        quantity: Number.isFinite(item.quantity) ? item.quantity : 0,
        ...(typeof item.salePrice === 'number' && Number.isFinite(item.salePrice)
          ? { salePrice: item.salePrice }
          : {}),
        ...(item.imageUrl?.trim() ? { imageUrl: item.imageUrl.trim() } : {}),
        factoryUnitCost: 0,
        proratedFreightPerUnit: 0,
        landedUnitCost: 0,
        lineFactoryTotal: 0,
        lineLandedTotal: 0,
      })),
    }));

  return {
    cashOnHand: 0,
    collectedReceivablesCount: 0,
    exchangeRates,
    inventory,
    receivables: [],
    sales: [],
    returns: [],
    purchases: [],
    purchaseBatches,
    operatingExpenses: [],
    capitalInjections: [],
    inventoryAdjustments: [],
    activeAuditSession: null,
    auditHistory: [],
    customers: [],
    catalogEnabled:
      typeof parsed.catalogEnabled === 'boolean' ? parsed.catalogEnabled : true,
    catalogPhotos: normalizePublicCatalogStringMap(parsed.catalogPhotos),
    catalogKeywords: normalizePublicCatalogStringMap(parsed.catalogKeywords),
    historicalNetProfit: 0,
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
}

export function readLocalPublicCatalogBackup(): AppState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_PUBLIC_CATALOG_BACKUP_KEY);
    if (!raw) return null;
    return normalizePublicCatalogToAppState(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveLocalPublicCatalogBackup(snapshot: PublicCatalogSnapshot): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      LOCAL_PUBLIC_CATALOG_BACKUP_KEY,
      JSON.stringify(sanitizeForFirebase(snapshot)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function writePublicCatalogSnapshot(state: AppState): Promise<void> {
  const snapshot = buildPublicCatalogSnapshot(state);
  saveLocalPublicCatalogBackup(snapshot);
  await ensureSilentFirebaseAuth();
  const db = getFirebaseDatabase();
  await db.ref(RTDB_PUBLIC_CATALOG_PATH).set(snapshot);
}

/**
 * Suscripción ligera de SOLO LECTURA al nodo público `x4sport/publicCatalog`.
 * Nunca descarga `x4sport/erpState` (ventas, clientes, CxC, fondos ni usuarios)
 * ni realiza escrituras en Firebase. Si RTDB exige sesión, inicia sesión anónima
 * automática (signInAnonymously) exclusivamente para lectura pública.
 */
export function subscribePublicCatalog(
  onState: (state: AppState) => void,
  onError: (message: string) => void,
): () => void {
  let active = true;
  let receivedRealtimeSnapshot = false;
  let deliveredInitial = false;
  let detachRealtimeListener: (() => void) | null = null;

  const deliverPublicState = (raw: unknown, fromRealtime: boolean) => {
    if (!active) return;
    if (fromRealtime) {
      receivedRealtimeSnapshot = true;
    } else if (receivedRealtimeSnapshot) {
      return;
    }
    deliveredInitial = true;

    const appState = normalizePublicCatalogToAppState(raw);
    saveLocalPublicCatalogBackup(buildPublicCatalogSnapshot(appState));
    onState(appState);
  };

  const deliverFallbackBackup = () => {
    if (!active || deliveredInitial) return;
    deliveredInitial = true;
    const backup = readLocalPublicCatalogBackup();
    onState(backup ?? normalizePublicCatalogToAppState(null));
  };

  const safetyTimer = setTimeout(() => {
    if (!active || deliveredInitial) return;
    deliverFallbackBackup();
    onError(
      'Conexión lenta con Firebase Realtime Database; mostrando catálogo guardado mientras sincroniza.',
    );
  }, 6000);

  void ensureSilentFirebaseAuth()
    .then(async () => {
      if (!active) return;

      let restAuthQuery = '';
      try {
        const token = await window.firebase?.auth?.()?.currentUser?.getIdToken?.();
        if (token) {
          restAuthQuery = `?auth=${encodeURIComponent(token)}`;
        }
      } catch {
        // Continuar sin token REST si las reglas de publicCatalog permiten lectura anónima abierta
      }

      const restUrl = `${firebaseConfig.databaseURL}/${RTDB_PUBLIC_CATALOG_PATH}.json${restAuthQuery}`;
      void fetch(restUrl, { cache: 'no-store' })
        .then(async (resp) => {
          if (!active || receivedRealtimeSnapshot) return;
          if (resp.status === 401 || resp.status === 403) {
            clearTimeout(safetyTimer);
            deliverFallbackBackup();
            onError(
              lastSilentAuthError
                ? `No se pudo autenticar lectura pública (${lastSilentAuthError}).`
                : `Lectura pública bloqueada en Firebase RTDB (HTTP ${resp.status}).`,
            );
            return;
          }
          if (!resp.ok) return;
          const data: unknown = await resp.json();
          if (!active || receivedRealtimeSnapshot) return;
          if (data !== null && data !== undefined) {
            deliverPublicState(data, false);
          }
        })
        .catch(() => {
          // Fallback handled by onValue listener or timeout
        });

      try {
        const db = getFirebaseDatabase();
        const publicRef = db.ref(RTDB_PUBLIC_CATALOG_PATH);

        const listener = publicRef.on(
          'value',
          (snapshot) => {
            if (!active) return;
            clearTimeout(safetyTimer);
            try {
              if (!snapshot.exists() || snapshot.val() === null) {
                deliverPublicState(null, true);
                return;
              }
              deliverPublicState(snapshot.val(), true);
            } catch (err) {
              if (!active) return;
              deliverFallbackBackup();
              onError(formatFirebaseError(err));
            }
          },
          (error) => {
            if (!active) return;
            clearTimeout(safetyTimer);
            deliverFallbackBackup();
            onError(formatFirebaseError(error));
          },
        );

        detachRealtimeListener = () => {
          publicRef.off('value', listener);
        };
      } catch (err) {
        clearTimeout(safetyTimer);
        deliverFallbackBackup();
        onError(formatFirebaseError(err));
      }
    })
    .catch((err: unknown) => {
      if (!active) return;
      clearTimeout(safetyTimer);
      deliverFallbackBackup();
      onError(formatFirebaseError(err));
    });

  return () => {
    active = false;
    clearTimeout(safetyTimer);
    if (detachRealtimeListener) {
      detachRealtimeListener();
    }
  };
}



