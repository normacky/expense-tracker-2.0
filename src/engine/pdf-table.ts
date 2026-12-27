/**
 * A PDF STATEMENT, TURNED INTO ROWS
 *
 * A CSV file is already a table: rows and columns. A PDF is not. A PDF only
 * says "draw this text at this spot on the page". A statement LOOKS like a
 * table to a person, but the file holds no rows and no columns.
 *
 * This file rebuilds the table. It takes every piece of text with where it
 * sits, and works out:
 * 1. which pieces sit on the same line,
 * 2. where the row of column names is ("Date  Description  Withdrawal ..."),
 * 3. which column each piece under it belongs to.
 *
 * What comes out has the same shape as a CSV file: a row of column names,
 * then one row per statement line. From there the SAME code reads both
 * (`readStatement` in statement.ts). Two kinds of file, one path for money.
 *
 * THE DANGER WITH A PDF: a line can be missed without any error. Thirty-nine
 * right lines look just like forty. So this file also picks up the balances
 * the statement prints, and `linesAddUp` checks the lines against them. If
 * they do not add up to the cent, the screen says so.
 *
 * Nothing here opens a file or talks to the internet. It only works on text
 * that was already read out of the PDF, on the phone.
 */

import { findDate } from './read-date';
import { readAmount, type PlusMeans, type StatementLine } from './statement';

/** One piece of text on a page. `x` runs from the left edge. `y` runs UP from the bottom, as PDFs measure. */
export interface PdfText {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfReading {
  /** Why nothing could be read, in plain words. Null when a table was found. */
  problem: string | null;
  /** A row of column names, then one row per line. The same shape as a CSV file. */
  rows: string[][];
  pages: number;
  /**
   * How many accounts the PDF's table holds. Banks often put all your
   * accounts in one PDF. `rows` and the balances below are for ONE of them:
   * the one asked for with `account` in `pdfToRows`.
   */
  accounts: number;
  /** The balance the statement says it starts with and ends with, in cents, when it prints them. */
  openingCents: number | null;
  closingCents: number | null;
  /** The closing balance exactly as printed, such as "301.68" or "50.00 CR". */
  closingText: string | null;
  /**
   * The last day of the period the statement says it covers, as "YYYY-MM-DD",
   * when it prints one such as "1 DEC 2026 TO 31 DEC 2026". Most statements
   * write their lines with no year ("05 DEC"). This says which year they mean.
   */
  periodEnd: string | null;
  /** Which column of `rows` holds the running balance, if the statement has one. */
  balanceColumn: number | null;
}

/** Text that sits together on a line, with no wide gap inside it. */
interface Segment {
  text: string;
  left: number;
  right: number;
}

interface Line {
  page: number;
  y: number;
  height: number;
  segments: Segment[];
}

interface Column {
  name: string;
  left: number;
  right: number;
  kind: 'date' | 'money' | 'text';
}

/** A row of column names found in the PDF, and the lines it sits on. */
interface Header {
  firstLine: number;
  lastLine: number;
  columns: Column[];
}

const NOTHING: Omit<PdfReading, 'problem'> = {
  rows: [], pages: 0, accounts: 0, openingCents: null, closingCents: null, closingText: null, periodEnd: null,
  balanceColumn: null,
};

// ---------------------------------------------------------------------------
// Step 1: pieces of text into lines
// ---------------------------------------------------------------------------

/**
 * Some statements draw a whole line as ONE piece of text, with runs of
 * spaces between the columns. This cuts such a piece at every run of two or
 * more spaces, and estimates where each part starts from its place in the text.
 */
function splitOnWideGaps(item: PdfText): PdfText[] {
  if (!/\s{2,}/.test(item.text.trim())) return [item];
  const perChar = item.text.length > 0 ? item.width / item.text.length : 0;
  const parts: PdfText[] = [];
  const pattern = /\S+(?: \S+)*/g; // words joined by single spaces
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(item.text)) !== null) {
    parts.push({
      text: match[0],
      x: item.x + match.index * perChar,
      y: item.y,
      width: match[0].length * perChar,
      height: item.height,
    });
  }
  return parts;
}

function toLines(pages: PdfText[][]): Line[] {
  const lines: Line[] = [];
  pages.forEach((page, pageIndex) => {
    const items = page
      .filter((item) => item.text.trim() !== '')
      .flatMap(splitOnWideGaps)
      // Top of the page first, then left to right.
      .sort((a, b) => b.y - a.y || a.x - b.x);

    const groups: PdfText[][] = [];
    for (const item of items) {
      const group = groups[groups.length - 1];
      // Text on one line shares a baseline. Allow a little wobble, less than half a letter's height.
      const height = Math.max(item.height, 1);
      if (group && Math.abs(group[0].y - item.y) <= Math.max(1.5, height * 0.45)) group.push(item);
      else groups.push([item]);
    }

    for (const group of groups) {
      group.sort((a, b) => a.x - b.x);
      const height = Math.max(...group.map((item) => item.height), 1);
      const segments: Segment[] = [];
      for (const item of group) {
        const text = item.text.trim().replace(/\s+/g, ' ');
        const last = segments[segments.length - 1];
        const gap = last ? item.x - last.right : Infinity;
        // A gap narrower than about one wide letter is a space between words, not between columns.
        if (last && gap <= Math.max(2, height * 0.6)) {
          last.text += (gap > height * 0.12 ? ' ' : '') + text;
          last.right = Math.max(last.right, item.x + item.width);
        } else {
          segments.push({ text, left: item.x, right: item.x + item.width });
        }
      }
      lines.push({ page: pageIndex, y: group[0].y, height, segments });
    }
  });
  return lines;
}

// ---------------------------------------------------------------------------
// Step 2: find the row of column names
// ---------------------------------------------------------------------------

const DATE_NAME = /date/i;
const MONEY_NAME = /withdraw|deposit|debit|credit|amount|amt|paid in|paid out|money in|money out|payments?$|receipts?$/i;
const BALANCE_NAME = /balance/i;
const TEXT_NAME = /description|details|particulars|narrative|transaction|merchant|payee|reference|remarks/i;
/** A line of column names has words only. A line with a number in it is data, or a summary box. */
const NAMES_ONLY = /^[A-Za-z$()\/.&'#:\- ]+$/;

const isNamesLine = (line: Line) => line.segments.length <= 12 && line.segments.every((s) => NAMES_ONLY.test(s.text));
const hasHeaderWord = (line: Line) =>
  line.segments.some((s) => DATE_NAME.test(s.text) || MONEY_NAME.test(s.text) || BALANCE_NAME.test(s.text) || TEXT_NAME.test(s.text));

/**
 * Column names are sometimes stacked on two lines: "Transaction" above
 * "Date". Pieces that sit above one another are joined into one name.
 *
 * Returns null when the lines cannot be one row of names: a piece that
 * spans two names, two pieces of one line landing in the same name, or a
 * piece that does not line up with the name it sits over. That is what a
 * title above the table looks like. Joining it in would glue columns
 * together, or turn "Description" into a date column because the title
 * happens to hold the word "date".
 *
 * "Lines up" means the two share a left edge, a right edge or a middle. The
 * lines of one table cell always do.
 */
function stackIntoColumns(lines: Line[]): Column[] | null {
  const stacks: (Segment & { lastLine: number })[] = [];
  for (let l = 0; l < lines.length; l++) {
    const near = Math.max(3, lines[l].height * 0.5);
    for (const segment of lines[l].segments) {
      const under = stacks.filter((s) => segment.left < s.right - 1 && segment.right > s.left + 1);
      if (under.length > 1) return null;
      if (under.length === 1) {
        if (under[0].lastLine === l) return null;
        const linedUp =
          Math.abs(under[0].left - segment.left) <= near ||
          Math.abs(under[0].right - segment.right) <= near ||
          Math.abs(under[0].left + under[0].right - segment.left - segment.right) <= near * 2;
        if (!linedUp) return null;
        under[0].text += ` ${segment.text}`;
        under[0].left = Math.min(under[0].left, segment.left);
        under[0].right = Math.max(under[0].right, segment.right);
        under[0].lastLine = l;
      } else {
        stacks.push({ ...segment, lastLine: l });
      }
    }
  }
  return stacks
    .sort((a, b) => a.left - b.left)
    .map((s) => ({
      name: s.text,
      left: s.left,
      right: s.right,
      kind: DATE_NAME.test(s.text) ? 'date' : MONEY_NAME.test(s.text) || BALANCE_NAME.test(s.text) ? 'money' : 'text',
    }));
}

const isHeader = (columns: Column[] | null): columns is Column[] =>
  !!columns && columns.some((c) => c.kind === 'date') && columns.some((c) => c.kind === 'money' && !BALANCE_NAME.test(c.name));

/** Every place in the PDF that looks like a row of column names. */
function findHeaders(lines: Line[]): Header[] {
  const headers: Header[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isNamesLine(lines[i]) || !hasHeaderWord(lines[i])) continue;
    // How far down do lines of names, sitting close under one another, go? Three lines at most.
    let last = i;
    while (
      last + 1 < lines.length &&
      last - i < 2 &&
      lines[last + 1].page === lines[i].page &&
      lines[last].y - lines[last + 1].y <= lines[last].height * 1.9 &&
      isNamesLine(lines[last + 1])
    ) {
      last++;
    }
    // The fewest lines that give a date column and an amount column are the row of names.
    for (let end = i; end <= last; end++) {
      const columns = stackIntoColumns(lines.slice(i, end + 1));
      if (!isHeader(columns)) continue;
      // A line under it may only add words to those names, such as "(S$)". It never adds a column.
      let used = end;
      let named = columns;
      while (used < last) {
        const taller = stackIntoColumns(lines.slice(i, used + 2));
        if (!isHeader(taller) || taller.length !== named.length) break;
        named = taller;
        used++;
      }
      headers.push({ firstLine: i, lastLine: used, columns: named });
      i = used;
      break;
    }
  }
  return headers;
}

// ---------------------------------------------------------------------------
// Step 3: the lines under the names, sorted into columns
// ---------------------------------------------------------------------------

/**
 * An amount with cents: "1,234.50", "12.50 CR", "(12.50)". A bare number such
 * as a reference is not one. Nor is an amount in another currency, such as
 * "JPY 3,200.00" under a card payment: that line only explains the S$ amount.
 */
const looksLikeMoney = (text: string) =>
  /\d[.,]\d{2}(?!\d)/.test(text) && !/^(?!SGD)[A-Za-z]{3}\s/.test(text) && readAmount(text) !== null;

/** Anything that could be an amount, even one this file cannot read: "1,571.30", "1,200", "12.5". */
const AMOUNT_LIKE = /\d[\d,]*\.\d{1,2}(?!\d)|\d{1,3}(?:,\d{3})+/;

// The ways a statement writes a date, as one pattern:
// 2026-12-01 | 01/12 or 01/12/2026 | 01 DEC, 01-Dec-26 or 01 DEC 2026 | Dec 1 or Dec 1, 2026.
// A two-digit year only counts when it is joined on with a dash or a slash.
// In "02 DEC 24 HR MART" the 24 is part of the shop's name, not the year.
const DATE_SHAPE =
  "(?:\\d{4}[\\/\\-.]\\d{1,2}[\\/\\-.]\\d{1,2}|\\d{1,2}[\\/\\-.]\\d{1,2}(?:[\\/\\-.](?:\\d{4}|\\d{2}))?|\\d{1,2}[ \\-]?[A-Za-z]{3,9}(?:[ ,\\-\\/]+\\d{4}|[\\-\\/']\\d{2})?|[A-Za-z]{3,9} \\d{1,2}(?:,? \\d{4})?)";
/** A piece of text that is a date and nothing else. */
const ONLY_DATE = new RegExp(`^${DATE_SHAPE}$`);
/** "01 DEC  FAST PAYMENT" drawn as one piece: the date, then the rest. */
const LEADING_DATE = new RegExp(`^(${DATE_SHAPE})\\s+(\\S.*)$`);

const isDate = (text: string, today: string) =>
  ONLY_DATE.test(text) && findDate(text, { order: 'dmy', today, wholeText: true }) !== null;

/**
 * Money columns are right-aligned: the numbers in one column all END at the
 * same place. So the places where numbers end, counted over the whole table,
 * show where the money columns really are. That works however the names
 * above them are lined up (left, centred or right).
 */
function mapMoneyColumns(lines: Line[], money: Column[]): (right: number) => number | null {
  // Group the right edges of every amount in the table.
  const ends: { right: number; count: number }[] = [];
  for (const line of lines) {
    for (const segment of line.segments) {
      if (!looksLikeMoney(segment.text)) continue;
      const near = ends.find((e) => Math.abs(e.right - segment.right) <= 3);
      if (near) {
        near.right = (near.right * near.count + segment.right) / (near.count + 1);
        near.count++;
      } else {
        ends.push({ right: segment.right, count: 1 });
      }
    }
  }
  // More groups than columns: the smallest groups are stray numbers, not columns.
  let groups = [...ends].sort((a, b) => b.count - a.count).slice(0, money.length).sort((a, b) => a.right - b.right);
  if (groups.length === 0 || money.length === 0) return () => null;

  // Pair groups with columns, keeping left-to-right order. Of all the ways to
  // do that, take the one where every group sits the same distance from its
  // column's name. (A column drawn 50 points right of its name is fine, as
  // long as its neighbours are too.)
  let best: number[] | null = null;
  let bestScore = Infinity;
  const tryPairing = (picked: number[], from: number) => {
    if (picked.length === groups.length) {
      const offsets = picked.map((columnIndex, g) => groups[g].right - money[columnIndex].right);
      const spread = Math.max(...offsets) - Math.min(...offsets);
      const mean = offsets.reduce((sum, offset) => sum + Math.abs(offset), 0) / offsets.length;
      // Spread matters most. The mean distance only breaks a tie.
      const score = spread * 1000 + mean;
      if (score < bestScore) {
        bestScore = score;
        best = [...picked];
      }
      return;
    }
    for (let c = from; c <= money.length - (groups.length - picked.length); c++) tryPairing([...picked, c], c + 1);
  };
  tryPairing([], 0);
  const pairing: number[] = best ?? [];

  return (right: number) => {
    let nearest = 0;
    for (let g = 1; g < groups.length; g++) {
      if (Math.abs(groups[g].right - right) < Math.abs(groups[nearest].right - right)) nearest = g;
    }
    return pairing[nearest] ?? null;
  };
}

/**
 * The column that takes the words of each line. A name such as "Description"
 * wins. Failing that, any other named text column. Failing that, one extra
 * column at the end.
 */
// A date written with its year: "31 DEC 2026", "31 December, 2026", "31/12/2026" or "2026-12-31".
const DATED =
  '(?:\\d{1,2}[ \\-]?[A-Za-z]{3,9}[ ,\\-]+\\d{4}|\\d{1,2}[\\/\\-.]\\d{1,2}[\\/\\-.]\\d{4}|\\d{4}[\\/\\-.]\\d{1,2}[\\/\\-.]\\d{1,2})';
// Two such dates with "to" or a dash between them: the period a statement covers.
// The first date must not start in the middle of a number, such as an account number.
const PERIOD = new RegExp(`(?:^|[^\\d\\/\\-.])(${DATED})\\s*(?:to|until|through|-|–|—)\\s*(${DATED})(?!\\d)`, 'i');

/**
 * The last day of the period the statement covers, if it prints one.
 * The first one in the PDF is used: it sits in the heading of page one.
 */
function findPeriodEnd(lines: Line[], today: string): string | null {
  for (const line of lines) {
    const match = PERIOD.exec(line.segments.map((segment) => segment.text).join(' '));
    if (!match) continue;
    const start = findDate(match[1], { order: 'dmy', today, wholeText: true });
    const end = findDate(match[2], { order: 'dmy', today, wholeText: true });
    // A period runs forwards. An end date that reads two ways (03/04/2026) settles nothing, so it is not used.
    if (start && end && end.numbers !== 'either' && end.date >= start.date) return end.date;
  }
  return null;
}

const dateColumnsOf = (columns: Column[]) => columns.map((c, i) => (c.kind === 'date' ? i : -1)).filter((i) => i >= 0);

function textColumnOf(columns: Column[]): number {
  const best = columns.findIndex((c) => c.kind === 'text' && /description|details|particulars|narrative|merchant|payee/i.test(c.name));
  if (best >= 0) return best;
  const next = columns.findIndex((c) => c.kind === 'text' && TEXT_NAME.test(c.name));
  return next >= 0 ? next : columns.length;
}

interface BuiltRow {
  cells: string[];
  line: Line;
  hasDate: boolean;
  hasMoney: boolean;
  /** The line's words, leaving out its dates. */
  words: string;
}

/** Lines that state a balance rather than a payment. */
const OPENING_ROW = /balance\s*b\s*\/?\s*f|brought\s*forward|opening\s*balance|previous\s*(statement\s*)?balance|balance\s*from\s*(the\s*)?(previous|last)/i;
const CLOSING_ROW = /balance\s*c\s*\/?\s*f|carried\s*forward|closing\s*balance|new\s*balance|ending\s*balance|total\s*balance|outstanding\s*balance|total\s*amount\s*due/i;

/** A balance as a signed number of cents. "DR" after it means overdrawn, so below zero. */
function readBalance(text: string): number | null {
  const amount = readAmount(text);
  if (!amount) return null;
  return amount.marked === 'out' ? -Math.abs(amount.cents) : amount.cents;
}

/** The lines of one account. A PDF with three accounts in it gives three of these. */
interface Part {
  rows: string[][];
  openingCents: number | null;
  closingCents: number | null;
  closingText: string | null;
  /** The running balance beside the newest line read so far. */
  lastBalance: number | null;
}

/**
 * Turns the text of a PDF into rows.
 * `pages` holds, for each page, every piece of text with its place.
 * `today` is only used to tell whether a piece of text is a date.
 * `account` picks one account when the PDF holds several: 0 is the first.
 */
export function pdfToRows(pages: PdfText[][], today: string, account = 0): PdfReading {
  const lines = toLines(pages);
  if (lines.length === 0) {
    return {
      ...NOTHING,
      pages: pages.length,
      problem:
        'This PDF has no text in it. It is probably a scan, which is a picture of the pages. The app cannot read those yet. Look for a CSV download instead.',
    };
  }

  const periodEnd = findPeriodEnd(lines, today);
  const headers = findHeaders(lines);
  const sameNames = (a: Header, b: Header) =>
    a.columns.map((c) => c.name.toLowerCase()).join('|') === b.columns.map((c) => c.name.toLowerCase()).join('|');

  // Build the rows under each row of names, up to the next row of names.
  const regionOf = (h: number) =>
    lines.slice(headers[h].lastLine + 1, h + 1 < headers.length ? headers[h + 1].firstLine : lines.length);
  const moneyOf = (header: Header) => header.columns.filter((c) => c.kind === 'money');

  const build = (header: Header, region: Line[], moneyFor: (right: number) => number | null): BuiltRow[] => {
    const dateColumns = header.columns.map((c, i) => (c.kind === 'date' ? i : -1)).filter((i) => i >= 0);
    const moneyColumns = header.columns.map((c, i) => (c.kind === 'money' ? i : -1)).filter((i) => i >= 0);
    // Everything that is not a date or an amount is the description.
    const textColumn = textColumnOf(header.columns);
    const width = Math.max(header.columns.length, textColumn + 1);

    const rows: BuiltRow[] = [];
    for (const line of region) {
      const cells: string[] = new Array(width).fill('');
      const put = (index: number, text: string) => {
        cells[index] = cells[index] === '' ? text : `${cells[index]} ${text}`;
      };
      let datesSeen = 0;
      let hasMoney = false;
      let lastMoney: { index: number; right: number } | null = null;

      for (const segment of line.segments) {
        let text = segment.text;
        // A DR or CR mark drawn on its own, right after an amount, belongs to that amount.
        if (lastMoney && /^(cr|dr)\.?$/i.test(text) && segment.left - lastMoney.right <= 16) {
          put(lastMoney.index, text);
          continue;
        }
        if (looksLikeMoney(text)) {
          const which = moneyFor(segment.right);
          if (which !== null) {
            const index = moneyColumns[which];
            put(index, text);
            hasMoney = true;
            lastMoney = { index, right: segment.right };
            continue;
          }
        }
        // A date, alone or at the front of a longer piece. Only as many as the statement has date columns.
        // Peel dates off the front, one for each date column the statement has:
        // "01 DEC", or "01 DEC 02 DEC FAST PAYMENT" drawn as one piece.
        while (datesSeen < dateColumns.length && text !== '') {
          if (isDate(text, today)) {
            put(dateColumns[datesSeen++], text);
            text = '';
            break;
          }
          const lead = LEADING_DATE.exec(text);
          if (!lead || !isDate(lead[1], today)) break;
          put(dateColumns[datesSeen++], lead[1]);
          text = lead[2];
        }
        if (text !== '') put(textColumn, text);
      }
      rows.push({ cells, line, hasDate: datesSeen > 0, hasMoney, words: cells[textColumn] ?? '' });
    }
    return rows;
  };

  // A PDF can hold a summary box that looks like column names too. The real
  // table is the one with the most lines that have both a date and an amount.
  let best: { header: Header; score: number } | null = null;
  headers.forEach((header, h) => {
    const region = regionOf(h);
    const rows = build(header, region, mapMoneyColumns(region, moneyOf(header)));
    // An entry is a line with a date and an amount, or a date line with its amount on the next line.
    const score = rows.filter((row, r) => {
      if (!row.hasDate) return false;
      const next = rows[r + 1];
      return row.hasMoney || (!!next && !next.hasDate && next.hasMoney);
    }).length;
    if (score > 0 && (!best || score > best.score)) best = { header, score };
  });
  const chosen = best as { header: Header; score: number } | null;
  if (!chosen) {
    return {
      ...NOTHING,
      pages: pages.length,
      periodEnd,
      problem:
        'I couldn’t find a table of entries in this PDF. It needs a row of column names with a date and an amount, such as: Date, Description, Withdrawal, Deposit.',
    };
  }

  // The same row of names is printed again on every page. All of them are one
  // table, so the money columns are worked out once, from every page together.
  const pagesOfTable = headers.map((header, h) => (sameNames(header, chosen.header) ? h : -1)).filter((h) => h >= 0);
  const moneyFor = mapMoneyColumns(pagesOfTable.flatMap(regionOf), moneyOf(chosen.header));
  const all: BuiltRow[] = pagesOfTable.flatMap((h) => build(headers[h], regionOf(h), moneyFor));
  const columns = chosen.header.columns;
  const names = columns.map((c) => c.name);
  const width = Math.max(...all.map((row) => row.cells.length), names.length);
  while (names.length < width) names.push('Description');
  const textColumn = textColumnOf(columns);
  const balanceIndex = columns.findIndex((c) => BALANCE_NAME.test(c.name));
  const balanceColumn = balanceIndex >= 0 ? balanceIndex : null;

  // Banks often put several accounts in one PDF, each under the same column
  // names. Mixing them would offer you another account's lines to add here.
  // So the table is cut into parts, one per account, and only one is returned.
  const newPart = (): Part => ({ rows: [], openingCents: null, closingCents: null, closingText: null, lastBalance: null });
  const parts: Part[] = [newPart()];
  let part = parts[0];
  // A page heading such as "1 DEC 2026 TO 31 DEC 2026" starts with a date and
  // has no amount, so it looks like half an entry. It is dropped at the end,
  // but only if nothing on its own line could be an amount. A line that has a
  // date and something amount-like that could not be read is KEPT, so the
  // screen reports it as a line it could not read.
  const headings = new Set<string[]>();

  // The last row kept, so a line that carries on from it can be joined to it.
  let lastLine: Line | null = null;
  let lastHasDate = false;
  let lastHasMoney = false;

  for (const row of all) {
    const text = row.cells[textColumn] ?? '';

    // "BALANCE B/F 1,000.00": a balance, not a payment. Keep the number for the check, leave the row out.
    const opening = OPENING_ROW.test(text);
    const closing = !opening && CLOSING_ROW.test(text);
    if (opening || closing) {
      const amounts = row.cells.filter((cell, i) => columns[i]?.kind === 'money' && cell !== '');
      const written = (balanceColumn !== null && row.cells[balanceColumn]) || amounts[amounts.length - 1] || '';
      const cents = readBalance(written);
      if (opening) {
        // A balance brought forward after some entries. Either the same
        // account carries on over the page, and the amount is the one it
        // left off at. Or it is a different amount: the next account starts.
        const carriesOn =
          part.rows.length === 0 || cents === null || cents === part.closingCents || cents === part.lastBalance;
        if (!carriesOn) {
          part = newPart();
          parts.push(part);
        }
        if (cents !== null) part.openingCents ??= cents;
      } else if (cents !== null) {
        part.closingCents = cents;
        part.closingText = written;
      }
      lastLine = null;
      continue;
    }

    // Does this line sit right under the last kept row, on the same page?
    const follows: boolean =
      lastLine !== null && lastLine.page === row.line.page && lastLine.y - row.line.y <= lastLine.height * 2.6;

    // A long description runs onto the next line. That line has no date and no amount: join it on.
    if (!row.hasDate && !row.hasMoney) {
      if (follows && text !== '') {
        const target = part.rows[part.rows.length - 1];
        target[textColumn] = `${target[textColumn]} ${text}`.trim();
        lastLine = row.line;
      }
      continue;
    }
    // The date on one line and the amount on the next: one entry, drawn on two lines.
    const noteBalance = (cells: string[]) => {
      const balance = balanceColumn !== null ? readBalance(cells[balanceColumn] ?? '') : null;
      if (balance !== null) part.lastBalance = balance;
    };
    if (follows && lastHasDate && !lastHasMoney && !row.hasDate && row.hasMoney) {
      const target = part.rows[part.rows.length - 1];
      row.cells.forEach((cell, i) => {
        if (cell !== '') target[i] = target[i] === '' ? cell : `${target[i]} ${cell}`;
      });
      headings.delete(target); // it was an entry after all
      noteBalance(target);
      lastHasMoney = true;
      lastLine = row.line;
      continue;
    }

    const cells = [...row.cells];
    while (cells.length < width) cells.push('');
    part.rows.push(cells);
    if (row.hasDate && !row.hasMoney && !AMOUNT_LIKE.test(row.words)) headings.add(cells);
    else if (row.hasDate && row.hasMoney) noteBalance(cells);
    lastLine = row.line;
    lastHasDate = row.hasDate;
    lastHasMoney = row.hasMoney;
  }

  // Only parts with at least one entry count as an account.
  const isEntry = (cells: string[]) => !headings.has(cells);
  const real = parts
    .map((p) => ({ ...p, rows: p.rows.filter(isEntry) }))
    .filter((p) => p.rows.some((cells) => dateColumnsOf(columns).some((i) => cells[i] !== '')));
  const picked = real[Math.min(Math.max(account, 0), real.length - 1)] ?? { ...newPart() };
  return {
    problem: null,
    rows: [names, ...picked.rows],
    pages: pages.length,
    accounts: Math.max(real.length, 1),
    openingCents: picked.openingCents,
    closingCents: picked.closingCents,
    closingText: picked.closingText,
    periodEnd,
    balanceColumn,
  };
}

export interface AddUpCheck {
  /**
   * 'adds-up': the lines match the statement's own balances, to the cent.
   * 'gap': they do not. A line is missing or misread.
   * 'no-balances': the statement prints no balances to check against.
   */
  verdict: 'adds-up' | 'gap' | 'no-balances';
  /** How far off the lines are, in cents. Zero unless the verdict is 'gap'. */
  gapCents: number;
}

/**
 * THE COMPLETENESS CHECK. Do the lines that were read add up to the balances
 * the statement itself prints? The tolerance is zero: one cent off is a gap.
 *
 * A bank statement's balance goes UP with money in. A card statement's
 * balance (what you owe) goes DOWN with money in. So the lines pass if they
 * explain the change in balance read either way. A missing line fails both.
 *
 * `balanceIsOwed` only sharpens the size of a gap. Pass true for a card and
 * false for a bank account, and the gap is the amount that is missing. Left
 * out, the gap is the smaller of the two ways of reading it.
 */
export function linesAddUp(reading: PdfReading, lines: StatementLine[], balanceIsOwed?: boolean): AddUpCheck {
  const none: AddUpCheck = { verdict: 'no-balances', gapCents: 0 };
  const verdict = (sum: number, change: number): AddUpCheck => {
    if (sum === change || sum === -change) return { verdict: 'adds-up', gapCents: 0 };
    const asHeld = Math.abs(sum - change);
    const asOwed = Math.abs(sum + change);
    const gapCents = balanceIsOwed === undefined ? Math.min(asHeld, asOwed) : balanceIsOwed ? asOwed : asHeld;
    return { verdict: 'gap', gapCents };
  };
  const total = lines.reduce((sum, line) => sum + line.cents, 0);

  // Best: the statement prints a balance brought forward and a balance carried forward.
  if (reading.openingCents !== null && reading.closingCents !== null) {
    return verdict(total, reading.closingCents - reading.openingCents);
  }

  // Next best: a running balance beside every line. From the first line's
  // balance to the last line's, the lines in between must explain the change.
  if (reading.balanceColumn !== null) {
    const withBalance = lines
      .map((line) => ({ line, balance: readBalance(reading.rows[line.row - 1]?.[reading.balanceColumn as number] ?? '') }))
      .filter((entry): entry is { line: StatementLine; balance: number } => entry.balance !== null);
    if (withBalance.length !== lines.length || lines.length < 2) {
      // With an opening balance printed, the last running balance closes the check.
      const last = withBalance[withBalance.length - 1];
      if (reading.openingCents !== null && last && withBalance.length === lines.length) {
        return verdict(total, last.balance - reading.openingCents);
      }
      return none;
    }
    const first = withBalance[0];
    const last = withBalance[withBalance.length - 1];
    if (reading.openingCents !== null) return verdict(total, last.balance - reading.openingCents);
    // Oldest line first: the first balance already includes the first line.
    const oldestFirst = verdict(total - first.line.cents, last.balance - first.balance);
    // Newest line first: the last balance already includes the last line.
    const newestFirst = verdict(total - last.line.cents, first.balance - last.balance);
    if (oldestFirst.verdict === 'adds-up' || newestFirst.verdict === 'adds-up') return { verdict: 'adds-up', gapCents: 0 };
    return first.line.date > last.line.date ? newestFirst : oldestFirst;
  }
  return none;
}

/**
 * When a statement has one Amount column and marks only some lines (CR for
 * money in), the plain amounts could run either way. The statement's own
 * balances can settle it: if the lines add up one way and not the other, the
 * file has PROVED which way is right, and the screen need not ask.
 *
 * `asOut` and `asIn` are the same file read both ways. Returns null when the
 * balances do not settle it. Then the screen asks, as it does for a CSV file.
 */
export function provenPlusMeans(reading: PdfReading, asOut: StatementLine[], asIn: StatementLine[]): PlusMeans | null {
  const out = linesAddUp(reading, asOut).verdict === 'adds-up';
  const into = linesAddUp(reading, asIn).verdict === 'adds-up';
  if (out === into) return null;
  return out ? 'out' : 'in';
}

/**
 * The statement's closing balance, in the app's terms: money you have is a
 * plus, money you owe is a minus. Null when the PDF prints none.
 *
 * A card statement prints what you owe as a plain number, and marks it CR
 * when the card is in credit. A bank statement is the other way round: a
 * plain number is money you have, and DR means overdrawn.
 */
export function closingBalance(reading: PdfReading, lines: StatementLine[], isCard: boolean): number | null {
  let written = reading.closingText;
  if (written === null && reading.balanceColumn !== null && lines.length > 0) {
    // No closing balance is printed, but there is a balance beside every line. The newest line's is the closing one.
    const first = lines[0];
    const last = lines[lines.length - 1];
    const newest = first.date > last.date ? first : last;
    written = reading.rows[newest.row - 1]?.[reading.balanceColumn] ?? null;
  }
  const amount = written ? readAmount(written) : null;
  if (!amount) return null;
  const size = Math.abs(amount.cents);
  const minus = amount.cents < 0;
  if (isCard) return amount.marked === 'in' || minus ? size : -size;
  return amount.marked === 'out' || minus ? -size : size;
}
