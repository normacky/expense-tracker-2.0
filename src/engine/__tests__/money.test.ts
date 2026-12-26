import { centsToInput, formatCents, formatSigned, MAX_CENTS, parseCents } from '../money';

describe('parseCents: typed text to whole cents', () => {
  it('reads ordinary amounts', () => {
    expect(parseCents('12')).toBe(1200);
    expect(parseCents('12.5')).toBe(1250);
    expect(parseCents('12.50')).toBe(1250);
    expect(parseCents('0.05')).toBe(5);
    expect(parseCents('.5')).toBe(50);
    expect(parseCents('12.')).toBe(1200);
    expect(parseCents(' 7 ')).toBe(700);
    expect(parseCents('1,234.56')).toBe(123456);
  });

  it('reads a comma the way it was meant', () => {
    expect(parseCents('1,234')).toBe(123400); // thousands
    expect(parseCents('12,345,678.9')).toBe(1234567890);
    expect(parseCents('12,50')).toBe(1250); // a decimal comma, as some phone keyboards type it
    expect(parseCents('1250,5')).toBe(125050);
    expect(parseCents(',5')).toBe(50);
    for (const unclear of ['1,23,4', '1,2345', '12,34,56', '1,234,5', '1.234,56', ',']) {
      expect(parseCents(unclear)).toBeNull();
    }
  });

  it('is exact where decimal maths is not', () => {
    // In decimal maths, 4.35 * 100 is 434.99999999999994 and 0.1 + 0.2 is 0.30000000000000004.
    expect(parseCents('4.35')).toBe(435);
    expect(parseCents('1.15')).toBe(115);
    expect(parseCents('0.1')! + parseCents('0.2')!).toBe(30);
    expect(parseCents('8.20')).toBe(820);
  });

  it('refuses anything unclear rather than guessing', () => {
    for (const bad of ['', '.', 'abc', '12.345', '-5', '1.2.3', '12a', '1e3', '１２']) {
      expect(parseCents(bad)).toBeNull();
    }
  });

  it('refuses amounts above the limit', () => {
    expect(parseCents('999999999.99')).toBe(MAX_CENTS);
    expect(parseCents('1000000000')).toBeNull();
  });
});

describe('formatCents: whole cents to text', () => {
  it('shows dollars, commas and two cents digits', () => {
    expect(formatCents(0)).toBe('S$0.00');
    expect(formatCents(5)).toBe('S$0.05');
    expect(formatCents(1250)).toBe('S$12.50');
    expect(formatCents(123456789)).toBe('S$1,234,567.89');
  });

  it('uses a real minus sign in front of the symbol', () => {
    expect(formatCents(-41325)).toBe('\u2212S$413.25');
    expect(formatCents(-5)).toBe('\u2212S$0.05');
  });

  it('formatSigned adds a plus for money in', () => {
    expect(formatSigned(5000)).toBe('+S$50.00');
    expect(formatSigned(-5000)).toBe('\u2212S$50.00');
    expect(formatSigned(0)).toBe('S$0.00');
  });
});

describe('centsToInput: text for an amount box', () => {
  it('drops the cents when there are none', () => {
    expect(centsToInput(1200)).toBe('12');
    expect(centsToInput(1250)).toBe('12.50');
    expect(centsToInput(5)).toBe('0.05');
  });

  it('round-trips through parseCents', () => {
    for (const cents of [0, 1, 99, 100, 101, 1250, 123456, MAX_CENTS]) {
      expect(parseCents(centsToInput(cents))).toBe(cents);
    }
  });
});
