import { accountBalances, accountBalanceOn, booksGapCents, computeBudget, moneySummary, accountHasHistory } from '../budget';
import { checkCloseAccount, checkPersonName, checkTxn, tidyTxn } from '../rules';
import { splitBill } from '../split';
import { worthOn } from '../worth';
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

  it('"They owe all" puts the whole bill on one person, with nothing typed', () => {
    expect(splitBill(3200, [{ personId: 'sam', customCents: null }], true)).toEqual({
      shares: [{ personId: 'sam', cents: 3200 }],
      mineCents: 0,
    });
  });

  it('"They owe all" with several people divides the bill between them, and none of it is yours', () => {
    const three = [
      { personId: 'a', customCents: null },
      { personId: 'b', customCents: null },
      { personId: 'c', customCents: null },
    ];
    // S$100.00 between three: the odd cent goes to the first person, not to you.
    expect(splitBill(10000, three, true)).toEqual({
      shares: [{ personId: 'a', cents: 3334 }, { personId: 'b', cents: 3333 }, { personId: 'c', cents: 3333 }],
      mineCents: 0,
    });
    for (const total of [1, 2, 3, 99, 100, 101, 12345, 99999]) {
      const result = splitBill(total, three, true)!;
      expect(result.mineCents).toBe(0);
      expect(result.shares.reduce((sum, share) => sum + share.cents, 0)).toBe(total);
    }
  });

  it('"They owe all" keeps a typed amount and gives the rest to the others', () => {
    expect(
      splitBill(9000, [{ personId: 'sam', customCents: 2000 }, { personId: 'jo', customCents: null }], true)
    ).toEqual({ shares: [{ personId: 'sam', cents: 2000 }, { personId: 'jo', cents: 7000 }], mineCents: 0 });
    // If every amount is typed and they come to less than the bill, the rest can only be yours.
    expect(splitBill(9000, [{ personId: 'sam', customCents: 2000 }], true)).toEqual({
      shares: [{ personId: 'sam', cents: 2000 }],
      mineCents: 7000,
    });
  });
});

describe('a split bill in the plan (rules 7 and 8)', () => {
  const bank = account('bank', 100000);
  const food = bucket('Food');
  const fun = bucket('Fun');
  const sam = person('Sam');
  const jo = person('Jo');
  // S$1,000 in the bank. S$300 set aside for Food and S$100 for Fun. So S$600 is left to assign.
  const base = {
    accounts: [bank, sam, jo],
    buckets: [food, fun],
    assignments: [assign(food, '2026-01', 30000), assign(fun, '2026-01', 10000)],
  };
  const plan = (txns: Txn[], month = '2026-01') => computeBudget(ledger({ ...base, txns }), month);
  const foodRow = (txns: Txn[], month = '2026-01') => plan(txns, month).buckets[0];
  const funRow = (txns: Txn[], month = '2026-01') => plan(txns, month).buckets[1];
  const balanced = (txns: Txn[]) => booksGapCents(ledger({ ...base, txns }));

  it('the S$90 example: the whole bill leaves the bucket, and each payback goes back into it', () => {
    // The owner's words: count the full cost, and put it back only when someone has paid.
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    const samPays = transfer(sam, bank, '2026-01-12', 3000);
    const joPays = transfer(jo, bank, '2026-01-14', 3000);

    // You pay: S$90 leaves Food. S$60 of it is owed back.
    expect(foodRow([dinner])).toMatchObject({ spentCents: 9000, paidBackCents: 0, owedBackCents: 6000, availableCents: 21000 });
    // Sam pays S$30: S$30 goes back into Food.
    expect(foodRow([dinner, samPays])).toMatchObject({ spentCents: 9000, paidBackCents: 3000, owedBackCents: 3000, availableCents: 24000 });
    // Jo pays S$30: Food is down by your own S$30 only.
    expect(foodRow([dinner, samPays, joPays])).toMatchObject({ spentCents: 9000, paidBackCents: 6000, owedBackCents: 0, availableCents: 27000 });

    // "Left to assign" never moves, and the books balance at every step.
    for (const txns of [[], [dinner], [dinner, samPays], [dinner, samPays, joPays]]) {
      expect(plan(txns).leftToAssignCents).toBe(60000);
      expect(balanced(txns)).toBe(0);
    }
    const paidBack = ledger({ ...base, txns: [dinner, samPays, joPays] });
    expect(accountBalances(paidBack).get(bank.id)).toBe(97000);
    expect(accountBalances(paidBack).get(sam.id)).toBe(0);
  });

  it('takes the whole bill from the account and puts each share on that person’s tab', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 12000, [[sam, 4000], [jo, 4000]]);
    const balances = accountBalances(ledger({ ...base, txns: [dinner] }));
    expect(balances.get(bank.id)).toBe(88000);
    expect(balances.get(sam.id)).toBe(4000);
    expect(balances.get(jo.id)).toBe(4000);
  });

  it('says how much is owed to you in the month, in total and per bucket', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    const txns = [dinner, transfer(sam, bank, '2026-02-02', 3000)];
    expect(plan(txns, '2025-12').owedToYouCents).toBe(0);
    expect(plan(txns, '2026-01').owedToYouCents).toBe(6000);
    expect(plan(txns, '2026-02').owedToYouCents).toBe(3000);
    expect(foodRow(txns, '2026-02').owedBackCents).toBe(3000);
  });

  it('follows the months: the bill in January, the paybacks in February', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    const txns = [dinner, transfer(sam, bank, '2026-02-02', 3000), transfer(jo, bank, '2026-02-03', 3000)];
    // January: Food is down by the whole S$90.
    expect(foodRow(txns, '2026-01')).toMatchObject({ spentCents: 9000, paidBackCents: 0, availableCents: 21000 });
    // February: it starts S$210 up, nothing is spent, and S$60 comes back.
    expect(foodRow(txns, '2026-02')).toMatchObject({ carriedCents: 21000, spentCents: 0, paidBackCents: 6000, availableCents: 27000 });
    // March: the S$60 is part of what Food carries over.
    expect(foodRow(txns, '2026-03')).toMatchObject({ carriedCents: 27000, paidBackCents: 0, availableCents: 27000 });
    expect(plan(txns, '2026-02')).toMatchObject({ spentCents: 0, paidBackCents: 6000, leftToAssignCents: 60000 });
  });

  it('a payback goes to the bucket of the oldest unpaid bill first', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000]]); // Sam owes S$30 for Food
    const movie = splitExpense(bank, fun, '2026-01-12', 4800, [[sam, 2400]]); // and S$24 for Fun
    // Sam pays S$40: all S$30 of the dinner, then S$10 of the movie.
    const part = transfer(sam, bank, '2026-01-20', 4000);
    expect(foodRow([dinner, movie, part])).toMatchObject({ paidBackCents: 3000, owedBackCents: 0 });
    expect(funRow([dinner, movie, part])).toMatchObject({ paidBackCents: 1000, owedBackCents: 1400 });
    // Sam pays the last S$14.
    const rest = transfer(sam, bank, '2026-01-25', 1400);
    expect(funRow([dinner, movie, part, rest])).toMatchObject({ paidBackCents: 2400, owedBackCents: 0, availableCents: 10000 - 2400 });
    expect(balanced([dinner, movie, part])).toBe(0);
    expect(balanced([dinner, movie, part, rest])).toBe(0);
  });

  it('goes by the day of each bill, not by the order the entries were typed in', () => {
    // The movie was entered first, but the dinner happened earlier. The dinner is paid off first.
    const movie = { ...splitExpense(bank, fun, '2026-01-12', 4800, [[sam, 2400]]), createdAt: '2026-01-12T01:00:00.000Z' };
    const dinner = { ...splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000]]), createdAt: '2026-01-13T01:00:00.000Z' };
    const pays = transfer(sam, bank, '2026-01-20', 3000);
    expect(foodRow([movie, dinner, pays]).paidBackCents).toBe(3000);
    expect(funRow([movie, dinner, pays]).paidBackCents).toBe(0);
  });

  it('"They owe all": the bill leaves the bucket, and all of it comes back when they pay', () => {
    const medicine = splitExpense(bank, food, '2026-01-10', 3200, [[sam, 3200]]);
    expect(foodRow([medicine])).toMatchObject({ spentCents: 3200, owedBackCents: 3200, availableCents: 30000 - 3200 });
    const paid = [medicine, transfer(sam, bank, '2026-01-15', 3200)];
    expect(foodRow(paid)).toMatchObject({ spentCents: 3200, paidBackCents: 3200, owedBackCents: 0, availableCents: 30000 });
    expect(balanced([medicine])).toBe(0);
    expect(balanced(paid)).toBe(0);
  });

  it('can push the bucket below zero until they pay', () => {
    // Fun holds S$100. A S$150 night out for three puts it S$50 under until the others pay.
    const night = splitExpense(bank, fun, '2026-01-10', 15000, [[sam, 5000], [jo, 5000]]);
    expect(funRow([night]).availableCents).toBe(-5000);
    expect(plan([night]).overspentCount).toBe(1);
    const paid = [night, transfer(sam, bank, '2026-01-11', 5000), transfer(jo, bank, '2026-01-11', 5000)];
    expect(funRow(paid).availableCents).toBe(5000);
    expect(plan(paid).overspentCount).toBe(0);
  });

  it('money you hand someone with no bill comes out of Left to assign until they pay it back', () => {
    const lend = transfer(bank, sam, '2026-01-05', 5000);
    expect(plan([lend])).toMatchObject({ leftToAssignCents: 55000, owedToYouCents: 5000 });
    expect(foodRow([lend]).availableCents).toBe(30000);
    expect(plan([lend, transfer(sam, bank, '2026-01-20', 5000)]).leftToAssignCents).toBe(60000);
    expect(balanced([lend])).toBe(0);
  });

  it('does not show money as free in an earlier month when it is lent out in a later one', () => {
    // Rule 2 again: looking back at January, the S$50 that goes out in February is not free.
    const lend = transfer(bank, sam, '2026-02-05', 5000);
    expect(plan([lend], '2026-01')).toMatchObject({ leftToAssignCents: 55000, owedToYouCents: 0 });
  });

  it('leaves money YOU owe a person working like a card, as before', () => {
    const lunch = expense(sam, food, '2026-01-15', 1500); // Sam paid for your lunch
    const payBack = transfer(bank, sam, '2026-01-16', 1500);
    expect(foodRow([lunch])).toMatchObject({ spentCents: 1500, paidBackCents: 0, owedBackCents: 0 });
    expect(plan([lunch]).leftToAssignCents).toBe(60000);
    // Paying Sam back moves money only. The plan does not change again.
    expect(foodRow([lunch, payBack]).availableCents).toBe(28500);
    expect(plan([lunch, payBack]).leftToAssignCents).toBe(60000);
    expect(accountBalances(ledger({ ...base, txns: [lunch, payBack] })).get(bank.id)).toBe(98500);
    expect(balanced([lunch])).toBe(0);
    expect(balanced([lunch, payBack])).toBe(0);
  });

  it('looks at each person alone: what Sam owes you is not set against what you owe Jo', () => {
    const txns = [
      splitExpense(bank, food, '2026-01-10', 8000, [[sam, 4000]]), // Sam owes you S$40
      expense(jo, food, '2026-01-11', 1000), // you owe Jo S$10
    ];
    expect(plan(txns)).toMatchObject({ owedToYouCents: 4000, leftToAssignCents: 60000 });
    expect(foodRow(txns)).toMatchObject({ spentCents: 9000, owedBackCents: 4000 });
    expect(balanced(txns)).toBe(0);
  });

  it('a person who owes you and then pays for something of yours: that pays off what they owe', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 8000, [[sam, 4000]]); // Sam owes you S$40
    const lunch = expense(sam, fun, '2026-01-12', 5000); // then Sam pays S$50 for you
    // The S$40 goes back into Food. Your S$50 lunch is spent from Fun. You now owe Sam S$10.
    expect(foodRow([dinner, lunch])).toMatchObject({ spentCents: 8000, paidBackCents: 4000, owedBackCents: 0 });
    expect(funRow([dinner, lunch]).spentCents).toBe(5000);
    const l = ledger({ ...base, txns: [dinner, lunch] });
    expect(accountBalances(l).get(sam.id)).toBe(-1000);
    expect(moneySummary(l)).toMatchObject({ owedToYouCents: 0, youOweCents: 1000 });
    expect(booksGapCents(l)).toBe(0);
  });

  it('a share first pays off what you already owe that person', () => {
    const lunch = expense(sam, food, '2026-01-05', 2000); // you owe Sam S$20
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000], [jo, 3000]]);
    // Sam's S$30 share clears your S$20 debt. Only S$10 of it is owed to you.
    // So the dinner takes S$70 from Food: your S$30, Jo's S$30 and S$10 of Sam's.
    expect(foodRow([lunch, dinner])).toMatchObject({ spentCents: 2000 + 7000, owedBackCents: 4000 });
    const l = ledger({ ...base, txns: [lunch, dinner] });
    expect(moneySummary(l)).toMatchObject({ owedToYouCents: 4000, youOweCents: 0 });
    expect(booksGapCents(l)).toBe(0);
  });

  it('a payback for more than is owed leaves you owing the difference', () => {
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000]]);
    const tooMuch = transfer(sam, bank, '2026-01-12', 5000);
    expect(foodRow([dinner, tooMuch])).toMatchObject({ paidBackCents: 3000, owedBackCents: 0 });
    const l = ledger({ ...base, txns: [dinner, tooMuch] });
    expect(moneySummary(l)).toMatchObject({ owedToYouCents: 0, youOweCents: 2000 });
    expect(plan([dinner, tooMuch]).leftToAssignCents).toBe(60000);
    expect(booksGapCents(l)).toBe(0);
  });

  it('a removed bucket still gets its money back, so nothing is lost', () => {
    const gone = { ...food, archived: true };
    const dinner = splitExpense(bank, food, '2026-01-10', 9000, [[sam, 3000]]);
    const l = ledger({ ...base, buckets: [gone, fun], txns: [dinner, transfer(sam, bank, '2026-02-01', 3000)] });
    // The bucket shows again in February, with the S$30 in it, ready to be sent back to Left to assign.
    const february = computeBudget(l, '2026-02').buckets.find((r) => r.bucket.id === food.id);
    expect(february).toMatchObject({ paidBackCents: 3000 });
    expect(booksGapCents(l)).toBe(0);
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
    expect(worthOn(l).netWorthCents).toBe(91000);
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
        splitExpense(bank, fun, '2026-02-03', 999, [[sam, 333]]),
      ],
    });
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
