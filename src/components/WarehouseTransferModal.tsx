import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  History,
  Lock,
  Minus,
  Plus,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppState,
  BrandIdentityConfig,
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
import {
  buildWarehouseTransferVoucher,
  type VoucherReceiptData,
} from '../utils/voucherBuilders';
import { VoucherReceiptModal } from './VoucherReceiptModal';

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

export interface WarehouseTransferViewProps {
  state: AppState;
  currentUser?: ERPUser | null;
  brandIdentity?: BrandIdentityConfig;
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
  onNavigateToMovements?: () => void;
  onSuccess?: (movement: WarehouseMovementRecord, duplicate?: boolean) => void;
}

export interface WarehouseTransferModalProps {
  isOpen: boolean;
  state: AppState;
  currentUser?: ERPUser | null;
  brandIdentity?: BrandIdentityConfig;
  onClose: () => void;
  onSubmitTransfer: WarehouseTransferViewProps['onSubmitTransfer'];
  onSuccess: (movement: WarehouseMovementRecord, duplicate?: boolean) => void;
}

function makeOperationId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `tr-${Date.now()}-${rand}`;
}

export function WarehouseTransferView({
  state,
  currentUser,
  brandIdentity,
  onSubmitTransfer,
  onNavigateToMovements,
  onSuccess,
}: WarehouseTransferViewProps) {
  const eligibleWarehouses = useMemo(
    () => getActiveTransferWarehouses(state.warehouses, currentUser),
    [state.warehouses, currentUser],
  );
  const canUseRestricted = isRestrictedWarehouseAdmin(currentUser);

  const [sourceWarehouseId, setSourceWarehouseId] = useState(
    () => eligibleWarehouses[0]?.id ?? '',
  );
  const [targetWarehouseId, setTargetWarehouseId] = useState(() => {
    const origin = eligibleWarehouses[0]?.id ?? '';
    return eligibleWarehouses.find((w) => w.id !== origin)?.id ?? '';
  });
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
  const [lastCreatedTransfer, setLastCreatedTransfer] = useState<{
    movement: WarehouseMovementRecord;
    duplicate?: boolean;
  } | null>(null);
  const [activeVoucher, setActiveVoucher] =
    useState<VoucherReceiptData | null>(null);

  const opIdRef = useRef<string>(makeOperationId());
  const submittingLockRef = useRef(false);
  const inlineQtyInputRef = useRef<HTMLInputElement | null>(null);
  const topAnchorRef = useRef<HTMLDivElement | null>(null);
  const modelGridRef = useRef<HTMLDivElement | null>(null);
  const modelGridInnerRef = useRef<HTMLDivElement | null>(null);

  // Asegurar origen/destino válidos si cambia la lista de almacenes elegibles
  useEffect(() => {
    if (eligibleWarehouses.length === 0) {
      setSourceWarehouseId('');
      setTargetWarehouseId('');
      return;
    }
    const validOrigin = eligibleWarehouses.some(
      (w) => w.id === sourceWarehouseId,
    )
      ? sourceWarehouseId
      : eligibleWarehouses[0].id;
    if (validOrigin !== sourceWarehouseId) {
      setSourceWarehouseId(validOrigin);
    }
    const validTarget =
      eligibleWarehouses.some((w) => w.id === targetWarehouseId) &&
      targetWarehouseId !== validOrigin
        ? targetWarehouseId
        : eligibleWarehouses.find((w) => w.id !== validOrigin)?.id ?? '';
    if (validTarget !== targetWarehouseId) {
      setTargetWarehouseId(validTarget);
    }
  }, [eligibleWarehouses, sourceWarehouseId, targetWarehouseId]);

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

  // Efecto visual cilíndrico/cubo 3D + rebote elástico + límite de máx. 3 modelos visibles en móvil (réplica de SalesView.tsx)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const container = modelGridRef.current;
    const inner = modelGridInnerRef.current;
    if (!container || !inner) return;

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    let rafId: number | null = null;
    let bounceResetTimer: ReturnType<typeof setTimeout> | null = null;
    let wheelBounceTimer: ReturnType<typeof setTimeout> | null = null;
    let touchStartY: number | null = null;
    let isPullingEdge = false;

    const resetCards = (cards: HTMLElement[]) => {
      for (const card of cards) {
        if (card.style.transform) card.style.transform = '';
        if (card.style.opacity) card.style.opacity = '';
        if (card.style.transformOrigin) card.style.transformOrigin = '';
      }
    };

    const syncMobileThreeModelCap = () => {
      if (editingSkuId !== null) return;
      const cards = Array.from(
        inner.querySelectorAll<HTMLElement>('[data-cylinder-card="true"]'),
      );
      if (window.innerWidth < 640 && cards.length > 3) {
        // offsetHeight no se ve afectado por transformaciones 3D (rotateX/translateZ/scale)
        const threeCardsHeight =
          cards[0].offsetHeight +
          cards[1].offsetHeight +
          cards[2].offsetHeight;
        if (threeCardsHeight > 0) {
          container.style.maxHeight = `${Math.ceil(threeCardsHeight + 12)}px`;
          return;
        }
      }
      container.style.maxHeight = '';
    };

    const applyCylinderTransforms = () => {
      rafId = null;
      const cards = Array.from(
        inner.querySelectorAll<HTMLElement>('[data-cylinder-card="true"]'),
      );
      if (cards.length === 0) return;

      const overflows = container.scrollHeight > container.clientHeight + 4;
      if (prefersReducedMotion || !overflows) {
        resetCards(cards);
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const halfHeight = Math.max(1, containerRect.height / 2);
      const containerCenter = containerRect.top + halfHeight;

      for (const card of cards) {
        if (card.dataset.hasEditing === 'true') {
          card.style.transform =
            'perspective(900px) translateZ(0px) rotateX(0deg) scale(1)';
          card.style.opacity = '1';
          card.style.transformOrigin = 'center center';
          continue;
        }
        const rect = card.getBoundingClientRect();
        const cardCenter = rect.top + rect.height / 2;
        const norm = (cardCenter - containerCenter) / halfHeight;
        const absNorm = Math.abs(norm);

        if (absNorm <= 0.26) {
          card.style.transform =
            'perspective(900px) translateZ(0px) rotateX(0deg) scale(1)';
          card.style.opacity = '1';
          card.style.transformOrigin = 'center center';
          continue;
        }

        const edge = Math.min(1.35, (absNorm - 0.26) / 0.72);
        const rotateX = (norm < 0 ? 1 : -1) * Math.min(24, edge * 18);
        const translateZ = -Math.min(28, edge * 21);
        const scale = Math.max(0.88, 1 - edge * 0.08);
        const opacity = Math.max(0.48, 1 - edge * 0.36);

        card.style.transformOrigin = norm < 0 ? 'center bottom' : 'center top';
        card.style.transform = `perspective(900px) translateZ(${translateZ.toFixed(1)}px) rotateX(${rotateX.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        card.style.opacity = opacity.toFixed(3);
      }
    };

    const scheduleCylinder = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyCylinderTransforms);
    };

    const handleResize = () => {
      syncMobileThreeModelCap();
      scheduleCylinder();
    };

    const snapBounceBack = () => {
      if (bounceResetTimer !== null) clearTimeout(bounceResetTimer);
      inner.style.transition =
        'transform 460ms cubic-bezier(0.22, 1.38, 0.36, 1)';
      inner.style.transform = 'translate3d(0, 0, 0)';
      bounceResetTimer = setTimeout(() => {
        inner.style.transition = '';
        scheduleCylinder();
      }, 480);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (prefersReducedMotion || e.touches.length !== 1) return;
      touchStartY = e.touches[0].clientY;
      isPullingEdge = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (
        prefersReducedMotion ||
        touchStartY === null ||
        e.touches.length !== 1
      ) {
        return;
      }
      if (container.scrollHeight <= container.clientHeight + 4) return;
      const dy = e.touches[0].clientY - touchStartY;
      const atTop = container.scrollTop <= 0 && dy > 0;
      const atBottom =
        container.scrollTop + container.clientHeight >=
          container.scrollHeight - 1 && dy < 0;

      if (atTop || atBottom) {
        isPullingEdge = true;
        if (bounceResetTimer !== null) {
          clearTimeout(bounceResetTimer);
          bounceResetTimer = null;
        }
        const damped =
          Math.sign(dy) * Math.min(32, Math.pow(Math.abs(dy), 0.78) * 1.15);
        inner.style.transition = 'none';
        inner.style.transform = `translate3d(0, ${damped.toFixed(1)}px, 0)`;
        scheduleCylinder();
      } else if (isPullingEdge) {
        isPullingEdge = false;
        inner.style.transition = 'none';
        inner.style.transform = 'translate3d(0, 0, 0)';
        scheduleCylinder();
      }
    };

    const onTouchEnd = () => {
      touchStartY = null;
      if (isPullingEdge) {
        isPullingEdge = false;
        snapBounceBack();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (prefersReducedMotion) return;
      if (container.scrollHeight <= container.clientHeight + 4) return;
      const atTop = container.scrollTop <= 0 && e.deltaY < 0;
      const atBottom =
        container.scrollTop + container.clientHeight >=
          container.scrollHeight - 1 && e.deltaY > 0;
      if (!atTop && !atBottom) return;

      const offset = atTop ? 10 : -10;
      inner.style.transition = 'transform 110ms ease-out';
      inner.style.transform = `translate3d(0, ${offset}px, 0)`;
      scheduleCylinder();
      if (wheelBounceTimer !== null) clearTimeout(wheelBounceTimer);
      wheelBounceTimer = setTimeout(() => {
        snapBounceBack();
      }, 105);
    };

    container.style.perspective = '900px';
    inner.style.transformStyle = 'preserve-3d';

    let layoutRafId: number | null = null;
    const syncAndSchedule = () => {
      syncMobileThreeModelCap();
      if (layoutRafId !== null) window.cancelAnimationFrame(layoutRafId);
      layoutRafId = window.requestAnimationFrame(() => {
        layoutRafId = null;
        scheduleCylinder();
      });
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncAndSchedule();
          })
        : null;
    resizeObserver?.observe(inner);

    syncAndSchedule();
    container.addEventListener('scroll', scheduleCylinder, { passive: true });
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });
    container.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (layoutRafId !== null) window.cancelAnimationFrame(layoutRafId);
      if (bounceResetTimer !== null) clearTimeout(bounceResetTimer);
      if (wheelBounceTimer !== null) clearTimeout(wheelBounceTimer);
      resizeObserver?.disconnect();
      container.removeEventListener('scroll', scheduleCylinder);
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
      container.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', handleResize);
      inner.style.transform = '';
      inner.style.transition = '';
      inner.style.transformStyle = '';
      container.style.perspective = '';
      container.style.maxHeight = '';
      const cards = Array.from(
        inner.querySelectorAll<HTMLElement>('[data-cylinder-card="true"]'),
      );
      resetCards(cards);
    };
  }, [
    sourceWarehouseId,
    groupedModelCards.length,
    modelSearch,
    selectedTeamFilter,
    editingSkuId,
  ]);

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
        parts.push(
          `Cantidad ajustada al stock disponible: ${clampedLabels.join(', ')}.`,
        );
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
        setLastCreatedTransfer({
          movement: res.movement,
          duplicate: res.duplicate,
        });
        onSuccess?.(res.movement, res.duplicate);
      }
      setSelectedQtyBySku({});
      setEditingSkuId(null);
      setOriginAdjustNotice(null);
      setNote('');
      opIdRef.current = makeOperationId();
      topAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  const destinationOptions = eligibleWarehouses.filter(
    (w) => w.id !== sourceWarehouseId,
  );
  const activeOriginName =
    eligibleWarehouses.find((w) => w.id === sourceWarehouseId)?.name ??
    'almacén de origen';

  return (
    <div
      ref={topAnchorRef}
      className="w-full space-y-5 pb-20 sm:pb-8"
      data-testid="warehouse-transfer-view"
    >
      {/* Encabezado de página completa */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
            <ArrowRightLeft className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Traslados entre Almacenes
            </h1>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
              Movimiento atómico todo-o-nada · El stock total global no cambia
            </p>
          </div>
        </div>

        {onNavigateToMovements && (
          <button
            type="button"
            data-testid="btn-go-to-movements-transfers"
            onClick={onNavigateToMovements}
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-[#0D1526] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Ver historial de traslados</span>
          </button>
        )}
      </div>

      {/* Aviso de éxito tras confirmar traslado */}
      {lastCreatedTransfer && (
        <div
          role="status"
          data-testid="transfer-view-success-banner"
          className="flex flex-col gap-3 rounded-xl border border-emerald-400/50 bg-emerald-50 p-4 text-xs text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-100 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-300"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="font-semibold text-emerald-900 dark:text-emerald-100">
                {lastCreatedTransfer.duplicate
                  ? 'Traslado ya registrado previamente (idempotencia aplicada)'
                  : 'Traslado registrado correctamente'}
              </p>
              <p className="mt-0.5 break-words text-emerald-800/90 dark:text-emerald-200/90">
                <strong>{lastCreatedTransfer.movement.quantity} uds</strong>:{' '}
                <strong>
                  {lastCreatedTransfer.movement.originWarehouseName ||
                    lastCreatedTransfer.movement.warehouseId}
                </strong>{' '}
                →{' '}
                <strong>
                  {lastCreatedTransfer.movement.destinationWarehouseName ||
                    lastCreatedTransfer.movement.targetWarehouseId}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="btn-transfer-view-receipt"
              onClick={() =>
                setActiveVoucher(
                  buildWarehouseTransferVoucher(lastCreatedTransfer.movement, {
                    warehouses: state.warehouses,
                    inventory: state.inventory,
                  }),
                )
              }
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100/70 dark:bg-emerald-500/20 dark:text-emerald-50 dark:hover:bg-emerald-500/30"
            >
              <Receipt className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Ver comprobante</span>
            </button>

            {onNavigateToMovements && (
              <button
                type="button"
                data-testid="btn-transfer-view-go-movements"
                onClick={onNavigateToMovements}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500"
              >
                <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Movimientos → Traslados</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setLastCreatedTransfer(null)}
              aria-label="Cerrar aviso de traslado"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-200/60 dark:text-emerald-200 dark:hover:bg-emerald-500/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
        {!canUseRestricted && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            Los almacenes no movilizables (dañados/mermas) solo pueden ser
            operados por el administrador principal.
          </div>
        )}

        {eligibleWarehouses.length < 2 ? (
          <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            Necesitas al menos 2 almacenes activos y autorizados para registrar
            un traslado.
          </div>
        ) : (
          <>
            {/* Origen y Destino */}
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] sm:p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="transfer-origin-wh"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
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
                    className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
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
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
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
                    className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-[#080F1E] dark:text-white"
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
            </section>

            {originAdjustNotice && (
              <div
                role="status"
                data-testid="transfer-origin-adjust-notice"
                className="flex items-start justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-50 px-3.5 py-3 text-xs text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200"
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

            {/* Selector visual/táctil a pantalla completa — Réplica exacta de «1. Seleccionar Franela Disponible» */}
            <section
              aria-labelledby="transfer-select-item-heading"
              className="rounded-xl border border-slate-800 bg-[#0D1526] px-2.5 py-3.5 sm:p-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="transfer-select-item-heading"
                  className="font-display text-lg font-semibold text-white"
                >
                  Seleccionar Franela Disponible
                </h2>
                <span className="truncate text-xs font-medium text-slate-300">
                  Origen: {activeOriginName}
                </span>
              </div>

              {availableSkus.length === 0 ? (
                <div className="mt-4 rounded-lg border border-slate-800 bg-[#080E1C] p-6 text-center text-sm text-slate-300">
                  No hay franelas con stock disponible en este almacén de
                  origen.
                </div>
              ) : (
                <div className="mt-3 space-y-3 sm:mt-4 sm:space-y-4">
                  {/* Buscador en tiempo real */}
                  <div>
                    <label htmlFor="transfer-model-search" className="sr-only">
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
                        className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#070D19] py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-60"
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
                        onClick={() => setTeamsDropdownOpen((prev) => !prev)}
                        className={`inline-flex min-h-[38px] min-w-0 max-w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                          selectedTeamFilter !== 'Todos' || teamsDropdownOpen
                            ? 'border-blue-500/70 bg-blue-600/20 text-blue-100 hover:bg-blue-600/30'
                            : 'border-slate-600 bg-[#080E1C] text-slate-100 hover:border-slate-400 hover:text-white'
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
                        className="shrink-0 whitespace-nowrap font-mono font-mono-num text-xs tabular-nums text-slate-300"
                      >
                        {groupedModelCards.length}{' '}
                        {groupedModelCards.length === 1 ? 'modelo' : 'modelos'}
                      </span>
                    </div>

                    {teamsDropdownOpen && (
                      <div
                        id="transfer-team-filter-panel"
                        role="group"
                        aria-label="Filtrar por equipo"
                        className="rounded-lg border border-slate-700 bg-[#080E1C] p-2.5"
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
                                    ? 'border-blue-400 bg-blue-600 text-white'
                                    : 'border-slate-600 bg-[#070D19] text-slate-200 hover:border-slate-400 hover:text-white'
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

                  {/* Tarjetas agrupadas por modelo en contenedor compacto (máx. 3 en móvil) con efecto 3D */}
                  {groupedModelCards.length === 0 ? (
                    <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-6 text-center text-sm text-slate-300">
                      No hay franelas disponibles en{' '}
                      <strong className="text-white">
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
                        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-white via-white/70 to-transparent dark:from-[#0D1526] dark:via-[#0D1526]/70 dark:to-transparent"
                      />
                      <div
                        ref={modelGridRef}
                        data-testid="transfer-model-cards-grid"
                        className="max-h-[430px] overflow-y-auto overscroll-contain py-1.5 pr-0.5 [perspective:900px] sm:max-h-[420px] sm:pr-1 xl:max-h-[440px]"
                      >
                        <div
                          ref={modelGridInnerRef}
                          className="grid grid-cols-1 gap-0 will-change-transform [transform-style:preserve-3d] sm:grid-cols-2 sm:gap-3 xl:grid-cols-3"
                        >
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
                          groupSelectedTotal > 0 || Boolean(editingSizeEntry);
                        const displayStockText = editingSizeEntry
                          ? `${editingSizeEntry.item.size}: ${editingSizeEntry.availableStock} disp.`
                          : activeSizeEntries.length === 1
                            ? `${activeSizeEntries[0].item.size}: ${activeSizeEntries[0].availableStock} disp.`
                            : `${totalGroupStock} disp.`;

                        return (
                          <article
                            key={group.groupKey}
                            data-testid={`transfer-model-group-card-${group.groupKey}`}
                            data-cylinder-card="true"
                            data-has-editing={editingSizeEntry ? 'true' : 'false'}
                            className={`flex min-w-0 flex-col justify-between transition-colors will-change-transform [backface-visibility:hidden] ${
                              isGroupActive
                                ? 'rounded-lg border-b border-blue-500/80 bg-blue-600/15 px-2.5 py-3 sm:rounded-xl sm:border sm:border-blue-400 sm:bg-blue-600/15 sm:p-4'
                                : 'rounded-none border-b border-slate-800 bg-transparent px-1.5 py-3 last:border-b-0 sm:rounded-xl sm:border sm:border-slate-800 sm:bg-[#080E1C] sm:p-4'
                            }`}
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-white">
                                  {group.model}
                                </h3>
                                <span className="shrink-0 text-[11px] font-medium text-slate-300">
                                  {group.version}
                                </span>
                              </div>

                              <div className="mt-2.5 flex items-start justify-between gap-2 sm:mt-3">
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
                                        ? Math.floor(Number(rawValue) || 0)
                                        : 0;
                                      const isActiveSize =
                                        hasEntry &&
                                        (parsedQty > 0 || isEditingThisSize);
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
                                            className={`font-mono-num min-h-[38px] w-full whitespace-nowrap rounded-md border px-2 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50 ${
                                              isActiveSize
                                                ? 'border-blue-300 bg-blue-600 text-white shadow-sm'
                                                : 'border-slate-600 bg-[#070D19] text-white hover:border-slate-400 hover:bg-slate-800/80'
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
                                                  parsed > availableStock
                                                    ? String(availableStock)
                                                    : parsed === 0
                                                      ? '0'
                                                      : String(parsed);
                                                setSelectedQtyBySku((prev) => ({
                                                  ...prev,
                                                  [item.id]: nextValue,
                                                }));
                                              }}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  e.preventDefault();
                                                  e.currentTarget.blur();
                                                }
                                              }}
                                              onBlur={() => {
                                                const parsed = Math.floor(
                                                  Number(
                                                    selectedQtyBySku[item.id],
                                                  ) || 0,
                                                );
                                                if (parsed <= 0) {
                                                  setSelectedQtyBySku(
                                                    (prev) => {
                                                      const next = { ...prev };
                                                      delete next[item.id];
                                                      return next;
                                                    },
                                                  );
                                                } else {
                                                  const safeQty = Math.min(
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
                                                setEditingSkuId((prev) =>
                                                  prev === item.id
                                                    ? null
                                                    : prev,
                                                );
                                              }}
                                              className="font-mono-num min-h-[38px] w-12 rounded-md border border-blue-400 bg-[#070D19] px-1 py-0.5 text-center text-base font-bold text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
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
                                              className={`font-mono-num inline-flex min-h-[38px] w-full items-center justify-center whitespace-nowrap rounded-md border px-1.5 py-1 text-sm font-bold leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50 ${
                                                isActiveSize
                                                  ? 'border-blue-400 bg-blue-600 text-white hover:bg-blue-500'
                                                  : 'border-slate-500 bg-slate-800 text-white hover:border-blue-400 hover:bg-blue-600/30 hover:text-white'
                                              }`}
                                            >
                                              {isActiveSize ? displayQty : '+'}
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
                                    className={`font-mono-num inline-flex min-h-[38px] min-w-[52px] items-center justify-center whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-bold transition-colors ${
                                      groupSelectedTotal > 0
                                        ? 'border-blue-400 bg-blue-600/25 text-blue-100'
                                        : 'border-slate-700 bg-[#070D19] text-slate-300'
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
                            <div className="mt-2.5 border-t border-slate-800/80 pt-2">
                              <span
                                data-testid={`transfer-group-stock-${group.groupKey}`}
                                className="font-mono-num text-xs font-medium text-slate-300"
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
                        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-6 bg-gradient-to-t from-white via-white/70 to-transparent dark:from-[#0D1526] dark:via-[#0D1526]/70 dark:to-transparent"
                      />
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Resumen compacto de ítems seleccionados */}
            {selectedEntries.length > 0 && (
              <section
                data-testid="transfer-selected-summary"
                className="space-y-2.5 rounded-xl border border-blue-500/35 bg-blue-50/80 p-4 dark:border-blue-500/40 dark:bg-blue-950/25"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Resumen del traslado ({selectedEntries.length}{' '}
                    {selectedEntries.length === 1 ? 'ítem' : 'ítems'})
                  </h3>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setSelectedQtyBySku({});
                      setEditingSkuId(null);
                      setOriginAdjustNotice(null);
                      opIdRef.current = makeOperationId();
                    }}
                    className="text-xs font-semibold text-slate-600 transition-colors hover:text-red-600 disabled:opacity-50 dark:text-slate-300 dark:hover:text-red-400"
                  >
                    Limpiar todo
                  </button>
                </div>

                <ul className="space-y-2">
                  {selectedEntries.map(
                    ({ item, availableStock, qty, version }) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs dark:border-slate-700/80 dark:bg-[#080E1C]"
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

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() =>
                              handleStepSelectedQty(item.id, -1, availableStock)
                            }
                            aria-label={`Disminuir cantidad de ${item.model} ${version} talla ${item.size}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="font-mono-num min-w-[26px] text-center text-xs font-bold text-slate-900 dark:text-white">
                            {qty}
                          </span>
                          <button
                            type="button"
                            disabled={isSubmitting || qty >= availableStock}
                            onClick={() =>
                              handleStepSelectedQty(item.id, 1, availableStock)
                            }
                            aria-label={`Aumentar cantidad de ${item.model} ${version} talla ${item.size}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleRemoveSelectedSku(item.id)}
                            aria-label={`Quitar ${item.model} ${version} talla ${item.size}`}
                            className="ml-0.5 inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 text-slate-600 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-red-500/50 dark:hover:bg-red-500/15 dark:hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    ),
                  )}
                </ul>
              </section>
            )}

            {/* Motivo / Nota y barra de confirmación */}
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#0D1526] sm:p-5">
              <div>
                <label
                  htmlFor="transfer-note"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200"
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
                  className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-[#080F1E] dark:text-white dark:placeholder:text-slate-500"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  data-testid="transfer-modal-error"
                  className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-300"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-sm text-slate-700 dark:text-slate-300">
                  Total a trasladar:{' '}
                  <strong className="font-mono-num text-indigo-600 dark:text-indigo-300">
                    {totalUnits} {totalUnits === 1 ? 'unidad' : 'unidades'}
                  </strong>
                </div>

                <div className="flex items-center gap-2">
                  {onNavigateToMovements && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={onNavigateToMovements}
                      className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-[#080F1E] dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Volver a Movimientos
                    </button>
                  )}
                  <button
                    type="submit"
                    data-testid="btn-confirm-transfer"
                    disabled={
                      isSubmitting ||
                      eligibleWarehouses.length < 2 ||
                      availableSkus.length === 0 ||
                      totalUnits <= 0
                    }
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-indigo-600 px-5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    <ArrowRightLeft
                      className="h-4 w-4"
                      aria-hidden="true"
                    />
                    <span>
                      {isSubmitting ? 'Registrando...' : 'Confirmar Traslado'}
                    </span>
                  </button>
                </div>
              </div>
            </section>
          </>
        )}
      </form>

      <VoucherReceiptModal
        voucher={activeVoucher}
        brandIdentity={brandIdentity}
        onClose={() => setActiveVoucher(null)}
      />
    </div>
  );
}

/**
 * Compatibilidad con referencias previas: renderiza el sub-módulo a pantalla completa dentro de un contenedor si se invoca como modal.
 */
export function WarehouseTransferModal({
  isOpen,
  state,
  currentUser,
  brandIdentity,
  onClose,
  onSubmitTransfer,
  onSuccess,
}: WarehouseTransferModalProps) {
  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-50 p-3 dark:bg-[#060B16] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Nuevo Traslado entre Almacenes"
      data-testid="warehouse-transfer-modal"
    >
      <div className="mx-auto w-full max-w-6xl">
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar traslado"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0D1526] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
            Cerrar
          </button>
        </div>
        <WarehouseTransferView
          state={state}
          currentUser={currentUser}
          brandIdentity={brandIdentity}
          onSubmitTransfer={onSubmitTransfer}
          onSuccess={(movement, duplicate) => {
            onSuccess(movement, duplicate);
            onClose();
          }}
        />
      </div>
    </div>
  );
}
