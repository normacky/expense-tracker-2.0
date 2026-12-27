import { pastPayees } from '../payees';
import { account, bucket, expense, income, ledger, transfer } from './helpers';

const bank = account('bank', 100000);
const card = account('card', 0);
const food = bucket('Food');
const fun = bucket('Fun');
const gone = bucket('Old', { archived: true });

// All names here are made up.
const l = ledger({
  accounts: [bank, card],
  buckets: [food, fun, gone],
  txns: [
    expense(bank, food, '2026-01-02', 500, 'Kopi Place'),
    expense(bank, food, '2026-01-03', 500, 'Kopi Place'),
    expense(bank, food, '2026-01-04', 500, 'kopi place'),
    expense(bank, food, '2026-01-05', 4200, 'Noodle Bar'),
    expense(bank, fun, '2026-01-09', 1800, 'Cinema One'),
    expense(bank, fun, '2026-01-10', 1800, 'Cinema One'),
    expense(bank, gone, '2026-01-06', 900, 'Old Shop'),
    expense(bank, food, '2026-01-07', 300, '   '),
    expense(bank, food, '2026-01-08', 300, ''),
    income(bank, '2026-01-01', 300000, 'Acme Pay'),
    transfer(bank, card, '2026-01-11', 5000),
  ],
});
const names = (typed = '', type: 'expense' | 'income' = 'expense') => pastPayees(l, type, typed).map((p) => p.name);

describe('pastPayees (places typed before, offered again)', () => {
  it('lists each place once, most used first, then most recent', () => {
    expect(names()).toEqual(['kopi place', 'Cinema One', 'Old Shop', 'Noodle Bar']);
  });

  it('treats different capital letters as one place, and keeps the latest spelling', () => {
    expect(pastPayees(l, 'expense', '')[0]).toEqual({ name: 'kopi place', bucketId: food.id, count: 3 });
  });

  it('remembers the bucket used there last time', () => {
    expect(pastPayees(l, 'expense', 'cin')[0]).toMatchObject({ name: 'Cinema One', bucketId: fun.id });
  });

  it('offers no bucket when the one used there has been removed', () => {
    expect(pastPayees(l, 'expense', 'old')[0]).toMatchObject({ name: 'Old Shop', bucketId: null });
  });

  it('narrows the list as you type, and puts names that start with the text first', () => {
    expect(names('o')).toEqual(['Old Shop', 'kopi place', 'Cinema One', 'Noodle Bar']);
    expect(names('noo')).toEqual(['Noodle Bar']);
    expect(names('zzz')).toEqual([]);
  });

  it('leaves out a name that is already exactly what is in the box', () => {
    expect(names('Noodle Bar')).toEqual([]);
    expect(names('  noodle bar ')).toEqual([]);
  });

  it('keeps expense places and income sources apart, and ignores transfers and empty names', () => {
    expect(names('', 'income')).toEqual(['Acme Pay']);
    expect(pastPayees(l, 'transfer', '')).toEqual([]);
    expect(names()).not.toContain('');
  });

  it('stops at the limit', () => {
    expect(pastPayees(l, 'expense', '', 2).map((p) => p.name)).toEqual(['kopi place', 'Cinema One']);
  });
});
