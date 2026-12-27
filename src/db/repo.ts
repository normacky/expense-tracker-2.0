/**
 * READING AND WRITING THE FACTS
 *
 * Every read from and write to the database lives in this one file, so there
 * is one place to look when asking "what exactly gets saved?".
 *
 * Saves are "upserts": insert the row, or update it if a row with that id is
 * already there. Saving the same thing twice therefore leaves one row, never
 * two. A double tap on Save cannot create a second expense.
 */

import type {
  Account, AccountKind, Assignment, Bucket, Ledger, Share, Txn, TxnType, Valuation, Whose,
} from '../engine/types';
import type { Db } from './db';

// The database stores true/false as 1/0 and uses snake_case column names.
interface AccountRow {
  id: string; name: string; kind: Exclude<AccountKind, 'person'>; joint: number;
  opening_cents: number; opening_date: string; sort_order: number; archived: number;
  /** 1 for a person's tab. See step 2 in schema.ts for why this is a flag. */
  person: number;
}
interface BucketRow { id: string; name: string; emoji: string; sort_order: number; archived: number }
interface AssignmentRow { bucket_id: string; month: string; cents: number }
interface TxnRow {
  id: string; type: TxnType; date: string; amount_cents: number;
  account_id: string; to_account_id: string | null; bucket_id: string | null;
  payee: string; note: string; foreign_currency: string | null; foreign_cents: number | null;
  created_at: string; whose: string | null; statement_date: string | null;
}
interface ShareRow { txn_id: string; person_id: string; cents: number }
interface ValuationRow { id: string; account_id: string; date: string; value_cents: number; created_at: string }

/**
 * The "whose" label as the app knows it. Storage step 3 turns every old
 * "theirs" into "mine". This does the same for any stray one, so a word the
 * app no longer knows can never reach a screen.
 */
function readWhose(stored: string | null): Whose | null {
  if (stored === null) return null;
  return stored === 'ours' ? 'ours' : 'mine';
}

/** Reads everything. Called when the app opens and after every change. */
export async function loadLedger(db: Db): Promise<Ledger> {
  const accounts = await db.getAllAsync<AccountRow>('SELECT * FROM accounts ORDER BY sort_order, name', []);
  const buckets = await db.getAllAsync<BucketRow>('SELECT * FROM buckets ORDER BY sort_order, name', []);
  const assignments = await db.getAllAsync<AssignmentRow>('SELECT * FROM assignments', []);
  const txns = await db.getAllAsync<TxnRow>('SELECT * FROM transactions ORDER BY date DESC, created_at DESC', []);
  const shareRows = await db.getAllAsync<ShareRow>('SELECT * FROM shares ORDER BY rowid', []);
  const valuations = await db.getAllAsync<ValuationRow>('SELECT * FROM valuations ORDER BY date DESC', []);

  // Group the split-bill shares by the expense they belong to.
  const sharesByTxn = new Map<string, Share[]>();
  for (const row of shareRows) {
    const list = sharesByTxn.get(row.txn_id) ?? [];
    list.push({ personId: row.person_id, cents: row.cents });
    sharesByTxn.set(row.txn_id, list);
  }

  return {
    accounts: accounts.map((r): Account => ({
      id: r.id, name: r.name, kind: r.person === 1 ? 'person' : r.kind, joint: r.joint === 1,
      openingCents: r.opening_cents, openingDate: r.opening_date,
      sortOrder: r.sort_order, archived: r.archived === 1,
    })),
    buckets: buckets.map((r): Bucket => ({
      id: r.id, name: r.name, emoji: r.emoji, sortOrder: r.sort_order, archived: r.archived === 1,
    })),
    assignments: assignments.map((r): Assignment => ({ bucketId: r.bucket_id, month: r.month, cents: r.cents })),
    txns: txns.map((r): Txn => ({
      id: r.id, type: r.type, date: r.date, amountCents: r.amount_cents,
      accountId: r.account_id, toAccountId: r.to_account_id, bucketId: r.bucket_id,
      payee: r.payee, note: r.note,
      foreignCurrency: r.foreign_currency, foreignCents: r.foreign_cents,
      whose: readWhose(r.whose), shares: sharesByTxn.get(r.id) ?? [], statementDate: r.statement_date,
      createdAt: r.created_at,
    })),
    valuations: valuations.map((r): Valuation => ({
      id: r.id, accountId: r.account_id, date: r.date, valueCents: r.value_cents, createdAt: r.created_at,
    })),
  };
}

export async function saveAccount(db: Db, a: Account): Promise<void> {
  // A person's tab is saved as kind 'cash' with the person flag set. See schema.ts, step 2.
  const isPerson = a.kind === 'person';
  await db.runAsync(
    `INSERT INTO accounts (id, name, kind, joint, opening_cents, opening_date, sort_order, archived, person)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       name = excluded.name, kind = excluded.kind, joint = excluded.joint,
       opening_cents = excluded.opening_cents, opening_date = excluded.opening_date,
       sort_order = excluded.sort_order, archived = excluded.archived, person = excluded.person`,
    [
      a.id, a.name, isPerson ? 'cash' : a.kind, a.joint ? 1 : 0, a.openingCents, a.openingDate,
      a.sortOrder, a.archived ? 1 : 0, isPerson ? 1 : 0,
    ]
  );
}

/** Only works for an account with no transactions and no typed values. The database refuses otherwise. */
export async function deleteAccount(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM accounts WHERE id = ?', [id]);
}

export async function saveBucket(db: Db, b: Bucket): Promise<void> {
  await db.runAsync(
    `INSERT INTO buckets (id, name, emoji, sort_order, archived)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       name = excluded.name, emoji = excluded.emoji,
       sort_order = excluded.sort_order, archived = excluded.archived`,
    [b.id, b.name, b.emoji, b.sortOrder, b.archived ? 1 : 0]
  );
}

/** Only works for a bucket with no transactions. The database refuses otherwise. */
export async function deleteBucket(db: Db, id: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM assignments WHERE bucket_id = ?', [id]);
    await db.runAsync('DELETE FROM buckets WHERE id = ?', [id]);
  });
}

/** Sets what one bucket gets in one month. It replaces the old amount; it does not add to it. */
export async function setAssignment(db: Db, a: Assignment): Promise<void> {
  await db.runAsync(
    `INSERT INTO assignments (bucket_id, month, cents) VALUES (?, ?, ?)
     ON CONFLICT (bucket_id, month) DO UPDATE SET cents = excluded.cents`,
    [a.bucketId, a.month, a.cents]
  );
}

/** Sets a bucket's planned amounts to zero in every month after `month`. Used when a bucket is removed. */
export async function clearLaterAssignments(db: Db, bucketId: string, month: string): Promise<void> {
  await db.runAsync('UPDATE assignments SET cents = 0 WHERE bucket_id = ? AND month > ?', [bucketId, month]);
}

/**
 * Saves one entry and its split-bill shares.
 * It makes several writes, so call it inside `db.withTransactionAsync`:
 * then either all of them happen or none.
 */
export async function saveTxn(db: Db, t: Txn): Promise<void> {
  await db.runAsync(
    `INSERT INTO transactions
       (id, type, date, amount_cents, account_id, to_account_id, bucket_id,
        payee, note, foreign_currency, foreign_cents, created_at, whose, statement_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       type = excluded.type, date = excluded.date, amount_cents = excluded.amount_cents,
       account_id = excluded.account_id, to_account_id = excluded.to_account_id,
       bucket_id = excluded.bucket_id, payee = excluded.payee, note = excluded.note,
       foreign_currency = excluded.foreign_currency, foreign_cents = excluded.foreign_cents,
       whose = excluded.whose, statement_date = excluded.statement_date`,
    [
      t.id, t.type, t.date, t.amountCents, t.accountId, t.toAccountId, t.bucketId,
      t.payee, t.note, t.foreignCurrency, t.foreignCents, t.createdAt, t.whose, t.statementDate,
    ]
  );
  // Replace the shares: clear the old ones, then write the current ones.
  await db.runAsync('DELETE FROM shares WHERE txn_id = ?', [t.id]);
  for (const share of t.shares) {
    await db.runAsync('INSERT INTO shares (txn_id, person_id, cents) VALUES (?, ?, ?)', [
      t.id, share.personId, share.cents,
    ]);
  }
}

/** Deletes one entry and its shares. Call it inside `db.withTransactionAsync`. */
export async function deleteTxn(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM shares WHERE txn_id = ?', [id]);
  await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
}

/**
 * Ticks one entry as "seen on a statement" by saving the date of the
 * statement line it matched. Pass null to take the tick off.
 */
export async function setStatementDate(db: Db, txnId: string, statementDate: string | null): Promise<void> {
  await db.runAsync('UPDATE transactions SET statement_date = ? WHERE id = ?', [statementDate, txnId]);
}

/**
 * Saves what an investment account was worth on a day. There is one value
 * per account per day, so a second one for the same day replaces the first.
 */
export async function saveValuation(db: Db, v: Valuation): Promise<void> {
  await db.runAsync(
    `INSERT INTO valuations (id, account_id, date, value_cents, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (account_id, date) DO UPDATE SET
       value_cents = excluded.value_cents, created_at = excluded.created_at`,
    [v.id, v.accountId, v.date, v.valueCents, v.createdAt]
  );
}

export async function deleteValuation(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM valuations WHERE id = ?', [id]);
}

/** Wipes all data. The tables stay; only the rows go. */
export async function eraseEverything(db: Db): Promise<void> {
  await db.withTransactionAsync(async () => {
    // Order matters: rows that point at other rows go first.
    await db.execAsync(
      'DELETE FROM valuations; DELETE FROM shares; DELETE FROM transactions; DELETE FROM assignments; DELETE FROM buckets; DELETE FROM accounts;'
    );
  });
}
