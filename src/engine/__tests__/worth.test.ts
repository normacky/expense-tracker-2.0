/**
 * Net worth, today and on past days. Every number here is worked out from
 * the facts. Nothing is stored except the values you type for investments.
 */
import { booksGapCents, moneySummary } from '../budget';
import { checkCloseAccount, checkRemoveValuation, checkValuation } from '../rules';
import type { Account, Valuation } from '../types';
import { accountWorthOn, firstDay, putInOn, valuationOn, worthByDay, worthByMonth, worthOn } from '../worth';
import { account, assign, bucket, expense, income, ledger, person, splitExpense, transfer } from './helpers';

const on = (a: Account, date: string, valueCents: number): Valuation => ({
  id: `${a.id}-${date}`, accountId: a.id, date, valueCents, createdAt: `${date}T12:00:00.000Z`,
});
/** An account that starts on a given day. The helper's accounts start on 1 Jan 2026. */
const from = (a: Account, openingDate: string): Account => ({ ...a, openingDate });

describe('what an investment account is worth', () => {
  const bank = account('bank', 500000);
  const broker = account('investment', 2000000);
  const investing = bucket('Investing');

  it('with no value typed, it is what you put in: the start plus money moved in', () => {
    const l = ledger({ accounts: [bank, broker], txns: [transfer(bank, broker, '2026-01-15', 100000, investing)] });
    expect(accountWorthOn(l, broker)).toBe(2100000);
    expect(accountWorthOn(l, broker, '2026-01-14')).toBe(2000000);
  });

  it('a typed value replaces the sum of what you put in', () => {
    const l = ledger({
      accounts: [bank, broker],
      txns: [transfer(bank, broker, '2026-01-15', 100000, investing)],
      valuations: [on(broker, '2026-01-20', 2250000)],
    });
    expect(accountWorthOn(l, broker)).toBe(2250000);
    // What you put in has not changed. The S$1,500 difference is the market's doing.
    expect(putInOn(l, broker)).toBe(2100000);
  });

  it('money moved in AFTER the value is added on top, until the next value', () => {
    const l = ledger({
      accounts: [bank, broker],
      valuations: [on(broker, '2026-01-20', 2250000)],
      txns: [transfer(bank, broker, '2026-02-15', 100000, investing), transfer(broker, bank, '2026-03-01', 30000)],
    });
    expect(accountWorthOn(l, broker, '2026-02-14')).toBe(2250000);
    expect(accountWorthOn(l, broker, '2026-02-15')).toBe(2350000);
    expect(accountWorthOn(l, broker, '2026-03-01')).toBe(2320000);
  });

  it('money moved on the SAME day as the value is taken to be inside it', () => {
    const l = ledger({
      accounts: [bank, broker],
      valuations: [on(broker, '2026-01-20', 2250000)],
      txns: [transfer(bank, broker, '2026-01-20', 100000, investing)],
    });
    expect(accountWorthOn(l, broker, '2026-01-20')).toBe(2250000);
  });

  it('on a past day, only values typed up to that day count', () => {
    const l = ledger({
      accounts: [bank, broker],
      valuations: [on(broker, '2026-01-10', 2050000), on(broker, '2026-01-20', 1900000), on(broker, '2026-02-05', 2300000)],
    });
    expect(accountWorthOn(l, broker, '2026-01-09')).toBe(2000000);
    expect(accountWorthOn(l, broker, '2026-01-10')).toBe(2050000);
    expect(accountWorthOn(l, broker, '2026-01-19')).toBe(2050000);
    expect(accountWorthOn(l, broker, '2026-01-31')).toBe(1900000);
    expect(accountWorthOn(l, broker)).toBe(2300000);
    expect(valuationOn(l, broker.id, '2026-01-31')?.date).toBe('2026-01-20');
    expect(valuationOn(l, broker.id, '2026-01-05')).toBeNull();
  });

  it('is nothing before the day the account was added', () => {
    const later = from(broker, '2026-03-01');
    const l = ledger({ accounts: [bank, later] });
    expect(accountWorthOn(l, later, '2026-02-28')).toBe(0);
    expect(accountWorthOn(l, later, '2026-03-01')).toBe(2000000);
  });

  it('a value can be nothing at all: the account was sold out', () => {
    const l = ledger({
      accounts: [bank, broker],
      txns: [transfer(broker, bank, '2026-02-01', 2150000)],
      valuations: [on(broker, '2026-02-01', 0)],
    });
    expect(accountWorthOn(l, broker)).toBe(0);
    // Sold for S$1,500 more than was put in, so "put in" has gone below zero.
    expect(putInOn(l, broker)).toBe(-150000);
  });
});

describe('net worth', () => {
  const bank = account('bank', 500000);
  const card = account('card', -20000);
  const broker = account('investment', 2000000);
  const sam = person('Sam');
  const jo = person('Jo');
  const food = bucket('Food');

  it('is everyday money, minus what you owe, plus what you are owed, plus investments', () => {
    const l = ledger({
      accounts: [bank, card, broker, sam, jo],
      buckets: [food],
      txns: [
        splitExpense(bank, food, '2026-01-10', 9000, [[sam, 4000]]), // Sam owes you S$40
        transfer(jo, bank, '2026-01-11', 1000), // Jo lent you S$10
      ],
      valuations: [on(broker, '2026-01-12', 2100000)],
    });
    expect(worthOn(l)).toEqual({
      everydayCents: 500000 - 20000 - 9000 + 1000,
      owedToYouCents: 4000,
      youOweCents: 1000,
      investedCents: 2100000,
      netWorthCents: 472000 + 4000 - 1000 + 2100000,
    });
  });

  it('agrees with the budget’s own numbers for everyday money and people', () => {
    const l = ledger({
      accounts: [bank, card, broker, sam],
      buckets: [food],
      txns: [splitExpense(card, food, '2026-01-10', 9000, [[sam, 4000]]), income(bank, '2026-01-25', 300000)],
    });
    const money = moneySummary(l);
    const worth = worthOn(l);
    expect(worth.everydayCents).toBe(money.everydayCents);
    expect(worth.owedToYouCents).toBe(money.owedToYouCents);
    expect(worth.youOweCents).toBe(money.youOweCents);
  });

  it('spending moves it down, a payback between you and a friend does not move it', () => {
    const before = ledger({ accounts: [bank, sam], buckets: [food] });
    const spent = ledger({ ...before, txns: [splitExpense(bank, food, '2026-01-10', 9000, [[sam, 4000]])] });
    // S$90 left the bank. S$40 of it is owed back. Net worth fell by your own S$50.
    expect(worthOn(spent).netWorthCents - worthOn(before).netWorthCents).toBe(-5000);
    const paidBack = ledger({ ...spent, txns: [...spent.txns, transfer(sam, bank, '2026-01-12', 4000)] });
    expect(worthOn(paidBack).netWorthCents).toBe(worthOn(spent).netWorthCents);
  });

  it('moving money into an investment does not move it, until the value changes', () => {
    const l = ledger({ accounts: [bank, broker], txns: [transfer(bank, broker, '2026-01-15', 100000, bucket('Investing'))] });
    expect(worthOn(l, '2026-01-14').netWorthCents).toBe(2500000);
    expect(worthOn(l, '2026-01-15').netWorthCents).toBe(2500000);
    const repriced = ledger({ ...l, valuations: [on(broker, '2026-01-16', 2180000)] });
    expect(worthOn(repriced, '2026-01-16').netWorthCents).toBe(2500000 + 80000);
  });

  it('on a past day, uses only what had happened by then', () => {
    const l = ledger({
      accounts: [bank, broker],
      buckets: [food],
      txns: [expense(bank, food, '2026-01-10', 5000), expense(bank, food, '2026-01-20', 7000)],
      valuations: [on(broker, '2026-01-15', 2050000)],
    });
    expect(worthOn(l, '2026-01-09').netWorthCents).toBe(2500000);
    expect(worthOn(l, '2026-01-10').netWorthCents).toBe(2495000);
    expect(worthOn(l, '2026-01-15').netWorthCents).toBe(2545000);
    expect(worthOn(l, '2026-01-20').netWorthCents).toBe(2538000);
  });

  it('an account added later does not count before its first day', () => {
    const second = from(account('bank', 100000), '2026-02-01');
    const l = ledger({ accounts: [bank, second] });
    expect(worthOn(l, '2026-01-31').netWorthCents).toBe(500000);
    expect(worthOn(l, '2026-02-01').netWorthCents).toBe(600000);
  });

  it('typing a value never touches the budget or the books check', () => {
    const base = ledger({
      accounts: [bank, broker], buckets: [food], assignments: [assign(food, '2026-01', 30000)],
      txns: [expense(bank, food, '2026-01-10', 5000)],
    });
    const valued = ledger({ ...base, valuations: [on(broker, '2026-01-12', 9900000)] });
    expect(moneySummary(valued)).toEqual(moneySummary(base));
    expect(booksGapCents(valued)).toBe(0);
  });
});

describe('net worth day by day', () => {
  const bank = account('bank', 500000);
  const broker = account('investment', 2000000);
  const food = bucket('Food');
  const l = ledger({
    accounts: [bank, broker],
    buckets: [food],
    txns: [expense(bank, food, '2026-01-03', 5000), income(bank, '2026-01-05', 20000)],
    valuations: [on(broker, '2026-01-04', 2030000)],
  });

  it('gives one point a day, oldest first, ending today, each with its change', () => {
    const days = worthByDay(l, '2026-01-06', 4);
    expect(days.map((d) => [d.date, d.netWorthCents, d.changeCents])).toEqual([
      ['2026-01-03', 2495000, -5000],
      ['2026-01-04', 2525000, 30000],
      ['2026-01-05', 2545000, 20000],
      ['2026-01-06', 2545000, 0],
    ]);
  });

  it('never goes back past the first day the app knows, and that day has no change', () => {
    // As the app stood on the 3rd: only the expense had been entered.
    const early = ledger({ accounts: [bank, broker], buckets: [food], txns: [l.txns[0]] });
    const days = worthByDay(early, '2026-01-03', 30);
    expect(days.map((d) => [d.date, d.changeCents])).toEqual([
      ['2026-01-01', null], ['2026-01-02', 0], ['2026-01-03', -5000],
    ]);
    expect(firstDay(l)).toBe('2026-01-01');
  });

  it('the changes add up to the difference between the first and last day', () => {
    const days = worthByDay(l, '2026-01-20', 15);
    const total = days.reduce((sum, d) => sum + (d.changeCents ?? 0), 0);
    expect(total).toBe(days[days.length - 1].netWorthCents - worthOn(l, '2026-01-05').netWorthCents);
  });

  it('fixing an old entry changes every day after it, because nothing is stored', () => {
    const fixed = ledger({ ...l, txns: [expense(bank, food, '2026-01-03', 9000), l.txns[1]] });
    const before = worthByDay(l, '2026-01-06', 4).map((d) => d.netWorthCents);
    const after = worthByDay(fixed, '2026-01-06', 4).map((d) => d.netWorthCents);
    expect(after).toEqual(before.map((cents) => cents - 4000));
  });

  it('today counts an entry dated after today, like every balance in the app, then the entry moves to its own day', () => {
    const planned = ledger({ ...l, txns: [...l.txns, expense(bank, food, '2026-01-08', 6000)] });
    // On the 6th, the bill dated the 8th is already in today's number, as it is on the Accounts screen.
    const onThe6th = worthByDay(planned, '2026-01-06', 2);
    expect(onThe6th.map((d) => [d.date, d.netWorthCents])).toEqual([['2026-01-05', 2545000], ['2026-01-06', 2539000]]);
    expect(onThe6th[1].netWorthCents).toBe(worthOn(planned).netWorthCents);
    // On the 9th, the same bill sits on the 8th. Nothing was stored, so nothing needed fixing.
    const onThe9th = worthByDay(planned, '2026-01-09', 4);
    expect(onThe9th.map((d) => [d.date, d.changeCents])).toEqual([
      ['2026-01-06', 0], ['2026-01-07', 0], ['2026-01-08', -6000], ['2026-01-09', 0],
    ]);
    expect(worthByMonth(planned, '2026-01-06', 12)[0].netWorthCents).toBe(2539000);
  });

  it('is empty with no accounts', () => {
    expect(worthByDay(ledger({}), '2026-01-06', 30)).toEqual([]);
    expect(worthByMonth(ledger({ accounts: [person('Sam')] }), '2026-01-06', 12)).toEqual([]);
  });
});

describe('net worth month by month', () => {
  const bank = account('bank', 500000);
  const broker = account('investment', 2000000);
  const food = bucket('Food');
  const l = ledger({
    accounts: [bank, broker],
    buckets: [food],
    txns: [
      expense(bank, food, '2026-01-20', 10000),
      income(bank, '2026-02-25', 300000),
      expense(bank, food, '2026-03-02', 4000),
    ],
    valuations: [on(broker, '2026-01-31', 2100000), on(broker, '2026-02-28', 1950000)],
  });

  it('gives each month’s last day, then this month so far, each with its change', () => {
    const months = worthByMonth(l, '2026-03-10', 12);
    expect(months.map((m) => [m.date, m.netWorthCents, m.changeCents])).toEqual([
      ['2026-01-31', 490000 + 2100000, null],
      ['2026-02-28', 790000 + 1950000, 150000],
      ['2026-03-10', 786000 + 1950000, -4000],
    ]);
  });

  it('knows a leap year’s February', () => {
    const leap = ledger({ accounts: [from(bank, '2028-01-15')] });
    expect(worthByMonth(leap, '2028-03-05', 12).map((m) => m.date)).toEqual(['2028-01-31', '2028-02-29', '2028-03-05']);
  });

  it('keeps to the number of months asked for, and the first one still gets its change', () => {
    const months = worthByMonth(l, '2026-03-10', 2);
    expect(months.map((m) => [m.date, m.changeCents])).toEqual([['2026-02-28', 150000], ['2026-03-10', -4000]]);
  });

  it('in the first month there is one point and no change yet', () => {
    expect(worthByMonth(l, '2026-01-25', 12).map((m) => [m.date, m.changeCents])).toEqual([['2026-01-25', null]]);
  });
});

describe('checkValuation: a typed value is checked before it is saved', () => {
  const bank = account('bank', 500000);
  const broker = from(account('investment', 2000000), '2026-01-10');
  const l = ledger({ accounts: [bank, broker, person('Sam')] });
  const today = '2026-02-01';
  const value = (over: Partial<Valuation> = {}): Valuation => ({ ...on(broker, '2026-01-20', 2100000), ...over });

  it('accepts a value for an investment account, dated from its first day to today', () => {
    expect(checkValuation(value(), l, today)).toBeNull();
    expect(checkValuation(value({ date: '2026-01-10' }), l, today)).toBeNull();
    expect(checkValuation(value({ date: today }), l, today)).toBeNull();
    expect(checkValuation(value({ valueCents: 0 }), l, today)).toBeNull();
  });

  it('refuses a day before the account started, and a day in the future', () => {
    expect(checkValuation(value({ date: '2026-01-09' }), l, today)).toMatch(/starts on 10 Jan 2026/);
    expect(checkValuation(value({ date: '2026-02-02' }), l, today)).toMatch(/future/);
    expect(checkValuation(value({ date: '2026-02-30' }), l, today)).toMatch(/Choose the day/);
  });

  it('refuses an everyday account, a person and an account that is not there', () => {
    expect(checkValuation(value({ accountId: bank.id }), l, today)).toMatch(/Only an investment account/);
    expect(checkValuation(value({ accountId: l.accounts[2].id }), l, today)).toMatch(/Only an investment account/);
    expect(checkValuation(value({ accountId: 'nobody' }), l, today)).toMatch(/closed or no longer exists/);
    const closed = ledger({ accounts: [{ ...broker, archived: true }] });
    expect(checkValuation(value(), closed, today)).toMatch(/closed or no longer exists/);
  });

  it('refuses a value below zero, a half cent and an absurd amount', () => {
    expect(checkValuation(value({ valueCents: -1 }), l, today)).toMatch(/Enter what it is worth/);
    expect(checkValuation(value({ valueCents: 10.5 }), l, today)).toMatch(/Enter what it is worth/);
    expect(checkValuation(value({ valueCents: 100_000_000_000 }), l, today)).toMatch(/too large/);
  });
});

describe('checkRemoveValuation', () => {
  const broker = account('investment', 2000000);
  const value = on(broker, '2026-01-20', 0);

  it('lets a value go from an open account, and does not mind one that is already gone', () => {
    const l = ledger({ accounts: [broker], valuations: [value] });
    expect(checkRemoveValuation(l, value.id)).toBeNull();
    expect(checkRemoveValuation(l, 'nothing')).toBeNull();
  });

  it('refuses on a closed account, which must stay worth nothing', () => {
    const l = ledger({ accounts: [{ ...broker, archived: true }], valuations: [value] });
    expect(checkRemoveValuation(l, value.id)).toMatch(/closed/);
  });
});

describe('closing an investment account', () => {
  const bank = account('bank', 500000);
  const broker = account('investment', 2000000);

  it('is refused while it is still worth something', () => {
    const l = ledger({ accounts: [bank, broker], txns: [transfer(broker, bank, '2026-02-01', 500000)] });
    expect(checkCloseAccount(l, broker.id)).toMatch(/still worth something/);
  });

  it('is allowed once it is worth nothing, even if you took out more than you put in', () => {
    const l = ledger({
      accounts: [bank, broker],
      txns: [transfer(broker, bank, '2026-02-01', 2150000)],
      valuations: [on(broker, '2026-02-01', 0)],
    });
    expect(checkCloseAccount(l, broker.id)).toBeNull();
  });

  it('an account with a typed value and no entries is closed, not deleted: the value is history', () => {
    const l = ledger({ accounts: [broker], valuations: [on(broker, '2026-01-05', 2100000)] });
    expect(checkCloseAccount(l, broker.id)).toMatch(/still worth something/);
  });
});
