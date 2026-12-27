/**
 * PDF statements, tested from the file to the finished lines.
 *
 * Each test opens a made-up sample PDF with the same reader the phone uses
 * (PDF.js, in vendor/pdfjs), rebuilds the table, and reads the lines.
 * See fixtures/README.md: every sample is invented.
 *
 * @jest-environment node
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import { closingBalance, linesAddUp, pdfToRows, provenPlusMeans, type PdfText } from '../../engine/pdf-table';
import { readStatement } from '../../engine/statement';
import { extractPdfText, type PdfJs } from '../extract-text';

// The reader is plain JavaScript kept in the repo. `require` loads it as it is.
/* eslint-disable @typescript-eslint/no-require-imports */
// Outside a browser, PDF.js prints two warnings as it loads, about drawing
// pages. The app never draws a page, so they are kept out of the test output.
const realLog = console.log;
console.log = () => {};
const pdfjs: PdfJs = require('../../../vendor/pdfjs/pdf.min.js');
console.log = realLog;
// Handing PDF.js its "worker" directly makes it do the decoding in this same
// process. The phone does the same inside its hidden web view.
(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = require('../../../vendor/pdfjs/pdf.worker.min.js');
/* eslint-enable @typescript-eslint/no-require-imports */

/** The samples are dated December 2026. "Today" is a few days after the statement. */
const today = '2027-01-05';

const sample = (name: string) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', name)));

async function textOf(name: string): Promise<PdfText[][]> {
  const outcome = await extractPdfText(pdfjs, sample(name));
  if ('problem' in outcome) throw new Error(`could not read ${name}: ${outcome.problem}`);
  return outcome.pages;
}

async function read(name: string) {
  const reading = pdfToRows(await textOf(name), today);
  const statement = readStatement(reading.rows, { dateOrder: null, plusMeans: null, today });
  return { reading, statement, lines: statement.lines.map((l) => [l.date, l.description, l.cents] as const) };
}

describe('a bank statement PDF (two pages, names on two lines)', () => {
  it('reads every line, on both pages, with money out as a minus', async () => {
    const { reading, statement, lines } = await read('bank-statement.pdf');
    expect(reading.problem).toBeNull();
    expect(reading.pages).toBe(2);
    expect(statement.problem).toBeNull();
    expect(lines).toEqual([
      ['2026-12-01', 'FAST PAYMENT RENT DECEMBER TO LANDLORD CO', -120000],
      ['2026-12-03', 'NETS DEBIT GROCER ONE', -8640],
      ['2026-12-05', 'GIRO SALARY ACME PTE LTD', 470000],
      ['2026-12-09', 'POINT-OF-SALE 24 HR MART', -1250],
      ['2026-12-12', 'BILL PAYMENT POWER CO REF 000123456', -14320],
      ['2026-12-18', 'ATM WITHDRAWAL', -10000],
      ['2026-12-22', 'INTEREST CREDIT', 2000],
      ['2026-12-28', 'DEBIT PURCHASE BOOK SHOP', -2920],
    ]);
  });

  it('joins the two-line column names, and uses the day you paid, not the day it was posted', async () => {
    const { reading, lines } = await read('bank-statement.pdf');
    expect(reading.rows[0].slice(0, 2)).toEqual(['Transaction Date', 'Value Date']);
    // 09 DEC was posted on 10 DEC, and 28 DEC on 29 DEC.
    expect(lines.map((l) => l[0])).toContain('2026-12-09');
    expect(lines.map((l) => l[0])).not.toContain('2026-12-10');
  });

  it('does not take "24 HR MART" for the year 2024', async () => {
    const { lines } = await read('bank-statement.pdf');
    expect(lines.find((l) => l[1].includes('24 HR MART'))?.[0]).toBe('2026-12-09');
  });

  it('needs no questions: the file settles the dates and which way the money ran', async () => {
    const { statement } = await read('bank-statement.pdf');
    expect(statement.dateOrderUnclear).toBe(false);
    expect(statement.plusMeansUnclear).toBe(false);
  });

  it('picks up the balance brought forward and the last balance carried forward', async () => {
    const { reading } = await read('bank-statement.pdf');
    expect(reading.openingCents).toBe(250000);
    // Page 1 carries 5,757.90 forward. The statement ends on 5,648.70.
    expect(reading.closingCents).toBe(564870);
  });

  it('THE COMPLETENESS CHECK: the lines add up to the statement’s own balances', async () => {
    const { reading, statement } = await read('bank-statement.pdf');
    expect(linesAddUp(reading, statement.lines)).toEqual({ verdict: 'adds-up', gapCents: 0 });
  });

  it('THE COMPLETENESS CHECK catches one missing line, to the cent', async () => {
    // Take the "NETS DEBIT GROCER ONE 86.40" line off the page, as if the reader had missed it.
    const pages = await textOf('bank-statement.pdf');
    const lineY = pages[0].find((item) => item.text.includes('GROCER ONE'))?.y;
    expect(lineY).toBeDefined();
    const without = [pages[0].filter((item) => item.y !== lineY), pages[1]];

    const reading = pdfToRows(without, today);
    const statement = readStatement(reading.rows, { dateOrder: null, plusMeans: null, today });
    expect(statement.lines).toHaveLength(7);
    expect(linesAddUp(reading, statement.lines)).toEqual({ verdict: 'gap', gapCents: 8640 });
  });

  it('reports the totals row as left out, and nothing else', async () => {
    const { statement } = await read('bank-statement.pdf');
    // "Total Withdrawals/Deposits 1,571.30 4,720.00" has amounts and no date.
    expect(statement.skippedRows).toBe(1);
  });
});

describe('a second bank layout (Debit and Credit, a running balance, full dates)', () => {
  it('reads every line', async () => {
    const { reading, statement, lines } = await read('bank-statement-2.pdf');
    expect(reading.problem).toBeNull();
    expect(statement.problem).toBeNull();
    expect(lines).toEqual([
      ['2026-12-01', 'TRANSFER FROM SAVINGS', 50000],
      ['2026-12-02', 'COFFEE HOUSE', -650],
      ['2026-12-05', 'TRANSPORT TOP-UP', -4000],
      ['2026-12-13', 'CASH DEPOSIT', 12000],
      ['2026-12-20', 'PHONE BILL', -5800],
    ]);
    expect(statement.skippedRows).toBe(0);
  });

  it('settles the date order from 13/12 and 20/12', async () => {
    const { statement } = await read('bank-statement-2.pdf');
    expect(statement.dateOrderUnclear).toBe(false);
  });

  it('checks the lines against the running balance, as it prints no balance brought forward', async () => {
    const { reading, statement } = await read('bank-statement-2.pdf');
    expect(reading.openingCents).toBeNull();
    expect(reading.balanceColumn).not.toBeNull();
    expect(linesAddUp(reading, statement.lines)).toEqual({ verdict: 'adds-up', gapCents: 0 });
  });

  it('the running balance catches a missing line in the middle', async () => {
    const pages = await textOf('bank-statement-2.pdf');
    const lineY = pages[0].find((item) => item.text.includes('TRANSPORT TOP-UP'))?.y;
    const without = [pages[0].filter((item) => Math.abs(item.y - (lineY as number)) > 1)];
    const reading = pdfToRows(without, today);
    const statement = readStatement(reading.rows, { dateOrder: null, plusMeans: null, today });
    expect(statement.lines).toHaveLength(4);
    expect(linesAddUp(reading, statement.lines)).toEqual({ verdict: 'gap', gapCents: 4000 });
  });
});

describe('a credit card statement PDF (one Amount column, a summary box above the table)', () => {
  it('reads the table, not the summary box that also has a "date" and an "amount"', async () => {
    const { reading } = await read('card-statement.pdf');
    expect(reading.problem).toBeNull();
    expect(reading.rows[0]).toEqual(['Transaction Date', 'Posting Date', 'Description', 'Amount (S$)']);
  });

  it('reads every line. CR marks money in. The rest waits for the question', async () => {
    const { statement, lines } = await read('card-statement.pdf');
    expect(statement.problem).toBeNull();
    // A card shows spending as a plain plus. The file cannot say which way that runs, so the screen asks.
    expect(statement.plusMeansUnclear).toBe(true);
    expect(lines.map((l) => [l[0], l[1]])).toEqual([
      ['2026-12-02', 'PAYMENT - THANK YOU'],
      ['2026-12-04', 'KOPI PLACE SINGAPORE SG'],
      ['2026-12-07', 'ONLINE STORE *ORDER 1234'],
      ['2026-12-10', 'TOKYO RAMEN BAR JP FOREIGN CURRENCY JPY 3,200.00'],
      ['2026-12-15', 'GROCER ONE'],
      ['2026-12-20', 'REFUND ONLINE STORE'],
    ]);
  });

  it('once told that a plus is money out, the amounts come out right', async () => {
    const reading = pdfToRows(await textOf('card-statement.pdf'), today);
    const statement = readStatement(reading.rows, { dateOrder: null, plusMeans: 'out', today });
    expect(statement.lines.map((l) => l.cents)).toEqual([98050, -1280, -19900, -2848, -8640, 2500]);
    expect(statement.skippedRows).toBe(0);
  });

  it('does not take the amount in another currency (JPY 3,200.00) for a payment', async () => {
    const reading = pdfToRows(await textOf('card-statement.pdf'), today);
    const statement = readStatement(reading.rows, { dateOrder: null, plusMeans: 'out', today });
    expect(statement.lines.some((l) => Math.abs(l.cents) === 320000)).toBe(false);
  });

  it('picks up the previous balance and the new balance, and the lines add up to them', async () => {
    const reading = pdfToRows(await textOf('card-statement.pdf'), today);
    expect(reading.openingCents).toBe(98050);
    expect(reading.closingCents).toBe(30168);
    // A card's balance is what you owe, so it falls when money comes in. The check allows for that.
    for (const plusMeans of ['out', 'in'] as const) {
      const statement = readStatement(reading.rows, { dateOrder: null, plusMeans, today });
      expect(linesAddUp(reading, statement.lines).verdict).toBe(plusMeans === 'out' ? 'adds-up' : 'gap');
    }
  });
});

describe('one PDF that holds two accounts', () => {
  const readAccount = async (account: number) => {
    const reading = pdfToRows(await textOf('two-accounts.pdf'), today, account);
    const statement = readStatement(reading.rows, { dateOrder: null, plusMeans: null, today });
    return { reading, statement, lines: statement.lines.map((l) => [l.date, l.description, l.cents] as const) };
  };

  it('says there are two, and gives the first unless asked for another', async () => {
    const { reading, lines } = await readAccount(0);
    expect(reading.accounts).toBe(2);
    expect(lines).toEqual([
      ['2026-12-02', 'NETS DEBIT KOPI PLACE', -420],
      ['2026-12-10', 'FAST TRANSFER TO SAVER', -30000],
      ['2026-12-20', 'GIRO SALARY ACME PTE LTD', 200000],
    ]);
  });

  it('NEVER mixes them: the second account has only its own lines and its own balances', async () => {
    const { reading, statement, lines } = await readAccount(1);
    expect(lines).toEqual([
      ['2026-12-10', 'FAST TRANSFER FROM EVERYDAY', 30000],
      ['2026-12-31', 'INTEREST CREDIT', 850],
    ]);
    expect(reading.openingCents).toBe(1000000);
    expect(reading.closingCents).toBe(1030850);
    expect(linesAddUp(reading, statement.lines).verdict).toBe('adds-up');
  });

  it('each account adds up on its own', async () => {
    const first = await readAccount(0);
    expect(first.reading.openingCents).toBe(80000);
    expect(first.reading.closingCents).toBe(249580);
    expect(linesAddUp(first.reading, first.statement.lines).verdict).toBe('adds-up');
  });

  it('asking for an account that is not there gives the last one, not a crash', async () => {
    expect((await readAccount(7)).lines).toEqual((await readAccount(1)).lines);
    expect((await readAccount(-3)).lines).toEqual((await readAccount(0)).lines);
  });

  it('a balance brought forward on a new page is the SAME account, not a second one', async () => {
    expect((await read('bank-statement.pdf')).reading.accounts).toBe(1);
    expect((await read('bank-statement-2.pdf')).reading.accounts).toBe(1);
    expect((await read('card-statement.pdf')).reading.accounts).toBe(1);
  });
});

describe('what the statement’s own balances can settle', () => {
  const bothWays = async (name: string) => {
    const reading = pdfToRows(await textOf(name), today);
    const asOut = readStatement(reading.rows, { dateOrder: null, plusMeans: 'out', today }).lines;
    const asIn = readStatement(reading.rows, { dateOrder: null, plusMeans: 'in', today }).lines;
    return { reading, asOut, asIn };
  };

  it('the card’s balances PROVE that a plain amount is money out, so the screen need not ask', async () => {
    const { reading, asOut, asIn } = await bothWays('card-statement.pdf');
    expect(provenPlusMeans(reading, asOut, asIn)).toBe('out');
  });

  it('proves nothing when both ways add up (the statement has Withdrawal and Deposit columns)', async () => {
    const { reading, asOut, asIn } = await bothWays('bank-statement.pdf');
    expect(provenPlusMeans(reading, asOut, asIn)).toBeNull();
  });

  it('proves nothing when a line is missing, so the screen asks as usual', async () => {
    const pages = await textOf('card-statement.pdf');
    const lineY = pages[0].find((item) => item.text.includes('GROCER ONE'))?.y as number;
    const reading = pdfToRows([pages[0].filter((item) => Math.abs(item.y - lineY) > 1)], today);
    const asOut = readStatement(reading.rows, { dateOrder: null, plusMeans: 'out', today }).lines;
    const asIn = readStatement(reading.rows, { dateOrder: null, plusMeans: 'in', today }).lines;
    expect(provenPlusMeans(reading, asOut, asIn)).toBeNull();
  });

  it('the closing balance: a bank account’s is money you have', async () => {
    const { reading, statement } = await read('bank-statement.pdf');
    expect(closingBalance(reading, statement.lines, false)).toBe(564870);
  });

  it('the closing balance: a card’s is money you owe, so it counts as a minus', async () => {
    const { reading, asOut } = await bothWays('card-statement.pdf');
    expect(closingBalance(reading, asOut, true)).toBe(-30168);
  });

  it('the closing balance: with none printed, the balance beside the newest line is used', async () => {
    const { reading, statement } = await read('bank-statement-2.pdf');
    expect(reading.closingText).toBeNull();
    expect(closingBalance(reading, statement.lines, false)).toBe(151550);
  });
});

describe('which year the lines mean', () => {
  it('finds the period the statement says it covers', async () => {
    expect((await read('bank-statement.pdf')).reading.periodEnd).toBe('2026-12-31');
    expect((await read('bank-statement-2.pdf')).reading.periodEnd).toBe('2026-12-31');
    expect((await read('two-accounts.pdf')).reading.periodEnd).toBe('2026-12-31');
    // The card sample prints a statement date, but no "from ... to ..." period.
    expect((await read('card-statement.pdf')).reading.periodEnd).toBeNull();
  });

  it('a statement opened BEFORE its period ends still gets the right year', async () => {
    // Opened on 27 Dec 2026. "31 DEC" has not happened yet, so read against
    // the phone's clock alone it would be taken for 31 Dec 2025.
    const early = '2026-12-27';
    const reading = pdfToRows(await textOf('two-accounts.pdf'), early, 1);
    const byClock = readStatement(reading.rows, { dateOrder: null, plusMeans: null, today: early });
    expect(byClock.lines.map((l) => l.date)).toContain('2025-12-31');
    const byPeriod = readStatement(reading.rows, { dateOrder: null, plusMeans: null, today: reading.periodEnd ?? early });
    expect(byPeriod.lines.map((l) => l.date)).toEqual(['2026-12-10', '2026-12-31']);
  });

  it('an OLD statement keeps its own year, however much later it is opened', async () => {
    const later = '2029-06-01';
    const reading = pdfToRows(await textOf('bank-statement.pdf'), later);
    const statement = readStatement(reading.rows, { dateOrder: null, plusMeans: null, today: reading.periodEnd ?? later });
    expect(statement.lines.map((l) => l.date.slice(0, 4))).toEqual(new Array(8).fill('2026'));
  });
});

describe('PDFs that cannot be read', () => {
  it('a scan has no text, and says so in plain words', async () => {
    const reading = pdfToRows(await textOf('scan-no-text.pdf'), today);
    expect(reading.rows).toEqual([]);
    expect(reading.problem).toMatch(/no text in it.*scan/);
  });

  it('a locked PDF is reported as needing a password, not as broken', async () => {
    expect(await extractPdfText(pdfjs, sample('locked.pdf'))).toEqual({ problem: 'password' });
  });

  it('a file that is not a PDF at all is reported as unreadable', async () => {
    const notPdf = new TextEncoder().encode('Date,Description,Amount\n01/12/2026,KOPI,4.20\n');
    expect(await extractPdfText(pdfjs, notPdf)).toEqual({ problem: 'unreadable' });
  });

  it('a PDF with text but no table says what is missing', () => {
    const page: PdfText[] = [
      { text: 'Dear customer,', x: 40, y: 700, width: 70, height: 10 },
      { text: 'Thank you for banking with us.', x: 40, y: 680, width: 150, height: 10 },
    ];
    const reading = pdfToRows([page], today);
    expect(reading.problem).toMatch(/couldn’t find a table/);
    expect(reading.rows).toEqual([]);
  });
});
