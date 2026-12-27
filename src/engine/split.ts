/**
 * SPLITTING A BILL
 *
 * You paid S$120 for dinner for three. This file works out who owes what.
 *
 * Each person either has an amount you typed, or shares what is left evenly
 * with you. Any cents that cannot be divided evenly stay with you, so the
 * shares always add up to the bill exactly.
 *
 * "They owe all" is the same sum without you in it: the others owe the whole
 * bill between them, and your own share is nothing.
 */

import type { Share } from './types';

export interface SplitPerson {
  personId: string;
  /** The amount typed for this person, or null to split evenly. */
  customCents: number | null;
}

export interface SplitResult {
  /** What each other person owes you. People who owe nothing are left out. */
  shares: Share[];
  /** What is left as your own spending. */
  mineCents: number;
}

/**
 * Returns null when the typed amounts come to more than the bill.
 *
 * Example: a S$100.00 bill with two friends, nothing typed.
 * Each friend owes S$33.33 and your share is S$33.34.
 *
 * With `theyOweAll`, the same bill gives S$50.00 each and nothing for you.
 */
export function splitBill(totalCents: number, people: SplitPerson[], theyOweAll = false): SplitResult | null {
  const typed = people.reduce((sum, p) => sum + (p.customCents ?? 0), 0);
  if (typed > totalCents) return null;

  const evenPeople = people.filter((p) => p.customCents === null);
  const toDivide = totalCents - typed;
  // Normally you take an even share too, so divide by one more than the others.
  const sharers = evenPeople.length + (theyOweAll ? 0 : 1);
  const evenShare = sharers > 0 ? Math.floor(toDivide / sharers) : 0;
  // Cents that cannot be divided evenly stay with you. When the others owe it
  // all, those cents go to the first people instead, one cent each.
  let spareCents = theyOweAll ? toDivide - evenShare * evenPeople.length : 0;

  const shares: Share[] = [];
  for (const person of people) {
    let cents = person.customCents ?? evenShare;
    if (person.customCents === null && spareCents > 0) {
      cents += 1;
      spareCents -= 1;
    }
    if (cents > 0) shares.push({ personId: person.personId, cents });
  }
  const owed = shares.reduce((sum, share) => sum + share.cents, 0);
  return { shares, mineCents: totalCents - owed };
}
