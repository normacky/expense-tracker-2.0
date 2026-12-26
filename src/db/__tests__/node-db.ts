/**
 * A real SQLite database for the automatic tests, held in memory.
 * It uses the SQLite that is built into Node (the tool that runs the tests),
 * wrapped in the same five functions the app uses on the phone.
 */
import type { Db, SqlValue } from '../db';

export function openTestDb(): Db & { close(): void } {
  // Asked for this way because the test runner cannot load 'node:sqlite' by a normal import.
  const sqlite = process.getBuiltinModule('node:sqlite');
  const raw = new sqlite.DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');

  return {
    async execAsync(sql) {
      raw.exec(sql);
    },
    async runAsync(sql, params: SqlValue[]) {
      raw.prepare(sql).run(...params);
    },
    async getAllAsync<T>(sql: string, params: SqlValue[]) {
      return raw.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlValue[]) {
      return (raw.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async withTransactionAsync(task) {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
    close() {
      raw.close();
    },
  };
}
