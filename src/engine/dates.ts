/**
 * DATES
 *
 * The app stores a day as plain text, "2026-12-26", and a month as "2026-12".
 * Text like this sorts correctly and never shifts with time zones.
 *
 * The day always comes from the PHONE'S clock, in the phone's own time zone.
 * An expense at 7am in Singapore must land on today, not on yesterday in London.
 */

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const two = (n: number) => String(n).padStart(2, '0');

/** Today's date on this phone, as "YYYY-MM-DD". */
export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** "2026-12-26" becomes "2026-12". */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** True for a real calendar day written as "YYYY-MM-DD". "2026-02-30" is false. */
export function isValidDate(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(year, month, 0).getDate();
  return day <= daysInMonth;
}

/** True for a month written as "YYYY-MM". */
export function isValidMonth(month: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  return !!match && Number(match[2]) >= 1 && Number(match[2]) <= 12;
}

/** Moves a month forward or back: addMonths("2026-12", 1) is "2027-01". */
export function addMonths(month: string, count: number): string {
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7)) - 1 + count;
  const newYear = year + Math.floor(monthIndex / 12);
  const newMonth = ((monthIndex % 12) + 12) % 12;
  return `${newYear}-${two(newMonth + 1)}`;
}

/** Moves a day forward or back: addDays("2026-12-31", 1) is "2027-01-01". */
export function addDays(date: string, count: number): string {
  const [year, month, day] = date.split('-').map(Number);
  // Noon avoids any daylight-saving edge where midnight does not exist.
  return todayLocal(new Date(year, month - 1, day + count, 12));
}

/**
 * How many days from one day to a later one: daysBetween("2026-12-24", "2026-12-27") is 3.
 * Negative when the second day is the earlier one.
 */
export function daysBetween(from: string, to: string): number {
  const days = (date: string) => {
    const [year, month, day] = date.split('-').map(Number);
    // Counted on a clock with no daylight saving, so every day is exactly 24 hours.
    return Date.UTC(year, month - 1, day) / 86_400_000;
  };
  return Math.round(days(to) - days(from));
}

/** "2026-12" becomes "December 2026". */
export function monthLabel(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** "2026-12" becomes "Dec". */
export function monthShort(month: string): string {
  return MONTH_NAMES[Number(month.slice(5, 7)) - 1].slice(0, 3);
}

/** "2026-12-26" becomes "26 Dec 2026". */
export function dateLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${MONTH_NAMES[month - 1].slice(0, 3)} ${year}`;
}

/** "2026-12-26" becomes "Today", "Yesterday" or "Sat 26 Dec". */
export function dayLabel(date: string, today: string = todayLocal()): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  const [year, month, day] = date.split('-').map(Number);
  const weekday = DAY_NAMES[new Date(year, month - 1, day, 12).getDay()];
  const text = `${weekday} ${day} ${MONTH_NAMES[month - 1].slice(0, 3)}`;
  // Only show the year when it is not this year.
  return year === Number(today.slice(0, 4)) ? text : `${text} ${year}`;
}
