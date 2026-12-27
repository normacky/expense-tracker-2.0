/**
 * Picking the shop, the date and the total out of a receipt's text.
 *
 * The first samples are what the photo reader really returned for made-up
 * receipt photos, misread letters and all. Every shop, number and item in
 * them is invented.
 */
import { readReceipt } from '../receipt';

const today = '2026-12-27';

// As read from a made-up grocery receipt, photographed at an angle.
const GROCER = [
  'GREEN BASKET MART', '12 Example Road #01-05', 'Singapore 000000', 'GST Reg No: MO -0000000-0',
  'Date: 24/12/2026 Time: 18:42', 'Receipt No: 000481', 'Milk 1L 3.20', 'Eggs x10 4.50', 'Rice 5kg 13.90',
  'Bananas 2.35', 'Dish soap 3.95', 'SUBTOTAL 21.96', 'GST 9% 2:51', 'TOTAL 30.41', 'VISA ****0000 30.41',
  'CHANGE 0.00', 'Thank you. See you again.',
];
// The same receipt from a worse photo: blurred, tilted and dim.
const GROCER_ROUGH = [
  'GREEN BASKET MART', '12 Example Road #01-05', 'singapore 000000', '6ST Regd No: M0-0000000-0',
  'pate: 24/12/2026 Time: 18:42', 'Receipt No: 000481', 'Milk 1L 3.20', 'EQQs x10 4.50', 'Rice 5k9 13.90',
  'gananas 2.35', 'pish soap 3.95', 'suBTOT AL 27.90', 'GST 9% 2.51', 'TOTAL 30.41', 'VISA #+++0000 30.41',
  'CHANGE 0.00', 'Thank you: Gee you again.',
];
// A cafe receipt paid in cash: the biggest number on it is the note handed over, not the total.
const CAFE = [
  'Kopi Corner Cafe', 'Blk 000 Sample Street', '27 Dec 2026 08:15', 'Table 4 pay 2', '2 Kopi ¢ 3.60',
  '1 Kaya Toast Set 5.80', '1 Soft Boiled Eggs 2.40', 'Sub Total 11.80', 'Service Charge 105 2.18', 'GST 9% 1.17',
  'Grand Total S$14.15', 'Cash 20.00', 'Change 5.85',
];
const INVOICE = [
  'TAX INVOICE', 'Bright Spark Electrical Pte Ltd', 'UEN 000000000X', 'Invoice No: INV-2026-0113',
  'Invoice Date: 2026-12-19', 'Due Date: 2027-01-18', 'Replace ceiling fan 180.00', 'Labour 2 hours 120.00',
  'Subtotal 300.00', 'GST 9% 27.00', 'Amount Due SGD 327.00',
];

describe('readReceipt: real output of the photo reader', () => {
  it('reads a grocery receipt: shop, date and the total its TOTAL line names', () => {
    const reading = readReceipt(GROCER, today)!;
    expect(reading.payee).toBe('Green Basket Mart');
    expect(reading.date).toBe('2026-12-24');
    expect(reading.otherDate).toBeNull();
    expect(reading.total).toEqual({ cents: 3041, currency: null });
    expect(reading.choices).toEqual([]);
  });

  it('notices the total showing again on the card line', () => {
    expect(readReceipt(GROCER, today)!.totalSeenTwice).toBe(true);
  });

  it('does not claim the lines add up when a misread line makes them not', () => {
    // SUBTOTAL came back as 21.96 and the GST as "2:51", which is not money.
    expect(readReceipt(GROCER, today)!.totalAddsUp).toBe(false);
  });

  it('copes with a worse photo: "suBTOT AL" is still a subtotal, and the lines add up', () => {
    const reading = readReceipt(GROCER_ROUGH, today)!;
    expect(reading.payee).toBe('Green Basket Mart');
    expect(reading.date).toBe('2026-12-24');
    expect(reading.total).toEqual({ cents: 3041, currency: null });
    expect(reading.totalAddsUp).toBe(true); // 27.90 + 2.51
  });

  it('on a cash receipt takes the Grand Total, not the S$20 note or the change', () => {
    const reading = readReceipt(CAFE, today)!;
    expect(reading.payee).toBe('Kopi Corner Cafe');
    expect(reading.date).toBe('2026-12-27');
    expect(reading.total).toEqual({ cents: 1415, currency: null }); // "S$" is the home currency
    expect(reading.totalSeenTwice).toBe(false);
  });

  it('reads an invoice: skips the heading, takes Amount Due, and the invoice date, not the due date', () => {
    const reading = readReceipt(INVOICE, today)!;
    expect(reading.payee).toBe('Bright Spark Electrical Pte Ltd');
    expect(reading.date).toBe('2026-12-19');
    expect(reading.total).toEqual({ cents: 32700, currency: null });
    expect(reading.totalAddsUp).toBe(true); // 300.00 + 27.00
  });
});

describe('readReceipt: when the photo reader gets the total line wrong', () => {
  // Two more real readings of made-up receipts. In each, the reader garbled a number.
  it('an amount with a stray extra digit is not taken for money', () => {
    const lines = ['Lucky Noodle Stall', 'Sample Food Centre #02-14', '03/04/2026 12:31', 'Fishball Noodles 6.50', 'Iced Tea 1.80', 'Cash 10.00', 'Change 1.706'];
    const reading = readReceipt(lines, today)!;
    expect(reading.payee).toBe('Lucky Noodle Stall');
    // No line names a total, so the amounts are offered. "1.706" is not among them.
    expect(reading.total).toBeNull();
    expect(reading.choices.map((c) => c.cents)).toEqual([1000, 650, 180]);
    // And the date reads two ways.
    expect([reading.date, reading.otherDate]).toEqual(['2026-04-03', '2026-03-04']);
  });

  it('a garbled total line gives no total, never a wrong one', () => {
    // The receipt said "Total USD 12.50". The reader returned "Total usb 12.560".
    const lines = ['Harbour Books', '1 Sample Avenue, Sampleton', 'Dec 20, 2026 3:05 PM', 'Travel Guide 9.50', 'Postcards x3 3.00', 'Total usb 12.560', 'Thank you for visiting'];
    const reading = readReceipt(lines, today)!;
    expect(reading.total).toBeNull();
    // The right total is not on offer, because it was not read. The screen says to type it instead.
    expect(reading.choices.map((c) => c.cents)).toEqual([950, 300]);
    expect(reading.date).toBe('2026-12-20');
  });
});

describe('readReceipt: the total', () => {
  it('a stronger name wins over a plain Total', () => {
    const reading = readReceipt(['Shop', 'Total 27.90', 'GST 2.51', 'Grand Total 30.41'], today)!;
    expect(reading.total?.cents).toBe(3041);
  });

  it('two lines that name DIFFERENT totals are not decided in secret', () => {
    const reading = readReceipt(['Shop', 'Total 27.90', 'Total 30.41'], today)!;
    expect(reading.total).toBeNull();
    expect(reading.choices.map((c) => c.cents)).toEqual([3041, 2790]);
  });

  it('two lines that name the SAME total agree', () => {
    expect(readReceipt(['Shop', 'TOTAL 30.41', 'Total 30.41'], today)!.total?.cents).toBe(3041);
  });

  it('with no line naming a total, offers the amounts instead of picking the biggest', () => {
    const reading = readReceipt(['Corner Stall', 'Noodles 6.50', 'Tea 1.80', 'Cash 10.00', 'Change 1.70'], today)!;
    expect(reading.total).toBeNull();
    expect(reading.choices.map((c) => c.cents)).toEqual([1000, 650, 180, 170]);
  });

  it('offers at most four amounts, and each one once', () => {
    const reading = readReceipt(['A 1.00', 'B 2.00', 'C 2.00', 'D 3.00', 'E 4.00', 'F 5.00'], today)!;
    expect(reading.choices.map((c) => c.cents)).toEqual([500, 400, 300, 200]);
  });

  it('lines that only have "total" in them are not the total', () => {
    const lines = ['Shop', 'Sub-Total 20.00', 'Total Savings 3.00', 'Total GST 1.65', 'Total Items 4.00', 'TOTAL 21.65'];
    expect(readReceipt(lines, today)!.total?.cents).toBe(2165);
  });

  it('reads through a misread letter or digit in the word', () => {
    for (const word of ['T0TAL', 'TOTA1', 'TOTAI', 'TOTAL:', 'Total (incl. GST)', 'TOTAL SGD', 'Nett']) {
      expect(readReceipt(['Shop', 'Item 5.00', `${word} 30.41`], today)!.total?.cents).toBe(3041);
    }
    expect(readReceipt(['Shop', 'Item 5.00', 'Amount Oue 30.41'], today)!.total?.cents).toBe(3041);
  });

  it('puts a TOTAL back together with its amount on the next line', () => {
    const reading = readReceipt(['Shop', 'Tea 1.80', 'TOTAL', 'S$ 1.80', 'Thank you'], today)!;
    expect(reading.total?.cents).toBe(180);
    // The amount under TOTAL is the same line now, so it is not "seen twice" with itself. The tea line is.
    expect(reading.totalSeenTwice).toBe(true);
    expect(readReceipt(['Shop', 'Tea 1.50', 'TOTAL', '1.80'], today)!.totalSeenTwice).toBe(false);
  });

  it('only counts numbers written as money: two digits after the dot', () => {
    const reading = readReceipt(['Shop', 'Qty 2', 'Table 14', 'Tel 61234567', 'Ref 12.345', '24.12.2026', 'TOTAL 8.00'], today)!;
    expect(reading.total?.cents).toBe(800);
    expect(readReceipt(['Shop', 'Qty 2', 'Table 14', 'Ref 12.345'], today)).toBeNull();
  });

  it('reads thousands with commas, and refuses nothing and absurd amounts', () => {
    expect(readReceipt(['Shop', 'Amount Due 1,234.50'], today)!.total?.cents).toBe(123450);
    expect(readReceipt(['Shop', 'TOTAL 0.00'], today)).toBeNull();
    expect(readReceipt(['Shop', 'TOTAL 99999999999999.00'], today)).toBeNull();
  });

  it('returns null when there is no amount at all', () => {
    expect(readReceipt([], today)).toBeNull();
    expect(readReceipt(['Hello', 'This is not a receipt'], today)).toBeNull();
  });
});

describe('readReceipt: another currency', () => {
  it('passes on a currency the app knows, written before or after the total', () => {
    expect(readReceipt(['Cafe', 'Total USD 12.50'], today)!.total).toEqual({ cents: 1250, currency: 'USD' });
    expect(readReceipt(['Kedai', 'Jumlah 9.00', 'TOTAL RM 18.90'], today)!.total).toEqual({ cents: 1890, currency: 'MYR' });
    expect(readReceipt(['Cafe', 'Total 12.50 EUR'], today)!.total).toEqual({ cents: 1250, currency: 'EUR' });
  });

  it('treats S$, SGD and a bare $ as the home currency', () => {
    for (const written of ['S$12.50', 'SGD 12.50', '$12.50', '12.50 SGD']) {
      expect(readReceipt(['Cafe', `Total ${written}`], today)!.total).toEqual({ cents: 1250, currency: null });
    }
  });

  it('does not take letters inside a word for a currency', () => {
    expect(readReceipt(['Shop', 'FARM 12.50', 'TOTAL 12.50'], today)!.total).toEqual({ cents: 1250, currency: null });
  });

  it('the same number in two currencies is two different totals', () => {
    const reading = readReceipt(['Shop', 'Total USD 12.50', 'Total SGD 12.50'], today)!;
    expect(reading.total).toBeNull();
    expect(reading.choices).toHaveLength(2);
  });
});

describe('readReceipt: the date', () => {
  const withDate = (line: string) => readReceipt(['Shop', line, 'TOTAL 5.00'], today)!;

  it('reads the usual ways a receipt writes it', () => {
    expect(withDate('24/12/2026 18:42').date).toBe('2026-12-24');
    expect(withDate('24-12-26').date).toBe('2026-12-24');
    expect(withDate('2026-12-24').date).toBe('2026-12-24');
    expect(withDate('24 Dec 2026').date).toBe('2026-12-24');
    expect(withDate('Dec 24, 2026 6:42 PM').date).toBe('2026-12-24');
    expect(withDate('24-Dec-26').date).toBe('2026-12-24');
  });

  it('a date that reads two ways comes back with both, for the screen to ask', () => {
    const reading = withDate('03/04/2026');
    expect(reading.date).toBe('2026-04-03');
    expect(reading.otherDate).toBe('2026-03-04');
  });

  it('a receipt cannot be dated after today, so a reading that says so is dropped', () => {
    expect(withDate('28/12/2026').date).toBeNull(); // tomorrow
    expect(withDate('10/12/2027').date).toBeNull(); // next year, whichever way it is read
    // Read on 10 Feb, "02/03/2026" can only be 3 Feb. The 2nd of March has not happened yet.
    const early = readReceipt(['Shop', '02/03/2026', 'TOTAL 5.00'], '2026-02-10')!;
    expect(early.date).toBe('2026-02-03');
    expect(early.otherDate).toBeNull();
    // Read in December, both days are in the past, so both stand.
    expect(withDate('02/03/2026').otherDate).toBe('2026-02-03');
  });

  it('skips dates that are about something else, and item lines that only look like a date', () => {
    const lines = ['Shop', 'Valid until 31/12/2025', 'Member since 01 Jan 2020', '2 Mar Hon Choy 5.00', 'Paid 24/12/2026', 'TOTAL 5.00'];
    expect(readReceipt(lines, today)!.date).toBe('2026-12-24');
    expect(readReceipt(['Shop', '1 May Flower Tea 4.00', 'TOTAL 4.00'], today)!.date).toBeNull();
  });

  it('gives no date when the receipt shows none', () => {
    expect(withDate('Table 4').date).toBeNull();
  });
});

describe('readReceipt: the shop', () => {
  const shop = (...top: string[]) => readReceipt([...top, 'TOTAL 5.00'], today)!.payee;

  it('takes the first line that reads like a name', () => {
    expect(shop('Sunny Bakery', '1 Sample Lane')).toBe('Sunny Bakery');
    expect(shop('*** RECEIPT ***', 'Sunny Bakery')).toBe('Sunny Bakery');
    expect(shop('OFFICIAL RECEIPT', '1 Sample Lane', 'SUNNY BAKERY PTE. LTD.')).toBe('Sunny Bakery Pte. Ltd.');
    expect(shop('--------', '6123 4567', 'Date: 24/12/2026', 'Sunny Bakery')).toBe('Sunny Bakery');
  });

  it('keeps a name’s own capitals, and only calms one that is all capitals', () => {
    expect(shop('McSample & Sons')).toBe('McSample & Sons');
    expect(shop('SUNNY-SIDE CAFE (EAST)')).toBe('Sunny-Side Cafe (East)');
  });

  it('keeps a long name short, and gives nothing when no line is a name', () => {
    expect(shop('A'.repeat(30) + ' ' + 'B'.repeat(30)).length).toBeLessThanOrEqual(40);
    expect(shop('12 Sample Road', '000000', 'Tel: 6123 4567')).toBe('');
  });
});
