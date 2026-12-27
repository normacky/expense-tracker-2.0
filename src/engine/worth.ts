/**
 * NET WORTH, TODAY AND ON ANY PAST DAY
 *
 * Net worth is everything you own minus everything you owe:
 *   money in everyday accounts
 *   - what you owe on cards and to people
 *   + what people owe you
 *   + what your investments are worth.
 *
 * NOTHING HERE IS STORED. Every number is worked out from the facts: the
 * entries, and the values you typed for your investments. Ask for any past
 * day and the same sums run with only the facts up to that day. So the
 * history can never drift out of step, and fixing an old entry fixes every
 * day after it.
 *
 * WHAT AN INVESTMENT IS WORTH ON A DAY:
 * - Take the last value you typed, on or before that day.
 * - Add money moved in on later days, and take off money moved out.
 *   (Until you type a new value, new money counts as what you put in.)
 * - If you have never typed a value, it is the starting amount plus what you
 *   moved in. That is how the app worked before values existed.
 *
 * A typed value is the value at the END of its day. Money moved that same
 * day is taken to be inside it.
 *
 * The budget does not use any of this. An investment's value is never money
 * to spend (see budget.ts).
 */

import { accountMoves, moneySummary } from './budget';
import { addDays, addMonths, monthOf } from './dates';
import { isInBudget, isPerson, type Account, type Ledger, type Valuation } from './types';

/** A day later than any real one. "Up to this day" then means "everything". */
const FOR_EVER = '9999-12-31';

/** The newest value typed for an account, on or before `date`. */
export function valuationOn(ledger: Ledger, accountId: string, date: string = FOR_EVER): Valuation | null {
  let newest: Valuation | null = null;
  for (const valuation of ledger.valuations) {
    if (valuation.accountId !== accountId || valuation.date > date) continue;
    if (!newest || valuation.date > newest.date) newest = valuation;
  }
  return newest;
}

/** Money moved into an account (plus) and out of it (minus), on days after `after` and up to `upTo`. */
function movedBetween(ledger: Ledger, accountId: string, after: string | null, upTo: string): number {
  let cents = 0;
  for (const txn of ledger.txns) {
    if (txn.date > upTo || (after !== null && txn.date <= after)) continue;
    for (const [id, amount] of accountMoves(txn)) if (id === accountId) cents += amount;
  }
  return cents;
}

/** What one investment account is worth at the end of `date`. See the rule at the top of this file. */
export function accountWorthOn(ledger: Ledger, account: Account, date: string = FOR_EVER): number {
  // Before the day it was added, the app knows nothing about it.
  if (account.openingDate > date) return 0;
  const valuation = valuationOn(ledger, account.id, date);
  if (valuation) return valuation.valueCents + movedBetween(ledger, account.id, valuation.date, date);
  return account.openingCents + movedBetween(ledger, account.id, null, date);
}

/** What you have put into an investment account: its starting amount plus money moved in, less money moved out. */
export function putInOn(ledger: Ledger, account: Account, date: string = FOR_EVER): number {
  if (account.openingDate > date) return 0;
  return account.openingCents + movedBetween(ledger, account.id, null, date);
}

export interface Worth {
  /** Cash + bank − card debt. */
  everydayCents: number;
  /** What others owe you. */
  owedToYouCents: number;
  /** What you owe others. */
  youOweCents: number;
  /** What your investment accounts are worth. */
  investedCents: number;
  /** Everything you own minus everything you owe. */
  netWorthCents: number;
}

/** Net worth at the end of `date`, from only the facts up to that day. */
export function worthOn(ledger: Ledger, date: string = FOR_EVER): Worth {
  // The same ledger, as it stood at the end of that day.
  const asOf: Ledger = {
    ...ledger,
    accounts: ledger.accounts.filter((account) => isPerson(account) || account.openingDate <= date),
    txns: ledger.txns.filter((txn) => txn.date <= date),
  };
  // Everyday money and people's tabs come from the same sums the rest of the app uses.
  const money = moneySummary(asOf);
  let investedCents = 0;
  for (const account of asOf.accounts) {
    if (!isPerson(account) && !isInBudget(account)) investedCents += accountWorthOn(ledger, account, date);
  }
  return {
    everydayCents: money.everydayCents,
    owedToYouCents: money.owedToYouCents,
    youOweCents: money.youOweCents,
    investedCents,
    netWorthCents: money.everydayCents - money.youOweCents + money.owedToYouCents + investedCents,
  };
}

/** The first day the app knows about: the day your earliest account was added. Null with no accounts. */
export function firstDay(ledger: Ledger): string | null {
  let first: string | null = null;
  for (const account of ledger.accounts) {
    if (isPerson(account)) continue;
    if (!first || account.openingDate < first) first = account.openingDate;
  }
  return first;
}

export interface WorthPoint extends Worth {
  /** The day this is the net worth at the end of. */
  date: string;
  /** Net worth now, minus net worth one step earlier (a day or a month). Null for the first point. */
  changeCents: number | null;
}

/** Fills in `changeCents`: each point against the one before it. `points` run oldest first. */
function withChanges(points: (Worth & { date: string })[], before: Worth | null): WorthPoint[] {
  return points.map((point, i) => {
    const earlier = i === 0 ? before : points[i - 1];
    return { ...point, changeCents: earlier ? point.netWorthCents - earlier.netWorthCents : null };
  });
}

/**
 * One point of a list. A past day uses only the facts up to that day.
 *
 * TODAY IS DIFFERENT ON PURPOSE: it counts everything you have entered, even
 * an entry dated after today. Every balance in the app already works that
 * way, so "net worth today" here is the same number the Accounts screen
 * shows. When that later day arrives, the entry moves to its own day by
 * itself, because nothing here is stored.
 */
function pointOn(ledger: Ledger, date: string, today: string): Worth & { date: string } {
  return { date, ...worthOn(ledger, date >= today ? FOR_EVER : date) };
}

/**
 * Net worth at the end of each of the last `days` days, oldest first, ending today.
 * It never goes back past the first day the app knows about.
 */
export function worthByDay(ledger: Ledger, today: string, days: number): WorthPoint[] {
  const start = firstDay(ledger);
  if (!start || start > today) return [];
  const dates: string[] = [];
  for (let date = today; dates.length < days && date >= start; date = addDays(date, -1)) dates.unshift(date);
  const dayBefore = addDays(dates[0], -1);
  // The day before the first one shown, if the app knows it, gives the first point its change.
  const before = dayBefore >= start ? worthOn(ledger, dayBefore) : null;
  return withChanges(dates.map((date) => pointOn(ledger, date, today)), before);
}

/** The last day of a month, "YYYY-MM" in, "YYYY-MM-DD" out. */
function lastDayOf(month: string): string {
  const [year, number] = month.split('-').map(Number);
  // Day 0 of the next month is the last day of this one.
  const last = new Date(year, number, 0, 12).getDate();
  return `${month}-${String(last).padStart(2, '0')}`;
}

/** The month before, "YYYY-MM". */
function monthBefore(month: string): string {
  return addMonths(month, -1);
}

/**
 * Net worth at the end of each of the last `months` months, oldest first.
 * The last point is this month so far: its day is today, not the month's end.
 */
export function worthByMonth(ledger: Ledger, today: string, months: number): WorthPoint[] {
  const start = firstDay(ledger);
  if (!start || start > today) return [];
  const dates: string[] = [today];
  for (let month = monthBefore(monthOf(today)); dates.length < months && lastDayOf(month) >= start; month = monthBefore(month)) {
    dates.unshift(lastDayOf(month));
  }
  const earlier = lastDayOf(monthBefore(monthOf(dates[0])));
  const before = earlier >= start ? worthOn(ledger, earlier) : null;
  return withChanges(dates.map((date) => pointOn(ledger, date, today)), before);
}
