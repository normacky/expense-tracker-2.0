/**
 * READING DATES WRITTEN BY BANKS
 *
 * Bank alerts and statements write dates many ways: "26/12/2026",
 * "26 Dec 2026", "2026-12-26", "Dec 26". This file turns them into the
 * app's own "YYYY-MM-DD" text.
 *
 * One kind cannot be read for certain: "03/04/2026" is 3 April in Singapore
 * and 4 March in America. `order` says which way to read it. The statement
 * screen only asks the user when the file does not settle it by itself.
 */

import { addDays, isValidDate } from './dates';

/** Which comes first in "03/04/2026": the day ('dmy') or the month ('mdy'). */
export type DateOrder = 'dmy' | 'mdy';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// A month's short or full name, and nothing longer. "Jun" and "June" are
// months. "JUNCTION" is a shop, so the name must end right there.
const MONTH_WORD =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\\.?';
// A year written in full. "12:30" after a date is a time, not the year 2012.
const FULL_YEAR = '((?:19|20)\\d{2})(?![\\d:])';
const monthNumber = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

const two = (n: number) => String(n).padStart(2, '0');

/** Builds "YYYY-MM-DD", or null when that is not a real day. */
function build(year: number, month: number, day: number): string | null {
  const text = `${year}-${two(month)}-${two(day)}`;
  return isValidDate(text) ? text : null;
}

/** "26" means 2026. A full year is kept as it is. */
function fullYear(text: string): number {
  return text.length === 2 ? 2000 + Number(text) : Number(text);
}

/**
 * A date written with no year, such as "26 Dec". It is taken to be the most
 * recent such day: this year, or last year if that would be in the future.
 */
function withoutYear(month: number, day: number, today: string): string | null {
  const thisYear = Number(today.slice(0, 4));
  const guess = build(thisYear, month, day);
  // One day of slack, because a bank's clock can be ahead of the phone's.
  if (guess && guess > addDays(today, 1)) return build(thisYear - 1, month, day);
  return guess;
}

export interface FoundDate {
  date: string;
  /**
   * For a date written only in numbers, what the numbers prove:
   * 'dmy' when the first number is above 12, 'mdy' when the second is,
   * 'either' when both are 12 or less. Null for every other way of writing.
   */
  numbers: DateOrder | 'either' | null;
}

/**
 * Finds the first date in a piece of text.
 * `wholeText` asks for the text to START with the date, as a statement cell does.
 */
export function findDate(
  text: string,
  options: { order: DateOrder; today: string; wholeText?: boolean }
): FoundDate | null {
  // In a sentence, a date must not start in the middle of a number: the "05" in "12.05" is cents, not a day.
  const start = options.wholeText ? '^\\s*' : '(?:^|[^\\d.,])';
  let match: RegExpExecArray | null;

  // 2026-12-26 or 2026/12/26
  match = new RegExp(`${start}((?:19|20)\\d{2})[-/.](\\d{1,2})[-/.](\\d{1,2})(?!\\d)`).exec(text);
  if (match) {
    const date = build(Number(match[1]), Number(match[2]), Number(match[3]));
    if (date) return { date, numbers: null };
  }

  // 26/12/2026, 26-12-26 or 26.12.2026
  match = new RegExp(`${start}(\\d{1,2})([-/.])(\\d{1,2})\\2((?:19|20)\\d{2}|\\d{2})(?!\\d|[.,:]\\d)`).exec(text);
  if (match) {
    const [first, second, year] = [Number(match[1]), Number(match[3]), fullYear(match[4])];
    const numbers: FoundDate['numbers'] = first > 12 ? 'dmy' : second > 12 ? 'mdy' : 'either';
    const order = numbers === 'either' ? options.order : numbers;
    const date = order === 'dmy' ? build(year, second, first) : build(year, first, second);
    if (date) return { date, numbers };
  }

  // 26 Dec 2026, 26-Dec-26 or 26 December (no year).
  // A two-digit year must be joined on ("26-Dec-26"), except in a statement
  // cell. In a sentence, the "12" in "24 Dec 12:30" is the hour.
  const shortYear = `${options.wholeText ? "[\\s\\-/']+" : "[\\-/']\\s?"}(\\d{2})(?![\\d:]|\\.\\d)`;
  match = new RegExp(
    `${start}(\\d{1,2})(?:st|nd|rd|th)?[\\s-]*${MONTH_WORD}(?:[\\s,-]*${FULL_YEAR}|${shortYear})?`,
    'i'
  ).exec(text);
  if (match) {
    const [day, month] = [Number(match[1]), monthNumber(match[2])];
    const year = match[3] ?? match[4];
    const date = year ? build(fullYear(year), month, day) : withoutYear(month, day, options.today);
    if (date) return { date, numbers: null };
  }

  // Dec 26, 2026 or Dec 26 (no year)
  match = new RegExp(
    `${options.wholeText ? '^\\s*' : '(?:^|[^a-z])'}${MONTH_WORD}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:.])(?:,?\\s*${FULL_YEAR})?`,
    'i'
  ).exec(text);
  if (match) {
    const [month, day] = [monthNumber(match[1]), Number(match[2])];
    const date = match[3] ? build(Number(match[3]), month, day) : withoutYear(month, day, options.today);
    if (date) return { date, numbers: null };
  }

  // 26/12 (no year). Only for a whole statement cell: in a sentence, "24/7 hotline" is not a date.
  if (options.wholeText) {
    match = /^\s*(\d{1,2})\/(\d{1,2})\s*$/.exec(text);
    if (match) {
      const [first, second] = [Number(match[1]), Number(match[2])];
      const numbers: FoundDate['numbers'] = first > 12 ? 'dmy' : second > 12 ? 'mdy' : 'either';
      const order = numbers === 'either' ? options.order : numbers;
      const date = order === 'dmy' ? withoutYear(second, first, options.today) : withoutYear(first, second, options.today);
      if (date) return { date, numbers };
    }
  }

  return null;
}
