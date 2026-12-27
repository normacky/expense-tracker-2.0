/**
 * THE ACTIVITY LIST
 *
 * Turns stored transactions into rows ready to show, newest first, and
 * searches them. One search box covers every account, investment accounts
 * included.
 */

import { budgetEffect } from './budget';
import { currencyOf, formatForeign } from './currency';
import { centsToInput, formatCents } from './money';
import { isPerson, sharesTotal, type Ledger, type Txn, type Whose } from './types';
import { whoseLabel, whoseOf } from './whose';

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
  /** Mine or ours. Only set on entries that are your own spending from a bucket. */
  whose: Whose | null;
  /** Extra words the search box should find: people in a split, and the label. */
  searchWords: string;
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

  // The label only applies to entries that spend from a bucket.
  const spends = budgetEffect(txn, new Map(ledger.accounts.map((a) => [a.id, a]))).kind === 'spend';
  const whose = spends ? whoseOf(txn, ledger.accounts) : null;
  const people = txn.shares.map((share) => ledger.accounts.find((a) => a.id === share.personId)?.name ?? '');
  // An entry paid in another currency shows that amount too, and the search box finds it by code or name.
  const foreign = txn.foreignCurrency && txn.foreignCents ? formatForeign(txn.foreignCents, txn.foreignCurrency) : null;
  const searchWords = [
    whose ? whoseLabel(whose) : '',
    people.length > 0 ? 'split' : '',
    ...people,
    foreign ?? '',
    currencyOf(txn.foreignCurrency)?.name ?? '',
  ].join(' ');

  if (txn.type === 'expense') {
    const owedByOthers = sharesTotal(txn);
    return {
      txn,
      title: txn.payee || bucket?.name || 'Expense',
      detail: [
        bucket?.name,
        foreign,
        // On a split bill, your share comes before the account, so a narrow screen never cuts it off.
        owedByOthers >= txn.amountCents
          ? `${people.join(' and ')} ${people.length === 1 ? 'owes' : 'owe'} all`
          : owedByOthers > 0
            ? `your share ${formatCents(txn.amountCents - owedByOthers)}`
            : null,
        // A friend paid and you owe them your share.
        isPerson(account) ? `${accountName} paid` : accountName,
      ]
        .filter(Boolean)
        .join(' · '),
      emoji: bucket?.emoji ?? '🧾',
      signedCents: -txn.amountCents,
      whose,
      searchWords,
    };
  }
  if (txn.type === 'income') {
    return {
      txn,
      title: txn.payee || 'Income',
      detail: foreign ? `${foreign} · ${accountName}` : accountName,
      emoji: '💰',
      signedCents: txn.amountCents,
      whose,
      searchWords,
    };
  }
  const toName = toAccount?.name ?? 'Unknown account';
  const route = `${accountName} → ${toName}`;
  // Money moving between you and a person is a payback, one way or the other.
  const paybackTitle =
    isPerson(account) && !isPerson(toAccount)
      ? `${accountName} paid you back`
      : !isPerson(account) && isPerson(toAccount)
        ? `You paid ${toName}`
        : null;
  return {
    txn,
    title: txn.payee || paybackTitle || 'Transfer',
    detail: bucket ? `${route} · ${bucket.name}` : route,
    emoji: bucket?.emoji ?? (paybackTitle ? '🤝' : '🔁'),
    signedCents: 0,
    whose,
    searchWords,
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
    row.searchWords,
  ]
    .join(' ')
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/**
 * All transactions as rows, newest first, filtered by the search text.
 * Pass `whose` to keep only the entries under one label.
 */
export function activityRows(ledger: Ledger, search: string = '', whose: Whose | null = null): ActivityRow[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return ledger.txns
    .map((txn) => describe(txn, ledger))
    .filter((row) => (whose ? row.whose === whose : true))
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
