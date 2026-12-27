/**
 * THE STORE
 *
 * The one place the screens get data from and send changes to.
 *
 * How it works:
 * 1. When the app opens, it reads everything from the phone's database into
 *    memory. That in-memory copy is called the ledger.
 * 2. Screens read the ledger and let the budget rules work out their numbers.
 * 3. To change something, a screen calls one of the actions below. The action
 *    checks the change, writes it to the database, then reads the ledger
 *    again. So what is on screen always matches what is saved.
 *
 * Every action answers with null when it worked, or one plain sentence
 * saying why it did not. Nothing is ever half-saved.
 */

import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import type { Db } from '../db/db';
import { openDatabase } from '../db/open';
import * as repo from '../db/repo';
import { accountHasHistory, assignmentThatEmpties, bucketHasHistory, computeBudget } from '../engine/budget';
import { monthOf, todayLocal } from '../engine/dates';
import { MAX_CENTS } from '../engine/money';
import {
  checkAccountName, checkBucketName, checkCloseAccount, checkPersonName, checkRemoveValuation, checkTxn,
  checkValuation, tidyTxn,
} from '../engine/rules';
import {
  EMPTY_LEDGER, PERSON_START, type Account, type Bucket, type Ledger, type Txn, type Valuation,
} from '../engine/types';
import { exampleLedger, starterBuckets } from './seed';

/** Makes a new unique id, such as "3f2c…". Used for every new row. */
export function newId(): string {
  return Crypto.randomUUID();
}

/** An action's answer: null means it worked. Text says what went wrong. */
export type Outcome = string | null;

interface Store {
  /** 'loading' while the database opens, then 'ready'. 'error' if it could not open. */
  status: 'loading' | 'ready' | 'error';
  errorMessage: string | null;
  ledger: Ledger;
  /**
   * Today's date on this phone, "YYYY-MM-DD". Screens read it from here and
   * never work it out themselves, so that it moves on at midnight even while
   * the app stays open.
   */
  today: string;
  /** The month the Plan screen is showing, "YYYY-MM". */
  month: string;
  setMonth: (month: string) => void;

  saveAccount: (account: Account) => Promise<Outcome>;
  removeAccount: (accountId: string) => Promise<Outcome>;
  reopenAccount: (accountId: string) => Promise<Outcome>;
  saveBucket: (bucket: Bucket) => Promise<Outcome>;
  removeBucket: (bucketId: string) => Promise<Outcome>;
  assign: (bucketId: string, month: string, cents: number) => Promise<Outcome>;
  saveTxn: (txn: Txn) => Promise<Outcome>;
  removeTxn: (txnId: string) => Promise<Outcome>;
  /** Ticks entries as "seen on a statement", each with the date of the line it matched. */
  tickOnStatement: (ticks: { txnId: string; statementDate: string }[]) => Promise<Outcome>;
  /** Saves what an investment account was worth at the end of a day. A second value for the same day replaces the first. */
  saveValuation: (accountId: string, date: string, valueCents: number) => Promise<Outcome>;
  removeValuation: (valuationId: string) => Promise<Outcome>;
  addStarterBuckets: () => Promise<Outcome>;
  loadExample: () => Promise<Outcome>;
  eraseAll: () => Promise<Outcome>;
}

const StoreContext = createContext<Store | null>(null);

/** Screens call this to reach the store. */
export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside <StoreProvider>');
  return store;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Store['status']>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [ledger, setLedger] = useState<Ledger>(EMPTY_LEDGER);
  const [today, setToday] = useState(() => todayLocal());
  const [month, setMonth] = useState(() => monthOf(todayLocal()));

  // Notice when the day changes: each time the app comes back to the front,
  // and once a minute while it stays open. If the Plan was showing the
  // current month, it moves on to the new month too.
  const todayRef = useRef(today);
  useEffect(() => {
    const refresh = () => {
      const before = todayRef.current;
      const now = todayLocal();
      if (now === before) return;
      todayRef.current = now;
      setToday(now);
      if (monthOf(now) !== monthOf(before)) {
        setMonth((shown) => (shown === monthOf(before) ? monthOf(now) : shown));
      }
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    const timer = setInterval(refresh, 60_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, []);

  // The open database, and the latest ledger for actions to check against.
  const dbRef = useRef<Db | null>(null);
  const ledgerRef = useRef<Ledger>(EMPTY_LEDGER);
  // Changes wait in line here so that two can never run at the same time.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const db = await openDatabase();
        const loaded = await repo.loadLedger(db);
        if (cancelled) return;
        dbRef.current = db;
        ledgerRef.current = loaded;
        setLedger(loaded);
        setStatus('ready');
      } catch (error) {
        if (cancelled) return;
        setErrorMessage(error instanceof Error ? error.message : String(error));
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Runs one change. `work` may answer with a sentence to refuse the change
   * before anything is written. After a successful write, the ledger is read
   * again from the database.
   */
  const change = useCallback((work: (db: Db, current: Ledger) => Promise<Outcome>): Promise<Outcome> => {
    const run = async (): Promise<Outcome> => {
      const db = dbRef.current;
      if (!db) return 'The app is still starting. Try again in a moment.';
      try {
        const refusal = await work(db, ledgerRef.current);
        if (refusal) return refusal;
        const fresh = await repo.loadLedger(db);
        ledgerRef.current = fresh;
        setLedger(fresh);
        return null;
      } catch (error) {
        console.warn('Change failed', error);
        return 'That could not be saved, so nothing was changed. Please try again.';
      }
    };
    const result = queueRef.current.then(run, run);
    queueRef.current = result;
    return result;
  }, []);

  const store = useMemo<Store>(() => {
    const nextSortOrder = (items: { sortOrder: number }[]) =>
      items.reduce((highest, item) => Math.max(highest, item.sortOrder), 0) + 1;

    return {
      status,
      errorMessage,
      ledger,
      today,
      month,
      setMonth,

      saveAccount: (account) =>
        change(async (db, current) => {
          const isPerson = account.kind === 'person';
          const problem = isPerson
            ? checkPersonName(account.name, current, account.id)
            : checkAccountName(account.name, current, account.id);
          if (problem) return problem;
          if (!Number.isInteger(account.openingCents) || Math.abs(account.openingCents) > MAX_CENTS) {
            return 'That amount is not valid.';
          }
          const existing = current.accounts.find((a) => a.id === account.id);
          if (existing && existing.kind !== account.kind && accountHasHistory(current, account.id)) {
            // Changing the type would re-read every past entry under new rules.
            return 'The account type can’t be changed once it has entries.';
          }
          await repo.saveAccount(db, {
            ...account,
            name: account.name.trim(),
            // Only a bank or cash account can be joint.
            joint: account.kind === 'bank' || account.kind === 'cash' ? account.joint : false,
            // A person's tab always starts at zero, with no "as of" day.
            openingCents: isPerson ? 0 : account.openingCents,
            openingDate: isPerson ? PERSON_START : account.openingDate,
            sortOrder: existing ? existing.sortOrder : nextSortOrder(current.accounts),
            // Saving never closes or reopens an account. Those are their own actions.
            archived: existing ? existing.archived : false,
          });
          return null;
        }),

      reopenAccount: (accountId) =>
        change(async (db, current) => {
          const account = current.accounts.find((a) => a.id === accountId);
          if (!account) return 'That account no longer exists.';
          const problem =
            account.kind === 'person'
              ? checkPersonName(account.name, current, account.id)
              : checkAccountName(account.name, current, account.id);
          if (problem) return `${problem} Rename one of them first.`;
          await repo.saveAccount(db, { ...account, archived: false });
          return null;
        }),

      removeAccount: (accountId) =>
        change(async (db, current) => {
          const account = current.accounts.find((a) => a.id === accountId);
          if (!account) return null;
          if (!accountHasHistory(current, accountId)) {
            await repo.deleteAccount(db, accountId); // never used, so it can simply go
            return null;
          }
          const problem = checkCloseAccount(current, accountId);
          if (problem) return problem;
          await repo.saveAccount(db, { ...account, archived: true });
          return null;
        }),

      saveBucket: (bucket) =>
        change(async (db, current) => {
          const problem = checkBucketName(bucket.name, current, bucket.id);
          if (problem) return problem;
          const existing = current.buckets.find((b) => b.id === bucket.id);
          if (existing?.archived) return 'That bucket was removed. Make a new bucket instead.';
          await repo.saveBucket(db, {
            ...bucket,
            name: bucket.name.trim(),
            sortOrder: existing ? existing.sortOrder : nextSortOrder(current.buckets),
            archived: false,
          });
          return null;
        }),

      removeBucket: (bucketId) =>
        change(async (db, current) => {
          const bucket = current.buckets.find((b) => b.id === bucketId);
          if (!bucket) return null;
          if (!bucketHasHistory(current, bucketId)) {
            await repo.deleteBucket(db, bucketId);
            return null;
          }
          // It has history, so it is hidden, not erased. First its money goes
          // back to "Left to assign", so nothing is hidden along with it.
          // Doing this to a bucket that was already removed is safe: it only
          // empties whatever an edited old entry has put back into it.
          const thisMonth = monthOf(todayLocal());
          const cents = assignmentThatEmpties(current, bucketId, thisMonth);
          await db.withTransactionAsync(async () => {
            await repo.setAssignment(db, { bucketId, month: thisMonth, cents });
            // Anything planned for it in later months is released too.
            await repo.clearLaterAssignments(db, bucketId, thisMonth);
            await repo.saveBucket(db, { ...bucket, archived: true });
          });
          return null;
        }),

      assign: (bucketId, assignMonth, cents) =>
        change(async (db, current) => {
          if (!Number.isInteger(cents) || cents < 0 || cents > MAX_CENTS) return 'That amount is not valid.';
          const bucket = current.buckets.find((b) => b.id === bucketId);
          if (!bucket) return 'That bucket no longer exists.';
          if (bucket.archived) return 'That bucket was removed, so nothing can be set aside for it.';
          await repo.setAssignment(db, { bucketId, month: assignMonth, cents });
          return null;
        }),

      saveTxn: (txn) =>
        change(async (db, current) => {
          const tidy = tidyTxn(txn, current);
          const problem = checkTxn(tidy, current);
          if (problem) return problem;
          // The statement tick is never set from a screen's copy of the entry.
          // It is kept only while the facts a statement shows stay the same.
          const before = current.txns.find((t) => t.id === tidy.id);
          const sameOnStatement =
            !!before &&
            before.type === tidy.type &&
            before.date === tidy.date &&
            before.amountCents === tidy.amountCents &&
            before.accountId === tidy.accountId &&
            before.toAccountId === tidy.toAccountId;
          const toSave = { ...tidy, statementDate: sameOnStatement ? before.statementDate : null };
          await db.withTransactionAsync(() => repo.saveTxn(db, toSave));
          return null;
        }),

      removeTxn: (txnId) =>
        change(async (db) => {
          await db.withTransactionAsync(() => repo.deleteTxn(db, txnId));
          return null;
        }),

      tickOnStatement: (ticks) =>
        change(async (db) => {
          await db.withTransactionAsync(async () => {
            for (const tick of ticks) await repo.setStatementDate(db, tick.txnId, tick.statementDate);
          });
          return null;
        }),

      saveValuation: (accountId, date, valueCents) =>
        change(async (db, current) => {
          const valuation: Valuation = {
            id: newId(), accountId, date, valueCents, createdAt: new Date().toISOString(),
          };
          const problem = checkValuation(valuation, current, todayLocal());
          if (problem) return problem;
          await repo.saveValuation(db, valuation);
          return null;
        }),

      removeValuation: (valuationId) =>
        change(async (db, current) => {
          const problem = checkRemoveValuation(current, valuationId);
          if (problem) return problem;
          await repo.deleteValuation(db, valuationId);
          return null;
        }),

      addStarterBuckets: () =>
        change(async (db, current) => {
          const taken = new Set(current.buckets.filter((b) => !b.archived).map((b) => b.name.toLowerCase()));
          const fresh = starterBuckets(newId, nextSortOrder(current.buckets)).filter(
            (b) => !taken.has(b.name.toLowerCase())
          );
          await db.withTransactionAsync(async () => {
            for (const bucket of fresh) await repo.saveBucket(db, bucket);
          });
          return null;
        }),

      loadExample: () =>
        change(async (db, current) => {
          if (current.accounts.length > 0 || current.buckets.length > 0) {
            return 'Example data can only be loaded into an empty app. Erase everything first.';
          }
          const example = exampleLedger(newId, todayLocal());
          await db.withTransactionAsync(async () => {
            for (const account of example.accounts) await repo.saveAccount(db, account);
            for (const bucket of example.buckets) await repo.saveBucket(db, bucket);
            for (const assignment of example.assignments) await repo.setAssignment(db, assignment);
            for (const txn of example.txns) await repo.saveTxn(db, txn);
            for (const valuation of example.valuations) await repo.saveValuation(db, valuation);
          });
          return null;
        }),

      eraseAll: () =>
        change(async (db) => {
          await repo.eraseEverything(db);
          return null;
        }),
    };
  }, [status, errorMessage, ledger, today, month, change]);

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

/** The plan for the month the user is looking at. Recalculated only when something changed. */
export function useMonthBudget() {
  const { ledger, month } = useStore();
  return useMemo(() => computeBudget(ledger, month), [ledger, month]);
}
