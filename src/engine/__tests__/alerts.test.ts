import { accountIdForLast4, readAlert, usualBucketId } from '../alerts';
import { account, bucket, expense, ledger } from './helpers';

// Every alert here is made up. They copy the general style banks use, not any real message.
const today = '2026-12-26';
const read = (text: string) => readAlert(text, today);

describe('readAlert: money out', () => {
  it('reads a card charge with the shop, the date and the card', () => {
    expect(read('SGD 12.50 was charged to your card ending 1234 at KOPI PLACE on 24 Dec. Call us if this was not you.')).toEqual({
      direction: 'out', cents: 1250, foreignText: null, foreignCode: null, foreignNumber: null,
      payee: 'KOPI PLACE', date: '2026-12-24', last4: '1234',
    });
  });

  it('reads the S$ sign, commas and a slash date', () => {
    expect(read('A transaction of S$1,234.50 was made with your Card xxxx5678 at BIG FURNITURE STORE on 20/12/26 at 14:05.')).toMatchObject({
      direction: 'out', cents: 123450, payee: 'BIG FURNITURE STORE', date: '2026-12-20', last4: '5678',
    });
  });

  it('reads an amount written before the currency', () => {
    expect(read('You spent 8.90 SGD at NOODLE HOUSE.')).toMatchObject({ cents: 890, payee: 'NOODLE HOUSE' });
  });

  it('reads a transfer you sent, and skips "to your account"', () => {
    expect(read('You have sent SGD 50.00 from your account ending 9012 to MARY TAN on 26 Dec 2026.')).toMatchObject({
      direction: 'out', cents: 5000, payee: 'MARY TAN', date: '2026-12-26', last4: '9012',
    });
  });

  it('takes the payment, not the balance printed after it', () => {
    expect(read('Paid SGD 30.00 to POWER COMPANY. Available balance: SGD 1,970.00')).toMatchObject({ cents: 3000, payee: 'POWER COMPANY' });
    expect(read('Avail Bal SGD 500.00. SGD 20.00 debited at BOOK SHOP')).toMatchObject({ cents: 2000, payee: 'BOOK SHOP' });
  });

  it('treats a bare $ as the home currency', () => {
    expect(read('Purchase of $4.20 at CORNER BAKERY')).toMatchObject({ cents: 420, payee: 'CORNER BAKERY' });
  });

  it('does not take "24/7" for a date', () => {
    expect(read('SGD 9.00 charged at SNACK BAR. Call our 24/7 hotline if unsure.')).toMatchObject({ cents: 900, date: null });
  });
});

describe('readAlert: money in', () => {
  it('reads money received', () => {
    expect(read('You have received SGD 120.00 from JOHN LIM on 25 Dec.')).toMatchObject({
      direction: 'in', cents: 12000, payee: 'JOHN LIM', date: '2026-12-25',
    });
  });

  it('reads a refund', () => {
    expect(read('Refund of S$35.00 from ONLINE SHOP has been credited to your card ending 1234.')).toMatchObject({
      direction: 'in', cents: 3500, payee: 'ONLINE SHOP', last4: '1234',
    });
  });

  it('reads a salary credit with no payee', () => {
    expect(read('Your account ending 9012 was credited with SGD 5,200.00. Salary.')).toMatchObject({
      direction: 'in', cents: 520000, payee: '', last4: '9012',
    });
  });
});

describe('readAlert: what it will not guess', () => {
  it('gives no S$ amount for an alert in another currency, and says what it saw', () => {
    expect(read('USD 25.00 was charged to your card ending 1234 at STREAMING CO.')).toMatchObject({
      cents: null, foreignText: 'USD 25.00', payee: 'STREAMING CO',
    });
    expect(read('Card txn of JPY 1,200 at RAMEN SHOP')).toMatchObject({ cents: null, foreignText: 'JPY 1,200' });
    // The same amount in two parts, ready for the Add screen. Commas are taken out of the number.
    expect(read('Card txn of JPY 1,200 at RAMEN SHOP')).toMatchObject({ foreignCode: 'JPY', foreignNumber: '1200' });
    expect(read('SGD 12.50 was charged at KOPI PLACE')).toMatchObject({ foreignCode: null, foreignNumber: null });
  });

  it('returns null when there is no amount at all', () => {
    expect(read('Your one-time password is 123456. Do not share it.')).toBeNull();
    expect(read('   ')).toBeNull();
    expect(read('Available balance: SGD 1,000.00')).toBeNull();
  });

  it('leaves the payee empty when the alert names none', () => {
    expect(read('SGD 15.00 was deducted from your account.')).toMatchObject({ cents: 1500, payee: '' });
  });
});

describe('readAlert: slips a second review found', () => {
  it('reads an amount that is followed by a comma', () => {
    expect(read('SGD 12, at KOPI PLACE')).toMatchObject({ cents: 1200, foreignText: null, payee: 'KOPI PLACE' });
  });

  it('reads "US $" as US dollars, not as the home currency', () => {
    expect(read('US $12.50 charged at STREAMING CO')).toMatchObject({ cents: null, foreignText: 'USD 12.50' });
  });

  it('does not take a reference number for the amount', () => {
    expect(read('Ref 000012345 SGD transfer of SGD 80.00 to MARY TAN')).toMatchObject({ cents: 8000, payee: 'MARY TAN' });
  });

  it('uses the home-currency amount when the alert gives both', () => {
    expect(read('USD 10.00 (SGD 13.50) was charged at ONLINE STORE')).toMatchObject({ cents: 1350, foreignText: 'USD 10.00' });
  });

  it('gets the direction right when a word could point either way', () => {
    expect(read('Your deposit account ending 9012 has been debited SGD 100.00')?.direction).toBe('out');
    expect(read('Payment received: SGD 50.00 from JOHN LIM')?.direction).toBe('in');
    expect(read('Payment of SGD 50.00 to POWER COMPANY')?.direction).toBe('out');
  });

  it('reads the date and not the time after it', () => {
    expect(read('SGD 9.00 charged at SNACK BAR on 24 Dec 12:30 (SGT)')?.date).toBe('2026-12-24');
  });

  it('does not take a shop name for a date', () => {
    expect(read('SGD 5.00 was charged at JUNCTION 8 FOOD COURT')).toMatchObject({ cents: 500, date: null });
  });

  it('leaves out a date that is in the future or more than a year old', () => {
    expect(read('SGD 5.00 at SHOP on 31/12/2026')?.date).toBeNull();
    expect(read('SGD 5.00 at SHOP on 24/12/2012')?.date).toBeNull();
    expect(read('SGD 5.00 at SHOP on 01/01/2026')?.date).toBe('2026-01-01');
  });

  it('stays quick on a very long paste', () => {
    const started = Date.now();
    read(`${' '.repeat(50000)}SGD 5.00 at SHOP ${'SGD 1.00 '.repeat(5000)}`);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('filling in the rest', () => {
  const bank = account('bank', 0, { name: 'Savings' });
  const visa = account('card', 0, { name: 'Visa 1234' });
  const other = account('card', 0, { name: 'Other card' });
  const food = bucket('Food');
  const gone = bucket('Old', { archived: true });
  const l = ledger({
    accounts: [bank, visa, other],
    buckets: [food, gone],
    txns: [
      // Newest first, as the app keeps them.
      expense(visa, food, '2026-12-20', 500, 'Kopi Place'),
      expense(visa, gone, '2026-12-10', 500, 'Old Shop'),
    ],
  });

  it('remembers the bucket used last time for a shop, whatever the letter case', () => {
    expect(usualBucketId(l, 'KOPI PLACE')).toBe(food.id);
    expect(usualBucketId(l, 'Kopi Place Pte Ltd')).toBe(food.id);
  });

  it('has no suggestion for a new shop, an empty name, or a removed bucket', () => {
    expect(usualBucketId(l, 'Somewhere New')).toBeNull();
    expect(usualBucketId(l, '')).toBeNull();
    expect(usualBucketId(l, 'Old Shop')).toBeNull();
  });

  it('finds the account by the four digits in its name, only when exactly one fits', () => {
    expect(accountIdForLast4(l, '1234')).toBe(visa.id);
    expect(accountIdForLast4(l, '9999')).toBeNull();
    expect(accountIdForLast4(l, null)).toBeNull();
    const two = ledger({ accounts: [visa, { ...other, name: 'Debit 1234' }] });
    expect(accountIdForLast4(two, '1234')).toBeNull();
  });
});
