/**
 * MINE OR OURS
 *
 * A label on each entry saying whose spending it is: yours alone, or shared
 * (the household, you and your partner). It is only a label. It never changes
 * a bucket, an account or Left to assign. It lets you see how the month's
 * spending divides up.
 *
 * Something you paid for that is all for another person is not a label. Split
 * the bill with them and tap "They owe all". Then the app tracks the debt.
 */

import { budgetEffect } from './budget';
import { monthOf } from './dates';
import type { Account, Ledger, Txn, Whose } from './types';

export const WHOSE_CHOICES: { value: Whose; label: string }[] = [
  { value: 'mine', label: 'Mine' },
  { value: 'ours', label: 'Ours' },
];

/** The word shown for a label. */
export function whoseLabel(whose: Whose): string {
  return WHOSE_CHOICES.find((choice) => choice.value === whose)?.label ?? '';
}

/**
 * The label an entry counts under. If none was chosen, the account decides:
 * a joint account means "ours", any other account means "mine".
 */
export function whoseOf(txn: Pick<Txn, 'whose' | 'accountId'>, accounts: Account[]): Whose {
  if (txn.whose) return txn.whose;
  const account = accounts.find((a) => a.id === txn.accountId);
  return account?.joint ? 'ours' : 'mine';
}

export type WhoseTotals = Record<Whose, number>;

/**
 * What was spent in one month under each label. It counts your own
 * spending, so on a split bill only your own share is counted.
 */
export function spendingByWhose(ledger: Ledger, month: string): WhoseTotals {
  const accounts = new Map(ledger.accounts.map((a) => [a.id, a]));
  const totals: WhoseTotals = { mine: 0, ours: 0 };
  for (const txn of ledger.txns) {
    if (monthOf(txn.date) !== month) continue;
    const effect = budgetEffect(txn, accounts);
    if (effect.kind === 'spend') totals[whoseOf(txn, ledger.accounts)] += effect.cents;
  }
  return totals;
}
