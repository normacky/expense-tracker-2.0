/**
 * READING A BANK ALERT
 *
 * Banks send a short message when money moves: "SGD 12.50 was charged to
 * your card ending 1234 at KOPI PLACE on 24 Dec". This file picks the
 * amount, the shop, the date and the card out of such a message.
 *
 * It only READS. It never saves anything. What it finds is put into the Add
 * screen for you to check and save yourself, because a guess about money
 * must never become a fact on its own.
 *
 * The text never leaves the phone.
 */

import { addDays } from './dates';
import { parseCents, HOME_CURRENCY } from './money';
import { findDate } from './read-date';
import type { Ledger } from './types';

export interface AlertReading {
  /** 'out' for money spent, 'in' for money received. */
  direction: 'out' | 'in';
  /** The amount in home-currency cents. Null when the alert gives no home-currency amount. */
  cents: number | null;
  /** The amount as written when the alert is in another currency, such as "USD 12.50". */
  foreignText: string | null;
  /** The same thing in two parts, for filling in the Add screen: "USD" and "12.50". */
  foreignCode: string | null;
  foreignNumber: string | null;
  /** The shop or person named in the alert. Empty when none was found. */
  payee: string;
  /** The day the alert names. Null when it names none. */
  date: string | null;
  /** The last four digits of the card or account the alert names. */
  last4: string | null;
}

// Ways banks write a currency. The text on the right is the standard code.
const CURRENCIES: [pattern: string, code: string][] = [
  ['S\\$', 'SGD'], ['SGD', 'SGD'], ['US\\s?\\$', 'USD'], ['USD', 'USD'], ['MYR', 'MYR'], ['RM', 'MYR'],
  ['EUR', 'EUR'], ['GBP', 'GBP'], ['JPY', 'JPY'], ['AUD', 'AUD'], ['HKD', 'HKD'], ['CNY', 'CNY'],
  ['RMB', 'CNY'], ['THB', 'THB'], ['IDR', 'IDR'], ['INR', 'INR'], ['KRW', 'KRW'], ['TWD', 'TWD'],
  ['NZD', 'NZD'], ['CAD', 'CAD'], ['CHF', 'CHF'], ['PHP', 'PHP'], ['VND', 'VND'],
  // A bare "$" is taken to be the home currency.
  ['\\$', 'SGD'],
];
const CURRENCY = CURRENCIES.map(([pattern]) => pattern).join('|');
/** The same list as one pattern, for other readers of money text (a receipt is read with it too). */
export const CURRENCY_PATTERN = CURRENCY;
// "12", "12.5", "12.50" or "1,234.50". A comma only counts between groups of three digits.
const NUMBER = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';

/** An alert longer than this is cut. No bank alert is this long, and it keeps reading fast. */
const MAX_ALERT_LENGTH = 2000;

/** "S$" and "SGD" are both SGD, "RM" is MYR, and so on. */
export function currencyCode(written: string): string {
  const found = CURRENCIES.find(([pattern]) => new RegExp(`^(?:${pattern})$`, 'i').test(written));
  return found?.[1] ?? written.toUpperCase();
}

interface FoundAmount { index: number; code: string; number: string }

/** Every amount in the text, in the order written. */
function findAmounts(text: string): FoundAmount[] {
  const found: FoundAmount[] = [];
  // "SGD 12.50" or "S$12.50". The currency must not be the tail of a longer word.
  const currencyFirst = new RegExp(`(^|[^A-Za-z])(${CURRENCY})\\s?(${NUMBER})(?!\\d)`, 'gi');
  // "12.50 SGD". The number must not be the tail of a longer number.
  const numberFirst = new RegExp(`(^|[^\\d.,A-Za-z$])(${NUMBER})\\s?(${CURRENCY})(?![A-Za-z])`, 'gi');

  for (const match of text.matchAll(currencyFirst)) {
    const index = (match.index ?? 0) + match[1].length;
    found.push({ index, code: currencyCode(match[2]), number: match[3] });
  }
  for (const match of text.matchAll(numberFirst)) {
    const index = (match.index ?? 0) + match[1].length;
    const number = match[2];
    // "Ref 000012345 SGD transfer" is a reference number, not an amount.
    const looksLikeReference =
      (/^0\d/.test(number) && !number.includes('.')) ||
      /(?:ref|reference|no|id|#)\W{0,3}$/i.test(text.slice(Math.max(0, index - 12), index));
    // Skip one the first pattern already caught, such as the "12.50" in "SGD 12.50 USD".
    const alreadyFound = found.some((f) => Math.abs(f.index - index) < 12);
    if (!looksLikeReference && !alreadyFound) found.push({ index, code: currencyCode(match[3]), number });
  }
  return found.sort((a, b) => a.index - b.index);
}

/** True when the words just before an amount say it is a balance or a limit, not the payment. */
function isBalance(text: string, index: number): boolean {
  // Look back a short way, but never past the start of the sentence.
  const nearby = text.slice(Math.max(0, index - 32), index).toLowerCase();
  const before = nearby.split(/[.;!\n]\s+/).pop() ?? '';
  return /bal\b|balance|avail|limit|outstanding|remaining/.test(before);
}

// "Deposit account" and "payment received" show why single words are not enough:
// only words that clearly say which way the money moved are listed.
const IN_WORDS = /\b(received|credited|credit of|deposited|deposit of|refund|refunded|incoming|inward|salary|cashback)\b/i;
const OUT_WORDS = /\b(debited|spent|paid|purchase|charged|withdrawal|withdrawn|deducted|sent|payment (?:to|of|made))\b/i;

/** Money in or money out? Out unless the alert clearly says money came in. */
function findDirection(text: string): 'out' | 'in' {
  const inAt = text.search(IN_WORDS);
  const outAt = text.search(OUT_WORDS);
  if (inAt === -1) return 'out';
  return outAt === -1 || inAt < outAt ? 'in' : 'out';
}

/** Words that end a shop's name, such as "at KOPI PLACE on 24 Dec". */
const NAME_END =
  '(?=\\s+(?:on|via|using|with|ref|if|for|dated|at|has|have|was|is|will|credited|debited|received)\\b|\\s*[.,;:(\\n]|\\s*$)';
/** "to your account" names no shop, so names starting like this are skipped. */
const NOT_A_NAME = /^(your|my|the|a\/c|acct|account|card|you|us|this)\b/i;

function findPayee(text: string, direction: 'out' | 'in'): string {
  const leadWords = direction === 'in' ? ['from'] : ['at', '@', 'to'];
  for (const lead of leadWords) {
    const pattern = new RegExp(`(?:^|\\s)${lead === '@' ? '@' : `${lead}\\b`}\\s*([A-Za-z0-9][^.,;:(\\n]*?)${NAME_END}`, 'gi');
    for (const match of text.matchAll(pattern)) {
      const name = match[1].replace(/\s+/g, ' ').trim();
      if (name.length < 2 || NOT_A_NAME.test(name) || /^\d[\d:/\s-]*$/.test(name)) continue;
      return name.slice(0, 60);
    }
  }
  return '';
}

function findLast4(text: string): string | null {
  const match =
    /(?:ending(?:\s+with|\s+in)?|card(?:\s+no\.?|\s+number)?|a\/c|acct|account(?:\s+no\.?)?)\s*[xX*•·.\-\s]{0,12}(\d{4})(?!\d)/i.exec(text);
  return match ? match[1] : null;
}

/** Reads one alert. Returns null when no amount could be found in it. */
export function readAlert(input: string, today: string): AlertReading | null {
  const clean = input.slice(0, MAX_ALERT_LENGTH).replace(/\u00a0/g, ' ').trim();
  if (!clean) return null;

  // Every amount that is a payment, not a balance, and that can be read as a number.
  const amounts = findAmounts(clean)
    .filter((a) => !isBalance(clean, a.index))
    .map((a) => ({ ...a, cents: parseCents(a.number) }))
    .filter((a) => a.cents !== null && a.cents > 0);
  if (amounts.length === 0) return null;

  // "USD 10.00 (SGD 13.50)": when the alert gives the home-currency amount too, use that one.
  const first = amounts[0];
  const home = amounts.find((a) => a.code === HOME_CURRENCY.code) ?? null;
  const direction = findDirection(clean);

  // A bank alert is about something recent. A date far in the past, or in the
  // future, is more likely a misreading than a fact, so it is left out.
  const found = findDate(clean, { order: 'dmy', today })?.date ?? null;
  const date = found && found <= addDays(today, 1) && found >= addDays(today, -366) ? found : null;

  return {
    direction,
    cents: home ? home.cents : null,
    foreignText: first.code === HOME_CURRENCY.code ? null : `${first.code} ${first.number}`,
    foreignCode: first.code === HOME_CURRENCY.code ? null : first.code,
    foreignNumber: first.code === HOME_CURRENCY.code ? null : first.number.replace(/,/g, ''),
    payee: findPayee(clean, direction),
    date,
    last4: findLast4(clean),
  };
}

/** Lower case, with every run of symbols and spaces turned into one space. */
function plain(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * The bucket you used last time for this shop, so you do not have to pick it
 * again. Null when the shop is new, or its bucket has been removed.
 */
export function usualBucketId(ledger: Ledger, payee: string): string | null {
  const wanted = plain(payee);
  if (wanted.length < 3) return null;
  // ledger.txns is sorted newest first, so the first hit is the latest one.
  for (const txn of ledger.txns) {
    if (txn.type !== 'expense' || !txn.bucketId) continue;
    const seen = plain(txn.payee);
    if (seen.length < 3) continue;
    const same = seen === wanted || (seen.length >= 4 && wanted.startsWith(seen)) || (wanted.length >= 4 && seen.startsWith(wanted));
    if (!same) continue;
    const bucket = ledger.buckets.find((b) => b.id === txn.bucketId);
    return bucket && !bucket.archived ? bucket.id : null;
  }
  return null;
}

/**
 * The account an alert is about, found by the four digits it names. It
 * works when exactly one open account has those digits in its name, such as
 * "Visa 1234".
 */
export function accountIdForLast4(ledger: Ledger, last4: string | null): string | null {
  if (!last4) return null;
  const hits = ledger.accounts.filter((a) => !a.archived && a.kind !== 'person' && a.name.includes(last4));
  return hits.length === 1 ? hits[0].id : null;
}
