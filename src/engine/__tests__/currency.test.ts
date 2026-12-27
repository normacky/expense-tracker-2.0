import {
  convertToHome, CURRENCIES, currencyChoices, currencyOf, formatForeign, lastRate, minorToInput, parseMinor,
  rateFromText, rateLabel,
} from '../currency';
import { activityRows } from '../activity';
import { booksGapCents, computeBudget } from '../budget';
import { pressKey, type PadKey } from '../keypad';
import { HOME_CURRENCY, MAX_CENTS } from '../money';
import { checkTxn, tidyTxn } from '../rules';
import type { Txn } from '../types';
import { account, assign, bucket, expense, income, ledger, transfer } from './helpers';

/** An expense paid in another currency: the home amount, plus what was paid there. */
const abroad = (txn: Txn, code: string, minor: number): Txn => ({ ...txn, foreignCurrency: code, foreignCents: minor });

describe('the list of currencies', () => {
  it('has each code once, three capital letters, and never the home currency', () => {
    const codes = CURRENCIES.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-Z]{3}$/);
    expect(codes).not.toContain(HOME_CURRENCY.code);
  });

  it('knows yen, won and dong have no cents', () => {
    expect(currencyOf('JPY')?.decimals).toBe(0);
    expect(currencyOf('KRW')?.decimals).toBe(0);
    expect(currencyOf('VND')?.decimals).toBe(0);
    expect(currencyOf('USD')?.decimals).toBe(2);
    expect(currencyOf('XXX')).toBeUndefined();
    expect(currencyOf(null)).toBeUndefined();
  });
});

describe('parseMinor and friends (amounts in another currency)', () => {
  it('reads a currency with cents exactly like S$', () => {
    expect(parseMinor('12.5', 2)).toBe(1250);
    expect(parseMinor('1,234.50', 2)).toBe(123450);
  });

  it('reads a currency with no cents as whole units', () => {
    expect(parseMinor('3200', 0)).toBe(3200);
    expect(parseMinor('3,200', 0)).toBe(3200);
    expect(parseMinor('1,500,000', 0)).toBe(1500000);
    // Some banks write yen with ".00". Zero cents are harmless.
    expect(parseMinor('3200.00', 0)).toBe(3200);
    expect(parseMinor('3,200.0', 0)).toBe(3200);
  });

  it('refuses cents in a currency that has none, and anything unclear', () => {
    expect(parseMinor('3200.50', 0)).toBeNull();
    expect(parseMinor('3200.000', 0)).toBeNull();
    expect(parseMinor('32,00', 0)).toBeNull();
    expect(parseMinor('', 0)).toBeNull();
    expect(parseMinor('-5', 0)).toBeNull();
    expect(parseMinor('abc', 0)).toBeNull();
    expect(parseMinor(String(MAX_CENTS + 1), 0)).toBeNull();
  });

  it('writes an amount back the way it was typed', () => {
    expect(minorToInput(3200, 0)).toBe('3200');
    expect(minorToInput(1250, 2)).toBe('12.50');
    expect(minorToInput(1200, 2)).toBe('12');
    expect(parseMinor(minorToInput(123456, 0), 0)).toBe(123456);
    expect(parseMinor(minorToInput(123456, 2), 2)).toBe(123456);
  });

  it('shows the code, not a symbol', () => {
    expect(formatForeign(3200, 'JPY')).toBe('JPY 3,200');
    expect(formatForeign(1250, 'USD')).toBe('USD 12.50');
    expect(formatForeign(15000000, 'IDR')).toBe('IDR 150,000.00');
  });

  it('the number pad has no dot for a currency with no cents', () => {
    const type = (keys: string, decimals: 0 | 2) =>
      keys.split('').reduce((text, key) => pressKey(text, key as PadKey, decimals), '');
    expect(type('32.00', 0)).toBe('3200');
    expect(type('12.50', 2)).toBe('12.50');
    // Eleven digits fit, the twelfth does not.
    expect(type('123456789012', 0)).toBe('12345678901');
    expect(parseMinor(type('99999999999', 0), 0)).toBe(MAX_CENTS);
  });
});

describe('rates and converting to home cents', () => {
  it('reads a typed rate, "how much you get for S$1"', () => {
    // S$1 = JPY 112.36, so JPY 3,200 costs 3200 / 112.36 = S$28.48.
    expect(convertToHome(3200, rateFromText('112.36', 0))).toBe(2848);
    // S$1 = USD 0.74, so USD 12.50 costs 12.50 / 0.74 = S$16.89.
    expect(convertToHome(1250, rateFromText('0.74', 2))).toBe(1689);
    expect(convertToHome(1250, rateFromText('.74', 2))).toBe(1689);
    // A comma for the dot, as some phones type it.
    expect(convertToHome(1250, rateFromText('0,74', 2))).toBe(1689);
  });

  it('refuses a rate that is zero, negative, or not a number', () => {
    for (const bad of ['', '0', '0.000000', '-1', 'abc', '1.2.3', '1234567', '1.1234567']) {
      expect(rateFromText(bad, 2)).toBeNull();
    }
  });

  it('rounds to the nearest cent, halves upward', () => {
    // 1 unit at "3 units for 1 cent" is a third of a cent: rounds down to 0.
    expect(convertToHome(1, { homeCents: 1, foreignMinor: 3 })).toBe(0);
    expect(convertToHome(2, { homeCents: 1, foreignMinor: 3 })).toBe(1);
    // Exactly half a cent rounds up.
    expect(convertToHome(1, { homeCents: 1, foreignMinor: 2 })).toBe(1);
    expect(convertToHome(3, { homeCents: 1, foreignMinor: 2 })).toBe(2);
  });

  it('stays exact with amounts far too large for ordinary arithmetic', () => {
    // 99,999,999,999 x 99,999,999,999 does not fit an ordinary number. The answer must still be exact.
    expect(convertToHome(MAX_CENTS, { homeCents: MAX_CENTS, foreignMinor: MAX_CENTS })).toBe(MAX_CENTS);
    expect(convertToHome(90_000_000_001, { homeCents: 1_000_000_007, foreignMinor: 1_000_000_007 })).toBe(90_000_000_001);
    // Too large a result is refused, not cut.
    expect(convertToHome(MAX_CENTS, { homeCents: 2, foreignMinor: 1 })).toBeNull();
  });

  it('refuses nonsense instead of guessing', () => {
    expect(convertToHome(3200, null)).toBeNull();
    expect(convertToHome(0, { homeCents: 1, foreignMinor: 1 })).toBeNull();
    expect(convertToHome(1.5, { homeCents: 1, foreignMinor: 1 })).toBeNull();
    expect(convertToHome(100, { homeCents: 0, foreignMinor: 1 })).toBeNull();
    expect(convertToHome(100, { homeCents: 1, foreignMinor: 0 })).toBeNull();
  });

  it('says a rate in words', () => {
    expect(rateLabel({ homeCents: 2848, foreignMinor: 3200 }, 'JPY')).toBe('S$1 = JPY 112.4');
    expect(rateLabel({ homeCents: 1689, foreignMinor: 1250 }, 'USD')).toBe('S$1 = USD 0.7401');
    expect(rateLabel({ homeCents: 100, foreignMinor: 12_350 }, 'VND')).toBe('S$1 = VND 12,350');
  });
});

describe('remembering the last rate', () => {
  const bank = account('bank', 500000);
  const food = bucket('Food');
  const older = abroad(expense(bank, food, '2026-03-02', 2700, 'Ramen'), 'JPY', 3000);
  const newer = abroad(expense(bank, food, '2026-03-05', 2848, 'Sushi bar'), 'JPY', 3200);
  const dollars = abroad(expense(bank, food, '2026-03-04', 1689, 'Books'), 'USD', 1250);
  // Listed newest first, the way the app keeps them.
  const l = ledger({ accounts: [bank], buckets: [food], txns: [newer, dollars, older, expense(bank, food, '2026-03-01', 500)] });

  it('uses the most recent entry in that currency', () => {
    expect(lastRate(l, 'JPY')).toEqual({ homeCents: 2848, foreignMinor: 3200 });
    expect(lastRate(l, 'USD')).toEqual({ homeCents: 1689, foreignMinor: 1250 });
    expect(lastRate(l, 'EUR')).toBeNull();
  });

  it('leaves out the entry being edited, so it cannot be its own guide', () => {
    expect(lastRate(l, 'JPY', newer.id)).toEqual({ homeCents: 2700, foreignMinor: 3000 });
    expect(lastRate(l, 'USD', dollars.id)).toBeNull();
  });

  it('works the next amount out from that rate', () => {
    // JPY 1,600 at the Sushi bar rate is half of S$28.48.
    expect(convertToHome(1600, lastRate(l, 'JPY'))).toBe(1424);
  });

  it('offers the currencies you used most recently first, then the rest in their usual order', () => {
    const codes = currencyChoices(l).map((c) => c.code);
    expect(codes.slice(0, 4)).toEqual(['JPY', 'USD', 'MYR', 'IDR']);
    expect(codes).toHaveLength(CURRENCIES.length);
    expect(new Set(codes).size).toBe(CURRENCIES.length);
  });
});

describe('an entry in another currency and the budget', () => {
  const bank = account('bank', 100000);
  const food = bucket('Food');
  const plain = expense(bank, food, '2026-03-05', 2848, 'Sushi bar');
  const yen = abroad(plain, 'JPY', 3200);

  it('counts the home amount only: the budget is the same with or without the yen amount', () => {
    const base = { accounts: [bank], buckets: [food], assignments: [assign(food, '2026-03', 10000)] };
    const withYen = computeBudget(ledger({ ...base, txns: [yen] }), '2026-03');
    const without = computeBudget(ledger({ ...base, txns: [plain] }), '2026-03');
    expect(withYen).toEqual(without);
    expect(withYen.buckets[0].spentCents).toBe(2848);
    expect(booksGapCents(ledger({ ...base, txns: [yen] }))).toBe(0);
  });

  it('is accepted when the currency is known and the amount is whole and above zero', () => {
    const l = ledger({ accounts: [bank], buckets: [food], txns: [] });
    expect(checkTxn(yen, l)).toBeNull();
    expect(checkTxn(abroad(income(bank, '2026-03-05', 5000, 'Refund'), 'USD', 3700), l)).toBeNull();
  });

  it('is refused with half the details, an unknown currency, or a bad amount', () => {
    const l = ledger({ accounts: [bank], buckets: [food], txns: [] });
    expect(checkTxn({ ...plain, foreignCurrency: 'JPY', foreignCents: null }, l)).toMatch(/both the currency and the amount/);
    expect(checkTxn({ ...plain, foreignCurrency: null, foreignCents: 3200 }, l)).toMatch(/both the currency and the amount/);
    expect(checkTxn(abroad(plain, 'XXX', 3200), l)).toMatch(/does not know that currency/);
    expect(checkTxn(abroad(plain, 'SGD', 3200), l)).toMatch(/does not know that currency/);
    expect(checkTxn(abroad(plain, 'JPY', 0), l)).toMatch(/JPY amount above zero/);
    expect(checkTxn(abroad(plain, 'JPY', 12.5), l)).toMatch(/JPY amount above zero/);
    expect(checkTxn(abroad(plain, 'JPY', MAX_CENTS + 1), l)).toMatch(/too large/);
  });

  it('is cleared from a transfer, which only moves home money', () => {
    const card = account('card', 0);
    const l = ledger({ accounts: [bank, card], buckets: [food], txns: [] });
    const moved = tidyTxn(abroad(transfer(bank, card, '2026-03-05', 5000), 'JPY', 3200), l);
    expect(moved.foreignCurrency).toBeNull();
    expect(moved.foreignCents).toBeNull();
    // An expense keeps it.
    expect(tidyTxn(yen, l)).toMatchObject({ foreignCurrency: 'JPY', foreignCents: 3200 });
  });

  it('shows on the Activity row, and the search box finds it by code or by name', () => {
    const l = ledger({ accounts: [bank], buckets: [food], txns: [yen, expense(bank, food, '2026-03-04', 900, 'Kopi')] });
    expect(activityRows(l)[0].detail).toBe('Food · JPY 3,200 · bank account');
    expect(activityRows(l, 'jpy').map((r) => r.title)).toEqual(['Sushi bar']);
    expect(activityRows(l, 'yen').map((r) => r.title)).toEqual(['Sushi bar']);
    expect(activityRows(l, 'usd')).toEqual([]);
  });
});
