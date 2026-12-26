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

import type { Account, AccountKind, Assignment, Bucket, Ledger, Txn, TxnType } from '../engine/types';
import type { Db } from './db';

// The database stores true/false as 1/0 and uses snake_case column names.
interface AccountRow {
  id: string; name: string; kind: AccountKind; joint: number;
  opening_cents: number; opening_date: string; sort_order: number; archived: number;
}
interface BucketRow { id: string; name: string; emoji: string; sort_order: number; archived: number }
interface AssignmentRow { bucket_id: string; month: string; cents: number }
interface TxnRow {
  id: string; type: TxnType; date: string; amount_cents: number;
  account_id: string; to_account_id: string | null; bucket_id: string | null;
  payee: string; note: string; foreign_currency: string | null; foreign_cents: number | null;
  created_at: string;
}

/** Reads everything. Called when the app opens and after every change. */
export async function loadLedger(db: Db): Promise<Ledger> {
  const accounts = await db.getAllAsync<AccountRow>('SELECT * FROM accounts ORDER BY sort_order, name', []);
  const buckets = await db.getAllAsync<BucketRow>('SELECT * FROM buckets ORDER BY sort_order, name', []);
  const assignments = await db.getAllAsync<AssignmentRow>('SELECT * FROM assignments', []);
  const txns = await db.getAllAsync<TxnRow>('SELECT * FROM transactions ORDER BY date DESC, created_at DESC', []);

  return {
    accounts: accounts.map((r): Account => ({
      id: r.id, name: r.name, kind: r.kind, joint: r.joint === 1,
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
      createdAt: r.created_at,
    })),
  };
}

export async function saveAccount(db: Db, a: Account): Promise<void> {
  await db.runAsync(
    `INSERT INTO accounts (id, name, kind, joint, opening_cents, opening_date, sort_order, archived)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       name = excluded.name, kind = excluded.kind, joint = excluded.joint,
       opening_cents = excluded.opening_cents, opening_date = excluded.opening_date,
       sort_order = excluded.sort_order, archived = excluded.archived`,
    [a.id, a.name, a.kind, a.joint ? 1 : 0, a.openingCents, a.openingDate, a.sortOrder, a.archived ? 1 : 0]
  );
}

/** Only works for an account with no transactions. The database refuses otherwise. */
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

export async function saveTxn(db: Db, t: Txn): Promise<void> {
  await db.runAsync(
    `INSERT INTO transactions
       (id, type, date, amount_cents, account_id, to_account_id, bucket_id,
        payee, note, foreign_currency, foreign_cents, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       type = excluded.type, date = excluded.date, amount_cents = excluded.amount_cents,
       account_id = excluded.account_id, to_account_id = excluded.to_account_id,
       bucket_id = excluded.bucket_id, payee = excluded.payee, note = excluded.note,
       foreign_currency = excluded.foreign_currency, foreign_cents = excluded.foreign_cents`,
    [
      t.id, t.type, t.date, t.amountCents, t.accountId, t.toAccountId, t.bucketId,
      t.payee, t.note, t.foreignCurrency, t.foreignCents, t.createdAt,
    ]
  );
}

export async function deleteTxn(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
}

/** Wipes all data. The tables stay; only the rows go. */
export async function eraseEverything(db: Db): Promise<void> {
  await db.withTransactionAsync(async () => {
    // Order matters: rows that point at other rows go first.
    await db.execAsync('DELETE FROM transactions; DELETE FROM assignments; DELETE FROM buckets; DELETE FROM accounts;');
  });
}
