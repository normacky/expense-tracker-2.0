/**
 * SPLITTING A BILL
 *
 * You paid S$120 for dinner for three. This file works out who owes what.
 *
 * Each person either has an amount you typed, or shares what is left evenly
 * with you. Any cents that cannot be divided evenly stay with you, so the
 * shares always add up to the bill exactly.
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
 */
export function splitBill(totalCents: number, people: SplitPerson[]): SplitResult | null {
  const typed = people.reduce((sum, p) => sum + (p.customCents ?? 0), 0);
  if (typed > totalCents) return null;

  const evenPeople = people.filter((p) => p.customCents === null);
  // You always take an even share too, so divide by one more than the others.
  const evenShare = Math.floor((totalCents - typed) / (evenPeople.length + 1));

  const shares: Share[] = [];
  for (const person of people) {
    const cents = person.customCents ?? evenShare;
    if (cents > 0) shares.push({ personId: person.personId, cents });
  }
  const owed = shares.reduce((sum, share) => sum + share.cents, 0);
  return { shares, mineCents: totalCents - owed };
}
