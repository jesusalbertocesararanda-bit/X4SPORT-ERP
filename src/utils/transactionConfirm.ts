export type TransactionConfirmTone = 'emerald' | 'red' | 'amber' | 'sky';

export interface TransactionConfirmRequest {
  title: string;
  detail: string;
  subDetail?: string;
  amountLabel: string;
  tone: TransactionConfirmTone;
  confirmLabel?: string;
}

export const CONFIRM_ENTER_GUARD_MS = 80;

export type ConfirmKeyAction = 'confirm' | 'cancel' | 'ignore';

export interface ConfirmKeydownParams {
  key: string;
  repeat?: boolean;
  isOpen: boolean;
  isLoading?: boolean;
  alreadyTriggered?: boolean;
  openedAtMs: number;
  nowMs: number;
  guardMs?: number;
}

export function evaluateConfirmModalKeydown({
  key,
  repeat = false,
  isOpen,
  isLoading = false,
  alreadyTriggered = false,
  openedAtMs,
  nowMs,
  guardMs = CONFIRM_ENTER_GUARD_MS,
}: ConfirmKeydownParams): ConfirmKeyAction {
  if (!isOpen) return 'ignore';

  if (key === 'Escape') {
    if (isLoading || alreadyTriggered) return 'ignore';
    return 'cancel';
  }

  if (key === 'Enter') {
    if (repeat || isLoading || alreadyTriggered) return 'ignore';
    if (nowMs - openedAtMs < guardMs) return 'ignore';
    return 'confirm';
  }

  return 'ignore';
}

export function formatConfirmUsdt(
  amount: number,
  sign: 'plus' | 'minus' | 'none' = 'none',
): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const formatted = safe.toFixed(2);
  if (sign === 'plus') return `+$${formatted} USDT`;
  if (sign === 'minus') return `-$${formatted} USDT`;
  return `$${formatted} USDT`;
}
