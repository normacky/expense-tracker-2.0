/**
 * READING A RECEIPT OR AN INVOICE
 *
 * A photo of a receipt is first turned into lines of text by the photo
 * reader (see `ocr/read-photo.ts`). This file picks three things out of
 * those lines: the shop, the date and the total.
 *
 * It only READS. It never saves anything. What it finds is put into the Add
 * screen for you to check and save yourself.
 *
 * A PHOTO IS READ WITH MISTAKES. A "7" can come back as a "1", and "TOTAL"
 * as "T0TAL". So this file follows two rules:
 * - It only calls an amount the total when a line of the receipt NAMES it
 *   ("Total", "Grand total", "Amount due"). The biggest number is not
 *   proof: on a cash receipt the biggest number is the note you handed over.
 * - When the text does not settle something, it says so, and the screen
 *   asks. Two lines that name different totals, or a date like 03/04/2026
 *   that reads two ways, are never decided in secret.
 */

import { CURRENCY_PATTERN, currencyCode } from './alerts';
import { currencyOf } from './currency';
import { HOME_CURRENCY, MAX_CENTS, parseCents } from './money';
import { findDate } from './read-date';

export interface ReceiptAmount {
  /** The amount in cents. */
  cents: number;
  /** The currency's code when the receipt names one that is not the home currency. Otherwise null. */
  currency: string | null;
}

export interface ReceiptReading {
  /** The shop or company, as read. Empty when none was found. */
  payee: string;
  /** The total, when the receipt names exactly one. */
  total: ReceiptAmount | null;
  /** True when the same amount shows on another line too, such as the card payment line. */
  totalSeenTwice: boolean;
  /** True when the subtotal plus the tax and service lines come to the total. */
  totalAddsUp: boolean;
  /**
   * Amounts to choose from, largest first, when `total` is null:
   * either the receipt named two different totals, or it named none.
   */
  choices: ReceiptAmount[];
  /** The receipt's date. Null when none was found. */
  date: string | null;
  /** A second way to read the same date, when it is written like 03/04/2026. The screen asks which. */
  otherDate: string | null;
}

/** A receipt has fewer lines than this. More is cut, to keep reading fast. */
const MAX_LINES = 200;
/** How many amounts are offered when the receipt does not name its total. */
const MAX_CHOICES = 4;

// "12.50" or "1,234.50". Money on a receipt has two digits after the dot.
// A number with none ("Qty 2", "Table 14", a phone number) is not money here.
const MONEY = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)\\.\\d{2}';

interface LineAmount {
  cents: number;
  currency: string | null;
  /** The words in front of the amount, tidied for matching: "grandtotal", "gst", "visa". */
  label: string;
  line: number;
}

/**
 * Letters only, lower case, with the two digits a photo reader most often
 * swaps for letters put back: "T0TAL" and "TOTA1" both become "total".
 */
function squash(text: string): string {
  return text.toLowerCase().replace(/0/g, 'o').replace(/[1|]/g, 'l').replace(/[^a-z]/g, '');
}

/** True when two short words differ by at most one letter: "totai" is one letter off "total". */
function oneLetterOff(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  // Skip the differing letter in the longer word (or in both when they are the same length).
  const restA = a.slice(a.length >= b.length ? i + 1 : i);
  const restB = b.slice(b.length >= a.length ? i + 1 : i);
  return restA === restB;
}

/** The last amount written on a line, with the words before it. Null when the line has no amount. */
function amountOnLine(text: string, line: number): LineAmount | null {
  const pattern = new RegExp(`(^|[^\\d.,])(${MONEY})(?![\\d.,]\\d|\\d)`, 'g');
  let last: RegExpExecArray | null = null;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) last = match;
  if (!last) return null;
  const start = last.index + last[1].length;
  const cents = parseCents(last[2].replace(/,/g, ''));
  if (cents === null || cents <= 0 || cents > MAX_CENTS) return null;

  // A currency written right before the amount ("SGD 327.00", "S$14.15") or right after it ("12.50 MYR").
  const before = new RegExp(`(?:^|[^A-Za-z])(${CURRENCY_PATTERN})\\s?$`, 'i').exec(text.slice(0, start));
  const after = new RegExp(`^\\s?(${CURRENCY_PATTERN})(?![A-Za-z])`, 'i').exec(text.slice(start + last[2].length));
  const written = before?.[1] ?? after?.[1] ?? null;
  const code = written ? currencyCode(written) : null;
  // Only a currency the app knows, with cents, is passed on. Anything else is left for you to set.
  const known = code && code !== HOME_CURRENCY.code && currencyOf(code)?.decimals === 2 ? code : null;

  // The words in front: everything before the amount, and before its currency if one is written there.
  const words = text.slice(0, before ? before.index : start);
  return { cents, currency: known, label: squash(words), line };
}

// Words that name the amount to pay. The first list is the stronger one.
const STRONG = ['grandtotal', 'totaldue', 'amountdue', 'balancedue', 'totalpayable', 'amountpayable', 'totalamount', 'nettotal', 'netttotal', 'totaltopay', 'amounttopay'];
// A line that has "total" in it but is about something else.
const NOT_THE_TOTAL = ['subtotal', 'totalsavings', 'totalsaved', 'totaldiscount', 'totalitems', 'totalqty', 'totalquantity', 'totalgst', 'totaltax', 'totalvat', 'totalpoints', 'totalrounding', 'totalexcl', 'totalbefore'];

/** 2 for a strong name, 1 for a plain "Total" or "Nett", 0 for anything else. */
function totalStrength(label: string): 0 | 1 | 2 {
  if (label === '') return 0;
  if (NOT_THE_TOTAL.some((word) => label.includes(word))) return 0;
  if (STRONG.some((word) => label.includes(word) || (label.length === word.length && oneLetterOff(label, word)))) return 2;
  if (label === 'nett' || label === 'net') return 1;
  // "total", "totalsgd", "totalinclgst", and "totai" from a misread letter.
  if (label.startsWith('total') || oneLetterOff(label, 'total')) return 1;
  return 0;
}

const same = (a: ReceiptAmount, b: ReceiptAmount) => a.cents === b.cents && a.currency === b.currency;

/** The different amounts in a list, largest first. */
function distinct(amounts: ReceiptAmount[]): ReceiptAmount[] {
  const out: ReceiptAmount[] = [];
  for (const amount of amounts) {
    if (!out.some((seen) => same(seen, amount))) out.push({ cents: amount.cents, currency: amount.currency });
  }
  return out.sort((a, b) => b.cents - a.cents);
}

// Headings that are not a shop's name.
const NOT_A_NAME = /^(tax invoice|invoice|receipt|official receipt|sales receipt|cash sale|cash receipt|bill|customer copy|merchant copy|duplicate|reprint|welcome|thank you|thanks)\b/i;

/** Tidies a shop's name: ALL CAPS becomes Title Case, and it is kept short. */
function tidyName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.)]+$/g, '').trim();
  const letters = clean.replace(/[^A-Za-z]/g, '');
  const shouting = letters.length > 3 && letters === letters.toUpperCase();
  const cased = shouting ? clean.toLowerCase().replace(/(^|[\s\-&/(])([a-z])/g, (_, gap: string, letter: string) => gap + letter.toUpperCase()) : clean;
  return cased.slice(0, 40).trim();
}

/** The shop: the first line near the top that reads like a name. */
function findPayee(lines: string[]): string {
  for (const line of lines.slice(0, 8)) {
    const solid = line.replace(/\s/g, '');
    const letters = solid.replace(/[^A-Za-z]/g, '').length;
    if (letters < 3 || letters < solid.length * 0.6) continue; // mostly digits or symbols: an address or a number
    if (/^\d/.test(line.trim())) continue; // "12 Example Road"
    if (NOT_A_NAME.test(line.trim())) continue;
    if (new RegExp(MONEY).test(line)) continue; // an item line, not a name
    if (/\b(date|time|receipt no|invoice no|gst reg|uen|tel|table|cashier)\b/i.test(line)) continue;
    const name = tidyName(line);
    if (name.length >= 3) return name;
  }
  return '';
}

// A date on one of these lines is not the day you paid.
const NOT_THE_DAY = /\b(due|expiry|expires?|valid|until|member since|warranty|delivery|collect)/i;
// A receipt prints its date with the year. A line with no year on it ("2 Mar Hon Choy 5.00") is an item, not a date.
const HAS_A_YEAR = /(?:19|20)\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2}(?!\d)|[a-z]{3}[-' ]\d{2}(?![\d:.])/i;

/** The receipt's date, and its second reading when the numbers allow two. */
function findReceiptDate(lines: string[], today: string): { date: string | null; otherDate: string | null } {
  for (const line of lines) {
    if (NOT_THE_DAY.test(line) || !HAS_A_YEAR.test(line)) continue;
    const dayFirst = findDate(line, { order: 'dmy', today });
    if (!dayFirst) continue;
    // A receipt cannot be dated after today. A reading that says so is a wrong reading.
    const possible = (date: string | undefined) => (date && date <= today ? date : null);
    if (dayFirst.numbers !== 'either') {
      const date = possible(dayFirst.date);
      if (date) return { date, otherDate: null };
      continue;
    }
    const monthFirst = findDate(line, { order: 'mdy', today });
    const [a, b] = [possible(dayFirst.date), possible(monthFirst?.date)];
    if (a && b && a !== b) return { date: a, otherDate: b };
    if (a ?? b) return { date: a ?? b, otherDate: null };
  }
  return { date: null, otherDate: null };
}

/**
 * Reads the lines of a receipt. `today` comes from the store, like every
 * "today" in the app. Returns null when the lines hold no amount at all:
 * then there is nothing here to fill an entry in from.
 */
export function readReceipt(input: string[], today: string): ReceiptReading | null {
  const lines = input.slice(0, MAX_LINES).map((line) => line.replace(/\s+/g, ' ').trim()).filter((line) => line !== '');

  // "TOTAL" alone on a line, with its amount alone on the next line: columns
  // come apart like that in a photo. The two are put back together first.
  const money = new RegExp(MONEY);
  const amountAlone = new RegExp(`^\\W*(?:${CURRENCY_PATTERN})?\\s?${MONEY}\\W*$`, 'i');
  const joined: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const next = lines[i + 1];
    if (next && !money.test(lines[i]) && totalStrength(squash(lines[i])) > 0 && amountAlone.test(next)) {
      joined.push(`${lines[i]} ${next}`);
      i++;
    } else {
      joined.push(lines[i]);
    }
  }

  const counted: LineAmount[] = [];
  joined.forEach((text, index) => {
    const found = amountOnLine(text, index);
    if (found) counted.push(found);
  });
  if (counted.length === 0) return null;

  const strong = counted.filter((a) => totalStrength(a.label) === 2);
  const plain = counted.filter((a) => totalStrength(a.label) === 1);
  const named = distinct(strong.length > 0 ? strong : plain);
  const total = named.length === 1 ? named[0] : null;

  let totalSeenTwice = false;
  let totalAddsUp = false;
  if (total) {
    const namedLines = new Set((strong.length > 0 ? strong : plain).map((a) => a.line));
    totalSeenTwice = counted.some((a) => !namedLines.has(a.line) && a.cents === total.cents && totalStrength(a.label) === 0 && !a.label.includes('subtotal'));
    const subtotal = counted.find((a) => a.label.includes('subtotal'));
    const extras = counted.filter((a) => /^(gst|tax|vat|sst|servicecharge|svccharge|svc|service)/.test(a.label));
    totalAddsUp = !!subtotal && extras.length > 0 && subtotal.cents + extras.reduce((sum, a) => sum + a.cents, 0) === total.cents;
  }

  const choices = total ? [] : (named.length > 1 ? named : distinct(counted)).slice(0, MAX_CHOICES);
  return { payee: findPayee(lines), total, totalSeenTwice, totalAddsUp, choices, ...findReceiptDate(lines, today) };
}
