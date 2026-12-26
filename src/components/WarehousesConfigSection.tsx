import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Loader2,
  Lock,
  Package,
  Plus,
  Power,
  ShieldAlert,
  Warehouse,
} from 'lucide-react';
import type {
  InventoryItem,
  WarehouseMovementRecord,
  WarehouseMovementType,
  WarehouseRecord,
  WarehouseType,
} from '../types/erp';
import type { ERPUser } from '../utils/auth';
import {
  canManageWarehouseType,
  canMoveWarehouseStock,
  computeWarehouseStockSummaries,
  ensureSeededWarehouses,
  generateWarehouseOperationId,
  getSkuStockInWarehouse,
  isRestrictedWarehouseAdmin,
  RESTRICTED_WAREHOUSE_ADMIN_EMAIL,
} from '../utils/warehouses';

export interface WarehousesConfigSectionProps {
  currentUser: ERPUser | null;
  warehouses: WarehouseRecord[] | undefined;
  inventory: InventoryItem[];
  warehouseMovements?: WarehouseMovementRecord[];
  onCreateWarehouse?: (params: {
    name: string;
    type: WarehouseType;
    description?: string;
    location?: string;
    clientOperationId: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateWarehouse?: (params: {
    warehouseId: string;
    patch: {
      name?: string;
      type?: WarehouseType;
      active?: boolean;
      description?: string;
      location?: string;
    };
  }) => Promise<{ ok: boolean; error?: string }>;
  onExecuteWarehouseMovement?: (params: {
    sourceWarehouseId: string;
    targetWarehouseId?: string;
    skuId: string;
    type: WarehouseMovementType;
    quantity: number;
    note?: string;
    clientOperationId: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export function WarehousesConfigSection({
  currentUser,
  warehouses,
  inventory,
  warehouseMovements = [],
  onCreateWarehouse,
  onUpdateWarehouse,
  onExecuteWarehouseMovement,
}: WarehousesConfigSectionProps) {
  const isRestrictedAdmin = isRestrictedWarehouseAdmin(currentUser);
  const canManageAvailable = canManageWarehouseType(currentUser, 'disponible');

  const resolvedWarehouses = useMemo(
    () => ensureSeededWarehouses(warehouses).warehouses,
    [warehouses],
  );

  const summaries = useMemo(
    () =>
      computeWarehouseStockSummaries(
        resolvedWarehouses,
        inventory,
        warehouseMovements,
      ),
    [resolvedWarehouses, inventory, warehouseMovements],
  );

  const stats = useMemo(() => {
    let availableWarehouses = 0;
    let nonMovableWarehouses = 0;
    let availableUnits = 0;
    let nonMovableUnits = 0;
    let inactiveCount = 0;

    for (const wh of resolvedWarehouses) {
      const units = summaries[wh.id]?.totalUnits ?? 0;
      if (!wh.active) inactiveCount += 1;
      if (wh.type === 'no_movilizable') {
        nonMovableWarehouses += 1;
        nonMovableUnits += units;
      } else {
        availableWarehouses += 1;
        availableUnits += units;
      }
    }

    return {
      total: resolvedWarehouses.length,
      availableWarehouses,
      nonMovableWarehouses,
      availableUnits,
      nonMovableUnits,
      inactiveCount,
    };
  }, [resolvedWarehouses, summaries]);

  // Estado formulario crear/editar almacén
  const [formMode, setFormMode] = useState<'create' | 'edit'>('create');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [typeInput, setTypeInput] = useState<WarehouseType>('disponible');
  const [locationInput, setLocationInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const createOpIdRef = useRef<string>(generateWarehouseOperationId('wh-new'));

  // Estado tarjetas expandidas & movimientos
  const [expandedWarehouseId, setExpandedWarehouseId] = useState<string | null>(
    null,
  );
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [movType, setMovType] = useState<WarehouseMovementType>('transferencia');
  const [movSkuId, setMovSkuId] = useState<string>('');
  const [movTargetId, setMovTargetId] = useState<string>('');
  const [movQty, setMovQty] = useState<string>('1');
  const [movNote, setMovNote] = useState<string>('');
  const [isMoving, setIsMoving] = useState(false);
  const moveOpIdRef = useRef<string>(generateWarehouseOperationId('wh-mov'));

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const openCreateForm = () => {
    setFormMode('create');
    setEditingId(null);
    setNameInput('');
    setTypeInput('disponible');
    setLocationInput('');
    setDescriptionInput('');
    createOpIdRef.current = generateWarehouseOperationId('wh-new');
    setFeedback(null);
    setIsFormOpen(true);
  };

  const openEditForm = (wh: WarehouseRecord) => {
    if (!canManageWarehouseType(currentUser, wh.type)) {
      setFeedback({
        type: 'error',
        text: `Solo lectura — Exclusivo Admin (${RESTRICTED_WAREHOUSE_ADMIN_EMAIL}).`,
      });
      return;
    }
    setFormMode('edit');
    setEditingId(wh.id);
    setNameInput(wh.name);
    setTypeInput(wh.type);
    setLocationInput(wh.location ?? '');
    setDescriptionInput(wh.description ?? '');
    setFeedback(null);
    setIsFormOpen(true);
  };

  const handleSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const cleanName = nameInput.trim();
    if (!cleanName) {
      setFeedback({
        type: 'error',
        text: 'Ingresa un nombre válido para el almacén.',
      });
      return;
    }
    if (!canManageWarehouseType(currentUser, typeInput)) {
      setFeedback({
        type: 'error',
        text: `Acceso denegado: solo ${RESTRICTED_WAREHOUSE_ADMIN_EMAIL} puede gestionar almacenes de tipo "no_movilizable".`,
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);
    try {
      if (formMode === 'create') {
        if (!onCreateWarehouse) {
          setFeedback({
            type: 'error',
            text: 'Acción de creación no disponible en modo solo lectura.',
          });
          return;
        }
        const res = await onCreateWarehouse({
          name: cleanName,
          type: typeInput,
          location: locationInput.trim() || undefined,
          description: descriptionInput.trim() || undefined,
          clientOperationId: createOpIdRef.current,
        });
        if (!res.ok) {
          setFeedback({
            type: 'error',
            text: res.error || 'No se pudo crear el almacén.',
          });
          return;
        }
        createOpIdRef.current = generateWarehouseOperationId('wh-new');
        setIsFormOpen(false);
        setFeedback({
          type: 'success',
          text: `Almacén "${cleanName}" creado correctamente.`,
        });
      } else if (editingId) {
        if (!onUpdateWarehouse) {
          setFeedback({
            type: 'error',
            text: 'Acción de edición no disponible en modo solo lectura.',
          });
          return;
        }
        const res = await onUpdateWarehouse({
          warehouseId: editingId,
          patch: {
            name: cleanName,
            type: typeInput,
            location: locationInput.trim(),
            description: descriptionInput.trim(),
          },
        });
        if (!res.ok) {
          setFeedback({
            type: 'error',
            text: res.error || 'No se pudo actualizar el almacén.',
          });
          return;
        }
        setIsFormOpen(false);
        setFeedback({
          type: 'success',
          text: `Almacén "${cleanName}" actualizado.`,
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (wh: WarehouseRecord) => {
    if (togglingId || !onUpdateWarehouse) return;
    if (!canManageWarehouseType(currentUser, wh.type)) {
      setFeedback({
        type: 'error',
        text: `Solo lectura — Exclusivo Admin (${RESTRICTED_WAREHOUSE_ADMIN_EMAIL}).`,
      });
      return;
    }
    const units = summaries[wh.id]?.totalUnits ?? 0;
    if (wh.active && units > 0) {
      setFeedback({
        type: 'error',
        text: `No se puede desactivar "${wh.name}" porque aún tiene ${units} unidades en stock.`,
      });
      return;
    }

    setTogglingId(wh.id);
    setFeedback(null);
    try {
      const res = await onUpdateWarehouse({
        warehouseId: wh.id,
        patch: { active: !wh.active },
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'No se pudo cambiar el estado del almacén.',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: wh.active
          ? `Almacén "${wh.name}" desactivado lógicamente.`
          : `Almacén "${wh.name}" reactivado.`,
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleExecuteMovement = async (
    e: FormEvent,
    sourceWarehouse: WarehouseRecord,
  ) => {
    e.preventDefault();
    if (isMoving || !onExecuteWarehouseMovement) return;
    const targetWarehouse =
      movType === 'transferencia'
        ? resolvedWarehouses.find((w) => w.id === movTargetId)
        : undefined;

    if (!canMoveWarehouseStock(currentUser, sourceWarehouse, targetWarehouse)) {
      setFeedback({
        type: 'error',
        text: `Solo lectura — Exclusivo Admin (${RESTRICTED_WAREHOUSE_ADMIN_EMAIL}) para operaciones con almacenes "no_movilizable".`,
      });
      return;
    }
    if (!movSkuId) {
      setFeedback({ type: 'error', text: 'Selecciona un producto (SKU).' });
      return;
    }
    const qty = Math.floor(Number(movQty) || 0);
    if (qty <= 0) {
      setFeedback({
        type: 'error',
        text: 'Ingresa una cantidad entera mayor a 0.',
      });
      return;
    }

    setIsMoving(true);
    setFeedback(null);
    try {
      const res = await onExecuteWarehouseMovement({
        sourceWarehouseId: sourceWarehouse.id,
        targetWarehouseId:
          movType === 'transferencia' ? movTargetId : undefined,
        skuId: movSkuId,
        type: movType,
        quantity: qty,
        note: movNote.trim() || undefined,
        clientOperationId: moveOpIdRef.current,
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'No se pudo ejecutar el movimiento de almacén.',
        });
        return;
      }
      moveOpIdRef.current = generateWarehouseOperationId('wh-mov');
      setMovQty('1');
      setMovNote('');
      setFeedback({
        type: 'success',
        text: `Movimiento "${movType}" de ${qty} ud(s) registrado atómicamente.`,
      });
    } finally {
      setIsMoving(false);
    }
  };

  return (
    <section
      data-testid="config-warehouses-section"
      className="space-y-5 rounded-2xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 shadow-xl"
    >
      {/* Cabecera */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-2.5 text-blue-400 shrink-0">
            <Warehouse className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Gestión de Almacenes
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Segregación estricta entre inventario comercializable (<strong className="text-emerald-400">disponible</strong>) y mercancía aislada (<strong className="text-amber-300">no_movilizable</strong>). Sin eliminación física.
            </p>
          </div>
        </div>

        {canManageAvailable && onCreateWarehouse ? (
          <button
            type="button"
            data-testid="btn-new-warehouse"
            onClick={openCreateForm}
            disabled={isSubmitting}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Nuevo Almacén
          </button>
        ) : (
          <span
            data-testid="warehouses-readonly-badge"
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-[11px] font-semibold text-amber-300 whitespace-nowrap"
          >
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Solo lectura — Exclusivo Admin
          </span>
        )}
      </div>

      {/* Aviso RBAC explícito para usuarios sin permiso sobre no_movilizable */}
      {!isRestrictedAdmin && (
        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
        >
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
            aria-hidden="true"
          />
          <div>
            <strong>Solo lectura — Exclusivo Admin:</strong> únicamente{' '}
            <span className="font-mono">{RESTRICTED_WAREHOUSE_ADMIN_EMAIL}</span>{' '}
            puede crear, editar o movilizar stock en almacenes de tipo{' '}
            <span className="font-mono">no_movilizable</span>.
          </div>
        </div>
      )}

      {/* Feedback */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          data-testid="warehouses-feedback"
          className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border border-red-500/35 bg-red-500/10 text-red-200'
              : 'border border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* KPIs compactos */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3">
          <p className="text-[11px] font-medium text-slate-400">
            Total Almacenes
          </p>
          <p className="font-mono-num tabular-nums mt-0.5 text-lg font-bold text-white">
            {stats.total}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-[#080E1C] p-3">
          <p className="text-[11px] font-medium text-emerald-400">
            Stock Disponible
          </p>
          <p className="font-mono-num tabular-nums mt-0.5 text-lg font-bold text-white">
            {stats.availableUnits} uds
          </p>
          <p className="text-[10px] text-slate-400">
            {stats.availableWarehouses} almacén(es) comercializable(s)
          </p>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-[#080E1C] p-3">
          <p className="text-[11px] font-medium text-amber-300">
            Stock No Movilizable
          </p>
          <p className="font-mono-num tabular-nums mt-0.5 text-lg font-bold text-amber-200">
            {stats.nonMovableUnits} uds
          </p>
          <p className="text-[10px] text-slate-400">
            {stats.nonMovableWarehouses} almacén(es) aislado(s)
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3">
          <p className="text-[11px] font-medium text-slate-400">Inactivos</p>
          <p className="font-mono-num tabular-nums mt-0.5 text-lg font-bold text-slate-300">
            {stats.inactiveCount}
          </p>
        </div>
      </div>

      {/* Formulario Crear / Editar Almacén */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmitForm}
          data-testid="warehouse-form"
          className="space-y-3 rounded-xl border border-blue-500/35 bg-[#080E1C] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              {formMode === 'create' ? 'Nuevo Almacén' : 'Editar Almacén'}
            </h3>
            {editingId && (
              <span className="font-mono text-[10px] text-slate-400">
                ID inmutable: {editingId}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="wh-name"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Nombre *
              </label>
              <input
                id="wh-name"
                type="text"
                required
                maxLength={80}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Ej. Casa de Josué, Almacén Principal..."
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="wh-type"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Tipo de Almacén *
              </label>
              <select
                id="wh-type"
                value={typeInput}
                onChange={(e) => setTypeInput(e.target.value as WarehouseType)}
                disabled={
                  formMode === 'edit' &&
                  editingId !== null &&
                  ((summaries[editingId]?.totalUnits ?? 0) > 0 ||
                    Boolean(summaries[editingId]?.hasHistory))
                }
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none disabled:opacity-60"
              >
                <option value="disponible">Disponible (comercializable)</option>
                <option
                  value="no_movilizable"
                  disabled={!isRestrictedAdmin}
                >
                  No Movilizable (dañados / mermas)
                  {!isRestrictedAdmin ? ' — Exclusivo Admin' : ''}
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="wh-location"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Ubicación (opcional)
              </label>
              <input
                id="wh-location"
                type="text"
                maxLength={100}
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                placeholder="Ej. Caracas, Zona Norte..."
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="wh-description"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Descripción (opcional)
              </label>
              <input
                id="wh-description"
                type="text"
                maxLength={160}
                value={descriptionInput}
                onChange={(e) => setDescriptionInput(e.target.value)}
                placeholder="Uso o notas del almacén..."
                className="min-h-[40px] w-full rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsFormOpen(false)}
              className="min-h-[36px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="btn-save-warehouse"
              disabled={isSubmitting}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
            >
              {isSubmitting && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              )}
              {formMode === 'create' ? 'Guardar Almacén' : 'Guardar Cambios'}
            </button>
          </div>
        </form>
      )}

      {/* Tarjetas de Almacenes */}
      <div className="space-y-3">
        {resolvedWarehouses.map((wh) => {
          const isRestricted = wh.type === 'no_movilizable';
          const canEditThis = canManageWarehouseType(currentUser, wh.type);
          const summary = summaries[wh.id] ?? {
            warehouseId: wh.id,
            totalUnits: 0,
            skuCount: 0,
            hasHistory: false,
          };
          const isExpanded = expandedWarehouseId === wh.id;
          const canDeactivate = !wh.active || summary.totalUnits === 0;
          const storedSkus = inventory
            .map((item) => ({
              item,
              qty: getSkuStockInWarehouse(item, wh.id),
            }))
            .filter((entry) => entry.qty > 0);
          const otherActiveWarehouses = resolvedWarehouses.filter(
            (other) => other.id !== wh.id && other.active,
          );

          return (
            <article
              key={wh.id}
              data-testid={`warehouse-card-${wh.id}`}
              className={`rounded-xl border p-4 transition-colors ${
                isRestricted
                  ? 'border-amber-500/35 bg-[#080E1C]'
                  : 'border-slate-800 bg-[#080E1C]'
              } ${!wh.active ? 'opacity-75' : ''}`}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-white">{wh.name}</h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        isRestricted
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                          : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      {isRestricted ? (
                        <>
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          No Movilizable
                        </>
                      ) : (
                        'Disponible'
                      )}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                        wh.active
                          ? 'border-blue-500/30 bg-blue-500/10 text-blue-300'
                          : 'border-slate-700 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {wh.active ? 'Activo' : 'Inactivo'}
                    </span>
                    {isRestricted && !isRestrictedAdmin && (
                      <span
                        data-testid={`warehouse-readonly-${wh.id}`}
                        className="inline-flex items-center gap-1 rounded border border-red-500/35 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300"
                      >
                        Solo lectura — Exclusivo Admin
                      </span>
                    )}
                  </div>

                  <p className="font-mono text-[10px] text-slate-500">
                    ID: {wh.id}
                    {wh.location ? ` · ${wh.location}` : ''}
                  </p>
                  {wh.description && (
                    <p className="text-xs text-slate-400">{wh.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="mr-1 text-right">
                    <p className="font-mono-num tabular-nums text-sm font-bold text-white">
                      {summary.totalUnits} uds
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {summary.skuCount} SKU(s)
                    </p>
                  </div>

                  {canEditThis && onUpdateWarehouse && (
                    <>
                      <button
                        type="button"
                        data-testid={`btn-edit-warehouse-${wh.id}`}
                        onClick={() => openEditForm(wh)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-white"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        Editar
                      </button>
                      <button
                        type="button"
                        data-testid={`btn-toggle-warehouse-${wh.id}`}
                        disabled={!canDeactivate || togglingId === wh.id}
                        title={
                          !canDeactivate
                            ? 'Solo puedes desactivar un almacén cuando su stock sea 0.'
                            : wh.active
                              ? 'Desactivar lógicamente (sin eliminar)'
                              : 'Reactivar almacén'
                        }
                        onClick={() => handleToggleActive(wh)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-45"
                      >
                        {togglingId === wh.id ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Power className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {wh.active ? 'Desactivar' : 'Reactivar'}
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    data-testid={`btn-expand-warehouse-${wh.id}`}
                    aria-expanded={isExpanded}
                    onClick={() => {
                      const next = isExpanded ? null : wh.id;
                      setExpandedWarehouseId(next);
                      if (next) {
                        setMovSkuId(storedSkus[0]?.item.id ?? inventory[0]?.id ?? '');
                        setMovTargetId(otherActiveWarehouses[0]?.id ?? '');
                        moveOpIdRef.current = generateWarehouseOperationId('wh-mov');
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 hover:text-white"
                  >
                    <Package className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isExpanded ? 'Ocultar' : 'Stock / Mov.'}</span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {isExpanded && (
                <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                  {/* Contenido de stock en modo lectura */}
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Existencias actuales ({storedSkus.length} SKU(s))
                    </p>
                    {storedSkus.length === 0 ? (
                      <p className="rounded-lg border border-slate-800/80 bg-[#070D19] px-3 py-2 text-xs text-slate-400">
                        Este almacén no tiene unidades asignadas actualmente.
                      </p>
                    ) : (
                      <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-800/80 bg-[#070D19] divide-y divide-slate-800/80">
                        {storedSkus.map(({ item, qty }) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                          >
                            <span className="truncate text-slate-200">
                              {item.model}{' '}
                              <span className="text-slate-400">
                                ({item.version} · {item.size})
                              </span>
                            </span>
                            <span className="font-mono-num tabular-nums shrink-0 font-bold text-white">
                              {qty} uds
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Controles atómicos de movimiento (estrictamente bloqueados/ocultos sin RBAC) */}
                  {onExecuteWarehouseMovement &&
                  canMoveWarehouseStock(currentUser, wh) &&
                  wh.active ? (
                    <form
                      onSubmit={(e) => handleExecuteMovement(e, wh)}
                      className="rounded-lg border border-slate-800 bg-[#070D19] p-3 space-y-2.5"
                    >
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-300">
                        <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                        Operación atómica desde/hacia {wh.name}
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        <select
                          aria-label="Tipo de movimiento"
                          value={movType}
                          onChange={(e) =>
                            setMovType(e.target.value as WarehouseMovementType)
                          }
                          className="min-h-[36px] rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 text-xs text-white"
                        >
                          <option value="transferencia">Transferencia</option>
                          <option value="entrada">Entrada</option>
                          <option value="salida">Salida</option>
                          <option value="ajuste">Ajuste (fijar conteo)</option>
                        </select>

                        <select
                          aria-label="Producto SKU"
                          value={movSkuId}
                          onChange={(e) => setMovSkuId(e.target.value)}
                          className="min-h-[36px] rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 text-xs text-white"
                        >
                          <option value="">Seleccionar SKU...</option>
                          {inventory.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.model} ({item.size}) —{' '}
                              {getSkuStockInWarehouse(item, wh.id)} aquí
                            </option>
                          ))}
                        </select>

                        {movType === 'transferencia' && (
                          <select
                            aria-label="Almacén destino"
                            value={movTargetId}
                            onChange={(e) => setMovTargetId(e.target.value)}
                            className="min-h-[36px] rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 text-xs text-white"
                          >
                            <option value="">Destino...</option>
                            {otherActiveWarehouses.map((other) => (
                              <option
                                key={other.id}
                                value={other.id}
                                disabled={
                                  other.type === 'no_movilizable' &&
                                  !isRestrictedAdmin
                                }
                              >
                                {other.name} (
                                {other.type === 'no_movilizable'
                                  ? 'No Mov.'
                                  : 'Disp.'}
                                )
                              </option>
                            ))}
                          </select>
                        )}

                        <input
                          type="number"
                          min="1"
                          step="1"
                          aria-label="Cantidad"
                          value={movQty}
                          onChange={(e) => setMovQty(e.target.value)}
                          className="font-mono-num min-h-[36px] rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 text-xs text-white"
                        />
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          maxLength={140}
                          value={movNote}
                          onChange={(e) => setMovNote(e.target.value)}
                          placeholder="Motivo / nota del movimiento (opcional)"
                          className="min-h-[36px] flex-1 rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 text-xs text-white placeholder:text-slate-500"
                        />
                        <button
                          type="submit"
                          disabled={isMoving}
                          className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                        >
                          {isMoving && (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          )}
                          Ejecutar Movimiento
                        </button>
                      </div>
                    </form>
                  ) : isRestricted && !isRestrictedAdmin ? (
                    <p className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-300">
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Solo lectura — Exclusivo Admin ({RESTRICTED_WAREHOUSE_ADMIN_EMAIL}).
                    </p>
                  ) : null}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
