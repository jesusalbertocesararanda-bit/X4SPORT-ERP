import { useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { PurchaseBatchRecord, SaleRecord } from '../types/erp';
import { PurchaseSalesCalendarPanel } from './PurchaseSalesCalendarPanel';

export interface PurchaseSalesCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  purchases: readonly PurchaseBatchRecord[];
  sales: readonly SaleRecord[];
  todayKey?: string;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
}

export function PurchaseSalesCalendarModal({
  isOpen,
  onClose,
  purchases,
  sales,
  todayKey,
  returnFocusRef,
}: PurchaseSalesCalendarModalProps) {
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          if (document.querySelector('[data-day-sales-detail-modal="true"]')) {
            return;
          }
          event.stopPropagation();
          onClose();
        }
      };
      window.addEventListener('keydown', handleKeyDown);

      return () => {
        window.removeEventListener('keydown', handleKeyDown);
        document.body.style.overflow = previousOverflow;
      };
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      returnFocusRef?.current?.focus();
    }
    return undefined;
  }, [isOpen, onClose, returnFocusRef]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="erp-admin-shell fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4"
      role="presentation"
    >
      <div
        className="fixed inset-0 bg-[#040812]/80 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Calendario de Llegadas y Ventas"
        className="relative z-10 max-h-[90dvh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0D1526] shadow-2xl"
      >
        <PurchaseSalesCalendarPanel
          purchases={purchases}
          sales={sales}
          todayKey={todayKey}
          variant="modal"
          headerAction={
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar calendario"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-[#080E1C] text-slate-300 transition-colors hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          }
        />
      </div>
    </div>,
    document.body,
  );
}
