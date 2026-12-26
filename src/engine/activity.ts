/**
 * THE ACTIVITY LIST
 *
 * Turns stored transactions into rows ready to show, newest first, and
 * searches them. One search box covers every account, investment accounts
 * included.
 */

import { centsToInput } from './money';
import type { Ledger, Txn } from './types';

export interface ActivityRow {
  txn: Txn;
  /** The main line: the payee, or a sensible stand-in when none was typed. */
  title: string;
  /** The small line under it: bucket and account. */
  detail: string;
  /** The bucket's emoji, or a symbol for income and transfers. */
  emoji: string;
  /** Minus for money out, plus for money in, zero-sign for transfers. */
  signedCents: number;
}

export interface DayGroup {
  date: string;
  rows: ActivityRow[];
}

function describe(txn: Txn, ledger: Ledger): ActivityRow {
  const account = ledger.accounts.find((a) => a.id === txn.accountId);
  const toAccount = ledger.accounts.find((a) => a.id === txn.toAccountId);
  const bucket = ledger.buckets.find((b) => b.id === txn.bucketId);
  const accountName = account?.name ?? 'Unknown account';

  if (txn.type === 'expense') {
    return {
      txn,
      title: txn.payee || bucket?.name || 'Expense',
      detail: [bucket?.name, accountName].filter(Boolean).join(' · '),
      emoji: bucket?.emoji ?? '🧾',
      signedCents: -txn.amountCents,
    };
  }
  if (txn.type === 'income') {
    return {
      txn,
      title: txn.payee || 'Income',
      detail: accountName,
      emoji: '💰',
      signedCents: txn.amountCents,
    };
  }
  const route = `${accountName} → ${toAccount?.name ?? 'Unknown account'}`;
  return {
    txn,
    title: txn.payee || 'Transfer',
    detail: bucket ? `${route} · ${bucket.name}` : route,
    emoji: bucket?.emoji ?? '🔁',
    signedCents: 0,
  };
}

/** Does this row match every word typed in the search box? */
function matches(row: ActivityRow, words: string[]): boolean {
  const haystack = [
    row.title,
    row.detail,
    row.txn.payee,
    row.txn.note,
    row.txn.date,
    centsToInput(row.txn.amountCents),
  ]
    .join(' ')
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** All transactions as rows, newest first, filtered by the search text. */
export function activityRows(ledger: Ledger, search: string = ''): ActivityRow[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return ledger.txns
    .map((txn) => describe(txn, ledger))
    .filter((row) => matches(row, words))
    .sort(
      (a, b) => b.txn.date.localeCompare(a.txn.date) || b.txn.createdAt.localeCompare(a.txn.createdAt)
    );
}

/** Groups rows that are already sorted newest-first into one group per day. */
export function groupByDay(rows: ActivityRow[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === row.txn.date) last.rows.push(row);
    else groups.push({ date: row.txn.date, rows: [row] });
  }
  return groups;
}
