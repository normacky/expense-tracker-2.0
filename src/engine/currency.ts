/**
 * OTHER CURRENCIES  (for spending abroad)
 *
 * The app's sums are all in one currency, the home currency (S$). An entry
 * paid in another currency keeps TWO amounts:
 * - what was paid, in that currency ("JPY 3,200"), and
 * - what it cost you in S$ (S$28.48). Only this one counts in the budget.
 *
 * The rule that keeps the money right: the app never guesses the S$ amount
 * in secret. You type what it cost, or a rate, or it uses the rate of your
 * last entry in that currency and shows you the result before you save.
 *
 * Nothing here talks to the internet. There is no live exchange rate.
 *
 * A word used below: the MINOR UNIT is the smallest coin. For S$ and US$
 * it is the cent (100 to the dollar). The yen has no smaller coin, so 1 yen
 * is its own minor unit. Amounts are stored as whole minor units, for the
 * same reason S$ is stored as whole cents.
 */

import { HOME_CURRENCY, MAX_CENTS, parseCents } from './money';
import type { Ledger } from './types';

export interface Currency {
  /** The standard three-letter code. */
  code: string;
  name: string;
  /** Digits after the dot: 2 for most, 0 for yen, won and dong. */
  decimals: 0 | 2;
}

/**
 * The currencies offered. Nearby countries first, then the rest by name.
 * Currencies with three digits after the dot (such as the Kuwaiti dinar)
 * are left out on purpose: the number pad and the checks know 0 and 2 only.
 */
export const CURRENCIES: Currency[] = [
  { code: 'MYR', name: 'Malaysian ringgit', decimals: 2 },
  { code: 'IDR', name: 'Indonesian rupiah', decimals: 2 },
  { code: 'THB', name: 'Thai baht', decimals: 2 },
  { code: 'JPY', name: 'Japanese yen', decimals: 0 },
  { code: 'USD', name: 'US dollar', decimals: 2 },
  { code: 'EUR', name: 'Euro', decimals: 2 },
  { code: 'GBP', name: 'British pound', decimals: 2 },
  { code: 'AUD', name: 'Australian dollar', decimals: 2 },
  { code: 'CNY', name: 'Chinese yuan', decimals: 2 },
  { code: 'HKD', name: 'Hong Kong dollar', decimals: 2 },
  { code: 'TWD', name: 'New Taiwan dollar', decimals: 2 },
  { code: 'KRW', name: 'South Korean won', decimals: 0 },
  { code: 'VND', name: 'Vietnamese dong', decimals: 0 },
  { code: 'PHP', name: 'Philippine peso', decimals: 2 },
  { code: 'INR', name: 'Indian rupee', decimals: 2 },
  { code: 'NZD', name: 'New Zealand dollar', decimals: 2 },
  { code: 'CAD', name: 'Canadian dollar', decimals: 2 },
  { code: 'CHF', name: 'Swiss franc', decimals: 2 },
  { code: 'AED', name: 'UAE dirham', decimals: 2 },
  { code: 'BND', name: 'Brunei dollar', decimals: 2 },
  { code: 'DKK', name: 'Danish krone', decimals: 2 },
  { code: 'KHR', name: 'Cambodian riel', decimals: 2 },
  { code: 'LKR', name: 'Sri Lankan rupee', decimals: 2 },
  { code: 'MOP', name: 'Macanese pataca', decimals: 2 },
  { code: 'NOK', name: 'Norwegian krone', decimals: 2 },
  { code: 'SAR', name: 'Saudi riyal', decimals: 2 },
  { code: 'SEK', name: 'Swedish krona', decimals: 2 },
  { code: 'TRY', name: 'Turkish lira', decimals: 2 },
  { code: 'ZAR', name: 'South African rand', decimals: 2 },
];

/** The currency with this code, if the app knows it. The home currency is not in the list. */
export function currencyOf(code: string | null | undefined): Currency | undefined {
  return CURRENCIES.find((currency) => currency.code === code);
}

/**
 * Turns typed text into whole minor units of a currency.
 * "3200" in yen is 3200. "12.5" in US dollars is 1250. Null when unclear.
 */
export function parseMinor(input: string, decimals: 0 | 2): number | null {
  if (decimals === 2) return parseCents(input);
  // No cents. "3,200" with commas between groups of three is fine. So is
  // "3200.00", the way some banks write it, as long as the cents are all zero.
  let text = input.trim().replace(/\.0{1,2}$/, '');
  if (/^\d{1,3}(,\d{3})+$/.test(text)) text = text.replace(/,/g, '');
  if (!/^\d{1,11}$/.test(text)) return null;
  const units = Number(text);
  return units <= MAX_CENTS ? units : null;
}

/** Whole minor units as plain text for an amount box: 1250 in dollars is "12.50", 3200 in yen is "3200". */
export function minorToInput(minor: number, decimals: 0 | 2): string {
  if (decimals === 0) return String(minor);
  const whole = Math.floor(minor / 100);
  const rest = minor % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0')}`;
}

/** "JPY 3,200" or "USD 12.50". The code is used, not a symbol: "$" and "¥" each mean several currencies. */
export function formatForeign(minor: number, code: string): string {
  const decimals = currencyOf(code)?.decimals ?? 2;
  const commas = (whole: number) => String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (decimals === 0) return `${code} ${commas(minor)}`;
  return `${code} ${commas(Math.floor(minor / 100))}.${String(minor % 100).padStart(2, '0')}`;
}

/**
 * An exchange rate, kept as two whole numbers so no decimals are lost:
 * "this many home cents buy this many minor units of the other currency".
 * S$28.48 for 3,200 yen is { homeCents: 2848, foreignMinor: 3200 }.
 */
export interface Rate {
  homeCents: number;
  foreignMinor: number;
}

/**
 * What an amount in another currency costs in home cents at a rate, rounded
 * to the nearest cent. Null when it cannot be worked out.
 *
 * BigInt is a kind of whole number with no upper limit. Multiplying two
 * large amounts can overflow an ordinary number and lose cents without any
 * warning. With BigInt the answer is always exact.
 */
export function convertToHome(foreignMinor: number, rate: Rate | null): number | null {
  if (!rate) return null;
  const whole = (n: number) => Number.isSafeInteger(n) && n > 0;
  if (!whole(foreignMinor) || !whole(rate.homeCents) || !whole(rate.foreignMinor)) return null;
  const top = BigInt(foreignMinor) * BigInt(rate.homeCents);
  const bottom = BigInt(rate.foreignMinor);
  // Adding half the divisor before dividing rounds to the nearest cent, halves upward.
  const cents = (top * BigInt(2) + bottom) / (bottom * BigInt(2));
  return cents > BigInt(MAX_CENTS) ? null : Number(cents);
}

/**
 * Reads a typed rate, "how much of the other currency you get for 1 home
 * dollar". "112.36" for yen means S$1 = JPY 112.36. Up to six digits after
 * the dot. Null when it is not a clear number above zero.
 */
export function rateFromText(input: string, decimals: 0 | 2): Rate | null {
  const text = input.trim().replace(',', '.');
  const match = /^(\d{1,6})(?:\.(\d{0,6}))?$/.exec(text) ?? /^()\.(\d{1,6})$/.exec(text);
  if (!match) return null;
  // The rate as a whole number of millionths: "112.36" becomes 112360000.
  const millionths = Number(match[1] === '' ? '0' : match[1]) * 1_000_000 + Number((match[2] ?? '').padEnd(6, '0'));
  if (millionths === 0) return null;
  // 1 home dollar (100 cents) buys `millionths / 1,000,000` units, each of 1 or 100 minor units.
  return { homeCents: 100 * 1_000_000, foreignMinor: millionths * (decimals === 0 ? 1 : 100) };
}

/**
 * A rate as a plain number, "how much you get for 1 home dollar": "112.4".
 * Only for showing. It is never used in a sum, so ordinary division is fine here.
 */
export function rateNumber(rate: Rate, code: string): string {
  const decimals = currencyOf(code)?.decimals ?? 2;
  const perHomeDollar = (rate.foreignMinor / (decimals === 0 ? 1 : 100)) / (rate.homeCents / 100);
  // Four meaningful digits is plenty to recognise a rate: 112.4, 0.7401, 12350.
  return perHomeDollar >= 1000 ? String(Math.round(perHomeDollar)) : String(Number(perHomeDollar.toPrecision(4)));
}

/** A rate in words: "S$1 = JPY 112.4". Only for showing. */
export function rateLabel(rate: Rate, code: string): string {
  const number = rateNumber(rate, code);
  // Commas only in a whole number: "12350" becomes "12,350". "0.7401" is left alone.
  const shown = number.includes('.') ? number : number.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${HOME_CURRENCY.symbol}1 = ${code} ${shown}`;
}

/**
 * The rate of your most recent entry in this currency, so the next one can
 * be worked out for you. Null when you have none yet.
 * `exceptId` leaves out the entry being edited, so it cannot be its own guide.
 */
export function lastRate(ledger: Ledger, code: string, exceptId?: string): Rate | null {
  // ledger.txns is sorted newest first.
  const last = ledger.txns.find((txn) => txn.foreignCurrency === code && txn.foreignCents && txn.id !== exceptId);
  return last && last.foreignCents ? { homeCents: last.amountCents, foreignMinor: last.foreignCents } : null;
}

/** The other currencies, with the ones you used most recently first. */
export function currencyChoices(ledger: Ledger): Currency[] {
  const used: string[] = [];
  for (const txn of ledger.txns) {
    if (txn.foreignCurrency && !used.includes(txn.foreignCurrency)) used.push(txn.foreignCurrency);
  }
  const rank = (currency: Currency) => {
    const place = used.indexOf(currency.code);
    return place === -1 ? used.length + CURRENCIES.indexOf(currency) : place;
  };
  return [...CURRENCIES].sort((a, b) => rank(a) - rank(b));
}
