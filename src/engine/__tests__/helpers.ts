/**
 * Small builders so each test can say only what matters to it.
 * (Files in __tests__ folders are never part of the app itself.)
 */
import { PERSON_START, type Account, type AccountKind, type Assignment, type Bucket, type Ledger, type Txn } from '../types';

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${++counter}`;

export function account(kind: AccountKind, openingCents = 0, extra: Partial<Account> = {}): Account {
  return {
    id: nextId('acc'),
    name: `${kind} account`,
    kind,
    joint: false,
    openingCents,
    openingDate: '2026-01-01',
    sortOrder: counter,
    archived: false,
    ...extra,
  };
}

/** A person you split bills with. Their tab starts at zero. */
export function person(name: string): Account {
  return account('person', 0, { name, openingDate: PERSON_START });
}

/** An expense you paid where other people owe you part of it. */
export function splitExpense(
  from: Account, b: Bucket, date: string, amountCents: number, owed: [person: Account, cents: number][]
): Txn {
  return { ...expense(from, b, date, amountCents), shares: owed.map(([p, cents]) => ({ personId: p.id, cents })) };
}

export function bucket(name: string, extra: Partial<Bucket> = {}): Bucket {
  return { id: nextId('bkt'), name, emoji: '🪣', sortOrder: counter, archived: false, ...extra };
}

export function assign(b: Bucket, month: string, cents: number): Assignment {
  return { bucketId: b.id, month, cents };
}

function txn(fields: Partial<Txn> & Pick<Txn, 'type' | 'date' | 'amountCents' | 'accountId'>): Txn {
  return {
    id: nextId('txn'),
    toAccountId: null,
    bucketId: null,
    payee: '',
    note: '',
    foreignCurrency: null,
    foreignCents: null,
    whose: null,
    shares: [],
    statementDate: null,
    createdAt: `${fields.date}T12:00:00.000Z`,
    ...fields,
  };
}

export function expense(from: Account, b: Bucket, date: string, amountCents: number, payee = ''): Txn {
  return txn({ type: 'expense', date, amountCents, accountId: from.id, bucketId: b.id, payee });
}

export function income(to: Account, date: string, amountCents: number, payee = ''): Txn {
  return txn({ type: 'income', date, amountCents, accountId: to.id, payee });
}

export function transfer(from: Account, to: Account, date: string, amountCents: number, b?: Bucket): Txn {
  return txn({
    type: 'transfer',
    date,
    amountCents,
    accountId: from.id,
    toAccountId: to.id,
    bucketId: b ? b.id : null,
  });
}

export function ledger(parts: Partial<Ledger>): Ledger {
  return { accounts: [], buckets: [], assignments: [], txns: [], valuations: [], ...parts };
}
