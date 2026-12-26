/**
 * THE BUDGET RULES
 *
 * This file is the heart of the app. It has no screens and no database in it.
 * It takes the stored facts (the Ledger) and works out every number the
 * screens show. Because it is plain maths, it is easy to test, and
 * `budget.test.ts` checks every rule below.
 *
 * THE RULES, IN PLAIN WORDS
 *
 * 1. Money that reaches an everyday account (cash, bank, card) lands in
 *    "Left to assign". That covers income and each account's starting balance.
 *    A card's starting debt is a minus amount, so it lowers "Left to assign".
 *
 * 2. Assigning moves money from "Left to assign" into a bucket.
 *    Money that a LATER month has already assigned is not shown as free in
 *    an earlier month. So planning next month ahead of time can never let
 *    the same dollar be given two jobs.
 *
 * 3. Spending draws a bucket down.
 *
 * 4. CARRY-OVER GOES BOTH WAYS. Whatever a bucket has at the end of a month,
 *    more than zero or less than zero, is what it starts the next month with.
 *    Overspend Groceries by S$100 and Groceries starts next month at −S$100.
 *    "Left to assign" does NOT also drop. The S$100 is counted once.
 *
 * 5. Moving money between two everyday accounts changes nothing in the plan.
 *    Paying a card bill from the bank is one of these.
 *
 * 6. Investment accounts sit outside the budget. Moving money INTO one is paid
 *    from a bucket, like spending. Moving money back OUT lands in
 *    "Left to assign". The investment's value itself is never money to spend.
 *
 * 7. SPLIT BILLS. When you pay a bill for a group, only YOUR share is spent
 *    from the bucket. Each other person's share goes onto their tab: they owe
 *    you that much. A tab is part of the budget, like a card, so being paid
 *    back is just money moving from the tab to your bank. It changes nothing
 *    in the plan (rule 5).
 *
 * HOW CARRY-OVER IS WORKED OUT
 *
 * Nothing is "rolled over" and saved at month end. A bucket's balance in any
 * month is simply: everything ever set aside for it, minus everything ever
 * spent from it, up to the end of that month. So there is no month-end step
 * that could be skipped, run twice, or go stale when an old entry is edited.
 */

import { monthOf } from './dates';
import { isInBudget, isPerson, sharesTotal, type Account, type Bucket, type Ledger, type Txn } from './types';

/** One bucket's numbers for one month. */
export interface BucketMonth {
  bucket: Bucket;
  /** What it started the month with. Below zero means overspending carried in. */
  carriedCents: number;
  /** Set aside for it this month. */
  assignedCents: number;
  /** Spent from it (or moved to investments) this month. */
  spentCents: number;
  /** carried + assigned − spent. What is left to spend. */
  availableCents: number;
}

/** The whole plan for one month. */
export interface MonthBudget {
  month: string;
  /** Money in everyday accounts that has no job yet, in this month or any later one. */
  leftToAssignCents: number;
  /** Money that is free this month but that a later month has already assigned. */
  heldForLaterCents: number;
  /** Total set aside across all buckets this month. */
  assignedCents: number;
  /** Total spent across all buckets this month. */
  spentCents: number;
  /** Money that came into the budget this month (income, and money back from investments). */
  incomeCents: number;
  /** Added up across every overspent bucket: how far below zero they are. */
  shortfallCents: number;
  /** How many buckets are below zero. */
  overspentCount: number;
  /** One row per bucket to show, in the user's order. */
  buckets: BucketMonth[];
}

/** What one transaction does to the plan. */
export type BudgetEffect =
  | { kind: 'spend'; bucketId: string; cents: number }
  | { kind: 'inflow'; cents: number }
  | { kind: 'none' };

const NO_EFFECT: BudgetEffect = { kind: 'none' };

function indexById<T extends { id: string }>(items: T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

function add(map: Map<string, number>, key: string, cents: number) {
  map.set(key, (map.get(key) ?? 0) + cents);
}

/** Rules 1, 3, 5, 6 and 7 for a single transaction. */
export function budgetEffect(txn: Txn, accounts: Map<string, Account>): BudgetEffect {
  const from = accounts.get(txn.accountId);
  if (!from) return NO_EFFECT;

  if (txn.type === 'expense') {
    // Rule 7: on a split bill, only your own share is spent from the bucket.
    const ownShare = txn.amountCents - sharesTotal(txn);
    return isInBudget(from) && txn.bucketId && ownShare > 0
      ? { kind: 'spend', bucketId: txn.bucketId, cents: ownShare }
      : NO_EFFECT;
  }

  if (txn.type === 'income') {
    // For income, `accountId` is the account the money reached.
    return isInBudget(from) ? { kind: 'inflow', cents: txn.amountCents } : NO_EFFECT;
  }

  // A transfer.
  const to = txn.toAccountId ? accounts.get(txn.toAccountId) : undefined;
  if (!to) return NO_EFFECT;
  const leavesBudget = isInBudget(from) && !isInBudget(to);
  const entersBudget = !isInBudget(from) && isInBudget(to);
  if (leavesBudget && txn.bucketId) {
    return { kind: 'spend', bucketId: txn.bucketId, cents: txn.amountCents };
  }
  if (entersBudget) return { kind: 'inflow', cents: txn.amountCents };
  return NO_EFFECT;
}

/**
 * Works out the whole plan for one month ("YYYY-MM").
 * `showAll` also lists removed buckets that have nothing to show. Screens
 * leave it off. The rules below use it when they need every bucket.
 */
export function computeBudget(ledger: Ledger, month: string, showAll = false): MonthBudget {
  const accounts = indexById(ledger.accounts);

  const carried = new Map<string, number>(); // per bucket, from all earlier months
  const assigned = new Map<string, number>(); // per bucket, this month
  const spent = new Map<string, number>(); // per bucket, this month
  let inflowToDate = 0; // all money that ever entered the budget, up to this month
  let assignedToDate = 0; // all money ever given a job, up to this month
  let incomeThisMonth = 0;
  // For each LATER month: money in minus money assigned. Used for rule 2's second half.
  const laterChange = new Map<string, number>();

  // Rule 1: starting balances of everyday accounts.
  for (const account of ledger.accounts) {
    if (!isInBudget(account)) continue;
    const openingMonth = monthOf(account.openingDate);
    if (openingMonth <= month) inflowToDate += account.openingCents;
    else add(laterChange, openingMonth, account.openingCents);
  }

  // Rule 2: what was set aside.
  for (const assignment of ledger.assignments) {
    if (assignment.month > month) {
      add(laterChange, assignment.month, -assignment.cents);
      continue;
    }
    assignedToDate += assignment.cents;
    if (assignment.month === month) add(assigned, assignment.bucketId, assignment.cents);
    else add(carried, assignment.bucketId, assignment.cents);
  }

  // Rules 1, 3, 5, 6: what happened.
  for (const txn of ledger.txns) {
    const txnMonth = monthOf(txn.date);
    const effect = budgetEffect(txn, accounts);
    if (txnMonth > month) {
      if (effect.kind === 'inflow') add(laterChange, txnMonth, effect.cents);
      continue;
    }
    if (effect.kind === 'spend') {
      if (txnMonth === month) add(spent, effect.bucketId, effect.cents);
      else add(carried, effect.bucketId, -effect.cents);
    } else if (effect.kind === 'inflow') {
      inflowToDate += effect.cents;
      if (txnMonth === month) incomeThisMonth += effect.cents;
    }
  }

  let assignedTotal = 0;
  let spentTotal = 0;
  let shortfall = 0;
  let overspentCount = 0;
  const rows: BucketMonth[] = [];

  const ordered = [...ledger.buckets].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const bucket of ordered) {
    const carriedCents = carried.get(bucket.id) ?? 0;
    const assignedCents = assigned.get(bucket.id) ?? 0;
    const spentCents = spent.get(bucket.id) ?? 0;
    const availableCents = carriedCents + assignedCents - spentCents; // Rule 4

    assignedTotal += assignedCents;
    spentTotal += spentCents;
    if (availableCents < 0) {
      shortfall += -availableCents;
      overspentCount += 1;
    }

    // A removed bucket only shows in months where it still held money or was spent from.
    if (showAll || !bucket.archived || availableCents !== 0 || spentCents !== 0) {
      rows.push({ bucket, carriedCents, assignedCents, spentCents, availableCents });
    }
  }

  // Rule 2, second half. Walk forward through the later months. The money
  // that is truly free now is the LOWEST point the running total reaches.
  const freeThisMonth = inflowToDate - assignedToDate;
  let running = freeThisMonth;
  let lowest = freeThisMonth;
  for (const laterMonth of [...laterChange.keys()].sort()) {
    running += laterChange.get(laterMonth) ?? 0;
    if (running < lowest) lowest = running;
  }

  return {
    month,
    leftToAssignCents: lowest,
    // Only money that is really here can be "held". Below zero there is nothing to hold.
    heldForLaterCents: Math.max(freeThisMonth, 0) - Math.max(lowest, 0),
    assignedCents: assignedTotal,
    spentCents: spentTotal,
    incomeCents: incomeThisMonth,
    shortfallCents: shortfall,
    overspentCount,
    buckets: rows,
  };
}

/** Every account's balance today: its starting balance plus everything since. */
export function accountBalances(ledger: Ledger): Map<string, number> {
  const balances = new Map<string, number>();
  for (const account of ledger.accounts) balances.set(account.id, account.openingCents);

  for (const txn of ledger.txns) {
    if (txn.type === 'income') {
      add(balances, txn.accountId, txn.amountCents);
    } else if (txn.type === 'expense') {
      add(balances, txn.accountId, -txn.amountCents);
      // Rule 7: each other person's share lands on their tab. They owe it to you.
      for (const share of txn.shares) add(balances, share.personId, share.cents);
    } else if (txn.toAccountId) {
      add(balances, txn.accountId, -txn.amountCents);
      add(balances, txn.toAccountId, txn.amountCents);
    }
  }
  return balances;
}

export interface MoneySummary {
  /** Cash + bank − card debt. The money that is really in your own accounts. */
  everydayCents: number;
  /** Added up across people whose tab is above zero: what others owe you. */
  owedToYouCents: number;
  /** Added up across people whose tab is below zero: what you owe others. */
  youOweCents: number;
  /** everyday + owed to you − you owe. The money the plan runs on. */
  inBudgetCents: number;
  /** Total in investment accounts. */
  investedCents: number;
  /** Everything you own minus everything you owe. */
  netWorthCents: number;
}

export function moneySummary(ledger: Ledger): MoneySummary {
  const balances = accountBalances(ledger);
  let everydayCents = 0;
  let owedToYouCents = 0;
  let youOweCents = 0;
  let investedCents = 0;
  for (const account of ledger.accounts) {
    const balance = balances.get(account.id) ?? 0;
    if (isPerson(account)) {
      if (balance > 0) owedToYouCents += balance;
      else youOweCents += -balance;
    } else if (isInBudget(account)) {
      everydayCents += balance;
    } else {
      investedCents += balance;
    }
  }
  const inBudgetCents = everydayCents + owedToYouCents - youOweCents;
  return {
    everydayCents, owedToYouCents, youOweCents, inBudgetCents, investedCents,
    netWorthCents: inBudgetCents + investedCents,
  };
}

/**
 * An account's balance at the end of one day. Used to compare with the
 * closing balance printed on a statement.
 */
export function accountBalanceOn(ledger: Ledger, accountId: string, date: string): number {
  const upToThen = { ...ledger, txns: ledger.txns.filter((txn) => txn.date <= date) };
  return accountBalances(upToThen).get(accountId) ?? 0;
}

/**
 * THE BOOKS CHECK
 *
 * One fact must always be true: the money in your everyday accounts, plus
 * what others owe you, minus what you owe them, equals "Left to assign" plus
 * what every bucket holds. If the two sides ever differ, a rule above is
 * broken somewhere.
 *
 * Returns the gap in cents. It must always be 0.
 */
export function booksGapCents(ledger: Ledger): number {
  const END_OF_TIME = '9999-12';
  const budget = computeBudget(ledger, END_OF_TIME);
  let inBuckets = 0;
  for (const row of budget.buckets) inBuckets += row.availableCents;
  return moneySummary(ledger).inBudgetCents - (budget.leftToAssignCents + inBuckets);
}

/** What was set aside for a bucket in the most recent earlier month, or null if never. */
export function lastAssignedCents(ledger: Ledger, bucketId: string, beforeMonth: string): number | null {
  let latestMonth = '';
  let cents: number | null = null;
  for (const assignment of ledger.assignments) {
    if (assignment.bucketId !== bucketId || assignment.month >= beforeMonth) continue;
    if (assignment.cents > 0 && assignment.month > latestMonth) {
      latestMonth = assignment.month;
      cents = assignment.cents;
    }
  }
  return cents;
}

/**
 * Removing a bucket must not make its money vanish. This returns what the
 * bucket's assignment for `month` has to become so that the bucket ends the
 * month at exactly zero. Leftover money goes back to "Left to assign".
 * Overspending is paid off from "Left to assign".
 *
 * Asking again for a bucket that is already empty gives back the amount it
 * already has, so removing twice changes nothing.
 */
export function assignmentThatEmpties(ledger: Ledger, bucketId: string, month: string): number {
  const row = computeBudget(ledger, month, true).buckets.find((r) => r.bucket.id === bucketId);
  if (!row) return 0;
  return row.assignedCents - row.availableCents;
}

/** True when a bucket has any history, so it must be kept (hidden) rather than erased. */
export function bucketHasHistory(ledger: Ledger, bucketId: string): boolean {
  return (
    ledger.txns.some((txn) => txn.bucketId === bucketId) ||
    ledger.assignments.some((a) => a.bucketId === bucketId && a.cents !== 0)
  );
}

/** True when any transaction touches the account, or a split bill names this person. */
export function accountHasHistory(ledger: Ledger, accountId: string): boolean {
  return ledger.txns.some(
    (txn) =>
      txn.accountId === accountId ||
      txn.toAccountId === accountId ||
      txn.shares.some((share) => share.personId === accountId)
  );
}
