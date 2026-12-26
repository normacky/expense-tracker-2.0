import { checkAccountName, checkBucketName, checkCloseAccount, checkTxn, openingQuestion, tidyTxn } from '../rules';
import { account, bucket, expense, income, ledger, transfer } from './helpers';

const bank = account('bank', 100000, { name: 'DBS' });
const card = account('card', 0, { name: 'Visa' });
const broker = account('investment', 0, { name: 'IBKR' });
const food = bucket('Food');
const investing = bucket('Investing');
const l = ledger({ accounts: [bank, card, broker], buckets: [food, investing] });

describe('checkTxn', () => {
  it('accepts ordinary entries', () => {
    expect(checkTxn(expense(bank, food, '2026-01-05', 1250), l)).toBeNull();
    expect(checkTxn(income(bank, '2026-01-25', 300000), l)).toBeNull();
    expect(checkTxn(transfer(bank, card, '2026-01-28', 5000), l)).toBeNull();
    expect(checkTxn(transfer(bank, broker, '2026-01-15', 100000, investing), l)).toBeNull();
    expect(checkTxn(transfer(broker, bank, '2026-01-15', 100000), l)).toBeNull();
  });

  it('refuses a zero, negative or fractional amount', () => {
    expect(checkTxn(expense(bank, food, '2026-01-05', 0), l)).toMatch(/above zero/);
    expect(checkTxn(expense(bank, food, '2026-01-05', -100), l)).toMatch(/above zero/);
    expect(checkTxn(expense(bank, food, '2026-01-05', 12.5), l)).toMatch(/above zero/);
  });

  it('refuses a date that does not exist', () => {
    expect(checkTxn(expense(bank, food, '2026-02-30', 100), l)).toMatch(/date/);
  });

  it('refuses an expense with no bucket', () => {
    expect(checkTxn({ ...expense(bank, food, '2026-01-05', 100), bucketId: null }, l)).toMatch(/bucket/);
  });

  it('refuses spending straight from an investment account', () => {
    expect(checkTxn(expense(broker, food, '2026-01-05', 100), l)).toMatch(/investment account/);
  });

  it('refuses a transfer to the same account, or to nowhere', () => {
    expect(checkTxn(transfer(bank, bank, '2026-01-05', 100), l)).toMatch(/different/);
    expect(checkTxn({ ...transfer(bank, card, '2026-01-05', 100), toAccountId: null }, l)).toMatch(/goes to/);
  });

  it('requires a bucket for money moved into investments', () => {
    expect(checkTxn(transfer(bank, broker, '2026-01-15', 100000), l)).toMatch(/bucket that pays/);
  });
});

describe('tidyTxn', () => {
  it('drops a bucket left over on income', () => {
    const messy = { ...income(bank, '2026-01-25', 300000), bucketId: food.id };
    expect(tidyTxn(messy, l).bucketId).toBeNull();
  });

  it('drops a bucket on a transfer between everyday accounts (it would double-count)', () => {
    expect(tidyTxn(transfer(bank, card, '2026-01-28', 5000, food), l).bucketId).toBeNull();
  });

  it('keeps the bucket on a transfer into investments', () => {
    expect(tidyTxn(transfer(bank, broker, '2026-01-15', 100000, investing), l).bucketId).toBe(investing.id);
  });

  it('drops a destination account on anything that is not a transfer', () => {
    const messy = { ...expense(bank, food, '2026-01-05', 100), toAccountId: card.id };
    expect(tidyTxn(messy, l).toAccountId).toBeNull();
  });

  it('trims spaces from the payee and note', () => {
    const messy = { ...expense(bank, food, '2026-01-05', 100, '  Ya Kun  '), note: ' kaya toast ' };
    expect(tidyTxn(messy, l)).toMatchObject({ payee: 'Ya Kun', note: 'kaya toast' });
  });
});

describe('names', () => {
  it('must not be empty or repeated', () => {
    expect(checkAccountName('  ', l)).toMatch(/name/);
    expect(checkAccountName('dbs', l)).toMatch(/already/);
    expect(checkAccountName('DBS', l, bank.id)).toBeNull(); // renaming to itself is fine
    expect(checkAccountName('OCBC', l)).toBeNull();
    expect(checkBucketName('food', l)).toMatch(/already/);
    expect(checkBucketName('Transport', l)).toBeNull();
  });
});

describe('closing an account', () => {
  it('is refused while it still holds money', () => {
    const withMoney = ledger({ ...l, txns: [income(bank, '2026-01-25', 5000)] });
    expect(checkCloseAccount(withMoney, bank.id)).toMatch(/balance/);
  });

  it('is allowed once it is empty', () => {
    const emptied = ledger({
      ...l,
      txns: [transfer(bank, card, '2026-01-25', 100000)],
    });
    expect(checkCloseAccount(emptied, bank.id)).toBeNull();
  });

  it('is always allowed for an account with no history', () => {
    expect(checkCloseAccount(l, bank.id)).toBeNull();
  });
});

describe('openingQuestion', () => {
  it('asks a card what you owe', () => {
    expect(openingQuestion('card')).toMatch(/owe/);
    expect(openingQuestion('bank')).toMatch(/in it/);
    expect(openingQuestion('investment')).toMatch(/worth/);
  });
});
