/**
 * CHECKS BEFORE SAVING
 *
 * Every entry passes through here before it reaches the database. Each
 * function returns null when all is well, or one plain sentence saying what
 * is wrong. The screens show that sentence as it is.
 */

import { currencyOf } from './currency';
import { dateLabel, isValidDate } from './dates';
import { MAX_CENTS } from './money';
import { accountBalances, accountHasHistory } from './budget';
import {
  isInBudget, isPerson, sharesTotal, type Account, type AccountKind, type Ledger, type Txn, type Valuation,
} from './types';
import { accountWorthOn } from './worth';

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
  // Only a bill you paid yourself can be split. If a friend paid, just enter your own share.
  const keepsShares = txn.type === 'expense' && !isPerson(from);
  // Paying in another currency is for spending and income. A transfer moves home money between accounts.
  const keepsForeign = txn.type !== 'transfer' && txn.foreignCurrency !== null && txn.foreignCents !== null;
  return {
    ...txn,
    foreignCurrency: keepsForeign ? txn.foreignCurrency : null,
    foreignCents: keepsForeign ? txn.foreignCents : null,
    payee: txn.payee.trim(),
    note: txn.note.trim(),
    toAccountId: txn.type === 'transfer' ? txn.toAccountId : null,
    bucketId: keepsBucket ? txn.bucketId : null,
    // The "whose" label only means something on an entry that spends from a bucket.
    whose: keepsBucket ? txn.whose : null,
    shares: keepsShares ? txn.shares.filter((share) => share.cents !== 0) : [],
  };
}

/** Is this split allowed? Each part goes to a different person, and the parts fit inside the bill. */
function checkShares(txn: Txn, ledger: Ledger): string | null {
  const seen = new Set<string>();
  for (const share of txn.shares) {
    if (!Number.isInteger(share.cents) || share.cents <= 0) return 'Each person’s share must be above zero.';
    const person = ledger.accounts.find((a) => a.id === share.personId);
    if (!person || !isPerson(person)) return 'One of the people in this split no longer exists.';
    if (seen.has(share.personId)) return 'A person can only be in a split once.';
    seen.add(share.personId);
  }
  if (sharesTotal(txn) > txn.amountCents) return 'The shares add up to more than the bill.';
  return null;
}

/** Is this transaction allowed? Call `tidyTxn` first. */
export function checkTxn(txn: Txn, ledger: Ledger): string | null {
  if (!Number.isInteger(txn.amountCents) || txn.amountCents <= 0) return 'Enter an amount above zero.';
  if (txn.amountCents > MAX_CENTS) return 'That amount is too large.';
  if (!isValidDate(txn.date)) return 'That date is not valid.';

  // Paid in another currency: the code and the amount come together, the
  // currency is one the app knows, and the amount is whole and above zero.
  // (amountCents above is always the home amount. That is the one the budget uses.)
  if ((txn.foreignCurrency === null) !== (txn.foreignCents === null)) {
    return 'An amount in another currency needs both the currency and the amount.';
  }
  if (txn.foreignCurrency !== null && txn.foreignCents !== null) {
    if (!currencyOf(txn.foreignCurrency)) return 'The app does not know that currency.';
    if (!Number.isInteger(txn.foreignCents) || txn.foreignCents <= 0) {
      return `Enter the ${txn.foreignCurrency} amount above zero.`;
    }
    if (txn.foreignCents > MAX_CENTS) return 'That amount is too large.';
  }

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
    return checkShares(txn, ledger);
  }

  if (txn.type === 'income') {
    // Money a person owes you is not income. It only comes back to where it was.
    if (isPerson(from)) return 'Income can’t go to a person. When someone pays you back, add it as a transfer from them.';
    return null;
  }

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

/** A person's name must be filled in and not already used by another person or account. */
export function checkPersonName(name: string, ledger: Ledger, ownId?: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Give the person a name.';
  if (clean.length > 30) return 'Keep the name under 30 letters.';
  const taken = ledger.accounts.some(
    (a) => a.id !== ownId && !a.archived && a.name.toLowerCase() === clean.toLowerCase()
  );
  return taken ? 'That name is already used by a person or an account.' : null;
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
  const account = ledger.accounts.find((a) => a.id === accountId);
  // An investment account is empty when it is WORTH nothing. What you put in
  // and what you took out rarely match to the cent, because prices moved.
  if (account && !isPerson(account) && !isInBudget(account)) {
    return accountWorthOn(ledger, account) === 0
      ? null
      : 'This account is still worth something. Move the money out, then update what it is worth to 0, before closing it.';
  }
  const balance = accountBalances(ledger).get(accountId) ?? 0;
  if (balance === 0) return null;
  return isPerson(account)
    ? 'This tab is not settled yet. It must be at zero before the person can be removed.'
    : 'This account still has a balance. Move the money out, or pay it off, before closing it.';
}

/**
 * A value typed for an investment account: "on this day it was worth this much".
 * `today` comes from the store, like every "today" in the app.
 */
export function checkValuation(valuation: Valuation, ledger: Ledger, today: string): string | null {
  const account = ledger.accounts.find((a) => a.id === valuation.accountId);
  if (!account || account.archived) return 'That account is closed or no longer exists.';
  if (isPerson(account) || isInBudget(account)) {
    return 'Only an investment account has a value to update. An everyday account’s balance comes from its entries.';
  }
  if (!isValidDate(valuation.date)) return 'Choose the day this value is for.';
  if (valuation.date > today) return 'A value can’t be dated in the future.';
  if (valuation.date < account.openingDate) {
    return `This account starts on ${dateLabel(account.openingDate)} in the app. Choose that day or a later one.`;
  }
  if (!Number.isSafeInteger(valuation.valueCents) || valuation.valueCents < 0) {
    return 'Enter what it is worth as a number, such as 15400 or 15400.50.';
  }
  if (valuation.valueCents > MAX_CENTS) return 'That amount is too large.';
  return null;
}

/**
 * Removing a typed value. A closed account must stay worth nothing, and
 * taking a value away could bring an older, bigger one back.
 */
export function checkRemoveValuation(ledger: Ledger, valuationId: string): string | null {
  const valuation = ledger.valuations.find((v) => v.id === valuationId);
  if (!valuation) return null; // already gone, so there is nothing to refuse
  const account = ledger.accounts.find((a) => a.id === valuation.accountId);
  if (account?.archived) return 'This account is closed. Reopen it before changing its values.';
  return null;
}

/** The words each account type uses for its starting balance. */
export function openingQuestion(kind: AccountKind): string {
  if (kind === 'card') return 'How much do you owe on it today?';
  if (kind === 'investment') return 'What is it worth today?';
  return 'How much is in it today?';
}
