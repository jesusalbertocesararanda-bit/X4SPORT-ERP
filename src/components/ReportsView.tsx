import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownUp,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  PackageCheck,
  Receipt,
  RotateCcw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Users,
} from 'lucide-react';
import type { AppState, BrandIdentityConfig } from '../types/erp';
import type { ERPUser } from '../utils/auth';
import { formatUSD } from '../utils/finance';
import {
  resolveVoucherFromReportRow,
  type ReportRowVoucherSource,
} from '../utils/movementVoucherResolver';
import {
  buildCanonicalTeamOptions,
  buildMultiReportExcelSheetData,
  countActiveMultiReportFilters,
  DEFAULT_MULTI_REPORT_FILTERS,
  EMPTY_REPORT_SORT_STATE,
  filterAdjustmentsMulti,
  filterAvailableStockMulti,
  filterBulkImportsMulti,
  filterCustomersMulti,
  filterPurchasesMulti,
  filterReturnsMulti,
  filterSalesMulti,
  filterStockMovementsMulti,
  getNextSortConfig,
  sortAdjustmentsReportRows,
  sortAvailableStockReportRows,
  sortBulkImportsReportRows,
  sortCustomersReportRows,
  sortPurchasesReportRows,
  sortReturnsReportRows,
  sortSalesReportRows,
  sortStockMovementsReportRows,
  toLegacyReportFilters,
  type MultiReportFilters,
  type MultiSelectOption,
  type ReportSortState,
  type SortDirection,
  type TableSortConfig,
} from '../utils/reportFilters';
import {
  buildAdjustmentsReportRows,
  buildAvailableStockReportRows,
  buildBulkImportsReportRows,
  buildPurchasesReportRows,
  buildReturnsReportRows,
  buildSalesReportRows,
  buildStockMovementsReportRows,
  type ReportFilters,
  type ReportSummaryTotals,
  type ReportType,
} from '../utils/reports';
import { summarizeSalesLayers } from '../utils/salesLayerBreakdown';
import type { VoucherReceiptData } from '../utils/voucherBuilders';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import { ReportDocumentModal } from './ReportDocumentModal';
import { VoucherReceiptModal } from './VoucherReceiptModal';
import {
  ALL_WAREHOUSES_FILTER_VALUE,
  getFilteredStateForWarehouse,
  getWarehouseFilterOptions,
  isAllWarehousesFilter,
} from '../utils/warehouses';

interface ReportsViewProps {
  state: AppState;
  currentUser?: ERPUser | null;
  brandIdentity?: BrandIdentityConfig;
}

interface ReportTabMeta {
  id: ReportType;
  label: string;
  shortLabel: string;
  icon: typeof ShoppingBag;
  description: string;
  applicableFilters: (keyof MultiReportFilters)[];
  legacyApplicableFilters: (keyof ReportFilters)[];
  totalUsdLabel: string;
  totalUnitsLabel: string;
}

const REPORT_TABS: ReportTabMeta[] = [
  {
    id: 'ventas',
    label: 'Ventas',
    shortLabel: 'Ventas',
    icon: ShoppingBag,
    description: 'Detalle por línea vendida, vendedor, condición contado/crédito y método de pago.',
    applicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'teams',
      'sizes',
      'versions',
      'customer',
      'city',
      'sellers',
      'paymentConditions',
      'amountMin',
      'amountMax',
    ],
    legacyApplicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'size',
      'version',
      'customer',
      'city',
      'seller',
      'paymentCondition',
      'amountMin',
      'amountMax',
    ],
    totalUsdLabel: 'Total Facturado (USDT)',
    totalUnitsLabel: 'Total Unidades',
  },
  {
    id: 'compras',
    label: 'Compras',
    shortLabel: 'Compras',
    icon: ShoppingCart,
    description: 'Lotes e ítems de importación marítima y aérea, costo landed y tasa USDT.',
    applicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'teams',
      'sizes',
      'versions',
      'shippingTypes',
      'amountMin',
      'amountMax',
    ],
    legacyApplicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'size',
      'version',
      'shippingType',
      'amountMin',
      'amountMax',
    ],
    totalUsdLabel: 'Total Landed (USDT)',
    totalUnitsLabel: 'Total Unidades',
  },
  {
    id: 'clientes',
    label: 'Clientes',
    shortLabel: 'Clientes',
    icon: Users,
    description: 'Directorio consolidado de clientes, compras filtradas, unidades y saldo CxC.',
    applicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'teams',
      'sizes',
      'versions',
      'customer',
      'city',
      'sellers',
      'paymentConditions',
      'amountMin',
      'amountMax',
    ],
    legacyApplicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'size',
      'version',
      'customer',
      'city',
      'seller',
      'paymentCondition',
      'amountMin',
      'amountMax',
    ],
    totalUsdLabel: 'Total Comprado (USDT)',
    totalUnitsLabel: 'Total Unidades',
  },
  {
    id: 'devoluciones',
    label: 'Devoluciones y Cambios',
    shortLabel: 'Devoluciones y Cambios',
    icon: ArrowLeftRight,
    description: 'Cambios de talla/modelo, reembolsos y diferencias netas en caja.',
    applicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'teams',
      'sizes',
      'versions',
      'customer',
      'city',
      'sellers',
      'amountMin',
      'amountMax',
    ],
    legacyApplicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'size',
      'version',
      'customer',
      'city',
      'seller',
      'amountMin',
      'amountMax',
    ],
    totalUsdLabel: 'Diferencia Neta (USDT)',
    totalUnitsLabel: 'Unidades Devueltas',
  },
  {
    id: 'ajustes',
    label: 'Ajustes de Inventario',
    shortLabel: 'Ajustes de Inventario',
    icon: ClipboardList,
    description: 'Entradas, salidas manuales, descruces y merma FIFO auditada.',
    applicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'teams',
      'sizes',
      'versions',
      'amountMin',
      'amountMax',
    ],
    legacyApplicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'size',
      'version',
      'amountMin',
      'amountMax',
    ],
    totalUsdLabel: 'Merma FIFO (USDT)',
    totalUnitsLabel: 'Variación Neta (uds)',
  },
  {
    id: 'movimientos',
    label: 'Salidas y Entradas',
    shortLabel: 'Salidas y Entradas',
    icon: ArrowDownUp,
    description: 'Movimientos consolidados de stock: compras, ventas, devoluciones y ajustes.',
    applicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'teams',
      'sizes',
      'versions',
      'customer',
      'city',
      'sellers',
      'paymentConditions',
      'shippingTypes',
      'amountMin',
      'amountMax',
    ],
    legacyApplicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'size',
      'version',
      'customer',
      'city',
      'seller',
      'paymentCondition',
      'shippingType',
      'amountMin',
      'amountMax',
    ],
    totalUsdLabel: 'Valor Movimientos (USDT)',
    totalUnitsLabel: 'Unidades Movidas',
  },
  {
    id: 'cargas',
    label: 'Cargas Masivas',
    shortLabel: 'Cargas Masivas',
    icon: FileSpreadsheet,
    description: 'Historial de importaciones de respaldo y sincronizaciones por Excel (.xlsx).',
    applicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'amountMin',
      'amountMax',
    ],
    legacyApplicableFilters: [
      'dateFrom',
      'dateTo',
      'search',
      'amountMin',
      'amountMax',
    ],
    totalUsdLabel: 'Volumen Importado (USDT)',
    totalUnitsLabel: 'Unidades Procesadas',
  },
  {
    id: 'inventario',
    label: 'Stock Disponible',
    shortLabel: 'Stock Disponible',
    icon: PackageCheck,
    description: 'Franelas disponibles en stock (> 0 uds) desglosadas por talla, PVP y valor FIFO.',
    applicableFilters: ['search', 'teams', 'sizes', 'versions', 'amountMin', 'amountMax'],
    legacyApplicableFilters: ['search', 'size', 'version', 'amountMin', 'amountMax'],
    totalUsdLabel: 'Valor Inventario FIFO (USDT)',
    totalUnitsLabel: 'Total Disponible (uds)',
  },
];

const VERSION_OPTIONS: MultiSelectOption[] = [
  { value: 'Player', label: 'Player' },
  { value: 'Retro', label: 'Retro' },
  { value: 'Fans', label: 'Fans' },
];

const SELLER_OPTIONS: MultiSelectOption[] = [
  { value: 'Jesús', label: 'Jesús' },
  { value: 'Josué', label: 'Josué' },
  { value: 'Gabriel', label: 'Gabriel' },
  { value: 'Sin Asignar', label: 'Sin Asignar' },
];

const PAYMENT_CONDITION_OPTIONS: MultiSelectOption[] = [
  { value: 'Contado', label: 'Contado' },
  { value: 'Crédito', label: 'Crédito' },
];

const SHIPPING_TYPE_OPTIONS: MultiSelectOption[] = [
  { value: 'Marítimo', label: 'Marítimo' },
  { value: 'Aéreo', label: 'Aéreo' },
];

interface SortableThProps {
  label: ReactNode;
  columnKey: string;
  defaultDirection: SortDirection;
  activeSort: TableSortConfig | null;
  onSort: (columnKey: string, defaultDirection: SortDirection) => void;
  align?: 'left' | 'center' | 'right';
  className?: string;
}

function SortableTh({
  label,
  columnKey,
  defaultDirection,
  activeSort,
  onSort,
  align = 'left',
  className = '',
}: SortableThProps) {
  const isActive = activeSort?.key === columnKey;
  const direction = isActive ? activeSort.direction : null;
  const ariaSort = isActive
    ? direction === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';
  const justifyClass =
    align === 'right'
      ? 'justify-end text-right'
      : align === 'center'
        ? 'justify-center text-center'
        : 'justify-start text-left';

  return (
    <th scope="col" aria-sort={ariaSort} className={`p-0 ${className}`}>
      <button
        type="button"
        onClick={() => onSort(columnKey, defaultDirection)}
        className={`flex w-full min-h-[40px] cursor-pointer select-none items-center gap-1.5 px-3 py-2.5 uppercase tracking-wider transition-colors hover:bg-slate-800/50 hover:text-white ${justifyClass} ${
          isActive ? 'text-blue-400 font-semibold' : 'text-slate-400'
        }`}
      >
        <span>{label}</span>
        {isActive ? (
          direction === 'asc' ? (
            <ArrowUp className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 shrink-0 opacity-45" aria-hidden="true" />
        )}
      </button>
    </th>
  );
}

const STANDARD_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;

export function ReportsView({
  state,
  currentUser,
  brandIdentity,
}: ReportsViewProps) {
  const [reportType, setReportType] = useState<ReportType>('ventas');
  const [filters, setFilters] = useState<MultiReportFilters>(
    DEFAULT_MULTI_REPORT_FILTERS,
  );
  const [warehouseFilter, setWarehouseFilter] = useState<string>(
    ALL_WAREHOUSES_FILTER_VALUE,
  );
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const [sortState, setSortState] = useState<ReportSortState>(
    EMPTY_REPORT_SORT_STATE,
  );
  const [isDocModalOpen, setIsDocModalOpen] = useState(false);
  const [activeVoucher, setActiveVoucher] = useState<VoucherReceiptData | null>(null);
  const [isLayersOpen, setIsLayersOpen] = useState(true);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleOpenRowVoucher = (source: ReportRowVoucherSource) => {
    const resolved = resolveVoucherFromReportRow(source, state);
    if (resolved) {
      setActiveVoucher(resolved);
    }
  };

  const handleToggleSort = (
    columnKey: string,
    defaultDirection: SortDirection,
  ) => {
    setSortState((prev) => ({
      ...prev,
      [reportType]: getNextSortConfig(
        prev[reportType],
        columnKey,
        defaultDirection,
      ),
    }));
  };

  const warehouseFilterOptions = useMemo(
    () => getWarehouseFilterOptions(state.warehouses),
    [state.warehouses],
  );

  const effectiveState = useMemo(
    () => getFilteredStateForWarehouse(state, warehouseFilter),
    [state, warehouseFilter],
  );

  const activeTabMeta = useMemo(
    () => REPORT_TABS.find((t) => t.id === reportType) ?? REPORT_TABS[0],
    [reportType],
  );

  const activeSort = sortState[reportType];

  const supportsFilter = (key: keyof MultiReportFilters) =>
    activeTabMeta.applicableFilters.includes(key);

  const activeFilterCount = useMemo(
    () =>
      countActiveMultiReportFilters(filters, activeTabMeta.applicableFilters) +
      (isAllWarehousesFilter(warehouseFilter) ? 0 : 1),
    [filters, activeTabMeta, warehouseFilter],
  );

  const availableSizes = useMemo(() => {
    const sizeSet = new Set<string>(STANDARD_SIZES);
    (effectiveState.inventory ?? []).forEach((item) => {
      if (item.size?.trim()) sizeSet.add(item.size.trim());
    });
    (effectiveState.sales ?? []).forEach((sale) => {
      if (sale.size?.trim()) sizeSet.add(sale.size.trim());
      (sale.items ?? []).forEach((li) => {
        if (li.size?.trim()) sizeSet.add(li.size.trim());
      });
    });
    const extraSizes = Array.from(sizeSet)
      .filter((s) => !(STANDARD_SIZES as readonly string[]).includes(s))
      .sort((a, b) => a.localeCompare(b));
    return [...STANDARD_SIZES, ...extraSizes];
  }, [effectiveState.inventory, effectiveState.sales]);

  const sizeOptions = useMemo<MultiSelectOption[]>(
    () => availableSizes.map((s) => ({ value: s, label: s })),
    [availableSizes],
  );

  // Filas base de cada pestaña (memorizadas una sola vez por cambio de effectiveState)
  const baseSalesRows = useMemo(
    () => buildSalesReportRows(effectiveState),
    [effectiveState],
  );
  const basePurchasesRows = useMemo(
    () => buildPurchasesReportRows(effectiveState),
    [effectiveState],
  );
  const baseReturnsRows = useMemo(
    () => buildReturnsReportRows(effectiveState),
    [effectiveState],
  );
  const baseAdjustmentsRows = useMemo(
    () => buildAdjustmentsReportRows(effectiveState),
    [effectiveState],
  );
  const baseMovementsRows = useMemo(
    () => buildStockMovementsReportRows(effectiveState),
    [effectiveState],
  );
  const baseBulkImportsRows = useMemo(
    () => buildBulkImportsReportRows(effectiveState),
    [effectiveState],
  );
  const baseAvailableStockRows = useMemo(
    () => buildAvailableStockReportRows(effectiveState),
    [effectiveState],
  );

  // Opciones canónicas de Equipo(s) por pestaña real (evita duplicados y solo muestra "Sin equipo" si aplica)
  const teamOptions = useMemo<MultiSelectOption[]>(() => {
    const entries: Array<{ team?: string; model?: string }> = [];
    if (reportType === 'ventas') {
      baseSalesRows.forEach((r) =>
        entries.push({ team: r.team, model: r.modelLabel }),
      );
    } else if (reportType === 'compras') {
      basePurchasesRows.forEach((r) =>
        entries.push({ team: r.team, model: r.model }),
      );
    } else if (reportType === 'clientes') {
      (effectiveState.sales ?? []).forEach((s) => {
        if (s.voided) return;
        if (s.items && s.items.length > 0) {
          s.items.forEach((it) =>
            entries.push({ team: it.team || s.team, model: it.modelLabel }),
          );
        } else {
          entries.push({ team: s.team, model: s.modelLabel });
        }
      });
    } else if (reportType === 'devoluciones') {
      baseReturnsRows.forEach((r) => {
        entries.push({ model: r.returnedModelLabel });
        if (r.replacementModelLabel) {
          entries.push({ model: r.replacementModelLabel });
        }
      });
    } else if (reportType === 'ajustes') {
      baseAdjustmentsRows.forEach((r) => {
        entries.push({ model: r.modelLabel });
        if (r.targetModelLabel) {
          entries.push({ model: r.targetModelLabel });
        }
      });
    } else if (reportType === 'movimientos') {
      baseMovementsRows.forEach((r) =>
        entries.push({ team: r.team, model: r.modelLabel }),
      );
    } else if (reportType === 'inventario') {
      baseAvailableStockRows.forEach((r) =>
        entries.push({ team: r.team, model: r.model }),
      );
    }
    return buildCanonicalTeamOptions(entries);
  }, [
    reportType,
    effectiveState.sales,
    baseSalesRows,
    basePurchasesRows,
    baseReturnsRows,
    baseAdjustmentsRows,
    baseMovementsRows,
    baseAvailableStockRows,
  ]);

  // Suggestions for Ciudad & Cliente datalists
  const { knownCustomers, knownCities } = useMemo(() => {
    const custSet = new Set<string>();
    const citySet = new Set<string>();

    (state.customers ?? []).forEach((c) => {
      if (c.name?.trim()) custSet.add(c.name.trim());
      if (c.city?.trim()) citySet.add(c.city.trim());
    });
    (state.sales ?? []).forEach((s) => {
      if (s.customerName?.trim()) custSet.add(s.customerName.trim());
      if (s.customerCity?.trim()) citySet.add(s.customerCity.trim());
    });
    (state.receivables ?? []).forEach((r) => {
      if (r.debtor?.trim()) custSet.add(r.debtor.trim());
    });

    return {
      knownCustomers: Array.from(custSet).sort((a, b) => a.localeCompare(b)),
      knownCities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
    };
  }, [state.customers, state.sales, state.receivables]);

  // Pipeline: Datos base -> Filtros cruzados (OR interno + AND cruzado + Equipo(s)) -> Ordenamiento activo
  const salesResult = useMemo(
    () => filterSalesMulti(baseSalesRows, filters),
    [baseSalesRows, filters],
  );
  const sortedSalesRows = useMemo(
    () => sortSalesReportRows(salesResult.rows, sortState.ventas),
    [salesResult.rows, sortState.ventas],
  );
  const salesLayerSummary = useMemo(() => {
    if (reportType !== 'ventas') return null;
    return summarizeSalesLayers(effectiveState.sales ?? [], {
      matchedRows: salesResult.rows,
      receivables: effectiveState.receivables,
    });
  }, [reportType, effectiveState.sales, effectiveState.receivables, salesResult.rows]);

  const purchasesResult = useMemo(
    () => filterPurchasesMulti(basePurchasesRows, filters),
    [basePurchasesRows, filters],
  );
  const sortedPurchasesRows = useMemo(
    () => sortPurchasesReportRows(purchasesResult.rows, sortState.compras),
    [purchasesResult.rows, sortState.compras],
  );

  const customersResult = useMemo(
    () => filterCustomersMulti(effectiveState, filters),
    [effectiveState, filters],
  );
  const sortedCustomersRows = useMemo(
    () => sortCustomersReportRows(customersResult.rows, sortState.clientes),
    [customersResult.rows, sortState.clientes],
  );

  const returnsResult = useMemo(
    () => filterReturnsMulti(baseReturnsRows, filters),
    [baseReturnsRows, filters],
  );
  const sortedReturnsRows = useMemo(
    () => sortReturnsReportRows(returnsResult.rows, sortState.devoluciones),
    [returnsResult.rows, sortState.devoluciones],
  );

  const adjustmentsResult = useMemo(
    () => filterAdjustmentsMulti(baseAdjustmentsRows, filters),
    [baseAdjustmentsRows, filters],
  );
  const sortedAdjustmentsRows = useMemo(
    () => sortAdjustmentsReportRows(adjustmentsResult.rows, sortState.ajustes),
    [adjustmentsResult.rows, sortState.ajustes],
  );

  const movementsResult = useMemo(
    () => filterStockMovementsMulti(baseMovementsRows, filters),
    [baseMovementsRows, filters],
  );
  const sortedMovementsRows = useMemo(
    () =>
      sortStockMovementsReportRows(movementsResult.rows, sortState.movimientos),
    [movementsResult.rows, sortState.movimientos],
  );

  const bulkImportsResult = useMemo(
    () => filterBulkImportsMulti(baseBulkImportsRows, filters),
    [baseBulkImportsRows, filters],
  );
  const sortedBulkImportsRows = useMemo(
    () => sortBulkImportsReportRows(bulkImportsResult.rows, sortState.cargas),
    [bulkImportsResult.rows, sortState.cargas],
  );

  const availableStockResult = useMemo(
    () => filterAvailableStockMulti(baseAvailableStockRows, filters),
    [baseAvailableStockRows, filters],
  );
  const sortedAvailableStockRows = useMemo(
    () =>
      sortAvailableStockReportRows(
        availableStockResult.rows,
        sortState.inventario,
      ),
    [availableStockResult.rows, sortState.inventario],
  );

  const activeTotals: ReportSummaryTotals = useMemo(() => {
    switch (reportType) {
      case 'ventas':
        return salesResult.totals;
      case 'compras':
        return purchasesResult.totals;
      case 'clientes':
        return customersResult.totals;
      case 'devoluciones':
        return returnsResult.totals;
      case 'ajustes':
        return adjustmentsResult.totals;
      case 'movimientos':
        return movementsResult.totals;
      case 'cargas':
        return bulkImportsResult.totals;
      case 'inventario':
        return availableStockResult.totals;
    }
  }, [
    reportType,
    salesResult.totals,
    purchasesResult.totals,
    customersResult.totals,
    returnsResult.totals,
    adjustmentsResult.totals,
    movementsResult.totals,
    bulkImportsResult.totals,
    availableStockResult.totals,
  ]);

  const legacyFilters = useMemo(
    () => toLegacyReportFilters(filters),
    [filters],
  );

  const updateFilter = <K extends keyof MultiReportFilters>(
    key: K,
    value: MultiReportFilters[K],
  ) => {
    setFeedback(null);
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleClearFilters = () => {
    setFeedback(null);
    setOpenDropdownId(null);
    setFilters(DEFAULT_MULTI_REPORT_FILTERS);
    setWarehouseFilter(ALL_WAREHOUSES_FILTER_VALUE);
  };

  const handleExportExcel = () => {
    setFeedback(null);
    if (typeof window === 'undefined' || !window.XLSX) {
      setFeedback({
        type: 'error',
        text: 'La librería SheetJS (xlsx) aún está cargando o no está disponible sin conexión.',
      });
      return;
    }

    const payload = buildMultiReportExcelSheetData(
      reportType,
      state,
      filters,
      sortState,
    );
    if (payload.rows.length === 0) {
      setFeedback({
        type: 'error',
        text: 'No hay registros filtrados visibles para exportar en este reporte.',
      });
      return;
    }

    const XLSX = window.XLSX;
    const sheetData = [payload.headers, ...payload.rows, payload.totalsRow];
    const ws = XLSX.utils.aoa_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, payload.sheetName);
    XLSX.writeFile(wb, payload.fileName);

    setFeedback({
      type: 'success',
      text: `Reporte "${activeTabMeta.label}" exportado (${payload.rows.length} registros filtrados + fila de totales).`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-white sm:text-2xl">
            Reportes Operativos y Financieros
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            {activeTabMeta.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="btn-view-report-document"
            onClick={() => {
              setFeedback(null);
              setIsDocModalOpen(true);
            }}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-sky-500/50 bg-sky-500/15 px-4 py-2.5 text-xs font-semibold text-sky-300 shadow-md transition-colors hover:bg-sky-500/25 hover:text-white"
          >
            <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
            Ver Documento
          </button>

          <button
            type="button"
            data-testid="btn-download-report-excel"
            onClick={handleExportExcel}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-emerald-500"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            Descargar Reporte en Excel (.xlsx)
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border border-red-500/35 bg-red-500/10 text-red-200'
              : 'border border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. Selector de Tipo de Reporte (8 Vistas Unificadas) */}
      <div
        role="tablist"
        aria-label="Selector de tipo de reporte"
        className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800 bg-[#080E1C] p-2 sm:grid-cols-4 xl:grid-cols-8"
      >
        {REPORT_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = reportType === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`report-tab-${tab.id}`}
              onClick={() => {
                setFeedback(null);
                setOpenDropdownId(null);
                setReportType(tab.id);
              }}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-all text-center ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-950/50'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="leading-tight">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* 2. Motor de Filtros Cruzados (Lógica AND en Tiempo Real) */}
      <div className="relative z-20 overflow-visible rounded-2xl border border-slate-800 bg-[#080E1C] p-4 sm:p-5 space-y-4 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Filter className="h-4 w-4 text-blue-400" aria-hidden="true" />
            <span>Motor de Filtros Cruzados (Lógica AND)</span>
            {activeFilterCount > 0 && (
              <span className="ml-1 rounded-md border border-blue-500/40 bg-blue-500/15 px-2 py-0.5 text-[11px] font-semibold text-blue-300">
                {activeFilterCount} activo{activeFilterCount === 1 ? '' : 's'}
              </span>
            )}
          </div>

          <button
            type="button"
            data-testid="btn-clear-report-filters"
            onClick={handleClearFilters}
            disabled={activeFilterCount === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-45 disabled:pointer-events-none"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Limpiar Filtros
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          {/* Fecha Desde */}
          {supportsFilter('dateFrom') && (
            <div>
              <label
                htmlFor="filter-date-from"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Fecha Desde
              </label>
              <input
                id="filter-date-from"
                type="date"
                value={filters.dateFrom}
                onChange={(e) => updateFilter('dateFrom', e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          {/* Fecha Hasta */}
          {supportsFilter('dateTo') && (
            <div>
              <label
                htmlFor="filter-date-to"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Fecha Hasta
              </label>
              <input
                id="filter-date-to"
                type="date"
                value={filters.dateTo}
                onChange={(e) => updateFilter('dateTo', e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          {/* Buscador Modelo / Equipo / Jugador */}
          {supportsFilter('search') && (
            <div className="sm:col-span-2">
              <label
                htmlFor="filter-search"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                {reportType === 'cargas'
                  ? 'Archivo / Usuario / Hoja'
                  : 'Modelo / Equipo / Jugador / Ref.'}
              </label>
              <div className="relative">
                <Search
                  className="absolute left-3 top-2.5 h-4 w-4 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  id="filter-search"
                  type="text"
                  value={filters.search}
                  onChange={(e) => updateFilter('search', e.target.value)}
                  placeholder={
                    reportType === 'cargas'
                      ? 'Nombre de archivo .xlsx, usuario...'
                      : 'Ej. Real Madrid, Vinotinto, Yamal, #0001...'
                  }
                  className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] pl-9 pr-3 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Almacén / Ubicación (filtro global AND) */}
          <div>
            <label
              htmlFor="filter-warehouse"
              className="block text-[11px] font-medium text-slate-300 mb-1"
            >
              Almacén / Ubicación
            </label>
            <select
              id="filter-warehouse"
              data-testid="filter-reports-warehouse"
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 text-xs text-white focus:border-blue-500 focus:outline-none"
            >
              <option value={ALL_WAREHOUSES_FILTER_VALUE}>
                Todos los almacenes
              </option>
              {warehouseFilterOptions.map((wh) => (
                <option key={wh.id} value={wh.id}>
                  {wh.label}
                </option>
              ))}
            </select>
          </div>

          {/* Equipo(s) */}
          {supportsFilter('teams') && (
            <div>
              <label
                htmlFor="filter-teams"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Equipo(s)
              </label>
              <MultiSelectDropdown
                id="filter-teams"
                label="Equipo(s)"
                placeholder="Todos los equipos"
                options={teamOptions}
                selectedValues={filters.teams}
                onChange={(next) => updateFilter('teams', next)}
                unitPlural="equipos"
                alwaysShowSearch
                searchPlaceholder="Buscar equipo..."
                isOpen={openDropdownId === 'teams'}
                onOpenChange={(open) => setOpenDropdownId(open ? 'teams' : null)}
                testId="filter-teams-dropdown"
              />
            </div>
          )}

          {/* Talla */}
          {supportsFilter('sizes') && (
            <div>
              <label
                htmlFor="filter-size"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Talla
              </label>
              <MultiSelectDropdown
                id="filter-size"
                label="Talla"
                placeholder="Todas las tallas"
                options={sizeOptions}
                selectedValues={filters.sizes}
                onChange={(next) => updateFilter('sizes', next)}
                unitPlural="tallas"
                searchPlaceholder="Buscar talla..."
                isOpen={openDropdownId === 'sizes'}
                onOpenChange={(open) => setOpenDropdownId(open ? 'sizes' : null)}
                testId="filter-size-dropdown"
              />
            </div>
          )}

          {/* Versión */}
          {supportsFilter('versions') && (
            <div>
              <label
                htmlFor="filter-version"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Versión
              </label>
              <MultiSelectDropdown
                id="filter-version"
                label="Versión"
                placeholder="Todas las versiones"
                options={VERSION_OPTIONS}
                selectedValues={filters.versions}
                onChange={(next) => updateFilter('versions', next)}
                unitPlural="versiones"
                isOpen={openDropdownId === 'versions'}
                onOpenChange={(open) =>
                  setOpenDropdownId(open ? 'versions' : null)
                }
                testId="filter-version-dropdown"
              />
            </div>
          )}

          {/* Cliente */}
          {supportsFilter('customer') && (
            <div>
              <label
                htmlFor="filter-customer"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Cliente
              </label>
              <input
                id="filter-customer"
                type="text"
                list="report-customers-list"
                value={filters.customer}
                onChange={(e) => updateFilter('customer', e.target.value)}
                placeholder="Nombre del cliente..."
                className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
              <datalist id="report-customers-list">
                {knownCustomers.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          )}

          {/* Ciudad / Ubicación */}
          {supportsFilter('city') && (
            <div>
              <label
                htmlFor="filter-city"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Ciudad / Ubicación
              </label>
              <input
                id="filter-city"
                type="text"
                list="report-cities-list"
                value={filters.city}
                onChange={(e) => updateFilter('city', e.target.value)}
                placeholder="Ej. Guacara, Valencia..."
                className="w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
              <datalist id="report-cities-list">
                {knownCities.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          )}

          {/* Vendedor */}
          {supportsFilter('sellers') && (
            <div>
              <label
                htmlFor="filter-seller"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Vendedor
              </label>
              <MultiSelectDropdown
                id="filter-seller"
                label="Vendedor"
                placeholder="Todos"
                options={SELLER_OPTIONS}
                selectedValues={filters.sellers}
                onChange={(next) => updateFilter('sellers', next)}
                unitPlural="vendedores"
                isOpen={openDropdownId === 'sellers'}
                onOpenChange={(open) =>
                  setOpenDropdownId(open ? 'sellers' : null)
                }
                testId="filter-seller-dropdown"
              />
            </div>
          )}

          {/* Condición de Pago */}
          {supportsFilter('paymentConditions') && (
            <div>
              <label
                htmlFor="filter-payment-condition"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Condición de Pago
              </label>
              <MultiSelectDropdown
                id="filter-payment-condition"
                label="Condición de Pago"
                placeholder="Todas"
                options={PAYMENT_CONDITION_OPTIONS}
                selectedValues={filters.paymentConditions}
                onChange={(next) => updateFilter('paymentConditions', next)}
                unitPlural="condiciones"
                isOpen={openDropdownId === 'paymentConditions'}
                onOpenChange={(open) =>
                  setOpenDropdownId(open ? 'paymentConditions' : null)
                }
                testId="filter-payment-condition-dropdown"
              />
            </div>
          )}

          {/* Tipo de Importación */}
          {supportsFilter('shippingTypes') && (
            <div>
              <label
                htmlFor="filter-shipping-type"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Tipo de Importación
              </label>
              <MultiSelectDropdown
                id="filter-shipping-type"
                label="Tipo de Importación"
                placeholder="Marítimo y Aéreo"
                options={SHIPPING_TYPE_OPTIONS}
                selectedValues={filters.shippingTypes}
                onChange={(next) => updateFilter('shippingTypes', next)}
                unitPlural="tipos"
                isOpen={openDropdownId === 'shippingTypes'}
                onOpenChange={(open) =>
                  setOpenDropdownId(open ? 'shippingTypes' : null)
                }
                testId="filter-shipping-type-dropdown"
              />
            </div>
          )}

          {/* Rango de Monto (Mínimo - Máximo) */}
          {supportsFilter('amountMin') && (
            <div>
              <label
                htmlFor="filter-amount-min"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Monto Mín. (USDT)
              </label>
              <input
                id="filter-amount-min"
                type="number"
                min="0"
                step="0.01"
                value={filters.amountMin}
                onChange={(e) => updateFilter('amountMin', e.target.value)}
                placeholder="Ej. 20"
                className="font-mono-num w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          {supportsFilter('amountMax') && (
            <div>
              <label
                htmlFor="filter-amount-max"
                className="block text-[11px] font-medium text-slate-300 mb-1"
              >
                Monto Máx. (USDT)
              </label>
              <input
                id="filter-amount-max"
                type="number"
                min="0"
                step="0.01"
                value={filters.amountMax}
                onChange={(e) => updateFilter('amountMax', e.target.value)}
                placeholder="Ej. 50"
                className="font-mono-num w-full min-h-[38px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Barra de Totales Dinámicos */}
      <div
        data-testid="report-totals-bar"
        className="grid grid-cols-1 gap-3 sm:grid-cols-3"
      >
        <div className="rounded-xl border border-slate-800 bg-[#0D1526] px-4 py-3.5 shadow-md">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Registros Filtrados
          </p>
          <p
            data-testid="report-total-count"
            className="font-mono-num mt-1 text-xl font-bold text-white"
          >
            {activeTotals.filteredCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0D1526] px-4 py-3.5 shadow-md">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            {activeTabMeta.totalUnitsLabel}
          </p>
          <p
            data-testid="report-total-units"
            className="font-mono-num mt-1 text-xl font-bold text-blue-400"
          >
            {activeTotals.totalUnits} uds
          </p>
          {activeTotals.extraNote && (
            <p className="mt-0.5 text-[11px] text-slate-400">
              {activeTotals.extraNote}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0D1526] px-4 py-3.5 shadow-md">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            {activeTabMeta.totalUsdLabel}
          </p>
          <p
            data-testid="report-total-usd"
            className="font-mono-num mt-1 text-xl font-bold text-emerald-400"
          >
            {formatUSD(activeTotals.totalUsd)} USDT
          </p>
        </div>
      </div>

      {/* 1) VENTAS */}
      {reportType === 'ventas' && (
        <div className="space-y-3">
          {salesLayerSummary && (
            <section
              aria-label="Desglose de 4 Capas"
              className="rounded-xl border border-slate-800 bg-[#0D1526] shadow-md overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 min-h-[40px]">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span className="font-semibold text-white whitespace-nowrap">
                    Desglose 4 Capas
                  </span>
                  {salesLayerSummary.isEstimated && (
                    <span
                      title="Incluye facturas mixtas prorrateadas según los ítems filtrados"
                      className="inline-flex items-center rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 leading-none whitespace-nowrap"
                    >
                      ~Est.
                    </span>
                  )}
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-num tabular-nums text-emerald-400 font-semibold whitespace-nowrap">
                    Neta {formatUSD(salesLayerSummary.netProfitUsd)} (
                    {salesLayerSummary.netMarginPct === null
                      ? '—'
                      : `${salesLayerSummary.netMarginPct.toFixed(1)}%`}
                    )
                  </span>
                  <span className="hidden sm:inline text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden sm:inline font-mono-num tabular-nums text-slate-300 whitespace-nowrap">
                    Fact. {formatUSD(salesLayerSummary.billedUsd)}
                  </span>
                </div>

                <button
                  type="button"
                  aria-expanded={isLayersOpen}
                  aria-controls="reports-sales-layers-panel"
                  onClick={() => setIsLayersOpen((prev) => !prev)}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#080E1C] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  <span>{isLayersOpen ? 'Ocultar' : 'Ver 4 capas'}</span>
                  {isLayersOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                </button>
              </div>

              {isLayersOpen && (
                <div
                  id="reports-sales-layers-panel"
                  className="border-t border-slate-800 p-2.5 space-y-2"
                >
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    <div className="min-w-0 rounded-lg border border-slate-800 bg-[#080E1C] px-2.5 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 truncate">
                        L1 · Costo FIFO
                      </p>
                      <p className="font-mono-num tabular-nums mt-0.5 text-sm font-bold text-white">
                        {formatUSD(salesLayerSummary.layer1CostUsd)}
                      </p>
                      <p className="font-mono-num tabular-nums text-[10px] text-slate-400">
                        {salesLayerSummary.layer1OfBilledPct === null
                          ? '—'
                          : `${salesLayerSummary.layer1OfBilledPct.toFixed(1)}%`}{' '}
                        del fact.
                      </p>
                    </div>

                    <div className="min-w-0 rounded-lg border border-slate-800 bg-[#080E1C] px-2.5 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 truncate">
                        L2 · Comisiones
                      </p>
                      <p className="font-mono-num tabular-nums mt-0.5 text-sm font-bold text-white">
                        {formatUSD(salesLayerSummary.layer2TotalUsd)}
                      </p>
                      <p className="font-mono-num tabular-nums text-[10px] text-slate-400 truncate">
                        Asig. {formatUSD(salesLayerSummary.layer2AssignedUsd)}
                        {salesLayerSummary.layer2UnassignedUsd > 0
                          ? ` · S/A ${formatUSD(salesLayerSummary.layer2UnassignedUsd)}`
                          : ''}
                      </p>
                    </div>

                    <div className="min-w-0 rounded-lg border border-slate-800 bg-[#080E1C] px-2.5 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 truncate">
                        L3 · Operativo/Ads
                      </p>
                      <p className="font-mono-num tabular-nums mt-0.5 text-sm font-bold text-white">
                        {formatUSD(salesLayerSummary.layer3OperatingUsd)}
                      </p>
                      <p className="font-mono-num tabular-nums text-[10px] text-slate-400">
                        {salesLayerSummary.layer3OfNetPct === null
                          ? '—'
                          : `${salesLayerSummary.layer3OfNetPct.toFixed(1)}%`}{' '}
                        real
                      </p>
                    </div>

                    <div className="min-w-0 rounded-lg border border-slate-800 bg-[#080E1C] px-2.5 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 truncate">
                        L4 · Reparto Final
                      </p>
                      <p className="font-mono-num tabular-nums mt-0.5 text-[13px] font-bold text-white">
                        L4a {formatUSD(salesLayerSummary.layer4aReinvestmentUsd)} · L4b{' '}
                        {formatUSD(salesLayerSummary.layer4bDividendsUsd)}
                      </p>
                      <p className="font-mono-num tabular-nums text-[10px] text-slate-400 truncate">
                        Reinv.{' '}
                        {salesLayerSummary.layer4aOfPoolPct === null
                          ? '—'
                          : `${salesLayerSummary.layer4aOfPoolPct.toFixed(1)}%`}{' '}
                        / Div.{' '}
                        {salesLayerSummary.layer4bOfPoolPct === null
                          ? '—'
                          : `${salesLayerSummary.layer4bOfPoolPct.toFixed(1)}%`}
                      </p>
                    </div>
                  </div>

                  <p className="font-mono-num tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight text-slate-300">
                    <span>
                      U. Bruta: <strong className="text-white">{formatUSD(salesLayerSummary.grossProfitUsd)}</strong> (
                      {salesLayerSummary.grossMarginPct === null
                        ? '—'
                        : `${salesLayerSummary.grossMarginPct.toFixed(1)}%`}
                      )
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>
                      U. Neta: <strong className="text-emerald-400">{formatUSD(salesLayerSummary.netProfitUsd)}</strong> (
                      {salesLayerSummary.netMarginPct === null
                        ? '—'
                        : `${salesLayerSummary.netMarginPct.toFixed(1)}%`}
                      )
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>
                      Prom.:{' '}
                      <strong className="text-white">
                        {salesLayerSummary.netProfitPerUnitUsd === null
                          ? '—'
                          : `${formatUSD(salesLayerSummary.netProfitPerUnitUsd)}/ud`}
                      </strong>
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>
                      {salesLayerSummary.unitsCount} uds / {salesLayerSummary.salesCount} fact.
                    </span>
                    {salesLayerSummary.layer2UnassignedUsd > 0 && (
                      <>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>
                          Reinv. total:{' '}
                          <strong className="text-white">
                            {formatUSD(salesLayerSummary.totalReinvestmentEffectiveUsd)}
                          </strong>{' '}
                          (
                          {salesLayerSummary.layer2UnassignedIncludedInL4a
                            ? 'ya incl. L2 s/a'
                            : 'suma L2 s/a'}
                          )
                        </span>
                      </>
                    )}
                    {salesLayerSummary.cxcPendingUsd !== null &&
                      salesLayerSummary.cxcPendingUsd > 0 && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">·</span>
                          <span className="text-amber-300">
                            CxC pend.: <strong>{formatUSD(salesLayerSummary.cxcPendingUsd)}</strong>
                          </span>
                        </>
                      )}
                  </p>

                  {(salesLayerSummary.excludedVoidedCount > 0 ||
                    salesLayerSummary.missingBreakdownCount > 0 ||
                    salesLayerSummary.proratedInvoiceCount > 0 ||
                    salesLayerSummary.lossSalesCount > 0 ||
                    salesLayerSummary.returnedLinkedCount > 0 ||
                    Math.abs(salesLayerSummary.roundingDeltaUsd) > 0.02) && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-amber-300">
                      {salesLayerSummary.proratedInvoiceCount > 0 && (
                        <span>
                          • Incluye {salesLayerSummary.proratedInvoiceCount} fact. mixtas prorrateadas
                        </span>
                      )}
                      {salesLayerSummary.excludedVoidedCount > 0 && (
                        <span>
                          • {salesLayerSummary.excludedVoidedCount} anulada(s) excluida(s)
                        </span>
                      )}
                      {salesLayerSummary.missingBreakdownCount > 0 && (
                        <span>
                          • {salesLayerSummary.missingBreakdownCount} sin desglose persistido
                        </span>
                      )}
                      {salesLayerSummary.lossSalesCount > 0 && (
                        <span>
                          • {salesLayerSummary.lossSalesCount} venta(s) con pérdida neta
                        </span>
                      )}
                      {salesLayerSummary.returnedLinkedCount > 0 && (
                        <span>
                          • {salesLayerSummary.returnedLinkedCount} fact. con devolución asociada
                        </span>
                      )}
                      {Math.abs(salesLayerSummary.roundingDeltaUsd) > 0.02 && (
                        <span className="font-mono-num tabular-nums">
                          • Diferencia de redondeo/legado: {formatUSD(salesLayerSummary.roundingDeltaUsd)}
                        </span>
                      )}
                    </div>
                  )}

                  <p className="text-[10px] leading-tight text-slate-400">
                    Facturado no anulado (contado y CxC); no descuenta gastos operativos del período.
                  </p>
                </div>
              )}
            </section>
          )}

          <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Factura / Fecha" columnKey="invoiceDate" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Cliente / Ubicación" columnKey="customer" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Prenda / Talla" columnKey="garment" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Cant." columnKey="quantity" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="Precio Unit." columnKey="unitPrice" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Vendedor" columnKey="seller" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Pago / Condición" columnKey="payment" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Total (USDT)" columnKey="subtotal" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <th className="p-3 text-right">Doc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedSalesRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-500">
                      No se encontraron ventas con la combinación de filtros actual.
                    </td>
                  </tr>
                ) : (
                  sortedSalesRows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono-num whitespace-nowrap">
                        <div className="font-bold text-white">{r.invoiceNumber}</div>
                        <div className="text-[10px] text-slate-400">{r.date || 'N/D'}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-slate-200">{r.customerName}</div>
                        <div className="text-[10px] text-slate-400">
                          {r.customerCity} · {r.customerPhone}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-white">{r.modelLabel}</div>
                        <div className="text-[10px] text-slate-400">
                          {r.team ? `${r.team} · ` : ''}
                          {r.version} · Talla <strong className="text-slate-200">{r.size}</strong>
                        </div>
                      </td>
                      <td className="p-3 text-center font-mono-num font-bold text-white">
                        {r.quantity}
                      </td>
                      <td className="p-3 text-right font-mono-num text-slate-300">
                        {formatUSD(r.unitPrice)}
                      </td>
                      <td className="p-3 font-medium text-slate-200">{r.seller}</td>
                      <td className="p-3">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                            r.paymentCondition === 'Contado'
                              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border border-amber-500/30 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {r.paymentCondition}
                        </span>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {r.paymentMethod}
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono-num font-bold text-emerald-400">
                        {formatUSD(r.subtotal)}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`btn-report-venta-jpg-${r.id}`}
                          title="Abrir comprobante .JPG de esta factura"
                          aria-label={`Ver comprobante .JPG de factura ${r.invoiceNumber}`}
                          onClick={() =>
                            handleOpenRowVoucher({ kind: 'ventas', row: r })
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                        >
                          <Receipt className="h-3 w-3 shrink-0" aria-hidden="true" />
                          JPG
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {/* 2) COMPRAS */}
      {reportType === 'compras' && (
        <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Lote / Fecha" columnKey="batchDate" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Importación / Estatus" columnKey="shippingStatus" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Modelo / Talla" columnKey="model" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Cant." columnKey="quantity" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="Landed Unit." columnKey="landedUnitCost" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Tasa USDT" columnKey="usdtRate" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Total Landed (USDT)" columnKey="lineLandedTotal" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <th className="p-3 text-right">Doc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedPurchasesRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      No se encontraron compras con la combinación de filtros actual.
                    </td>
                  </tr>
                ) : (
                  sortedPurchasesRows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono-num">
                        <div className="font-bold text-white">{r.referenceName}</div>
                        <div className="text-[10px] text-slate-400">
                          {r.date} · {r.supplier}
                        </div>
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                            r.shippingType === 'Marítimo'
                              ? 'border border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
                              : 'border border-blue-500/30 bg-blue-500/10 text-blue-300'
                          }`}
                        >
                          {r.shippingType}
                        </span>
                        <div className="mt-0.5 text-[10px] text-slate-400">{r.status}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-white">{r.model}</div>
                        <div className="text-[10px] text-slate-400">
                          {r.team ? `${r.team} · ` : ''}
                          {r.version} · Talla <strong className="text-slate-200">{r.size}</strong>
                        </div>
                      </td>
                      <td className="p-3 text-center font-mono-num font-bold text-white">
                        {r.quantity}
                      </td>
                      <td className="p-3 text-right font-mono-num text-slate-300">
                        {formatUSD(r.landedUnitCost)}
                      </td>
                      <td className="p-3 text-right font-mono-num text-slate-400">
                        {r.usdtRate > 0 ? r.usdtRate.toFixed(2) : 'N/D'}
                      </td>
                      <td className="p-3 text-right font-mono-num font-bold text-blue-400">
                        {formatUSD(r.lineLandedTotal)}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`btn-report-compra-jpg-${r.id}`}
                          title="Abrir comprobante .JPG del lote de compra"
                          aria-label={`Ver comprobante .JPG de compra ${r.referenceName}`}
                          onClick={() =>
                            handleOpenRowVoucher({ kind: 'compras', row: r })
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                        >
                          <Receipt className="h-3 w-3 shrink-0" aria-hidden="true" />
                          JPG
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3) CLIENTES */}
      {reportType === 'clientes' && (
        <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Cliente / Contacto" columnKey="customer" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Ciudad" columnKey="city" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Compras" columnKey="purchasesCount" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="Unidades" columnKey="unitsBought" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="Vendedores / Modelos" columnKey="sellersModels" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="CxC Pendiente" columnKey="pendingCxcUsd" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Total Comprado (USDT)" columnKey="totalSpentUsd" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <th className="p-3 text-right">Doc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedCustomersRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      No se encontraron clientes con la combinación de filtros actual.
                    </td>
                  </tr>
                ) : (
                  sortedCustomersRows.map((r) => {
                    const hasCustomerVoucher =
                      r.purchasesCount > 0 ||
                      r.pendingCxcUsd > 0 ||
                      (state.settledReceivables ?? []).some(
                        (sr) =>
                          sr.debtor.trim().toLowerCase() ===
                          r.customerName.trim().toLowerCase(),
                      );
                    return (
                      <tr key={r.id} className="hover:bg-slate-800/40">
                        <td className="p-3">
                          <div className="font-bold text-white">{r.customerName}</div>
                          <div className="text-[10px] text-slate-400">
                            {r.phone} {r.social !== 'N/D' ? `· ${r.social}` : ''}
                          </div>
                        </td>
                        <td className="p-3 text-slate-300">{r.city}</td>
                        <td className="p-3 text-center font-mono-num text-slate-200">
                          {r.purchasesCount}
                        </td>
                        <td className="p-3 text-center font-mono-num font-bold text-white">
                          {r.unitsBought}
                        </td>
                        <td className="p-3">
                          <div className="text-[11px] font-medium text-slate-200">
                            {r.sellersSummary}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate max-w-xs">
                            {r.favoriteModels} · Últ: {r.lastPurchaseDate}
                          </div>
                        </td>
                        <td className="p-3 text-right font-mono-num font-semibold text-amber-300">
                          {r.pendingCxcUsd > 0 ? formatUSD(r.pendingCxcUsd) : '—'}
                        </td>
                        <td className="p-3 text-right font-mono-num font-bold text-emerald-400">
                          {formatUSD(r.totalSpentUsd)}
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          {hasCustomerVoucher ? (
                            <button
                              type="button"
                              data-testid={`btn-report-cliente-jpg-${r.id}`}
                              title="Abrir comprobante .JPG (CxC o última factura)"
                              aria-label={`Ver comprobante .JPG de cliente ${r.customerName}`}
                              onClick={() =>
                                handleOpenRowVoucher({ kind: 'clientes', row: r })
                              }
                              className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                            >
                              <Receipt className="h-3 w-3 shrink-0" aria-hidden="true" />
                              JPG
                            </button>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4) DEVOLUCIONES Y CAMBIOS */}
      {reportType === 'devoluciones' && (
        <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Operación / Fecha" columnKey="typeDate" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Cliente / Factura" columnKey="customerInvoice" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Prenda Devuelta" columnKey="returned" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Reemplazo" columnKey="replacement" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Motivo" columnKey="reason" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Diferencia (USDT)" columnKey="differenceUsd" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <th className="p-3 text-right">Doc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedReturnsRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      No se encontraron devoluciones o cambios con estos filtros.
                    </td>
                  </tr>
                ) : (
                  sortedReturnsRows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono-num whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                            r.type === 'Cambio'
                              ? 'border border-blue-500/30 bg-blue-500/10 text-blue-300'
                              : 'border border-amber-500/30 bg-amber-500/10 text-amber-300'
                          }`}
                        >
                          {r.type}
                        </span>
                        <div className="mt-0.5 text-[10px] text-slate-400">{r.date}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-white">{r.customerName}</div>
                        <div className="text-[10px] text-slate-400">
                          {r.invoiceNumber} · {r.customerCity}
                        </div>
                      </td>
                      <td className="p-3 text-slate-200">
                        <strong className="text-white">{r.returnedQuantity}x</strong>{' '}
                        {r.returnedModelLabel} ({r.returnedVersion} · {r.returnedSize})
                      </td>
                      <td className="p-3 text-slate-300">
                        {r.replacementModelLabel
                          ? `${r.replacementQuantity}x ${r.replacementModelLabel} (${r.replacementSize})`
                          : 'Reembolso directo'}
                      </td>
                      <td className="p-3 text-slate-400">{r.reason}</td>
                      <td
                        className={`p-3 text-right font-mono-num font-bold ${
                          r.differenceUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {r.differenceUsd >= 0
                          ? `+${formatUSD(r.differenceUsd)}`
                          : formatUSD(r.differenceUsd)}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`btn-report-devolucion-jpg-${r.id}`}
                          title="Abrir comprobante .JPG de esta devolución/cambio"
                          aria-label={`Ver comprobante .JPG de ${r.type} ${r.invoiceNumber}`}
                          onClick={() =>
                            handleOpenRowVoucher({ kind: 'devoluciones', row: r })
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                        >
                          <Receipt className="h-3 w-3 shrink-0" aria-hidden="true" />
                          JPG
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5) AJUSTES DE INVENTARIO */}
      {reportType === 'ajustes' && (
        <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Fecha" columnKey="date" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Tipo" columnKey="adjustmentType" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Modelo / Talla" columnKey="model" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Variación" columnKey="delta" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Stock" columnKey="newStock" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Merma FIFO" columnKey="fifoLossCost" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Motivo / Responsable" columnKey="reasonUser" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <th className="p-3 text-right">Doc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedAdjustmentsRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      No se encontraron ajustes de inventario con estos filtros.
                    </td>
                  </tr>
                ) : (
                  sortedAdjustmentsRows.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono-num text-slate-400 whitespace-nowrap">
                        {a.date}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                            a.adjustmentType === 'entrada'
                              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                              : a.adjustmentType === 'salida'
                                ? 'border border-red-500/30 bg-red-500/10 text-red-400'
                                : 'border border-blue-500/30 bg-blue-500/10 text-blue-300'
                          }`}
                        >
                          {a.adjustmentType === 'entrada'
                            ? '+ Entrada'
                            : a.adjustmentType === 'salida'
                              ? '- Salida'
                              : '⇄ Descruce'}
                        </span>
                      </td>
                      <td className="p-3 text-slate-200">
                        <span className="font-semibold text-white">{a.modelLabel}</span>{' '}
                        <span className="text-slate-400">
                          ({a.version} · {a.size})
                        </span>
                        {a.targetModelLabel && (
                          <div className="text-[11px] text-blue-300">
                            → {a.targetModelLabel} ({a.targetVersion || a.version} · {a.targetSize})
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right font-mono-num font-bold whitespace-nowrap">
                        <span
                          className={
                            a.delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }
                        >
                          {a.delta > 0 ? `+${a.delta}` : a.delta} uds
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono-num text-slate-300 whitespace-nowrap">
                        {a.previousStock} → {a.newStock}
                      </td>
                      <td className="p-3 text-right font-mono-num text-amber-300 whitespace-nowrap">
                        {a.fifoLossCost > 0 ? formatUSD(a.fifoLossCost) : '—'}
                      </td>
                      <td className="p-3">
                        <div className="text-slate-200">{a.reason}</div>
                        <div className="text-[10px] text-slate-400">
                          Responsable: {a.userName}
                        </div>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`btn-report-ajuste-jpg-${a.id}`}
                          title="Abrir comprobante .JPG de este ajuste"
                          aria-label={`Ver comprobante .JPG de ajuste ${a.modelLabel}`}
                          onClick={() =>
                            handleOpenRowVoucher({ kind: 'ajustes', row: a })
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                        >
                          <Receipt className="h-3 w-3 shrink-0" aria-hidden="true" />
                          JPG
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6) SALIDAS Y ENTRADAS (Movimientos Consolidados de Stock) */}
      {reportType === 'movimientos' && (
        <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Fecha / Ref." columnKey="dateRef" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Dirección / Origen" columnKey="sourceType" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Prenda / Talla" columnKey="model" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Unidades" columnKey="signedUnits" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Contraparte / Vendedor" columnKey="counterparty" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Detalle" columnKey="detail" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Valor (USDT)" columnKey="amountUsd" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <th className="p-3 text-right">Doc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedMovementsRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      No hay salidas ni entradas de stock con estos filtros.
                    </td>
                  </tr>
                ) : (
                  sortedMovementsRows.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono-num whitespace-nowrap">
                        <div className="font-bold text-white">{m.reference}</div>
                        <div className="text-[10px] text-slate-400">{m.date}</div>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-semibold ${
                            m.direction === 'Entrada'
                              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border border-red-500/30 bg-red-500/10 text-red-300'
                          }`}
                        >
                          {m.sourceType}
                        </span>
                        {m.shippingType && (
                          <div className="mt-0.5 text-[10px] text-cyan-300">
                            {m.shippingType}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-white">{m.modelLabel}</div>
                        <div className="text-[10px] text-slate-400">
                          {m.version} · Talla <strong className="text-slate-200">{m.size}</strong>
                        </div>
                      </td>
                      <td
                        className={`p-3 text-right font-mono-num font-bold whitespace-nowrap ${
                          m.signedUnits >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {m.signedUnits > 0 ? `+${m.signedUnits}` : m.signedUnits} uds
                      </td>
                      <td className="p-3">
                        <div className="text-slate-200">{m.counterparty}</div>
                        <div className="text-[10px] text-slate-400">
                          {m.city}
                          {m.seller ? ` · Vend: ${m.seller}` : ''}
                        </div>
                      </td>
                      <td className="p-3 text-slate-400">{m.detail}</td>
                      <td className="p-3 text-right font-mono-num font-semibold text-slate-200 whitespace-nowrap">
                        {formatUSD(m.amountUsd)}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`btn-report-movimiento-jpg-${m.id}`}
                          title="Abrir comprobante .JPG de este movimiento"
                          aria-label={`Ver comprobante .JPG de movimiento ${m.reference}`}
                          onClick={() =>
                            handleOpenRowVoucher({ kind: 'movimientos', row: m })
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                        >
                          <Receipt className="h-3 w-3 shrink-0" aria-hidden="true" />
                          JPG
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7) CARGAS MASIVAS (Historial de Importaciones por Excel) */}
      {reportType === 'cargas' && (
        <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Fecha / Estado" columnKey="dateStatus" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Archivo Excel (.xlsx)" columnKey="fileName" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Usuario / Hojas" columnKey="userSheets" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Compras" columnKey="comprasUnits" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Ventas" columnKey="ventasUnits" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Stock Final" columnKey="resultingStockUnits" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Caja / Tasas" columnKey="cashOnHandUsd" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <th className="p-3 text-right">Doc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedBulkImportsRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      No hay importaciones de Excel registradas en el historial. Al sincronizar un respaldo desde Configuración o Cargas Masivas aparecerá aquí.
                    </td>
                  </tr>
                ) : (
                  sortedBulkImportsRows.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-800/40">
                      <td className="p-3 font-mono-num whitespace-nowrap">
                        <div className="font-bold text-white">{b.importDate}</div>
                        <span className="inline-block mt-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          {b.status}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-white">{b.fileName}</div>
                        <div className="text-[10px] text-slate-400">{b.notes}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-slate-200">{b.userName}</div>
                        <div className="text-[10px] text-slate-400">{b.sheetsText}</div>
                      </td>
                      <td className="p-3 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-blue-300">
                          {b.comprasUnits} uds ({b.comprasRows} filas)
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatUSD(b.comprasCostUsd)} USDT
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-emerald-400">
                          {b.ventasUnits} uds ({b.ventasRows} filas)
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatUSD(b.ventasRevenueUsd)} USDT
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono-num whitespace-nowrap">
                        <div className="font-bold text-white">
                          {b.resultingStockUnits} uds
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {b.resultingSkusCount} SKUs
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-white">
                          {formatUSD(b.cashOnHandUsd)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          USDT {b.usdtRate.toFixed(2)} · BCV {b.bcvRate.toFixed(2)}
                        </div>
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid={`btn-report-carga-jpg-${b.id}`}
                          title="Abrir comprobante .JPG de esta carga masiva"
                          aria-label={`Ver comprobante .JPG de carga ${b.fileName}`}
                          onClick={() =>
                            handleOpenRowVoucher({ kind: 'cargas', row: b })
                          }
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                        >
                          <Receipt className="h-3 w-3 shrink-0" aria-hidden="true" />
                          JPG
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 8) STOCK DISPONIBLE (Franelas con Stock > 0 por Talla y Valor FIFO) */}
      {reportType === 'inventario' && (
        <div className="rounded-2xl border border-slate-800 bg-[#0D1526] p-5 shadow-xl">
          <div className="overflow-x-auto">
            <table
              data-testid="report-available-stock-table"
              className="w-full text-left text-xs"
            >
              <thead className="border-b border-slate-800 bg-[#070D19] uppercase tracking-wider text-slate-400">
                <tr>
                  <SortableTh label="Equipo" columnKey="team" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Modelo / Versión" columnKey="modelVersion" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="S" columnKey="sizeS" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="M" columnKey="sizeM" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="L" columnKey="sizeL" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="XL" columnKey="sizeXL" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="XXL" columnKey="sizeXXL" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="center" />
                  <SortableTh label="Otras Tallas" columnKey="extraSizesText" defaultDirection="asc" activeSort={activeSort} onSort={handleToggleSort} />
                  <SortableTh label="Total" columnKey="totalStock" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="PVP (USDT / Bs)" columnKey="salePrice" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                  <SortableTh label="Valor FIFO (USDT)" columnKey="totalFifoValue" defaultDirection="desc" activeSort={activeSort} onSort={handleToggleSort} align="right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sortedAvailableStockRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="p-8 text-center text-slate-500">
                      No hay franelas disponibles en stock con la combinación de filtros actual.
                    </td>
                  </tr>
                ) : (
                  sortedAvailableStockRows.map((r) => (
                    <tr key={r.key} className="hover:bg-slate-800/40">
                      <td className="p-3 font-medium text-blue-300 whitespace-nowrap">
                        {r.team}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-white">{r.model}</div>
                        <div className="text-[10px] text-slate-400">{r.version}</div>
                      </td>
                      <td className="p-3 text-center font-mono-num text-slate-200">
                        {r.sizes.S}
                      </td>
                      <td className="p-3 text-center font-mono-num text-slate-200">
                        {r.sizes.M}
                      </td>
                      <td className="p-3 text-center font-mono-num text-slate-200">
                        {r.sizes.L}
                      </td>
                      <td className="p-3 text-center font-mono-num text-slate-200">
                        {r.sizes.XL}
                      </td>
                      <td className="p-3 text-center font-mono-num text-slate-200">
                        {r.sizes.XXL}
                      </td>
                      <td className="p-3 font-mono-num text-slate-400 whitespace-nowrap">
                        {r.extraSizesText}
                      </td>
                      <td className="p-3 text-right font-mono-num font-bold text-white whitespace-nowrap">
                        {r.totalStock}
                      </td>
                      <td className="p-3 text-right font-mono-num whitespace-nowrap">
                        <div className="font-semibold text-emerald-400">
                          {formatUSD(r.salePrice)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Bs {r.salePriceBs.toFixed(2)}
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono-num font-bold text-blue-300 whitespace-nowrap">
                        {formatUSD(r.totalFifoValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <ReportDocumentModal
        isOpen={isDocModalOpen}
        reportType={reportType}
        reportTitle={activeTabMeta.label}
        reportDescription={activeTabMeta.description}
        state={state}
        filters={legacyFilters}
        applicableFilters={activeTabMeta.legacyApplicableFilters}
        totals={activeTotals}
        totalUnitsLabel={activeTabMeta.totalUnitsLabel}
        totalUsdLabel={activeTabMeta.totalUsdLabel}
        currentUserName={currentUser?.name}
        brandIdentity={brandIdentity}
        onExportExcel={handleExportExcel}
        onClose={() => setIsDocModalOpen(false)}
      />

      <VoucherReceiptModal
        voucher={activeVoucher}
        brandIdentity={brandIdentity}
        onClose={() => setActiveVoucher(null)}
      />
    </div>
  );
}
