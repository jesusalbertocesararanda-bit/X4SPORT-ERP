import { useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Plane, Ship, ShoppingBag, Truck, X } from 'lucide-react';
import { formatUSD } from '../utils/finance';
import {
  formatSpanishFullDate,
  formatSpanishShortDate,
  type ArrivalStatus,
  type DailySaleLinesDetail,
  type ResolvedPurchaseArrival,
  type ShippingCategory,
} from '../utils/purchaseCalendar';

export interface DaySalesDetailModalProps {
  isOpen: boolean;
  dateKey: string | null;
  detail: DailySaleLinesDetail | null;
  arrivals: readonly ResolvedPurchaseArrival[];
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

function getArrivalBadgeClasses(
  status: ArrivalStatus,
  shippingCategory: ShippingCategory,
): string {
  switch (status) {
    case 'delayed':
      return 'border-red-500/40 bg-red-500/15 text-red-300';
    case 'arriving_today':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    case 'received':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'in_transit':
      if (shippingCategory === 'air') {
        return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
      }
      return 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300';
    case 'missing_date':
    default:
      return 'border-slate-700 bg-slate-800/70 text-slate-300';
  }
}

function getArrivalStatusLabel(status: ArrivalStatus): string {
  switch (status) {
    case 'delayed':
      return 'Atrasada';
    case 'arriving_today':
      return 'Llega hoy';
    case 'received':
      return 'Recibida';
    case 'in_transit':
      return 'En tránsito';
    case 'missing_date':
    default:
      return 'Sin fecha';
  }
}

function getShippingIcon(shippingCategory: ShippingCategory) {
  if (shippingCategory === 'air') {
    return <Plane className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (shippingCategory === 'sea') {
    return <Ship className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <Truck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function DaySalesDetailModal({
  isOpen,
  dateKey,
  detail,
  arrivals,
  onClose,
  returnFocusRef,
}: DaySalesDetailModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && dateKey) {
      wasOpenRef.current = true;
      const prevOverflow = document.body.style.overflow;
      const didLockScroll = prevOverflow !== 'hidden';
      if (didLockScroll) {
        document.body.style.overflow = 'hidden';
      }

      // Focus close button for keyboard accessibility
      closeButtonRef.current?.focus();

      const handleKeyDownCapture = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          onClose();
        }
      };

      window.addEventListener('keydown', handleKeyDownCapture, { capture: true });

      return () => {
        window.removeEventListener('keydown', handleKeyDownCapture, {
          capture: true,
        });
        if (didLockScroll) {
          document.body.style.overflow = prevOverflow;
        }
      };
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      returnFocusRef?.current?.focus();
    }
    return undefined;
  }, [isOpen, dateKey, onClose, returnFocusRef]);

  if (!isOpen || !dateKey || typeof document === 'undefined') {
    return null;
  }

  const fullDateLabel = formatSpanishFullDate(dateKey);
  const unitsSold = detail?.unitsSold ?? 0;
  const salesCount = detail?.salesCount ?? 0;
  const revenueUsd = detail?.revenueUsd ?? 0;
  const lines = detail?.lines ?? [];

  return createPortal(
    <div
      data-day-sales-detail-modal="true"
      className="erp-admin-shell fixed inset-0 z-[80] flex items-center justify-center p-2 sm:p-4"
      role="presentation"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="fixed inset-0 bg-[#040812]/80 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Detalle de ventas del ${fullDateLabel}`}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-[#0D1526] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 p-4 sm:p-5">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-white sm:text-lg">
              <ShoppingBag
                className="h-4 w-4 shrink-0 text-blue-400 sm:h-5 sm:w-5"
                aria-hidden="true"
              />
              <span className="truncate">{fullDateLabel}</span>
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className="font-mono-num tabular-nums rounded-md border border-slate-700 bg-[#080E1C] px-2 py-0.5 text-slate-200">
                {unitsSold} {unitsSold === 1 ? 'ud' : 'uds'}
              </span>
              <span className="font-mono-num tabular-nums rounded-md border border-slate-700 bg-[#080E1C] px-2 py-0.5 text-slate-200">
                {salesCount} {salesCount === 1 ? 'factura' : 'facturas'}
              </span>
              <span className="font-mono-num tabular-nums rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                {formatUSD(revenueUsd)} USDT
              </span>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle de ventas del día"
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#080E1C] text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {lines.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#080E1C] px-4 py-6 text-center text-xs text-slate-400">
              No hay franelas vendidas registradas este día
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-300">
                Franelas y modelos vendidos ({lines.length}{' '}
                {lines.length === 1 ? 'línea' : 'líneas'})
              </p>

              <ul className="space-y-2">
                {lines.map((line, idx) => (
                  <li
                    key={`${line.saleId}-${idx}`}
                    className="rounded-xl border border-slate-800 bg-[#080E1C] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">
                          {line.modelLabel}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          <span className="font-mono-num rounded border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 font-semibold text-slate-200">
                            Talla {line.size}
                          </span>
                          <span className="font-mono-num tabular-nums rounded border border-blue-500/35 bg-blue-500/15 px-1.5 py-0.5 font-semibold text-blue-300">
                            ×{line.quantity}
                          </span>
                          {line.team && <span>{line.team}</span>}
                          {line.version && <span>· {line.version}</span>}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-mono-num tabular-nums text-sm font-bold text-emerald-400">
                          {formatUSD(line.lineSubtotal)}
                        </p>
                        <p className="font-mono-num tabular-nums text-[10px] text-slate-400">
                          {formatUSD(line.unitPrice)} c/u
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                      <span className="font-mono-num font-semibold text-slate-300">
                        {line.invoiceLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{line.customerName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{line.seller}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          line.paymentLabel === 'CxC'
                            ? 'font-semibold text-amber-300'
                            : 'text-emerald-400'
                        }
                      >
                        {line.paymentLabel}
                      </span>
                    </div>

                    {line.hasInvoiceDiscountMismatch && (
                      <p className="mt-1.5 text-[10px] text-amber-300">
                        Descuento/combo aplicado en factura · Total real factura:{' '}
                        <span className="font-mono-num font-semibold">
                          {formatUSD(line.invoiceFinalPrice)}
                        </span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {arrivals.length > 0 && (
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <p className="text-xs font-semibold text-slate-300">
                Llegadas / Lotes del día ({arrivals.length})
              </p>
              <div className="space-y-2">
                {arrivals.map((arrival) => (
                  <div
                    key={arrival.id}
                    className="rounded-lg border border-slate-800 bg-[#080E1C] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {arrival.referenceName}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            {getShippingIcon(arrival.shippingCategory)}
                            {arrival.shippingType}
                          </span>
                          <span className="font-mono-num tabular-nums text-slate-200">
                            · {arrival.totalUnits} uds
                          </span>
                          {arrival.orderDateKey && (
                            <span>
                              · Pedido {formatSpanishShortDate(arrival.orderDateKey)}
                            </span>
                          )}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold ${getArrivalBadgeClasses(
                          arrival.status,
                          arrival.shippingCategory,
                        )}`}
                      >
                        {getArrivalStatusLabel(arrival.status)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
