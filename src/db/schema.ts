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

  // Step 2: split bills, "mine / theirs / ours" labels, and statement ticks.
  //
  // This step only ADDS things. No table is rebuilt, so data saved by the
  // first version cannot be harmed by it.
  //
  // A person's tab is stored as a row in "accounts" with person = 1. The
  // first version's rule for "kind" only allows four words, and rebuilding a
  // table that other tables point to is risky. So a tab is saved with
  // kind 'cash' plus this flag, and repo.ts turns that back into 'person'.
  `
  ALTER TABLE accounts ADD COLUMN person INTEGER NOT NULL DEFAULT 0 CHECK (person IN (0, 1));

  ALTER TABLE transactions ADD COLUMN whose TEXT CHECK (whose IN ('mine', 'theirs', 'ours'));
  -- The date of the statement line this entry was matched to. Empty until it is matched.
  ALTER TABLE transactions ADD COLUMN statement_date TEXT
    CHECK (statement_date IS NULL OR statement_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');

  -- "Of this expense, this person owes me this much." One row per person per expense.
  CREATE TABLE shares (
    txn_id    TEXT NOT NULL REFERENCES transactions (id),
    person_id TEXT NOT NULL REFERENCES accounts (id),
    cents     INTEGER NOT NULL
              CHECK (typeof(cents) = 'integer' AND cents BETWEEN 1 AND 99999999999),
    PRIMARY KEY (txn_id, person_id)
  );
  `,

  // Step 3: the "theirs" label is gone (the owner's choice, 27 Dec 2026).
  //
  // An entry saved as "theirs" becomes "mine". Nothing else about it changes:
  // its amount, bucket and account stay, and it is never turned into a debt.
  // (The rule on the column above still allows the old word. That is
  // harmless: the app no longer writes it.)
  `
  UPDATE transactions SET whose = 'mine' WHERE whose = 'theirs';
  `,

  // Step 4: what an investment account was worth on a day (27 Dec 2026).
  //
  // "On 20 Dec my brokerage account was worth S$15,400." You type it in.
  // It is a fact about one day, so it is stored, like an entry. Net worth on
  // any day is worked out from these and from the entries. One value per
  // account per day: typing a second one for the same day replaces the first.
  //
  // This step only ADDS a table. Nothing that was saved before is touched.
  `
  CREATE TABLE valuations (
    id          TEXT PRIMARY KEY NOT NULL,
    account_id  TEXT NOT NULL REFERENCES accounts (id),
    date        TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    value_cents INTEGER NOT NULL
                CHECK (typeof(value_cents) = 'integer' AND value_cents BETWEEN 0 AND 99999999999),
    created_at  TEXT NOT NULL,
    UNIQUE (account_id, date)
  );
  `,
];

/** How many steps this version of the app knows. */
export const SCHEMA_VERSION = MIGRATIONS.length;

/**
 * Brings the database up to date. Safe to run every time the app opens.
 * `upTo` is only for the automatic tests, which use it to build an older
 * database and then check that upgrading it keeps the data.
 */
export async function migrate(db: Db, upTo: number = SCHEMA_VERSION): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  const done = row?.user_version ?? 0;

  if (done > SCHEMA_VERSION) {
    // The data was written by a newer version of the app. Guessing would risk the data.
    throw new Error('This data was saved by a newer version of the app. Please update the app.');
  }
  if (done >= upTo) return;

  // All new steps and the step counter change together, or not at all.
  await db.withTransactionAsync(async () => {
    for (let step = done; step < upTo; step++) {
      await db.execAsync(MIGRATIONS[step]);
    }
    await db.execAsync(`PRAGMA user_version = ${upTo}`);
  });
}
