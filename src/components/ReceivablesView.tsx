import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Receipt,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AppState,
  BrandIdentityConfig,
  PaymentMethod,
  ReceivableInstallment,
  ReceivableItem,
  SinglePaymentMethod,
} from '../types/erp';
import { isAdminUser, type ERPUser } from '../utils/auth';
import {
  formatUSD,
  formatVES,
  getTotalReceivables,
  round2,
} from '../utils/finance';
import {
  buildCxcPaymentVoucher,
  type CxcPaymentVoucherData,
  type VoucherReceiptData,
} from '../utils/voucherBuilders';
import { VoucherReceiptModal } from './VoucherReceiptModal';
import { TransactionConfirmModal } from './TransactionConfirmModal';
import {
  formatConfirmUsdt,
  type TransactionConfirmRequest,
} from '../utils/transactionConfirm';

interface ReceivablesViewProps {
  state: AppState;
  currentUser?: ERPUser | null;
  brandIdentity?: BrandIdentityConfig;
  receivableOverdueDays?: number;
  onCollectReceivable: (
    receivableId: string,
    paymentMethod: PaymentMethod,
    amountPaid?: number,
    clientOperationId?: string,
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
  onRevertReceivablePayment?: (
    receivableId: string,
    paymentId: string,
    meta?: { invoiceNumber?: string },
  ) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
}

const PAYMENT_METHODS: SinglePaymentMethod[] = [
  'Efectivo ($)',
  'Binance USDT',
  'Zelle',
  'Pago Móvil / Bs',
];

function computeElapsedDays(createdAt: string): number {
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return 0;
  return Math.max(0, Math.floor((Date.now() - createdMs) / 86_400_000));
}

function createCollectOpId(recId: string): string {
  return `cxc-${recId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function resolveInvoiceNumber(state: AppState, rec: ReceivableItem): string {
  const linkedSale = rec.saleId
    ? state.sales.find((s) => s.id === rec.saleId)
    : undefined;
  if (linkedSale?.invoiceNumber) return linkedSale.invoiceNumber;
  const match = rec.note?.match(/#\d+/);
  return match ? match[0] : 'Sin factura';
}

function buildCxcVoucherData(
  state: AppState,
  rec: ReceivableItem,
  params: {
    receiptCode: string;
    createdAt: string;
    operatorName?: string;
    previousBalance: number;
    paidAmount: number;
    remainingBalance: number;
    paymentMethod: string;
  },
): CxcPaymentVoucherData {
  return buildCxcPaymentVoucher(state, rec, params);
}

export function ReceivablesView({
  state,
  currentUser,
  brandIdentity,
  receivableOverdueDays = 30,
  onCollectReceivable,
  onRevertReceivablePayment,
}: ReceivablesViewProps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<
    'todas' | 'vencidas' | 'parciales' | 'liquidadas'
  >('todas');
  const [collectionMethod, setCollectionMethod] =
    useState<SinglePaymentMethod>('Efectivo ($)');
  const [abonoTargetId, setAbonoTargetId] = useState<string | null>(null);
  const [abonoAmountInput, setAbonoAmountInput] = useState<string>('');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<
    Record<string, boolean>
  >({});
  const [isSubmittingId, setIsSubmittingId] = useState<string | null>(null);
  const [pendingConfirmCollection, setPendingConfirmCollection] = useState<{
    rec: ReceivableItem;
    partialAmount?: number;
    request: TransactionConfirmRequest;
  } | null>(null);
  const [activeVoucher, setActiveVoucher] =
    useState<VoucherReceiptData | null>(null);
  const [pendingDeletePayment, setPendingDeletePayment] = useState<{
    rec: ReceivableItem;
    inst: ReceivableInstallment;
    invoiceNumber: string;
    isSettled: boolean;
  } | null>(null);
  const [isDeletingPayment, setIsDeletingPayment] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const isAdmin = isAdminUser(currentUser);
  const operatorName = currentUser?.name?.trim() || 'Jesús César';

  const enrichedReceivables = useMemo(() => {
    return (state.receivables ?? []).map((rec) => {
      const elapsedDays = computeElapsedDays(rec.createdAt);
      const originalAmount = round2(
        rec.originalAmount ?? rec.amount + (rec.paidAmount ?? 0),
      );
      const paidSoFar = round2(
        rec.paidAmount ?? Math.max(0, originalAmount - rec.amount),
      );
      const isOverdue = elapsedDays >= receivableOverdueDays;
      return {
        rec,
        elapsedDays,
        originalAmount,
        paidSoFar,
        isOverdue,
      };
    });
  }, [receivableOverdueDays, state.receivables]);

  const enrichedSettledReceivables = useMemo(() => {
    return (state.settledReceivables ?? [])
      .map((rec) => {
        const originalAmount = round2(
          rec.originalAmount ?? rec.paidAmount ?? 0,
        );
        const paidSoFar = round2(rec.paidAmount ?? originalAmount);
        return {
          rec,
          originalAmount,
          paidSoFar,
          invoiceNumber: resolveInvoiceNumber(state, rec),
        };
      })
      .sort((a, b) =>
        (b.rec.settledAt ?? b.rec.createdAt).localeCompare(
          a.rec.settledAt ?? a.rec.createdAt,
        ),
      );
  }, [state]);

  const filteredReceivables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedReceivables.filter(({ rec, paidSoFar, isOverdue }) => {
      if (statusFilter === 'vencidas' && !isOverdue) return false;
      if (statusFilter === 'parciales' && paidSoFar <= 0) return false;
      if (!q) return true;
      return (
        rec.debtor.toLowerCase().includes(q) ||
        (rec.note ?? '').toLowerCase().includes(q) ||
        rec.amount.toFixed(2).includes(q)
      );
    });
  }, [enrichedReceivables, searchQuery, statusFilter]);

  const filteredSettledReceivables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedSettledReceivables.filter(({ rec, paidSoFar, invoiceNumber }) => {
      if (!q) return true;
      return (
        rec.debtor.toLowerCase().includes(q) ||
        (rec.note ?? '').toLowerCase().includes(q) ||
        invoiceNumber.toLowerCase().includes(q) ||
        paidSoFar.toFixed(2).includes(q)
      );
    });
  }, [enrichedSettledReceivables, searchQuery]);

  const totalReceivables = getTotalReceivables(state);

  const toggleHistory = (id: string) => {
    setExpandedHistoryIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleOpenAbono = (rec: ReceivableItem) => {
    if (abonoTargetId === rec.id) {
      setAbonoTargetId(null);
      setAbonoAmountInput('');
      return;
    }
    setAbonoTargetId(rec.id);
    setAbonoAmountInput('');
    setFeedback(null);
  };

  const handleOpenDeletePaymentModal = (
    rec: ReceivableItem,
    inst: ReceivableInstallment,
    isSettled: boolean,
  ) => {
    if (!isAdmin || !onRevertReceivablePayment) return;
    setDeleteModalError(null);
    setPendingDeletePayment({
      rec,
      inst,
      invoiceNumber: resolveInvoiceNumber(state, rec),
      isSettled,
    });
  };

  const handleConfirmDeletePayment = async () => {
    if (
      !pendingDeletePayment ||
      !isAdmin ||
      !onRevertReceivablePayment ||
      isDeletingPayment
    ) {
      return;
    }
    setIsDeletingPayment(true);
    setDeleteModalError(null);
    try {
      const res = await Promise.resolve(
        onRevertReceivablePayment(
          pendingDeletePayment.rec.id,
          pendingDeletePayment.inst.id,
          { invoiceNumber: pendingDeletePayment.invoiceNumber },
        ),
      );
      if (!res.ok) {
        setDeleteModalError(
          res.error ?? 'No se pudo eliminar el abono seleccionado.',
        );
        return;
      }

      const deletedAmount = pendingDeletePayment.inst.amount;
      const debtorName = pendingDeletePayment.rec.debtor;
      const reopenedNote = pendingDeletePayment.isSettled
        ? ' La cuenta fue reabierta en Cuentas por Cobrar.'
        : '';

      setPendingDeletePayment(null);
      setFeedback({
        type: 'success',
        text: `Abono de ${formatUSD(deletedAmount)} a ${debtorName} eliminado. Saldo restaurado al cliente y descontado de caja y fondos.${reopenedNote}`,
      });
    } finally {
      setIsDeletingPayment(false);
    }
  };

  const handleRequestCollection = (
    rec: ReceivableItem,
    partialAmount?: number,
  ) => {
    if (isSubmittingId) return;
    setFeedback(null);

    if (partialAmount !== undefined) {
      const cleanPartial = round2(partialAmount);
      if (!Number.isFinite(cleanPartial) || cleanPartial <= 0) {
        setFeedback({
          type: 'error',
          text: 'Ingresa un monto de abono válido mayor a $0.00.',
        });
        return;
      }
      if (cleanPartial > round2(rec.amount + 0.001)) {
        setFeedback({
          type: 'error',
          text: `El abono no puede superar el saldo pendiente (${formatUSD(rec.amount)}).`,
        });
        return;
      }
    }

    const payAmount =
      partialAmount !== undefined ? round2(partialAmount) : round2(rec.amount);
    const isPartial =
      partialAmount !== undefined && payAmount < round2(rec.amount - 0.009);
    const invoiceLabel = resolveInvoiceNumber(state, rec);

    setPendingConfirmCollection({
      rec,
      partialAmount,
      request: {
        title: isPartial ? '¿Confirmar Abono CxC?' : '¿Confirmar Cobro CxC?',
        detail: `${rec.debtor} · ${invoiceLabel} · ${collectionMethod}`,
        subDetail: isPartial
          ? `Saldo actual: ${formatUSD(rec.amount)} · Resta tras abono: ${formatUSD(
              round2(Math.max(0, rec.amount - payAmount)),
            )}`
          : `Liquidación total de la cuenta pendiente`,
        amountLabel: formatConfirmUsdt(payAmount, 'plus'),
        tone: 'emerald',
        confirmLabel: isPartial ? 'Confirmar Abono' : 'Confirmar Cobro',
      },
    });
  };

  const handleProcessCollection = async (
    rec: ReceivableItem,
    partialAmount?: number,
  ) => {
    if (isSubmittingId) return;
    setFeedback(null);

    const opId = createCollectOpId(rec.id);
    setIsSubmittingId(rec.id);
    try {
      const res = await Promise.resolve(
        onCollectReceivable(rec.id, collectionMethod, partialAmount, opId),
      );
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error ?? 'No se pudo procesar el cobro.',
        });
        return;
      }

      const paidNow =
        partialAmount !== undefined ? round2(partialAmount) : round2(rec.amount);
      const remaining = round2(Math.max(0, rec.amount - paidNow));
      setAbonoTargetId(null);
      setAbonoAmountInput('');

      const receiptCode = `CXC-${rec.id.slice(-4).toUpperCase()}-${Date.now().toString().slice(-4)}`;
      setActiveVoucher(
        buildCxcVoucherData(state, rec, {
          receiptCode,
          createdAt: new Date().toISOString(),
          operatorName,
          previousBalance: rec.amount,
          paidAmount: paidNow,
          remainingBalance: remaining,
          paymentMethod: collectionMethod,
        }),
      );

      if (remaining > 0.009) {
        setFeedback({
          type: 'success',
          text: `Abono de ${formatUSD(paidNow)} recibido de ${rec.debtor} vía ${collectionMethod} y sumado a caja. Saldo restante: ${formatUSD(remaining)}.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Cuenta de ${rec.debtor} liquidada por completo (${formatUSD(paidNow)} vía ${collectionMethod}) y sumada a caja.`,
        });
      }
    } finally {
      setIsSubmittingId(null);
    }
  };

  const renderInstallmentsList = (
    rec: ReceivableItem,
    isSettled: boolean,
  ) => {
    const installments = rec.installments ?? [];
    if (installments.length === 0) return null;
    const isExpanded = Boolean(expandedHistoryIds[rec.id]);
    const baseAmount = isSettled ? 0 : rec.amount;

    return (
      <div>
        <button
          type="button"
          data-testid={`btn-toggle-history-${rec.id}`}
          onClick={() => toggleHistory(rec.id)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-300 hover:text-blue-200"
        >
          {isExpanded ? (
            <ChevronUp className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          )}
          Historial de abonos ({installments.length})
        </button>

        {isExpanded && (
          <ul className="mt-1.5 space-y-1.5 rounded-lg border border-slate-800 bg-[#080E1C] p-2.5 text-xs text-slate-300">
            {installments.map((inst, instIdx) => {
              const laterPaid = installments
                .slice(0, instIdx)
                .reduce((sum, item) => sum + item.amount, 0);
              const remainingAfterInst = round2(baseAmount + laterPaid);
              const previousBalanceBeforeInst = round2(
                remainingAfterInst + inst.amount,
              );
              return (
                <li
                  key={inst.id}
                  data-testid={`cxc-installment-row-${inst.id}`}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="min-w-0 truncate">
                    {new Date(inst.createdAt).toLocaleString('es-VE', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}{' '}
                    · {inst.paymentMethod}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="font-mono-num font-semibold text-emerald-400">
                      +{formatUSD(inst.amount)}
                    </span>
                    <button
                      type="button"
                      data-testid={`btn-cxc-installment-voucher-${inst.id}`}
                      title="Ver / descargar comprobante .JPG"
                      aria-label={`Ver comprobante de abono ${formatUSD(inst.amount)}`}
                      onClick={() =>
                        setActiveVoucher(
                          buildCxcVoucherData(state, rec, {
                            receiptCode: `CXC-${inst.id.slice(-6).toUpperCase()}`,
                            createdAt: inst.createdAt,
                            operatorName: inst.operatorName || inst.collectedBy,
                            previousBalance: previousBalanceBeforeInst,
                            paidAmount: inst.amount,
                            remainingBalance: remainingAfterInst,
                            paymentMethod: inst.paymentMethod,
                          }),
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 hover:text-white"
                    >
                      <Receipt className="h-3 w-3" aria-hidden="true" />
                      JPG
                    </button>
                    {isAdmin && onRevertReceivablePayment && (
                      <button
                        type="button"
                        data-testid={`btn-delete-cxc-payment-${inst.id}`}
                        title="Eliminar abono y revertir saldo"
                        aria-label={`Eliminar abono de ${formatUSD(inst.amount)}`}
                        onClick={() =>
                          handleOpenDeletePaymentModal(rec, inst, isSettled)
                        }
                        className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300 transition-colors hover:bg-red-500/20 hover:text-white"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Eliminar
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role="status"
          data-testid="cxc-feedback"
          className={`flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border border-red-500/30 bg-red-500/10 text-red-300'
              : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          }`}
        >
          {feedback.type === 'success' && (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <section
        aria-labelledby="receivables-heading"
        className="rounded-xl border border-slate-800 bg-[#0D1526] p-4 sm:p-6 space-y-4"
      >
        {/* 1. Encabezado compacto con total general arriba */}
        <div>
          <h1
            id="receivables-heading"
            className="font-display text-lg font-semibold text-white sm:text-xl"
          >
            Cuentas por Cobrar Pendientes
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Selecciona el método de cobro; el monto se suma automáticamente a caja.
          </p>
          <p
            data-testid="cxc-total-pending"
            className="mt-2 font-mono-num text-2xl sm:text-3xl font-bold text-amber-400"
          >
            {formatUSD(totalReceivables)}
          </p>
        </div>

        {/* 2. Selector de método de cobro + buscador compacto + filtros discretos */}
        <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3.5">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="cxc-payment-method"
                className="text-xs font-medium text-slate-300 whitespace-nowrap"
              >
                Método de cobro recibido:
              </label>
              <select
                id="cxc-payment-method"
                data-testid="cxc-payment-method"
                value={collectionMethod}
                onChange={(e) =>
                  setCollectionMethod(e.target.value as SinglePaymentMethod)
                }
                className="min-h-[36px] rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 lg:justify-end">
              <div className="relative flex-1 min-w-[180px] sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  data-testid="cxc-search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar cliente o #factura..."
                  className="w-full min-h-[36px] rounded-lg border border-slate-700 bg-[#070D19] pl-8 pr-2.5 py-1 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div
                className="flex flex-wrap items-center gap-1 shrink-0"
                role="group"
                aria-label="Filtrar cuentas"
              >
                {(
                  [
                    { id: 'todas', label: 'Todas' },
                    { id: 'parciales', label: 'Con abonos' },
                    { id: 'vencidas', label: `> ${receivableOverdueDays} días` },
                    {
                      id: 'liquidadas',
                      label:
                        enrichedSettledReceivables.length > 0
                          ? `Liquidadas (${enrichedSettledReceivables.length})`
                          : 'Liquidadas',
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`cxc-filter-${opt.id}`}
                    onClick={() => setStatusFilter(opt.id)}
                    aria-pressed={statusFilter === opt.id}
                    className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === opt.id
                        ? 'border-blue-500 bg-blue-600 text-white'
                        : 'border-slate-700 bg-[#070D19] text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 3. Lista en filas horizontales compactas */}
        {statusFilter === 'liquidadas' ? (
          enrichedSettledReceivables.length === 0 ? (
            <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-6 text-center">
              <Wallet
                className="mx-auto h-6 w-6 text-slate-400"
                aria-hidden="true"
              />
              <p className="mt-2 text-sm font-medium text-slate-300">
                Sin cuentas liquidadas registradas
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Cuando una cuenta por cobrar se pague al 100%, aparecerá aquí con su historial de abonos.
              </p>
            </div>
          ) : filteredSettledReceivables.length === 0 ? (
            <p className="rounded-lg border border-slate-800 bg-[#080E1C] p-5 text-center text-xs text-slate-400">
              No se encontraron cuentas liquidadas que coincidan con la búsqueda.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {filteredSettledReceivables.map(({ rec, paidSoFar }) => (
                <article
                  key={rec.id}
                  data-testid={`cxc-settled-row-${rec.id}`}
                  className="py-2.5 sm:py-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 sm:gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-white">
                          {rec.debtor}
                        </p>
                        <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Liquidada
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-400">
                        {rec.note || 'Cuenta por cobrar'} · Total abonado{' '}
                        <span className="font-mono-num text-emerald-300">
                          {formatUSD(paidSoFar)}
                        </span>
                        {rec.settledAt && (
                          <span>
                            {' '}
                            ·{' '}
                            {new Date(rec.settledAt).toLocaleDateString('es-VE', {
                              dateStyle: 'short',
                            })}
                          </span>
                        )}
                      </p>
                    </div>

                    <span className="shrink-0 font-mono-num text-sm font-bold text-emerald-400">
                      {formatUSD(0)}
                    </span>
                  </div>

                  {renderInstallmentsList(rec, true)}
                </article>
              ))}
            </div>
          )
        ) : state.receivables.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-[#080E1C] p-6 text-center">
            <Wallet
              className="mx-auto h-6 w-6 text-emerald-400"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm font-medium text-emerald-400">
              Sin cuentas pendientes
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Todas las cuentas por cobrar han sido liquidadas a caja.
            </p>
          </div>
        ) : filteredReceivables.length === 0 ? (
          <p className="rounded-lg border border-slate-800 bg-[#080E1C] p-5 text-center text-xs text-slate-400">
            No se encontraron cuentas que coincidan con el filtro aplicado.
          </p>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {filteredReceivables.map(({ rec, elapsedDays, paidSoFar, isOverdue }) => {
              const isAbonoOpen = abonoTargetId === rec.id;
              const isBusy = isSubmittingId === rec.id;
              const parsedAbono = round2(Number(abonoAmountInput) || 0);
              const previewRemaining =
                parsedAbono > 0 && parsedAbono <= rec.amount
                  ? round2(Math.max(0, rec.amount - parsedAbono))
                  : null;

              return (
                <article
                  key={rec.id}
                  data-testid={`cxc-row-${rec.id}`}
                  className="py-2.5 sm:py-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 sm:gap-3">
                    {/* Izquierda */}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white">
                        {rec.debtor}
                      </p>
                      <p className="truncate text-xs text-slate-400">
                        {rec.note || 'Cuenta por cobrar'} ·{' '}
                        <span className={isOverdue ? 'font-semibold text-red-400' : ''}>
                          {elapsedDays}d
                        </span>
                        {paidSoFar > 0 && (
                          <span className="text-blue-300">
                            {' '}
                            · Abonado {formatUSD(paidSoFar)}
                          </span>
                        )}
                        {collectionMethod === 'Pago Móvil / Bs' && (
                          <span className="font-mono-num text-blue-300">
                            {' '}
                            · {formatVES(rec.amount * state.exchangeRates.bcv)}
                          </span>
                        )}
                      </p>
                    </div>

                    {/* Centro */}
                    <span
                      data-testid={`cxc-amount-${rec.id}`}
                      className="shrink-0 font-mono-num text-sm font-bold text-white"
                    >
                      {formatUSD(rec.amount)}
                    </span>

                    {/* Derecha */}
                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`btn-abono-${rec.id}`}
                        disabled={isBusy}
                        onClick={() => handleOpenAbono(rec)}
                        className="min-h-[36px] rounded-lg border border-slate-700 bg-[#080E1C] px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
                      >
                        {isAbonoOpen ? 'Cerrar' : 'Abonar'}
                      </button>

                      <button
                        type="button"
                        data-testid={`btn-liquidar-${rec.id}`}
                        disabled={isBusy}
                        onClick={() => handleRequestCollection(rec)}
                        aria-label={`Cobrar total ${formatUSD(rec.amount)} a ${rec.debtor}`}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-60 whitespace-nowrap"
                      >
                        {isBusy ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowDownLeft
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        )}
                        Cobrar
                      </button>
                    </div>
                  </div>

                  {isAbonoOpen && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRequestCollection(rec, Number(abonoAmountInput));
                      }}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#080E1C] p-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor={`abono-input-${rec.id}`}
                          className="text-xs text-slate-300"
                        >
                          Monto del abono ($):
                        </label>
                        <input
                          id={`abono-input-${rec.id}`}
                          data-testid={`abono-input-${rec.id}`}
                          type="number"
                          min="0.01"
                          max={rec.amount}
                          step="0.01"
                          required
                          placeholder={(rec.amount / 2).toFixed(2)}
                          value={abonoAmountInput}
                          onChange={(e) =>
                            setAbonoAmountInput(e.target.value)
                          }
                          className="font-mono-num min-h-[36px] w-28 rounded-lg border border-slate-700 bg-[#070D19] px-2.5 py-1 text-xs text-white focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                        {previewRemaining !== null && (
                          <span
                            data-testid={`abono-remaining-preview-${rec.id}`}
                            className="font-mono-num text-xs text-slate-300"
                          >
                            Resta:{' '}
                            <strong className="text-white">
                              {formatUSD(previewRemaining)}
                            </strong>
                          </span>
                        )}
                      </div>

                      <button
                        type="submit"
                        data-testid={`btn-confirm-abono-${rec.id}`}
                        disabled={isBusy}
                        className="min-h-[36px] rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60 whitespace-nowrap"
                      >
                        Confirmar Abono
                      </button>
                    </form>
                  )}

                  {renderInstallmentsList(rec, false)}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {pendingDeletePayment && isAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cxc-delete-payment-modal-title"
          data-testid="modal-delete-cxc-payment"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#0D1526] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3
                    id="cxc-delete-payment-modal-title"
                    className="font-display text-base font-bold text-white"
                  >
                    ¿Eliminar abono de CxC?
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Acción exclusiva de Administrador Principal
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingPayment}
                onClick={() => setPendingDeletePayment(null)}
                aria-label="Cerrar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#080E1C] p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Cliente:</span>
                <strong className="truncate text-white">
                  {pendingDeletePayment.rec.debtor}
                </strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Factura N°:</span>
                <strong className="font-mono-num text-sky-300">
                  {pendingDeletePayment.invoiceNumber}
                </strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Fecha y hora:</span>
                <span className="text-slate-200">
                  {new Date(pendingDeletePayment.inst.createdAt).toLocaleString(
                    'es-VE',
                    {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    },
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Método de pago:</span>
                <span className="text-slate-200">
                  {pendingDeletePayment.inst.paymentMethod}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
                <span className="text-slate-300 font-medium">
                  Monto a revertir:
                </span>
                <strong className="font-mono-num text-sm text-red-400">
                  {formatUSD(pendingDeletePayment.inst.amount)} USDT
                </strong>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-300">
              El saldo regresará a la deuda pendiente del cliente y se descontará de caja física y fondos líquidos.
              {pendingDeletePayment.isSettled
                ? ' La cuenta liquidada volverá a estado pendiente.'
                : ''}
            </p>
            <p className="rounded-lg border border-red-500/25 bg-red-500/5 px-3 py-1.5 text-[11px] text-red-200">
              Este reverso quedará registrado en la Bitácora de Auditoría de Configuración.
            </p>

            {deleteModalError && (
              <p
                role="alert"
                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200"
              >
                {deleteModalError}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                data-testid="btn-cancel-delete-cxc-payment"
                disabled={isDeletingPayment}
                onClick={() => setPendingDeletePayment(null)}
                className="min-h-[40px] rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-cxc-payment"
                disabled={isDeletingPayment}
                onClick={() => void handleConfirmDeletePayment()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60"
              >
                {isDeletingPayment ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}

      <TransactionConfirmModal
        isOpen={Boolean(pendingConfirmCollection)}
        title={pendingConfirmCollection?.request.title ?? '¿Confirmar Cobro CxC?'}
        detail={pendingConfirmCollection?.request.detail ?? ''}
        subDetail={pendingConfirmCollection?.request.subDetail}
        amountLabel={pendingConfirmCollection?.request.amountLabel ?? '$0.00 USDT'}
        tone={pendingConfirmCollection?.request.tone ?? 'emerald'}
        confirmLabel={pendingConfirmCollection?.request.confirmLabel ?? 'Confirmar'}
        isLoading={Boolean(isSubmittingId)}
        onConfirm={() => {
          if (!pendingConfirmCollection) return;
          const target = pendingConfirmCollection;
          setPendingConfirmCollection(null);
          void handleProcessCollection(target.rec, target.partialAmount);
        }}
        onCancel={() => setPendingConfirmCollection(null)}
      />

      <VoucherReceiptModal
        voucher={activeVoucher}
        brandIdentity={brandIdentity}
        onClose={() => setActiveVoucher(null)}
      />
    </div>
  );
}

