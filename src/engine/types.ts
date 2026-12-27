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
 * - person: someone you split bills with. Their "tab" is a running total.
 *   Above zero, they owe you. That money is NOT in the plan until they pay
 *   (rules 7 and 8 in budget.ts). Below zero, you owe them, which works like
 *   a card.
 */
export type AccountKind = 'cash' | 'bank' | 'card' | 'investment' | 'person';

/**
 * A person's tab has no starting balance and no "as of" day, so it uses this
 * fixed early day. Entries with a person can then carry any date.
 */
export const PERSON_START = '2000-01-01';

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

/**
 * A label for whose spending an entry is: yours, or shared.
 * (There was a third label, "theirs". The owner removed it on 27 Dec 2026.
 * A bill that is all for someone else is now a split where they owe all of it.)
 */
export type Whose = 'mine' | 'ours';

/** One other person's part of a bill you paid. They owe you this much. */
export interface Share {
  /** The person's tab (an account of kind 'person'). */
  personId: string;
  /** Always more than zero. */
  cents: number;
}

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
   * Paid in another currency (see currency.ts): the currency's code, such as
   * "JPY", and the amount in that currency's smallest unit (cents for US
   * dollars, whole yen for yen). Both are empty for an ordinary entry.
   * amountCents above is always the home-currency amount. The budget only
   * ever uses that one.
   */
  foreignCurrency: string | null;
  foreignCents: number | null;
  /**
   * Whose spending this is. Empty means "not chosen": the app then goes by
   * the account (a joint account counts as "ours", any other as "mine").
   */
  whose: Whose | null;
  /**
   * A split bill: the parts of this expense that other people owe you.
   * Your own share is the amount minus all of these. Empty for a normal entry.
   */
  shares: Share[];
  /**
   * Set once this entry was matched to a line on a bank or card statement:
   * the date printed on that line. Empty until then.
   * Keeping the date (not just a yes) means one entry can never vouch for a
   * second, different line on a later statement.
   */
  statementDate: string | null;
  /** The exact moment it was saved. Used to order entries made on the same day. */
  createdAt: string;
}

/** Everything the app knows. Loaded from the phone's database when the app opens. */
/**
 * "On 20 Dec my brokerage account was worth S$15,400."
 *
 * An investment's value goes up and down by itself, so the app cannot work
 * it out from what you put in. You look it up and type it in. That makes it
 * a fact about one day, like an entry, and it is stored. There is at most
 * one per account per day.
 */
export interface Valuation {
  id: string;
  accountId: string;
  /** The day the value is for, "YYYY-MM-DD". It is the value at the END of that day. */
  date: string;
  valueCents: number;
  createdAt: string;
}

export interface Ledger {
  accounts: Account[];
  buckets: Bucket[];
  assignments: Assignment[];
  txns: Txn[];
  /** What investment accounts were worth on the days you updated them. */
  valuations: Valuation[];
}

export const EMPTY_LEDGER: Ledger = { accounts: [], buckets: [], assignments: [], txns: [], valuations: [] };

/**
 * Everyday accounts and people's tabs follow the budget's rules. Investment
 * accounts do not. One exception is handled in budget.ts, not here: rules 7
 * and 8 keep money others owe you out of the plan until they pay.
 */
export function isInBudget(account: Pick<Account, 'kind'>): boolean {
  return account.kind !== 'investment';
}

/** True for a person's tab. */
export function isPerson(account: Pick<Account, 'kind'> | undefined): boolean {
  return account?.kind === 'person';
}

/** The parts of an expense that other people owe, added up. */
export function sharesTotal(txn: Pick<Txn, 'shares'>): number {
  return txn.shares.reduce((sum, share) => sum + share.cents, 0);
}
