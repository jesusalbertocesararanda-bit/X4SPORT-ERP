import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFIRM_ENTER_GUARD_MS,
  evaluateConfirmModalKeydown,
  formatConfirmUsdt,
} from './transactionConfirm.ts';

describe('transactionConfirm keyboard guard & helpers', () => {
  it('ignores all keys when modal is closed', () => {
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Enter',
        isOpen: false,
        openedAtMs: 1000,
        nowMs: 1500,
      }),
      'ignore',
    );
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Escape',
        isOpen: false,
        openedAtMs: 1000,
        nowMs: 1500,
      }),
      'ignore',
    );
  });

  it('triggers cancel on Escape when open and idle', () => {
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Escape',
        isOpen: true,
        isLoading: false,
        openedAtMs: 1000,
        nowMs: 1010,
      }),
      'cancel',
    );
  });

  it('ignores Escape while loading or already triggered', () => {
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Escape',
        isOpen: true,
        isLoading: true,
        openedAtMs: 1000,
        nowMs: 1200,
      }),
      'ignore',
    );
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Escape',
        isOpen: true,
        alreadyTriggered: true,
        openedAtMs: 1000,
        nowMs: 1200,
      }),
      'ignore',
    );
  });

  it('blocks Enter within the 80ms mount guard to prevent form-submit double firing', () => {
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Enter',
        isOpen: true,
        openedAtMs: 1000,
        nowMs: 1000 + CONFIRM_ENTER_GUARD_MS - 1,
      }),
      'ignore',
    );
  });

  it('triggers confirm on Enter after the 80ms mount guard and ignores repeats or double triggers', () => {
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Enter',
        isOpen: true,
        openedAtMs: 1000,
        nowMs: 1000 + CONFIRM_ENTER_GUARD_MS,
      }),
      'confirm',
    );

    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Enter',
        repeat: true,
        isOpen: true,
        openedAtMs: 1000,
        nowMs: 1500,
      }),
      'ignore',
    );

    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Enter',
        isOpen: true,
        alreadyTriggered: true,
        openedAtMs: 1000,
        nowMs: 1500,
      }),
      'ignore',
    );

    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Enter',
        isOpen: true,
        isLoading: true,
        openedAtMs: 1000,
        nowMs: 1500,
      }),
      'ignore',
    );
  });

  it('ignores unrelated keys', () => {
    assert.equal(
      evaluateConfirmModalKeydown({
        key: 'Tab',
        isOpen: true,
        openedAtMs: 1000,
        nowMs: 1500,
      }),
      'ignore',
    );
  });

  it('formats USDT amounts consistently with optional signs', () => {
    assert.equal(formatConfirmUsdt(45.5), '$45.50 USDT');
    assert.equal(formatConfirmUsdt(120, 'plus'), '+$120.00 USDT');
    assert.equal(formatConfirmUsdt(-35.2, 'minus'), '-$35.20 USDT');
    assert.equal(formatConfirmUsdt(0, 'none'), '$0.00 USDT');
    assert.equal(formatConfirmUsdt(Number.NaN, 'none'), '$0.00 USDT');
  });
});
