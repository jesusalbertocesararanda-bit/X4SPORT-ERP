import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Phone,
  RotateCcw,
  Save,
  Search,
  ShoppingBag,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppState,
  CustomerProfile,
  SaleRecord,
  SubModuleId,
} from '../types/erp';
import {
  buildCustomerManagementDirectory,
  searchCustomerManagementDirectory,
  type CustomerManagementEntry,
} from '../utils/customers';
import {
  formatUSD,
  normalizeVersionDisplay,
  round2,
  type UpdateCustomerProfileInput,
} from '../utils/finance';

export interface SaveCustomerDirectoryPayload {
  input: UpdateCustomerProfileInput;
  previousNames: string[];
  previousPhones: string[];
  fallbackCreatedAt?: string;
}

export interface SaveCustomerDirectoryResult {
  ok: boolean;
  error?: string;
  profile?: CustomerProfile;
}

interface CustomersViewProps {
  state: AppState;
  onSaveCustomer: (
    payload: SaveCustomerDirectoryPayload,
  ) => Promise<SaveCustomerDirectoryResult>;
  onNavigateSubModule?: (subModule: SubModuleId) => void;
}

type DirectoryFilter = 'todos' | 'con-compras' | 'con-cxc' | 'sin-compras';

interface CustomerFormDraft {
  name: string;
  alias: string;
  phone: string;
  social: string;
  city: string;
  idDoc: string;
  notes: string;
}

const EMPTY_DRAFT: CustomerFormDraft = {
  name: '',
  alias: '',
  phone: '',
  social: '',
  city: '',
  idDoc: '',
  notes: '',
};

function draftFromEntry(entry: CustomerManagementEntry): CustomerFormDraft {
  return {
    name: entry.name ?? '',
    alias: entry.alias ?? '',
    phone: entry.phone ?? '',
    social: entry.social ?? '',
    city: entry.city ?? '',
    idDoc: entry.idDoc ?? '',
    notes: entry.notes ?? '',
  };
}

function isDraftEqual(a: CustomerFormDraft, b: CustomerFormDraft): boolean {
  return (
    a.name.trim() === b.name.trim() &&
    a.alias.trim() === b.alias.trim() &&
    a.phone.trim() === b.phone.trim() &&
    a.social.trim() === b.social.trim() &&
    a.city.trim() === b.city.trim() &&
    a.idDoc.trim() === b.idDoc.trim() &&
    a.notes.trim() === b.notes.trim()
  );
}

function formatShortDate(raw?: string): string {
  const clean = raw?.trim();
  if (!clean) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-');
    return `${d}/${m}/${y}`;
  }
  const parsed = Date.parse(clean);
  if (!Number.isFinite(parsed)) return clean;
  return new Date(parsed).toLocaleDateString('es-VE', {
    dateStyle: 'short',
  });
}

function formatSaleDate(sale: SaleRecord): string {
  return formatShortDate(sale.saleDate || sale.createdAt);
}

function describeSaleCondition(sale: SaleRecord): {
  label: string;
  toneClass: string;
} {
  if (sale.voided) {
    return { label: 'Anulada', toneClass: 'text-red-400' };
  }
  if (sale.returnStatus === 'Total') {
    return { label: 'Devuelto Total', toneClass: 'text-rose-400' };
  }
  if (sale.paymentStatus === 'Cobrado') {
    return {
      label:
        sale.returnStatus === 'Parcial' ? 'Contado · Dev. Parcial' : 'Contado',
      toneClass: 'text-emerald-400',
    };
  }
  return {
    label:
      sale.returnStatus === 'Parcial'
        ? 'Crédito CxC · Dev. Parcial'
        : 'Crédito CxC',
    toneClass: 'text-amber-400',
  };
}

export function CustomersView({
  state,
  onSaveCustomer,
  onNavigateSubModule,
}: CustomersViewProps) {
  const directory = useMemo(
    () =>
      buildCustomerManagementDirectory({
        sales: state.sales,
        customers: state.customers,
        receivables: state.receivables,
        settledReceivables: state.settledReceivables,
      }),
    [
      state.sales,
      state.customers,
      state.receivables,
      state.settledReceivables,
    ],
  );

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterMode, setFilterMode] = useState<DirectoryFilter>('todos');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(false);
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);

  const [draft, setDraft] = useState<CustomerFormDraft>(EMPTY_DRAFT);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const selectedCustomer = useMemo(() => {
    if (isCreatingNew) return null;
    if (selectedKey) {
      const exact = directory.find(
        (c) => c.key === selectedKey || c.profileId === selectedKey,
      );
      if (exact) return exact;
    }
    return directory[0] ?? null;
  }, [directory, isCreatingNew, selectedKey]);

  // Keep selectedKey synchronized when directory updates (e.g. first save of sale-only customer assigns profileId)
  useEffect(() => {
    if (isCreatingNew) return;
    if (!selectedCustomer && directory.length > 0) {
      setSelectedKey(directory[0].key);
      return;
    }
    if (selectedCustomer) {
      setDraft(draftFromEntry(selectedCustomer));
    } else {
      setDraft(EMPTY_DRAFT);
    }
  }, [directory, isCreatingNew, selectedCustomer]);

  const filterCounts = useMemo(() => {
    let conCompras = 0;
    let conCxc = 0;
    let sinCompras = 0;
    for (const c of directory) {
      if (c.purchaseCount > 0) conCompras += 1;
      else sinCompras += 1;
      if (c.pendingCxcUsd > 0) conCxc += 1;
    }
    return {
      todos: directory.length,
      conCompras,
      conCxc,
      sinCompras,
    };
  }, [directory]);

  const filteredDirectory = useMemo(() => {
    const searched = searchCustomerManagementDirectory(directory, searchQuery);
    switch (filterMode) {
      case 'con-compras':
        return searched.filter((c) => c.purchaseCount > 0);
      case 'con-cxc':
        return searched.filter((c) => c.pendingCxcUsd > 0);
      case 'sin-compras':
        return searched.filter((c) => c.purchaseCount === 0);
      default:
        return searched;
    }
  }, [directory, filterMode, searchQuery]);

  const baselineDraft = useMemo(
    () =>
      isCreatingNew
        ? EMPTY_DRAFT
        : selectedCustomer
          ? draftFromEntry(selectedCustomer)
          : EMPTY_DRAFT,
    [isCreatingNew, selectedCustomer],
  );

  const isDirty = !isDraftEqual(draft, baselineDraft);

  const handleSelectCustomer = (entry: CustomerManagementEntry) => {
    setIsCreatingNew(false);
    setSelectedKey(entry.key);
    setDraft(draftFromEntry(entry));
    setFeedback(null);
    setMobileDetailOpen(true);
  };

  const handleStartNewCustomer = () => {
    setIsCreatingNew(true);
    setSelectedKey(null);
    setDraft(EMPTY_DRAFT);
    setFeedback(null);
    setMobileDetailOpen(true);
  };

  const handleResetDraft = () => {
    setFeedback(null);
    if (isCreatingNew) {
      setIsCreatingNew(false);
      setMobileDetailOpen(false);
      if (directory[0]) {
        setSelectedKey(directory[0].key);
        setDraft(draftFromEntry(directory[0]));
      } else {
        setDraft(EMPTY_DRAFT);
      }
      return;
    }
    setDraft(baselineDraft);
  };

  const handleSubmitProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setFeedback(null);

    const cleanName = draft.name.trim();
    if (!cleanName) {
      setFeedback({
        type: 'error',
        text: 'El nombre o alias del cliente es obligatorio.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const payload: SaveCustomerDirectoryPayload = isCreatingNew
        ? {
            input: {
              name: cleanName,
              alias: draft.alias.trim() || undefined,
              phone: draft.phone.trim() || undefined,
              social: draft.social.trim() || undefined,
              city: draft.city.trim() || undefined,
              idDoc: draft.idDoc.trim() || undefined,
              notes: draft.notes.trim() || undefined,
            },
            previousNames: [],
            previousPhones: [],
          }
        : {
            input: {
              profileId: selectedCustomer?.profileId,
              name: cleanName,
              alias: draft.alias.trim() || undefined,
              phone: draft.phone.trim() || undefined,
              social: draft.social.trim() || undefined,
              city: draft.city.trim() || undefined,
              idDoc: draft.idDoc.trim() || undefined,
              notes: draft.notes.trim() || undefined,
            },
            previousNames: selectedCustomer?.knownNames ?? [],
            previousPhones: selectedCustomer?.knownPhones ?? [],
            fallbackCreatedAt:
              selectedCustomer?.createdAt ||
              selectedCustomer?.firstPurchaseDate ||
              selectedCustomer?.updatedAt ||
              undefined,
          };

      const res = await onSaveCustomer(payload);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text:
            res.error ??
            'No se pudo guardar la ficha del cliente en Firebase. Inténtalo nuevamente.',
        });
        return;
      }

      if (res.profile) {
        setIsCreatingNew(false);
        setSelectedKey(res.profile.id);
      }

      setFeedback({
        type: 'success',
        text: isCreatingNew
          ? `Cliente "${cleanName}" registrado correctamente en Firebase.`
          : `Datos personales de "${cleanName}" actualizados en Firebase sin alterar ventas ni saldos.`,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="customers-view">
      {/* Encabezado del Submódulo */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Clientes
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Directorio completo de clientes registrados. Edita únicamente datos personales y de contacto; las compras, abonos, saldos CxC y costos FIFO se muestran en modo de solo consulta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateSubModule && (
            <>
              <button
                type="button"
                onClick={() => onNavigateSubModule('ventas-registrar')}
                className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap shrink-0"
              >
                Registrar Venta
              </button>
              <button
                type="button"
                onClick={() => onNavigateSubModule('ventas-historial')}
                className="min-h-[40px] rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap shrink-0"
              >
                Historial
              </button>
            </>
          )}
          <button
            type="button"
            data-testid="btn-new-customer"
            onClick={handleStartNewCustomer}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Nuevo Cliente
          </button>
        </div>
      </div>

      {/* Contenedor Maestro-Detalle */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Columna Izquierda: Buscador rápido y lista de clientes */}
        <section
          aria-labelledby="customers-directory-heading"
          className={`rounded-xl border border-slate-800 bg-[#0D1526] p-4 sm:p-5 lg:col-span-5 ${
            mobileDetailOpen ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <h2
              id="customers-directory-heading"
              className="font-display text-base font-semibold text-white"
            >
              Directorio ({directory.length})
            </h2>
            <span className="font-mono-num text-xs text-slate-400">
              {filteredDirectory.length}{' '}
              {filteredDirectory.length === 1 ? 'resultado' : 'resultados'}
            </span>
          </div>

          {/* Buscador rápido */}
          <div className="relative mt-3">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="customers-search-input"
              aria-label="Buscar cliente por nombre, alias, teléfono, red social, sector o factura"
              placeholder="Buscar nombre, alias, teléfono, @red, sector o #factura..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] pl-9 pr-9 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Filtros segmentados */}
          <div
            role="tablist"
            aria-label="Filtrar clientes"
            className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-[#080E1C] p-1 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4"
          >
            {(
              [
                { id: 'todos', label: `Todos (${filterCounts.todos})` },
                {
                  id: 'con-compras',
                  label: `Compras (${filterCounts.conCompras})`,
                },
                { id: 'con-cxc', label: `CxC (${filterCounts.conCxc})` },
                {
                  id: 'sin-compras',
                  label: `Sin comp. (${filterCounts.sinCompras})`,
                },
              ] as const
            ).map((tab) => {
              const active = filterMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilterMode(tab.id)}
                  className={`min-h-[34px] rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap truncate ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Lista de clientes */}
          <div className="mt-3 max-h-[65vh] overflow-y-auto divide-y divide-slate-800/80 pr-0.5">
            {directory.length === 0 ? (
              <div className="py-10 text-center">
                <Users
                  className="mx-auto h-8 w-8 text-slate-500"
                  aria-hidden="true"
                />
                <p className="mt-2 text-sm font-medium text-slate-300">
                  No hay clientes registrados todavía
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Los clientes aparecen aquí al registrar una venta o al crear su ficha con &ldquo;Nuevo Cliente&rdquo;.
                </p>
              </div>
            ) : filteredDirectory.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-slate-300">
                  No se encontraron clientes para &ldquo;{searchQuery}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterMode('todos');
                  }}
                  className="mt-2 text-xs font-semibold text-blue-400 hover:underline"
                >
                  Restablecer filtros
                </button>
              </div>
            ) : (
              filteredDirectory.map((cust) => {
                const isSelected =
                  !isCreatingNew && selectedCustomer?.key === cust.key;
                const metaParts = [
                  cust.phone,
                  cust.city,
                  cust.social,
                ].filter(Boolean);

                return (
                  <button
                    key={cust.key}
                    type="button"
                    data-testid={`customer-list-item-${cust.key}`}
                    onClick={() => handleSelectCustomer(cust)}
                    className={`w-full px-3 py-3 text-left transition-colors rounded-lg ${
                      isSelected
                        ? 'bg-blue-600/15 ring-1 ring-inset ring-blue-500/40'
                        : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {cust.name}
                          {cust.alias && (
                            <span className="ml-1.5 text-xs font-normal text-slate-400">
                              ({cust.alias})
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          {metaParts.length > 0
                            ? metaParts.join(' · ')
                            : 'Sin datos de contacto'}
                        </p>
                      </div>

                      <div className="shrink-0 text-right font-mono-num">
                        {cust.purchaseCount > 0 ? (
                          <span className="block text-xs font-semibold text-slate-200">
                            {formatUSD(cust.totalSpentUsd)}
                          </span>
                        ) : (
                          <span className="block text-xs text-slate-400">
                            Ficha
                          </span>
                        )}
                        {cust.pendingCxcUsd > 0 ? (
                          <span className="block text-[11px] font-semibold text-amber-400">
                            CxC {formatUSD(cust.pendingCxcUsd)}
                          </span>
                        ) : cust.purchaseCount > 0 ? (
                          <span className="block text-[11px] text-slate-400">
                            {cust.purchaseCount}{' '}
                            {cust.purchaseCount === 1 ? 'compra' : 'compras'}
                          </span>
                        ) : (
                          <span className="block text-[11px] text-slate-500">
                            0 compras
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Columna Derecha: Edición restringida + Resumen de ventas solo consulta */}
        <div
          className={`space-y-6 lg:col-span-7 ${
            mobileDetailOpen ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Botón volver en móvil */}
          <button
            type="button"
            onClick={() => setMobileDetailOpen(false)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0D1526] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white lg:hidden"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Volver al directorio
          </button>

          {!isCreatingNew && !selectedCustomer ? (
            <section className="rounded-xl border border-slate-800 bg-[#0D1526] p-8 text-center">
              <Users
                className="mx-auto h-10 w-10 text-slate-500"
                aria-hidden="true"
              />
              <h2 className="mt-3 font-display text-lg font-semibold text-white">
                Selecciona o crea un cliente
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Aquí podrás actualizar sus datos personales y consultar su historial completo de ventas en modo solo lectura.
              </p>
              <button
                type="button"
                onClick={handleStartNewCustomer}
                className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Registrar Primer Cliente
              </button>
            </section>
          ) : (
            <>
              {/* Bloque 1: Edición de Datos Personales y Contacto */}
              <section
                aria-labelledby="customer-profile-form-heading"
                className="rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <h2
                      id="customer-profile-form-heading"
                      className="font-display text-lg font-semibold text-white"
                    >
                      {isCreatingNew
                        ? 'Registrar Nuevo Cliente'
                        : selectedCustomer?.name}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Edición restringida a datos personales y de contacto. Nunca modifica ventas, abonos, saldos CxC ni costos FIFO.
                    </p>
                  </div>
                  {!isCreatingNew && selectedCustomer?.updatedAt && (
                    <span className="font-mono-num text-[11px] text-slate-400">
                      Actualizado: {formatShortDate(selectedCustomer.updatedAt)}
                    </span>
                  )}
                </div>

                <form
                  onSubmit={(e) => void handleSubmitProfile(e)}
                  data-testid="customer-profile-form"
                  className="mt-4 space-y-4"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="customer-edit-name"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Nombre / Alias principal *
                      </label>
                      <input
                        id="customer-edit-name"
                        data-testid="customer-edit-name"
                        type="text"
                        required
                        placeholder="Ej. María Rodríguez"
                        value={draft.name}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            name: e.target.value,
                          }));
                          setFeedback(null);
                        }}
                        className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="customer-edit-alias"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Alias / Referencia adicional
                      </label>
                      <input
                        id="customer-edit-alias"
                        data-testid="customer-edit-alias"
                        type="text"
                        placeholder="Ej. Equipo Guacara / VIP"
                        value={draft.alias}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            alias: e.target.value,
                          }));
                          setFeedback(null);
                        }}
                        className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="customer-edit-phone"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
                      >
                        <Phone
                          className="h-3.5 w-3.5 text-slate-400"
                          aria-hidden="true"
                        />
                        Teléfono / WhatsApp
                      </label>
                      <input
                        id="customer-edit-phone"
                        data-testid="customer-edit-phone"
                        type="tel"
                        placeholder="Ej. 0414-1234567"
                        value={draft.phone}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            phone: e.target.value,
                          }));
                          setFeedback(null);
                        }}
                        className="font-mono-num mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="customer-edit-social"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
                      >
                        <MessageSquare
                          className="h-3.5 w-3.5 text-slate-400"
                          aria-hidden="true"
                        />
                        Canal / Red Social
                      </label>
                      <input
                        id="customer-edit-social"
                        data-testid="customer-edit-social"
                        type="text"
                        placeholder="Ej. @usuario · Instagram / TikTok / WhatsApp"
                        value={draft.social}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            social: e.target.value,
                          }));
                          setFeedback(null);
                        }}
                        className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="customer-edit-city"
                        className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
                      >
                        <MapPin
                          className="h-3.5 w-3.5 text-slate-400"
                          aria-hidden="true"
                        />
                        Ubicación / Sector
                      </label>
                      <input
                        id="customer-edit-city"
                        data-testid="customer-edit-city"
                        type="text"
                        placeholder="Ej. Guacara, Carabobo"
                        value={draft.city}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            city: e.target.value,
                          }));
                          setFeedback(null);
                        }}
                        className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="customer-edit-iddoc"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Cédula / RIF
                      </label>
                      <input
                        id="customer-edit-iddoc"
                        data-testid="customer-edit-iddoc"
                        type="text"
                        placeholder="Ej. V-24.111.222"
                        value={draft.idDoc}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            idDoc: e.target.value,
                          }));
                          setFeedback(null);
                        }}
                        className="font-mono-num mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="customer-edit-notes"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Notas internas
                    </label>
                    <textarea
                      id="customer-edit-notes"
                      data-testid="customer-edit-notes"
                      rows={3}
                      placeholder="Talla habitual, versión preferida (Player/Fans), indicaciones de entrega o referencias de contacto..."
                      value={draft.notes}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          notes: e.target.value,
                        }));
                        setFeedback(null);
                      }}
                      className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070D19] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>

                  {feedback && (
                    <div
                      role={feedback.type === 'error' ? 'alert' : 'status'}
                      data-testid={
                        feedback.type === 'error'
                          ? 'customer-save-error'
                          : 'customer-save-success'
                      }
                      className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
                        feedback.type === 'error'
                          ? 'border-red-500/40 bg-red-500/10 text-red-200'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      }`}
                    >
                      {feedback.type === 'error' ? (
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-red-400"
                          aria-hidden="true"
                        />
                      ) : (
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                          aria-hidden="true"
                        />
                      )}
                      <span className="flex-1">{feedback.text}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-800 pt-4">
                    {(isCreatingNew || isDirty) && (
                      <button
                        type="button"
                        onClick={handleResetDraft}
                        disabled={isSaving}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#080E1C] px-3.5 py-2 text-xs font-semibold text-slate-300 transition-colors hover:text-white disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        {isCreatingNew ? 'Cancelar' : 'Descartar cambios'}
                      </button>
                    )}

                    <button
                      type="submit"
                      data-testid="btn-save-customer-profile"
                      disabled={isSaving || (!isCreatingNew && !isDirty)}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                    >
                      {isSaving ? (
                        <>
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                          Guardando en Firebase...
                        </>
                      ) : (
                        <>
                          <Save className="h-4 w-4" aria-hidden="true" />
                          {isCreatingNew
                            ? 'Guardar Nuevo Cliente'
                            : 'Guardar Datos del Cliente'}
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </section>

              {/* Bloque 2: Información de Ventas y Cuenta (SOLO CONSULTA) */}
              {!isCreatingNew && selectedCustomer && (
                <section
                  aria-labelledby="customer-readonly-sales-heading"
                  data-testid="customer-readonly-sales"
                  className="rounded-xl border border-slate-800 bg-[#0D1526] p-5 sm:p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3.5">
                    <div className="flex items-center gap-2">
                      <Lock
                        className="h-4 w-4 text-slate-400 shrink-0"
                        aria-hidden="true"
                      />
                      <h2
                        id="customer-readonly-sales-heading"
                        className="font-display text-base font-semibold text-white"
                      >
                        Información de Ventas y Cuenta
                      </h2>
                    </div>
                    <span className="text-xs font-medium text-slate-400">
                      Solo consulta · No editable
                    </span>
                  </div>

                  {/* Métricas de solo lectura */}
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-b border-slate-800 pb-4">
                    <div>
                      <p className="text-xs text-slate-400">Frecuencia</p>
                      <p className="mt-1 font-mono-num text-lg font-bold text-white">
                        {selectedCustomer.purchaseCount}{' '}
                        <span className="text-xs font-normal text-slate-400">
                          {selectedCustomer.purchaseCount === 1
                            ? 'compra'
                            : 'compras'}
                        </span>
                      </p>
                      <p className="font-mono-num text-[11px] text-slate-400">
                        {selectedCustomer.totalUnits}{' '}
                        {selectedCustomer.totalUnits === 1
                          ? 'prenda'
                          : 'prendas'}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-400">Total acumulado</p>
                      <p className="mt-1 font-mono-num text-lg font-bold text-white">
                        {formatUSD(selectedCustomer.totalSpentUsd)}
                      </p>
                      <p className="font-mono-num text-[11px] text-slate-400">
                        Prom. {formatUSD(selectedCustomer.avgTicketUsd)}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-400">Saldo CxC</p>
                      <p
                        className={`mt-1 font-mono-num text-lg font-bold ${
                          selectedCustomer.pendingCxcUsd > 0
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {formatUSD(selectedCustomer.pendingCxcUsd)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {selectedCustomer.pendingCxcCount > 0
                          ? `${selectedCustomer.pendingCxcCount} ${
                              selectedCustomer.pendingCxcCount === 1
                                ? 'cuenta abierta'
                                : 'cuentas abiertas'
                            }`
                          : 'Al día'}
                      </p>
                    </div>

                    <div>
                      <p className="text-xs text-slate-400">Última actividad</p>
                      <p className="mt-1 font-mono-num text-sm font-semibold text-white">
                        {formatShortDate(
                          selectedCustomer.lastPurchaseDate ||
                            selectedCustomer.lastActivityDate,
                        )}
                      </p>
                      <p className="font-mono-num truncate text-[11px] text-slate-400">
                        {selectedCustomer.lastPurchaseInvoice
                          ? `Fact. ${selectedCustomer.lastPurchaseInvoice}`
                          : 'Sin compras'}
                      </p>
                    </div>
                  </div>

                  {/* CxC activas o liquidadas (Solo Consulta) */}
                  {(selectedCustomer.activeReceivables.length > 0 ||
                    selectedCustomer.settledReceivables.length > 0) && (
                    <div className="space-y-2.5">
                      <h3 className="text-xs font-semibold text-slate-300">
                        Estado de Cuentas por Cobrar (Solo Consulta)
                      </h3>
                      <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#080E1C]">
                        {selectedCustomer.activeReceivables.map((rec) => {
                          const totalOrig = round2(
                            rec.originalAmount ?? rec.amount + (rec.paidAmount ?? 0),
                          );
                          const paid = round2(rec.paidAmount ?? 0);
                          return (
                            <div
                              key={rec.id}
                              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-white truncate">
                                  {rec.note || `Cuenta por cobrar (${rec.debtor})`}
                                </p>
                                <p className="font-mono-num text-[11px] text-slate-400">
                                  {formatShortDate(rec.createdAt)} · Orig.{' '}
                                  {formatUSD(totalOrig)} · Abonado{' '}
                                  {formatUSD(paid)}
                                </p>
                              </div>
                              <span className="font-mono-num font-bold text-amber-400 shrink-0">
                                Pendiente {formatUSD(rec.amount)}
                              </span>
                            </div>
                          );
                        })}
                        {selectedCustomer.settledReceivables.map((rec) => (
                          <div
                            key={rec.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs opacity-80"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-slate-200 truncate">
                                {rec.note || `Cuenta liquidada (${rec.debtor})`}
                              </p>
                              <p className="font-mono-num text-[11px] text-slate-400">
                                Liquidada{' '}
                                {formatShortDate(rec.settledAt || rec.createdAt)}
                              </p>
                            </div>
                            <span className="font-mono-num font-semibold text-emerald-400 shrink-0">
                              Liquidada {formatUSD(rec.originalAmount ?? rec.paidAmount ?? 0)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Historial de compras (Solo Consulta) */}
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-slate-300">
                      Historial de Compras ({selectedCustomer.sales.length})
                    </h3>

                    {selectedCustomer.sales.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-700/80 bg-[#080E1C] p-5 text-center">
                        <ShoppingBag
                          className="mx-auto h-6 w-6 text-slate-500"
                          aria-hidden="true"
                        />
                        <p className="mt-2 text-xs font-medium text-slate-300">
                          Este cliente aún no tiene ventas registradas.
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          Su perfil ya está disponible en Ventas &gt; Registrar Venta.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#080E1C]">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                            <tr>
                              <th className="px-3.5 py-2.5">Factura / Fecha</th>
                              <th className="px-3.5 py-2.5">Prendas</th>
                              <th className="px-3.5 py-2.5">Vendedor / Método</th>
                              <th className="px-3.5 py-2.5 text-right">Total</th>
                              <th className="px-3.5 py-2.5 text-right">Condición</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/70">
                            {selectedCustomer.sales.map((sale) => {
                              const items =
                                sale.items && sale.items.length > 0
                                  ? sale.items
                                  : [
                                      {
                                        skuId: sale.skuId,
                                        modelLabel: sale.modelLabel,
                                        version: sale.version,
                                        size: sale.size,
                                        quantity: sale.quantity,
                                        subtotal: sale.finalPrice,
                                      },
                                    ];
                              const cond = describeSaleCondition(sale);
                              return (
                                <tr
                                  key={sale.id}
                                  className={sale.voided ? 'opacity-60' : ''}
                                >
                                  <td className="px-3.5 py-2.5 font-mono-num whitespace-nowrap align-top">
                                    <span
                                      className={`block font-bold ${
                                        sale.voided
                                          ? 'text-red-400 line-through'
                                          : 'text-blue-300'
                                      }`}
                                    >
                                      {sale.invoiceNumber || sale.id}
                                    </span>
                                    <span className="text-[11px] text-slate-400">
                                      {formatSaleDate(sale)}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-slate-200 align-top">
                                    <ul className="space-y-0.5">
                                      {items.map((it, idx) => (
                                        <li key={`${sale.id}-${it.skuId}-${idx}`}>
                                          <strong className="text-white">
                                            {it.quantity}x
                                          </strong>{' '}
                                          {it.modelLabel} (
                                          {normalizeVersionDisplay(it.version)} ·{' '}
                                          {it.size})
                                        </li>
                                      ))}
                                    </ul>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-slate-300 whitespace-nowrap align-top">
                                    <span className="block">{sale.seller}</span>
                                    <span className="text-[11px] text-slate-400">
                                      {sale.paymentMethod ?? 'Efectivo ($)'}
                                    </span>
                                  </td>
                                  <td
                                    className={`px-3.5 py-2.5 text-right font-mono-num font-bold whitespace-nowrap align-top ${
                                      sale.voided
                                        ? 'text-slate-400 line-through'
                                        : 'text-white'
                                    }`}
                                  >
                                    {formatUSD(sale.finalPrice)}
                                  </td>
                                  <td
                                    className={`px-3.5 py-2.5 text-right font-semibold whitespace-nowrap align-top ${cond.toneClass}`}
                                  >
                                    {cond.label}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
