import { parseCsv } from '../csv';
import {
  appBalanceForStatement, effectOnAccount, matchStatement, readAmount, readStatement, type StatementLine,
} from '../statement';
import { account, bucket, expense, income, ledger, transfer } from './helpers';

// Every statement here is made up. No real account, shop reference or balance is used.
const today = '2026-12-26';
const read = (csv: string, dateOrder: 'dmy' | 'mdy' | null = null, plusMeans: 'in' | 'out' | null = null) =>
  readStatement(parseCsv(csv), { dateOrder, plusMeans, today });

describe('parseCsv', () => {
  it('splits rows and cells', () => {
    expect(parseCsv('a,b,c\n1,2,3\n')).toEqual([['a', 'b', 'c'], ['1', '2', '3']]);
  });

  it('keeps a comma that sits inside quotes in one cell', () => {
    expect(parseCsv('Date,Description,Amount\n01/12/2026,"COFFEE, TEA & CO",4.20')).toEqual([
      ['Date', 'Description', 'Amount'],
      ['01/12/2026', 'COFFEE, TEA & CO', '4.20'],
    ]);
  });

  it('reads doubled quotes, Windows line ends and a line break inside quotes', () => {
    expect(parseCsv('a,"say ""hi""",c\r\n"two\nlines",2,3\r\n')).toEqual([
      ['a', 'say "hi"', 'c'],
      ['two\nlines', '2', '3'],
    ]);
  });

  it('drops the invisible mark some programs put at the start, and empty rows', () => {
    expect(parseCsv('\uFEFFDate,Amount\n\n,,\n01/12/2026,5')).toEqual([['Date', 'Amount'], ['01/12/2026', '5']]);
  });

  it('works out that the file uses semicolons or tabs', () => {
    expect(parseCsv('Date;Amount\n01/12/2026;5,50')).toEqual([['Date', 'Amount'], ['01/12/2026', '5,50']]);
    expect(parseCsv('Date\tAmount\n01/12/2026\t5.50')).toEqual([['Date', 'Amount'], ['01/12/2026', '5.50']]);
  });
});

describe('readAmount', () => {
  it('reads plain, signed and bracketed amounts', () => {
    expect(readAmount('12.50')).toEqual({ cents: 1250, marked: null });
    expect(readAmount('-12.50')).toEqual({ cents: -1250, marked: null });
    expect(readAmount('(12.50)')).toEqual({ cents: -1250, marked: null });
    expect(readAmount('+7')).toEqual({ cents: 700, marked: null });
  });

  it('reads commas, currency signs and DR or CR marks', () => {
    expect(readAmount('1,234.50')?.cents).toBe(123450);
    expect(readAmount('S$ 12.50')?.cents).toBe(1250);
    expect(readAmount('SGD12.50')?.cents).toBe(1250);
    expect(readAmount('1.234,56')?.cents).toBe(123456);
    expect(readAmount('45.00 CR')).toEqual({ cents: 4500, marked: 'in' });
    expect(readAmount('45.00DR')).toEqual({ cents: 4500, marked: 'out' });
  });

  it('refuses text that is not an amount', () => {
    expect(readAmount('')).toBeNull();
    expect(readAmount('Total')).toBeNull();
    expect(readAmount('12.345')).toBeNull();
  });
});

describe('readStatement: a bank file with money-out and money-in columns', () => {
  const csv = [
    'Account statement,,,,',
    'Account number,XXX-0000,,,',
    '',
    'Transaction Date,Reference,Description,Withdrawals,Deposits,Balance',
    '13/12/2026,REF1,"SUPERMARKET, MAIN ST",45.60,,954.40',
    '15/12/2026,REF2,SALARY,,"5,200.00",6154.40',
    '20/12/2026,REF3,CARD BILL,300.00,,5854.40',
    'Total,,,345.60,"5,200.00",',
  ].join('\n');

  it('reads each line with the right sign and skips the top lines and the balance', () => {
    const reading = read(csv);
    expect(reading.problem).toBeNull();
    expect(reading.lines).toEqual([
      { row: 4, date: '2026-12-13', description: 'REF1 SUPERMARKET, MAIN ST', cents: -4560 },
      { row: 5, date: '2026-12-15', description: 'REF2 SALARY', cents: 520000 },
      { row: 6, date: '2026-12-20', description: 'REF3 CARD BILL', cents: -30000 },
    ]);
  });

  it('needs no questions: a day above 12 settles the date order, and two columns settle the sign', () => {
    const reading = read(csv);
    expect(reading.dateOrderUnclear).toBe(false);
    expect(reading.plusMeansUnclear).toBe(false);
  });

  it('counts the total row as one it could not read, and leaves it out', () => {
    expect(read(csv).skippedRows).toBe(1);
  });
});

describe('readStatement: the two things a file cannot always say', () => {
  const ambiguous = 'Date,Description,Amount\n03/04/2026,SHOP A,10.00\n05/06/2026,SHOP B,20.00';

  it('says the date order is unclear when no date has a number above 12', () => {
    const reading = read(ambiguous);
    expect(reading.dateOrderUnclear).toBe(true);
    expect(reading.exampleDate).toBe('03/04/2026');
  });

  it('reads the dates the way the user answers', () => {
    expect(read(ambiguous, 'dmy', 'out').lines.map((l) => l.date)).toEqual(['2026-04-03', '2026-06-05']);
    expect(read(ambiguous, 'mdy', 'out').lines.map((l) => l.date)).toEqual(['2026-03-04', '2026-05-06']);
  });

  it('lets one clear date settle the order for the whole file', () => {
    const reading = read('Date,Description,Amount\n03/04/2026,SHOP A,10.00\n25/04/2026,SHOP B,20.00');
    expect(reading.dateOrderUnclear).toBe(false);
    expect(reading.lines.map((l) => l.date)).toEqual(['2026-04-03', '2026-04-25']);
  });

  it('asks which way a single Amount column runs, and follows the answer', () => {
    expect(read(ambiguous, 'dmy').plusMeansUnclear).toBe(true);
    expect(read(ambiguous, 'dmy', 'out').plusMeansUnclear).toBe(false);
    expect(read(ambiguous, 'dmy', 'out').lines.map((l) => l.cents)).toEqual([-1000, -2000]);
    expect(read(ambiguous, 'dmy', 'in').lines.map((l) => l.cents)).toEqual([1000, 2000]);
  });

  it('does not need to ask when every amount carries a DR or CR mark', () => {
    const marked = read('Date,Details,Amount\n13/12/2026,SHOP,12.50 DR\n14/12/2026,REFUND,5.00 CR');
    expect(marked.plusMeansUnclear).toBe(false);
    expect(marked.lines.map((l) => l.cents)).toEqual([-1250, 500]);
  });

  it('reads a separate DR/CR column', () => {
    const reading = read('Date,Details,Amount,DR/CR\n13/12/2026,SHOP,12.50,DR\n14/12/2026,REFUND,5.00,CR');
    expect(reading.plusMeansUnclear).toBe(false);
    expect(reading.lines.map((l) => l.cents)).toEqual([-1250, 500]);
  });
});

describe('readStatement: other shapes', () => {
  it('reads a card file with month names and a posting date it should ignore', () => {
    const reading = read(
      'Posting Date,Transaction Date,Description,Amount (SGD)\n15 Dec 2026,13 Dec 2026,BOOK SHOP,32.00\n16 Dec 2026,14 Dec 2026,PAYMENT RECEIVED,-100.00',
      null,
      'out'
    );
    expect(reading.lines).toEqual([
      { row: 2, date: '2026-12-13', description: 'BOOK SHOP', cents: -3200 },
      { row: 3, date: '2026-12-14', description: 'PAYMENT RECEIVED', cents: 10000 },
    ]);
  });

  it('reads a file with no row of column names', () => {
    const reading = read('13/12/2026,KOPI PLACE,-4.20\n14/12/2026,BUS FARE,-1.80', null, 'in');
    expect(reading.lines).toEqual([
      { row: 1, date: '2026-12-13', description: 'KOPI PLACE', cents: -420 },
      { row: 2, date: '2026-12-14', description: 'BUS FARE', cents: -180 },
    ]);
  });

  it('leaves out lines with a zero amount', () => {
    expect(read('Date,Description,Amount\n13/12/2026,FEE WAIVED,0.00\n14/12/2026,SHOP,5.00', null, 'out').lines).toHaveLength(1);
  });

  it('explains itself when the file has nothing it can use', () => {
    expect(read('').problem).toMatch(/empty/);
    expect(read('hello,world\nfoo,bar').problem).toMatch(/date column/);
    expect(read('Date,Description,Amount\nnot a date,x,abc').problem).toMatch(/any entries/);
  });
});

describe('effectOnAccount', () => {
  const bank = account('bank', 0);
  const card = account('card', 0);
  const food = bucket('Food');
  it('is minus for money out and plus for money in, and null when the account is not involved', () => {
    expect(effectOnAccount(expense(bank, food, '2026-12-01', 500), bank.id)).toBe(-500);
    expect(effectOnAccount(income(bank, '2026-12-01', 500), bank.id)).toBe(500);
    const bill = transfer(bank, card, '2026-12-01', 500);
    expect(effectOnAccount(bill, bank.id)).toBe(-500);
    expect(effectOnAccount(bill, card.id)).toBe(500);
    expect(effectOnAccount(expense(card, food, '2026-12-01', 500), bank.id)).toBeNull();
  });
});

describe('matchStatement', () => {
  const bank = account('bank', 100000, { openingDate: '2026-12-01' });
  const card = account('card', 0, { openingDate: '2026-12-01' });
  const food = bucket('Food');
  const line = (row: number, date: string, cents: number, description = ''): StatementLine => ({ row, date, cents, description });

  it('matches a line to the entry with the same amount, and reports the rest', () => {
    const kopi = expense(bank, food, '2026-12-05', 420);
    const lunch = expense(bank, food, '2026-12-06', 900);
    const l = ledger({ accounts: [bank], buckets: [food], txns: [kopi, lunch] });
    const result = matchStatement([line(1, '2026-12-05', -420), line(2, '2026-12-07', -1500)], l, bank.id);
    expect(result.matched.map((m) => m.txn.id)).toEqual([kopi.id]);
    expect(result.missing.map((m) => m.row)).toEqual([2]);
    expect(result.extra.map((t) => t.id)).toEqual([lunch.id]);
    expect([result.from, result.to]).toEqual(['2026-12-05', '2026-12-07']);
  });

  it('is one to one: two identical coffees need two entries', () => {
    const one = expense(bank, food, '2026-12-05', 420);
    const l = ledger({ accounts: [bank], buckets: [food], txns: [one] });
    const result = matchStatement([line(1, '2026-12-05', -420), line(2, '2026-12-05', -420)], l, bank.id);
    expect(result.matched).toHaveLength(1);
    expect(result.missing).toHaveLength(1);
    // And the other way round: two entries, one line.
    const two = ledger({ accounts: [bank], buckets: [food], txns: [one, expense(bank, food, '2026-12-05', 420)] });
    const result2 = matchStatement([line(1, '2026-12-05', -420)], two, bank.id);
    expect(result2.matched).toHaveLength(1);
    expect(result2.extra).toHaveLength(1);
  });

  it('never matches a near miss: the amount must be the same to the cent', () => {
    const l = ledger({ accounts: [bank], buckets: [food], txns: [expense(bank, food, '2026-12-05', 421)] });
    const result = matchStatement([line(1, '2026-12-05', -420)], l, bank.id);
    expect(result.matched).toHaveLength(0);
  });

  it('never matches money out to money in', () => {
    const l = ledger({ accounts: [bank], buckets: [food], txns: [income(bank, '2026-12-05', 420)] });
    expect(matchStatement([line(1, '2026-12-05', -420)], l, bank.id).matched).toHaveLength(0);
  });

  it('allows the dates to be up to 8 days apart, and no more', () => {
    const paid = expense(card, food, '2026-12-05', 3000);
    const l = ledger({ accounts: [card], buckets: [food], txns: [paid] });
    expect(matchStatement([line(1, '2026-12-13', -3000)], l, card.id).matched[0].daysApart).toBe(8);
    expect(matchStatement([line(1, '2026-12-14', -3000)], l, card.id).matched).toHaveLength(0);
  });

  it('pairs the closest dates first, so an early line cannot take a later line’s entry', () => {
    const early = expense(bank, food, '2026-12-03', 500);
    const late = expense(bank, food, '2026-12-10', 500);
    const l = ledger({ accounts: [bank], buckets: [food], txns: [early, late] });
    // Line 1 (the 9th) is close to both entries. Line 2 (the 3rd) is close only to the early one.
    const result = matchStatement([line(1, '2026-12-09', -500), line(2, '2026-12-03', -500)], l, bank.id);
    const pairs = Object.fromEntries(result.matched.map((m) => [m.line.row, m.txn.id]));
    expect(pairs).toEqual({ 1: late.id, 2: early.id });
  });

  it('sees a card bill from both sides: out of the bank, into the card', () => {
    const bill = transfer(bank, card, '2026-12-20', 30000);
    const l = ledger({ accounts: [bank, card], buckets: [food], txns: [bill] });
    expect(matchStatement([line(1, '2026-12-20', -30000)], l, bank.id).matched).toHaveLength(1);
    expect(matchStatement([line(1, '2026-12-21', 30000)], l, card.id).matched).toHaveLength(1);
  });

  it('only lists as "extra" the entries dated inside the statement’s dates', () => {
    const inside = expense(bank, food, '2026-12-10', 100);
    const after = expense(bank, food, '2026-12-25', 200);
    const otherAccount = expense(card, food, '2026-12-10', 300);
    const l = ledger({ accounts: [bank, card], buckets: [food], txns: [inside, after, otherAccount] });
    const result = matchStatement([line(1, '2026-12-05', -999), line(2, '2026-12-15', -998)], l, bank.id);
    expect(result.extra.map((t) => t.id)).toEqual([inside.id]);
  });

  it('sets aside lines from before the account’s start day: its starting balance already holds them', () => {
    const l = ledger({ accounts: [bank], buckets: [food], txns: [] });
    const result = matchStatement([line(1, '2026-11-28', -700), line(2, '2026-12-02', -800)], l, bank.id);
    expect(result.beforeStart.map((m) => m.row)).toEqual([1]);
    expect(result.missing.map((m) => m.row)).toEqual([2]);
  });

  it('gives the same answer every time it is asked', () => {
    const txns = [expense(bank, food, '2026-12-05', 420), expense(bank, food, '2026-12-05', 420), expense(bank, food, '2026-12-06', 420)];
    const l = ledger({ accounts: [bank], buckets: [food], txns });
    const lines = [line(1, '2026-12-05', -420), line(2, '2026-12-06', -420)];
    const first = matchStatement(lines, l, bank.id);
    const second = matchStatement(lines, { ...l, txns: [...txns].reverse() }, bank.id);
    expect(second.matched.map((m) => [m.line.row, m.txn.id])).toEqual(first.matched.map((m) => [m.line.row, m.txn.id]));
  });
});

describe('slips a second review found', () => {
  const bank = account('bank', 100000, { openingDate: '2026-11-01' });
  const card = account('card', 0, { openingDate: '2026-11-01' });
  const food = bucket('Food');
  const line = (row: number, date: string, cents: number, description = ''): StatementLine => ({ row, date, cents, description });

  it('an entry ticked on last month’s statement cannot vouch for a new line', () => {
    const old = { ...expense(bank, food, '2026-11-28', 420), statementDate: '2026-11-28' };
    const l = ledger({ accounts: [bank], buckets: [food], txns: [old] });
    const result = matchStatement([line(1, '2026-12-02', -420)], l, bank.id);
    expect(result.matched).toHaveLength(0);
    expect(result.missing).toHaveLength(1);
  });

  it('a ticked entry still matches its own line when the same statement is checked again', () => {
    // The entry was dated 29 Nov and ticked against the statement's 1 Dec line.
    const paid = { ...expense(card, food, '2026-11-29', 3000), statementDate: '2026-12-01' };
    const l = ledger({ accounts: [card], buckets: [food], txns: [paid] });
    const result = matchStatement([line(1, '2026-12-01', -3000), line(2, '2026-12-05', -700)], l, card.id);
    expect(result.matched.map((m) => m.txn.id)).toEqual([paid.id]);
    expect(result.missing.map((m) => m.row)).toEqual([2]);
  });

  it('a ticked entry leaves a fresh entry free for the other line of the same amount', () => {
    const ticked = { ...expense(bank, food, '2026-12-02', 420), statementDate: '2026-12-02' };
    const fresh = expense(bank, food, '2026-12-03', 420);
    const l = ledger({ accounts: [bank], buckets: [food], txns: [fresh, ticked] });
    const result = matchStatement([line(1, '2026-12-02', -420), line(2, '2026-12-04', -420)], l, bank.id);
    expect(Object.fromEntries(result.matched.map((m) => [m.line.row, m.txn.id]))).toEqual({ 1: ticked.id, 2: fresh.id });
  });

  it('does not list as "extra" an entry already ticked on another statement', () => {
    const elsewhere = { ...expense(bank, food, '2026-12-01', 900), statementDate: '2026-11-30' };
    const l = ledger({ accounts: [bank], buckets: [food], txns: [elsewhere] });
    expect(matchStatement([line(1, '2026-12-01', -100), line(2, '2026-12-09', -200)], l, bank.id).extra).toEqual([]);
  });

  it('finds every pair that can be made: lines on the 1st and 10th, entries on the 9th and 18th', () => {
    const first = expense(bank, food, '2026-12-09', 500);
    const second = expense(bank, food, '2026-12-18', 500);
    const l = ledger({ accounts: [bank], buckets: [food], txns: [first, second] });
    const result = matchStatement([line(1, '2026-12-01', -500), line(2, '2026-12-10', -500)], l, bank.id);
    expect(Object.fromEntries(result.matched.map((m) => [m.line.row, m.txn.id]))).toEqual({ 1: first.id, 2: second.id });
    expect(result.missing).toEqual([]);
  });

  it('counts a matched entry dated after the statement’s last day in the balance to compare', () => {
    // You dated the coffee the 27th. The statement has it on the 26th, its last day.
    const late = expense(bank, food, '2026-12-27', 420);
    const l = ledger({ accounts: [bank], buckets: [food], txns: [late] });
    const match = matchStatement([line(1, '2026-12-20', -1), line(2, '2026-12-26', -420)], l, bank.id);
    expect(match.matched.map((m) => m.txn.id)).toEqual([late.id]);
    expect(appBalanceForStatement(l, bank.id, match)).toBe(100000 - 420);
  });

  it('reads a "Type" column that says DEBIT or CREDIT', () => {
    const reading = read('Date,Description,Type,Amount\n13/12/2026,SALARY,CREDIT,100.00\n14/12/2026,SHOP,DEBIT,20.00');
    expect(reading.plusMeansUnclear).toBe(false);
    expect(reading.lines.map((l) => [l.description, l.cents])).toEqual([['SALARY', 10000], ['SHOP', -2000]]);
  });

  it('with no column names, does not take a reference number or a second date for the amount', () => {
    const reading = read('13/12/2026,000123,KOPI PLACE,27 Dec 2026,-4.20\n14/12/2026,000124,BUS FARE,28 Dec 2026,-1.80', null, 'in');
    expect(reading.lines.map((l) => l.cents)).toEqual([-420, -180]);
  });

  it('with no column names and two columns of amounts, says it cannot tell them apart', () => {
    const reading = read('13/12/2026,SHOP,4.20,,995.80\n14/12/2026,SALARY,,100.00,1095.80');
    expect(reading.problem).toMatch(/more than one column of amounts/);
    expect(reading.lines).toEqual([]);
  });

  it('picks the home-currency amount column when there are several', () => {
    const reading = read('Date,Description,Amount (USD),Amount (SGD)\n13/12/2026,ONLINE STORE,10.00,13.50', null, 'out');
    expect(reading.lines[0].cents).toBe(-1350);
  });

  it('keeps reading after a quote mark in the middle of a cell', () => {
    const rows = parseCsv('Date,Description,Amount\n13/12/2026,MONITOR 24" WIDE,300.00\n14/12/2026,CABLE,9.90\n15/12/2026,"MOUSE, PAD",12.00');
    expect(rows).toHaveLength(4);
    expect(rows[1][1]).toBe('MONITOR 24" WIDE');
    expect(rows[3][1]).toBe('MOUSE, PAD');
  });

  it('asks about the first line that has no in/out mark, not simply the first line', () => {
    const reading = read('Date,Details,Amount\n01/12/2026,PAYMENT,500.00 CR\n13/12/2026,KOPI PLACE,4.20');
    expect(reading.plusMeansUnclear).toBe(true);
    expect(reading.exampleAmount).toEqual({ description: 'KOPI PLACE', writtenCents: 420 });
  });

  it('needs no date question when every date in the file reads only one way', () => {
    const reading = read('Date,Description,Amount\n13/12/2026,A,1.00\n12/25/2026,B,2.00', null, 'out');
    expect(reading.dateOrderUnclear).toBe(false);
    expect(reading.lines.map((l) => l.date)).toEqual(['2026-12-13', '2026-12-25']);
  });

  it('reads a date cell that has a time after it', () => {
    const reading = read('Date,Description,Amount\n13 Dec 12:30:00,KOPI PLACE,4.20', null, 'out');
    expect(reading.lines[0].date).toBe('2026-12-13');
  });

  it('readAmount refuses a date or a word, and reads a sign in any of its usual places', () => {
    expect(readAmount('27 Dec 2026')).toBeNull();
    expect(readAmount('Dec 27')).toBeNull();
    expect(readAmount('PENDING')).toBeNull();
    expect(readAmount('12.50-')?.cents).toBe(-1250);
    expect(readAmount('-S$12.50')?.cents).toBe(-1250);
    expect(readAmount('S$-12.50')?.cents).toBe(-1250);
    expect(readAmount('12.50 SGD')?.cents).toBe(1250);
  });
});
