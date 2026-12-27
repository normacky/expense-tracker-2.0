/**
 * LOOKING UP THE DAY'S EXCHANGE RATE
 *
 * THIS IS THE ONLY FILE IN THE APP THAT GOES ONLINE.
 *
 * When you enter an expense in another currency, the app can fill in that
 * day's exchange rate, so you need not type one. It asks a free service
 * called Frankfurter (frankfurter.dev). The owner said yes to this on
 * 27 Dec 2026.
 *
 * WHAT IS SENT: the currency's three-letter code and a date. Nothing else.
 * Not the amount, not the shop, not the account, nothing about you. The
 * address is built by `rateRequestUrl` below, and a test checks what is in it.
 * The service needs no account and no key.
 *
 * WHAT COMES BACK is treated like anything else from outside: it is checked
 * (`readRateAnswer`) before the app uses it.
 *
 * THE LOOKUP NEVER GETS IN THE WAY. With no internet it simply gives nothing,
 * and the Add screen works as it did before: you type the S$ cost or a rate.
 * A rate you type always wins over one looked up. And the rate is only a
 * suggestion: the S$ cost is on the screen before you tap Save.
 *
 * A looked-up rate is the day's market rate. Your card's own rate will differ
 * a little. For the exact cost, type the S$ amount from your statement.
 */

import { rateFromText, type Rate } from '../engine/currency';
import { addDays, isValidDate } from '../engine/dates';
import { HOME_CURRENCY } from '../engine/money';

/** The name shown on screen, so you know where a rate came from. */
export const RATE_SOURCE = 'Frankfurter';

const RATES_ADDRESS = 'https://api.frankfurter.dev/v2/rates';
/** If the service has not answered by then, the app stops waiting. */
const WAIT_MS = 8000;
/**
 * Markets close at weekends, so Sunday's rate is Friday's. That is fine. But
 * a "latest" rate that is weeks old means the service has stopped covering
 * the currency, and is not used.
 */
const OLDEST_DAYS = 10;

export interface DayRate {
  rate: Rate;
  /** The day the rate is for. Often the last working day before the day asked for. */
  date: string;
}

/**
 * The address to ask. It holds two currency codes and a date, and nothing else.
 * Returns null unless the code is three letters and the date is a real day.
 */
export function rateRequestUrl(code: string, date: string): string | null {
  if (!/^[A-Z]{3}$/.test(code) || code === HOME_CURRENCY.code || !isValidDate(date)) return null;
  return `${RATES_ADDRESS}?base=${HOME_CURRENCY.code}&quotes=${code}&date=${date}`;
}

/**
 * Reads the service's answer. It looks like this:
 *   [{ "date": "2026-12-24", "base": "SGD", "quote": "JPY", "rate": 112.43 }]
 * which means: on 24 Dec, S$1 bought 112.43 yen.
 *
 * Returns null for anything that is not exactly that: another currency, a
 * date after the one asked for, a rate that is not a plain number above zero.
 */
export function readRateAnswer(answer: unknown, code: string, date: string, decimals: 0 | 2): DayRate | null {
  if (!Array.isArray(answer)) return null;
  for (const entry of answer) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { base, quote, rate, date: rateDate } = entry as Record<string, unknown>;
    if (typeof base !== 'string' || base.toUpperCase() !== HOME_CURRENCY.code) continue;
    if (typeof quote !== 'string' || quote.toUpperCase() !== code) continue;
    if (typeof rateDate !== 'string' || !isValidDate(rateDate)) return null;
    // Not from the future, and not stale.
    if (rateDate > date || rateDate < addDays(date, -OLDEST_DAYS)) return null;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;
    // The rate becomes whole numbers at once (see `rateFromText`), so no sum
    // ever uses a decimal. Six digits after the dot is the most that is kept.
    const text = rate.toFixed(6);
    const read = rateFromText(text, decimals);
    return read ? { rate: read, date: rateDate } : null;
  }
  return null;
}

/** How the app asks. A stand-in is passed here in the tests, so no test goes online. */
export type Fetcher = (url: string, options: { signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

// Rates already looked up since the app was opened, so the same day is not asked for twice.
const found = new Map<string, DayRate>();

/**
 * Looks up the rate for one currency on one day. Never throws. Gives null
 * when there is no internet, the service is slow, or its answer is not usable.
 */
export async function lookUpRate(
  code: string,
  date: string,
  decimals: 0 | 2,
  fetcher: Fetcher = fetch
): Promise<DayRate | null> {
  const url = rateRequestUrl(code, date);
  if (!url) return null;
  const known = found.get(url);
  if (known) return known;

  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    const response = await fetcher(url, { signal: stop.signal });
    if (!response.ok) return null;
    const rate = readRateAnswer(await response.json(), code, date, decimals);
    // Only a good answer is remembered. A failure is tried again next time.
    if (rate) found.set(url, rate);
    return rate;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** For the tests: forget every rate looked up so far. */
export function forgetLookedUpRates() {
  found.clear();
}
