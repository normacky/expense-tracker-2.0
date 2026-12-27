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
 * 7. SPLIT BILLS. When you pay a bill for a group, the WHOLE bill is spent
 *    from the bucket at first. Each other person's share goes onto their tab:
 *    they owe you that much. When a person pays you back, that money goes
 *    back into the bucket it came from. If they owe you for several bills,
 *    the oldest one is paid off first. "Left to assign" never moves.
 *    (The owner chose this on 27 Dec 2026: count the full cost, and put it
 *    back only when someone has paid.)
 *
 * 8. OTHER MONEY WITH A PERSON.
 *    - Money you simply hand a person (a transfer, no bill) has no bucket. It
 *      is taken out of "Left to assign" until they pay it back.
 *    - Money YOU owe a person works like a card. It already counts against
 *      the plan, so paying them back changes nothing (rule 5).
 *    - Each person is looked at alone: what Sam owes you is never set
 *      against what you owe Jo.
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
  /** Spent from it (or moved to investments) this month. A split bill counts in full (rule 7). */
  spentCents: number;
  /** Paid back into it this month by people who owed you for a split bill. */
  paidBackCents: number;
  /** Still owed back to it by other people when the month ended. Already inside "spent". */
  owedBackCents: number;
  /** carried + assigned − spent + paid back. What is left to spend. */
  availableCents: number;
}

/** The whole plan for one month. */
export interface MonthBudget {
  month: string;
  /** Money in everyday accounts that has no job yet, in this month or any later one. */
  leftToAssignCents: number;
  /** What others owed you when this month ended. It is not in the plan until they pay (rules 7 and 8). */
  owedToYouCents: number;
  /** Money that is free this month but that a later month has already assigned. */
  heldForLaterCents: number;
  /** Total set aside across all buckets this month. */
  assignedCents: number;
  /** Total spent across all buckets this month. */
  spentCents: number;
  /** Total paid back into buckets this month by people who owed you. */
  paidBackCents: number;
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

/** Which accounts one transaction moves, and by how much. A person's tab is an account too. */
function accountMoves(txn: Txn): [accountId: string, cents: number][] {
  if (txn.type === 'income') return [[txn.accountId, txn.amountCents]];
  if (txn.type === 'expense') {
    // Rule 7: each other person's share lands on their tab. They owe it to you.
    const shares = txn.shares.map((share): [string, number] => [share.personId, share.cents]);
    return [[txn.accountId, -txn.amountCents], ...shares];
  }
  if (!txn.toAccountId) return [];
  return [[txn.accountId, -txn.amountCents], [txn.toAccountId, txn.amountCents]];
}

/** One movement of money between the plan and what people owe you. */
export interface TabMove {
  month: string;
  /** The bucket the money left, or goes back to. Empty means "Left to assign": money lent with no bill. */
  bucketId: string | null;
  /** 'out': a person now owes you this. 'back': they paid it back. */
  kind: 'out' | 'back';
  cents: number;
}

/**
 * RULES 7 AND 8. Walks through everything that touched a person's tab, in
 * the order it happened, and says what each step does to the plan.
 *
 * For each person it keeps two things:
 * - what YOU owe THEM (one number), and
 * - a list of the amounts THEY owe YOU, oldest first. Each amount remembers
 *   the bucket it came from.
 *
 * Something that raises a tab (their share of a bill, money you hand them)
 * first pays off what you owe them. Only the rest becomes money they owe you.
 * Something that lowers a tab (they pay you, or they pay for something of
 * yours) pays off what they owe you, oldest first, and each part goes back to
 * its bucket. Anything left over is money you now owe them.
 */
export function tabMoves(ledger: Ledger): TabMove[] {
  const people = ledger.accounts.filter(isPerson);
  if (people.length === 0) return [];
  const isPersonId = new Set(people.map((person) => person.id));

  const youOwe = new Map<string, number>();
  const theyOwe = new Map<string, { bucketId: string | null; cents: number }[]>();
  const moves: TabMove[] = [];

  const raise = (personId: string, cents: number, bucketId: string | null, month: string) => {
    const debt = youOwe.get(personId) ?? 0;
    const paysOffDebt = Math.min(debt, cents);
    youOwe.set(personId, debt - paysOffDebt);
    const rest = cents - paysOffDebt;
    if (rest <= 0) return;
    const owed = theyOwe.get(personId) ?? [];
    theyOwe.set(personId, owed);
    owed.push({ bucketId, cents: rest });
    moves.push({ month, bucketId, kind: 'out', cents: rest });
  };

  const lower = (personId: string, cents: number, month: string) => {
    const owed = theyOwe.get(personId) ?? [];
    let left = cents;
    while (left > 0 && owed.length > 0) {
      const oldest = owed[0];
      const paid = Math.min(oldest.cents, left);
      oldest.cents -= paid;
      left -= paid;
      moves.push({ month, bucketId: oldest.bucketId, kind: 'back', cents: paid });
      if (oldest.cents === 0) owed.shift();
    }
    if (left > 0) add(youOwe, personId, left);
  };

  // A tab starts at zero today. These lines keep the sums right if that ever changes.
  for (const person of people) {
    if (person.openingCents > 0) raise(person.id, person.openingCents, null, monthOf(person.openingDate));
    if (person.openingCents < 0) youOwe.set(person.id, -person.openingCents);
  }

  // Oldest first. Entries on the same day go in the order they were added.
  const inOrder = [...ledger.txns].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  );
  for (const txn of inOrder) {
    const month = monthOf(txn.date);
    if (txn.type === 'expense') {
      // A bill you paid: each share is owed to you, and remembers the bill's bucket.
      for (const share of txn.shares) {
        if (isPersonId.has(share.personId)) raise(share.personId, share.cents, txn.bucketId, month);
      }
      // A person paid for something of yours.
      if (isPersonId.has(txn.accountId)) lower(txn.accountId, txn.amountCents, month);
    } else if (txn.type === 'transfer') {
      if (isPersonId.has(txn.accountId)) lower(txn.accountId, txn.amountCents, month);
      if (txn.toAccountId && isPersonId.has(txn.toAccountId)) raise(txn.toAccountId, txn.amountCents, null, month);
    } else if (isPersonId.has(txn.accountId)) {
      // The rules refuse income into a person. If one exists anyway, it only raises the tab.
      raise(txn.accountId, txn.amountCents, null, month);
    }
  }
  return moves;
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
  const paidBack = new Map<string, number>(); // per bucket, this month: money people paid back
  const owedBack = new Map<string, number>(); // per bucket: still owed back when this month ends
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

  // Rules 7 and 8: money that people owe you, and money they paid back.
  let owedToYou = 0; // what others owed you when this month ended
  for (const move of tabMoves(ledger)) {
    const sign = move.kind === 'out' ? -1 : 1; // 'out' leaves the plan, 'back' returns to it
    if (move.bucketId === null) {
      // Money lent with no bill comes out of "Left to assign", and goes back there.
      if (move.month <= month) inflowToDate += sign * move.cents;
      else add(laterChange, move.month, sign * move.cents);
    } else if (move.month === month) {
      // A split bill: the others' shares are spent from the bucket until they pay.
      add(move.kind === 'out' ? spent : paidBack, move.bucketId, move.cents);
    } else if (move.month < month) {
      add(carried, move.bucketId, sign * move.cents);
    }
    if (move.month <= month) {
      owedToYou -= sign * move.cents;
      if (move.bucketId !== null) add(owedBack, move.bucketId, -sign * move.cents);
    }
  }

  let assignedTotal = 0;
  let spentTotal = 0;
  let paidBackTotal = 0;
  let shortfall = 0;
  let overspentCount = 0;
  const rows: BucketMonth[] = [];

  const ordered = [...ledger.buckets].sort((a, b) => a.sortOrder - b.sortOrder);
  for (const bucket of ordered) {
    const carriedCents = carried.get(bucket.id) ?? 0;
    const assignedCents = assigned.get(bucket.id) ?? 0;
    const spentCents = spent.get(bucket.id) ?? 0;
    const paidBackCents = paidBack.get(bucket.id) ?? 0;
    const owedBackCents = owedBack.get(bucket.id) ?? 0;
    const availableCents = carriedCents + assignedCents - spentCents + paidBackCents; // Rules 4 and 7

    assignedTotal += assignedCents;
    spentTotal += spentCents;
    paidBackTotal += paidBackCents;
    if (availableCents < 0) {
      shortfall += -availableCents;
      overspentCount += 1;
    }

    // A removed bucket only shows in months where it still held money or was spent from.
    if (showAll || !bucket.archived || availableCents !== 0 || spentCents !== 0 || paidBackCents !== 0) {
      rows.push({ bucket, carriedCents, assignedCents, spentCents, paidBackCents, owedBackCents, availableCents });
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
    owedToYouCents: owedToYou,
    // Only money that is really here can be "held". Below zero there is nothing to hold.
    heldForLaterCents: Math.max(freeThisMonth, 0) - Math.max(lowest, 0),
    assignedCents: assignedTotal,
    spentCents: spentTotal,
    paidBackCents: paidBackTotal,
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
    for (const [accountId, cents] of accountMoves(txn)) add(balances, accountId, cents);
  }
  return balances;
}

export interface MoneySummary {
  /** Cash + bank − card debt. The money that is really in your own accounts. */
  everydayCents: number;
  /** Added up across people whose tab is above zero: what others owe you. Not in the plan until paid. */
  owedToYouCents: number;
  /** Added up across people whose tab is below zero: what you owe others. */
  youOweCents: number;
  /** everyday − you owe. The money the plan runs on. */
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
  const inBudgetCents = everydayCents - youOweCents;
  return {
    everydayCents, owedToYouCents, youOweCents, inBudgetCents, investedCents,
    // Money owed to you is yours, so it is part of what you are worth.
    netWorthCents: inBudgetCents + owedToYouCents + investedCents,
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
 * One fact must always be true: the money in your everyday accounts, minus
 * what you owe other people, equals "Left to assign" plus what every bucket
 * holds. (Money others owe you is on neither side. Rules 7 and 8 keep it
 * out of the plan until it is paid.)
 * If the two sides ever differ, a rule above is broken somewhere.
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
