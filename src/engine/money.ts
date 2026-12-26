/**
 * MONEY
 *
 * The one rule this whole app stands on: money is stored as a whole number of
 * CENTS. S$12.50 is the number 1250. Never 12.5.
 *
 * Why: a computer cannot store 0.1 exactly. Add ten-cent coins as decimals
 * and you get 0.30000000000000004. Whole numbers of cents add up exactly,
 * every time.
 */

/** The largest amount the app accepts: S$999,999,999.99. Stops typos and overflow. */
export const MAX_CENTS = 99_999_999_999;

/** The home currency. Version 1 has one currency for the whole app. */
export const HOME_CURRENCY = { code: 'SGD', symbol: 'S$' } as const;

/** A real minus sign. It lines up with digits better than the keyboard hyphen. */
const MINUS = '\u2212';

/**
 * Turns what a person typed ("12.5", "1,234.50", "7") into cents.
 * Returns null when the text is not a clear, sensible amount.
 *
 * It works on the TEXT, digit by digit. It never does `parseFloat(x) * 100`,
 * because that is exactly where the 0.1 problem sneaks in.
 */
export function parseCents(input: string): number | null {
  let text = input.trim();
  if (/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(text)) {
    // Commas used the usual way, between groups of three digits: "1,234.50".
    text = text.replace(/,/g, '');
  } else if (/^\d*,\d{1,2}$/.test(text)) {
    // Some phones type a comma where others type a dot: "12,50" means 12.50.
    text = text.replace(',', '.');
  }
  // Digits, then optionally a dot and up to two more digits. Nothing else.
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(text) ?? /^()\.(\d{1,2})$/.exec(text);
  if (!match) return null;

  const dollars = match[1] === '' ? '0' : match[1];
  const centsPart = (match[2] ?? '').padEnd(2, '0'); // "5" means 50 cents
  if (dollars.length > 9) return null; // more than 999,999,999 dollars

  const cents = Number(dollars) * 100 + Number(centsPart);
  return cents <= MAX_CENTS ? cents : null;
}

/** Puts commas into a whole number: 1234567 becomes "1,234,567". */
function withCommas(wholeNumber: number): string {
  return String(wholeNumber).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 1250 becomes "S$12.50". -1250 becomes "−S$12.50". */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  const sign = cents < 0 ? MINUS : '';
  return `${sign}${HOME_CURRENCY.symbol}${withCommas(dollars)}.${rest}`;
}

/** Like formatCents, but always shows a sign: "+S$50.00" or "−S$50.00". Zero has none. */
export function formatSigned(cents: number): string {
  return cents > 0 ? `+${formatCents(cents)}` : formatCents(cents);
}

/**
 * Cents as plain text for an amount box: 1250 becomes "12.50", 1200 becomes "12".
 * No symbol and no commas, so `parseCents` can read it straight back.
 */
export function centsToInput(cents: number): string {
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = abs % 100;
  return rest === 0 ? String(dollars) : `${dollars}.${String(rest).padStart(2, '0')}`;
}
