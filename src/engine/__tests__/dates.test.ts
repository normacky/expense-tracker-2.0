import { addDays, addMonths, dateLabel, daysBetween, dayLabel, isValidDate, isValidMonth, monthLabel, monthOf, monthShort, todayLocal } from '../dates';

describe('dates', () => {
  it('todayLocal uses the phone clock, not UTC', () => {
    // 7am on 1 Jan in the phone's own time zone must be 1 Jan, whatever UTC says.
    expect(todayLocal(new Date(2027, 0, 1, 7, 0))).toBe('2027-01-01');
    expect(todayLocal(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });

  it('monthOf takes the month from a day', () => {
    expect(monthOf('2026-12-26')).toBe('2026-12');
  });

  it('addMonths crosses year ends both ways', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-05', 0)).toBe('2026-05');
    expect(addMonths('2026-01', -13)).toBe('2024-12');
    expect(addMonths('2026-11', 14)).toBe('2028-01');
  });

  it('daysBetween counts whole days, across months, years and leap days', () => {
    expect(daysBetween('2026-12-24', '2026-12-27')).toBe(3);
    expect(daysBetween('2026-12-27', '2026-12-27')).toBe(0);
    expect(daysBetween('2026-12-27', '2026-12-24')).toBe(-3);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2); // leap year
    expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
  });

  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29'); // leap year
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('isValidDate accepts only real days', () => {
    expect(isValidDate('2026-12-26')).toBe(true);
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2027-02-29')).toBe(false);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('2026-1-5')).toBe(false);
    expect(isValidDate('26/12/2026')).toBe(false);
  });

  it('isValidMonth accepts only real months', () => {
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-00')).toBe(false);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-1')).toBe(false);
  });

  it('labels read naturally', () => {
    expect(monthLabel('2026-12')).toBe('December 2026');
    expect(monthShort('2026-01')).toBe('Jan');
    expect(dateLabel('2026-12-05')).toBe('5 Dec 2026');
    expect(dayLabel('2026-12-26', '2026-12-26')).toBe('Today');
    expect(dayLabel('2026-12-25', '2026-12-26')).toBe('Yesterday');
    expect(dayLabel('2026-12-19', '2026-12-26')).toBe('Sat 19 Dec');
    expect(dayLabel('2025-12-26', '2026-12-26')).toBe('Fri 26 Dec 2025');
  });
});
