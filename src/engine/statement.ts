/**
 * CHECKING A STATEMENT
 *
 * You download a statement from your bank or card as a CSV file. This file
 * reads its lines, then matches each line to an entry in the app.
 *
 * It answers three questions:
 * - Which statement lines have an entry? (matched)
 * - Which statement lines have NO entry? (missing from the app)
 * - Which entries are NOT on the statement? (extra in the app)
 *
 * TWO THINGS A FILE CANNOT ALWAYS SAY BY ITSELF
 * - "03/04/2026": 3 April or 4 March? If no date in the file has a number
 *   above 12 in it, the file does not settle it, and the screen asks.
 * - One "Amount" column: is a plus money in, or money out? A card statement
 *   often shows spending as a plus. So the screen asks.
 * Guessing either would put entries in the wrong month or flip their sign.
 *
 * The statement is read on the phone and is not saved anywhere.
 */

import { accountBalanceOn } from './budget';
import { HOME_CURRENCY, parseCents } from './money';
import { findDate, type DateOrder } from './read-date';
import type { Ledger, Txn } from './types';

/** One line of the statement, as the account sees it. */
export interface StatementLine {
  /** The line's position in the file, starting at 1. */
  row: number;
  date: string;
  description: string;
  /** Above zero: money came in. Below zero: money went out. */
  cents: number;
}

/** In a single Amount column, does a plus amount mean money in, or money out? */
export type PlusMeans = 'in' | 'out';

export interface StatementReading {
  /** One plain sentence when the file could not be read at all. Otherwise null. */
  problem: string | null;
  lines: StatementLine[];
  /** Rows that looked like entries but could not be read, so they were left out. */
  skippedRows: number;
  /** True when the dates do not show whether the day or the month comes first. */
  dateOrderUnclear: boolean;
  /** True when the file has one amount column and no marks saying which way is which. */
  plusMeansUnclear: boolean;
  /** A date from the file that can be read two ways, to show in the question. */
  exampleDate: string | null;
  /**
   * The first line whose amount has no in/out mark, exactly as the file
   * wrote it, to show in the "money in or money out?" question.
   */
  exampleAmount: { description: string; writtenCents: number } | null;
}

interface Columns {
  firstDataRow: number;
  date: number;
  description: number[];
  amount: number | null;
  moneyOut: number | null;
  moneyIn: number | null;
  /** A column that only says DR or CR. */
  sign: number | null;
}

const OUT_HEADER = /debit|withdraw|paid out|money out|outflow|payments?$|spent|\bdr\b/;
const IN_HEADER = /credit|deposit|paid in|money in|inflow|receipts?$|\bcr\b/;
const AMOUNT_HEADER = /amount|amt/;
const TEXT_HEADER = /description|details|particulars|narrative|merchant|payee|reference|remarks|memo|transaction$/;

/** Finds a column that only says which way each line runs: DR / CR, or Debit / Credit. */
function findSignColumn(rows: string[][], firstDataRow: number, skip: (number | null)[]): number | null {
  const width = Math.max(0, ...rows.map((row) => row.length));
  for (let c = 0; c < width; c++) {
    if (skip.includes(c)) continue;
    const cells = rows.slice(firstDataRow).map((row) => row[c] ?? '').filter((cell) => cell !== '');
    const marks = cells.filter((cell) => readSignCell(cell) !== null).length;
    if (marks > 0 && marks / cells.length >= 0.8) return c;
  }
  return null;
}

/** Finds the row of column names and works out which column is which. */
function findColumnsByHeader(rows: string[][]): Columns | null {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const names = rows[r].map((cell) => cell.toLowerCase().trim());
    const dateColumns = names.map((name, i) => (name.includes('date') ? i : -1)).filter((i) => i >= 0);
    if (dateColumns.length === 0) continue;

    // "Transaction date" is the day you paid. Prefer it over the day the bank posted it.
    const date =
      dateColumns.find((i) => /trans|txn|^date$/.test(names[i])) ?? dateColumns[0];

    let moneyOut: number | null = null;
    let moneyIn: number | null = null;
    let sign: number | null = null;
    const amounts: number[] = [];
    const description: number[] = [];

    names.forEach((name, i) => {
      if (dateColumns.includes(i) || name.includes('balance')) return;
      const out = OUT_HEADER.test(name);
      const into = IN_HEADER.test(name);
      if (out && into) sign ??= i; // a "Debit/Credit" or "DR/CR" column
      else if (out) moneyOut ??= i;
      else if (into) moneyIn ??= i;
      else if (AMOUNT_HEADER.test(name)) amounts.push(i);
      else if (TEXT_HEADER.test(name)) description.push(i);
    });

    // With several amount columns, take the one in the home currency. Never a "foreign amount" one.
    const home = HOME_CURRENCY.code.toLowerCase();
    const usable = amounts.filter((i) => !/foreign|original|fx/.test(names[i]));
    const amount = usable.find((i) => names[i].includes(home) || names[i].includes('s$')) ?? usable[0] ?? null;

    if (amount === null && moneyOut === null && moneyIn === null) continue;
    // A column such as "Type" that holds DEBIT or CREDIT on every line.
    if (amount !== null && sign === null) {
      sign = findSignColumn(rows, r + 1, [date, amount, ...description.filter((c) => !names[c].includes('type'))]);
    }
    return { firstDataRow: r + 1, date, description: description.filter((c) => c !== sign), amount, moneyOut, moneyIn, sign };
  }
  return null;
}

/**
 * For a file with no row of column names: tell the columns apart by what is
 * in them. Returns 'unclear' when more than one column looks like amounts,
 * because nothing says which is money out, money in or the balance.
 */
function findColumnsByContent(rows: string[][], today: string): Columns | 'unclear' | null {
  const width = Math.max(0, ...rows.map((row) => row.length));
  let date: number | null = null;
  const money: number[] = [];
  const text: number[] = [];

  for (let c = 0; c < width; c++) {
    const cells = rows.map((row) => row[c] ?? '').filter((cell) => cell !== '');
    if (cells.length === 0) continue;
    const dates = cells.filter((cell) => findDate(cell, { order: 'dmy', today, wholeText: true })).length;
    // Money is written with cents: "12.50". A bare number such as "000123" is more likely a reference.
    const amounts = cells.filter((cell) => /[.,]\d{2}\)?\s*[A-Za-z]{0,3}$/.test(cell) && readAmount(cell) !== null).length;
    if (dates / cells.length > 0.6) date ??= c;
    else if (amounts / cells.length > 0.6) money.push(c);
    else text.push(c);
  }
  if (date === null || money.length === 0) return null;
  if (money.length > 1) return 'unclear';
  const sign = findSignColumn(rows, 0, [date, money[0]]);
  return {
    firstDataRow: 0, date, description: text.filter((c) => c !== sign), amount: money[0],
    moneyOut: null, moneyIn: null, sign,
  };
}

interface ReadAmount {
  /** Signed, as written. */
  cents: number;
  /** 'out' or 'in' when the cell carries a DR or CR mark. Otherwise null. */
  marked: PlusMeans | null;
}

// A currency written before or after the number: "S$ 12.50", "SGD12.50", "12.50 SGD".
const CURRENCY_CODE = '(?:SGD|USD|MYR|EUR|GBP|JPY|AUD|HKD|CNY|RMB|THB|IDR|INR|KRW|TWD|NZD|CAD|CHF|PHP|VND)';
const CURRENCY_BEFORE = new RegExp(`^(?:S\\$|US\\$|RM|${CURRENCY_CODE}|[$£€¥])\\s*`, 'i');
const CURRENCY_AFTER = new RegExp(`\\s*${CURRENCY_CODE}$`, 'i');

/**
 * Reads an amount cell: "1,234.50", "-12.50", "(12.50)", "S$ 12.50", "12.50 CR".
 * Brackets and a minus sign both mean a minus amount. Anything else in the
 * cell (a date, a word, a reference) makes it "not an amount".
 */
export function readAmount(cell: string): ReadAmount | null {
  let text = cell.trim();
  if (text === '') return null;

  let marked: PlusMeans | null = null;
  const mark = /^(.*[\d)])\s*(cr|dr)\.?$/i.exec(text);
  if (mark) {
    marked = mark[2].toLowerCase() === 'cr' ? 'in' : 'out';
    text = mark[1].trim();
  }

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  // A sign can sit before or after the currency: "-S$12.50" or "S$-12.50".
  const takeSign = () => {
    const sign = /^([-−+])\s*/.exec(text);
    if (!sign) return;
    if (sign[1] !== '+') negative = !negative;
    text = text.slice(sign[0].length);
  };
  takeSign();
  text = text.replace(CURRENCY_BEFORE, '').replace(CURRENCY_AFTER, '');
  takeSign();
  // Some banks put the minus at the end: "12.50-".
  if (/\d[-−]$/.test(text)) {
    negative = !negative;
    text = text.slice(0, -1);
  }
  // "1.234,56" is the continental way of writing 1,234.56.
  if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');

  const cents = parseCents(text);
  if (cents === null) return null;
  return { cents: negative ? -cents : cents, marked };
}

function readSignCell(cell: string): PlusMeans | null {
  const text = cell.trim().toLowerCase();
  if (/^(dr|d|debit)$/.test(text)) return 'out';
  if (/^(cr|c|credit)$/.test(text)) return 'in';
  return null;
}

/**
 * Reads the rows of a statement file into lines.
 * `dateOrder` and `plusMeans` are the user's answers, or null if not asked yet.
 * When either is still unclear, the lines are read with a first guess
 * (day first; plus means money in) and the reading says so.
 */
export function readStatement(
  rows: string[][],
  options: { dateOrder: DateOrder | null; plusMeans: PlusMeans | null; today: string }
): StatementReading {
  const empty = {
    lines: [], skippedRows: 0, dateOrderUnclear: false, plusMeansUnclear: false, exampleDate: null, exampleAmount: null,
  };
  if (rows.length === 0) return { ...empty, problem: 'The file is empty.' };

  const columns = findColumnsByHeader(rows) ?? findColumnsByContent(rows, options.today);
  if (columns === 'unclear') {
    return {
      ...empty,
      problem:
        'This file has no row of column names and more than one column of amounts, so I can’t tell which is which. Add a first line such as: Date,Description,Withdrawals,Deposits,Balance',
    };
  }
  if (!columns) {
    return { ...empty, problem: 'I couldn’t find a date column and an amount column in this file.' };
  }

  // First pass: what do the dates themselves prove about day-first or month-first?
  let provesDmy = false;
  let provesMdy = false;
  let exampleDate: string | null = null;
  for (let r = columns.firstDataRow; r < rows.length; r++) {
    const cell = rows[r][columns.date] ?? '';
    const found = findDate(cell, { order: 'dmy', today: options.today, wholeText: true });
    if (found?.numbers === 'dmy') provesDmy = true;
    if (found?.numbers === 'mdy') provesMdy = true;
    if (found?.numbers === 'either') exampleDate ??= cell;
  }
  // A date with a number above 12 reads only one way, whatever else is in the file.
  // The question is about the OTHER dates, the ones that read two ways. The file
  // settles those only when every clear date in it runs the same way.
  const proven: DateOrder | null = provesDmy && !provesMdy ? 'dmy' : provesMdy && !provesDmy ? 'mdy' : null;
  const dateOrderUnclear = exampleDate !== null && proven === null && options.dateOrder === null;
  const order: DateOrder = proven ?? options.dateOrder ?? 'dmy';

  const lines: StatementLine[] = [];
  let skippedRows = 0;
  let unmarkedSingleAmounts = 0;
  let exampleAmount: StatementReading['exampleAmount'] = null;
  const describe = (row: string[]) =>
    columns.description
      .map((c) => row[c] ?? '')
      .filter((text) => text !== '')
      .join(' ')
      .replace(/\s+/g, ' ');

  for (let r = columns.firstDataRow; r < rows.length; r++) {
    const row = rows[r];
    const date = findDate(row[columns.date] ?? '', { order, today: options.today, wholeText: true })?.date ?? null;

    let cents: number | null = null;
    if (columns.moneyOut !== null || columns.moneyIn !== null) {
      // Two columns: one for money out, one for money in.
      const out = columns.moneyOut !== null ? readAmount(row[columns.moneyOut] ?? '') : null;
      const into = columns.moneyIn !== null ? readAmount(row[columns.moneyIn] ?? '') : null;
      if (out || into) cents = Math.abs(into?.cents ?? 0) - Math.abs(out?.cents ?? 0);
    } else if (columns.amount !== null) {
      const amount = readAmount(row[columns.amount] ?? '');
      if (amount) {
        const marked = amount.marked ?? (columns.sign !== null ? readSignCell(row[columns.sign] ?? '') : null);
        if (marked) {
          cents = marked === 'in' ? Math.abs(amount.cents) : -Math.abs(amount.cents);
        } else {
          unmarkedSingleAmounts++;
          if (date !== null && amount.cents !== 0) {
            exampleAmount ??= { description: describe(row), writtenCents: amount.cents };
          }
          cents = (options.plusMeans ?? 'in') === 'in' ? amount.cents : -amount.cents;
        }
      }
    }

    // A row with neither a date nor an amount is a heading or a blank. Ignore it quietly.
    if (date === null && cents === null) continue;
    // A row with only one of the two looked like an entry but could not be read.
    if (date === null || cents === null) {
      skippedRows++;
      continue;
    }
    if (cents === 0) continue;

    lines.push({ row: r + 1, date, description: describe(row), cents });
  }

  if (lines.length === 0) {
    return { ...empty, skippedRows, problem: 'I couldn’t read any entries from this file.' };
  }
  return {
    problem: null,
    lines,
    skippedRows,
    dateOrderUnclear,
    plusMeansUnclear: unmarkedSingleAmounts > 0 && options.plusMeans === null,
    exampleDate,
    exampleAmount,
  };
}

/** The number of days between two "YYYY-MM-DD" dates. */
function daysBetween(a: string, b: string): number {
  const toDay = (date: string) => {
    const [year, month, day] = date.split('-').map(Number);
    return Math.round(Date.UTC(year, month - 1, day) / 86_400_000);
  };
  return Math.abs(toDay(a) - toDay(b));
}

/** What one entry does to one account: a plus or minus amount, or null if it does not touch it. */
export function effectOnAccount(txn: Txn, accountId: string): number | null {
  if (txn.type === 'income') return txn.accountId === accountId ? txn.amountCents : null;
  if (txn.type === 'expense') return txn.accountId === accountId ? -txn.amountCents : null;
  if (txn.accountId === accountId) return -txn.amountCents;
  if (txn.toAccountId === accountId) return txn.amountCents;
  return null;
}

export interface StatementMatch {
  matched: { line: StatementLine; txn: Txn; daysApart: number }[];
  /** On the statement, but no entry in the app. */
  missing: StatementLine[];
  /** In the app, dated inside the statement's dates, but not on the statement. */
  extra: Txn[];
  /** Lines dated before the account's start day. Its starting balance already includes them. */
  beforeStart: StatementLine[];
  /** The first and last day on the statement. */
  from: string;
  to: string;
}

/**
 * A card payment often shows on the statement a few days after you paid.
 * So a line and an entry may be up to this many days apart and still match.
 */
export const MATCH_DAYS = 8;

/**
 * Matches statement lines to the app's entries for one account.
 *
 * - The amount must be the same to the cent, in the same direction.
 * - The dates may differ by up to MATCH_DAYS days.
 * - EVERY MATCH IS ONE TO ONE. Two S$4.20 coffees on the statement need two
 *   S$4.20 entries. One entry can never vouch for both.
 * - AN ENTRY TICKED ON AN EARLIER STATEMENT STAYS WITH ITS OWN LINE. It only
 *   matches a line with the very date it was ticked against. So last
 *   month's ticked coffee cannot hide a new, un-entered coffee this month.
 * - Among lines and entries of the same amount, the earliest line takes the
 *   earliest entry that is close enough. Going in date order like this finds
 *   the most pairs that can be made.
 */
export function matchStatement(lines: StatementLine[], ledger: Ledger, accountId: string): StatementMatch {
  const account = ledger.accounts.find((a) => a.id === accountId);
  const startDay = account?.openingDate ?? '0000-01-01';
  const inRange = lines.filter((line) => line.date >= startDay);
  const beforeStart = lines.filter((line) => line.date < startDay);

  const dates = lines.map((line) => line.date).sort();
  const from = dates[0] ?? '';
  const to = dates[dates.length - 1] ?? '';

  const byDate = (a: { txn: Txn }, b: { txn: Txn }) =>
    a.txn.date.localeCompare(b.txn.date) ||
    a.txn.createdAt.localeCompare(b.txn.createdAt) ||
    a.txn.id.localeCompare(b.txn.id);
  const entries = ledger.txns
    .map((txn) => ({ txn, cents: effectOnAccount(txn, accountId) }))
    .filter((entry): entry is { txn: Txn; cents: number } => entry.cents !== null)
    .sort(byDate);
  const sortedLines = [...inRange].sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row);

  const usedLines = new Set<number>();
  const usedTxns = new Set<string>();
  const matched: StatementMatch['matched'] = [];
  const pair = (line: StatementLine, txn: Txn) => {
    usedLines.add(line.row);
    usedTxns.add(txn.id);
    matched.push({ line, txn, daysApart: daysBetween(line.date, txn.date) });
  };

  // First, entries that were ticked before: each goes back to the line with the date it was ticked against.
  for (const entry of entries) {
    if (entry.txn.statementDate === null) continue;
    const line = sortedLines.find(
      (l) => !usedLines.has(l.row) && l.cents === entry.cents && l.date === entry.txn.statementDate
    );
    if (line) pair(line, entry.txn);
  }

  // Then the rest, one amount at a time, both sides in date order.
  const fresh = entries.filter((entry) => entry.txn.statementDate === null);
  for (const cents of new Set(sortedLines.map((line) => line.cents))) {
    const candidates = fresh.filter((entry) => entry.cents === cents);
    let next = 0;
    for (const line of sortedLines) {
      if (line.cents !== cents || usedLines.has(line.row)) continue;
      // Entries too early for this line are too early for every later line as well.
      while (next < candidates.length && candidates[next].txn.date < line.date && daysBetween(candidates[next].txn.date, line.date) > MATCH_DAYS) {
        next++;
      }
      if (next < candidates.length && daysBetween(candidates[next].txn.date, line.date) <= MATCH_DAYS) {
        pair(line, candidates[next].txn);
        next++;
      }
    }
  }
  matched.sort((a, b) => a.line.row - b.line.row);

  return {
    matched,
    missing: inRange.filter((line) => !usedLines.has(line.row)),
    extra: entries
      .filter((entry) => {
        if (usedTxns.has(entry.txn.id) || entry.txn.date < from || entry.txn.date > to) return false;
        // An entry already ticked against a line outside these dates belongs to another statement.
        const tick = entry.txn.statementDate;
        return tick === null || (tick >= from && tick <= to);
      })
      .map((entry) => entry.txn),
    beforeStart,
    from,
    to,
  };
}

/**
 * The app's balance to set beside the statement's closing balance.
 *
 * It is the account's balance at the end of the statement's last day, plus
 * any matched entry you dated later than that day. The statement counts such
 * an entry, so the comparison must count it too.
 */
export function appBalanceForStatement(ledger: Ledger, accountId: string, match: StatementMatch): number {
  let balance = accountBalanceOn(ledger, accountId, match.to);
  for (const { txn } of match.matched) {
    if (txn.date > match.to) balance += effectOnAccount(txn, accountId) ?? 0;
  }
  return balance;
}
