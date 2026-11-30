import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Loader2,
  X,
} from 'lucide-react';
import {
  evaluateConfirmModalKeydown,
  type TransactionConfirmTone,
} from '../utils/transactionConfirm';

export interface TransactionConfirmModalProps {
  isOpen: boolean;
  title: string;
  detail: string;
  subDetail?: string;
  amountLabel: string;
  tone?: TransactionConfirmTone;
  confirmLabel?: string;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const TONE_STYLES: Record<
  TransactionConfirmTone,
  {
    badgeBg: string;
    badgeText: string;
    amountBox: string;
    amountText: string;
    confirmBtn: string;
  }
> = {
  emerald: {
    badgeBg: 'bg-emerald-500/15 border-emerald-500/30',
    badgeText: 'text-emerald-600 dark:text-emerald-400',
    amountBox: 'border-emerald-500/35 bg-emerald-500/10',
    amountText: 'text-emerald-700 dark:text-emerald-300',
    confirmBtn:
      'bg-emerald-600 hover:bg-emerald-500 focus-visible:ring-emerald-400',
  },
  red: {
    badgeBg: 'bg-red-500/15 border-red-500/30',
    badgeText: 'text-red-600 dark:text-red-400',
    amountBox: 'border-red-500/35 bg-red-500/10',
    amountText: 'text-red-700 dark:text-red-300',
    confirmBtn: 'bg-red-600 hover:bg-red-500 focus-visible:ring-red-400',
  },
  amber: {
    badgeBg: 'bg-amber-500/15 border-amber-500/30',
    badgeText: 'text-amber-600 dark:text-amber-400',
    amountBox: 'border-amber-500/35 bg-amber-500/10',
    amountText: 'text-amber-700 dark:text-amber-300',
    confirmBtn: 'bg-amber-600 hover:bg-amber-500 focus-visible:ring-amber-400',
  },
  sky: {
    badgeBg: 'bg-sky-500/15 border-sky-500/30',
    badgeText: 'text-sky-600 dark:text-sky-400',
    amountBox: 'border-sky-500/35 bg-sky-500/10',
    amountText: 'text-sky-700 dark:text-sky-300',
    confirmBtn: 'bg-blue-600 hover:bg-blue-500 focus-visible:ring-blue-400',
  },
};

export const TransactionConfirmModal: React.FC<TransactionConfirmModalProps> = ({
  isOpen,
  title,
  detail,
  subDetail,
  amountLabel,
  tone = 'emerald',
  confirmLabel = 'Confirmar',
  isLoading = false,
  onConfirm,
  onCancel,
}) => {
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const openedAtRef = useRef<number>(0);
  const triggeredRef = useRef<boolean>(false);
  const onConfirmRef = useRef(onConfirm);
  const onCancelRef = useRef(onCancel);

  onConfirmRef.current = onConfirm;
  onCancelRef.current = onCancel;

  const triggerConfirmOnce = () => {
    if (isLoading || triggeredRef.current) return;
    triggeredRef.current = true;
    onConfirmRef.current();
  };

  const triggerCancelOnce = () => {
    if (isLoading || triggeredRef.current) return;
    onCancelRef.current();
  };

  useEffect(() => {
    if (!isOpen) {
      triggeredRef.current = false;
      return;
    }

    openedAtRef.current = Date.now();
    triggeredRef.current = false;

    confirmButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }

      const action = evaluateConfirmModalKeydown({
        key: e.key,
        repeat: e.repeat,
        isOpen: true,
        isLoading,
        alreadyTriggered: triggeredRef.current,
        openedAtMs: openedAtRef.current,
        nowMs: Date.now(),
      });

      if (action === 'confirm') {
        triggeredRef.current = true;
        onConfirmRef.current();
      } else if (action === 'cancel') {
        onCancelRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isLoading]);

  if (!isOpen) return null;

  const styles = TONE_STYLES[tone];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-confirm-modal-title"
      data-testid="transaction-confirm-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          triggerCancelOnce();
        }
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-[#0D1526]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${styles.badgeBg} ${styles.badgeText}`}
              aria-hidden="true"
            >
              {tone === 'red' || tone === 'amber' ? (
                <AlertTriangle className="h-4 w-4" />
              ) : tone === 'sky' ? (
                <ArrowLeftRight className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
            </span>
            <h3
              id="tx-confirm-modal-title"
              className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-tight text-balance"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            disabled={isLoading}
            onClick={triggerCancelOnce}
            aria-label="Cerrar confirmación"
            data-testid="btn-tx-confirm-close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 space-y-2">
          <p
            data-testid="tx-confirm-detail"
            className="text-xs font-medium text-slate-700 dark:text-slate-200 leading-relaxed"
          >
            {detail}
          </p>
          {subDetail && (
            <p
              data-testid="tx-confirm-subdetail"
              className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug"
            >
              {subDetail}
            </p>
          )}
          <div
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${styles.amountBox}`}
          >
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Monto de operación
            </span>
            <span
              data-testid="tx-confirm-amount"
              className={`font-mono-num text-sm font-bold whitespace-nowrap ${styles.amountText}`}
            >
              {amountLabel}
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isLoading}
            onClick={triggerCancelOnce}
            data-testid="btn-tx-confirm-cancel"
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-[#080E1C] dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          >
            <span>Cancelar</span>
            <span className="hidden sm:inline text-[10px] font-normal opacity-65">
              Esc
            </span>
          </button>
          <button
            ref={confirmButtonRef}
            type="button"
            disabled={isLoading}
            onClick={triggerConfirmOnce}
            data-testid="btn-tx-confirm-accept"
            className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 ${styles.confirmBtn}`}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Procesando...</span>
              </>
            ) : (
              <>
                <span>{confirmLabel}</span>
                <span className="hidden sm:inline text-[10px] font-normal opacity-80">
                  Enter ↵
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
