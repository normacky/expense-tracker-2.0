/**
 * READING A BROKER'S REPORT  (Interactive Brokers, "IBKR", for now)
 *
 * An investment account's value can be typed by hand. This file lets the
 * app read it out of a report instead: an ACTIVITY STATEMENT that you
 * download from IBKR as a CSV file, whenever you have one.
 *
 * It reads three things and nothing else:
 * - the last day the report covers,
 * - the currency the account is kept in,
 * - the account's total on that day (IBKR calls it "Net Asset Value").
 *
 * It only reads. Nothing is saved here. The screen shows what was found,
 * and the value is saved when you tap Save, like a value you typed.
 *
 * It never guesses. A report with no date, no currency or no total, or one
 * that holds several accounts, is turned down with a reason. And where the
 * report says the total twice, the two must agree.
 *
 * HOW AN IBKR REPORT IS LAID OUT. Every line starts with the name of a
 * section, then "Header" or "Data". For example:
 *
 *   Statement,Data,Period,"December 24, 2026"
 *   Account Information,Data,Base Currency,USD
 *   Net Asset Value,Header,Asset Class,Prior Total,Current Long,Current Short,Current Total,Change
 *   Net Asset Value,Data,Stock,9000.00,10300.25,0,10300.25,1300.25
 *   Net Asset Value,Data,Total,11000.00,12345.67,0,12345.67,1345.67
 *   Change in NAV,Data,Ending Value,12345.67
 *
 * The reader finds each column by the name in the section's own Header
 * line, never by counting commas, so an extra column does not shift it.
 */

import { isValidDate } from './dates';
import { MAX_CENTS } from './money';

export interface BrokerReport {
  /** The broker's name, only when the file itself says it. */
  broker: 'Interactive Brokers' | null;
  /** The last day the report covers. The total is the value at the end of this day. */
  date: string;
  /** The first day it covers, when it covers more than one. */
  from: string | null;
  /** The three-letter code of the currency the total is in, such as "USD" or "SGD". */
  currency: string;
  /**
   * The total, in hundredths of that currency (cents), rounded to the
   * nearest one. For a currency with no cents, such as yen, see `totalUnits`.
   */
  totalHundredths: number;
  /** The total in whole units, rounded. Used for currencies with no cents. */
  totalUnits: number;
  /** True when the report lists the parts of the total and they add up to it. Null when it lists none. */
  partsAddUp: true | null;
  /** True when the report's own "Ending Value" equals the total. Null when it has none. */
  endingAgrees: true | null;
}

/** Why a file was turned down. */
export type ReportProblem =
  /** Not laid out like an IBKR Activity statement in CSV form. */
  | 'not-a-report'
  /** No line gives the account's total. */
  | 'no-total'
  /** The day the report is for could not be read. */
  | 'no-date'
  /** The report does not say which currency the total is in. */
  | 'no-currency'
  /** More than one account, or more than one total. */
  | 'several-accounts'
  /** The report says the total twice, and the two differ. Or its parts do not add up to it. */
  | 'does-not-agree'
  /** The total is below zero. The app keeps a value of zero or more. */
  | 'negative'
  /** The total is larger than the app can keep. */
  | 'too-large';

/** How many digits after the dot are kept exactly. IBKR writes up to about eight. */
const DIGITS = 10;
/** One whole unit of a currency, on the exact scale: 1 followed by ten zeros. */
const UNIT = BigInt(10_000_000_000);
const ZERO = BigInt(0);

/**
 * A number as the report writes it, kept EXACT as one whole number: the
 * value times ten thousand million. "12345.67" becomes 123456700000000.
 * It works on the text, so no decimal is ever rounded by the computer.
 * Null when the text is not a plain number.
 */
export function exactNumber(input: string): bigint | null {
  let text = input.trim();
  let negative = false;
  // Accountants write a negative number in brackets: (123.45).
  const bracketed = /^\((.+)\)$/.exec(text);
  if (bracketed) {
    negative = true;
    text = bracketed[1].trim();
  }
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1).trim();
  }
  // Commas between groups of three digits: "1,234,567.89".
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) text = text.replace(/,/g, '');
  const match = /^(\d{1,15})(?:\.(\d{1,10}))?$/.exec(text);
  if (!match) return null;
  const value = BigInt(match[1]) * UNIT + BigInt((match[2] ?? '').padEnd(DIGITS, '0'));
  return negative ? -value : value;
}

/** Rounds an exact number to the nearest whole multiple of `step`, halves away from zero. */
function roundTo(value: bigint, step: bigint): bigint {
  const size = value < ZERO ? -value : value;
  const rounded = (size * BigInt(2) + step) / (step * BigInt(2));
  return value < ZERO ? -rounded : rounded;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * One day, the ways IBKR writes it: "December 24, 2026", "Dec 24, 2026",
 * "2026-12-24" or "20261224". Null for anything else. A date written only
 * in numbers with slashes is NOT read, because 03/04/2026 can be two days.
 */
function readDay(input: string): string | null {
  const text = input.trim();
  const build = (year: string, month: number, day: string) => {
    const date = `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
    return month >= 1 && isValidDate(date) ? date : null;
  };
  const named = /^([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})$/.exec(text);
  if (named) {
    const word = named[1].toLowerCase();
    // The name must be a real month's short or full name: "Dec" or "December", not "Decor".
    const month = MONTHS.findIndex((short) => short === word.slice(0, 3)) + 1;
    const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    if (month === 0 || (word.length > 3 && FULL[month - 1] !== word && !(word === 'sept' && month === 9))) return null;
    return build(named[3], month, named[2]);
  }
  const dashed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dashed) return build(dashed[1], Number(dashed[2]), dashed[3]);
  const packed = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (packed) return build(packed[1], Number(packed[2]), packed[3]);
  return null;
}

/**
 * The days a report covers. "December 24, 2026" is one day.
 * "December 1, 2026 - December 24, 2026" is a stretch of days.
 */
export function readPeriod(input: string): { from: string | null; to: string } | null {
  const single = readDay(input);
  if (single) return { from: null, to: single };
  // A stretch has " - " between two days. (A day in the 2026-12-24 form has dashes too, but no spaces round them.)
  const parts = input.split(' - ');
  if (parts.length !== 2) return null;
  const from = readDay(parts[0]);
  const to = readDay(parts[1]);
  if (!from || !to || from > to) return null;
  return { from: from === to ? null : from, to };
}

const same = (cell: string | undefined, name: string) => (cell ?? '').trim().toLowerCase() === name;

/**
 * Reads the report. `rows` is the file as rows of cells (see `csv.ts`).
 * Gives back what it found, or the reason it turned the file down.
 */
export function readBrokerReport(rows: string[][]): BrokerReport | { problem: ReportProblem } {
  const section = (name: string) => rows.filter((row) => same(row[0], name));
  // In the plain "field, value" sections, every value given for one field.
  const valuesOf = (sectionName: string, field: string) =>
    section(sectionName)
      .filter((row) => same(row[1], 'data') && same(row[2], field))
      .map((row) => (row[3] ?? '').trim());

  const assets = section('net asset value');
  const laidOutRight = rows.some((row) => same(row[0], 'statement') && (same(row[1], 'header') || same(row[1], 'data')));
  if (!laidOutRight && assets.length === 0) return { problem: 'not-a-report' };

  // ---- The total, from the "Net Asset Value" section ----
  // The section can hold more than one small table, each with its own Header line.
  let totalColumn = -1;
  const parts: bigint[] = [];
  const totals: bigint[] = [];
  let unreadablePart = false;
  for (const row of assets) {
    if (same(row[1], 'header')) {
      const names = row.map((cell) => cell.trim().toLowerCase());
      const current = names.indexOf('current total');
      // Some layouts call the column just "Total". It is used only when there is exactly one.
      const plain = names.filter((name, index) => index >= 2 && name === 'total').length === 1 ? names.indexOf('total', 2) : -1;
      totalColumn = current >= 2 ? current : plain;
      continue;
    }
    if (!same(row[1], 'data') || totalColumn < 2) continue;
    const value = exactNumber(row[totalColumn] ?? '');
    if (same(row[2], 'total')) {
      if (value === null) return { problem: 'no-total' };
      totals.push(value);
    } else if (value === null) {
      unreadablePart = true;
    } else {
      parts.push(value);
    }
  }
  if (totals.length === 0) return { problem: laidOutRight || assets.length > 0 ? 'no-total' : 'not-a-report' };
  if (totals.length > 1) return { problem: 'several-accounts' };
  const total = totals[0];

  // ---- The day ----
  const periods = valuesOf('statement', 'period');
  if (periods.length > 1 && new Set(periods).size > 1) return { problem: 'several-accounts' };
  const period = periods.length > 0 ? readPeriod(periods[0]) : null;
  if (!period) return { problem: 'no-date' };

  // ---- The currency ----
  const currencies = [...new Set(valuesOf('account information', 'base currency').map((code) => code.toUpperCase()))];
  if (currencies.length > 1) return { problem: 'several-accounts' };
  if (currencies.length === 0 || !/^[A-Z]{3}$/.test(currencies[0])) return { problem: 'no-currency' };

  // ---- Does the report agree with itself? ----
  const cent = UNIT / BigInt(100);
  const gap = (a: bigint, b: bigint) => (a > b ? a - b : b - a);

  // 1. The report states the total a second time, as the "Ending Value" of
  //    its "Change in NAV" section. The two must be the same.
  let endingAgrees: true | null = null;
  const endings = valuesOf('change in nav', 'ending value');
  if (endings.length > 1) return { problem: 'several-accounts' };
  if (endings.length === 1) {
    const ending = exactNumber(endings[0]);
    if (ending === null || gap(ending, total) > cent) return { problem: 'does-not-agree' };
    endingAgrees = true;
  }

  // 2. The lines above the total should add up to it. Each is rounded by
  //    the broker, so one cent per line is allowed. A wrong column would be
  //    out by far more.
  //    When they do NOT add up: with the ending value agreeing, the total
  //    stands, and the screen simply does not claim that the parts add up
  //    (a layout this reader has not met may list an extra line). With
  //    nothing else to confirm the total, the report is turned down.
  let partsAddUp: true | null = null;
  if (parts.length > 0 && !unreadablePart) {
    const sum = parts.reduce((running, part) => running + part, ZERO);
    if (gap(sum, total) <= cent * BigInt(parts.length)) partsAddUp = true;
    else if (!endingAgrees) return { problem: 'does-not-agree' };
  }

  if (total < ZERO) return { problem: 'negative' };
  const hundredths = roundTo(total, cent);
  // The same ceiling as every other amount in the app.
  if (hundredths > BigInt(MAX_CENTS)) return { problem: 'too-large' };

  const brokerNames = valuesOf('statement', 'brokername');
  return {
    broker: brokerNames.some((name) => /interactive brokers/i.test(name)) ? 'Interactive Brokers' : null,
    date: period.to,
    from: period.from,
    currency: currencies[0],
    totalHundredths: Number(hundredths),
    totalUnits: Number(roundTo(total, UNIT)),
    partsAddUp,
    endingAgrees,
  };
}
