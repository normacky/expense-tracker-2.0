import { accountBalances, booksGapCents, computeBudget } from '../../engine/budget';
import { addMonths } from '../../engine/dates';
import { checkTxn, checkValuation, tidyTxn } from '../../engine/rules';
import { accountWorthOn, putInOn, worthByDay } from '../../engine/worth';
import { exampleLedger, starterBuckets } from '../seed';

let counter = 0;
const newId = () => `id-${++counter}`;

describe('example data', () => {
  // Built for several "todays", including the 1st of a month and New Year's Day.
  const days = ['2026-12-26', '2026-12-01', '2027-01-01', '2028-02-29', '2026-03-02'];

  it.each(days)('is valid and balanced when today is %s', (today) => {
    const ledger = exampleLedger(newId, today);
    for (const txn of ledger.txns) {
      expect(checkTxn(tidyTxn(txn, ledger), ledger)).toBeNull();
      expect(txn.date <= today).toBe(true); // nothing dated in the future
    }
    expect(booksGapCents(ledger)).toBe(0);
  });

  it.each(days)('has three values for the investment account that the app itself would accept, when today is %s', (today) => {
    const ledger = exampleLedger(newId, today);
    const broker = ledger.accounts.find((a) => a.kind === 'investment')!;
    expect(ledger.valuations).toHaveLength(3);
    expect(new Set(ledger.valuations.map((v) => v.date)).size).toBe(3);
    for (const valuation of ledger.valuations) {
      expect(valuation.accountId).toBe(broker.id);
      expect(checkValuation(valuation, ledger, today)).toBeNull();
    }
    // It ends S$340 above what was put in, and net worth moved on the day of the last value.
    expect(accountWorthOn(ledger, broker) - putInOn(ledger, broker)).toBe(34000);
    expect(worthByDay(ledger, today, 30).length).toBeGreaterThan(9);
  });

  it('shows carry-over both ways: Groceries starts the month over, Fun starts it under', () => {
    const ledger = exampleLedger(newId, '2026-12-26');
    const plan = computeBudget(ledger, '2026-12');
    const groceries = plan.buckets.find((r) => r.bucket.name === 'Groceries')!;
    const fun = plan.buckets.find((r) => r.bucket.name === 'Fun')!;
    expect(groceries.carriedCents).toBe(50000 - 18240 - 21500 - 16500); // −S$62.40
    expect(fun.carriedCents).toBe(15000 - 6300); // +S$87.00
    expect(computeBudget(ledger, addMonths('2026-12', -1)).overspentCount).toBeGreaterThan(0);
  });
});

describe('example data: the new features', () => {
  const ledger = exampleLedger(newId, '2026-12-26');

  it('has a split bill: the whole S$48 leaves the bucket, and Sam owes half of it back', () => {
    const fun = computeBudget(ledger, '2026-12').buckets.find((r) => r.bucket.name === 'Fun')!;
    expect(fun.spentCents).toBe(4800);
    expect(fun.owedBackCents).toBe(2400);
    const sam = ledger.accounts.find((a) => a.name === 'Sam')!;
    expect(sam.kind).toBe('person');
    expect(accountBalances(ledger).get(sam.id)).toBe(2400);
  });

  it('leaves Left to assign alone: the split bill is the same to the plan as one with no split', () => {
    const plan = computeBudget(ledger, '2026-12');
    expect(plan.owedToYouCents).toBe(2400);
    const noSplit = { ...ledger, txns: ledger.txns.map((t) => (t.payee === 'Movie night' ? { ...t, shares: [] } : t)) };
    expect(computeBudget(noSplit, '2026-12').leftToAssignCents).toBe(plan.leftToAssignCents);
  });

  it('has an entry labelled "ours" by hand', () => {
    expect(ledger.txns.find((t) => t.payee === 'Pharmacy')?.whose).toBe('ours');
  });
});

describe('starter buckets', () => {
  it('have unique names and ids, in order', () => {
    const buckets = starterBuckets(newId, 5);
    expect(new Set(buckets.map((b) => b.name)).size).toBe(buckets.length);
    expect(new Set(buckets.map((b) => b.id)).size).toBe(buckets.length);
    expect(buckets[0].sortOrder).toBe(5);
    expect(buckets.some((b) => b.name === 'Investing')).toBe(true);
  });
});
