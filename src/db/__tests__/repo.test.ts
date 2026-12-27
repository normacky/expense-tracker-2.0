import { booksGapCents, computeBudget } from '../../engine/budget';
import type { Account, Bucket, Txn, Valuation } from '../../engine/types';
import { PERSON_START } from '../../engine/types';
import {
  clearLaterAssignments, deleteAccount, deleteBucket, deleteTxn, deleteValuation, eraseEverything, loadLedger,
  saveAccount, saveBucket, saveTxn, saveValuation, setAssignment, setStatementDate,
} from '../repo';
import { migrate, SCHEMA_VERSION } from '../schema';
import { openTestDb } from './node-db';

const bank: Account = {
  id: 'acc-bank', name: 'Main Bank', kind: 'bank', joint: true,
  openingCents: 500000, openingDate: '2026-01-01', sortOrder: 1, archived: false,
};
const card: Account = { ...bank, id: 'acc-card', name: 'Visa', kind: 'card', joint: false, openingCents: -12000, sortOrder: 2 };
const food: Bucket = { id: 'bkt-food', name: 'Food', emoji: '🍜', sortOrder: 1, archived: false };
const coffee: Txn = {
  id: 'txn-1', type: 'expense', date: '2026-01-05', amountCents: 480,
  accountId: bank.id, toAccountId: null, bucketId: food.id,
  payee: "Ya Kun's \"best\" kopi", note: '', foreignCurrency: null, foreignCents: null,
  whose: null, shares: [], statementDate: null,
  createdAt: '2026-01-05T00:30:00.000Z',
};

async function freshDb() {
  const db = openTestDb();
  await migrate(db);
  return db;
}

describe('migrate', () => {
  it('creates the tables and records the version', async () => {
    const db = await freshDb();
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
    expect(row?.user_version).toBe(SCHEMA_VERSION);
    expect(await loadLedger(db)).toEqual({ accounts: [], buckets: [], assignments: [], txns: [], valuations: [] });
  });

  it('is safe to run again and keeps the data', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await migrate(db);
    await migrate(db);
    expect((await loadLedger(db)).accounts).toHaveLength(1);
  });

  it('refuses data from a newer version of the app instead of guessing', async () => {
    const db = await freshDb();
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    await expect(migrate(db)).rejects.toThrow(/newer version/);
  });
});

describe('saving and loading', () => {
  it('gives back exactly what was saved', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveAccount(db, card);
    await saveBucket(db, food);
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 50000 });
    await saveTxn(db, coffee);

    const ledger = await loadLedger(db);
    expect(ledger.accounts).toEqual([bank, card]);
    expect(ledger.buckets).toEqual([food]);
    expect(ledger.assignments).toEqual([{ bucketId: food.id, month: '2026-01', cents: 50000 }]);
    expect(ledger.txns).toEqual([coffee]); // quotes and apostrophes in the payee survive
  });

  it('saving the same expense twice leaves one row (a double tap is harmless)', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await saveTxn(db, coffee);
    await saveTxn(db, coffee);
    expect((await loadLedger(db)).txns).toHaveLength(1);
  });

  it('saving again with changes updates the row', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await saveTxn(db, coffee);
    await saveTxn(db, { ...coffee, amountCents: 520, payee: 'Toast Box' });
    const [saved] = (await loadLedger(db)).txns;
    expect(saved).toMatchObject({ amountCents: 520, payee: 'Toast Box', createdAt: coffee.createdAt });
  });

  it('setting an assignment replaces the amount; it does not add to it', async () => {
    const db = await freshDb();
    await saveBucket(db, food);
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 50000 });
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 45000 });
    expect((await loadLedger(db)).assignments).toEqual([{ bucketId: food.id, month: '2026-01', cents: 45000 }]);
  });

  it('lists transactions newest first', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await saveTxn(db, coffee);
    await saveTxn(db, { ...coffee, id: 'txn-2', date: '2026-01-09' });
    await saveTxn(db, { ...coffee, id: 'txn-3', date: '2026-01-05', createdAt: '2026-01-05T09:00:00.000Z' });
    expect((await loadLedger(db)).txns.map((t) => t.id)).toEqual(['txn-2', 'txn-3', 'txn-1']);
  });
});

describe('the database refuses bad data by itself', () => {
  it('refuses an amount of zero, a negative amount and a half cent', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await expect(saveTxn(db, { ...coffee, amountCents: 0 })).rejects.toThrow();
    await expect(saveTxn(db, { ...coffee, amountCents: -480 })).rejects.toThrow();
    await expect(saveTxn(db, { ...coffee, amountCents: 4.8 })).rejects.toThrow();
  });

  it('refuses an expense with no bucket', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await expect(saveTxn(db, { ...coffee, bucketId: null })).rejects.toThrow();
  });

  it('refuses an expense on an account or bucket that does not exist', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await expect(saveTxn(db, { ...coffee, accountId: 'nope' })).rejects.toThrow();
    await expect(saveTxn(db, { ...coffee, bucketId: 'nope' })).rejects.toThrow();
  });

  it('refuses a transfer to nowhere or to the same account', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveAccount(db, card);
    const move: Txn = { ...coffee, type: 'transfer', bucketId: null, toAccountId: card.id };
    await expect(saveTxn(db, move)).resolves.toBeUndefined();
    await expect(saveTxn(db, { ...move, id: 'x1', toAccountId: null })).rejects.toThrow();
    await expect(saveTxn(db, { ...move, id: 'x2', toAccountId: bank.id })).rejects.toThrow();
  });

  it('refuses a date or month in the wrong shape', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await expect(saveTxn(db, { ...coffee, date: '5 Jan 2026' })).rejects.toThrow();
    await expect(setAssignment(db, { bucketId: food.id, month: 'Jan', cents: 100 })).rejects.toThrow();
  });

  it('refuses to delete an account or bucket that transactions still point at', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await saveTxn(db, coffee);
    await expect(deleteAccount(db, bank.id)).rejects.toThrow();
    await expect(deleteBucket(db, food.id)).rejects.toThrow();
    // And the failed bucket delete must not have removed anything on the way.
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 100 });
    await expect(deleteBucket(db, food.id)).rejects.toThrow();
    expect((await loadLedger(db)).assignments).toHaveLength(1);
  });
});

describe('an entry paid in another currency', () => {
  it('comes back with both amounts, and changing the S$ cost keeps the other amount', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    const ramen: Txn = { ...coffee, id: 'txn-yen', payee: 'Ramen bar', amountCents: 2848, foreignCurrency: 'JPY', foreignCents: 3200 };
    await saveTxn(db, ramen);
    expect((await loadLedger(db)).txns[0]).toEqual(ramen);
    // The card statement shows a different S$ cost. Only that changes.
    await saveTxn(db, { ...ramen, amountCents: 2910 });
    const saved = (await loadLedger(db)).txns;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ amountCents: 2910, foreignCurrency: 'JPY', foreignCents: 3200 });
    // Back to a plain S$ entry: both extra fields empty again.
    await saveTxn(db, { ...ramen, foreignCurrency: null, foreignCents: null });
    expect((await loadLedger(db)).txns[0]).toMatchObject({ foreignCurrency: null, foreignCents: null });
  });

  it('the database refuses a currency with no amount, and an amount with no currency', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await expect(saveTxn(db, { ...coffee, foreignCurrency: 'JPY', foreignCents: null })).rejects.toThrow();
    await expect(saveTxn(db, { ...coffee, foreignCurrency: null, foreignCents: 3200 })).rejects.toThrow();
    expect((await loadLedger(db)).txns).toHaveLength(0);
  });
});

describe('deleting', () => {
  it('removes one transaction', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await saveTxn(db, coffee);
    await deleteTxn(db, coffee.id);
    expect((await loadLedger(db)).txns).toEqual([]);
  });

  it('removes an unused bucket together with its assignments', async () => {
    const db = await freshDb();
    await saveBucket(db, food);
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 0 });
    await deleteBucket(db, food.id);
    const ledger = await loadLedger(db);
    expect(ledger.buckets).toEqual([]);
    expect(ledger.assignments).toEqual([]);
  });

  it('clearLaterAssignments zeroes only the months after the one given', async () => {
    const db = await freshDb();
    await saveBucket(db, food);
    for (const month of ['2026-01', '2026-02', '2026-03']) {
      await setAssignment(db, { bucketId: food.id, month, cents: 50000 });
    }
    await clearLaterAssignments(db, food.id, '2026-01');
    const byMonth = Object.fromEntries((await loadLedger(db)).assignments.map((a) => [a.month, a.cents]));
    expect(byMonth).toEqual({ '2026-01': 50000, '2026-02': 0, '2026-03': 0 });
  });

  it('eraseEverything empties every table', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveBucket(db, food);
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 50000 });
    await saveTxn(db, coffee);
    await eraseEverything(db);
    expect(await loadLedger(db)).toEqual({ accounts: [], buckets: [], assignments: [], txns: [], valuations: [] });
  });
});

describe('upgrading data saved before the "theirs" label was removed (step 3)', () => {
  it('turns an old "theirs" entry into "mine" and changes nothing else about it', async () => {
    const db = openTestDb();
    await migrate(db, 2); // the tables as they were while "theirs" existed
    await db.execAsync(`
      INSERT INTO accounts (id, name, kind, joint, opening_cents, opening_date, sort_order, archived, person)
        VALUES ('a1', 'Main Bank', 'bank', 0, 500000, '2026-01-01', 1, 0, 0),
               ('p1', 'Sam', 'cash', 0, 0, '2000-01-01', 2, 0, 1);
      INSERT INTO buckets (id, name, emoji, sort_order, archived) VALUES ('b1', 'Health', '💊', 1, 0);
      INSERT INTO assignments (bucket_id, month, cents) VALUES ('b1', '2026-01', 10000);
      INSERT INTO transactions (id, type, date, amount_cents, account_id, to_account_id, bucket_id, payee, note, created_at, whose)
        VALUES ('t1', 'expense', '2026-01-05', 3200, 'a1', NULL, 'b1', 'Pharmacy', '', '2026-01-05T00:30:00.000Z', 'theirs'),
               ('t2', 'expense', '2026-01-06', 500, 'a1', NULL, 'b1', 'Plasters', '', '2026-01-06T00:30:00.000Z', 'ours'),
               ('t3', 'expense', '2026-01-07', 700, 'a1', NULL, 'b1', 'Vitamins', '', '2026-01-07T00:30:00.000Z', NULL);
    `);

    await migrate(db); // what happens when the new app opens the old data

    const ledger = await loadLedger(db);
    const byId = (id: string) => ledger.txns.find((t) => t.id === id)!;
    expect(byId('t1').whose).toBe('mine');
    expect(byId('t2').whose).toBe('ours');
    expect(byId('t3').whose).toBeNull();
    // The old entry is still a plain expense. It was not turned into a debt.
    expect(byId('t1')).toMatchObject({ type: 'expense', amountCents: 3200, accountId: 'a1', bucketId: 'b1', shares: [] });
    expect(computeBudget(ledger, '2026-01')).toMatchObject({ spentCents: 3200 + 500 + 700, owedToYouCents: 0 });
    expect(booksGapCents(ledger)).toBe(0);
    const stored = await db.getAllAsync<{ whose: string | null }>("SELECT whose FROM transactions WHERE whose = 'theirs'", []);
    expect(stored).toEqual([]);
  });
});

describe('database and budget rules together', () => {
  it('what comes back from the database still balances', async () => {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveAccount(db, card);
    await saveBucket(db, food);
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 50000 });
    await saveTxn(db, coffee);
    await saveTxn(db, { ...coffee, id: 'txn-2', accountId: card.id, amountCents: 61000, date: '2026-01-20' });

    const ledger = await loadLedger(db);
    expect(booksGapCents(ledger)).toBe(0);
    const feb = computeBudget(ledger, '2026-02');
    expect(feb.buckets[0].carriedCents).toBe(50000 - 480 - 61000);
    expect(feb.leftToAssignCents).toBe(500000 - 12000 - 50000);
  });
});

describe('upgrading data saved by the first version', () => {
  it('keeps every account, bucket, assignment and entry, and gives them the new fields', async () => {
    const db = openTestDb();
    await migrate(db, 1); // the tables as the first version made them

    // Rows written the way the first version wrote them.
    await db.execAsync(`
      INSERT INTO accounts (id, name, kind, joint, opening_cents, opening_date, sort_order, archived)
        VALUES ('a1', 'Main Bank', 'bank', 1, 500000, '2026-01-01', 1, 0),
               ('a2', 'Visa', 'card', 0, -12000, '2026-01-01', 2, 0);
      INSERT INTO buckets (id, name, emoji, sort_order, archived) VALUES ('b1', 'Food', '🍜', 1, 0);
      INSERT INTO assignments (bucket_id, month, cents) VALUES ('b1', '2026-01', 50000);
      INSERT INTO transactions (id, type, date, amount_cents, account_id, to_account_id, bucket_id, payee, note, created_at)
        VALUES ('t1', 'expense', '2026-01-05', 480, 'a1', NULL, 'b1', 'Kopi', '', '2026-01-05T00:30:00.000Z'),
               ('t2', 'transfer', '2026-01-06', 12000, 'a1', 'a2', NULL, 'Card bill', '', '2026-01-06T00:30:00.000Z');
    `);
    const before = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
    expect(before?.user_version).toBe(1);

    await migrate(db); // what happens when the new app opens the old data

    const ledger = await loadLedger(db);
    expect(ledger.accounts.map((a) => [a.id, a.kind, a.openingCents])).toEqual([
      ['a1', 'bank', 500000],
      ['a2', 'card', -12000],
    ]);
    expect(ledger.buckets).toHaveLength(1);
    expect(ledger.assignments).toEqual([{ bucketId: 'b1', month: '2026-01', cents: 50000 }]);
    expect(ledger.txns.map((t) => t.id)).toEqual(['t2', 't1']);
    // Old entries get the new fields, empty.
    for (const txn of ledger.txns) {
      expect(txn).toMatchObject({ whose: null, shares: [], statementDate: null });
    }
    // The sums are the same as before the upgrade.
    expect(booksGapCents(ledger)).toBe(0);
    expect(computeBudget(ledger, '2026-01').leftToAssignCents).toBe(500000 - 12000 - 50000);
  });
});

describe('people, splits, labels and statement ticks', () => {
  const sam: Account = {
    id: 'p-sam', name: 'Sam', kind: 'person', joint: false,
    openingCents: 0, openingDate: PERSON_START, sortOrder: 3, archived: false,
  };
  const jo: Account = { ...sam, id: 'p-jo', name: 'Jo', sortOrder: 4 };
  const dinner: Txn = {
    ...coffee, id: 'txn-dinner', amountCents: 12000, payee: 'Dinner', whose: 'ours',
    shares: [{ personId: sam.id, cents: 4000 }, { personId: jo.id, cents: 3000 }],
  };

  async function dbWithPeople() {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveAccount(db, sam);
    await saveAccount(db, jo);
    await saveBucket(db, food);
    return db;
  }

  it('a person comes back as a person', async () => {
    const db = await dbWithPeople();
    const ledger = await loadLedger(db);
    expect(ledger.accounts.find((a) => a.id === sam.id)).toEqual(sam);
    expect(ledger.accounts.find((a) => a.id === bank.id)?.kind).toBe('bank');
  });

  it('gives back a split bill, its label and its shares exactly as saved', async () => {
    const db = await dbWithPeople();
    await saveTxn(db, dinner);
    expect((await loadLedger(db)).txns).toEqual([dinner]);
  });

  it('saving a split again replaces its shares; it does not pile them up', async () => {
    const db = await dbWithPeople();
    await saveTxn(db, dinner);
    await saveTxn(db, dinner);
    await saveTxn(db, { ...dinner, shares: [{ personId: jo.id, cents: 6000 }] });
    const [saved] = (await loadLedger(db)).txns;
    expect(saved.shares).toEqual([{ personId: jo.id, cents: 6000 }]);
  });

  it('deleting a split bill takes its shares with it', async () => {
    const db = await dbWithPeople();
    await saveTxn(db, dinner);
    await deleteTxn(db, dinner.id);
    expect((await loadLedger(db)).txns).toEqual([]);
    expect(await db.getAllAsync('SELECT * FROM shares', [])).toEqual([]);
    // With the shares gone, the person can be deleted too.
    await expect(deleteAccount(db, sam.id)).resolves.toBeUndefined();
  });

  it('refuses a share of zero, a share for nobody, and deleting a person named in a split', async () => {
    const db = await dbWithPeople();
    await expect(saveTxn(db, { ...dinner, shares: [{ personId: sam.id, cents: 0 }] })).rejects.toThrow();
    await expect(saveTxn(db, { ...dinner, id: 'x', shares: [{ personId: 'nobody', cents: 100 }] })).rejects.toThrow();
    await saveTxn(db, dinner);
    await expect(deleteAccount(db, sam.id)).rejects.toThrow();
  });

  it('refuses a label that is not one the storage knows', async () => {
    const db = await dbWithPeople();
    await expect(saveTxn(db, { ...coffee, whose: 'everyone' as never })).rejects.toThrow();
  });

  it('ticks an entry with the date of its statement line, and unticks it', async () => {
    const db = await dbWithPeople();
    await saveTxn(db, coffee);
    await setStatementDate(db, coffee.id, '2026-01-07');
    expect((await loadLedger(db)).txns[0].statementDate).toBe('2026-01-07');
    await setStatementDate(db, coffee.id, null);
    expect((await loadLedger(db)).txns[0].statementDate).toBeNull();
    await expect(setStatementDate(db, coffee.id, 'last week')).rejects.toThrow();
  });

  it('eraseEverything removes shares too', async () => {
    const db = await dbWithPeople();
    await saveTxn(db, dinner);
    await eraseEverything(db);
    expect(await loadLedger(db)).toEqual({ accounts: [], buckets: [], assignments: [], txns: [], valuations: [] });
    expect(await db.getAllAsync('SELECT * FROM shares', [])).toEqual([]);
  });

  it('keeps the books balanced after a round trip through the database', async () => {
    const db = await dbWithPeople();
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 50000 });
    await saveTxn(db, dinner);
    const ledger = await loadLedger(db);
    expect(booksGapCents(ledger)).toBe(0);
    // The whole S$120 left the bucket. S$70 of it is owed back by Sam and Jo.
    expect(computeBudget(ledger, '2026-01').buckets[0]).toMatchObject({ spentCents: 12000, owedBackCents: 7000 });
  });
});

describe('what an investment account was worth on a day (step 4)', () => {
  const broker: Account = { ...bank, id: 'acc-broker', name: 'Brokerage', kind: 'investment', joint: false, openingCents: 2000000, sortOrder: 3 };
  const value = (id: string, date: string, valueCents: number): Valuation => ({
    id, accountId: broker.id, date, valueCents, createdAt: `${date}T12:00:00.000Z`,
  });
  async function withBroker() {
    const db = await freshDb();
    await saveAccount(db, bank);
    await saveAccount(db, broker);
    return db;
  }

  it('gives back exactly what was saved, newest day first', async () => {
    const db = await withBroker();
    await saveValuation(db, value('v1', '2026-01-10', 2050000));
    await saveValuation(db, value('v2', '2026-01-20', 1990000));
    expect((await loadLedger(db)).valuations).toEqual([value('v2', '2026-01-20', 1990000), value('v1', '2026-01-10', 2050000)]);
  });

  it('a second value for the same account and day replaces the first', async () => {
    const db = await withBroker();
    await saveValuation(db, value('v1', '2026-01-10', 2050000));
    await saveValuation(db, { ...value('v2', '2026-01-10', 2075000), createdAt: '2026-01-10T18:00:00.000Z' });
    const saved = (await loadLedger(db)).valuations;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ date: '2026-01-10', valueCents: 2075000, createdAt: '2026-01-10T18:00:00.000Z' });
  });

  it('deleting one leaves the others', async () => {
    const db = await withBroker();
    await saveValuation(db, value('v1', '2026-01-10', 2050000));
    await saveValuation(db, value('v2', '2026-01-20', 1990000));
    await deleteValuation(db, 'v1');
    expect((await loadLedger(db)).valuations.map((v) => v.id)).toEqual(['v2']);
  });

  it('the database refuses a value below zero, a half cent, a bad date and an account that is not there', async () => {
    const db = await withBroker();
    await expect(saveValuation(db, value('v1', '2026-01-10', -1))).rejects.toThrow();
    await expect(saveValuation(db, value('v2', '2026-01-10', 10.5))).rejects.toThrow();
    await expect(saveValuation(db, value('v3', '10 Jan 2026', 100))).rejects.toThrow();
    await expect(saveValuation(db, { ...value('v4', '2026-01-10', 100), accountId: 'nobody' })).rejects.toThrow();
    expect((await loadLedger(db)).valuations).toEqual([]);
  });

  it('the database refuses to delete an account that has a value', async () => {
    const db = await withBroker();
    await saveValuation(db, value('v1', '2026-01-10', 2050000));
    await expect(deleteAccount(db, broker.id)).rejects.toThrow();
  });

  it('eraseEverything removes values too', async () => {
    const db = await withBroker();
    await saveValuation(db, value('v1', '2026-01-10', 2050000));
    await eraseEverything(db);
    expect(await loadLedger(db)).toEqual({ accounts: [], buckets: [], assignments: [], txns: [], valuations: [] });
  });

  it('upgrading from the version before keeps every row and adds an empty list of values', async () => {
    const db = openTestDb();
    await migrate(db, 3); // the tables as they were before values existed
    await saveAccount(db, bank);
    await saveAccount(db, broker);
    await saveBucket(db, food);
    await setAssignment(db, { bucketId: food.id, month: '2026-01', cents: 30000 });
    await saveTxn(db, coffee);
    const before = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
    expect(before?.user_version).toBe(3);

    await migrate(db); // what happens when the new app opens the old data

    const ledger = await loadLedger(db);
    expect(ledger.accounts.map((a) => a.id)).toEqual([bank.id, broker.id]);
    expect(ledger.txns).toEqual([coffee]);
    expect(ledger.assignments).toEqual([{ bucketId: food.id, month: '2026-01', cents: 30000 }]);
    expect(ledger.valuations).toEqual([]);
    expect(booksGapCents(ledger)).toBe(0);
    // And the new table works on the upgraded data.
    await saveValuation(db, value('v1', '2026-01-10', 2050000));
    expect((await loadLedger(db)).valuations).toHaveLength(1);
  });
});
