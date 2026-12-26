import { accountBalances, accountBalanceOn, booksGapCents, computeBudget, moneySummary, accountHasHistory } from '../budget';
import { checkCloseAccount, checkPersonName, checkTxn, tidyTxn } from '../rules';
import { splitBill } from '../split';
import type { Txn } from '../types';
import { account, assign, bucket, expense, income, ledger, person, splitExpense, transfer } from './helpers';

describe('splitBill (who owes what)', () => {
  it('splits evenly between you and the others, and you keep the odd cents', () => {
    const result = splitBill(10000, [
      { personId: 'sam', customCents: null },
      { personId: 'jo', customCents: null },
    ]);
    expect(result).toEqual({
      shares: [{ personId: 'sam', cents: 3333 }, { personId: 'jo', cents: 3333 }],
      mineCents: 3334,
    });
  });

  it('keeps a typed amount and splits the rest evenly', () => {
    const result = splitBill(12000, [
      { personId: 'sam', customCents: 2000 },
      { personId: 'jo', customCents: null },
    ]);
    // S$100 is left for you and Jo.
    expect(result).toEqual({
      shares: [{ personId: 'sam', cents: 2000 }, { personId: 'jo', cents: 5000 }],
      mineCents: 5000,
    });
  });

  it('always adds up to the bill exactly', () => {
    for (const total of [1, 2, 3, 99, 100, 101, 12345, 99999]) {
      const result = splitBill(total, [
        { personId: 'a', customCents: null },
        { personId: 'b', customCents: null },
        { personId: 'c', customCents: null },
      ])!;
      const owed = result.shares.reduce((sum, s) => sum + s.cents, 0);
      expect(owed + result.mineCents).toBe(total);
      expect(result.mineCents).toBeGreaterThanOrEqual(0);
    }
  });

  it('leaves out a person who owes nothing', () => {
    expect(splitBill(1, [{ personId: 'sam', customCents: null }])).toEqual({ shares: [], mineCents: 1 });
    expect(splitBill(5000, [{ personId: 'sam', customCents: 0 }])).toEqual({ shares: [], mineCents: 5000 });
  });

  it('refuses typed amounts that come to more than the bill', () => {
    expect(splitBill(5000, [{ personId: 'sam', customCents: 5001 }])).toBeNull();
  });

  it('lets the others owe the whole bill', () => {
    expect(splitBill(5000, [{ personId: 'sam', customCents: 5000 }])).toEqual({
      shares: [{ personId: 'sam', cents: 5000 }],
      mineCents: 0,
    });
  });
});

describe('a split bill in the plan (rule 7)', () => {
  const bank = account('bank', 100000);
  const food = bucket('Food');
  const sam = person('Sam');
  const jo = person('Jo');
  const base = { accounts: [bank, sam, jo], buckets: [food], assignments: [assign(food, '2026-01', 30000)] };

  it('takes only your own share from the bucket', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 12000, [[sam, 4000], [jo, 4000]]);
    const l = ledger({ ...base, txns: [dinner] });
    const row = computeBudget(l, '2026-01').buckets[0];
    expect(row.spentCents).toBe(4000);
    expect(row.availableCents).toBe(26000);
  });

  it('takes the whole bill from the account and puts each share on that person’s tab', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 12000, [[sam, 4000], [jo, 4000]]);
    const balances = accountBalances(ledger({ ...base, txns: [dinner] }));
    expect(balances.get(bank.id)).toBe(88000);
    expect(balances.get(sam.id)).toBe(4000);
    expect(balances.get(jo.id)).toBe(4000);
  });

  it('takes what the others owe out of Left to assign, and puts it back as each one pays (rule 8)', () => {
    // The example the owner was asked about: you pay S$90 for three people.
    const left = (txns: Txn[]) => computeBudget(ledger({ ...base, txns }), '2026-01').leftToAssignCents;
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    const samPays = transfer(sam, bank, '2026-01-12', 3000);
    const joPays = transfer(jo, bank, '2026-01-14', 3000);

    expect(left([])).toBe(70000);
    // S$60 is out with Sam and Jo, so it is not money you can plan with.
    expect(left([dinner])).toBe(64000);
    expect(left([dinner, samPays])).toBe(67000);
    expect(left([dinner, samPays, joPays])).toBe(70000);

    // Your own S$30 share is the only part that is spent, all the way through.
    const paidBack = ledger({ ...base, txns: [dinner, samPays, joPays] });
    expect(computeBudget(paidBack, '2026-01').buckets[0].spentCents).toBe(3000);
    expect(accountBalances(paidBack).get(bank.id)).toBe(97000);
    expect(accountBalances(paidBack).get(sam.id)).toBe(0);
    for (const txns of [[dinner], [dinner, samPays], [dinner, samPays, joPays]]) {
      expect(booksGapCents(ledger({ ...base, txns }))).toBe(0);
    }
  });

  it('says how much is owed to you in the month, so the Plan screen can show it', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    const l = ledger({ ...base, txns: [dinner, transfer(sam, bank, '2026-02-02', 3000)] });
    expect(computeBudget(l, '2025-12').owedToYouCents).toBe(0);
    expect(computeBudget(l, '2026-01').owedToYouCents).toBe(6000);
    expect(computeBudget(l, '2026-02').owedToYouCents).toBe(3000);
  });

  it('follows the months: owed in January, paid in February', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    const bothPay = [transfer(sam, bank, '2026-02-02', 3000), transfer(jo, bank, '2026-02-03', 3000)];
    const l = ledger({ ...base, txns: [dinner, ...bothPay] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(64000);
    expect(computeBudget(l, '2026-02').leftToAssignCents).toBe(70000);
  });

  it('does not show money as free in an earlier month when it is lent out in a later one', () => {
    // Rule 2 again: looking back at January, the S$60 that goes out in February is not free.
    const dinner = splitExpense(bank, food, '2026-02-10', 9000, [[sam, 3000], [jo, 3000]]);
    const january = computeBudget(ledger({ ...base, txns: [dinner] }), '2026-01');
    expect(january.leftToAssignCents).toBe(64000);
    expect(january.owedToYouCents).toBe(0);
  });

  it('takes money you lend someone out of Left to assign too', () => {
    const left = (txns: Txn[]) => computeBudget(ledger({ ...base, txns }), '2026-01').leftToAssignCents;
    const lend = transfer(bank, sam, '2026-01-05', 5000);
    expect(left([lend])).toBe(65000);
    expect(left([lend, transfer(sam, bank, '2026-01-20', 5000)])).toBe(70000);
  });

  it('leaves money YOU owe a person working like a card, as before', () => {
    const left = (txns: Txn[]) => computeBudget(ledger({ ...base, txns }), '2026-01').leftToAssignCents;
    const lunch = expense(sam, food, '2026-01-15', 1500); // Sam paid for your lunch
    const payBack = transfer(bank, sam, '2026-01-16', 1500);
    expect(left([lunch])).toBe(70000);
    expect(left([lunch, payBack])).toBe(70000);
    expect(booksGapCents(ledger({ ...base, txns: [lunch] }))).toBe(0);
    expect(booksGapCents(ledger({ ...base, txns: [lunch, payBack] }))).toBe(0);
  });

  it('looks at each person alone: what Sam owes you is not set against what you owe Jo', () => {
    const txns = [
      splitExpense(bank, food, '2026-01-10', 8000, [[sam, 4000]]), // Sam owes you S$40
      expense(jo, food, '2026-01-11', 1000), // you owe Jo S$10
    ];
    const plan = computeBudget(ledger({ ...base, txns }), '2026-01');
    expect(plan.owedToYouCents).toBe(4000);
    expect(plan.leftToAssignCents).toBe(66000);
    expect(booksGapCents(ledger({ ...base, txns }))).toBe(0);
  });

  it('when a tab drops below zero, only the part above zero was ever kept out', () => {
    const left = (txns: Txn[]) => computeBudget(ledger({ ...base, txns }), '2026-01').leftToAssignCents;
    const dinner = splitExpense(bank, food, '2026-01-10', 8000, [[sam, 4000]]); // Sam owes you S$40
    const lunch = expense(sam, food, '2026-01-12', 5000); // then Sam pays S$50 for you: you owe Sam S$10
    expect(left([dinner])).toBe(66000);
    expect(left([dinner, lunch])).toBe(70000);
    const l = ledger({ ...base, txns: [dinner, lunch] });
    expect(accountBalances(l).get(sam.id)).toBe(-1000);
    expect(moneySummary(l)).toMatchObject({ owedToYouCents: 0, youOweCents: 1000 });
    expect(booksGapCents(l)).toBe(0);
  });

  it('can push Left to assign below zero when every dollar already has a job', () => {
    // All S$1,000 is set aside. Paying S$60 for friends means S$60 of the plan is not in the bank.
    const full = { ...base, assignments: [assign(food, '2026-01', 100000)] };
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    expect(computeBudget(ledger({ ...full, txns: [dinner] }), '2026-01').leftToAssignCents).toBe(-6000);
    expect(booksGapCents(ledger({ ...full, txns: [dinner] }))).toBe(0);
  });

  it('counts a friend paying for you as your spending, and as money you owe them', () => {
    const lunch = expense(sam, food, '2026-01-15', 1500);
    const l = ledger({ ...base, txns: [lunch] });
    expect(computeBudget(l, '2026-01').buckets[0].spentCents).toBe(1500);
    expect(accountBalances(l).get(sam.id)).toBe(-1500);
    expect(accountBalances(l).get(bank.id)).toBe(100000);
    // Paying Sam back moves money only. The plan does not change again.
    const settled = ledger({ ...base, txns: [lunch, transfer(bank, sam, '2026-01-16', 1500)] });
    expect(computeBudget(settled, '2026-01').buckets[0].spentCents).toBe(1500);
    expect(accountBalances(settled).get(sam.id)).toBe(0);
    expect(accountBalances(settled).get(bank.id)).toBe(98500);
  });

  it('sums up what you are owed and what you owe: both in net worth, only what you owe in the budget', () => {
    const l = ledger({
      ...base,
      txns: [
        splitExpense(bank, food, '2026-01-10', 12000, [[sam, 4000]]),
        expense(jo, food, '2026-01-11', 1000),
      ],
    });
    const summary = moneySummary(l);
    expect(summary.everydayCents).toBe(88000);
    expect(summary.owedToYouCents).toBe(4000);
    expect(summary.youOweCents).toBe(1000);
    // In the budget: S$880 in the bank, less the S$10 you owe Jo.
    expect(summary.inBudgetCents).toBe(87000);
    // Net worth also counts the S$40 Sam owes you.
    expect(summary.netWorthCents).toBe(91000);
  });

  it('keeps the books balanced through splits, paybacks and friends paying', () => {
    const l = ledger({
      ...base,
      txns: [
        income(bank, '2026-01-02', 50000),
        splitExpense(bank, food, '2026-01-10', 12000, [[sam, 4000], [jo, 4000]]),
        transfer(sam, bank, '2026-01-12', 2500),
        expense(jo, food, '2026-01-13', 1800),
        transfer(bank, jo, '2026-02-01', 500),
        splitExpense(bank, food, '2026-02-03', 999, [[sam, 333]]),
      ],
    });
    expect(booksGapCents(l)).toBe(0);
  });

  it('a split where the others owe the whole bill spends nothing from the bucket', () => {
    const l = ledger({ ...base, txns: [splitExpense(bank, food, '2026-01-10', 5000, [[sam, 5000]])] });
    expect(computeBudget(l, '2026-01').buckets[0].spentCents).toBe(0);
    expect(accountBalances(l).get(sam.id)).toBe(5000);
    expect(booksGapCents(l)).toBe(0);
  });

  it('accountBalanceOn gives the balance at the end of a day', () => {
    const l = ledger({
      ...base,
      txns: [expense(bank, food, '2026-01-10', 1000), expense(bank, food, '2026-01-20', 2000)],
    });
    expect(accountBalanceOn(l, bank.id, '2026-01-09')).toBe(100000);
    expect(accountBalanceOn(l, bank.id, '2026-01-10')).toBe(99000);
    expect(accountBalanceOn(l, bank.id, '2026-01-31')).toBe(97000);
  });
});

describe('checks on splits and people', () => {
  const bank = account('bank', 100000);
  const food = bucket('Food');
  const sam = person('Sam');
  const jo = person('Jo');
  const l = ledger({ accounts: [bank, sam, jo], buckets: [food] });

  it('accepts a normal split', () => {
    expect(checkTxn(splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]), l)).toBeNull();
  });

  it('accepts a split dated long ago: a person’s tab has no start day', () => {
    const oldBank = account('bank', 0, { openingDate: '2020-01-01' });
    const l2 = ledger({ accounts: [oldBank, sam], buckets: [food] });
    expect(checkTxn(splitExpense(oldBank, food, '2021-03-04', 9000, [[sam, 3000]]), l2)).toBeNull();
  });

  it('refuses shares that add up to more than the bill', () => {
    expect(checkTxn(splitExpense(bank, food, '2026-01-10', 5000, [[sam, 3000], [jo, 3000]]), l)).toMatch(/more than the bill/);
  });

  it('refuses a share that is not above zero, or the same person twice', () => {
    expect(checkTxn(splitExpense(bank, food, '2026-01-10', 5000, [[sam, -100]]), l)).toMatch(/above zero/);
    expect(checkTxn(splitExpense(bank, food, '2026-01-10', 5000, [[sam, 100], [sam, 100]]), l)).toMatch(/only be in a split once/);
  });

  it('refuses a share for someone who is not a person', () => {
    const cash = account('cash', 0);
    const l2 = ledger({ accounts: [bank, cash], buckets: [food] });
    expect(checkTxn(splitExpense(bank, food, '2026-01-10', 5000, [[cash, 100]]), l2)).toMatch(/no longer exists/);
  });

  it('tidyTxn drops shares from anything that is not an expense you paid yourself', () => {
    const split = splitExpense(bank, food, '2026-01-10', 5000, [[sam, 1000]]);
    expect(tidyTxn({ ...split, type: 'income' }, l).shares).toEqual([]);
    expect(tidyTxn({ ...split, type: 'transfer', toAccountId: jo.id }, l).shares).toEqual([]);
    // Sam paid, so there is nothing to split: you just owe Sam your part.
    expect(tidyTxn({ ...split, accountId: sam.id }, l).shares).toEqual([]);
    expect(tidyTxn(split, l).shares).toEqual([{ personId: sam.id, cents: 1000 }]);
  });

  it('tidyTxn keeps the "whose" label only on entries that spend from a bucket', () => {
    const coffee = { ...expense(bank, food, '2026-01-10', 500), whose: 'ours' as const };
    expect(tidyTxn(coffee, l).whose).toBe('ours');
    expect(tidyTxn({ ...coffee, type: 'income' }, l).whose).toBeNull();
    expect(tidyTxn({ ...coffee, type: 'transfer', toAccountId: sam.id }, l).whose).toBeNull();
  });

  it('refuses income into a person’s tab', () => {
    expect(checkTxn(income(sam, '2026-01-10', 5000), l)).toMatch(/transfer from them/);
  });

  it('allows paybacks both ways as transfers, with no bucket needed', () => {
    expect(checkTxn(transfer(sam, bank, '2026-01-10', 5000), l)).toBeNull();
    expect(checkTxn(transfer(bank, sam, '2026-01-10', 5000), l)).toBeNull();
  });

  it('counts a split as history for the person, and will not remove an unsettled tab', () => {
    const owing = ledger({
      accounts: [bank, sam, jo], buckets: [food],
      txns: [splitExpense(bank, food, '2026-01-10', 5000, [[sam, 1000]])],
    });
    expect(accountHasHistory(owing, sam.id)).toBe(true);
    expect(accountHasHistory(owing, jo.id)).toBe(false);
    expect(checkCloseAccount(owing, sam.id)).toMatch(/not settled/);
    const settled = ledger({ ...owing, txns: [...owing.txns, transfer(sam, bank, '2026-01-11', 1000)] });
    expect(checkCloseAccount(settled, sam.id)).toBeNull();
  });

  it('a person’s name must be filled in and not clash with a person or an account', () => {
    const named = ledger({ accounts: [{ ...bank, name: 'Savings' }, sam] });
    expect(checkPersonName('  ', named)).toMatch(/name/);
    expect(checkPersonName('sam', named)).toMatch(/already used/);
    expect(checkPersonName('savings', named)).toMatch(/already used/);
    expect(checkPersonName('Sam', named, sam.id)).toBeNull();
    expect(checkPersonName('Priya', named)).toBeNull();
  });
});
