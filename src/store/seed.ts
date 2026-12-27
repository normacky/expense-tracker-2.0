/**
 * READY-MADE DATA
 *
 * Two helpers for a brand-new app:
 * - starterBuckets: a sensible first set of buckets.
 * - exampleLedger: a made-up month and a half of money, for trying the app
 *   without typing anything. It is fake data and can be erased from More.
 */

import { addDays, addMonths, monthOf } from '../engine/dates';
import {
  PERSON_START, type Account, type Assignment, type Bucket, type Ledger, type Txn, type Valuation,
} from '../engine/types';

const STARTERS: [emoji: string, name: string][] = [
  ['🛒', 'Groceries'],
  ['🍜', 'Eating out'],
  ['🚇', 'Transport'],
  ['🏠', 'Home & bills'],
  ['📱', 'Phone & internet'],
  ['🎉', 'Fun'],
  ['🛍️', 'Shopping'],
  ['💊', 'Health'],
  ['📈', 'Investing'],
];

/** Emoji offered when creating or editing a bucket. */
export const EMOJI_CHOICES = [
  '🛒', '🍜', '☕', '🚇', '🚗', '⛽', '🏠', '💡', '📱', '🎉', '🎬', '🛍️',
  '👕', '💊', '🏋️', '✈️', '🎁', '📚', '👶', '🐶', '💇', '🧾', '📈', '🏦',
  '💰', '🛠️', '❤️', '🪣',
];

export function starterBuckets(newId: () => string, firstSortOrder: number): Bucket[] {
  return STARTERS.map(([emoji, name], index) => ({
    id: newId(),
    name,
    emoji,
    sortOrder: firstSortOrder + index,
    archived: false,
  }));
}

/** A small, believable household: last month and this month. */
export function exampleLedger(newId: () => string, today: string): Ledger {
  const thisMonth = monthOf(today);
  const lastMonth = addMonths(thisMonth, -1);
  const lastMonthDay = (day: number) => `${lastMonth}-${String(day).padStart(2, '0')}`;
  const openingDate = lastMonthDay(1);

  const account = (name: string, kind: Account['kind'], openingCents: number, joint = false): Account => ({
    id: newId(), name, kind, joint, openingCents, openingDate, sortOrder: 0, archived: false,
  });
  const bank = account('Bank account', 'bank', 380000);
  const joint = account('Joint account', 'bank', 380000, true);
  const cash = account('Cash', 'cash', 8000);
  const card = account('Credit card', 'card', -21050);
  const broker = account('Brokerage', 'investment', 1500000);
  // A friend to split bills with. A person's tab starts at zero.
  const sam: Account = { ...account('Sam', 'person', 0), openingDate: PERSON_START };
  const accounts = [bank, joint, cash, card, broker, sam].map((a, i) => ({ ...a, sortOrder: i + 1 }));

  const buckets = starterBuckets(newId, 1);
  const bucket = (name: string) => buckets.find((b) => b.name === name)!;

  const plan: [name: string, cents: number][] = [
    ['Groceries', 50000], ['Eating out', 30000], ['Transport', 15000], ['Home & bills', 120000],
    ['Phone & internet', 6000], ['Fun', 15000], ['Shopping', 20000], ['Health', 8000], ['Investing', 100000],
  ];
  const assignments: Assignment[] = [lastMonth, thisMonth].flatMap((month) =>
    plan.map(([name, cents]) => ({ bucketId: bucket(name).id, month, cents }))
  );

  let order = 0;
  const txn = (fields: Partial<Txn> & Pick<Txn, 'type' | 'date' | 'amountCents' | 'accountId'>): Txn => ({
    id: newId(), toAccountId: null, bucketId: null, payee: '', note: '',
    foreignCurrency: null, foreignCents: null, whose: null, shares: [], statementDate: null,
    // Each example entry gets its own second, so entries on one day keep a steady order.
    // Stamped a day early on purpose. Entries are listed newest first, and this
    // makes sure an entry you add yourself on the same day always counts as newer.
    createdAt: `${addDays(fields.date, -1)}T00:00:${String(order++ % 60).padStart(2, '0')}.000Z`,
    ...fields,
  });
  const spend = (date: string, from: Account, name: string, amountCents: number, payee: string) =>
    txn({ type: 'expense', date, amountCents, accountId: from.id, bucketId: bucket(name).id, payee });

  // Days in this month run backwards from today, so nothing is dated in the future.
  const ago = (days: number) => {
    const date = addDays(today, -days);
    return monthOf(date) === thisMonth ? date : `${thisMonth}-01`;
  };

  const txns: Txn[] = [
    // Last month: Groceries ends S$62.40 over. Fun ends S$87 under. Both carry into this month.
    txn({ type: 'income', date: lastMonthDay(25), amountCents: 520000, accountId: bank.id, payee: 'Salary' }),
    spend(lastMonthDay(3), card, 'Groceries', 18240, 'FairPrice'),
    spend(lastMonthDay(11), card, 'Groceries', 21500, 'Cold Storage'),
    spend(lastMonthDay(19), joint, 'Groceries', 16500, 'Sheng Siong'),
    spend(lastMonthDay(5), cash, 'Eating out', 1250, 'Hawker centre'),
    spend(lastMonthDay(14), card, 'Eating out', 8600, 'Dinner with friends'),
    spend(lastMonthDay(7), bank, 'Transport', 9000, 'MRT and bus top-up'),
    spend(lastMonthDay(2), joint, 'Home & bills', 120000, 'Rent'),
    spend(lastMonthDay(9), bank, 'Phone & internet', 5800, 'Mobile plan'),
    spend(lastMonthDay(21), card, 'Fun', 6300, 'Cinema'),
    spend(lastMonthDay(16), card, 'Shopping', 12900, 'Shoes'),
    txn({
      type: 'transfer', date: lastMonthDay(26), amountCents: 100000,
      accountId: bank.id, toAccountId: broker.id, bucketId: bucket('Investing').id, payee: 'Monthly investing',
    }),
    txn({ type: 'transfer', date: lastMonthDay(28), amountCents: 88590, accountId: bank.id, toAccountId: card.id, payee: 'Card bill' }),

    // This month so far.
    spend(ago(6), card, 'Groceries', 14380, 'FairPrice'),
    spend(ago(5), joint, 'Home & bills', 120000, 'Rent'),
    spend(ago(4), bank, 'Transport', 4000, 'MRT and bus top-up'),
    spend(ago(3), cash, 'Eating out', 980, 'Kopi and toast'),
    spend(ago(2), card, 'Eating out', 4250, 'Ramen'),
    // Labelled "ours" by hand: bought for the household, on your own card.
    { ...spend(ago(1), card, 'Health', 3200, 'Pharmacy'), whose: 'ours' },
    // A split bill: you paid S$48 for two. The whole S$48 leaves the Fun bucket for now.
    // Sam owes you half. That S$24 goes back into Fun when Sam pays.
    { ...spend(ago(1), card, 'Fun', 4800, 'Movie night'), shares: [{ personId: sam.id, cents: 2400 }] },
    spend(ago(0), card, 'Groceries', 5615, 'Sheng Siong'),
  ];

  // What the example brokerage account was worth on three days, as if you
  // had looked it up and typed it in. Net worth changes on those days.
  // (These may fall in last month. The account starts on the 1st of last
  // month, so nine days back is never before its start.)
  // Each value is what had been put in by that day, plus or minus a little
  // for the market: up S$125, then down S$20, then up S$340.
  const worth = (daysAgo: number, marketCents: number): Valuation => {
    const date = addDays(today, -daysAgo);
    const putIn = 1500000 + (date >= lastMonthDay(26) ? 100000 : 0);
    return { id: newId(), accountId: broker.id, date, valueCents: putIn + marketCents, createdAt: `${date}T12:00:00.000Z` };
  };
  const valuations = [worth(9, 12500), worth(4, -2000), worth(1, 34000)];

  return { accounts, buckets, assignments, txns, valuations };
}
