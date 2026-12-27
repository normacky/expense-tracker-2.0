/**
 * The rules for rebuilding a table from positioned text, one at a time.
 * These tests place made-up text by hand. The tests in src/pdf/__tests__
 * run the same code on whole sample PDFs.
 */
import { closingBalance, linesAddUp, pdfToRows, type PdfText } from '../pdf-table';
import { readStatement } from '../statement';

const today = '2027-01-05';
const CHAR = 5; // every letter is 5 wide in these made-up pages
const HEIGHT = 9;

/** Text that starts at x. */
const at = (x: number, text: string, y: number): PdfText => ({ text, x, y, width: text.length * CHAR, height: HEIGHT });
/** Text that ENDS at x, the way amounts are printed. */
const endAt = (x: number, text: string, y: number): PdfText => at(x - text.length * CHAR, text, y);

const read = (page: PdfText[], plusMeans: 'in' | 'out' | null = null) => {
  const reading = pdfToRows([page], today);
  const statement = readStatement(reading.rows, { dateOrder: null, plusMeans, today });
  return { reading, statement, lines: statement.lines.map((l) => [l.date, l.description, l.cents]) };
};

describe('pdfToRows: finding the columns', () => {
  it('reads a plain table: names on one line, amounts right-aligned under them', () => {
    const { lines, statement } = read([
      at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Withdrawal', 700), endAt(480, 'Deposit', 700),
      at(40, '01/12/2026', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20', 686),
      at(40, '15/12/2026', 672), at(120, 'SALARY', 672), endAt(480, '3,000.00', 672),
    ]);
    expect(statement.problem).toBeNull();
    expect(lines).toEqual([['2026-12-01', 'KOPI PLACE', -420], ['2026-12-15', 'SALARY', 300000]]);
  });

  it('still tells Withdrawal from Deposit when the names sit left of the numbers', () => {
    // Names start at 300 and 410. The numbers end at 390 and 500, well right of the names.
    const { lines } = read([
      at(40, 'Date', 700), at(120, 'Description', 700), at(300, 'Withdrawal', 700), at(410, 'Deposit', 700), at(520, 'Balance', 700),
      at(40, '01/12/2026', 686), at(120, 'RENT', 686), endAt(390, '1,200.00', 686), endAt(610, '800.00', 686),
      at(40, '15/12/2026', 672), at(120, 'SALARY', 672), endAt(500, '3,000.00', 672), endAt(610, '3,800.00', 672),
      at(40, '20/12/2026', 658), at(120, 'BOOKS', 658), endAt(390, '30.00', 658), endAt(610, '3,770.00', 658),
    ]);
    expect(lines).toEqual([
      ['2026-12-01', 'RENT', -120000], ['2026-12-15', 'SALARY', 300000], ['2026-12-20', 'BOOKS', -3000],
    ]);
  });

  it('with only withdrawals on the page, they are not mistaken for deposits', () => {
    // Three money columns named, two used. Withdrawal and Balance sit the same distance from their names.
    const { lines } = read([
      at(40, 'Date', 700), at(120, 'Description', 700), at(300, 'Withdrawal', 700), at(410, 'Deposit', 700), at(520, 'Balance', 700),
      at(40, '01/12/2026', 686), at(120, 'RENT', 686), endAt(390, '1,200.00', 686), endAt(610, '800.00', 686),
      at(40, '20/12/2026', 672), at(120, 'BOOKS', 672), endAt(390, '30.00', 672), endAt(610, '770.00', 672),
    ]);
    expect(lines).toEqual([['2026-12-01', 'RENT', -120000], ['2026-12-20', 'BOOKS', -3000]]);
  });

  it('is not fooled by a wide title above the names', () => {
    const { reading, lines } = read([
      at(100, 'TRANSACTION DETAILS FOR YOUR ACCOUNT THIS MONTH', 712),
      at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Amount', 700),
      at(40, '01/12/2026', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20 DR', 686),
    ]);
    expect(reading.rows[0].slice(0, 3)).toEqual(['Date', 'Description', 'Amount']);
    expect(lines).toEqual([['2026-12-01', 'KOPI PLACE', -420]]);
  });

  it('reads a line drawn as ONE piece of text with runs of spaces between the columns', () => {
    const { lines } = read([
      at(40, 'Date        Description              Withdrawal     Deposit', 700),
      at(40, '01 DEC      KOPI PLACE                     4.20', 686),
      at(40, '15 DEC      SALARY                                   3,000.00', 672),
    ]);
    expect(lines).toEqual([['2026-12-01', 'KOPI PLACE', -420], ['2026-12-15', 'SALARY', 300000]]);
  });
});

describe('pdfToRows: lines that belong together', () => {
  const names = [at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Amount', 700)];

  it('joins a description that runs onto the next lines', () => {
    const { lines } = read([
      ...names,
      at(40, '01/12/2026', 686), at(120, 'FAST PAYMENT', 686), endAt(400, '50.00 DR', 686),
      at(120, 'TO A FRIEND', 676), at(120, 'REF 12345', 666),
    ]);
    expect(lines).toEqual([['2026-12-01', 'FAST PAYMENT TO A FRIEND REF 12345', -5000]]);
  });

  it('does not join text from far below, such as a footer', () => {
    const { lines } = read([
      ...names,
      at(40, '01/12/2026', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20 DR', 686),
      at(40, 'Thank you for banking with us.', 500),
    ]);
    expect(lines).toEqual([['2026-12-01', 'KOPI PLACE', -420]]);
  });

  it('joins a date on one line with its amount on the next', () => {
    const { lines, statement } = read([
      ...names,
      at(40, '01/12/2026', 686), at(120, 'ONLINE STORE', 686),
      at(120, 'ORDER 778', 676), endAt(400, '19.90 DR', 676),
    ]);
    expect(lines).toEqual([['2026-12-01', 'ONLINE STORE ORDER 778', -1990]]);
    expect(statement.skippedRows).toBe(0);
  });

  it('keeps a DR or CR mark drawn apart from its amount', () => {
    const { lines } = read([
      ...names,
      at(40, '01/12/2026', 686), at(120, 'REFUND', 686), endAt(400, '25.00', 686), at(408, 'CR', 686),
      at(40, '02/12/2026', 672), at(120, 'KOPI', 672), endAt(400, '4.20', 672), at(408, 'DR', 672),
    ]);
    expect(lines).toEqual([['2026-12-01', 'REFUND', 2500], ['2026-12-02', 'KOPI', -420]]);
  });

  it('drops a page heading that starts with a date and has nothing like an amount', () => {
    const { statement, lines } = read([
      ...names,
      at(40, '01/12/2026', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20 DR', 686),
      at(40, '31 DEC 2026', 600), at(120, 'STATEMENT DATE', 600),
    ]);
    expect(lines).toHaveLength(1);
    expect(statement.skippedRows).toBe(0);
  });

  it('KEEPS a line with a date and an amount it cannot read, so the screen reports it', () => {
    const { statement, lines } = read([
      ...names,
      at(40, '01/12/2026', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20 DR', 686),
      // "1,200" has no cents, so it is not read as money. It must not vanish quietly.
      at(40, '02/12/2026', 672), at(120, 'ODD LINE', 672), endAt(400, '1,200', 672),
    ]);
    expect(lines).toHaveLength(1);
    expect(statement.skippedRows).toBe(1);
  });
});

describe('linesAddUp: the completeness check', () => {
  const names = [at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Withdrawal', 700), endAt(480, 'Deposit', 700), endAt(560, 'Balance', 700)];
  const body = [
    at(120, 'BALANCE B/F', 686), endAt(560, '1,000.00', 686),
    at(40, '01/12/2026', 672), at(120, 'RENT', 672), endAt(400, '600.00', 672), endAt(560, '400.00', 672),
    at(40, '15/12/2026', 658), at(120, 'SALARY', 658), endAt(480, '3,000.00', 658), endAt(560, '3,400.00', 658),
    at(120, 'BALANCE C/F', 644), endAt(560, '3,400.00', 644),
  ];

  it('passes when the lines explain the change in balance, to the cent', () => {
    const { reading, statement } = read([...names, ...body]);
    expect(reading.openingCents).toBe(100000);
    expect(reading.closingCents).toBe(340000);
    expect(linesAddUp(reading, statement.lines)).toEqual({ verdict: 'adds-up', gapCents: 0 });
  });

  it('fails by exactly one cent when one cent is off', () => {
    const { reading, statement } = read([...names, ...body]);
    const off = statement.lines.map((line, i) => (i === 0 ? { ...line, cents: line.cents - 1 } : line));
    expect(linesAddUp(reading, off)).toEqual({ verdict: 'gap', gapCents: 1 });
  });

  it('says so when the statement prints no balances at all', () => {
    const { reading, statement } = read([
      at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Amount', 700),
      at(40, '01/12/2026', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20 DR', 686),
    ]);
    expect(linesAddUp(reading, statement.lines)).toEqual({ verdict: 'no-balances', gapCents: 0 });
  });

  it('reads an overdrawn balance (DR) as below zero', () => {
    const { reading, statement } = read([
      ...names,
      at(120, 'BALANCE B/F', 686), endAt(560, '100.00', 686),
      at(40, '01/12/2026', 672), at(120, 'RENT', 672), endAt(400, '600.00', 672), endAt(560, '500.00 DR', 672),
      at(120, 'BALANCE C/F', 658), endAt(560, '500.00 DR', 658),
    ]);
    expect(reading.closingCents).toBe(-50000);
    expect(linesAddUp(reading, statement.lines).verdict).toBe('adds-up');
  });
});

describe('a statement that lists the newest line first', () => {
  const page = [
    at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Withdrawal', 700), endAt(480, 'Deposit', 700), endAt(560, 'Balance', 700),
    at(40, '20/12/2026', 686), at(120, 'BOOKS', 686), endAt(400, '30.00', 686), endAt(560, '3,370.00', 686),
    at(40, '15/12/2026', 672), at(120, 'SALARY', 672), endAt(480, '3,000.00', 672), endAt(560, '3,400.00', 672),
    at(40, '13/12/2026', 658), at(120, 'RENT', 658), endAt(400, '600.00', 658), endAt(560, '400.00', 658),
  ];

  it('still adds up against the running balance', () => {
    const { reading, statement } = read(page);
    expect(linesAddUp(reading, statement.lines)).toEqual({ verdict: 'adds-up', gapCents: 0 });
  });

  it('still catches a missing line', () => {
    const { reading, statement } = read(page.filter((item) => item.y !== 672));
    // Told it is a bank account, the gap is exactly the missing S$3,000.00.
    expect(linesAddUp(reading, statement.lines, false)).toEqual({ verdict: 'gap', gapCents: 300000 });
    // Not told, it is still a gap. Only its size is less sure.
    expect(linesAddUp(reading, statement.lines).verdict).toBe('gap');
  });

  it('takes the closing balance from the newest line, which is the first', () => {
    const { reading, statement } = read(page);
    expect(closingBalance(reading, statement.lines, false)).toBe(337000);
  });
});

describe('closingBalance: which way a printed balance counts', () => {
  const statementWith = (closing: string) =>
    read([
      at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Amount', 700),
      at(120, 'PREVIOUS BALANCE', 686), endAt(400, '100.00', 686),
      at(40, '01/12/2026', 672), at(120, 'KOPI PLACE', 672), endAt(400, '4.20', 672),
      at(120, 'NEW BALANCE', 658), endAt(400, closing, 658),
    ], 'out');

  it('a card: a plain number is owed, CR is in credit', () => {
    const owed = statementWith('104.20');
    expect(closingBalance(owed.reading, owed.statement.lines, true)).toBe(-10420);
    const inCredit = statementWith('50.00 CR');
    expect(closingBalance(inCredit.reading, inCredit.statement.lines, true)).toBe(5000);
  });

  it('a bank account: a plain number is money you have, DR is overdrawn', () => {
    const has = statementWith('95.80');
    expect(closingBalance(has.reading, has.statement.lines, false)).toBe(9580);
    const overdrawn = statementWith('20.00 DR');
    expect(closingBalance(overdrawn.reading, overdrawn.statement.lines, false)).toBe(-2000);
  });

  it('is null when the PDF prints no balance', () => {
    const { reading, statement } = read([
      at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Amount', 700),
      at(40, '01/12/2026', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20 DR', 686),
    ]);
    expect(closingBalance(reading, statement.lines, false)).toBeNull();
  });
});

describe('the period a statement covers', () => {
  const table = [
    at(40, 'Date', 700), at(120, 'Description', 700), endAt(400, 'Amount', 700),
    at(40, '05 DEC', 686), at(120, 'KOPI PLACE', 686), endAt(400, '4.20 DR', 686),
  ];
  const periodOf = (heading: string) => pdfToRows([[at(40, heading, 760), ...table]], today).periodEnd;

  it('is read from the ways banks write it', () => {
    expect(periodOf('1 DEC 2026 TO 31 DEC 2026')).toBe('2026-12-31');
    expect(periodOf('Statement period: 01 Dec 2026 - 31 Dec 2026')).toBe('2026-12-31');
    expect(periodOf('From 16/11/2026 to 15/12/2026')).toBe('2026-12-15');
    expect(periodOf('2026-12-01 to 2026-12-31')).toBe('2026-12-31');
    expect(periodOf('Account 000-000000-0 1 DEC 2026 TO 31 DEC 2026')).toBe('2026-12-31');
  });

  it('is null when no period is printed, or when it settles nothing', () => {
    expect(periodOf('Statement date 31 DEC 2026')).toBeNull();
    // 05/06/2026 could be 5 June or 6 May.
    expect(periodOf('01/06/2026 to 05/06/2026')).toBeNull();
    // A period cannot run backwards.
    expect(periodOf('31 DEC 2026 TO 1 DEC 2026')).toBeNull();
  });
});

