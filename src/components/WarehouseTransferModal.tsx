import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronDown,
  Lock,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppState,
  InventoryItem,
  WarehouseMovementRecord,
} from '../types/erp';
import type { ERPUser } from '../utils/auth';
import {
  compareJerseySizes,
  doesItemMatchTeamFilter,
  normalizeCanonicalTeam,
  normalizeVersionDisplay,
} from '../utils/finance';
import {
  getActiveTransferWarehouses,
  getSkuStockInWarehouse,
  isRestrictedWarehouseAdmin,
  type TransferLineInput,
} from '../utils/warehouses';

interface TransferModelCardGroup {
  groupKey: string;
  model: string;
  version: string;
  canonicalTeam: string;
  sizeItems: Array<{
    item: InventoryItem;
    availableStock: number;
  }>;
}

const CORE_TEAM_FILTERS = [
  'Todos',
  'Real Madrid',
  'Barcelona',
  'Manchester City',
  'PSG',
  'Selecciones',
] as const;

export interface WarehouseTransferModalProps {
  isOpen: boolean;
  state: AppState;
  currentUser?: ERPUser | null;
  onClose: () => void;
  onSubmitTransfer: (params: {
    sourceWarehouseId: string;
    targetWarehouseId: string;
    lines: readonly TransferLineInput[];
    note?: string;
    clientOperationId: string;
  }) => Promise<{
    ok: boolean;
    duplicate?: boolean;
    movement?: WarehouseMovementRecord;
    error?: string;
  }>;
  onSuccess: (movement: WarehouseMovementRecord, duplicate?: boolean) => void;
}

function makeOperationId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `tr-${Date.now()}-${rand}`;
}

export function WarehouseTransferModal({
  isOpen,
  state,
  currentUser,
  onClose,
  onSubmitTransfer,
  onSuccess,
}: WarehouseTransferModalProps) {
  const eligibleWarehouses = useMemo(
    () => getActiveTransferWarehouses(state.warehouses, currentUser),
    [state.warehouses, currentUser],
  );
  const canUseRestricted = isRestrictedWarehouseAdmin(currentUser);

  const [sourceWarehouseId, setSourceWarehouseId] = useState('');
  const [targetWarehouseId, setTargetWarehouseId] = useState('');
  const [selectedQtyBySku, setSelectedQtyBySku] = useState<
    Record<string, string>
  >({});
  const [editingSkuId, setEditingSkuId] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [selectedTeamFilter, setSelectedTeamFilter] = useState<string>('Todos');
  const [teamsDropdownOpen, setTeamsDropdownOpen] = useState(false);
  const [originAdjustNotice, setOriginAdjustNotice] = useState<string | null>(
    null,
  );
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const opIdRef = useRef<string>('');
  const submittingLockRef = useRef(false);
  const inlineQtyInputRef = useRef<HTMLInputElement | null>(null);

  // Reiniciar el borrador cada vez que se abre el modal
  useEffect(() => {
    if (!isOpen) return;
    const defaultOrigin = eligibleWarehouses[0]?.id ?? '';
    const defaultDest =
      eligibleWarehouses.find((w) => w.id !== defaultOrigin)?.id ?? '';
    setSourceWarehouseId(defaultOrigin);
    setTargetWarehouseId(defaultDest);
    setSelectedQtyBySku({});
    setEditingSkuId(null);
    setModelSearch('');
    setSelectedTeamFilter('Todos');
    setTeamsDropdownOpen(false);
    setOriginAdjustNotice(null);
    setNote('');
    setError(null);
    setIsSubmitting(false);
    submittingLockRef.current = false;
    opIdRef.current = makeOperationId();
  }, [isOpen, eligibleWarehouses]);

  // Enfocar automáticamente la casilla compacta de cantidad al editar
  useEffect(() => {
    if (!editingSkuId) return;
    const frame = requestAnimationFrame(() => {
      const el = inlineQtyInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [editingSkuId]);

  // SKUs con stock disponible en el almacén de origen seleccionado
  const availableSkus = useMemo(() => {
    if (!sourceWarehouseId) return [];
    return (state.inventory ?? [])
      .map((item) => ({
        item,
        stockInOrigin: getSkuStockInWarehouse(item, sourceWarehouseId),
      }))
      .filter((entry) => entry.stockInOrigin > 0)
      .sort((a, b) => {
        const cmpModel = a.item.model.localeCompare(b.item.model);
        if (cmpModel !== 0) return cmpModel;
        const cmpVer = normalizeVersionDisplay(a.item.version).localeCompare(
          normalizeVersionDisplay(b.item.version),
        );
        if (cmpVer !== 0) return cmpVer;
        return compareJerseySizes(a.item.size, b.item.size);
      });
  }, [state.inventory, sourceWarehouseId]);

  const skuEntryMap = useMemo(() => {
    const map = new Map<
      string,
      { item: InventoryItem; stockInOrigin: number }
    >();
    for (const entry of availableSkus) {
      map.set(entry.item.id, entry);
    }
    return map;
  }, [availableSkus]);

  const inventoryById = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of state.inventory ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [state.inventory]);

  const teamFilterOptions = useMemo(() => {
    const extras = new Set<string>();
    const coreSet = new Set<string>(CORE_TEAM_FILTERS);
    for (const { item } of availableSkus) {
      const canonical = normalizeCanonicalTeam(item.team, item.model);
      if (canonical && !coreSet.has(canonical)) {
        extras.add(canonical);
      }
    }
    return [
      ...CORE_TEAM_FILTERS,
      ...Array.from(extras).sort((a, b) => a.localeCompare(b)),
    ];
  }, [availableSkus]);

  // Si el equipo filtrado ya no existe tras cambiar de almacén de origen, volver a "Todos"
  useEffect(() => {
    if (
      selectedTeamFilter !== 'Todos' &&
      !teamFilterOptions.includes(selectedTeamFilter)
    ) {
      setSelectedTeamFilter('Todos');
    }
  }, [selectedTeamFilter, teamFilterOptions]);

  const filteredSelectorSkus = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return availableSkus.filter(({ item }) => {
      if (!doesItemMatchTeamFilter(item, selectedTeamFilter)) {
        return false;
      }
      if (!q) return true;
      const ver = normalizeVersionDisplay(item.version).toLowerCase();
      const canonicalTeam = normalizeCanonicalTeam(
        item.team,
        item.model,
      ).toLowerCase();
      return (
        item.model.toLowerCase().includes(q) ||
        ver.includes(q) ||
        item.size.toLowerCase().includes(q) ||
        canonicalTeam.includes(q)
      );
    });
  }, [availableSkus, modelSearch, selectedTeamFilter]);

  const groupedModelCards = useMemo((): TransferModelCardGroup[] => {
    const groupsMap = new Map<string, TransferModelCardGroup>();
    for (const { item, stockInOrigin } of filteredSelectorSkus) {
      if (stockInOrigin <= 0) continue;
      const ver = normalizeVersionDisplay(item.version);
      const groupKey = `${item.model.trim().toLowerCase()}::${ver}`;
      let group = groupsMap.get(groupKey);
      if (!group) {
        group = {
          groupKey,
          model: item.model.trim(),
          version: ver,
          canonicalTeam: normalizeCanonicalTeam(item.team, item.model),
          sizeItems: [],
        };
        groupsMap.set(groupKey, group);
      }
      group.sizeItems.push({ item, availableStock: stockInOrigin });
    }
    return Array.from(groupsMap.values()).map((g) => ({
      ...g,
      sizeItems: g.sizeItems.sort((a, b) =>
        compareJerseySizes(a.item.size, b.item.size),
      ),
    }));
  }, [filteredSelectorSkus]);

  const selectedEntries = useMemo(() => {
    const entries: Array<{
      item: InventoryItem;
      availableStock: number;
      qty: number;
      version: string;
    }> = [];
    for (const [skuId, rawQty] of Object.entries(selectedQtyBySku)) {
      const parsed = Math.floor(Number(rawQty) || 0);
      if (parsed <= 0) continue;
      const entry = skuEntryMap.get(skuId);
      if (!entry || entry.stockInOrigin <= 0) continue;
      entries.push({
        item: entry.item,
        availableStock: entry.stockInOrigin,
        qty: Math.min(parsed, entry.stockInOrigin),
        version: normalizeVersionDisplay(entry.item.version),
      });
    }
    return entries.sort((a, b) => {
      const cmpModel = a.item.model.localeCompare(b.item.model);
      if (cmpModel !== 0) return cmpModel;
      const cmpVer = a.version.localeCompare(b.version);
      if (cmpVer !== 0) return cmpVer;
      return compareJerseySizes(a.item.size, b.item.size);
    });
  }, [selectedQtyBySku, skuEntryMap]);

  const totalUnits = useMemo(
    () => selectedEntries.reduce((sum, entry) => sum + entry.qty, 0),
    [selectedEntries],
  );

  // Si cambia el almacén de origen, asegurar destino distinto, recalcular selecciones y avisar
  const handleSourceChange = (nextSourceId: string) => {
    setSourceWarehouseId(nextSourceId);
    setError(null);
    setEditingSkuId(null);
    opIdRef.current = makeOperationId();
    if (nextSourceId && nextSourceId === targetWarehouseId) {
      const alt = eligibleWarehouses.find((w) => w.id !== nextSourceId);
      setTargetWarehouseId(alt?.id ?? '');
    }

    const prevEntries = Object.entries(selectedQtyBySku);
    if (prevEntries.length === 0) {
      setOriginAdjustNotice(null);
      return;
    }

    const nextSelected: Record<string, string> = {};
    const removedLabels: string[] = [];
    const clampedLabels: string[] = [];

    for (const [skuId, rawQty] of prevEntries) {
      const parsedQty = Math.floor(Number(rawQty) || 0);
      if (parsedQty <= 0) continue;
      const item = inventoryById.get(skuId);
      if (!item) continue;
      const availInNext = getSkuStockInWarehouse(item, nextSourceId);
      const label = `${item.model} (${normalizeVersionDisplay(item.version)} · ${item.size})`;
      if (availInNext <= 0) {
        removedLabels.push(label);
      } else if (parsedQty > availInNext) {
        nextSelected[skuId] = String(availInNext);
        clampedLabels.push(`${label}: ${parsedQty} → ${availInNext} disp.`);
      } else {
        nextSelected[skuId] = String(parsedQty);
      }
    }

    setSelectedQtyBySku(nextSelected);

    if (removedLabels.length > 0 || clampedLabels.length > 0) {
      const parts: string[] = [];
      if (removedLabels.length > 0) {
        parts.push(
          `Sin stock en el nuevo origen (retirado${removedLabels.length === 1 ? '' : 's'}): ${removedLabels.join(', ')}.`,
        );
      }
      if (clampedLabels.length > 0) {
        parts.push(`Cantidad ajustada al stock disponible: ${clampedLabels.join(', ')}.`);
      }
      setOriginAdjustNotice(parts.join(' '));
    } else {
      setOriginAdjustNotice(null);
    }
  };

  const handleTargetChange = (nextTargetId: string) => {
    setTargetWarehouseId(nextTargetId);
    setError(null);
    opIdRef.current = makeOperationId();
  };

  const handleToggleSizeSelection = (skuId: string, availableStock: number) => {
    if (availableStock <= 0 || isSubmitting) return;
    setError(null);
    setOriginAdjustNotice(null);
    opIdRef.current = makeOperationId();

    const hasEntry = Object.prototype.hasOwnProperty.call(
      selectedQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(selectedQtyBySku[skuId]) || 0)
      : 0;
    const isCurrentlyActive =
      hasEntry && (parsedExisting > 0 || editingSkuId === skuId);

    if (isCurrentlyActive) {
      setSelectedQtyBySku((prev) => {
        const next = { ...prev };
        delete next[skuId];
        return next;
      });
      setEditingSkuId((prev) => (prev === skuId ? null : prev));
      return;
    }

    setSelectedQtyBySku((prev) => ({
      ...prev,
      [skuId]: '1',
    }));
    setEditingSkuId(null);
  };

  const handleQtyControlTap = (skuId: string, availableStock: number) => {
    if (availableStock <= 0 || isSubmitting) return;
    setError(null);
    setOriginAdjustNotice(null);
    opIdRef.current = makeOperationId();

    const hasEntry = Object.prototype.hasOwnProperty.call(
      selectedQtyBySku,
      skuId,
    );
    const parsedExisting = hasEntry
      ? Math.floor(Number(selectedQtyBySku[skuId]) || 0)
      : 0;

    if (!hasEntry || parsedExisting <= 0) {
      setSelectedQtyBySku((prev) => ({
        ...prev,
        [skuId]: '1',
      }));
      setEditingSkuId(null);
      return;
    }

    setEditingSkuId(skuId);
  };

  const handleStepSelectedQty = (
    skuId: string,
    delta: number,
    availableStock: number,
  ) => {
    if (isSubmitting || availableStock <= 0) return;
    setError(null);
    setOriginAdjustNotice(null);
    opIdRef.current = makeOperationId();

    setSelectedQtyBySku((prev) => {
      const current = Math.floor(Number(prev[skuId]) || 0);
      const nextQty = Math.min(current + delta, availableStock);
      if (nextQty <= 0) {
        const next = { ...prev };
        delete next[skuId];
        return next;
      }
      return {
        ...prev,
        [skuId]: String(nextQty),
      };
    });
    setEditingSkuId((prev) => (prev === skuId ? null : prev));
  };

  const handleRemoveSelectedSku = (skuId: string) => {
    if (isSubmitting) return;
    setError(null);
    setOriginAdjustNotice(null);
    opIdRef.current = makeOperationId();

    setSelectedQtyBySku((prev) => {
      const next = { ...prev };
      delete next[skuId];
      return next;
    });
    setEditingSkuId((prev) => (prev === skuId ? null : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingLockRef.current || isSubmitting) return;
    setError(null);

    if (!sourceWarehouseId || !targetWarehouseId) {
      setError('Selecciona el almacén de origen y el de destino.');
      return;
    }
    if (sourceWarehouseId === targetWarehouseId) {
      setError('El almacén de origen y el de destino deben ser distintos.');
      return;
    }

    const activeRows = Object.entries(selectedQtyBySku)
      .map(([skuId, quantity]) => ({ skuId, quantity }))
      .filter((r) => {
        const parsed = Math.floor(Number(r.quantity) || 0);
        return parsed > 0;
      });

    if (activeRows.length === 0) {
      setError('Selecciona al menos una franela y talla para trasladar.');
      return;
    }

    const parsedLines: TransferLineInput[] = [];
    const demandBySku = new Map<string, number>();
    for (let i = 0; i < activeRows.length; i++) {
      const r = activeRows[i];
      if (!r.skuId) {
        setError(`Selecciona un producto/talla en la fila ${i + 1}.`);
        return;
      }
      const rawQty = Number(r.quantity);
      if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty <= 0) {
        setError(
          `La cantidad de la fila ${i + 1} debe ser un entero mayor a 0.`,
        );
        return;
      }
      const nextDemand = (demandBySku.get(r.skuId) ?? 0) + rawQty;
      const available = skuEntryMap.get(r.skuId)?.stockInOrigin ?? 0;
      if (nextDemand > available) {
        const label =
          skuEntryMap.get(r.skuId)?.item.model ??
          inventoryById.get(r.skuId)?.model ??
          r.skuId;
        setError(
          `Stock insuficiente en el almacén de origen para "${label}": disponible ${available}, solicitado ${nextDemand}.`,
        );
        return;
      }
      demandBySku.set(r.skuId, nextDemand);
      parsedLines.push({ skuId: r.skuId, quantity: rawQty });
    }

    submittingLockRef.current = true;
    setIsSubmitting(true);
    try {
      const clientOperationId = opIdRef.current || makeOperationId();
      opIdRef.current = clientOperationId;
      const res = await onSubmitTransfer({
        sourceWarehouseId,
        targetWarehouseId,
        lines: parsedLines,
        note: note.trim() || undefined,
        clientOperationId,
      });
      if (!res.ok) {
        setError(res.error || 'No se pudo completar el traslado.');
        return;
      }
      if (res.movement) {
        onSuccess(res.movement, res.duplicate);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Error inesperado al registrar el traslado.',
      );
    } finally {
      submittingLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const destinationOptions = eligibleWarehouses.filter(
    (w) => w.id !== sourceWarehouseId,
  );
  const activeOriginName =
    eligibleWarehouses.find((w) => w.id === sourceWarehouseId)?.name ??
    'almacén de origen';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="warehouse-transfer-modal-title"
      data-testid="warehouse-transfer-modal"
    >
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#0D1526]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
              <ArrowRightLeft className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="warehouse-transfer-modal-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white sm:text-lg"
              >
                Nuevo Traslado entre Almacenes
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Movimiento atómico todo-o-nada · El stock total global no cambia
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Cerrar modal de traslado"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-x-hidden overflow-y-auto px-3 py-3.5 sm:px-5 sm:py-4"
        >
          <div className="space-y-3.5 sm:space-y-4">
            {!canUseRestricted && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Los almacenes no movilizables (dañados/mermas) solo pueden ser
                operados por el administrador principal.
              </div>
            )}

            {eligibleWarehouses.length < 2 ? (
              <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                Necesitas al menos 2 almacenes activos y autorizados para
                registrar un traslado.
              </div>
            ) : (
              <>
                {/* Origen y Destino */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="transfer-origin-wh"
                      className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Almacén de origen *
                    </label>
                    <select
                      id="transfer-origin-wh"
                      data-testid="select-transfer-origin"
                      value={sourceWarehouseId}
                      onChange={(e) => handleSourceChange(e.target.value)}
                      disabled={isSubmitting}
                      required
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
                    >
                      {eligibleWarehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                          {w.type === 'no_movilizable'
                            ? ' (No movilizable)'
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="transfer-dest-wh"
                      className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Almacén de destino *
                    </label>
                    <select
                      id="transfer-dest-wh"
                      data-testid="select-transfer-destination"
                      value={targetWarehouseId}
                      onChange={(e) => handleTargetChange(e.target.value)}
                      disabled={isSubmitting}
                      required
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
                    >
                      {destinationOptions.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                          {w.type === 'no_movilizable'
                            ? ' (No movilizable)'
                            : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {originAdjustNotice && (
                  <div
                    role="status"
                    data-testid="transfer-origin-adjust-notice"
                    className="flex items-start justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300"
                        aria-hidden="true"
                      />
                      <span className="break-words">{originAdjustNotice}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOriginAdjustNotice(null)}
                      aria-label="Ocultar aviso de stock"
                      className="shrink-0 rounded p-0.5 text-amber-700 hover:bg-amber-200/60 dark:text-amber-200 dark:hover:bg-amber-500/20"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Panel selector visual/táctil — Réplica exacta de «1. Seleccionar Franela Disponible» */}
                <section
                  aria-labelledby="transfer-select-item-heading"
                  className="rounded-xl border border-slate-800 bg-[#0D1526] px-2.5 py-3 sm:p-4"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3
                      id="transfer-select-item-heading"
                      className="font-display text-base font-semibold text-white"
                    >
                      Seleccionar Franela Disponible
                    </h3>
                    <span className="truncate text-[11px] font-medium text-slate-400">
                      Origen: {activeOriginName}
                    </span>
                  </div>

                  {availableSkus.length === 0 ? (
                    <div className="mt-3 rounded-lg border border-slate-800 bg-[#080E1C] p-4 text-center text-xs text-slate-300">
                      No hay franelas con stock disponible en este almacén de
                      origen.
                    </div>
                  ) : (
                    <div className="mt-2.5 space-y-2.5 sm:mt-3 sm:space-y-3">
                      {/* Buscador en tiempo real */}
                      <div>
                        <label
                          htmlFor="transfer-model-search"
                          className="sr-only"
                        >
                          Buscar modelo, versión o talla
                        </label>
                        <div className="relative">
                          <Search
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                            aria-hidden="true"
                          />
                          <input
                            id="transfer-model-search"
                            data-testid="transfer-model-search"
                            type="search"
                            value={modelSearch}
                            onChange={(e) => setModelSearch(e.target.value)}
                            disabled={isSubmitting}
                            placeholder="Buscar modelo, versión o talla..."
                            className="min-h-[42px] w-full rounded-lg border border-slate-700 bg-[#070D19] py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-60"
                          />
                        </div>
                      </div>

                      {/* Filtro compacto "Equipos: Todos" + contador de modelos */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            data-testid="btn-toggle-transfer-teams-filter"
                            aria-expanded={teamsDropdownOpen}
                            aria-controls="transfer-team-filter-panel"
                            disabled={isSubmitting}
                            onClick={() =>
                              setTeamsDropdownOpen((prev) => !prev)
                            }
                            className={`inline-flex min-h-[38px] min-w-0 max-w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                              selectedTeamFilter !== 'Todos' ||
                              teamsDropdownOpen
                                ? 'border-blue-500/60 bg-blue-600/15 text-blue-200 hover:bg-blue-600/25'
                                : 'border-slate-700/80 bg-[#080E1C] text-slate-200 hover:border-slate-600 hover:text-white'
                            }`}
                          >
                            <span className="truncate">
                              Equipos: {selectedTeamFilter}
                            </span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                                teamsDropdownOpen ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>

                          <span
                            data-testid="transfer-models-count"
                            className="shrink-0 whitespace-nowrap font-mono font-mono-num text-xs tabular-nums text-slate-400"
                          >
                            {groupedModelCards.length}{' '}
                            {groupedModelCards.length === 1
                              ? 'modelo'
                              : 'modelos'}
                          </span>
                        </div>

                        {teamsDropdownOpen && (
                          <div
                            id="transfer-team-filter-panel"
                            role="group"
                            aria-label="Filtrar por equipo"
                            className="rounded-lg border border-slate-800 bg-[#080E1C] p-2.5"
                          >
                            <div className="flex flex-wrap gap-2">
                              {teamFilterOptions.map((team) => {
                                const isActive = selectedTeamFilter === team;
                                return (
                                  <button
                                    key={team}
                                    type="button"
                                    data-testid={`transfer-team-filter-${team}`}
                                    aria-pressed={isActive}
                                    onClick={() => setSelectedTeamFilter(team)}
                                    className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                      isActive
                                        ? 'border-blue-500 bg-blue-600 text-white'
                                        : 'border-slate-700/80 bg-[#070D19] text-slate-300 hover:border-slate-600 hover:text-white'
                                    }`}
                                  >
                                    {team}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Tarjetas agrupadas por modelo con botones táctiles de talla */}
                      {groupedModelCards.length === 0 ? (
                        <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-5 text-center text-xs text-slate-400">
                          No hay franelas disponibles en{' '}
                          <strong className="text-slate-200">
                            {selectedTeamFilter}
                          </strong>
                          {modelSearch.trim()
                            ? ` para "${modelSearch.trim()}"`
                            : ''}
                          .
                        </div>
                      ) : (
                        <div className="relative">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-3 bg-gradient-to-b from-[#0D1526]/90 to-transparent"
                          />
                          <div
                            data-testid="transfer-model-cards-grid"
                            className="max-h-[340px] overflow-y-auto overscroll-contain py-1.5 pr-0.5 sm:max-h-[360px] sm:pr-1"
                          >
                            <div className="grid grid-cols-1 gap-0 sm:grid-cols-2 sm:gap-3">
                              {groupedModelCards.map((group) => {
                                const totalGroupStock = group.sizeItems.reduce(
                                  (sum, si) => sum + si.availableStock,
                                  0,
                                );
                                let groupSelectedTotal = 0;
                                const activeSizeEntries: Array<{
                                  item: InventoryItem;
                                  availableStock: number;
                                  qty: number;
                                }> = [];
                                let editingSizeEntry: {
                                  item: InventoryItem;
                                  availableStock: number;
                                } | null = null;

                                for (const si of group.sizeItems) {
                                  if (editingSkuId === si.item.id) {
                                    editingSizeEntry = si;
                                  }
                                  if (
                                    Object.prototype.hasOwnProperty.call(
                                      selectedQtyBySku,
                                      si.item.id,
                                    )
                                  ) {
                                    const parsed = Math.floor(
                                      Number(selectedQtyBySku[si.item.id]) || 0,
                                    );
                                    if (parsed > 0) {
                                      const clamped = Math.min(
                                        parsed,
                                        si.availableStock,
                                      );
                                      groupSelectedTotal += clamped;
                                      activeSizeEntries.push({
                                        item: si.item,
                                        availableStock: si.availableStock,
                                        qty: clamped,
                                      });
                                    }
                                  }
                                }

                                const isGroupActive =
                                  groupSelectedTotal > 0 ||
                                  Boolean(editingSizeEntry);
                                const displayStockText = editingSizeEntry
                                  ? `${editingSizeEntry.item.size}: ${editingSizeEntry.availableStock} disp.`
                                  : activeSizeEntries.length === 1
                                    ? `${activeSizeEntries[0].item.size}: ${activeSizeEntries[0].availableStock} disp.`
                                    : `${totalGroupStock} disp.`;

                                return (
                                  <article
                                    key={group.groupKey}
                                    data-testid={`transfer-model-group-card-${group.groupKey}`}
                                    className={`flex min-w-0 flex-col justify-between transition-colors ${
                                      isGroupActive
                                        ? 'rounded-lg border-b border-blue-500/70 bg-blue-600/10 px-2 py-2.5 sm:rounded-xl sm:border sm:border-blue-500 sm:bg-blue-600/10 sm:p-3.5'
                                        : 'rounded-none border-b border-slate-800/85 bg-transparent px-1.5 py-2.5 last:border-b-0 sm:rounded-xl sm:border sm:border-slate-800 sm:bg-[#080E1C] sm:p-3.5'
                                    }`}
                                  >
                                    <div>
                                      <div className="flex items-start justify-between gap-2">
                                        <h4 className="min-w-0 break-words text-sm font-semibold leading-snug text-white">
                                          {group.model}
                                        </h4>
                                        <span className="shrink-0 text-[11px] font-medium text-slate-400">
                                          {group.version}
                                        </span>
                                      </div>

                                      <div className="mt-2 flex items-start justify-between gap-2 sm:mt-2.5">
                                        <div
                                          className="flex min-w-0 flex-1 flex-wrap gap-1.5"
                                          role="group"
                                          aria-label={`Tallas y cantidades para ${group.model} ${group.version}`}
                                        >
                                          {group.sizeItems.map(
                                            ({ item, availableStock }) => {
                                              const isEditingThisSize =
                                                editingSkuId === item.id;
                                              const hasEntry =
                                                Object.prototype.hasOwnProperty.call(
                                                  selectedQtyBySku,
                                                  item.id,
                                                );
                                              const rawValue = hasEntry
                                                ? selectedQtyBySku[item.id]
                                                : '';
                                              const parsedQty = hasEntry
                                                ? Math.floor(
                                                    Number(rawValue) || 0,
                                                  )
                                                : 0;
                                              const isActiveSize =
                                                hasEntry &&
                                                (parsedQty > 0 ||
                                                  isEditingThisSize);
                                              const displayQty = Math.min(
                                                parsedQty,
                                                availableStock,
                                              );

                                              return (
                                                <div
                                                  key={item.id}
                                                  className="flex min-w-[48px] flex-col items-stretch gap-1"
                                                >
                                                  <button
                                                    type="button"
                                                    data-testid={`transfer-model-card-${item.id}`}
                                                    aria-pressed={isActiveSize}
                                                    disabled={
                                                      isSubmitting ||
                                                      availableStock <= 0
                                                    }
                                                    onClick={() =>
                                                      handleToggleSizeSelection(
                                                        item.id,
                                                        availableStock,
                                                      )
                                                    }
                                                    className={`font-mono-num min-h-[36px] w-full whitespace-nowrap rounded-md border px-2 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50 ${
                                                      isActiveSize
                                                        ? 'border-blue-400 bg-blue-600 text-white shadow-sm'
                                                        : 'border-slate-700 bg-[#070D19] text-slate-200 hover:border-slate-500 hover:text-white'
                                                    }`}
                                                  >
                                                    {item.size}
                                                  </button>

                                                  {isEditingThisSize ? (
                                                    <input
                                                      ref={inlineQtyInputRef}
                                                      type="text"
                                                      inputMode="numeric"
                                                      pattern="[0-9]*"
                                                      maxLength={3}
                                                      data-testid={`transfer-inline-qty-input-${item.id}`}
                                                      aria-label={`Cantidad para ${group.model} ${group.version} talla ${item.size} (Máx. ${availableStock})`}
                                                      value={rawValue}
                                                      onChange={(e) => {
                                                        const digitsOnly =
                                                          e.target.value
                                                            .replace(/\D/g, '')
                                                            .slice(0, 3);
                                                        opIdRef.current =
                                                          makeOperationId();
                                                        setError(null);
                                                        if (!digitsOnly) {
                                                          setSelectedQtyBySku(
                                                            (prev) => ({
                                                              ...prev,
                                                              [item.id]: '',
                                                            }),
                                                          );
                                                          return;
                                                        }
                                                        const parsed = parseInt(
                                                          digitsOnly,
                                                          10,
                                                        );
                                                        const nextValue =
                                                          parsed >
                                                          availableStock
                                                            ? String(
                                                                availableStock,
                                                              )
                                                            : parsed === 0
                                                              ? '0'
                                                              : String(parsed);
                                                        setSelectedQtyBySku(
                                                          (prev) => ({
                                                            ...prev,
                                                            [item.id]:
                                                              nextValue,
                                                          }),
                                                        );
                                                      }}
                                                      onKeyDown={(e) => {
                                                        if (e.key === 'Enter') {
                                                          e.preventDefault();
                                                          e.currentTarget.blur();
                                                        }
                                                      }}
                                                      onBlur={() => {
                                                        const parsed =
                                                          Math.floor(
                                                            Number(
                                                              selectedQtyBySku[
                                                                item.id
                                                              ],
                                                            ) || 0,
                                                          );
                                                        if (parsed <= 0) {
                                                          setSelectedQtyBySku(
                                                            (prev) => {
                                                              const next = {
                                                                ...prev,
                                                              };
                                                              delete next[
                                                                item.id
                                                              ];
                                                              return next;
                                                            },
                                                          );
                                                        } else {
                                                          const safeQty =
                                                            Math.min(
                                                              parsed,
                                                              availableStock,
                                                            );
                                                          setSelectedQtyBySku(
                                                            (prev) => ({
                                                              ...prev,
                                                              [item.id]:
                                                                String(safeQty),
                                                            }),
                                                          );
                                                        }
                                                        setEditingSkuId(
                                                          (prev) =>
                                                            prev === item.id
                                                              ? null
                                                              : prev,
                                                        );
                                                      }}
                                                      className="font-mono-num min-h-[36px] w-12 rounded-md border border-blue-400 bg-[#070D19] px-1 py-0.5 text-center text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                                                    />
                                                  ) : (
                                                    <button
                                                      type="button"
                                                      data-testid={`transfer-inline-qty-btn-${item.id}`}
                                                      disabled={
                                                        isSubmitting ||
                                                        availableStock <= 0
                                                      }
                                                      aria-label={
                                                        isActiveSize
                                                          ? `Editar cantidad para ${group.model} ${group.version} talla ${item.size}: ${displayQty}`
                                                          : `Activar 1 unidad para ${group.model} ${group.version} talla ${item.size}`
                                                      }
                                                      onClick={() =>
                                                        handleQtyControlTap(
                                                          item.id,
                                                          availableStock,
                                                        )
                                                      }
                                                      className={`font-mono-num inline-flex min-h-[36px] w-full items-center justify-center whitespace-nowrap rounded-md border px-1.5 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50 ${
                                                        isActiveSize
                                                          ? 'border-blue-400/80 bg-blue-600/25 text-white hover:bg-blue-600/40'
                                                          : 'border-slate-800 bg-[#070D19]/80 text-slate-500 hover:border-slate-600 hover:text-slate-300'
                                                      }`}
                                                    >
                                                      {isActiveSize
                                                        ? displayQty
                                                        : '+'}
                                                    </button>
                                                  )}
                                                </div>
                                              );
                                            },
                                          )}
                                        </div>

                                        <div className="shrink-0 pt-0.5">
                                          <span
                                            data-testid={`transfer-group-selected-total-${group.groupKey}`}
                                            aria-label={`Total seleccionado de ${group.model} ${group.version}: ${groupSelectedTotal}`}
                                            className={`font-mono-num inline-flex min-h-[36px] min-w-[50px] items-center justify-center whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-bold transition-colors ${
                                              groupSelectedTotal > 0
                                                ? 'border-blue-400/75 bg-blue-600/20 text-blue-200'
                                                : 'border-slate-800 bg-[#070D19] text-slate-500'
                                            }`}
                                          >
                                            {groupSelectedTotal > 0
                                              ? `${groupSelectedTotal} sel.`
                                              : '0'}
                                          </span>
                                        </div>
                                      </div>
                                    </div>

                                    {/* Stock disponible en el Almacén de origen */}
                                    <div className="mt-2 border-t border-slate-800/70 pt-1.5 sm:mt-3 sm:border-slate-800/80 sm:pt-2">
                                      <span
                                        data-testid={`transfer-group-stock-${group.groupKey}`}
                                        className="font-mono-num text-xs text-slate-400"
                                      >
                                        {displayStockText}
                                      </span>
                                    </div>
                                  </article>
                                );
                              })}
                            </div>
                          </div>
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-3 bg-gradient-to-t from-[#0D1526]/90 to-transparent"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Resumen compacto de ítems seleccionados */}
                {selectedEntries.length > 0 && (
                  <div
                    data-testid="transfer-selected-summary"
                    className="space-y-2 rounded-xl border border-blue-500/35 bg-blue-50/70 p-3 dark:border-blue-500/35 dark:bg-blue-950/20"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        Resumen del traslado ({selectedEntries.length}{' '}
                        {selectedEntries.length === 1 ? 'ítem' : 'ítems'})
                      </span>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          setSelectedQtyBySku({});
                          setEditingSkuId(null);
                          setOriginAdjustNotice(null);
                          opIdRef.current = makeOperationId();
                        }}
                        className="text-[11px] font-semibold text-slate-500 transition-colors hover:text-red-600 disabled:opacity-50 dark:text-slate-400 dark:hover:text-red-400"
                      >
                        Limpiar todo
                      </button>
                    </div>

                    <ul className="space-y-1.5">
                      {selectedEntries.map(
                        ({ item, availableStock, qty, version }) => (
                          <li
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-[#080E1C]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="break-words font-semibold text-slate-900 dark:text-white">
                                <span className="font-mono-num text-blue-600 dark:text-blue-300">
                                  {qty}×
                                </span>{' '}
                                {item.model} — {version} · Talla {item.size}
                              </p>
                              <p className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                                Stock en origen: {availableStock} disp.
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() =>
                                  handleStepSelectedQty(
                                    item.id,
                                    -1,
                                    availableStock,
                                  )
                                }
                                aria-label={`Disminuir cantidad de ${item.model} ${version} talla ${item.size}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-[#070D19] dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="font-mono-num min-w-[24px] text-center text-xs font-bold text-slate-900 dark:text-white">
                                {qty}
                              </span>
                              <button
                                type="button"
                                disabled={isSubmitting || qty >= availableStock}
                                onClick={() =>
                                  handleStepSelectedQty(
                                    item.id,
                                    1,
                                    availableStock,
                                  )
                                }
                                aria-label={`Aumentar cantidad de ${item.model} ${version} talla ${item.size}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-[#070D19] dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleRemoveSelectedSku(item.id)}
                                aria-label={`Quitar ${item.model} ${version} talla ${item.size}`}
                                className="ml-0.5 inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-400 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:border-slate-700 dark:hover:border-red-500/40 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </li>
                        ),
                      )}
                    </ul>
                  </div>
                )}

                {/* Motivo / Nota opcional */}
                <div>
                  <label
                    htmlFor="transfer-note"
                    className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Motivo / Nota (opcional)
                  </label>
                  <input
                    id="transfer-note"
                    type="text"
                    maxLength={240}
                    data-testid="input-transfer-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    disabled={isSubmitting}
                    placeholder="Ej. Reposición para stand, transferencia por daño, ajuste interno..."
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white dark:placeholder:text-slate-500"
                  />
                </div>
              </>
            )}

            {error && (
              <div
                role="alert"
                data-testid="transfer-modal-error"
                className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-300"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="text-xs text-slate-600 dark:text-slate-400">
              Total a trasladar:{' '}
              <strong className="font-mono-num text-indigo-600 dark:text-indigo-300">
                {totalUnits} {totalUnits === 1 ? 'unidad' : 'unidades'}
              </strong>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-[#080F1E] dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="btn-confirm-transfer"
                disabled={
                  isSubmitting ||
                  eligibleWarehouses.length < 2 ||
                  availableSkus.length === 0 ||
                  totalUnits <= 0
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                {isSubmitting ? 'Registrando...' : 'Confirmar Traslado'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
