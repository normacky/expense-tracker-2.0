import {
  accountBalances,
  assignmentThatEmpties,
  booksGapCents,
  bucketHasHistory,
  computeBudget,
  lastAssignedCents,
  moneySummary,
} from '../budget';
import type { Ledger } from '../types';
import { worthOn } from '../worth';
import { account, assign, bucket, expense, income, ledger, person, splitExpense, transfer } from './helpers';

/** Finds one bucket's row in a month's plan. */
function row(l: Ledger, month: string, bucketId: string) {
  const found = computeBudget(l, month).buckets.find((r) => r.bucket.id === bucketId);
  if (!found) throw new Error('bucket row not found');
  return found;
}

describe('Left to assign', () => {
  it('starts as the money in your everyday accounts', () => {
    const bank = account('bank', 400000);
    const cash = account('cash', 12000);
    const l = ledger({ accounts: [bank, cash] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(412000);
  });

  it('goes down when you assign and up when income arrives', () => {
    const bank = account('bank', 100000);
    const food = bucket('Food');
    const l = ledger({
      accounts: [bank],
      buckets: [food],
      assignments: [assign(food, '2026-01', 30000)],
      txns: [income(bank, '2026-01-25', 250000, 'Salary')],
    });
    const plan = computeBudget(l, '2026-01');
    expect(plan.leftToAssignCents).toBe(100000 + 250000 - 30000);
    expect(plan.incomeCents).toBe(250000);
    expect(plan.assignedCents).toBe(30000);
  });

  it('is lowered by what a card already owes', () => {
    const bank = account('bank', 400000);
    const card = account('card', -120000); // owes S$1,200
    const l = ledger({ accounts: [bank, card] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(280000);
  });

  it('can go below zero if you assign more than you have, and says so honestly', () => {
    const bank = account('bank', 10000);
    const food = bucket('Food');
    const l = ledger({ accounts: [bank], buckets: [food], assignments: [assign(food, '2026-01', 15000)] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(-5000);
  });

  it('does not count money that arrives in a later month', () => {
    const bank = account('bank', 0);
    const l = ledger({ accounts: [bank], txns: [income(bank, '2026-02-01', 300000)] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(0);
    expect(computeBudget(l, '2026-02').leftToAssignCents).toBe(300000);
  });

  it('never returns a blank: an empty app is all zeroes', () => {
    const plan = computeBudget(ledger({}), '2026-01');
    expect(plan).toMatchObject({
      leftToAssignCents: 0, heldForLaterCents: 0, assignedCents: 0, spentCents: 0, incomeCents: 0,
      shortfallCents: 0, overspentCount: 0,
    });
    expect(plan.buckets).toEqual([]);
  });
});

describe('Planning ahead: a dollar cannot be given two jobs', () => {
  const bank = account('bank', 100000);
  const food = bucket('Food');

  it('money a later month already uses is not free in an earlier month', () => {
    // S$1,000 in the bank. February is planned ahead of time and uses S$700 of it.
    const l = ledger({ accounts: [bank], buckets: [food], assignments: [assign(food, '2026-02', 70000)] });
    const jan = computeBudget(l, '2026-01');
    expect(jan.leftToAssignCents).toBe(30000);
    expect(jan.heldForLaterCents).toBe(70000);
    expect(computeBudget(l, '2026-02')).toMatchObject({ leftToAssignCents: 30000, heldForLaterCents: 0 });
  });

  it('later income pays for later plans first, and does not make an earlier month look short', () => {
    // January: S$1,000 in, all assigned. February: salary S$5,000 in, all assigned.
    const l = ledger({
      accounts: [bank],
      buckets: [food],
      assignments: [assign(food, '2026-01', 100000), assign(food, '2026-02', 500000)],
      txns: [income(bank, '2026-02-25', 500000, 'Salary')],
    });
    expect(computeBudget(l, '2026-01')).toMatchObject({ leftToAssignCents: 0, heldForLaterCents: 0 });
    expect(computeBudget(l, '2026-02').leftToAssignCents).toBe(0);
  });

  it('later income that is not yet planned does not count early', () => {
    const l = ledger({ accounts: [bank], txns: [income(bank, '2026-03-01', 900000)] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(100000);
    expect(computeBudget(l, '2026-03').leftToAssignCents).toBe(1000000);
  });

  it('over-planning a later month shows up now, so it can be fixed now', () => {
    const l = ledger({ accounts: [bank], buckets: [food], assignments: [assign(food, '2026-03', 130000)] });
    const jan = computeBudget(l, '2026-01');
    expect(jan.leftToAssignCents).toBe(-30000);
    expect(jan.heldForLaterCents).toBe(100000); // only the S$1,000 that is really there
  });

  it('an account added in a later month counts from that month', () => {
    const later = account('bank', 50000, { openingDate: '2026-02-10' });
    const l = ledger({ accounts: [bank, later], buckets: [food], assignments: [assign(food, '2026-02', 120000)] });
    // January: 1,000 free, but February needs 1,200 and brings 500. So 300 stays free.
    expect(computeBudget(l, '2026-01')).toMatchObject({ leftToAssignCents: 30000, heldForLaterCents: 70000 });
    expect(computeBudget(l, '2026-02').leftToAssignCents).toBe(30000);
  });
});

describe('Carry-over goes both ways (the heart of the app)', () => {
  // The example from the ideas list: S$500 for food each month, S$600 spent in January.
  const bank = account('bank', 500000);
  const food = bucket('Food');
  const base = ledger({
    accounts: [bank],
    buckets: [food],
    assignments: [assign(food, '2026-01', 50000), assign(food, '2026-02', 50000)],
    txns: [expense(bank, food, '2026-01-20', 60000, 'Supermarket')],
  });

  it('January ends S$100 overspent', () => {
    const jan = row(base, '2026-01', food.id);
    expect(jan).toMatchObject({ carriedCents: 0, assignedCents: 50000, spentCents: 60000, availableCents: -10000 });
  });

  it('February starts at −S$100, so S$500 more leaves S$400 to spend', () => {
    const feb = row(base, '2026-02', food.id);
    expect(feb).toMatchObject({ carriedCents: -10000, assignedCents: 50000, spentCents: 0, availableCents: 40000 });
  });

  it('counts the S$100 once: Left to assign does NOT also drop', () => {
    // 5,000 in the bank, 500 assigned in each of two months. The overspend is the bucket's problem.
    // (January already shows February's S$500 as used: see "Planning ahead" above.)
    expect(computeBudget(base, '2026-01').leftToAssignCents).toBe(500000 - 100000);
    expect(computeBudget(base, '2026-02').leftToAssignCents).toBe(500000 - 100000);
  });

  it('leftover money carries forward too', () => {
    const fun = bucket('Fun');
    const l = ledger({
      accounts: [bank],
      buckets: [fun],
      assignments: [assign(fun, '2026-01', 20000), assign(fun, '2026-02', 20000)],
      txns: [expense(bank, fun, '2026-01-10', 5000)],
    });
    expect(row(l, '2026-02', fun.id)).toMatchObject({ carriedCents: 15000, availableCents: 35000 });
  });

  it('survives months where the app was never opened', () => {
    // Nothing happens in February or March. April must still start at −S$100.
    expect(row(base, '2026-04', food.id).carriedCents).toBe(40000); // −100 + 500 from Feb
    const onlyJan = ledger({ ...base, assignments: [assign(food, '2026-01', 50000)] });
    expect(row(onlyJan, '2026-04', food.id)).toMatchObject({ carriedCents: -10000, availableCents: -10000 });
    expect(row(onlyJan, '2027-06', food.id).availableCents).toBe(-10000);
  });

  it('follows an old entry when it is edited later', () => {
    // In March, the January expense is corrected from S$600 to S$450.
    const corrected = ledger({ ...base, txns: [{ ...base.txns[0], amountCents: 45000 }] });
    expect(row(corrected, '2026-01', food.id).availableCents).toBe(5000);
    expect(row(corrected, '2026-02', food.id)).toMatchObject({ carriedCents: 5000, availableCents: 55000 });
    expect(row(corrected, '2026-03', food.id).carriedCents).toBe(55000);
  });

  it('gives the same answer however many times it is asked', () => {
    expect(computeBudget(base, '2026-02')).toEqual(computeBudget(base, '2026-02'));
  });

  it('adds up the shortfall across overspent buckets', () => {
    const fun = bucket('Fun');
    const l = ledger({
      accounts: [bank],
      buckets: [food, fun],
      assignments: [assign(food, '2026-01', 50000), assign(fun, '2026-01', 10000)],
      txns: [
        expense(bank, food, '2026-01-20', 60000),
        expense(bank, fun, '2026-01-21', 13250),
      ],
    });
    const jan = computeBudget(l, '2026-01');
    expect(jan.overspentCount).toBe(2);
    expect(jan.shortfallCents).toBe(10000 + 3250);
    expect(jan.spentCents).toBe(73250);
  });
});

describe('Moving money between accounts', () => {
  it('paying a card bill from the bank changes nothing in the plan', () => {
    const bank = account('bank', 300000);
    const card = account('card', 0);
    const food = bucket('Food');
    const before = ledger({
      accounts: [bank, card],
      buckets: [food],
      assignments: [assign(food, '2026-01', 50000)],
      txns: [expense(card, food, '2026-01-05', 20000)],
    });
    const after = ledger({ ...before, txns: [...before.txns, transfer(bank, card, '2026-01-28', 20000)] });

    expect(computeBudget(after, '2026-01')).toEqual(computeBudget(before, '2026-01'));
    const balances = accountBalances(after);
    expect(balances.get(bank.id)).toBe(280000);
    expect(balances.get(card.id)).toBe(0);
    expect(moneySummary(after).inBudgetCents).toBe(moneySummary(before).inBudgetCents);
  });

  it('spending on a card makes its balance negative', () => {
    const card = account('card', 0);
    const food = bucket('Food');
    const l = ledger({ accounts: [card], buckets: [food], txns: [expense(card, food, '2026-01-05', 4520)] });
    expect(accountBalances(l).get(card.id)).toBe(-4520);
  });
});

describe('Joint accounts', () => {
  it('count in full, to match the real bank balance', () => {
    const joint = account('bank', 800000, { joint: true });
    const l = ledger({ accounts: [joint] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(800000);
    expect(moneySummary(l).inBudgetCents).toBe(800000);
  });
});

describe('Investment accounts sit outside the budget', () => {
  const bank = account('bank', 500000);
  const broker = account('investment', 2000000);
  const investing = bucket('Investing');

  it('their value is not money to assign, but it is part of net worth', () => {
    const l = ledger({ accounts: [bank, broker] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(500000);
    expect(moneySummary(l).inBudgetCents).toBe(500000);
    expect(worthOn(l)).toMatchObject({ investedCents: 2000000, netWorthCents: 2500000 });
  });

  it('only the monthly amount you invest counts in the budget, paid from a bucket', () => {
    const l = ledger({
      accounts: [bank, broker],
      buckets: [investing],
      assignments: [assign(investing, '2026-01', 100000)],
      txns: [transfer(bank, broker, '2026-01-15', 100000, investing)],
    });
    expect(row(l, '2026-01', investing.id)).toMatchObject({ spentCents: 100000, availableCents: 0 });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(400000);
    expect(moneySummary(l).inBudgetCents).toBe(400000);
    expect(worthOn(l)).toMatchObject({ investedCents: 2100000, netWorthCents: 2500000 });
  });

  it('money taken back out of investments lands in Left to assign', () => {
    const l = ledger({ accounts: [bank, broker], txns: [transfer(broker, bank, '2026-02-10', 300000)] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(500000);
    expect(computeBudget(l, '2026-02').leftToAssignCents).toBe(800000);
    expect(worthOn(l).netWorthCents).toBe(2500000);
  });

  it('a dividend paid into the investment account does not touch the budget', () => {
    const l = ledger({ accounts: [bank, broker], txns: [income(broker, '2026-01-20', 5000, 'Dividend')] });
    expect(computeBudget(l, '2026-01').leftToAssignCents).toBe(500000);
    expect(worthOn(l).investedCents).toBe(2005000);
  });
});

describe('Removing a bucket', () => {
  it('sends leftover money back to Left to assign first', () => {
    const bank = account('bank', 100000);
    const gifts = bucket('Gifts');
    const l = ledger({
      accounts: [bank],
      buckets: [gifts],
      assignments: [assign(gifts, '2026-01', 30000)],
      txns: [expense(bank, gifts, '2026-01-09', 10000)],
    });
    // In February the bucket still holds S$200. Emptying it means assigning −S$200 that month.
    expect(assignmentThatEmpties(l, gifts.id, '2026-02')).toBe(-20000);

    const emptied = ledger({ ...l, assignments: [...l.assignments, assign(gifts, '2026-02', -20000)] });
    expect(row(emptied, '2026-02', gifts.id).availableCents).toBe(0);
    expect(computeBudget(emptied, '2026-02').leftToAssignCents).toBe(100000 - 30000 + 20000);
    expect(booksGapCents(emptied)).toBe(0);
  });

  it('removing twice changes nothing', () => {
    const bank = account('bank', 100000);
    const fun = bucket('Fun', { archived: true });
    // Removed in December: November left S$87, so December carries −S$87 as its assignment.
    const l = ledger({
      accounts: [bank],
      buckets: [fun],
      assignments: [assign(fun, '2026-11', 15000), assign(fun, '2026-12', -8700)],
      txns: [expense(bank, fun, '2026-11-10', 6300)],
    });
    expect(computeBudget(l, '2026-12').buckets).toHaveLength(0); // hidden: it holds nothing
    expect(assignmentThatEmpties(l, fun.id, '2026-12')).toBe(-8700); // the same amount again
  });

  it('a removed bucket shows again if an old entry gives it a balance', () => {
    const bank = account('bank', 100000);
    const fun = bucket('Fun', { archived: true });
    // The November expense was later corrected from S$63 to S$23, so S$40 sits in the removed bucket.
    const l = ledger({
      accounts: [bank],
      buckets: [fun],
      assignments: [assign(fun, '2026-11', 15000), assign(fun, '2026-12', -8700)],
      txns: [expense(bank, fun, '2026-11-10', 2300)],
    });
    const december = computeBudget(l, '2026-12');
    expect(december.buckets).toHaveLength(1);
    expect(december.buckets[0].availableCents).toBe(4000);
    expect(assignmentThatEmpties(l, fun.id, '2026-12')).toBe(-12700); // sending it back empties it again
    expect(booksGapCents(l)).toBe(0);
  });

  it('pays off overspending from Left to assign', () => {
    const bank = account('bank', 100000);
    const gifts = bucket('Gifts');
    const l = ledger({ accounts: [bank], buckets: [gifts], txns: [expense(bank, gifts, '2026-01-09', 2500)] });
    expect(assignmentThatEmpties(l, gifts.id, '2026-01')).toBe(2500);
  });

  it('a removed bucket leaves the plan once it has nothing to show', () => {
    const bank = account('bank', 100000);
    const gifts = bucket('Gifts', { archived: true });
    const l = ledger({
      accounts: [bank],
      buckets: [gifts],
      assignments: [assign(gifts, '2026-01', 30000), assign(gifts, '2026-02', -30000)],
    });
    expect(computeBudget(l, '2026-01').buckets).toHaveLength(1); // its history still shows
    expect(computeBudget(l, '2026-02').buckets).toHaveLength(0); // emptied in February, so it is gone
    expect(computeBudget(l, '2026-03').buckets).toHaveLength(0);
    expect(booksGapCents(l)).toBe(0);
  });

  it('knows whether a bucket has history', () => {
    const bank = account('bank', 0);
    const used = bucket('Used');
    const fresh = bucket('Fresh');
    const l = ledger({ accounts: [bank], buckets: [used, fresh], txns: [expense(bank, used, '2026-01-01', 100)] });
    expect(bucketHasHistory(l, used.id)).toBe(true);
    expect(bucketHasHistory(l, fresh.id)).toBe(false);
  });
});

describe('Same as last month', () => {
  it('finds the most recent earlier amount', () => {
    const food = bucket('Food');
    const l = ledger({
      buckets: [food],
      assignments: [assign(food, '2026-01', 40000), assign(food, '2026-03', 55000), assign(food, '2026-05', 60000)],
    });
    expect(lastAssignedCents(l, food.id, '2026-05')).toBe(55000);
    expect(lastAssignedCents(l, food.id, '2026-02')).toBe(40000);
    expect(lastAssignedCents(l, food.id, '2026-01')).toBeNull();
  });
});

describe('The books check: accounts and plan always agree', () => {
  it('holds for a hand-made busy ledger', () => {
    const bank = account('bank', 523456);
    const cash = account('cash', 4500);
    const card = account('card', -31890);
    const joint = account('bank', 1000000, { joint: true });
    const broker = account('investment', 5000000);
    const food = bucket('Food');
    const fun = bucket('Fun');
    const investing = bucket('Investing');
    const l = ledger({
      accounts: [bank, cash, card, joint, broker],
      buckets: [food, fun, investing],
      assignments: [
        assign(food, '2026-01', 60000), assign(fun, '2026-01', 15000), assign(investing, '2026-01', 100000),
        assign(food, '2026-02', 60000), assign(fun, '2026-03', 5000),
      ],
      txns: [
        income(bank, '2026-01-25', 480000, 'Salary'),
        expense(card, food, '2026-01-03', 8235),
        expense(cash, fun, '2026-01-04', 1250),
        expense(joint, food, '2026-01-18', 61999),
        transfer(bank, card, '2026-01-28', 40125),
        transfer(bank, broker, '2026-01-15', 100000, investing),
        transfer(broker, bank, '2026-02-02', 25000),
        income(broker, '2026-02-10', 1234, 'Dividend'),
        expense(bank, fun, '2026-03-30', 99999),
      ],
    });
    expect(booksGapCents(l)).toBe(0);
  });

  it('holds for 200 random ledgers', () => {
    // A tiny repeatable random-number maker, so a failure can be reproduced.
    let seed = 20261226;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const pick = <T,>(items: T[]) => items[Math.floor(random() * items.length)];
    const cents = () => 1 + Math.floor(random() * 500000);
    const day = () => `2026-${String(1 + Math.floor(random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(random() * 28)).padStart(2, '0')}`;

    for (let run = 0; run < 200; run++) {
      const everyday = [account('bank', cents()), account('cash', cents()), account('card', -cents())];
      const invest = [account('investment', cents())];
      const buckets = [bucket('A'), bucket('B'), bucket('C', { archived: random() < 0.3 })];
      const assignments = buckets.flatMap((b) =>
        ['2026-01', '2026-04', '2026-09'].map((m) => assign(b, m, Math.floor(random() * 80000) - 10000))
      );
      const people = [person('P1'), person('P2')];
      const txns = Array.from({ length: 40 }, () => {
        const kind = Math.floor(random() * 10);
        if (kind === 0) return income(pick(everyday), day(), cents());
        if (kind === 1) return income(pick(invest), day(), cents());
        if (kind === 2) return transfer(everyday[0], everyday[2], day(), cents());
        if (kind === 3) return transfer(pick(everyday), invest[0], day(), cents(), pick(buckets));
        if (kind === 4) return transfer(invest[0], pick(everyday), day(), cents());
        // Split bills, friends paying, and paybacks both ways.
        if (kind === 5) {
          // A bill split three ways: two people owe a random part each, and the parts fit in the bill.
          const total = 3 + Math.floor(random() * 500000);
          const first = 1 + Math.floor(random() * (total / 3));
          const second = 1 + Math.floor(random() * (total / 3));
          return splitExpense(pick(everyday), pick(buckets), day(), total, [[people[0], first], [people[1], second]]);
        }
        if (kind === 6) return expense(pick(people), pick(buckets), day(), cents());
        if (kind === 7) return transfer(pick(people), pick(everyday), day(), cents());
        if (kind === 8) return transfer(pick(everyday), pick(people), day(), cents());
        return expense(pick(everyday), pick(buckets), day(), cents());
      });
      const accounts = [...everyday, ...invest, ...people];
      const l = ledger({ accounts, buckets, assignments, txns });
      expect(booksGapCents(l)).toBe(0);

      // The same must hold at the end of any month, looking only at what had happened by then.
      for (const month of ['2026-03', '2026-06', '2026-10']) {
        const byThen = ledger({
          accounts,
          buckets,
          assignments: assignments.filter((a) => a.month <= month),
          txns: txns.filter((t) => t.date.slice(0, 7) <= month),
        });
        expect(booksGapCents(byThen)).toBe(0);
        // Rule 8: what the plan says was owed to you that month is what the tabs say.
        expect(computeBudget(l, month).owedToYouCents).toBe(moneySummary(byThen).owedToYouCents);
        // Rule 2: knowing about later months can only lower what is free, never raise it.
        expect(computeBudget(l, month).leftToAssignCents).toBeLessThanOrEqual(computeBudget(byThen, month).leftToAssignCents);
      }
    }
  });
});
