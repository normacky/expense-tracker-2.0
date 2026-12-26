import { findDate } from '../read-date';

const today = '2026-12-26';
const cell = (text: string, order: 'dmy' | 'mdy' = 'dmy') => findDate(text, { order, today, wholeText: true });
const inText = (text: string) => findDate(text, { order: 'dmy', today });

describe('findDate', () => {
  it('reads year-first dates', () => {
    expect(cell('2026-12-05')).toEqual({ date: '2026-12-05', numbers: null });
    expect(cell('2026/1/5')?.date).toBe('2026-01-05');
  });

  it('reads day-first and month-first dates as told when the numbers do not settle it', () => {
    expect(cell('03/04/2026', 'dmy')).toEqual({ date: '2026-04-03', numbers: 'either' });
    expect(cell('03/04/2026', 'mdy')).toEqual({ date: '2026-03-04', numbers: 'either' });
  });

  it('lets the numbers decide when one of them is above 12, whatever it was told', () => {
    expect(cell('26/12/2026', 'mdy')).toEqual({ date: '2026-12-26', numbers: 'dmy' });
    expect(cell('12/26/2026', 'dmy')).toEqual({ date: '2026-12-26', numbers: 'mdy' });
  });

  it('reads two-digit years, dashes and dots', () => {
    expect(cell('26-12-26')?.date).toBe('2026-12-26');
    expect(cell('05.11.2026')?.date).toBe('2026-11-05');
  });

  it('reads month names', () => {
    expect(cell('26 Dec 2026')?.date).toBe('2026-12-26');
    expect(cell('5-Nov-26')?.date).toBe('2026-11-05');
    expect(cell('1st December 2026')?.date).toBe('2026-12-01');
    expect(cell('Dec 26, 2026')?.date).toBe('2026-12-26');
    expect(cell('26 Dec 2026 14:05')?.date).toBe('2026-12-26');
  });

  it('takes a date with no year to be the most recent such day', () => {
    expect(cell('24 Dec')?.date).toBe('2026-12-24');
    expect(cell('26/12')?.date).toBe('2026-12-26');
    // The 30th of December has not come yet this year, so it was last year's.
    expect(cell('30 Dec')?.date).toBe('2025-12-30');
    expect(cell('Jan 3')?.date).toBe('2026-01-03');
  });

  it('refuses days that do not exist and text that is not a date', () => {
    expect(cell('31/02/2026')).toBeNull();
    expect(cell('Total')).toBeNull();
    expect(cell('12.50')).toBeNull();
    expect(cell('')).toBeNull();
  });

  it('finds a date inside a sentence', () => {
    expect(inText('SGD 12.50 at SHOP on 24/12/26 at 14:05.')?.date).toBe('2026-12-24');
    expect(inText('Txn of S$5.00 on 24 Dec at KOPI PLACE')?.date).toBe('2026-12-24');
    expect(inText('Paid on 2026-12-20 to MERCHANT')?.date).toBe('2026-12-20');
  });

  it('does not take "24/7" in a sentence for a date', () => {
    expect(inText('Call our 24/7 hotline if this was not you.')).toBeNull();
  });

  it('does not take a clock time or an amount after the date for a year', () => {
    expect(inText('charged on 24 Dec 12:30 (SGT)')?.date).toBe('2026-12-24');
    expect(inText('on 24 Dec 20:15 at SHOP')?.date).toBe('2026-12-24');
    expect(inText('on 24 Dec, 50.00 SGD was paid')?.date).toBe('2026-12-24');
    expect(cell('13 Dec 12:30:00')?.date).toBe('2026-12-13');
    expect(cell('13 Dec 2026 12:30:00')?.date).toBe('2026-12-13');
  });

  it('does not take a shop name for a month', () => {
    expect(inText('SGD 5.00 at JUNCTION 8 FOOD COURT')).toBeNull();
    expect(inText('SGD 20 SEPHORA')).toBeNull();
    expect(inText('at 10 NOVENA SQUARE')).toBeNull();
    expect(inText('SGD 12.05 MARKS AND CO')).toBeNull();
    expect(inText('at DECATHLON 2')).toBeNull();
  });

  it('still reads full month names', () => {
    expect(cell('3 September 2026')?.date).toBe('2026-09-03');
    expect(cell('June 5, 2026')?.date).toBe('2026-06-05');
    expect(inText('on 2 Sept at CAFE')?.date).toBe('2026-09-02');
  });
});
