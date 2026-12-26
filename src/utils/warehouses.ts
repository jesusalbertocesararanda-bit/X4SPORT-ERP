import type {
  InventoryItem,
  WarehouseMovementRecord,
  WarehouseMovementType,
  WarehouseRecord,
  WarehouseStockSummary,
  WarehouseType,
} from '../types/erp';
import { isAdminUser, isMainAdminEmail, MAIN_ADMIN_EMAIL, type ERPUser } from './auth';

export const RESTRICTED_WAREHOUSE_ADMIN_EMAIL = MAIN_ADMIN_EMAIL; // 'jesusalbertocesararanda@gmail.com'
export const DEFAULT_AVAILABLE_WAREHOUSE_ID = 'wh-principal';
export const DEFAULT_NON_MOVABLE_WAREHOUSE_ID = 'wh-no-movilizable';

export const WAREHOUSE_RBAC_ERROR =
  `Acceso denegado: solo ${RESTRICTED_WAREHOUSE_ADMIN_EMAIL} puede crear, editar o movilizar stock en almacenes de tipo "no_movilizable".`;

export function normalizeWarehouseType(raw: unknown): WarehouseType {
  return raw === 'no_movilizable' ? 'no_movilizable' : 'disponible';
}

export function normalizeEmail(email: string | null | undefined): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * RBAC estricto para almacenes de tipo 'no_movilizable':
 * ÚNICAMENTE `jesusalbertocesararanda@gmail.com` (sin alias ni otros admins).
 */
export function isRestrictedWarehouseAdmin(
  userOrEmail: ERPUser | string | null | undefined,
): boolean {
  if (!userOrEmail) return false;
  const email =
    typeof userOrEmail === 'string' ? userOrEmail : userOrEmail.email;
  return isMainAdminEmail(email);
}

/**
 * Verifica permiso para crear/editar/desactivar un almacén según su tipo.
 */
export function canManageWarehouseType(
  user: ERPUser | null | undefined,
  type: WarehouseType,
): boolean {
  if (!user) return false;
  if (type === 'no_movilizable') {
    return isRestrictedWarehouseAdmin(user);
  }
  return isAdminUser(user);
}

/**
 * Verifica permiso para ejecutar entradas, salidas, transferencias, ajustes o ventas
 * que involucren un almacén de origen y/o destino.
 */
export function canMoveWarehouseStock(
  user: ERPUser | null | undefined,
  sourceWarehouse: Pick<WarehouseRecord, 'type'> | null | undefined,
  targetWarehouse?: Pick<WarehouseRecord, 'type'> | null | undefined,
): boolean {
  if (!user) return false;
  const touchesRestricted =
    sourceWarehouse?.type === 'no_movilizable' ||
    targetWarehouse?.type === 'no_movilizable';
  if (touchesRestricted) {
    return isRestrictedWarehouseAdmin(user);
  }
  return isAdminUser(user);
}

export function assertCanManageWarehouseType(
  user: ERPUser | null | undefined,
  type: WarehouseType,
): void {
  if (!canManageWarehouseType(user, type)) {
    throw new Error(
      type === 'no_movilizable'
        ? WAREHOUSE_RBAC_ERROR
        : 'Acceso denegado: se requieren permisos de administrador para gestionar almacenes disponibles.',
    );
  }
}

export function assertCanMoveWarehouseStock(
  user: ERPUser | null | undefined,
  sourceWarehouse: Pick<WarehouseRecord, 'type'> | null | undefined,
  targetWarehouse?: Pick<WarehouseRecord, 'type'> | null | undefined,
): void {
  if (!canMoveWarehouseStock(user, sourceWarehouse, targetWarehouse)) {
    const touchesRestricted =
      sourceWarehouse?.type === 'no_movilizable' ||
      targetWarehouse?.type === 'no_movilizable';
    throw new Error(
      touchesRestricted
        ? WAREHOUSE_RBAC_ERROR
        : 'Acceso denegado: se requieren permisos de administrador para movilizar stock entre almacenes.',
    );
  }
}

/**
 * Carga inicial idempotente: siempre produce los mismos IDs inmutables.
 */
export function buildInitialWarehouses(
  nowIso = new Date().toISOString(),
): WarehouseRecord[] {
  return [
    {
      id: DEFAULT_AVAILABLE_WAREHOUSE_ID,
      name: 'Almacén Principal',
      type: 'disponible',
      active: true,
      description:
        'Stock comercializable disponible para ventas y catálogo público.',
      location: 'Sede principal',
      isSystemSeed: true,
      createdAt: nowIso,
      createdBy: 'system',
    },
    {
      id: DEFAULT_NON_MOVABLE_WAREHOUSE_ID,
      name: 'Almacén de Dañados / Mermas',
      type: 'no_movilizable',
      active: true,
      description:
        'Incidencias, mermas y mercancía dañada. Excluido de ventas y catálogo público.',
      location: 'Área de cuarentena',
      isSystemSeed: true,
      createdAt: nowIso,
      createdBy: 'system',
    },
  ];
}

export function slugifyWarehouseKey(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return cleaned || 'almacen';
}

export function generateWarehouseId(
  name: string,
  suffixSeed = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
): string {
  const slug = slugifyWarehouseKey(name);
  const safeSuffix = suffixSeed
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '')
    .slice(0, 16);
  return `wh-${slug}-${safeSuffix || '01'}`;
}

export function generateWarehouseOperationId(prefix = 'wh-op'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Convierte arreglo o mapa de Firebase RTDB en un listado estable y sanitizado de almacenes.
 */
export function normalizeWarehouses(raw: unknown): WarehouseRecord[] {
  const items: WarehouseRecord[] = [];
  const entries = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.values(raw as Record<string, unknown>)
      : [];

  const seenIds = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<WarehouseRecord>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name || seenIds.has(id)) continue;
    seenIds.add(id);
    items.push({
      id,
      name,
      type: normalizeWarehouseType(obj.type),
      active: typeof obj.active === 'boolean' ? obj.active : true,
      ...(typeof obj.description === 'string' && obj.description.trim()
        ? { description: obj.description.trim() }
        : {}),
      ...(typeof obj.location === 'string' && obj.location.trim()
        ? { location: obj.location.trim() }
        : {}),
      ...(obj.isSystemSeed === true ? { isSystemSeed: true } : {}),
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt.trim()
          ? obj.createdAt
          : new Date(0).toISOString(),
      ...(typeof obj.createdBy === 'string' && obj.createdBy.trim()
        ? { createdBy: obj.createdBy.trim() }
        : {}),
      ...(typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? { updatedAt: obj.updatedAt }
        : {}),
      ...(typeof obj.updatedBy === 'string' && obj.updatedBy.trim()
        ? { updatedBy: obj.updatedBy.trim() }
        : {}),
      ...(typeof obj.deactivatedAt === 'string' && obj.deactivatedAt.trim()
        ? { deactivatedAt: obj.deactivatedAt }
        : {}),
      ...(typeof obj.deactivatedBy === 'string' && obj.deactivatedBy.trim()
        ? { deactivatedBy: obj.deactivatedBy.trim() }
        : {}),
      ...(typeof obj.clientOperationId === 'string' && obj.clientOperationId.trim()
        ? { clientOperationId: obj.clientOperationId.trim() }
        : {}),
    });
  }

  return items.sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === 'disponible' ? -1 : 1;
    }
    if (a.active !== b.active) {
      return a.active ? -1 : 1;
    }
    return a.name.localeCompare(b.name, 'es');
  });
}

export function normalizeWarehouseMovements(
  raw: unknown,
): WarehouseMovementRecord[] {
  const entries = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.values(raw as Record<string, unknown>)
      : [];

  const result: WarehouseMovementRecord[] = [];
  const seenIds = new Set<string>();
  const validTypes = new Set<WarehouseMovementType>([
    'entrada',
    'salida',
    'transferencia',
    'ajuste',
    'venta',
  ]);

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Partial<WarehouseMovementRecord>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const warehouseId =
      typeof obj.warehouseId === 'string' ? obj.warehouseId.trim() : '';
    const skuId = typeof obj.skuId === 'string' ? obj.skuId.trim() : '';
    const type = obj.type;
    const qty = Math.floor(Number(obj.quantity) || 0);
    if (
      !id ||
      !warehouseId ||
      !skuId ||
      !type ||
      !validTypes.has(type) ||
      qty <= 0 ||
      seenIds.has(id)
    ) {
      continue;
    }
    const rawItems = Array.isArray(obj.items)
      ? obj.items
      : obj.items && typeof obj.items === 'object'
        ? Object.values(obj.items as Record<string, unknown>)
        : [];
    const normalizedItems: WarehouseMovementItemLine[] = [];
    for (const rawLine of rawItems) {
      if (!rawLine || typeof rawLine !== 'object') continue;
      const line = rawLine as Partial<WarehouseMovementItemLine>;
      const lineSkuId = typeof line.skuId === 'string' ? line.skuId.trim() : '';
      const lineQty = Math.floor(Number(line.quantity) || 0);
      if (!lineSkuId || lineQty <= 0) continue;
      normalizedItems.push({
        skuId: lineSkuId,
        ...(typeof line.team === 'string' && line.team.trim()
          ? { team: line.team.trim() }
          : {}),
        modelLabel:
          typeof line.modelLabel === 'string' && line.modelLabel.trim()
            ? line.modelLabel.trim()
            : lineSkuId,
        ...(typeof line.version === 'string' && line.version.trim()
          ? { version: line.version.trim() }
          : {}),
        size:
          typeof line.size === 'string' && line.size.trim()
            ? line.size.trim()
            : '—',
        quantity: lineQty,
      });
    }

    seenIds.add(id);
    result.push({
      id,
      warehouseId,
      ...(typeof obj.targetWarehouseId === 'string' &&
      obj.targetWarehouseId.trim()
        ? { targetWarehouseId: obj.targetWarehouseId.trim() }
        : {}),
      ...(typeof obj.originWarehouseName === 'string' &&
      obj.originWarehouseName.trim()
        ? { originWarehouseName: obj.originWarehouseName.trim() }
        : {}),
      ...(typeof obj.destinationWarehouseName === 'string' &&
      obj.destinationWarehouseName.trim()
        ? { destinationWarehouseName: obj.destinationWarehouseName.trim() }
        : {}),
      skuId,
      type,
      quantity: qty,
      ...(normalizedItems.length > 0 ? { items: normalizedItems } : {}),
      ...(typeof obj.note === 'string' && obj.note.trim()
        ? { note: obj.note.trim() }
        : {}),
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt.trim()
          ? obj.createdAt
          : new Date(0).toISOString(),
      createdBy:
        typeof obj.createdBy === 'string' && obj.createdBy.trim()
          ? obj.createdBy.trim()
          : 'system',
      clientOperationId:
        typeof obj.clientOperationId === 'string' && obj.clientOperationId.trim()
          ? obj.clientOperationId.trim()
          : id,
    });
  }

  return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Fusiona los almacenes base sin duplicarlos ni sobrescribir ediciones previas.
 */
export function ensureSeededWarehouses(
  existing: readonly WarehouseRecord[] | undefined,
  nowIso = new Date().toISOString(),
): { warehouses: WarehouseRecord[]; addedSeedIds: string[] } {
  const normalized = normalizeWarehouses(existing);
  const byId = new Map<string, WarehouseRecord>();
  for (const wh of normalized) {
    byId.set(wh.id, wh);
  }

  const seeds = buildInitialWarehouses(nowIso);
  const addedSeedIds: string[] = [];
  for (const seed of seeds) {
    if (!byId.has(seed.id)) {
      byId.set(seed.id, seed);
      addedSeedIds.push(seed.id);
    }
  }

  return {
    warehouses: normalizeWarehouses(Array.from(byId.values())),
    addedSeedIds,
  };
}

/**
 * Construye un mapa rápido `warehouseId -> WarehouseType`.
 */
export function buildWarehouseTypeMap(
  warehouses?: readonly WarehouseRecord[],
): Map<string, WarehouseType> {
  const map = new Map<string, WarehouseType>();
  map.set(DEFAULT_AVAILABLE_WAREHOUSE_ID, 'disponible');
  map.set(DEFAULT_NON_MOVABLE_WAREHOUSE_ID, 'no_movilizable');
  for (const wh of warehouses ?? []) {
    if (wh && typeof wh.id === 'string' && wh.id.trim()) {
      map.set(wh.id.trim(), normalizeWarehouseType(wh.type));
    }
  }
  return map;
}

export interface SkuStockSegregation {
  totalStock: number;
  sellableStock: number;
  nonMovableStock: number;
  hasWarehouseBreakdown: boolean;
}

/**
 * Calcula la segregación exacta entre stock comercializable ('disponible') y stock aislado
 * ('no_movilizable') para un SKU, evitando doble conteo y preservando compatibilidad total
 * con ítems legacy sin `stockByWarehouse`.
 */
export function computeSkuStockSegregation(
  item: Pick<InventoryItem, 'stock' | 'stockByWarehouse'> | null | undefined,
  warehouses?: readonly WarehouseRecord[],
): SkuStockSegregation {
  if (!item) {
    return {
      totalStock: 0,
      sellableStock: 0,
      nonMovableStock: 0,
      hasWarehouseBreakdown: false,
    };
  }

  const rawTotal = Number.isFinite(item.stock) ? Math.max(0, Math.floor(item.stock)) : 0;
  const map = item.stockByWarehouse;
  if (!map || typeof map !== 'object') {
    return {
      totalStock: rawTotal,
      sellableStock: rawTotal,
      nonMovableStock: 0,
      hasWarehouseBreakdown: false,
    };
  }

  const entries = Object.entries(map).filter(
    ([k, v]) => k.trim().length > 0 && Number.isFinite(Number(v)),
  );
  if (entries.length === 0) {
    return {
      totalStock: rawTotal,
      sellableStock: rawTotal,
      nonMovableStock: 0,
      hasWarehouseBreakdown: false,
    };
  }

  const typeMap = buildWarehouseTypeMap(warehouses);
  let sellable = 0;
  let nonMovable = 0;

  for (const [warehouseId, qtyRaw] of entries) {
    const qty = Math.max(0, Math.floor(Number(qtyRaw) || 0));
    if (qty === 0) continue;
    const type = typeMap.get(warehouseId.trim()) ?? 'disponible';
    if (type === 'no_movilizable') {
      nonMovable += qty;
    } else {
      sellable += qty;
    }
  }

  // Si un SKU tiene total físico mayor a la suma desglosada por migración parcial,
  // la diferencia no asignada permanece en 'disponible' sin duplicar el total.
  const trackedSum = sellable + nonMovable;
  const untracked = Math.max(0, rawTotal - trackedSum);
  const finalSellable = sellable + untracked;
  const finalTotal = Math.max(rawTotal, trackedSum);

  return {
    totalStock: finalTotal,
    sellableStock: finalSellable,
    nonMovableStock: nonMovable,
    hasWarehouseBreakdown: true,
  };
}

/**
 * Stock exclusivamente comercializable ('disponible') para «Registrar Venta» y Catálogo Público.
 * Nunca incluye unidades ubicadas en almacenes 'no_movilizable'.
 */
export function getSellableSkuStock(
  item: Pick<InventoryItem, 'stock' | 'stockByWarehouse'> | null | undefined,
  warehouses?: readonly WarehouseRecord[],
): number {
  return computeSkuStockSegregation(item, warehouses).sellableStock;
}

/**
 * Calcula existencias y si tiene historial para cada almacén (para bloquear desactivación/borrado).
 */
export function computeWarehouseStockSummaries(
  warehouses: readonly WarehouseRecord[],
  inventory: readonly InventoryItem[],
  movements: readonly WarehouseMovementRecord[] = [],
): Record<string, WarehouseStockSummary> {
  const summaries: Record<string, WarehouseStockSummary> = {};
  const historyIds = new Set<string>();

  for (const mov of movements) {
    if (mov.warehouseId) historyIds.add(mov.warehouseId);
    if (mov.targetWarehouseId) historyIds.add(mov.targetWarehouseId);
  }

  for (const wh of warehouses) {
    summaries[wh.id] = {
      warehouseId: wh.id,
      totalUnits: 0,
      skuCount: 0,
      hasHistory: historyIds.has(wh.id),
    };
  }

  for (const item of inventory) {
    const rawTotal = Number.isFinite(item.stock)
      ? Math.max(0, Math.floor(item.stock))
      : 0;
    const map = item.stockByWarehouse;
    if (map && typeof map === 'object' && Object.keys(map).length > 0) {
      let tracked = 0;
      for (const [whId, qtyRaw] of Object.entries(map)) {
        const qty = Math.max(0, Math.floor(Number(qtyRaw) || 0));
        if (qty <= 0) continue;
        tracked += qty;
        if (summaries[whId]) {
          summaries[whId].totalUnits += qty;
          summaries[whId].skuCount += 1;
          summaries[whId].hasHistory = true;
        }
      }
      // Stock heredado aún no asignado se refleja en Almacén Principal
      const remainder = Math.max(0, rawTotal - tracked);
      if (remainder > 0 && summaries[DEFAULT_AVAILABLE_WAREHOUSE_ID]) {
        summaries[DEFAULT_AVAILABLE_WAREHOUSE_ID].totalUnits += remainder;
        summaries[DEFAULT_AVAILABLE_WAREHOUSE_ID].skuCount += 1;
      }
    } else if (rawTotal > 0 && summaries[DEFAULT_AVAILABLE_WAREHOUSE_ID]) {
      summaries[DEFAULT_AVAILABLE_WAREHOUSE_ID].totalUnits += rawTotal;
      summaries[DEFAULT_AVAILABLE_WAREHOUSE_ID].skuCount += 1;
    }
  }

  return summaries;
}

/**
 * Obtiene las unidades de un SKU dentro de un almacén específico (compatibilidad legacy incluida).
 */
export function getSkuStockInWarehouse(
  item: Pick<InventoryItem, 'stock' | 'stockByWarehouse'>,
  warehouseId: string,
): number {
  const rawTotal = Number.isFinite(item.stock) ? Math.max(0, Math.floor(item.stock)) : 0;
  const map = item.stockByWarehouse;
  if (!map || typeof map !== 'object' || Object.keys(map).length === 0) {
    return warehouseId === DEFAULT_AVAILABLE_WAREHOUSE_ID ? rawTotal : 0;
  }

  const explicit = Math.max(0, Math.floor(Number(map[warehouseId]) || 0));
  if (warehouseId !== DEFAULT_AVAILABLE_WAREHOUSE_ID) {
    return explicit;
  }

  let tracked = 0;
  for (const qtyRaw of Object.values(map)) {
    tracked += Math.max(0, Math.floor(Number(qtyRaw) || 0));
  }
  return explicit + Math.max(0, rawTotal - tracked);
}

/**
 * Devuelve un mapa `stockByWarehouse` inicializado con cualquier stock heredado en `wh-principal`.
 */
export function materializeStockByWarehouse(
  item: Pick<InventoryItem, 'stock' | 'stockByWarehouse'>,
): Record<string, number> {
  const rawTotal = Number.isFinite(item.stock) ? Math.max(0, Math.floor(item.stock)) : 0;
  const next: Record<string, number> = {};
  let tracked = 0;

  if (item.stockByWarehouse && typeof item.stockByWarehouse === 'object') {
    for (const [whId, qtyRaw] of Object.entries(item.stockByWarehouse)) {
      const cleanId = whId.trim();
      const qty = Math.max(0, Math.floor(Number(qtyRaw) || 0));
      if (!cleanId || qty === 0) continue;
      next[cleanId] = qty;
      tracked += qty;
    }
  }

  const untracked = Math.max(0, rawTotal - tracked);
  if (untracked > 0) {
    next[DEFAULT_AVAILABLE_WAREHOUSE_ID] =
      (next[DEFAULT_AVAILABLE_WAREHOUSE_ID] ?? 0) + untracked;
  }

  return next;
}

export interface CreateWarehouseValidationInput {
  name: string;
  type: WarehouseType;
  description?: string;
  location?: string;
  clientOperationId?: string;
  nowIso?: string;
}

export function validateAndBuildNewWarehouse(
  input: CreateWarehouseValidationInput,
  existing: readonly WarehouseRecord[],
  actor: ERPUser | null | undefined,
): { ok: true; record: WarehouseRecord; duplicate?: boolean } | { ok: false; error: string } {
  const cleanName = (input.name ?? '').trim();
  if (!cleanName) {
    return { ok: false, error: 'El nombre del almacén es obligatorio.' };
  }
  if (cleanName.length > 80) {
    return {
      ok: false,
      error: 'El nombre del almacén no puede exceder 80 caracteres.',
    };
  }
  const type = normalizeWarehouseType(input.type);
  if (!canManageWarehouseType(actor, type)) {
    return {
      ok: false,
      error:
        type === 'no_movilizable'
          ? WAREHOUSE_RBAC_ERROR
          : 'Acceso denegado: se requieren permisos de administrador para crear almacenes.',
    };
  }

  // Idempotencia por clientOperationId
  const opId = input.clientOperationId?.trim();
  if (opId) {
    const existingByOp = existing.find((w) => w.clientOperationId === opId);
    if (existingByOp) {
      return { ok: true, record: existingByOp, duplicate: true };
    }
  }

  // Evitar nombres duplicados (sin distinguir mayúsculas/minúsculas)
  const lowerName = cleanName.toLowerCase();
  const duplicateName = existing.find(
    (w) => w.name.trim().toLowerCase() === lowerName,
  );
  if (duplicateName) {
    return {
      ok: false,
      error: `Ya existe un almacén llamado "${duplicateName.name}".`,
    };
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const record: WarehouseRecord = {
    id: generateWarehouseId(cleanName),
    name: cleanName,
    type,
    active: true,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...(input.location?.trim() ? { location: input.location.trim() } : {}),
    createdAt: nowIso,
    createdBy: actor?.email || actor?.name || 'unknown',
    ...(opId ? { clientOperationId: opId } : {}),
  };

  return { ok: true, record };
}

export interface UpdateWarehouseValidationInput {
  id?: string; // Si se intenta cambiar, se rechaza explícitamente
  name?: string;
  type?: WarehouseType;
  active?: boolean;
  description?: string;
  location?: string;
  nowIso?: string;
}

export function validateAndApplyWarehouseUpdate(
  existing: WarehouseRecord,
  patch: UpdateWarehouseValidationInput,
  allWarehouses: readonly WarehouseRecord[],
  summary: WarehouseStockSummary | undefined,
  actor: ERPUser | null | undefined,
): { ok: true; record: WarehouseRecord } | { ok: false; error: string } {
  // ID inmutable
  if (patch.id !== undefined && patch.id.trim() !== existing.id) {
    return {
      ok: false,
      error: 'El ID del almacén es inmutable y no puede modificarse.',
    };
  }

  const nextType =
    patch.type !== undefined ? normalizeWarehouseType(patch.type) : existing.type;

  // Validar RBAC sobre tipo actual y nuevo tipo
  if (existing.type === 'no_movilizable' || nextType === 'no_movilizable') {
    if (!isRestrictedWarehouseAdmin(actor)) {
      return { ok: false, error: WAREHOUSE_RBAC_ERROR };
    }
  } else if (!canManageWarehouseType(actor, existing.type)) {
    return {
      ok: false,
      error: 'Acceso denegado: no tienes permisos para editar almacenes.',
    };
  }

  const totalUnits = summary?.totalUnits ?? 0;
  const hasHistory = summary?.hasHistory ?? false;

  if (nextType !== existing.type && (totalUnits > 0 || hasHistory)) {
    return {
      ok: false,
      error:
        'No se puede cambiar el tipo de un almacén con stock o historial asociado.',
    };
  }

  const nextActive =
    patch.active !== undefined ? Boolean(patch.active) : existing.active;
  if (!nextActive && existing.active && totalUnits > 0) {
    return {
      ok: false,
      error: `No se puede desactivar "${existing.name}" porque aún tiene ${totalUnits} ${totalUnits === 1 ? 'unidad' : 'unidades'} en stock.`,
    };
  }

  const nextName =
    patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) {
    return { ok: false, error: 'El nombre del almacén es obligatorio.' };
  }
  if (nextName.length > 80) {
    return {
      ok: false,
      error: 'El nombre del almacén no puede exceder 80 caracteres.',
    };
  }

  const lowerName = nextName.toLowerCase();
  const collision = allWarehouses.find(
    (w) => w.id !== existing.id && w.name.trim().toLowerCase() === lowerName,
  );
  if (collision) {
    return {
      ok: false,
      error: `Ya existe otro almacén llamado "${collision.name}".`,
    };
  }

  const nowIso = patch.nowIso ?? new Date().toISOString();
  const actorLabel = actor?.email || actor?.name || 'unknown';
  const nextDescription =
    patch.description !== undefined ? patch.description.trim() : existing.description;
  const nextLocation =
    patch.location !== undefined ? patch.location.trim() : existing.location;

  const updated: WarehouseRecord = {
    ...existing,
    id: existing.id, // inmutable
    name: nextName,
    type: nextType,
    active: nextActive,
    updatedAt: nowIso,
    updatedBy: actorLabel,
  };

  if (nextDescription) updated.description = nextDescription;
  else delete updated.description;

  if (nextLocation) updated.location = nextLocation;
  else delete updated.location;

  if (!nextActive && existing.active) {
    updated.deactivatedAt = nowIso;
    updated.deactivatedBy = actorLabel;
  } else if (nextActive && !existing.active) {
    delete updated.deactivatedAt;
    delete updated.deactivatedBy;
  }

  return { ok: true, record: updated };
}

export interface PlanWarehouseStockMovementInput {
  item: InventoryItem;
  sourceWarehouse: WarehouseRecord;
  targetWarehouse?: WarehouseRecord;
  type: WarehouseMovementType;
  quantity: number;
  note?: string;
  actor: ERPUser | null | undefined;
  clientOperationId: string;
  nowIso?: string;
}

/**
 * Planificador puro y atómico para entradas, salidas, transferencias o ajustes de stock por almacén.
 * Garantiza RBAC, stock no negativo, integridad con `item.stock` y clave de idempotencia.
 */
export function planWarehouseStockMovement(
  input: PlanWarehouseStockMovementInput,
):
  | {
      ok: true;
      updatedItem: InventoryItem;
      movement: WarehouseMovementRecord;
    }
  | { ok: false; error: string } {
  const { item, sourceWarehouse, targetWarehouse, type, actor } = input;
  const opId = input.clientOperationId.trim();
  if (!opId) {
    return { ok: false, error: 'Falta clave única de idempotencia.' };
  }

  if (!canMoveWarehouseStock(actor, sourceWarehouse, targetWarehouse)) {
    const touchesRestricted =
      sourceWarehouse.type === 'no_movilizable' ||
      targetWarehouse?.type === 'no_movilizable';
    return {
      ok: false,
      error: touchesRestricted
        ? WAREHOUSE_RBAC_ERROR
        : 'Acceso denegado: no tienes permisos para movilizar stock.',
    };
  }

  if (!sourceWarehouse.active) {
    return {
      ok: false,
      error: `El almacén "${sourceWarehouse.name}" está inactivo.`,
    };
  }

  const qty = Math.floor(Number(input.quantity) || 0);
  if (!Number.isFinite(qty) || qty <= 0) {
    return {
      ok: false,
      error: 'La cantidad debe ser un número entero mayor a 0.',
    };
  }

  const stockMap = materializeStockByWarehouse(item);
  const currentSourceQty = stockMap[sourceWarehouse.id] ?? 0;

  let nextTotalStock = Math.max(0, Math.floor(Number(item.stock) || 0));

  if (type === 'transferencia') {
    if (!targetWarehouse) {
      return {
        ok: false,
        error: 'Selecciona un almacén de destino para transferir.',
      };
    }
    if (!targetWarehouse.active) {
      return {
        ok: false,
        error: `El almacén de destino "${targetWarehouse.name}" está inactivo.`,
      };
    }
    if (targetWarehouse.id === sourceWarehouse.id) {
      return {
        ok: false,
        error: 'El almacén de origen y destino deben ser distintos.',
      };
    }
    if (currentSourceQty < qty) {
      return {
        ok: false,
        error: `Stock insuficiente en "${sourceWarehouse.name}": disponible ${currentSourceQty}, solicitado ${qty}.`,
      };
    }
    stockMap[sourceWarehouse.id] = currentSourceQty - qty;
    if (stockMap[sourceWarehouse.id] === 0) {
      delete stockMap[sourceWarehouse.id];
    }
    stockMap[targetWarehouse.id] = (stockMap[targetWarehouse.id] ?? 0) + qty;
    // En transferencia interna, el stock físico total permanece exacto (cero doble conteo)
    nextTotalStock = Object.values(stockMap).reduce((s, v) => s + v, 0);
  } else if (type === 'entrada') {
    stockMap[sourceWarehouse.id] = currentSourceQty + qty;
    nextTotalStock = Object.values(stockMap).reduce((s, v) => s + v, 0);
  } else if (type === 'salida' || type === 'venta') {
    if (currentSourceQty < qty) {
      return {
        ok: false,
        error: `Stock insuficiente en "${sourceWarehouse.name}": disponible ${currentSourceQty}, solicitado ${qty}.`,
      };
    }
    stockMap[sourceWarehouse.id] = currentSourceQty - qty;
    if (stockMap[sourceWarehouse.id] === 0) {
      delete stockMap[sourceWarehouse.id];
    }
    nextTotalStock = Object.values(stockMap).reduce((s, v) => s + v, 0);
  } else if (type === 'ajuste') {
    // Ajuste fija el conteo exacto en ese almacén (qty >= 1; para dejar en 0 usar salida)
    stockMap[sourceWarehouse.id] = qty;
    nextTotalStock = Object.values(stockMap).reduce((s, v) => s + v, 0);
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const movement: WarehouseMovementRecord = {
    id: `wmov-${opId}`,
    warehouseId: sourceWarehouse.id,
    ...(targetWarehouse ? { targetWarehouseId: targetWarehouse.id } : {}),
    skuId: item.id,
    type,
    quantity: qty,
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    createdAt: nowIso,
    createdBy: actor?.email || actor?.name || 'unknown',
    clientOperationId: opId,
  };

  return {
    ok: true,
    updatedItem: {
      ...item,
      stock: nextTotalStock,
      stockByWarehouse: stockMap,
    },
    movement,
  };
}

// ---------------------------------------------------------------------------
// Fase 3: Trazabilidad obligatoria y filtros globales por almacén / ubicación
// ---------------------------------------------------------------------------

import type { AppState, PurchaseBatchRecord, SaleLineItem, SaleRecord } from '../types/erp';

export const ALL_WAREHOUSES_FILTER_VALUE = 'Todos';

export function isAllWarehousesFilter(value: string | null | undefined): boolean {
  const clean = typeof value === 'string' ? value.trim() : '';
  return !clean || clean === ALL_WAREHOUSES_FILTER_VALUE || clean === 'all';
}

export function resolveEffectiveWarehouses(
  warehouses?: readonly WarehouseRecord[],
): WarehouseRecord[] {
  return ensureSeededWarehouses(warehouses).warehouses;
}

export function resolveWarehouseById(
  warehouseId: string | null | undefined,
  warehouses?: readonly WarehouseRecord[],
): WarehouseRecord | undefined {
  const cleanId = typeof warehouseId === 'string' ? warehouseId.trim() : '';
  if (!cleanId) return undefined;
  return resolveEffectiveWarehouses(warehouses).find((w) => w.id === cleanId);
}

export function resolveWarehouseName(
  warehouseId: string | null | undefined,
  warehouses?: readonly WarehouseRecord[],
  fallback = 'Almacén Principal',
): string {
  const cleanId = typeof warehouseId === 'string' ? warehouseId.trim() : '';
  if (!cleanId) return fallback;
  const found = resolveWarehouseById(cleanId, warehouses);
  if (found) return found.name;
  if (cleanId === DEFAULT_AVAILABLE_WAREHOUSE_ID) return 'Almacén Principal';
  if (cleanId === DEFAULT_NON_MOVABLE_WAREHOUSE_ID) {
    return 'Almacén de Dañados / Mermas';
  }
  return cleanId;
}

export interface AvailableOriginWarehouseOption {
  warehouse: WarehouseRecord;
  stock: number;
}

/**
 * Almacenes de origen elegibles para una venta:
 * únicamente activos, de tipo 'disponible', y con stock > 0 para ese SKU.
 */
export function getAvailableOriginWarehousesForSku(
  item: Pick<InventoryItem, 'stock' | 'stockByWarehouse'> | null | undefined,
  warehouses?: readonly WarehouseRecord[],
): AvailableOriginWarehouseOption[] {
  if (!item) return [];
  const list = resolveEffectiveWarehouses(warehouses);
  const options: AvailableOriginWarehouseOption[] = [];
  for (const wh of list) {
    if (!wh.active || wh.type !== 'disponible') continue;
    const stock = getSkuStockInWarehouse(item, wh.id);
    if (stock > 0) {
      options.push({ warehouse: wh, stock });
    }
  }
  return options;
}

/**
 * Devuelve el ID del almacén de origen sugerido por defecto para un SKU:
 * prioriza `wh-principal` si tiene stock > 0, o el primer almacén disponible con existencias.
 */
export function getDefaultOriginWarehouseId(
  item: Pick<InventoryItem, 'stock' | 'stockByWarehouse'> | null | undefined,
  warehouses?: readonly WarehouseRecord[],
): string {
  const options = getAvailableOriginWarehousesForSku(item, warehouses);
  if (options.length === 0) return '';
  const principal = options.find(
    (o) => o.warehouse.id === DEFAULT_AVAILABLE_WAREHOUSE_ID,
  );
  return principal ? principal.warehouse.id : options[0].warehouse.id;
}

/**
 * Almacenes activos elegibles como destino en Compras / Recepción.
 * Si el actor no es `jesusalbertocesararanda@gmail.com`, los almacenes 'no_movilizable' se excluyen.
 */
export function getActiveDestinationWarehouses(
  warehouses?: readonly WarehouseRecord[],
  actor?: ERPUser | string | null,
): WarehouseRecord[] {
  const canUseRestricted = isRestrictedWarehouseAdmin(actor);
  return resolveEffectiveWarehouses(warehouses).filter((wh) => {
    if (!wh.active) return false;
    if (wh.type === 'no_movilizable' && !canUseRestricted) return false;
    return true;
  });
}

export interface WarehouseFilterOption {
  id: string;
  name: string;
  type: WarehouseType;
  active: boolean;
  label: string;
}

export function getWarehouseFilterOptions(
  warehouses?: readonly WarehouseRecord[],
): WarehouseFilterOption[] {
  return resolveEffectiveWarehouses(warehouses).map((wh) => ({
    id: wh.id,
    name: wh.name,
    type: wh.type,
    active: wh.active,
    label:
      wh.type === 'no_movilizable'
        ? `${wh.name} (No movilizable)`
        : !wh.active
          ? `${wh.name} (Inactivo)`
          : wh.name,
  }));
}

export function resolveSaleLineOriginWarehouseId(
  line: Pick<SaleLineItem, 'originWarehouseId'>,
): string {
  return line.originWarehouseId?.trim() || DEFAULT_AVAILABLE_WAREHOUSE_ID;
}

export function resolveSaleOriginWarehouseIds(
  sale: Pick<SaleRecord, 'items'>,
): string[] {
  const ids = new Set<string>();
  if (sale.items && sale.items.length > 0) {
    for (const line of sale.items) {
      ids.add(resolveSaleLineOriginWarehouseId(line));
    }
  } else {
    ids.add(DEFAULT_AVAILABLE_WAREHOUSE_ID);
  }
  return Array.from(ids);
}

export function doesSaleMatchWarehouse(
  sale: Pick<SaleRecord, 'items'>,
  warehouseFilter: string | null | undefined,
): boolean {
  if (isAllWarehousesFilter(warehouseFilter)) return true;
  const targetId = warehouseFilter!.trim();
  return resolveSaleOriginWarehouseIds(sale).includes(targetId);
}

export function resolveBatchDestinationWarehouseId(
  batch: Pick<PurchaseBatchRecord, 'destinationWarehouseId' | 'status'>,
): string {
  const clean = batch.destinationWarehouseId?.trim();
  if (clean) return clean;
  // Lotes históricos ya recibidos se atribuyen a Almacén Principal
  return batch.status === 'RECIBIDO EN BODEGA'
    ? DEFAULT_AVAILABLE_WAREHOUSE_ID
    : '';
}

export function doesBatchMatchWarehouse(
  batch: Pick<PurchaseBatchRecord, 'destinationWarehouseId' | 'status'>,
  warehouseFilter: string | null | undefined,
): boolean {
  if (isAllWarehousesFilter(warehouseFilter)) return true;
  const targetId = warehouseFilter!.trim();
  const batchWh = resolveBatchDestinationWarehouseId(batch);
  return batchWh === targetId;
}

export function doesInventoryItemMatchWarehouse(
  item: Pick<InventoryItem, 'stock' | 'stockByWarehouse'>,
  warehouseFilter: string | null | undefined,
): boolean {
  if (isAllWarehousesFilter(warehouseFilter)) return true;
  return getSkuStockInWarehouse(item, warehouseFilter!.trim()) > 0;
}

/**
 * Devuelve una proyección de `AppState` acotada a un almacén específico sin mutar el estado
 * original ni duplicar unidades/ingresos en ventas multi-almacén.
 * Cuando el filtro es `'Todos'` o vacío, devuelve exactamente la misma referencia `state`.
 */
export function getFilteredStateForWarehouse(
  state: AppState,
  warehouseFilter: string | null | undefined,
): AppState {
  if (isAllWarehousesFilter(warehouseFilter)) {
    return state;
  }
  const targetId = warehouseFilter!.trim();

  const filteredInventory: InventoryItem[] = [];
  for (const item of state.inventory ?? []) {
    const whStock = getSkuStockInWarehouse(item, targetId);
    if (whStock > 0) {
      filteredInventory.push({
        ...item,
        stock: whStock,
      });
    }
  }

  const filteredSales: SaleRecord[] = [];
  for (const sale of state.sales ?? []) {
    if (sale.items && sale.items.length > 0) {
      const matchingLines = sale.items.filter(
        (line) => resolveSaleLineOriginWarehouseId(line) === targetId,
      );
      if (matchingLines.length === 0) continue;
      if (matchingLines.length === sale.items.length) {
        filteredSales.push(sale);
        continue;
      }
      // Venta multi-almacén: proyectar únicamente las líneas de este almacén sin doble conteo
      const sliceUnits = matchingLines.reduce(
        (acc, l) => acc + Math.max(0, Math.floor(Number(l.quantity) || 0)),
        0,
      );
      const sliceRevenue =
        Math.round(
          (matchingLines.reduce(
            (acc, l) => acc + (Number(l.subtotal) || 0),
            0,
          ) +
            Number.EPSILON) *
            100,
        ) / 100;
      const sliceCogs = matchingLines.reduce(
        (acc, l) => acc + (Number(l.totalLineCogs) || 0),
        0,
      );
      const ratio =
        sale.finalPrice > 0
          ? Math.min(1, Math.max(0, sliceRevenue / sale.finalPrice))
          : 0;
      const b = sale.breakdown;
      const scaledBreakdown = b
        ? {
            ...b,
            grossRevenue: Math.round((b.grossRevenue * ratio + Number.EPSILON) * 100) / 100,
            layer1CostRecovery:
              Math.round((b.layer1CostRecovery * ratio + Number.EPSILON) * 100) / 100,
            layer2Commission:
              Math.round((b.layer2Commission * ratio + Number.EPSILON) * 100) / 100,
            netProfit: Math.round((b.netProfit * ratio + Number.EPSILON) * 100) / 100,
            layer3OperatingFund:
              Math.round((b.layer3OperatingFund * ratio + Number.EPSILON) * 100) / 100,
            remainingNetProfit:
              Math.round((b.remainingNetProfit * ratio + Number.EPSILON) * 100) / 100,
            layer4GrowthReinvestment:
              Math.round((b.layer4GrowthReinvestment * ratio + Number.EPSILON) * 100) / 100,
            layer4TotalDividends:
              Math.round((b.layer4TotalDividends * ratio + Number.EPSILON) * 100) / 100,
            partnerSplits: {
              Jesús:
                Math.round(((b.partnerSplits?.Jesús ?? 0) * ratio + Number.EPSILON) * 100) / 100,
              Josué:
                Math.round(((b.partnerSplits?.Josué ?? 0) * ratio + Number.EPSILON) * 100) / 100,
              Gabriel:
                Math.round(((b.partnerSplits?.Gabriel ?? 0) * ratio + Number.EPSILON) * 100) / 100,
            },
          }
        : b;

      filteredSales.push({
        ...sale,
        items: matchingLines,
        quantity: sliceUnits,
        finalPrice: sliceRevenue,
        unitCogs:
          sliceUnits > 0
            ? Math.round((sliceCogs / sliceUnits + Number.EPSILON) * 100) / 100
            : sale.unitCogs,
        ...(sale.paidAmount !== undefined
          ? {
              paidAmount:
                Math.round((sale.paidAmount * ratio + Number.EPSILON) * 100) / 100,
            }
          : {}),
        ...(sale.returnedAmount !== undefined
          ? {
              returnedAmount:
                Math.round((sale.returnedAmount * ratio + Number.EPSILON) * 100) / 100,
            }
          : {}),
        breakdown: scaledBreakdown,
      });
    } else if (targetId === DEFAULT_AVAILABLE_WAREHOUSE_ID) {
      filteredSales.push(sale);
    }
  }

  const filteredBatches = (state.purchaseBatches ?? []).filter((b) =>
    doesBatchMatchWarehouse(b, targetId),
  );
  const filteredPurchases = (state.purchases ?? []).filter((p) => {
    const destId = p.destinationWarehouseId?.trim() || DEFAULT_AVAILABLE_WAREHOUSE_ID;
    return destId === targetId;
  });
  const filteredWarehouseMovements = (state.warehouseMovements ?? []).filter(
    (m) => m.warehouseId === targetId || m.targetWarehouseId === targetId,
  );

  return {
    ...state,
    inventory: filteredInventory,
    sales: filteredSales,
    purchaseBatches: filteredBatches,
    purchases: filteredPurchases,
    warehouseMovements: filteredWarehouseMovements,
  };
}

// ---------------------------------------------------------------------------
// Fase 4: Traslados multi-ítem atómicos entre almacenes (ID 006)
// ---------------------------------------------------------------------------

import type { WarehouseMovementItemLine } from '../types/erp';

export interface TransferLineInput {
  skuId: string;
  quantity: number;
}

export interface PlanMultiItemTransferInput {
  inventory: readonly InventoryItem[];
  sourceWarehouse: WarehouseRecord;
  targetWarehouse: WarehouseRecord;
  lines: readonly TransferLineInput[];
  note?: string;
  actor: ERPUser | null | undefined;
  clientOperationId: string;
  nowIso?: string;
}

/**
 * Almacenes activos elegibles para un traslado en UI según RBAC.
 * Los almacenes 'no_movilizable' solo se muestran a jesusalbertocesararanda@gmail.com.
 */
export function getActiveTransferWarehouses(
  warehouses?: readonly WarehouseRecord[],
  actor?: ERPUser | string | null,
): WarehouseRecord[] {
  const canUseRestricted = isRestrictedWarehouseAdmin(actor);
  return resolveEffectiveWarehouses(warehouses).filter((wh) => {
    if (!wh.active) return false;
    if (wh.type === 'no_movilizable' && !canUseRestricted) return false;
    return true;
  });
}

/**
 * Planificador puro y todo-o-nada para trasladar 1 o varios SKUs entre dos almacenes.
 * Valida RBAC, almacenes activos, origen !== destino, cantidades > 0, demanda acumulada
 * por SKU <= stock disponible en origen (sin stock negativo), y conserva el stock físico total exacto.
 */
export function planMultiItemWarehouseTransfer(
  input: PlanMultiItemTransferInput,
):
  | {
      ok: true;
      updatedInventory: InventoryItem[];
      updatedItems: InventoryItem[];
      movement: WarehouseMovementRecord;
    }
  | { ok: false; error: string } {
  const { inventory, sourceWarehouse, targetWarehouse, lines, actor } = input;
  const opId = (input.clientOperationId ?? '').trim();
  if (!opId) {
    return { ok: false, error: 'Falta clave única de idempotencia (clientOperationId).' };
  }

  if (!canMoveWarehouseStock(actor, sourceWarehouse, targetWarehouse)) {
    const touchesRestricted =
      sourceWarehouse.type === 'no_movilizable' ||
      targetWarehouse.type === 'no_movilizable';
    return {
      ok: false,
      error: touchesRestricted
        ? WAREHOUSE_RBAC_ERROR
        : 'Acceso denegado: no tienes permisos para trasladar stock entre almacenes.',
    };
  }

  if (!sourceWarehouse.active) {
    return {
      ok: false,
      error: `El almacén de origen "${sourceWarehouse.name}" está inactivo.`,
    };
  }
  if (!targetWarehouse.active) {
    return {
      ok: false,
      error: `El almacén de destino "${targetWarehouse.name}" está inactivo.`,
    };
  }
  if (sourceWarehouse.id === targetWarehouse.id) {
    return {
      ok: false,
      error: 'El almacén de origen y el de destino deben ser distintos.',
    };
  }

  if (!lines || lines.length === 0) {
    return {
      ok: false,
      error: 'Agrega al menos un producto/talla para realizar el traslado.',
    };
  }

  // Acumular demanda por SKU para impedir bypass con líneas duplicadas
  const demandBySku = new Map<string, number>();
  const skuOrder: string[] = [];
  for (const line of lines) {
    const skuId = (line.skuId ?? '').trim();
    if (!skuId) {
      return { ok: false, error: 'Hay una línea de traslado sin producto seleccionado.' };
    }
    const rawQty = Number(line.quantity);
    if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty <= 0) {
      return {
        ok: false,
        error: 'Cada cantidad a trasladar debe ser un número entero mayor a 0.',
      };
    }
    if (!demandBySku.has(skuId)) {
      skuOrder.push(skuId);
      demandBySku.set(skuId, rawQty);
    } else {
      demandBySku.set(skuId, (demandBySku.get(skuId) ?? 0) + rawQty);
    }
  }

  const itemIndexById = new Map<string, number>();
  inventory.forEach((item, idx) => {
    if (item?.id) itemIndexById.set(item.id, idx);
  });

  // Validación previa completa antes de mutar cualquier ítem (todo-o-nada)
  const nextInventory = [...inventory];
  const updatedItems: InventoryItem[] = [];
  const movementLines: WarehouseMovementItemLine[] = [];
  let totalUnits = 0;

  for (const skuId of skuOrder) {
    const idx = itemIndexById.get(skuId);
    if (idx === undefined) {
      return {
        ok: false,
        error: `El producto (${skuId}) no existe en el inventario.`,
      };
    }
    const currentItem = inventory[idx];
    const qty = demandBySku.get(skuId) ?? 0;
    const stockMap = materializeStockByWarehouse(currentItem);
    const availableInOrigin = stockMap[sourceWarehouse.id] ?? 0;

    if (availableInOrigin < qty) {
      return {
        ok: false,
        error: `Stock insuficiente en "${sourceWarehouse.name}" para ${currentItem.model} (Talla ${currentItem.size}): disponible ${availableInOrigin}, solicitado ${qty}.`,
      };
    }

    const nextSourceQty = availableInOrigin - qty;
    if (nextSourceQty === 0) {
      delete stockMap[sourceWarehouse.id];
    } else {
      stockMap[sourceWarehouse.id] = nextSourceQty;
    }
    stockMap[targetWarehouse.id] = (stockMap[targetWarehouse.id] ?? 0) + qty;

    const nextTotalStock = Object.values(stockMap).reduce((s, v) => s + v, 0);
    const updatedItem: InventoryItem = {
      ...currentItem,
      stock: nextTotalStock,
      stockByWarehouse: stockMap,
    };

    nextInventory[idx] = updatedItem;
    updatedItems.push(updatedItem);
    movementLines.push({
      skuId: currentItem.id,
      team: currentItem.team,
      modelLabel: currentItem.model,
      version: currentItem.version,
      size: currentItem.size,
      quantity: qty,
    });
    totalUnits += qty;
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const cleanNote = input.note?.trim();
  const movement: WarehouseMovementRecord = {
    id: `wmov-${opId}`,
    warehouseId: sourceWarehouse.id,
    targetWarehouseId: targetWarehouse.id,
    originWarehouseName: sourceWarehouse.name,
    destinationWarehouseName: targetWarehouse.name,
    skuId: movementLines[0].skuId,
    type: 'transferencia',
    quantity: totalUnits,
    items: movementLines,
    ...(cleanNote ? { note: cleanNote } : {}),
    createdAt: nowIso,
    createdBy: actor?.name?.trim() || actor?.email?.trim() || 'unknown',
    clientOperationId: opId,
  };

  return {
    ok: true,
    updatedInventory: nextInventory,
    updatedItems,
    movement,
  };
}


