import type {
  InventoryItem,
  PlayerComboSettings,
  PurchaseBatchRecord,
  SellerName,
} from '../types/erp';
import { firebaseConfig } from './firebaseRealtime';

export const RTDB_PLAYER_COMBO_PATH = 'configuracion/playerCombo';
export const LOCAL_PLAYER_COMBO_BACKUP_KEY = 'x4sport_player_combo_v1';

export const DEFAULT_PLAYER_COMBO_SETTINGS: PlayerComboSettings = {
  enabled: true,
  minPlayerQty: 3,
  promoUnitPriceUsd: 15,
  minMarginFloorPercent: 15,
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizePlayerComboSettings(
  raw?: Partial<PlayerComboSettings> | null,
): PlayerComboSettings {
  const def = DEFAULT_PLAYER_COMBO_SETTINGS;
  if (!raw || typeof raw !== 'object') {
    return { ...def };
  }

  const enabled =
    typeof raw.enabled === 'boolean' ? raw.enabled : def.enabled;

  const rawMinQty = Math.floor(Number(raw.minPlayerQty));
  const minPlayerQty =
    Number.isFinite(rawMinQty) && rawMinQty >= 2 && rawMinQty <= 100
      ? rawMinQty
      : def.minPlayerQty;

  const rawPromoPrice = Number(raw.promoUnitPriceUsd);
  const promoUnitPriceUsd =
    Number.isFinite(rawPromoPrice) &&
    rawPromoPrice > 0 &&
    rawPromoPrice <= 1000
      ? round2(rawPromoPrice)
      : def.promoUnitPriceUsd;

  const rawFloorPct = Number(raw.minMarginFloorPercent);
  const minMarginFloorPercent =
    Number.isFinite(rawFloorPct) && rawFloorPct >= 0 && rawFloorPct <= 95
      ? round2(rawFloorPct)
      : def.minMarginFloorPercent;

  return {
    enabled,
    minPlayerQty,
    promoUnitPriceUsd,
    minMarginFloorPercent,
    ...(typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
      ? { updatedAt: raw.updatedAt.trim() }
      : {}),
    ...(typeof raw.updatedBy === 'string' && raw.updatedBy.trim()
      ? { updatedBy: raw.updatedBy.trim() }
      : {}),
  };
}

export function isPlayerVersion(version?: string | null): boolean {
  const clean = String(version ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  return clean === 'player' || clean === 'version player';
}

export interface PlayerComboCartInputItem {
  version: string;
  quantity: number;
  unitPrice: number;
  originalUnitPrice?: number;
}

export type PlayerComboPricedItem<T extends PlayerComboCartInputItem> = T & {
  isPlayer: boolean;
  promoApplied: boolean;
  originalUnitPrice: number;
  effectiveUnitPrice: number;
  lineOriginalTotal: number;
  lineFinalTotal: number;
  lineSavingsUsd: number;
};

export interface PlayerComboCartEvaluation<
  T extends PlayerComboCartInputItem = PlayerComboCartInputItem,
> {
  settings: PlayerComboSettings;
  isComboActive: boolean;
  totalPlayerUnits: number;
  missingForCombo: number;
  pricedItems: Array<PlayerComboPricedItem<T>>;
  subtotalOriginalUsd: number;
  subtotalFinalUsd: number;
  totalSavingsUsd: number;
  usdtRate: number | null;
  subtotalFinalBs: number | null;
}

export function calculatePlayerComboCart<
  T extends PlayerComboCartInputItem,
>(
  items: T[],
  settingsInput?: Partial<PlayerComboSettings> | null,
  usdtRate?: number | null,
): PlayerComboCartEvaluation<T> {
  const settings = normalizePlayerComboSettings(settingsInput);

  let totalPlayerUnits = 0;
  for (const item of items) {
    const qty = Number.isFinite(item.quantity)
      ? Math.max(0, Math.floor(item.quantity))
      : 0;
    if (qty <= 0) continue;
    if (isPlayerVersion(item.version)) {
      totalPlayerUnits += qty;
    }
  }

  const isComboActive =
    settings.enabled && totalPlayerUnits >= settings.minPlayerQty;

  const missingForCombo =
    settings.enabled && !isComboActive
      ? Math.max(0, settings.minPlayerQty - totalPlayerUnits)
      : 0;

  let subtotalOriginalRaw = 0;
  let subtotalFinalRaw = 0;

  const pricedItems: Array<PlayerComboPricedItem<T>> = items.map((item) => {
    const qty = Number.isFinite(item.quantity)
      ? Math.max(0, Math.floor(item.quantity))
      : 0;
    const baseRaw =
      typeof item.originalUnitPrice === 'number' &&
      Number.isFinite(item.originalUnitPrice) &&
      item.originalUnitPrice > 0
        ? item.originalUnitPrice
        : Number.isFinite(item.unitPrice)
          ? Math.max(0, item.unitPrice)
          : 0;
    const originalUnitPrice = round2(baseRaw);
    const isPlayer = isPlayerVersion(item.version);
    const promoApplied = isComboActive && isPlayer && qty > 0;
    const effectiveUnitPrice = promoApplied
      ? settings.promoUnitPriceUsd
      : originalUnitPrice;

    const lineOriginalTotal = round2(qty * originalUnitPrice);
    const lineFinalTotal = round2(qty * effectiveUnitPrice);
    const lineSavingsUsd = round2(Math.max(0, lineOriginalTotal - lineFinalTotal));

    subtotalOriginalRaw += lineOriginalTotal;
    subtotalFinalRaw += lineFinalTotal;

    return {
      ...item,
      isPlayer,
      promoApplied,
      originalUnitPrice,
      effectiveUnitPrice,
      lineOriginalTotal,
      lineFinalTotal,
      lineSavingsUsd,
    };
  });

  const subtotalOriginalUsd = round2(subtotalOriginalRaw);
  const subtotalFinalUsd = round2(subtotalFinalRaw);
  const totalSavingsUsd = round2(
    Math.max(0, subtotalOriginalUsd - subtotalFinalUsd),
  );
  const validUsdtRate =
    typeof usdtRate === 'number' && Number.isFinite(usdtRate) && usdtRate > 0
      ? usdtRate
      : null;
  const subtotalFinalBs =
    validUsdtRate !== null ? round2(subtotalFinalUsd * validUsdtRate) : null;

  return {
    settings,
    isComboActive,
    totalPlayerUnits,
    missingForCombo,
    pricedItems,
    subtotalOriginalUsd,
    subtotalFinalUsd,
    totalSavingsUsd,
    usdtRate: validUsdtRate,
    subtotalFinalBs,
  };
}

export type MarginFloorStatus = 'healthy' | 'warning' | 'critical';

export interface MarginFloorLineInput {
  skuId?: string;
  model?: string;
  modelLabel?: string;
  version: string;
  size?: string;
  quantity: number;
  effectiveUnitPrice?: number;
  unitPrice?: number;
}

export type MarginFloorPurchaseSource =
  | InventoryItem[]
  | PurchaseBatchRecord[]
  | {
      inventory?: InventoryItem[];
      purchaseBatches?: PurchaseBatchRecord[];
    };

export interface SaleMarginFloorEvaluation {
  status: MarginFloorStatus;
  finalSaleTotal: number;
  fifoCostTotal: number;
  commissionRate: number;
  commissionAmount: number;
  breakEvenTotal: number;
  netProfitAfterCostAndComm: number;
  marginPercent: number;
  minMarginFloorPercent: number;
  shortfallToBreakEvenUsd: number;
  shortfallToFloorUsd: number;
  hasMissingCostData: boolean;
}

export function getSellerCommissionRate(
  vendor?: SellerName | string | null,
  commissionPct = 4,
): number {
  const clean = String(vendor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (
    clean.startsWith('jesus') ||
    clean.startsWith('josue') ||
    clean.startsWith('gabriel')
  ) {
    const safePct = Number.isFinite(Number(commissionPct))
      ? Math.max(0, Number(commissionPct))
      : 4;
    return safePct / 100;
  }
  return 0;
}

function normalizeMatchToken(value?: string | null): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function isInventoryArray(
  arr: InventoryItem[] | PurchaseBatchRecord[],
): arr is InventoryItem[] {
  if (arr.length === 0) return true;
  const first = arr[0] as unknown as Record<string, unknown>;
  return 'fifoBatches' in first || ('stock' in first && 'cogs' in first);
}

export function evaluateSaleMarginFloor(
  pricedItems: MarginFloorLineInput[],
  purchaseSource: MarginFloorPurchaseSource,
  vendor: SellerName | string = 'Jesús',
  minMarginFloorPercent = DEFAULT_PLAYER_COMBO_SETTINGS.minMarginFloorPercent,
  commissionPct = 4,
): SaleMarginFloorEvaluation {
  const safeFloorPct =
    Number.isFinite(Number(minMarginFloorPercent)) &&
    Number(minMarginFloorPercent) >= 0
      ? round2(Number(minMarginFloorPercent))
      : DEFAULT_PLAYER_COMBO_SETTINGS.minMarginFloorPercent;

  const commissionRate = getSellerCommissionRate(vendor, commissionPct);

  let inventoryList: InventoryItem[] = [];
  let purchaseBatchesList: PurchaseBatchRecord[] = [];

  if (Array.isArray(purchaseSource)) {
    if (isInventoryArray(purchaseSource)) {
      inventoryList = purchaseSource;
    } else {
      purchaseBatchesList = purchaseSource;
    }
  } else if (purchaseSource && typeof purchaseSource === 'object') {
    inventoryList = purchaseSource.inventory ?? [];
    purchaseBatchesList = purchaseSource.purchaseBatches ?? [];
  }

  // Clonar colas FIFO de inventario (sin mutar el estado original)
  const workingInventory = inventoryList.map((sku) => {
    const batches =
      sku.fifoBatches && sku.fifoBatches.length > 0
        ? sku.fifoBatches
            .map((b, idx) => ({ ...b, __idx: idx }))
            .sort((a, b) => {
              const cmp = (a.entryDate || '').localeCompare(b.entryDate || '');
              return cmp !== 0 ? cmp : a.__idx - b.__idx;
            })
        : sku.stock > 0 && sku.cogs > 0
          ? [
              {
                batchId: `legacy-${sku.id}`,
                batchName: 'Lote Base',
                entryDate: '2026-01-01',
                initialQuantity: sku.stock,
                remainingQuantity: sku.stock,
                unitCost: sku.cogs,
                __idx: 0,
              },
            ]
          : [];
    return {
      ...sku,
      fifoQueue: batches,
    };
  });

  // Clonar colas FIFO desde PurchaseBatchRecord[] (orden cronológico más antiguo primero)
  const receivedBatches = purchaseBatchesList.filter(
    (b) => b.status === 'RECIBIDO EN BODEGA',
  );
  const candidateBatches =
    receivedBatches.length > 0 ? receivedBatches : purchaseBatchesList;
  const sortedBatches = candidateBatches
    .map((b, idx) => ({ b, idx }))
    .sort((a, b) => {
      const dateA = a.b.receivedDate || a.b.entryDate || a.b.createdAt || '';
      const dateB = b.b.receivedDate || b.b.entryDate || b.b.createdAt || '';
      const cmp = dateA.localeCompare(dateB);
      return cmp !== 0 ? cmp : a.idx - b.idx;
    });

  const virtualBatchItems = sortedBatches.flatMap(({ b }) =>
    (b.items ?? []).map((item) => ({
      skuId: item.skuId,
      model: normalizeMatchToken(item.model),
      version: normalizeMatchToken(item.version),
      size: normalizeMatchToken(item.size),
      remainingQty: Math.max(0, Number(item.receivedQuantity ?? item.quantity) || 0),
      unitCost: Math.max(
        0,
        Number(item.landedUnitCost || item.factoryUnitCost) || 0,
      ),
    })),
  );

  let finalSaleRaw = 0;
  let fifoCostRaw = 0;
  let hasMissingCostData = false;

  for (const line of pricedItems) {
    const qty = Number.isFinite(line.quantity)
      ? Math.max(0, Math.floor(line.quantity))
      : 0;
    if (qty <= 0) continue;

    const unitPrice =
      typeof line.effectiveUnitPrice === 'number' &&
      Number.isFinite(line.effectiveUnitPrice)
        ? Math.max(0, line.effectiveUnitPrice)
        : Number.isFinite(line.unitPrice)
          ? Math.max(0, Number(line.unitPrice))
          : 0;

    finalSaleRaw += qty * unitPrice;

    let remainingToCost = qty;

    // 1. Intentar consumo virtual desde fifoBatches del SKU en inventario
    const lineModelNorm = normalizeMatchToken(line.modelLabel || line.model);
    const lineVerNorm = normalizeMatchToken(line.version);
    const lineSizeNorm = normalizeMatchToken(line.size);

    const matchedSku =
      (line.skuId
        ? workingInventory.find((s) => s.id === line.skuId)
        : undefined) ??
      workingInventory.find(
        (s) =>
          normalizeMatchToken(s.model) === lineModelNorm &&
          normalizeMatchToken(s.version) === lineVerNorm &&
          (!lineSizeNorm || normalizeMatchToken(s.size) === lineSizeNorm),
      );

    if (matchedSku) {
      for (const batch of matchedSku.fifoQueue) {
        if (remainingToCost <= 0) break;
        if (batch.remainingQuantity <= 0) continue;
        const take = Math.min(batch.remainingQuantity, remainingToCost);
        batch.remainingQuantity -= take;
        remainingToCost -= take;
        fifoCostRaw += take * Math.max(0, batch.unitCost);
      }
    }

    // 2. Si aún faltan unidades por costear, consumir cronológicamente desde purchaseBatches
    if (remainingToCost > 0 && virtualBatchItems.length > 0) {
      for (const bItem of virtualBatchItems) {
        if (remainingToCost <= 0) break;
        if (bItem.remainingQty <= 0) continue;
        const matchesById = Boolean(line.skuId && bItem.skuId === line.skuId);
        const matchesByTuple =
          (!lineModelNorm || bItem.model === lineModelNorm) &&
          (!lineVerNorm || bItem.version === lineVerNorm) &&
          (!lineSizeNorm || bItem.size === lineSizeNorm);
        if (!matchesById && !matchesByTuple) continue;

        const take = Math.min(bItem.remainingQty, remainingToCost);
        bItem.remainingQty -= take;
        remainingToCost -= take;
        fifoCostRaw += take * bItem.unitCost;
      }
    }

    // 3. Fallback último recurso: COGS promedio del SKU si quedó remanente
    if (remainingToCost > 0) {
      if (matchedSku && matchedSku.cogs > 0) {
        fifoCostRaw += remainingToCost * matchedSku.cogs;
        remainingToCost = 0;
      } else {
        hasMissingCostData = true;
      }
    }
  }

  const finalSaleTotal = round2(finalSaleRaw);
  const fifoCostTotal = round2(fifoCostRaw);
  const commissionAmount = round2(finalSaleTotal * commissionRate);
  const breakEvenTotal = round2(fifoCostTotal + commissionAmount);
  const netProfitAfterCostAndComm = round2(
    finalSaleTotal - fifoCostTotal - commissionAmount,
  );
  const marginPercent =
    finalSaleTotal > 0
      ? round2((netProfitAfterCostAndComm / finalSaleTotal) * 100)
      : 0;

  let status: MarginFloorStatus = 'healthy';
  if (finalSaleTotal > 0 && fifoCostTotal > 0) {
    if (finalSaleTotal < breakEvenTotal - 0.005) {
      status = 'critical';
    } else if (marginPercent < safeFloorPct) {
      status = 'warning';
    }
  }

  const shortfallToBreakEvenUsd =
    finalSaleTotal < breakEvenTotal
      ? round2(breakEvenTotal - finalSaleTotal)
      : 0;

  const denominator = Math.max(0.01, 1 - commissionRate - safeFloorPct / 100);
  const minFloorRevenue = round2(fifoCostTotal / denominator);
  const shortfallToFloorUsd =
    status !== 'healthy' && finalSaleTotal < minFloorRevenue
      ? round2(minFloorRevenue - finalSaleTotal)
      : 0;

  return {
    status,
    finalSaleTotal,
    fifoCostTotal,
    commissionRate,
    commissionAmount,
    breakEvenTotal,
    netProfitAfterCostAndComm,
    marginPercent,
    minMarginFloorPercent: safeFloorPct,
    shortfallToBreakEvenUsd,
    shortfallToFloorUsd,
    hasMissingCostData,
  };
}

export function buildPlayerComboAuditDetails(
  prev: PlayerComboSettings,
  next: PlayerComboSettings,
): string | null {
  const changes: string[] = [];
  if (prev.enabled !== next.enabled) {
    changes.push(
      `Estado: ${prev.enabled ? 'Activo' : 'Inactivo'} -> ${next.enabled ? 'Activo' : 'Inactivo'}`,
    );
  }
  if (prev.minPlayerQty !== next.minPlayerQty) {
    changes.push(`Mín. Player: ${prev.minPlayerQty} -> ${next.minPlayerQty}`);
  }
  if (Math.abs(prev.promoUnitPriceUsd - next.promoUnitPriceUsd) > 0.001) {
    changes.push(
      `Precio Promo: $${prev.promoUnitPriceUsd.toFixed(2)} -> $${next.promoUnitPriceUsd.toFixed(2)}`,
    );
  }
  if (Math.abs(prev.minMarginFloorPercent - next.minMarginFloorPercent) > 0.001) {
    changes.push(
      `Piso Margen: ${prev.minMarginFloorPercent}% -> ${next.minMarginFloorPercent}%`,
    );
  }
  return changes.length > 0 ? changes.join(' · ') : null;
}

export function readLocalPlayerComboBackup(): PlayerComboSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_PLAYER_COMBO_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_PLAYER_COMBO_BACKUP_KEY);
    if (!raw) return { ...DEFAULT_PLAYER_COMBO_SETTINGS };
    return normalizePlayerComboSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PLAYER_COMBO_SETTINGS };
  }
}

export function saveLocalPlayerComboBackup(
  settings: PlayerComboSettings,
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      LOCAL_PLAYER_COMBO_BACKUP_KEY,
      JSON.stringify(normalizePlayerComboSettings(settings)),
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

async function ensureAuthForPlayerComboSync(): Promise<void> {
  if (typeof window === 'undefined' || !window.firebase) return;
  const fb = window.firebase;
  try {
    if (!fb.apps || fb.apps.length === 0) {
      fb.initializeApp({ ...firebaseConfig });
    }
    const authInstance = fb.auth?.();
    if (
      authInstance &&
      !authInstance.currentUser &&
      typeof authInstance.signInAnonymously === 'function'
    ) {
      await Promise.resolve(authInstance.signInAnonymously()).catch(() => undefined);
    }
  } catch {
    // Graceful fallback without blocking catalog or ERP
  }
}

export async function writePlayerComboSettings(
  settings: PlayerComboSettings,
): Promise<void> {
  const clean = normalizePlayerComboSettings(settings);
  saveLocalPlayerComboBackup(clean);
  if (typeof window === 'undefined' || !window.firebase) return;
  await ensureAuthForPlayerComboSync();
  const db = window.firebase.database();
  await db.ref(RTDB_PLAYER_COMBO_PATH).set(clean);
}

export function subscribePlayerComboSettings(
  onSettings: (settings: PlayerComboSettings) => void,
): () => void {
  let active = true;
  let receivedRealtime = false;
  let detachListener: (() => void) | null = null;

  void ensureAuthForPlayerComboSync().then(async () => {
    if (!active) return;

    let restAuthQuery = '';
    try {
      const token = await window.firebase?.auth?.()?.currentUser?.getIdToken?.();
      if (token) {
        restAuthQuery = `?auth=${encodeURIComponent(token)}`;
      }
    } catch {
      // Continue without REST token
    }

    const restUrl = `${firebaseConfig.databaseURL}/${RTDB_PLAYER_COMBO_PATH}.json${restAuthQuery}`;
    void fetch(restUrl, { cache: 'no-store' })
      .then(async (resp) => {
        if (!active || receivedRealtime || !resp.ok) return;
        const data: unknown = await resp.json();
        if (!active || receivedRealtime) return;
        if (data && typeof data === 'object') {
          const normalized = normalizePlayerComboSettings(
            data as Partial<PlayerComboSettings>,
          );
          saveLocalPlayerComboBackup(normalized);
          onSettings(normalized);
        }
      })
      .catch(() => {
        // Fallback handled by listener or local backup
      });

    try {
      const fb = window.firebase;
      if (!fb) return;
      if (!fb.apps || fb.apps.length === 0) {
        fb.initializeApp({ ...firebaseConfig });
      }
      const ref = fb.database().ref(RTDB_PLAYER_COMBO_PATH);
      const listener = ref.on(
        'value',
        (snapshot) => {
          if (!active) return;
          receivedRealtime = true;
          try {
            if (!snapshot.exists() || snapshot.val() === null) return;
            const normalized = normalizePlayerComboSettings(
              snapshot.val() as Partial<PlayerComboSettings>,
            );
            saveLocalPlayerComboBackup(normalized);
            onSettings(normalized);
          } catch {
            // Keep active settings cleanly
          }
        },
        () => {
          // Keep active settings cleanly
        },
      );
      detachListener = () => ref.off('value', listener);
    } catch {
      // Fallback handled cleanly
    }
  });

  return () => {
    active = false;
    if (detachListener) {
      detachListener();
    }
  };
}
