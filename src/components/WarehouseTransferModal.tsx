import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Lock,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { AppState, WarehouseMovementRecord } from '../types/erp';
import type { ERPUser } from '../utils/auth';
import {
  getActiveTransferWarehouses,
  getSkuStockInWarehouse,
  isRestrictedWarehouseAdmin,
  type TransferLineInput,
} from '../utils/warehouses';

interface TransferDraftRow {
  rowId: string;
  skuId: string;
  quantity: string;
}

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
  const [rows, setRows] = useState<TransferDraftRow[]>([]);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opIdRef = useRef<string>('');
  const submittingLockRef = useRef(false);

  // Reiniciar el borrador cada vez que se abre el modal
  useEffect(() => {
    if (!isOpen) return;
    const defaultOrigin = eligibleWarehouses[0]?.id ?? '';
    const defaultDest =
      eligibleWarehouses.find((w) => w.id !== defaultOrigin)?.id ?? '';
    setSourceWarehouseId(defaultOrigin);
    setTargetWarehouseId(defaultDest);
    setRows([{ rowId: `row-${Date.now()}-0`, skuId: '', quantity: '1' }]);
    setNote('');
    setError(null);
    setIsSubmitting(false);
    submittingLockRef.current = false;
    opIdRef.current = makeOperationId();
  }, [isOpen, eligibleWarehouses]);

  // SKUs con stock disponible en el almacén de origen seleccionado
  const availableSkus = useMemo(() => {
    if (!sourceWarehouseId) return [];
    return (state.inventory ?? [])
      .map((item) => ({
        item,
        stockInOrigin: getSkuStockInWarehouse(item, sourceWarehouseId),
      }))
      .filter((entry) => entry.stockInOrigin > 0)
      .sort((a, b) =>
        `${a.item.model} ${a.item.version} ${a.item.size}`.localeCompare(
          `${b.item.model} ${b.item.version} ${b.item.size}`,
        ),
      );
  }, [state.inventory, sourceWarehouseId]);

  const skuStockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of availableSkus) {
      map.set(entry.item.id, entry.stockInOrigin);
    }
    return map;
  }, [availableSkus]);

  // Si cambia el almacén de origen, asegurar destino distinto y limpiar SKUs sin stock
  const handleSourceChange = (nextSourceId: string) => {
    setSourceWarehouseId(nextSourceId);
    setError(null);
    opIdRef.current = makeOperationId();
    if (nextSourceId && nextSourceId === targetWarehouseId) {
      const alt = eligibleWarehouses.find((w) => w.id !== nextSourceId);
      setTargetWarehouseId(alt?.id ?? '');
    }
    setRows([{ rowId: `row-${Date.now()}-0`, skuId: '', quantity: '1' }]);
  };

  const handleTargetChange = (nextTargetId: string) => {
    setTargetWarehouseId(nextTargetId);
    setError(null);
    opIdRef.current = makeOperationId();
  };

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowId: `row-${Date.now()}-${prev.length}`,
        skuId: '',
        quantity: '1',
      },
    ]);
    opIdRef.current = makeOperationId();
  };

  const handleRemoveRow = (rowId: string) => {
    setRows((prev) =>
      prev.length <= 1 ? prev : prev.filter((r) => r.rowId !== rowId),
    );
    opIdRef.current = makeOperationId();
  };

  const handleRowChange = (
    rowId: string,
    patch: Partial<Pick<TransferDraftRow, 'skuId' | 'quantity'>>,
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)),
    );
    setError(null);
    opIdRef.current = makeOperationId();
  };

  const totalUnits = useMemo(
    () =>
      rows.reduce((sum, r) => {
        const n = Math.floor(Number(r.quantity) || 0);
        return sum + (n > 0 ? n : 0);
      }, 0),
    [rows],
  );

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

    const parsedLines: TransferLineInput[] = [];
    const demandBySku = new Map<string, number>();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.skuId) {
        setError(`Selecciona un producto/talla en la fila ${i + 1}.`);
        return;
      }
      const rawQty = Number(r.quantity);
      if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty <= 0) {
        setError(`La cantidad de la fila ${i + 1} debe ser un entero mayor a 0.`);
        return;
      }
      const nextDemand = (demandBySku.get(r.skuId) ?? 0) + rawQty;
      const available = skuStockMap.get(r.skuId) ?? 0;
      if (nextDemand > available) {
        const label =
          availableSkus.find((s) => s.item.id === r.skuId)?.item.model ??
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="warehouse-transfer-modal-title"
      data-testid="warehouse-transfer-modal"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-[#0D1526]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
              <ArrowRightLeft className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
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
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-y-auto px-5 py-4"
        >
          <div className="space-y-4">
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
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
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
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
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

                {/* Líneas de productos */}
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-[#080F1E]/70">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Productos / tallas a trasladar *
                    </span>
                    <button
                      type="button"
                      data-testid="btn-add-transfer-row"
                      disabled={isSubmitting || availableSkus.length === 0}
                      onClick={handleAddRow}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Agregar ítem
                    </button>
                  </div>

                  {availableSkus.length === 0 ? (
                    <p className="rounded-lg border border-slate-200 bg-white px-3 py-3 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#0D1526] dark:text-slate-400">
                      No hay productos con stock disponible en este almacén de
                      origen.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {rows.map((row, idx) => {
                        const available = row.skuId
                          ? skuStockMap.get(row.skuId) ?? 0
                          : 0;
                        return (
                          <div
                            key={row.rowId}
                            className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:grid-cols-12 sm:items-center dark:border-slate-800 dark:bg-[#0D1526]"
                          >
                            <div className="sm:col-span-8">
                              <label className="sr-only">
                                Producto fila {idx + 1}
                              </label>
                              <select
                                data-testid={`select-transfer-sku-${idx}`}
                                value={row.skuId}
                                onChange={(e) =>
                                  handleRowChange(row.rowId, {
                                    skuId: e.target.value,
                                  })
                                }
                                disabled={isSubmitting}
                                required
                                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
                              >
                                <option value="">
                                  Selecciona franela / versión / talla...
                                </option>
                                {availableSkus.map(({ item, stockInOrigin }) => (
                                  <option key={item.id} value={item.id}>
                                    {item.model} · {item.version} · Talla{' '}
                                    {item.size} (Disp.: {stockInOrigin})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-center gap-2 sm:col-span-4">
                              <input
                                type="number"
                                min={1}
                                max={available > 0 ? available : undefined}
                                step={1}
                                data-testid={`input-transfer-qty-${idx}`}
                                value={row.quantity}
                                onChange={(e) =>
                                  handleRowChange(row.rowId, {
                                    quantity: e.target.value,
                                  })
                                }
                                disabled={isSubmitting}
                                required
                                aria-label={`Cantidad fila ${idx + 1}`}
                                placeholder="Cant."
                                className="font-mono-num h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveRow(row.rowId)}
                                disabled={isSubmitting || rows.length <= 1}
                                aria-label="Quitar fila"
                                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-35 dark:border-slate-700 dark:hover:border-red-500/40 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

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
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#080F1E] dark:text-white dark:placeholder:text-slate-500"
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
                  availableSkus.length === 0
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
