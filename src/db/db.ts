/**
 * THE SHAPE OF "A DATABASE" AS THIS APP SEES IT
 *
 * The app talks to its database through these five functions only. On a
 * phone, the real thing behind them is SQLite (see open.ts). In the automatic
 * tests, a second real SQLite sits behind the same five functions. So the
 * tests run the very same SQL the phone runs.
 */

export type SqlValue = string | number | null;

export interface Db {
  /** Runs fixed SQL with no values in it, such as creating tables. */
  execAsync(sql: string): Promise<void>;
  /** Runs one write. Each "?" in the SQL is filled from `params`, safely. */
  runAsync(sql: string, params: SqlValue[]): Promise<void>;
  /** Reads rows. */
  getAllAsync<T>(sql: string, params: SqlValue[]): Promise<T[]>;
  /** Reads one row, or null when there is none. */
  getFirstAsync<T>(sql: string, params: SqlValue[]): Promise<T | null>;
  /** Runs several writes as one. If any fails, none of them happen. */
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}
