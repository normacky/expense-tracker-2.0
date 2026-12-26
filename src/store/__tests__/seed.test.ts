import { accountBalances, booksGapCents, computeBudget } from '../../engine/budget';
import { addMonths } from '../../engine/dates';
import { checkTxn, tidyTxn } from '../../engine/rules';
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

  it('has a split bill: only your half leaves the bucket, and Sam owes the other half', () => {
    const fun = computeBudget(ledger, '2026-12').buckets.find((r) => r.bucket.name === 'Fun')!;
    expect(fun.spentCents).toBe(2400);
    const sam = ledger.accounts.find((a) => a.name === 'Sam')!;
    expect(sam.kind).toBe('person');
    expect(accountBalances(ledger).get(sam.id)).toBe(2400);
  });

  it('keeps the S$24 Sam owes out of Left to assign, and still starts with money to assign', () => {
    const plan = computeBudget(ledger, '2026-12');
    expect(plan.owedToYouCents).toBe(2400);
    expect(plan.leftToAssignCents).toBeGreaterThan(0);
    // Take the split away and Left to assign is S$24 higher: the same bill, all of it your own.
    const noSplit = { ...ledger, txns: ledger.txns.map((t) => (t.payee === 'Movie night' ? { ...t, shares: [], amountCents: 2400 } : t)) };
    expect(computeBudget(noSplit, '2026-12').leftToAssignCents).toBe(plan.leftToAssignCents + 2400);
  });

  it('has an entry labelled "theirs"', () => {
    expect(ledger.txns.find((t) => t.payee === 'Pharmacy')?.whose).toBe('theirs');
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
