/**
 * PLACES YOU HAVE TYPED BEFORE
 *
 * The Add screen has a box for where the money went ("Noodle Bar"). Typing the
 * same names again and again is slow. This file reads the names already in
 * your entries and offers them back as buttons to tap.
 *
 * Nothing new is stored. The list is worked out from the entries each time,
 * so a name disappears by itself once no entry uses it.
 */

import type { Ledger, TxnType } from './types';

export interface PastPayee {
  /** The name, spelled the way you typed it most recently. */
  name: string;
  /** The bucket used the last time you spent there. Null if it has none, or the bucket was removed. */
  bucketId: string | null;
  /** How many entries use this name. */
  count: number;
}

/**
 * Names used on past entries of one kind (expense or income), best guess first.
 *
 * - With nothing typed: the names used most often come first. Ties go to
 *   the one used most recently.
 * - With something typed: only names containing that text are kept. Names
 *   that START with it come first.
 * - A name that is already exactly what is in the box is left out. There is
 *   nothing left to pick.
 */
export function pastPayees(ledger: Ledger, type: TxnType, typed: string, limit = 8): PastPayee[] {
  const wanted = typed.trim().toLowerCase();
  const openBuckets = new Set(ledger.buckets.filter((bucket) => !bucket.archived).map((bucket) => bucket.id));

  interface Found extends PastPayee { latest: string }
  const byName = new Map<string, Found>();
  for (const txn of ledger.txns) {
    if (txn.type !== type) continue;
    const name = txn.payee.trim();
    if (name === '') continue;
    const key = name.toLowerCase();
    // "When" an entry happened: its day, then the moment it was added.
    const when = `${txn.date} ${txn.createdAt}`;
    const found = byName.get(key);
    if (!found) {
      byName.set(key, { name, bucketId: txn.bucketId, count: 1, latest: when });
    } else {
      found.count += 1;
      if (when > found.latest) {
        found.latest = when;
        found.name = name;
        found.bucketId = txn.bucketId;
      }
    }
  }

  return [...byName.entries()]
    .filter(([key]) => key !== wanted && key.includes(wanted))
    .sort(([keyA, a], [keyB, b]) => {
      const startsA = wanted !== '' && keyA.startsWith(wanted) ? 0 : 1;
      const startsB = wanted !== '' && keyB.startsWith(wanted) ? 0 : 1;
      return startsA - startsB || b.count - a.count || b.latest.localeCompare(a.latest) || keyA.localeCompare(keyB);
    })
    .slice(0, limit)
    .map(([, found]) => ({
      name: found.name,
      bucketId: found.bucketId && openBuckets.has(found.bucketId) ? found.bucketId : null,
      count: found.count,
    }));
}
