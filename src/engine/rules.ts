/**
 * CHECKS BEFORE SAVING
 *
 * Every entry passes through here before it reaches the database. Each
 * function returns null when all is well, or one plain sentence saying what
 * is wrong. The screens show that sentence as it is.
 */

import { dateLabel, isValidDate } from './dates';
import { MAX_CENTS } from './money';
import { accountBalances, accountHasHistory } from './budget';
import { isInBudget, type Account, type AccountKind, type Ledger, type Txn } from './types';

/** True when a transfer between these two accounts takes money out of the budget. */
export function transferNeedsBucket(from: Account | undefined, to: Account | undefined): boolean {
  return !!from && !!to && isInBudget(from) && !isInBudget(to);
}

/**
 * Clears the fields a transaction of this type must not have, so that stale
 * values (a bucket left selected after switching from Expense to Income)
 * can never be saved.
 */
export function tidyTxn(txn: Txn, ledger: Ledger): Txn {
  const from = ledger.accounts.find((a) => a.id === txn.accountId);
  const to = ledger.accounts.find((a) => a.id === txn.toAccountId);
  const keepsBucket =
    txn.type === 'expense' || (txn.type === 'transfer' && transferNeedsBucket(from, to));
  return {
    ...txn,
    payee: txn.payee.trim(),
    note: txn.note.trim(),
    toAccountId: txn.type === 'transfer' ? txn.toAccountId : null,
    bucketId: keepsBucket ? txn.bucketId : null,
  };
}

/** Is this transaction allowed? Call `tidyTxn` first. */
export function checkTxn(txn: Txn, ledger: Ledger): string | null {
  if (!Number.isInteger(txn.amountCents) || txn.amountCents <= 0) return 'Enter an amount above zero.';
  if (txn.amountCents > MAX_CENTS) return 'That amount is too large.';
  if (!isValidDate(txn.date)) return 'That date is not valid.';

  const from = ledger.accounts.find((a) => a.id === txn.accountId);
  if (!from) return 'Choose an account.';
  const to = txn.type === 'transfer' ? ledger.accounts.find((a) => a.id === txn.toAccountId) : undefined;

  // An account's starting balance is what it held on the day it was added.
  // An entry dated before that day would wrongly change that balance.
  for (const account of [from, to]) {
    if (account && txn.date < account.openingDate) {
      return `${account.name} starts on ${dateLabel(account.openingDate)}. Choose that day or a later one.`;
    }
  }

  if (txn.type === 'expense') {
    if (!isInBudget(from)) {
      return 'You can’t spend straight from an investment account. Move the money to an everyday account first.';
    }
    if (!txn.bucketId) return 'Choose a bucket.';
    if (!ledger.buckets.some((b) => b.id === txn.bucketId)) return 'That bucket no longer exists.';
    return null;
  }

  if (txn.type === 'income') return null;

  // A transfer.
  if (!to) return 'Choose the account the money goes to.';
  if (to.id === from.id) return 'Choose two different accounts.';
  if (transferNeedsBucket(from, to)) {
    if (!txn.bucketId) return 'Choose the bucket that pays for this investment.';
    if (!ledger.buckets.some((b) => b.id === txn.bucketId)) return 'That bucket no longer exists.';
  }
  return null;
}

export function checkAccountName(name: string, ledger: Ledger, ownId?: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Give the account a name.';
  if (clean.length > 40) return 'Keep the name under 40 letters.';
  const taken = ledger.accounts.some(
    (a) => a.id !== ownId && !a.archived && a.name.toLowerCase() === clean.toLowerCase()
  );
  return taken ? 'You already have an account with that name.' : null;
}

export function checkBucketName(name: string, ledger: Ledger, ownId?: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Give the bucket a name.';
  if (clean.length > 30) return 'Keep the name under 30 letters.';
  const taken = ledger.buckets.some(
    (b) => b.id !== ownId && !b.archived && b.name.toLowerCase() === clean.toLowerCase()
  );
  return taken ? 'You already have a bucket with that name.' : null;
}

/**
 * An account with history can only be closed once it is empty. A closed
 * account still counts in the maths, so closing one that holds S$100 would
 * make S$100 disappear from view while still being counted.
 */
export function checkCloseAccount(ledger: Ledger, accountId: string): string | null {
  if (!accountHasHistory(ledger, accountId)) return null; // it can simply be deleted
  const balance = accountBalances(ledger).get(accountId) ?? 0;
  return balance === 0
    ? null
    : 'This account still has a balance. Move the money out, or pay it off, before closing it.';
}

/** The words each account type uses for its starting balance. */
export function openingQuestion(kind: AccountKind): string {
  if (kind === 'card') return 'How much do you owe on it today?';
  if (kind === 'investment') return 'What is it worth today?';
  return 'How much is in it today?';
}
