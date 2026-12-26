import { activityRows, groupByDay } from '../activity';
import { account, bucket, expense, income, ledger, transfer } from './helpers';

const bank = account('bank', 0, { name: 'Main Bank' });
const broker = account('investment', 0, { name: 'Broker' });
const food = bucket('Food', { emoji: '🍜' });
const investing = bucket('Investing', { emoji: '📈' });
const l = ledger({
  accounts: [bank, broker],
  buckets: [food, investing],
  txns: [
    expense(bank, food, '2026-12-24', 480, 'Ya Kun'),
    income(bank, '2026-12-25', 500000, 'Salary'),
    transfer(bank, broker, '2026-12-26', 100000, investing),
    expense(bank, food, '2026-12-26', 1250, ''),
  ],
});

describe('activityRows', () => {
  it('lists newest first', () => {
    const dates = activityRows(l).map((r) => r.txn.date);
    expect(dates).toEqual(['2026-12-26', '2026-12-26', '2026-12-25', '2026-12-24']);
  });

  it('describes each kind of entry', () => {
    const rows = activityRows(l);
    const coffee = rows.find((r) => r.txn.payee === 'Ya Kun')!;
    expect(coffee).toMatchObject({ title: 'Ya Kun', detail: 'Food · Main Bank', emoji: '🍜', signedCents: -480 });

    const salary = rows.find((r) => r.txn.type === 'income')!;
    expect(salary).toMatchObject({ title: 'Salary', detail: 'Main Bank', signedCents: 500000 });

    const invest = rows.find((r) => r.txn.type === 'transfer')!;
    expect(invest).toMatchObject({ title: 'Transfer', detail: 'Main Bank → Broker · Investing', signedCents: 0 });

    const unnamed = rows.find((r) => r.txn.type === 'expense' && r.txn.payee === '')!;
    expect(unnamed.title).toBe('Food'); // falls back to the bucket's name
  });

  it('searches every account, investment accounts included', () => {
    expect(activityRows(l, 'broker')).toHaveLength(1);
    expect(activityRows(l, 'ya kun')).toHaveLength(1);
    expect(activityRows(l, 'food')).toHaveLength(2);
    expect(activityRows(l, 'main food')).toHaveLength(2); // every word must match
    expect(activityRows(l, '12.50')).toHaveLength(1);
    expect(activityRows(l, 'nothing like this')).toHaveLength(0);
  });
});

describe('groupByDay', () => {
  it('makes one group per day, in order', () => {
    const groups = groupByDay(activityRows(l));
    expect(groups.map((g) => [g.date, g.rows.length])).toEqual([
      ['2026-12-26', 2],
      ['2026-12-25', 1],
      ['2026-12-24', 1],
    ]);
  });
});
