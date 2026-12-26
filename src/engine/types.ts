/**
 * THE FACTS THE APP STORES
 *
 * Only facts are saved: accounts, buckets, what you set aside, and what
 * happened. Every other number on screen (balances, "left to assign",
 * what carried over) is WORKED OUT from these facts each time. A number that
 * is worked out can never drift out of step with the facts behind it.
 */

/**
 * Where money sits.
 * - cash, bank, card: everyday accounts. Their money is part of the budget.
 * - investment: tracked for net worth only. Its value is NOT money to spend.
 */
export type AccountKind = 'cash' | 'bank' | 'card' | 'investment';

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  /** Shared with someone else. It still counts in full, to match the real bank balance. */
  joint: boolean;
  /**
   * What was in the account on the day it was added.
   * A card that owes S$200 is stored as -20000.
   */
  openingCents: number;
  /** The day it was added, "YYYY-MM-DD". */
  openingDate: string;
  sortOrder: number;
  /** Closed. Hidden from lists, but its history still counts. */
  archived: boolean;
}

/** What money is for: Groceries, Transport, Investing… */
export interface Bucket {
  id: string;
  name: string;
  emoji: string;
  sortOrder: number;
  /** Removed. Hidden from the plan, but its history still counts. */
  archived: boolean;
}

/** "In December I set aside S$500 for Groceries." */
export interface Assignment {
  bucketId: string;
  /** "YYYY-MM" */
  month: string;
  cents: number;
}

export type TxnType = 'expense' | 'income' | 'transfer';

/** One thing that happened to your money. "Txn" is short for transaction. */
export interface Txn {
  id: string;
  type: TxnType;
  /** The day it happened, "YYYY-MM-DD", from the phone's clock. */
  date: string;
  /** Always more than zero. The type says which way the money moved. */
  amountCents: number;
  /** Expense and transfer: the account the money left. Income: the account it reached. */
  accountId: string;
  /** Transfer only: the account the money reached. */
  toAccountId: string | null;
  /**
   * Expense: the bucket it was spent from.
   * Transfer into an investment account: the bucket that paid for it.
   * Otherwise empty.
   */
  bucketId: string | null;
  payee: string;
  note: string;
  /**
   * Room for "paid in another currency" (a later feature): the foreign
   * currency code, such as "JPY", and the amount in that currency's cents.
   * amountCents above is always the home-currency amount.
   */
  foreignCurrency: string | null;
  foreignCents: number | null;
  /** The exact moment it was saved. Used to order entries made on the same day. */
  createdAt: string;
}

/** Everything the app knows. Loaded from the phone's database when the app opens. */
export interface Ledger {
  accounts: Account[];
  buckets: Bucket[];
  assignments: Assignment[];
  txns: Txn[];
}

export const EMPTY_LEDGER: Ledger = { accounts: [], buckets: [], assignments: [], txns: [] };

/** Everyday accounts are in the budget. Investment accounts are not. */
export function isInBudget(account: Pick<Account, 'kind'>): boolean {
  return account.kind !== 'investment';
}
