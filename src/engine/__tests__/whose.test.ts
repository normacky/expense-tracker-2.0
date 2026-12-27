import { activityRows } from '../activity';
import { spendingByWhose, whoseLabel, whoseOf } from '../whose';
import { account, bucket, expense, income, ledger, person, splitExpense, transfer } from './helpers';

const mine = account('bank', 100000, { name: 'My bank' });
const joint = account('bank', 100000, { name: 'Joint', joint: true });
const broker = account('investment', 0, { name: 'Broker' });
const food = bucket('Food');
const investing = bucket('Investing');
const sam = person('Sam');

describe('whoseOf (the label an entry counts under)', () => {
  it('goes by the account when nothing was chosen: joint is ours, anything else is mine', () => {
    expect(whoseOf(expense(mine, food, '2026-01-05', 500), [mine, joint])).toBe('mine');
    expect(whoseOf(expense(joint, food, '2026-01-05', 500), [mine, joint])).toBe('ours');
  });

  it('uses the chosen label over the account', () => {
    expect(whoseOf({ ...expense(joint, food, '2026-01-05', 500), whose: 'mine' }, [mine, joint])).toBe('mine');
    expect(whoseOf({ ...expense(mine, food, '2026-01-05', 500), whose: 'ours' }, [mine, joint])).toBe('ours');
  });

  it('has a word for each label', () => {
    expect([whoseLabel('mine'), whoseLabel('ours')]).toEqual(['Mine', 'Ours']);
  });
});

describe('spendingByWhose (the month’s spending under each label)', () => {
  const l = ledger({
    accounts: [mine, joint, broker, sam],
    buckets: [food, investing],
    txns: [
      expense(mine, food, '2026-01-05', 1000),
      expense(joint, food, '2026-01-06', 2000),
      { ...expense(mine, food, '2026-01-07', 400), whose: 'ours' },
      // All for someone else ("They owe all"): none of it is your own spending.
      splitExpense(mine, food, '2026-01-07', 3200, [[sam, 3200]]),
      // A split: only your own S$30 share counts.
      splitExpense(mine, food, '2026-01-08', 9000, [[sam, 6000]]),
      // Money moved into investments counts too. It is spent from a bucket.
      transfer(mine, broker, '2026-01-09', 5000, investing),
      // None of these spend from a bucket, so none of them count.
      income(mine, '2026-01-10', 99999),
      transfer(sam, mine, '2026-01-11', 6000),
      // Another month.
      expense(mine, food, '2026-02-01', 700),
    ],
  });

  it('adds up your own spending under each label', () => {
    expect(spendingByWhose(l, '2026-01')).toEqual({ mine: 1000 + 3000 + 5000, ours: 2000 + 400 });
    expect(spendingByWhose(l, '2026-02')).toEqual({ mine: 700, ours: 0 });
    expect(spendingByWhose(l, '2026-03')).toEqual({ mine: 0, ours: 0 });
  });
});

describe('labels and splits in the Activity list', () => {
  const l = ledger({
    accounts: [mine, joint, sam],
    buckets: [food],
    txns: [
      { ...expense(mine, food, '2026-01-05', 1000, 'Kopi'), createdAt: '2026-01-05T01:00:00.000Z' },
      { ...expense(joint, food, '2026-01-06', 2000, 'Market'), createdAt: '2026-01-06T01:00:00.000Z' },
      { ...splitExpense(mine, food, '2026-01-08', 9000, [[sam, 6000]]), payee: 'Dinner' },
      { ...expense(sam, food, '2026-01-09', 1500, 'Lunch') },
      transfer(sam, mine, '2026-01-11', 6000),
      transfer(mine, sam, '2026-01-12', 1500),
      income(mine, '2026-01-13', 5000, 'Salary'),
    ],
  });
  const byTitle = (title: string) => activityRows(l).find((row) => row.title === title)!;

  it('shows your share on a split bill', () => {
    expect(byTitle('Dinner').detail).toBe('Food · your share S$30.00 · My bank');
    expect(byTitle('Dinner').signedCents).toBe(-9000);
  });

  it('says so when the others owe the whole bill, and gives it no label', () => {
    const medicine = { ...splitExpense(mine, food, '2026-01-14', 3200, [[sam, 3200]]), payee: 'Pharmacy' };
    const row = activityRows(ledger({ accounts: [mine, sam], buckets: [food], txns: [medicine] }))[0];
    expect(row.detail).toBe('Food · Sam owes all · My bank');
    expect(row.whose).toBeNull();
  });

  it('says when a friend paid', () => {
    expect(byTitle('Lunch').detail).toBe('Food · Sam paid');
  });

  it('names paybacks in plain words', () => {
    expect(byTitle('Sam paid you back').detail).toBe('Sam → My bank');
    expect(byTitle('You paid Sam').detail).toBe('My bank → Sam');
  });

  it('filters by label', () => {
    expect(activityRows(l, '', 'ours').map((row) => row.title)).toEqual(['Market']);
    expect(activityRows(l, '', 'mine').map((row) => row.title).sort()).toEqual(['Dinner', 'Kopi', 'Lunch']);
  });

  it('gives income and paybacks no label', () => {
    expect(byTitle('Salary').whose).toBeNull();
    expect(byTitle('Sam paid you back').whose).toBeNull();
  });

  it('search finds a split by the person’s name, the word "split", or the label', () => {
    expect(activityRows(l, 'sam dinner').map((row) => row.title)).toEqual(['Dinner']);
    expect(activityRows(l, 'split').map((row) => row.title)).toEqual(['Dinner']);
    expect(activityRows(l, 'ours').map((row) => row.title)).toEqual(['Market']);
  });
});
