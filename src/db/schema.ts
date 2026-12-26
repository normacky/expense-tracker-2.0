/**
 * THE TABLES
 *
 * A database is a set of tables, like sheets in a spreadsheet. This file
 * says which tables exist and what each column may hold.
 *
 * The CHECK lines are the database's own safety net. Even if a screen had a
 * bug, the database would refuse a half-cent amount, an expense with no
 * bucket, or a transfer to nowhere.
 *
 * CHANGING THE TABLES LATER
 * Never edit a step that has shipped. Add a new step to the end of
 * MIGRATIONS. The database remembers how many steps it has done and runs
 * only the new ones, so existing data is kept.
 */

import type { Db } from './db';

const MIGRATIONS: string[] = [
  // Step 1: the first version of the app.
  `
  CREATE TABLE accounts (
    id            TEXT PRIMARY KEY NOT NULL,
    name          TEXT NOT NULL CHECK (length(trim(name)) > 0),
    kind          TEXT NOT NULL CHECK (kind IN ('cash', 'bank', 'card', 'investment')),
    joint         INTEGER NOT NULL DEFAULT 0 CHECK (joint IN (0, 1)),
    opening_cents INTEGER NOT NULL DEFAULT 0
                  CHECK (typeof(opening_cents) = 'integer' AND opening_cents BETWEEN -99999999999 AND 99999999999),
    opening_date  TEXT NOT NULL CHECK (opening_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    sort_order    INTEGER NOT NULL DEFAULT 0,
    archived      INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
  );

  CREATE TABLE buckets (
    id         TEXT PRIMARY KEY NOT NULL,
    name       TEXT NOT NULL CHECK (length(trim(name)) > 0),
    emoji      TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    archived   INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
  );

  -- "In this month I set aside this much for this bucket." One row per bucket per month.
  CREATE TABLE assignments (
    bucket_id TEXT NOT NULL REFERENCES buckets (id),
    month     TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
    cents     INTEGER NOT NULL
              CHECK (typeof(cents) = 'integer' AND cents BETWEEN -99999999999 AND 99999999999),
    PRIMARY KEY (bucket_id, month)
  );

  CREATE TABLE transactions (
    id               TEXT PRIMARY KEY NOT NULL,
    type             TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),
    date             TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    amount_cents     INTEGER NOT NULL
                     CHECK (typeof(amount_cents) = 'integer' AND amount_cents BETWEEN 1 AND 99999999999),
    account_id       TEXT NOT NULL REFERENCES accounts (id),
    to_account_id    TEXT REFERENCES accounts (id),
    bucket_id        TEXT REFERENCES buckets (id),
    payee            TEXT NOT NULL DEFAULT '',
    note             TEXT NOT NULL DEFAULT '',
    foreign_currency TEXT,
    foreign_cents    INTEGER,
    created_at       TEXT NOT NULL,
    -- Only a transfer has a second account, and it must be a different one.
    CHECK ((type = 'transfer') = (to_account_id IS NOT NULL)),
    CHECK (to_account_id IS NULL OR to_account_id <> account_id),
    -- An expense always names its bucket. Income never does.
    CHECK (type <> 'expense' OR bucket_id IS NOT NULL),
    CHECK (type <> 'income' OR bucket_id IS NULL),
    -- The two foreign-currency columns are filled together or not at all.
    CHECK ((foreign_currency IS NULL) = (foreign_cents IS NULL))
  );

  CREATE INDEX transactions_by_date ON transactions (date);
  `,
];

/** How many steps this version of the app knows. */
export const SCHEMA_VERSION = MIGRATIONS.length;

/** Brings the database up to date. Safe to run every time the app opens. */
export async function migrate(db: Db): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  const done = row?.user_version ?? 0;

  if (done > SCHEMA_VERSION) {
    // The data was written by a newer version of the app. Guessing would risk the data.
    throw new Error('This data was saved by a newer version of the app. Please update the app.');
  }
  if (done === SCHEMA_VERSION) return;

  // All new steps and the step counter change together, or not at all.
  await db.withTransactionAsync(async () => {
    for (let step = done; step < SCHEMA_VERSION; step++) {
      await db.execAsync(MIGRATIONS[step]);
    }
    await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}
